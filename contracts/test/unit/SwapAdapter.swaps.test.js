// Real swaps through Uniswap v4's PoolManager: wrapped HYPE in and out of native-HYPE pools, ERC-20 pools, two hops.
const { expect } = require("chai");
const { ethers } = require("hardhat");
const { loadFixture } = require("@nomicfoundation/hardhat-network-helpers");
const { HYPE, EQ } = require("./fixtures");

const Q96 = 2n ** 96n;
const FULL = { tickLower: -887220, tickUpper: 887220 };
const sorted = (a, b) => (BigInt(a) < BigInt(b) ? [a, b] : [b, a]);
const key = (a, b) => {
  const [c0, c1] = sorted(a, b);
  return { currency0: c0, currency1: c1, fee: 3000, tickSpacing: 60, hooks: ethers.ZeroAddress };
};

async function fixture() {
  const [owner, keeper, user] = await ethers.getSigners();
  const manager = await ethers.deployContract("PoolManager", [owner.address]);
  const lp = await ethers.deployContract("PoolModifyLiquidityTest", [manager]);
  const whype = await ethers.deployContract("MockWETH");
  const tok = await ethers.deployContract("MockERC20", ["Elystrike", "ESTK", 18]);
  const stock = await ethers.deployContract("MockERC20", ["AMD stock token", "AMD", 18]);
  const adapter = await ethers.deployContract("ElystrikeSwapAdapter", [owner.address, manager, whype]);
  for (const t of [tok, stock]) {
    await t.mint(owner, EQ(1e9));
    await t.approve(lp, ethers.MaxUint256);
  }
  await whype.deposit({ value: HYPE(2_000) });
  await whype.approve(lp, ethers.MaxUint256);

  async function pool(a, b, value = 0n) {
    const k = key(a, b);
    await manager.initialize(k, Q96); // 1:1
    await lp.modifyLiquidity(k, { ...FULL, liquidityDelta: HYPE(1_000), salt: ethers.ZeroHash }, "0x", { value });
    await adapter.setPool(k);
    return k;
  }
  return { owner, keeper, user, manager, lp, whype, tok, stock, adapter, pool };
}

/** Swaps from `who` and returns what reached `to`. */
async function swap(ctx, tokenIn, tokenOut, amount, minOut = 1n, route = "0x", to) {
  const { adapter, user } = ctx;
  to = to ?? user.address;
  await tokenIn.connect(user).approve(adapter, amount);
  const before = await tokenOut.balanceOf(to);
  await adapter.connect(user).swap(tokenIn, tokenOut, amount, minOut, to, route);
  return (await tokenOut.balanceOf(to)) - before;
}

describe("ElystrikeSwapAdapter swaps", function () {
  it("wrapped HYPE in through a native-HYPE pool: unwrapped, swapped, nothing left behind", async function () {
    const ctx = await loadFixture(fixture);
    const { whype, tok, user, adapter, manager, pool } = ctx;
    await pool(ethers.ZeroAddress, tok.target, HYPE(1_000));
    await whype.connect(user).deposit({ value: HYPE(10) });
    const out = await swap(ctx, whype, tok, HYPE(10));
    expect(out).to.be.closeTo(EQ("9.871"), EQ("0.01")); // 0.3% fee plus ~1% impact
    expect(await whype.balanceOf(user)).to.equal(0);
    expect(await ethers.provider.getBalance(adapter)).to.equal(0);
    expect(await whype.balanceOf(adapter)).to.equal(0);
    expect(await tok.balanceOf(adapter)).to.equal(0);
    expect(await ethers.provider.getBalance(manager)).to.be.gte(HYPE(1_010) - HYPE("0.000001"));
  });

  it("wrapped HYPE out of a native-HYPE pool: the HYPE is wrapped before it is sent", async function () {
    const ctx = await loadFixture(fixture);
    const { whype, tok, user, adapter, pool } = ctx;
    await pool(ethers.ZeroAddress, tok.target, HYPE(1_000));
    await tok.mint(user, EQ(10));
    const out = await swap(ctx, tok, whype, EQ(10));
    expect(out).to.be.closeTo(HYPE("9.871"), HYPE("0.01"));
    expect(await ethers.provider.getBalance(adapter)).to.equal(0);
    expect(await whype.balanceOf(adapter)).to.equal(0);
  });

  it("prefers a wrapped-HYPE pool when one exists, and routes two hops through HYPE otherwise", async function () {
    const ctx = await loadFixture(fixture);
    const { whype, tok, stock, user, pool } = ctx;
    await pool(whype.target, tok.target);
    await pool(ethers.ZeroAddress, stock.target, HYPE(1_000));
    await whype.connect(user).deposit({ value: HYPE(1) });
    expect(await swap(ctx, whype, tok, HYPE(1))).to.be.closeTo(EQ("0.996"), EQ("0.002"));
    // AMD -> ESTK: no direct pool; AMD -> native HYPE -> ... has no native/ESTK pool, so give the route explicitly.
    await stock.mint(user, EQ(1));
    const route = ethers.AbiCoder.defaultAbiCoder().encode(["address[]"], [[stock.target, ethers.ZeroAddress]]);
    expect(await swap(ctx, stock, whype, EQ(1), 1n, route)).to.be.closeTo(HYPE("0.996"), HYPE("0.002"));
  });

  it("two hops through native HYPE between two ERC-20s", async function () {
    const ctx = await loadFixture(fixture);
    const { tok, stock, user, adapter, pool } = ctx;
    await pool(ethers.ZeroAddress, stock.target, HYPE(1_000));
    await pool(ethers.ZeroAddress, tok.target, HYPE(1_000));
    await stock.mint(user, EQ(5));
    const out = await swap(ctx, stock, tok, EQ(5));
    expect(out).to.be.closeTo(EQ("4.94"), EQ("0.02"));
    expect(await ethers.provider.getBalance(adapter)).to.equal(0);
  });

  it("enforces the minimum output", async function () {
    const ctx = await loadFixture(fixture);
    const { whype, tok, user, adapter, pool } = ctx;
    await pool(ethers.ZeroAddress, tok.target, HYPE(1_000));
    await whype.connect(user).deposit({ value: HYPE(1) });
    await whype.connect(user).approve(adapter, HYPE(1));
    await expect(adapter.connect(user).swap(whype, tok, HYPE(1), EQ(1), user.address, "0x")).to.be.revertedWithCustomError(
      adapter,
      "InsufficientOutput",
    );
  });

  it("refuses stray HYPE", async function () {
    const ctx = await loadFixture(fixture);
    await expect(ctx.user.sendTransaction({ to: ctx.adapter, value: 1n })).to.be.revertedWithCustomError(ctx.adapter, "Unauthorized");
  });

  it("BuyBurn spends wrapped HYPE fees on ESTK in a native-HYPE pool and burns it", async function () {
    const ctx = await loadFixture(fixture);
    const { whype, tok, adapter, owner, keeper, pool } = ctx;
    await pool(ethers.ZeroAddress, tok.target, HYPE(1_000));
    const bb = await ethers.deployContract("ElystrikeBuyBurn", [tok, adapter, owner.address, owner.address, keeper.address, 0, ethers.ZeroAddress]);
    await bb.setInputLimit(whype, HYPE(5));
    await whype.deposit({ value: HYPE(5) });
    await whype.transfer(bb, HYPE(5));
    const supply = await tok.totalSupply();
    await bb.connect(keeper).buyAndBurn(whype, HYPE(5), EQ(4), "0x");
    const burned = supply - (await tok.totalSupply());
    expect(burned).to.be.closeTo(EQ("4.96"), EQ("0.02"));
    expect(await bb.totalBurned()).to.equal(burned);
  });
});
