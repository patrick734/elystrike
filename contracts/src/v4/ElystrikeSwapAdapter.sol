// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable, Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IUnlockCallback} from "@uniswap/v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta, BalanceDeltaLibrary} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {ISwapAdapter} from "../interfaces/ISwapAdapter.sol";
import {IWETH} from "../interfaces/IWETH.sol";

/// @title ElystrikeSwapAdapter
/// @notice Exact-input swaps through owner-registered Uniswap v4 pools, directly on the PoolManager.
///         Routes default to the direct pool, or two hops through wrapped HYPE.
/// @dev Pools with hooks are rejected unless the owner has allowlisted that exact hook (the launchpad hook of the
///      Elystrike token pool). Revoking a hook blocks every route through its pools.
///
///      Callers only ever hand over and receive ERC-20s. Pools can still use native HYPE (address(0)): a route may
///      start at native HYPE when the input is wrapped HYPE (it is unwrapped first), and end at native HYPE when the
///      output is wrapped HYPE (it is wrapped before it is sent). Native HYPE may also be an intermediate hop.
contract ElystrikeSwapAdapter is ISwapAdapter, IUnlockCallback, Ownable2Step, ReentrancyGuard {
    using SafeERC20 for IERC20;
    using BalanceDeltaLibrary for BalanceDelta;

    uint256 public constant MAX_HOPS = 3;

    IPoolManager public immutable poolManager;
    /// @notice Wrapped HYPE: the hub for two-hop routes, and the ERC-20 side of native HYPE.
    IWETH public immutable whype;

    mapping(bytes32 pair => PoolKey) private _pools;
    mapping(address hook => bool) public hookAllowed;

    event PoolSet(address indexed token0, address indexed token1, uint24 fee, int24 tickSpacing);
    event HookAllowed(address indexed hook, bool allowed);

    error InvalidPool();
    error InvalidRoute();
    error Unauthorized();
    error PartialFill();
    error InsufficientOutput(uint256 amountOut, uint256 minOut);

    constructor(address owner_, IPoolManager poolManager_, IWETH whype_) Ownable(owner_) {
        poolManager = poolManager_;
        whype = whype_;
    }

    /// @dev Native HYPE comes only from the PoolManager (a route ending at native HYPE) or from unwrapping.
    receive() external payable {
        if (msg.sender != address(poolManager) && msg.sender != address(whype)) revert Unauthorized();
    }

    function setHookAllowed(address hook, bool allowed) external onlyOwner {
        if (hook == address(0)) revert InvalidPool();
        hookAllowed[hook] = allowed;
        emit HookAllowed(hook, allowed);
    }

    function setPool(PoolKey calldata key) external onlyOwner {
        address c0 = Currency.unwrap(key.currency0);
        address c1 = Currency.unwrap(key.currency1);
        if (c0 >= c1 || !_hookOk(address(key.hooks))) revert InvalidPool();
        _pools[_pairId(c0, c1)] = key;
        emit PoolSet(c0, c1, key.fee, key.tickSpacing);
    }

    function poolFor(address a, address b) public view returns (PoolKey memory key, bool exists) {
        key = _pools[_pairId(a, b)];
        exists = key.tickSpacing != 0;
    }

    function swap(address tokenIn, address tokenOut, uint256 amountIn, uint256 minOut, address recipient, bytes calldata route)
        external
        nonReentrant
        returns (uint256 amountOut)
    {
        address[] memory path = route.length == 0 ? _defaultPath(tokenIn, tokenOut) : abi.decode(route, (address[]));
        if (
            path.length < 2 || path.length > MAX_HOPS + 1 || tokenIn == address(0) || tokenOut == address(0)
                || !_ends(path[0], tokenIn) || !_ends(path[path.length - 1], tokenOut) || amountIn == 0
                || amountIn > uint256(type(int256).max)
        ) revert InvalidRoute();

        IERC20(tokenIn).safeTransferFrom(msg.sender, address(this), amountIn);
        if (path[0] == address(0)) whype.withdraw(amountIn);
        bool wrapOut = path[path.length - 1] == address(0);
        amountOut = abi.decode(poolManager.unlock(abi.encode(path, amountIn, wrapOut ? address(this) : recipient)), (uint256));
        if (wrapOut) {
            whype.deposit{value: amountOut}();
            IERC20(address(whype)).safeTransfer(recipient, amountOut);
        }
        if (amountOut < minOut) revert InsufficientOutput(amountOut, minOut);
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        if (msg.sender != address(poolManager)) revert Unauthorized();
        (address[] memory path, uint256 amountIn, address recipient) = abi.decode(data, (address[], uint256, address));

        uint256 amount = amountIn;
        for (uint256 i; i + 1 < path.length; ++i) {
            (PoolKey memory key, bool exists) = poolFor(path[i], path[i + 1]);
            if (!exists || !_hookOk(address(key.hooks))) revert InvalidRoute();
            bool zeroForOne = path[i] == Currency.unwrap(key.currency0);
            BalanceDelta delta = poolManager.swap(
                key,
                SwapParams({
                    zeroForOne: zeroForOne,
                    amountSpecified: -int256(amount),
                    sqrtPriceLimitX96: zeroForOne ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1
                }),
                bytes("")
            );
            int128 paid = zeroForOne ? delta.amount0() : delta.amount1();
            int128 received = zeroForOne ? delta.amount1() : delta.amount0();
            if (paid >= 0 || uint256(uint128(-paid)) != amount || received <= 0) revert PartialFill();
            amount = uint256(uint128(received));
        }

        if (path[0] == address(0)) {
            poolManager.settle{value: amountIn}();
        } else {
            poolManager.sync(Currency.wrap(path[0]));
            IERC20(path[0]).safeTransfer(address(poolManager), amountIn);
            poolManager.settle();
        }
        poolManager.take(Currency.wrap(path[path.length - 1]), recipient, amount);
        return abi.encode(amount);
    }

    /// @dev A route's end matches the caller's token, or is native HYPE standing in for wrapped HYPE.
    function _ends(address pathEnd, address token) private view returns (bool) {
        return pathEnd == token || (pathEnd == address(0) && token == address(whype));
    }

    function _defaultPath(address tokenIn, address tokenOut) private view returns (address[] memory path) {
        address w = address(whype);
        address a = tokenIn;
        address b = tokenOut;
        // Wrapped HYPE with no pool of its own on that pair trades through the native HYPE pool, if there is one.
        if (!_has(a, b)) {
            if (a == w && _has(address(0), b)) a = address(0);
            else if (b == w && _has(a, address(0))) b = address(0);
        }
        if (_has(a, b) || a == w || b == w || a == address(0) || b == address(0)) {
            path = new address[](2);
            path[0] = a;
            path[1] = b;
        } else {
            path = new address[](3);
            path[0] = a;
            path[1] = _has(a, w) ? w : address(0);
            path[2] = b;
        }
    }

    function _has(address a, address b) private view returns (bool exists) {
        (, exists) = poolFor(a, b);
    }

    function _hookOk(address hook) private view returns (bool) {
        return hook == address(0) || hookAllowed[hook];
    }

    function _pairId(address a, address b) private pure returns (bytes32) {
        return a < b ? keccak256(abi.encode(a, b)) : keccak256(abi.encode(b, a));
    }
}
