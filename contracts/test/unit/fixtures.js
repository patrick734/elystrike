const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");

/** HYPE amounts (18 decimals) and stock token amounts (18 decimals). */
const HYPE = (n) => ethers.parseEther(String(n));
const EQ = (n) => ethers.parseUnits(String(n), 18);
const WAD = 10n ** 18n;
const CALL = 0;
const PUT = 1;
const State = { None: 0n, Offered: 1n, Active: 2n, Exercised: 3n, Expired: 4n, Cancelled: 5n };
const HOUR = 3600;
const DAY = 86400;

/** Rate for MockSwapAdapter: out = in * rate / 1e18. */
function rate(outPerInUnit, inDecimals, outDecimals) {
  return (ethers.parseUnits(String(outPerInUnit), outDecimals) * WAD) / 10n ** BigInt(inDecimals);
}

async function deployToken(holder, supply) {
  const t = await ethers.deployContract("MockERC20", ["Elystrike", "ESTK", 18]);
  await t.mint(holder.address, supply);
  return t;
}

/** Wrapped HYPE, the token (ESTK), a mock swap venue, BuyBurn and the FeeRouter. */
async function baseFixture() {
  const [admin, guardian, keeper, alice, bob, carol] = await ethers.getSigners();

  const whype = await ethers.deployContract("MockWETH");
  const swap = await ethers.deployContract("MockSwapAdapter");
  const tok = await deployToken(admin, EQ(1_000_000_000));
  const buyBurn = await ethers.deployContract("ElystrikeBuyBurn", [
    tok,
    swap,
    admin.address,
    guardian.address,
    keeper.address,
    3600,
    ethers.ZeroAddress,
  ]);
  const feeRouter = await ethers.deployContract("ElystrikeFeeRouter", [admin.address, buyBurn]);

  await tok.connect(admin).transfer(swap, EQ(100_000_000));
  await swap.setRate(whype, tok, rate(100, 18, 18));

  return { admin, guardian, keeper, alice, bob, carol, whype, swap, tok, buyBurn, feeRouter };
}

/** Wrapped HYPE for `user`, sent from their own balance. */
async function wrap(ctx, user, amount) {
  await ctx.whype.connect(user).deposit({ value: amount });
}

/** The options desk with one listed stock (AMD) and funded traders. */
async function deskFixture() {
  const ctx = await baseFixture();
  const { admin, guardian, whype, feeRouter } = ctx;
  const desk = await ethers.deployContract("ElystrikeOptions", [whype, feeRouter, admin.address, guardian.address, HYPE(1)]);
  const stock = await ethers.deployContract("MockERC20", ["AMD stock token", "AMD", 18]);
  await desk.connect(admin).setMarket(stock, true);
  for (const user of [ctx.alice, ctx.bob, ctx.carol]) {
    await stock.mint(user, EQ(1_000));
    await stock.connect(user).approve(desk, ethers.MaxUint256);
    await whype.connect(user).approve(desk, ethers.MaxUint256);
  }
  return { ...ctx, desk, amd: { stock } };
}

/** Writes an option from `writer` with sensible defaults (1 AMD, strike 160 HYPE, premium 5 HYPE, 1 day), returning its id. */
async function write(ctx, writer, o = {}) {
  const now = await time.latest();
  const a = {
    kind: CALL,
    token: ctx.amd.stock.target,
    size: EQ(1),
    strike: HYPE(160),
    premium: HYPE(5),
    expiry: now + DAY,
    buyBy: 0,
    ...o,
  };
  const value = a.value ?? (a.kind === PUT ? (a.size * a.strike + WAD - 1n) / WAD : 0n);
  const id = await ctx.desk.count();
  await ctx.desk.connect(writer).write(a.kind, a.token, a.size, a.strike, a.premium, a.expiry, a.buyBy, { value });
  return id;
}

module.exports = { HYPE, EQ, WAD, CALL, PUT, State, HOUR, DAY, rate, deployToken, baseFixture, deskFixture, wrap, write };
