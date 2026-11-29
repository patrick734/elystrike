const { expect } = require("chai");
const { ethers } = require("hardhat");
const { loadFixture, time } = require("@nomicfoundation/hardhat-network-helpers");
const { CALL, PUT, State, HOUR, DAY, deskFixture, write, wrap, HYPE, EQ } = require("./fixtures");

describe("ElystrikeOptions", function () {
  describe("writing", function () {
    it("locks the tokens for a covered call and records the terms", async function () {
      const ctx = await loadFixture(deskFixture);
      const { desk, alice, amd } = ctx;
      const before = await amd.stock.balanceOf(alice);
      const id = await write(ctx, alice, { size: EQ(2), strike: HYPE(170), premium: HYPE(9) });
      expect(await amd.stock.balanceOf(alice)).to.equal(before - EQ(2));
      expect(await amd.stock.balanceOf(desk)).to.equal(EQ(2));
      const o = await desk.get(id);
      expect(o.writer).to.equal(alice.address);
      expect(o.state).to.equal(State.Offered);
      expect(o.collateral).to.equal(EQ(2));
      expect(o.feeBps).to.equal(100n);
      expect(o.buyBy).to.equal(o.expiry);
      expect(await desk.idsOf(alice)).to.deep.equal([id]);
      expect(await desk.strikeValue(id)).to.equal(HYPE(340));
    });

    it("locks strike x size in HYPE for a cash-secured put, sent as native HYPE, rounding up", async function () {
      const ctx = await loadFixture(deskFixture);
      const { desk, alice, whype } = ctx;
      // 1/3 token at 150 HYPE + 1 wei: 50.000.. rounds up
      const size = 333333333333333333n;
      const strike = HYPE(150) + 1n;
      const due = (size * strike + 10n ** 18n - 1n) / 10n ** 18n;
      const id = await desk.count();
      await expect(
        desk.connect(alice).write(PUT, ctx.amd.stock, size, strike, HYPE(1), (await time.latest()) + DAY, 0, { value: due }),
      ).to.changeEtherBalances([alice, desk], [-due, 0]);
      expect((await desk.get(id)).collateral).to.equal(due);
      expect(await whype.balanceOf(desk)).to.equal(due);
    });

    it("also takes put collateral as wrapped HYPE when no HYPE is sent", async function () {
      const ctx = await loadFixture(deskFixture);
      const { desk, alice, whype } = ctx;
      await wrap(ctx, alice, HYPE(200));
      await write(ctx, alice, { kind: PUT, value: 0n });
      expect(await whype.balanceOf(alice)).to.equal(HYPE(40));
      expect(await whype.balanceOf(desk)).to.equal(HYPE(160));
    });

    it("rejects HYPE sent with a call, and the wrong amount with a put", async function () {
      const ctx = await loadFixture(deskFixture);
      const { desk, alice } = ctx;
      await expect(write(ctx, alice, { value: 1n })).to.be.revertedWithCustomError(desk, "WrongValue");
      await expect(write(ctx, alice, { kind: PUT, value: HYPE(159) })).to.be.revertedWithCustomError(desk, "WrongValue");
    });

    it("rejects bad terms", async function () {
      const ctx = await loadFixture(deskFixture);
      const { desk, alice, amd } = ctx;
      const now = await time.latest();
      const ok = { kind: CALL, size: EQ(1), strike: HYPE(160), premium: HYPE(5), expiry: now + DAY, buyBy: 0 };
      const go = (o) => desk.connect(alice).write(o.kind, amd.stock, o.size, o.strike, o.premium, o.expiry, o.buyBy);
      await expect(go({ ...ok, kind: 2 })).to.be.revertedWithCustomError(desk, "BadTerms");
      await expect(go({ ...ok, size: 0 })).to.be.revertedWithCustomError(desk, "BadTerms");
      await expect(go({ ...ok, strike: 0 })).to.be.revertedWithCustomError(desk, "BadTerms");
      await expect(go({ ...ok, premium: 0 })).to.be.revertedWithCustomError(desk, "BadTerms");
      await expect(go({ ...ok, expiry: now + 30 * 60 })).to.be.revertedWithCustomError(desk, "BadTerms");
      await expect(go({ ...ok, expiry: now + 181 * DAY })).to.be.revertedWithCustomError(desk, "BadTerms");
      await expect(go({ ...ok, buyBy: now - 1 })).to.be.revertedWithCustomError(desk, "BadTerms");
      await expect(go({ ...ok, buyBy: ok.expiry + 1 })).to.be.revertedWithCustomError(desk, "BadTerms");
      // below the 1 HYPE minimum notional
      await expect(go({ ...ok, size: EQ("0.005") })).to.be.revertedWithCustomError(desk, "BadTerms");
      await expect(desk.connect(alice).write(0, ctx.whype, EQ(1), HYPE(1), HYPE(1), ok.expiry, 0)).to.be.revertedWithCustomError(
        desk,
        "UnknownMarket",
      );
    });

    it("refuses tokens that arrive short", async function () {
      const ctx = await loadFixture(deskFixture);
      const { desk, admin, alice } = ctx;
      const fee = await ethers.deployContract("MockFeeToken");
      await fee.mint(alice, EQ(10));
      await fee.connect(alice).approve(desk, ethers.MaxUint256);
      await desk.connect(admin).setMarket(fee, true);
      await expect(write(ctx, alice, { token: fee.target })).to.be.revertedWithCustomError(desk, "ShortTransfer");
    });

    it("stops new writes on delisted markets but leaves existing options alone", async function () {
      const ctx = await loadFixture(deskFixture);
      const { desk, admin, alice, bob, amd } = ctx;
      const id = await write(ctx, alice);
      await desk.connect(admin).setMarket(amd.stock, false);
      await expect(write(ctx, alice)).to.be.revertedWithCustomError(desk, "UnknownMarket");
      await desk.connect(bob).buy(id, { value: HYPE(5) });
      await desk.connect(bob).exercise(id, { value: HYPE(160) });
      expect(await desk.tokens()).to.deep.equal([amd.stock.target]);
    });
  });

  describe("buying", function () {
    it("pays the premium to the writer in HYPE, less the fee to the FeeRouter as wrapped HYPE", async function () {
      const ctx = await loadFixture(deskFixture);
      const { desk, alice, bob, whype, feeRouter } = ctx;
      const id = await write(ctx, alice, { premium: HYPE(8) });
      const tx = desk.connect(bob).buy(id, { value: HYPE(8) });
      await expect(tx).to.emit(desk, "Bought").withArgs(id, bob.address, HYPE(8), HYPE("0.08"));
      await expect(tx).to.changeEtherBalances([bob, alice], [-HYPE(8), HYPE("7.92")]);
      expect(await whype.balanceOf(feeRouter)).to.equal(HYPE("0.08"));
      const o = await desk.get(id);
      expect(o.state).to.equal(State.Active);
      expect(o.holder).to.equal(bob.address);
    });

    it("also takes the premium as wrapped HYPE", async function () {
      const ctx = await loadFixture(deskFixture);
      const { desk, alice, bob, whype } = ctx;
      const id = await write(ctx, alice);
      await wrap(ctx, bob, HYPE(5));
      await expect(desk.connect(bob).buy(id)).to.changeEtherBalance(alice, HYPE("4.95"));
      expect(await whype.balanceOf(bob)).to.equal(0);
    });

    it("cannot be bought twice, by the writer, after the buying window, or for the wrong amount", async function () {
      const ctx = await loadFixture(deskFixture);
      const { desk, alice, bob, carol } = ctx;
      const id = await write(ctx, alice);
      await expect(desk.connect(alice).buy(id, { value: HYPE(5) })).to.be.revertedWithCustomError(desk, "NotAllowed");
      await expect(desk.connect(bob).buy(id, { value: HYPE(4) })).to.be.revertedWithCustomError(desk, "WrongValue");
      await desk.connect(bob).buy(id, { value: HYPE(5) });
      await expect(desk.connect(carol).buy(id, { value: HYPE(5) })).to.be.revertedWithCustomError(desk, "WrongState");

      const now = await time.latest();
      const late = await write(ctx, alice, { buyBy: now + 2 * HOUR });
      await time.increase(3 * HOUR);
      await expect(desk.connect(bob).buy(late, { value: HYPE(5) })).to.be.revertedWithCustomError(desk, "TooLate");
      await expect(desk.connect(bob).buy(99, { value: HYPE(5) })).to.be.revertedWithCustomError(desk, "UnknownOption");
    });

    it("keeps the fee an option was written with", async function () {
      const ctx = await loadFixture(deskFixture);
      const { desk, admin, alice, bob, whype, feeRouter } = ctx;
      const id = await write(ctx, alice, { premium: HYPE(10) });
      await desk.connect(admin).setFee(300);
      await desk.connect(bob).buy(id, { value: HYPE(10) });
      expect(await whype.balanceOf(feeRouter)).to.equal(HYPE("0.1"));
      await expect(desk.connect(admin).setFee(301)).to.be.revertedWithCustomError(desk, "InvalidConfig");
    });
  });

  describe("exercise", function () {
    it("call: the holder pays the strike value in HYPE and receives the tokens", async function () {
      const ctx = await loadFixture(deskFixture);
      const { desk, alice, bob, amd } = ctx;
      const id = await write(ctx, alice, { size: EQ(2), strike: HYPE(150) });
      await desk.connect(bob).buy(id, { value: HYPE(5) });
      const before = await amd.stock.balanceOf(bob);
      const tx = desk.connect(bob).exercise(id, { value: HYPE(300) });
      await expect(tx).to.emit(desk, "Exercised").withArgs(id, bob.address);
      await expect(tx).to.changeEtherBalances([bob, alice, desk], [-HYPE(300), HYPE(300), 0]);
      expect((await amd.stock.balanceOf(bob)) - before).to.equal(EQ(2));
      expect(await amd.stock.balanceOf(desk)).to.equal(0);
      expect((await desk.get(id)).state).to.equal(State.Exercised);
    });

    it("put: the holder delivers the tokens and receives the locked HYPE", async function () {
      const ctx = await loadFixture(deskFixture);
      const { desk, alice, bob, amd, whype } = ctx;
      const id = await write(ctx, alice, { kind: PUT, size: EQ(3), strike: HYPE(100) });
      await desk.connect(bob).buy(id, { value: HYPE(5) });
      const writerStock = await amd.stock.balanceOf(alice);
      await expect(desk.connect(bob).exercise(id)).to.changeEtherBalance(bob, HYPE(300));
      expect((await amd.stock.balanceOf(alice)) - writerStock).to.equal(EQ(3));
      expect(await whype.balanceOf(desk)).to.equal(0);
      await expect(desk.connect(bob).exercise(id)).to.be.revertedWithCustomError(desk, "WrongState");
    });

    it("rejects HYPE sent with a put exercise and the wrong amount for a call", async function () {
      const ctx = await loadFixture(deskFixture);
      const { desk, alice, bob } = ctx;
      const put = await write(ctx, alice, { kind: PUT });
      await desk.connect(bob).buy(put, { value: HYPE(5) });
      await expect(desk.connect(bob).exercise(put, { value: 1n })).to.be.revertedWithCustomError(desk, "WrongValue");
      const call = await write(ctx, alice);
      await desk.connect(bob).buy(call, { value: HYPE(5) });
      await expect(desk.connect(bob).exercise(call, { value: HYPE(159) })).to.be.revertedWithCustomError(desk, "WrongValue");
    });

    it("is for the holder only and only before expiry", async function () {
      const ctx = await loadFixture(deskFixture);
      const { desk, alice, bob, carol } = ctx;
      const id = await write(ctx, alice);
      await expect(desk.connect(bob).exercise(id, { value: HYPE(160) })).to.be.revertedWithCustomError(desk, "WrongState");
      await desk.connect(bob).buy(id, { value: HYPE(5) });
      await expect(desk.connect(carol).exercise(id, { value: HYPE(160) })).to.be.revertedWithCustomError(desk, "NotAllowed");
      await time.increase(DAY);
      await expect(desk.connect(bob).exercise(id, { value: HYPE(160) })).to.be.revertedWithCustomError(desk, "TooLate");
    });

    it("transfers to a new holder who can then exercise", async function () {
      const ctx = await loadFixture(deskFixture);
      const { desk, alice, bob, carol } = ctx;
      const id = await write(ctx, alice);
      await desk.connect(bob).buy(id, { value: HYPE(5) });
      await expect(desk.connect(bob).transfer(id, carol)).to.emit(desk, "Transferred").withArgs(id, bob.address, carol.address);
      await expect(desk.connect(bob).exercise(id, { value: HYPE(160) })).to.be.revertedWithCustomError(desk, "NotAllowed");
      await desk.connect(carol).exercise(id, { value: HYPE(160) });
      await expect(desk.connect(carol).transfer(id, bob)).to.be.revertedWithCustomError(desk, "WrongState");
    });
  });

  describe("expiry and cancelling", function () {
    it("returns collateral to the writer after expiry; anyone may call", async function () {
      const ctx = await loadFixture(deskFixture);
      const { desk, alice, bob, carol, amd } = ctx;
      const call = await write(ctx, alice);
      const put = await write(ctx, alice, { kind: PUT });
      await desk.connect(bob).buy(call, { value: HYPE(5) });
      await desk.connect(bob).buy(put, { value: HYPE(5) });
      await expect(desk.connect(carol).expire(call)).to.be.revertedWithCustomError(desk, "TooEarly");
      await time.increase(DAY);
      const stock = await amd.stock.balanceOf(alice);
      await expect(desk.connect(carol).expire(call)).to.emit(desk, "Expired").withArgs(call);
      expect((await amd.stock.balanceOf(alice)) - stock).to.equal(EQ(1));
      await expect(desk.connect(carol).expire(put)).to.changeEtherBalance(alice, HYPE(160));
      await expect(desk.connect(carol).expire(put)).to.be.revertedWithCustomError(desk, "WrongState");
    });

    it("an unsold offer is cancelled by its writer at any time, or by anyone after expiry", async function () {
      const ctx = await loadFixture(deskFixture);
      const { desk, alice, bob } = ctx;
      const a = await write(ctx, alice, { kind: PUT });
      await expect(desk.connect(bob).cancel(a)).to.be.revertedWithCustomError(desk, "NotAllowed");
      const tx = desk.connect(alice).cancel(a);
      await expect(tx).to.emit(desk, "Cancelled").withArgs(a);
      await expect(tx).to.changeEtherBalance(alice, HYPE(160));
      const b = await write(ctx, alice);
      await time.increase(DAY);
      await expect(desk.connect(bob).expire(b)).to.emit(desk, "Cancelled").withArgs(b);
      await expect(desk.connect(alice).cancel(b)).to.be.revertedWithCustomError(desk, "WrongState");
    });

    it("pausing stops writes and purchases only", async function () {
      const ctx = await loadFixture(deskFixture);
      const { desk, admin, guardian, alice, bob } = ctx;
      const offered = await write(ctx, alice);
      const held = await write(ctx, alice);
      await desk.connect(bob).buy(held, { value: HYPE(5) });
      await expect(desk.connect(admin).pause()).to.be.revertedWithCustomError(desk, "AccessControlUnauthorizedAccount");
      await desk.connect(guardian).pause();
      await expect(write(ctx, alice)).to.be.revertedWithCustomError(desk, "EnforcedPause");
      await expect(desk.connect(bob).buy(offered, { value: HYPE(5) })).to.be.revertedWithCustomError(desk, "EnforcedPause");
      await desk.connect(bob).exercise(held, { value: HYPE(160) });
      await desk.connect(alice).cancel(offered);
      await expect(desk.connect(guardian).unpause()).to.be.revertedWithCustomError(desk, "AccessControlUnauthorizedAccount");
      await desk.connect(admin).unpause();
      await write(ctx, alice);
    });
  });

  describe("payments that cannot be delivered", function () {
    async function walletWriter() {
      const ctx = await deskFixture();
      const wallet = await ethers.deployContract("MockWallet");
      await ctx.amd.stock.mint(wallet, EQ(10));
      const approve = ctx.amd.stock.interface.encodeFunctionData("approve", [ctx.desk.target, ethers.MaxUint256]);
      await wallet.exec(ctx.amd.stock, 0, approve);
      const expiry = (await time.latest()) + DAY;
      const data = ctx.desk.interface.encodeFunctionData("write", [CALL, ctx.amd.stock.target, EQ(1), HYPE(160), HYPE(5), expiry, 0]);
      await wallet.exec(ctx.desk, 0, data);
      return { ...ctx, wallet, id: 0n };
    }

    it("keeps HYPE a wallet refuses as wrapped HYPE it can claim, without blocking the buyer", async function () {
      const ctx = await loadFixture(walletWriter);
      const { desk, wallet, bob, whype, id } = ctx;
      await wallet.setMode(1); // refuse HYPE
      await expect(desk.connect(bob).buy(id, { value: HYPE(5) }))
        .to.emit(desk, "Owed")
        .withArgs(whype.target, wallet.target, HYPE("4.95"));
      expect(await desk.owed(whype, wallet)).to.equal(HYPE("4.95"));
      await wallet.exec(desk, 0, desk.interface.encodeFunctionData("claim", [whype.target]));
      expect(await whype.balanceOf(wallet)).to.equal(HYPE("4.95"));
      expect(await desk.owed(whype, wallet)).to.equal(0);
      await expect(desk.connect(bob).claim(whype)).to.be.revertedWithCustomError(desk, "NothingOwed");
    });

    it("a writer that burns gas when paid can't stop its call from being exercised", async function () {
      const ctx = await loadFixture(walletWriter);
      const { desk, wallet, bob, whype, amd, id } = ctx;
      await desk.connect(bob).buy(id, { value: HYPE(5) });
      await wallet.setMode(2); // burn all gas on receive
      await desk.connect(bob).exercise(id, { value: HYPE(160), gasLimit: 1_000_000 });
      expect(await amd.stock.balanceOf(bob)).to.equal(EQ(1_001));
      expect(await desk.owed(whype, wallet)).to.equal(HYPE(160));
    });

    it("books blocked token payouts as owed", async function () {
      const ctx = await loadFixture(deskFixture);
      const { desk, alice, bob, amd } = ctx;
      const id = await write(ctx, alice);
      await desk.connect(bob).buy(id, { value: HYPE(5) });
      await amd.stock.setBlocked(bob, true);
      await desk.connect(bob).exercise(id, { value: HYPE(160) });
      expect(await desk.owed(amd.stock, bob)).to.equal(EQ(1));
      await amd.stock.setBlocked(bob, false);
      await desk.connect(bob).claim(amd.stock);
      expect(await amd.stock.balanceOf(bob)).to.equal(EQ(1_001));
    });

    it("holds exactly what it owes: collateral plus booked payments", async function () {
      const ctx = await loadFixture(walletWriter);
      const { desk, wallet, alice, bob, carol, whype, amd } = ctx;
      await wallet.setMode(1);
      await desk.connect(bob).buy(0, { value: HYPE(5) });
      const put = await write(ctx, alice, { kind: PUT, size: EQ(2), strike: HYPE(90) });
      await desk.connect(carol).buy(put, { value: HYPE(5) });
      const call = await write(ctx, carol, { size: EQ(3) });
      expect(await whype.balanceOf(desk)).to.equal(HYPE(180) + (await desk.owed(whype, wallet)));
      expect(await amd.stock.balanceOf(desk)).to.equal(EQ(4));
      expect(await ethers.provider.getBalance(desk)).to.equal(0);
      await desk.connect(carol).cancel(call);
      expect(await amd.stock.balanceOf(desk)).to.equal(EQ(1));
    });
  });

  it("takes native HYPE only from wrapped HYPE", async function () {
    const ctx = await loadFixture(deskFixture);
    await expect(ctx.alice.sendTransaction({ to: ctx.desk, value: 1n })).to.be.revertedWithCustomError(ctx.desk, "WrongValue");
  });

  it("lists options in pages", async function () {
    const ctx = await loadFixture(deskFixture);
    const { desk, alice } = ctx;
    for (let i = 0; i < 5; i++) await write(ctx, alice, { premium: HYPE(i + 1) });
    expect(await desk.count()).to.equal(5n);
    const page = await desk.list(1, 3);
    expect(page.map((o) => o.premium)).to.deep.equal([HYPE(2), HYPE(3)]);
    expect((await desk.list(4, 99)).length).to.equal(1);
    expect((await desk.list(9, 12)).length).to.equal(0);
  });

  it("a lister can list and delist markets, and nothing else", async function () {
    const ctx = await loadFixture(deskFixture);
    const { desk, admin, alice, bob } = ctx;
    const nvda = await ethers.deployContract("MockERC20", ["NVIDIA stock token", "NVDA", 18]);
    await expect(desk.connect(bob).setMarket(nvda, true)).to.be.revertedWithCustomError(desk, "AccessControlUnauthorizedAccount");
    await desk.connect(admin).grantRole(await desk.LISTER_ROLE(), bob);
    await expect(desk.connect(bob).setMarket(nvda, true)).to.emit(desk, "MarketSet").withArgs(nvda.target, true);
    expect((await desk.markets(nvda)).listed).to.equal(true);
    await expect(desk.connect(bob).setFee(50)).to.be.revertedWithCustomError(desk, "AccessControlUnauthorizedAccount");
    await expect(desk.connect(bob).setMinNotional(0)).to.be.revertedWithCustomError(desk, "AccessControlUnauthorizedAccount");
    await expect(desk.connect(bob).unpause()).to.be.revertedWithCustomError(desk, "AccessControlUnauthorizedAccount");
    await desk.connect(admin).revokeRole(await desk.LISTER_ROLE(), bob);
    await expect(desk.connect(bob).setMarket(nvda, false)).to.be.revertedWithCustomError(desk, "AccessControlUnauthorizedAccount");
    void alice;
  });

  it("only the admin lists markets and sets limits", async function () {
    const ctx = await loadFixture(deskFixture);
    const { desk, admin, alice, whype } = ctx;
    await expect(desk.connect(alice).setMarket(whype, true)).to.be.revertedWithCustomError(desk, "AccessControlUnauthorizedAccount");
    await expect(desk.connect(admin).setMarket(whype, true)).to.be.revertedWithCustomError(desk, "InvalidConfig");
    await expect(desk.connect(admin).setMarket(ethers.ZeroAddress, true)).to.be.revertedWithCustomError(desk, "InvalidConfig");
    await expect(desk.connect(alice).setMinNotional(0)).to.be.revertedWithCustomError(desk, "AccessControlUnauthorizedAccount");
    await expect(desk.connect(admin).setMinNotional(HYPE(2))).to.emit(desk, "MinNotionalSet").withArgs(HYPE(2));
    await expect(write(ctx, alice, { strike: HYPE("1.5") })).to.be.revertedWithCustomError(desk, "BadTerms");
  });
});
