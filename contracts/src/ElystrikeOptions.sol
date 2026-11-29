// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {SafeCast} from "@openzeppelin/contracts/utils/math/SafeCast.sol";
import {IWETH} from "./interfaces/IWETH.sol";
import {Payouts} from "./libraries/Payouts.sol";

/// @title ElystrikeOptions
/// @notice Peer-to-peer covered calls and cash-secured puts on tokenized stocks on Elysium, priced and paid in HYPE.
///
///         A writer locks the full collateral up front: the stock tokens for a call, strike x size in HYPE for a
///         put. Anyone can then buy the option for the writer's premium. Until expiry the holder may exercise: a
///         call pays the strike in HYPE and receives the tokens, a put delivers the tokens and receives the HYPE.
///         Settlement is physical, so no price feed is involved anywhere: nothing outside the two parties' own
///         terms can move anyone's collateral.
///
///         HYPE can be sent as the native coin (msg.value) or as wrapped HYPE (approve first, send no value).
///         HYPE is paid out as the native coin; if a recipient can't take it, it is kept for them as wrapped
///         HYPE to `claim`.
///
/// @dev Strikes are HYPE wei per whole token (10**decimals). Internally the desk holds wrapped HYPE. The guardian
///      can pause new writes and purchases; exercising, expiring and cancelling never pause.
contract ElystrikeOptions is AccessControl, Pausable, ReentrancyGuard {
    using SafeERC20 for IERC20;
    using SafeCast for uint256;

    bytes32 public constant GUARDIAN_ROLE = keccak256("GUARDIAN_ROLE");
    /// @notice May list and delist stock tokens, and nothing else (no fees, no limits, no funds), so markets can be
    ///         added after launch without waiting out the timelock. The admin grants and revokes it.
    bytes32 public constant LISTER_ROLE = keccak256("LISTER_ROLE");

    uint8 public constant CALL = 0;
    uint8 public constant PUT = 1;

    uint16 public constant MAX_FEE_BPS = 300;
    uint32 public constant MIN_LIFE = 1 hours;
    uint32 public constant MAX_LIFE = 180 days;
    /// @notice Gas given to a recipient's wallet when it is paid HYPE (enough for smart wallets).
    uint256 public constant PAY_GAS = 100_000;

    enum State {
        None,
        Offered,
        Active,
        Exercised,
        Expired,
        Cancelled
    }

    struct Option {
        address writer;
        uint40 expiry;
        uint40 buyBy;
        uint8 kind;
        State state;
        address holder;
        uint16 feeBps;
        address token;
        uint128 size;
        uint128 strike;
        uint128 premium;
        uint128 collateral;
    }

    struct Market {
        bool listed;
        bool known;
        uint8 decimals;
    }

    /// @notice Wrapped HYPE: the desk's unit of account.
    IWETH public immutable whype;
    address public immutable feeRouter;

    uint16 public feeBps = 100;
    /// @notice Smallest strike value (size x strike) an option may have, in HYPE wei.
    uint256 public minNotional;

    mapping(address token => Market) public markets;
    address[] private _tokens;

    Option[] private _options;
    mapping(address account => uint256[]) private _ids;
    mapping(address token => mapping(address account => uint256)) public owed;

    event MarketSet(address indexed token, bool listed);
    event FeeSet(uint16 feeBps);
    event MinNotionalSet(uint256 minNotional);
    event Written(
        uint256 indexed id,
        address indexed writer,
        address indexed token,
        uint8 kind,
        uint256 size,
        uint256 strike,
        uint256 premium,
        uint256 expiry,
        uint256 buyBy
    );
    event Bought(uint256 indexed id, address indexed holder, uint256 premium, uint256 fee);
    event Exercised(uint256 indexed id, address indexed holder);
    event Expired(uint256 indexed id);
    event Cancelled(uint256 indexed id);
    event Transferred(uint256 indexed id, address indexed from, address indexed to);
    event Owed(address indexed token, address indexed account, uint256 amount);
    event Claimed(address indexed token, address indexed account, uint256 amount);

    error InvalidConfig();
    error BadTerms();
    error UnknownMarket();
    error UnknownOption();
    error WrongState();
    error NotAllowed();
    error TooLate();
    error TooEarly();
    error WrongValue();
    error ShortTransfer();
    error NothingOwed();

    constructor(IWETH whype_, address feeRouter_, address admin, address guardian, uint256 minNotional_) {
        if (address(whype_) == address(0) || feeRouter_ == address(0) || admin == address(0) || guardian == address(0)) {
            revert InvalidConfig();
        }
        whype = whype_;
        feeRouter = feeRouter_;
        minNotional = minNotional_;
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(GUARDIAN_ROLE, guardian);
    }

    /// @dev Native HYPE arrives only when the desk unwraps it for a payout.
    receive() external payable {
        if (msg.sender != address(whype)) revert WrongValue();
    }

    /*//////////////////////////////////////////////////////////////
                                WRITERS
    //////////////////////////////////////////////////////////////*/

    /// @notice Offers an option for sale and locks its collateral. For a put, send strike x size in HYPE.
    /// @param size Stock token amount, in the token's own units.
    /// @param strike HYPE wei per whole token.
    /// @param premium Total HYPE the buyer pays, of which the fee goes to the protocol.
    /// @param buyBy Last moment it can be bought; zero means until expiry.
    function write(uint8 kind, address token, uint256 size, uint256 strike, uint256 premium, uint256 expiry, uint256 buyBy)
        external
        payable
        nonReentrant
        whenNotPaused
        returns (uint256 id)
    {
        Market memory m = markets[token];
        if (!m.listed) revert UnknownMarket();
        if (buyBy == 0) buyBy = expiry;
        if (
            kind > PUT || size == 0 || strike == 0 || premium == 0 || expiry < block.timestamp + MIN_LIFE
                || expiry > block.timestamp + MAX_LIFE || buyBy <= block.timestamp || buyBy > expiry
        ) revert BadTerms();

        uint256 notional = Math.mulDiv(size, strike, 10 ** m.decimals, Math.Rounding.Ceil);
        if (notional < minNotional) revert BadTerms();
        uint256 collateral = kind == CALL ? size : notional;

        id = _options.length;
        _options.push(
            Option({
                writer: msg.sender,
                expiry: uint40(expiry),
                buyBy: uint40(buyBy),
                kind: kind,
                state: State.Offered,
                holder: address(0),
                feeBps: feeBps,
                token: token,
                size: size.toUint128(),
                strike: strike.toUint128(),
                premium: premium.toUint128(),
                collateral: collateral.toUint128()
            })
        );
        _ids[msg.sender].push(id);

        if (kind == CALL) {
            if (msg.value != 0) revert WrongValue();
            _pullExact(IERC20(token), msg.sender, collateral);
        } else {
            _pullHype(msg.sender, collateral);
        }
        emit Written(id, msg.sender, token, kind, size, strike, premium, expiry, buyBy);
    }

    /// @notice Takes an unsold offer off the market and returns its collateral.
    function cancel(uint256 id) external nonReentrant {
        Option storage o = _get(id);
        if (o.state != State.Offered) revert WrongState();
        if (msg.sender != o.writer) revert NotAllowed();
        o.state = State.Cancelled;
        _payCollateral(o);
        emit Cancelled(id);
    }

    /*//////////////////////////////////////////////////////////////
                                HOLDERS
    //////////////////////////////////////////////////////////////*/

    /// @notice Buys an offered option. Send the premium in HYPE.
    function buy(uint256 id) external payable nonReentrant whenNotPaused {
        Option storage o = _get(id);
        if (o.state != State.Offered) revert WrongState();
        if (block.timestamp >= o.buyBy) revert TooLate();
        if (msg.sender == o.writer) revert NotAllowed();

        o.state = State.Active;
        o.holder = msg.sender;
        _ids[msg.sender].push(id);

        uint256 premium = o.premium;
        uint256 fee = Math.mulDiv(premium, o.feeBps, 10_000);
        _pullHype(msg.sender, premium);
        if (fee != 0) IERC20(address(whype)).safeTransfer(feeRouter, fee);
        _payHype(o.writer, premium - fee);
        emit Bought(id, msg.sender, premium, fee);
    }

    /// @notice Exercises before expiry. A call pays the strike value in HYPE (send it) for the tokens; a put
    ///         hands over the tokens (approve them first) for the locked HYPE.
    function exercise(uint256 id) external payable nonReentrant {
        Option storage o = _get(id);
        if (o.state != State.Active) revert WrongState();
        if (msg.sender != o.holder) revert NotAllowed();
        if (block.timestamp >= o.expiry) revert TooLate();
        o.state = State.Exercised;

        IERC20 stock = IERC20(o.token);
        if (o.kind == CALL) {
            uint256 due = Math.mulDiv(o.size, o.strike, 10 ** markets[o.token].decimals, Math.Rounding.Ceil);
            _pullHype(msg.sender, due);
            _payHype(o.writer, due);
            _payToken(stock, msg.sender, o.size);
        } else {
            if (msg.value != 0) revert WrongValue();
            _pullExact(stock, msg.sender, o.size);
            _payToken(stock, o.writer, o.size);
            _payHype(msg.sender, o.collateral);
        }
        emit Exercised(id, msg.sender);
    }

    /// @notice After expiry anyone can return the collateral of an option that was not exercised, or of an
    ///         offer nobody bought.
    function expire(uint256 id) external nonReentrant {
        Option storage o = _get(id);
        if (block.timestamp < o.expiry) revert TooEarly();
        if (o.state == State.Active) {
            o.state = State.Expired;
            emit Expired(id);
        } else if (o.state == State.Offered) {
            o.state = State.Cancelled;
            emit Cancelled(id);
        } else {
            revert WrongState();
        }
        _payCollateral(o);
    }

    function transfer(uint256 id, address to) external nonReentrant {
        Option storage o = _get(id);
        if (o.state != State.Active) revert WrongState();
        if (msg.sender != o.holder) revert NotAllowed();
        if (to == address(0) || to == msg.sender) revert BadTerms();
        o.holder = to;
        _ids[to].push(id);
        emit Transferred(id, msg.sender, to);
    }

    /// @notice Collects a payment that could not be delivered when it was due (HYPE is kept as wrapped HYPE).
    function claim(IERC20 token) external nonReentrant {
        uint256 amount = owed[address(token)][msg.sender];
        if (amount == 0) revert NothingOwed();
        owed[address(token)][msg.sender] = 0;
        token.safeTransfer(msg.sender, amount);
        emit Claimed(address(token), msg.sender, amount);
    }

    /*//////////////////////////////////////////////////////////////
                                 VIEWS
    //////////////////////////////////////////////////////////////*/

    function count() external view returns (uint256) {
        return _options.length;
    }

    function get(uint256 id) external view returns (Option memory) {
        return _get(id);
    }

    /// @notice Options `from` up to, not including, `to` (clamped to the count).
    function list(uint256 from, uint256 to) external view returns (Option[] memory out) {
        if (to > _options.length) to = _options.length;
        if (from >= to) return out;
        out = new Option[](to - from);
        for (uint256 i; i < out.length; ++i) {
            out[i] = _options[from + i];
        }
    }

    /// @notice Every option the account has written, bought or received. Entries can repeat and include
    ///         options the account no longer holds; check `get` for the current holder.
    function idsOf(address account) external view returns (uint256[] memory) {
        return _ids[account];
    }

    function tokens() external view returns (address[] memory) {
        return _tokens;
    }

    /// @notice HYPE a call holder pays on exercise, or a put holder receives.
    function strikeValue(uint256 id) external view returns (uint256) {
        Option storage o = _get(id);
        return Math.mulDiv(o.size, o.strike, 10 ** markets[o.token].decimals, Math.Rounding.Ceil);
    }

    /*//////////////////////////////////////////////////////////////
                               GOVERNANCE
    //////////////////////////////////////////////////////////////*/

    /// @notice Lists or delists a stock token. Delisting only stops new offers; existing options are unaffected.
    function setMarket(address token, bool listed) external {
        if (!hasRole(DEFAULT_ADMIN_ROLE, msg.sender) && !hasRole(LISTER_ROLE, msg.sender)) {
            revert AccessControlUnauthorizedAccount(msg.sender, LISTER_ROLE);
        }
        if (token == address(0) || token == address(whype)) revert InvalidConfig();
        Market storage m = markets[token];
        if (!m.known) {
            m.known = true;
            m.decimals = IERC20Metadata(token).decimals();
            _tokens.push(token);
        }
        m.listed = listed;
        emit MarketSet(token, listed);
    }

    /// @notice Applies to options written from now on; existing options keep the fee they were written with.
    function setFee(uint16 bps) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (bps > MAX_FEE_BPS) revert InvalidConfig();
        feeBps = bps;
        emit FeeSet(bps);
    }

    function setMinNotional(uint256 amount) external onlyRole(DEFAULT_ADMIN_ROLE) {
        minNotional = amount;
        emit MinNotionalSet(amount);
    }

    function pause() external onlyRole(GUARDIAN_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _unpause();
    }

    /*//////////////////////////////////////////////////////////////
                                INTERNAL
    //////////////////////////////////////////////////////////////*/

    function _get(uint256 id) private view returns (Option storage) {
        if (id >= _options.length) revert UnknownOption();
        return _options[id];
    }

    function _payCollateral(Option storage o) private {
        if (o.kind == CALL) _payToken(IERC20(o.token), o.writer, o.collateral);
        else _payHype(o.writer, o.collateral);
    }

    /// @dev HYPE in: exactly `amount` as native value, or (with no value sent) as wrapped HYPE.
    function _pullHype(address from, uint256 amount) private {
        if (msg.value == 0) {
            _pullExact(IERC20(address(whype)), from, amount);
        } else {
            if (msg.value != amount) revert WrongValue();
            whype.deposit{value: amount}();
        }
    }

    /// @dev Refuses tokens that deliver less than the amount sent, since collateral is booked at face value.
    function _pullExact(IERC20 token, address from, uint256 amount) private {
        uint256 before = token.balanceOf(address(this));
        token.safeTransferFrom(from, address(this), amount);
        if (token.balanceOf(address(this)) - before != amount) revert ShortTransfer();
    }

    /// @dev HYPE out as the native coin; if the recipient refuses it, it stays here as wrapped HYPE, owed to them.
    ///      The call gets a fixed gas budget and its return data is never copied, so a recipient can't make the
    ///      other party's action fail (a writer blocking their own call from being exercised, say).
    function _payHype(address to, uint256 amount) private {
        if (amount == 0) return;
        whype.withdraw(amount);
        bool ok;
        assembly ("memory-safe") {
            ok := call(PAY_GAS, to, amount, 0, 0, 0, 0)
        }
        if (ok) return;
        whype.deposit{value: amount}();
        owed[address(whype)][to] += amount;
        emit Owed(address(whype), to, amount);
    }

    function _payToken(IERC20 token, address to, uint256 amount) private {
        if (amount == 0 || Payouts.tryTransfer(token, to, amount)) return;
        owed[address(token)][to] += amount;
        emit Owed(address(token), to, amount);
    }
}
