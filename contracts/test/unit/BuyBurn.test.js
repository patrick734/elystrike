const { expect } = require("chai");
const { loadFixture, time } = require("@nomicfoundation/hardhat-network-helpers");
const { ethers } = require("hardhat");
const { HYPE, EQ, rate, baseFixture } = require("./fixtures");

describe("FeeRouter and BuyBurn", function () {
  async function withFees() {
    const ctx = await baseFixture();
    // 300 HYPE of desk fees waiting in the FeeRouter.
    await ctx.whype.mint(ctx.feeRouter, HYPE(300));
    await ctx.buyBurn.connect(ctx.admin).setInputLimit(ctx.whype, HYPE(500));
    return ctx;
  }

  it("routes the whole protocol share to BuyBurn", async function () {
    const ctx = await loadFixture(withFees);
    await ctx.feeRouter.route(ctx.whype);
    expect(await ctx.whype.balanceOf(ctx.buyBurn)).to.equal(HYPE(300));
    expect(await ctx.feeRouter.totalRouted(ctx.whype)).to.equal(HYPE(300));
  });

  it("buys TOKEN with fees and burns it", async function () {
    const ctx = await loadFixture(withFees);
    await ctx.feeRouter.route(ctx.whype);
    const supplyBefore = await ctx.tok.totalSupply();

    await ctx.buyBurn.connect(ctx.keeper).buyAndBurn(ctx.whype, HYPE(300), EQ(29_000), "0x");

    expect(supplyBefore - (await ctx.tok.totalSupply())).to.equal(EQ(30_000));
    expect(await ctx.buyBurn.totalBurned()).to.equal(EQ(30_000));
    expect(await ctx.tok.balanceOf(ctx.buyBurn)).to.equal(0);
  });

  it("bounds each run by input cap, interval, keeper role and halt", async function () {
    const ctx = await loadFixture(withFees);
    await ctx.feeRouter.route(ctx.whype);
    const d = ctx.buyBurn;

    await expect(d.connect(ctx.alice).buyAndBurn(ctx.whype, HYPE(10), 1, "0x")).to.be.reverted;
    await expect(d.connect(ctx.keeper).buyAndBurn(ctx.whype, HYPE(501), 1, "0x")).to.be.revertedWithCustomError(d, "OverLimit");
    await expect(d.connect(ctx.keeper).buyAndBurn(ctx.whype, HYPE(10), 0, "0x")).to.be.revertedWithCustomError(d, "OverLimit");

    await d.connect(ctx.keeper).buyAndBurn(ctx.whype, HYPE(100), 1, "0x");
    await expect(d.connect(ctx.keeper).buyAndBurn(ctx.whype, HYPE(100), 1, "0x")).to.be.revertedWithCustomError(d, "TooSoon");

    await time.increase(3600);
    await d.connect(ctx.guardian).halt();
    await expect(d.connect(ctx.keeper).buyAndBurn(ctx.whype, HYPE(100), 1, "0x")).to.be.revertedWithCustomError(d, "IsHalted");
    await expect(d.connect(ctx.guardian).resume()).to.be.reverted;
    await d.connect(ctx.admin).resume();
    await d.connect(ctx.keeper).buyAndBurn(ctx.whype, HYPE(100), 1, "0x");
  });

  it("sends to the dead address when the token has no burn", async function () {
    const ctx = await loadFixture(withFees);
    const plain = await ethers.deployContract("MockPlainToken");
    await plain.mint(ctx.swap, EQ(1_000_000));
    await ctx.swap.setRate(ctx.whype, plain, rate(100, 18, 18));
    const d = await ethers.deployContract("ElystrikeBuyBurn", [plain, ctx.swap, ctx.admin.address, ctx.guardian.address, ctx.keeper.address, 0, ethers.ZeroAddress]);
    await ctx.whype.mint(d, HYPE(3));
    await d.connect(ctx.admin).setInputLimit(ctx.whype, HYPE(3));
    await expect(d.connect(ctx.keeper).buyAndBurn(ctx.whype, HYPE(3), EQ(300), "0x")).to.emit(d, "Burned").withArgs(EQ(300), EQ(300));
    expect(await plain.balanceOf("0x000000000000000000000000000000000000dEaD")).to.equal(EQ(300));
    expect(await plain.balanceOf(d)).to.equal(0);
  });

  it("burns TOKEN sent to it directly", async function () {
    const ctx = await loadFixture(withFees);
    await ctx.tok.connect(ctx.admin).transfer(ctx.buyBurn, EQ(5));
    await ctx.buyBurn.connect(ctx.bob).burnHeld();
    expect(await ctx.buyBurn.totalBurned()).to.equal(EQ(5));
  });

  it("delays FeeRouter destination changes by 48 hours", async function () {
    const ctx = await loadFixture(withFees);
    const r = ctx.feeRouter;
    await r.connect(ctx.admin).proposeDestination(ctx.carol.address);
    await expect(r.connect(ctx.admin).executeDestination()).to.be.revertedWithCustomError(r, "NotReady");
    await time.increase(48 * 3600);
    await r.connect(ctx.admin).executeDestination();
    expect(await r.buyBurn()).to.equal(ctx.carol.address);
  });
});
