const { expect } = require("chai");
const { ethers } = require("hardhat");
const { loadFixture, time } = require("@nomicfoundation/hardhat-network-helpers");
const { HYPE, EQ, deskFixture, write } = require("./fixtures");

const DELAY = 48n * 3600n;

describe("ElystrikeFeeRouter", function () {
  async function routerFixture() {
    const ctx = await deskFixture();
    const other = await ethers.deployContract("MockERC20", ["Other", "OTH", 18]);
    const [, , , , , , next, next2] = await ethers.getSigners();
    return { ...ctx, other, next, next2 };
  }

  describe("constructor", function () {
    it("stores the owner and destination", async function () {
      const { feeRouter, admin, buyBurn } = await loadFixture(routerFixture);
      expect(await feeRouter.owner()).to.equal(admin.address);
      expect(await feeRouter.buyBurn()).to.equal(await buyBurn.getAddress());
      expect(await feeRouter.pendingBuyBurn()).to.equal(ethers.ZeroAddress);
      expect(await feeRouter.pendingSince()).to.equal(0n);
      expect(await feeRouter.CHANGE_DELAY()).to.equal(DELAY);
    });

    it("rejects a zero destination and a zero owner", async function () {
      const { admin, buyBurn } = await loadFixture(routerFixture);
      const F = await ethers.getContractFactory("ElystrikeFeeRouter");
      await expect(F.deploy(admin.address, ethers.ZeroAddress)).to.be.revertedWithCustomError(F, "InvalidAddress");
      await expect(F.deploy(ethers.ZeroAddress, buyBurn)).to.be.revertedWithCustomError(F, "OwnableInvalidOwner");
    });
  });

  describe("routing", function () {
    it("lets anyone forward the whole balance to BuyBurn", async function () {
      const { feeRouter, whype, buyBurn, carol } = await loadFixture(routerFixture);
      await whype.mint(feeRouter, HYPE(123));
      expect(await feeRouter.connect(carol).route.staticCall(whype)).to.equal(HYPE(123));
      const before = await whype.balanceOf(buyBurn);
      await expect(feeRouter.connect(carol).route(whype))
        .to.emit(feeRouter, "Routed")
        .withArgs(await whype.getAddress(), await buyBurn.getAddress(), HYPE(123));
      expect((await whype.balanceOf(buyBurn)) - before).to.equal(HYPE(123));
      expect(await whype.balanceOf(feeRouter)).to.equal(0n);
      expect(await feeRouter.totalRouted(whype)).to.equal(HYPE(123));
    });

    it("is a no-op on an empty balance", async function () {
      const { feeRouter, whype, carol } = await loadFixture(routerFixture);
      expect(await feeRouter.connect(carol).route.staticCall(whype)).to.equal(0n);
      await expect(feeRouter.connect(carol).route(whype)).not.to.emit(feeRouter, "Routed");
      expect(await feeRouter.totalRouted(whype)).to.equal(0n);
    });

    it("accumulates totalRouted per token across calls", async function () {
      const { feeRouter, whype, other, bob } = await loadFixture(routerFixture);
      await whype.mint(feeRouter, HYPE(10));
      await feeRouter.connect(bob).route(whype);
      await whype.mint(feeRouter, HYPE(5));
      await feeRouter.connect(bob).route(whype);
      expect(await feeRouter.totalRouted(whype)).to.equal(HYPE(15));
      expect(await feeRouter.totalRouted(other)).to.equal(0n);
    });

    it("routes many tokens at once, skipping empty ones", async function () {
      const { feeRouter, whype, other, amd, buyBurn, bob } = await loadFixture(routerFixture);
      await whype.mint(feeRouter, HYPE(7));
      await other.mint(feeRouter, EQ(3));
      const tx = feeRouter.connect(bob).routeMany([whype, amd.stock, other]);
      await expect(tx)
        .to.emit(feeRouter, "Routed")
        .withArgs(await whype.getAddress(), await buyBurn.getAddress(), HYPE(7));
      await expect(tx)
        .to.emit(feeRouter, "Routed")
        .withArgs(await other.getAddress(), await buyBurn.getAddress(), EQ(3));
      expect(await whype.balanceOf(feeRouter)).to.equal(0n);
      expect(await other.balanceOf(buyBurn)).to.equal(EQ(3));
      expect(await feeRouter.totalRouted(amd.stock)).to.equal(0n);
      await feeRouter.connect(bob).routeMany([]);
    });

    it("forwards the options desk's fees end to end, and BuyBurn buys and burns ESTK with them", async function () {
      const ctx = await loadFixture(routerFixture);
      const { feeRouter, whype, buyBurn, tok, desk, admin, keeper, alice, bob, carol } = ctx;
      const id = await write(ctx, alice, { premium: HYPE(50) });
      await desk.connect(bob).buy(id, { value: HYPE(50) });
      expect(await whype.balanceOf(feeRouter)).to.equal(HYPE("0.5"));
      await feeRouter.connect(carol).route(whype);
      expect(await whype.balanceOf(buyBurn)).to.equal(HYPE("0.5"));
      await buyBurn.connect(admin).setInputLimit(whype, HYPE(10));
      const supply = await tok.totalSupply();
      await buyBurn.connect(keeper).buyAndBurn(whype, HYPE("0.5"), EQ(49), "0x");
      expect(supply - (await tok.totalSupply())).to.equal(EQ(50));
    });
  });

  describe("destination change", function () {
    it("only the owner can propose, execute or cancel", async function () {
      const { feeRouter, guardian, carol, next } = await loadFixture(routerFixture);
      for (const s of [guardian, carol]) {
        await expect(feeRouter.connect(s).proposeDestination(next.address))
          .to.be.revertedWithCustomError(feeRouter, "OwnableUnauthorizedAccount")
          .withArgs(s.address);
        await expect(feeRouter.connect(s).executeDestination()).to.be.revertedWithCustomError(
          feeRouter,
          "OwnableUnauthorizedAccount"
        );
        await expect(feeRouter.connect(s).cancelDestination()).to.be.revertedWithCustomError(
          feeRouter,
          "OwnableUnauthorizedAccount"
        );
      }
    });

    it("rejects a zero or unchanged destination", async function () {
      const { feeRouter, admin, buyBurn } = await loadFixture(routerFixture);
      await expect(feeRouter.connect(admin).proposeDestination(ethers.ZeroAddress)).to.be.revertedWithCustomError(
        feeRouter,
        "InvalidAddress"
      );
      await expect(feeRouter.connect(admin).proposeDestination(buyBurn)).to.be.revertedWithCustomError(
        feeRouter,
        "InvalidAddress"
      );
    });

    it("reverts execute and cancel when nothing is pending", async function () {
      const { feeRouter, admin } = await loadFixture(routerFixture);
      await expect(feeRouter.connect(admin).executeDestination()).to.be.revertedWithCustomError(
        feeRouter,
        "NothingPending"
      );
      await expect(feeRouter.connect(admin).cancelDestination()).to.be.revertedWithCustomError(
        feeRouter,
        "NothingPending"
      );
    });

    it("enforces the 48h delay, then redirects future routes", async function () {
      const { feeRouter, admin, whype, buyBurn, next, carol } = await loadFixture(routerFixture);
      const tx = await feeRouter.connect(admin).proposeDestination(next.address);
      const proposedAt = BigInt(await time.latest());
      await expect(tx).to.emit(feeRouter, "DestinationProposed").withArgs(next.address, proposedAt + DELAY);
      expect(await feeRouter.pendingBuyBurn()).to.equal(next.address);
      expect(await feeRouter.pendingSince()).to.equal(proposedAt);

      // routes keep going to the current destination while the change is pending
      await whype.mint(feeRouter, HYPE(1));
      await feeRouter.connect(carol).route(whype);
      expect(await whype.balanceOf(buyBurn)).to.be.gte(HYPE(1));
      expect(await whype.balanceOf(next)).to.equal(0n);

      await time.setNextBlockTimestamp(proposedAt + DELAY - 1n);
      await expect(feeRouter.connect(admin).executeDestination()).to.be.revertedWithCustomError(feeRouter, "NotReady");

      await time.setNextBlockTimestamp(proposedAt + DELAY);
      await expect(feeRouter.connect(admin).executeDestination())
        .to.emit(feeRouter, "DestinationChanged")
        .withArgs(await buyBurn.getAddress(), next.address);
      expect(await feeRouter.buyBurn()).to.equal(next.address);
      expect(await feeRouter.pendingBuyBurn()).to.equal(ethers.ZeroAddress);
      expect(await feeRouter.pendingSince()).to.equal(0n);
      await expect(feeRouter.connect(admin).executeDestination()).to.be.revertedWithCustomError(
        feeRouter,
        "NothingPending"
      );

      await whype.mint(feeRouter, HYPE(2));
      await expect(feeRouter.connect(carol).route(whype))
        .to.emit(feeRouter, "Routed")
        .withArgs(await whype.getAddress(), next.address, HYPE(2));
      expect(await whype.balanceOf(next)).to.equal(HYPE(2));
    });

    it("restarts the clock when a new destination is proposed", async function () {
      const { feeRouter, admin, next, next2 } = await loadFixture(routerFixture);
      await feeRouter.connect(admin).proposeDestination(next.address);
      await time.increase(DELAY - 10n);
      await feeRouter.connect(admin).proposeDestination(next2.address);
      const second = BigInt(await time.latest());
      await time.increase(20);
      await expect(feeRouter.connect(admin).executeDestination()).to.be.revertedWithCustomError(feeRouter, "NotReady");
      await time.setNextBlockTimestamp(second + DELAY);
      await feeRouter.connect(admin).executeDestination();
      expect(await feeRouter.buyBurn()).to.equal(next2.address);
    });

    it("lets the owner cancel a pending change", async function () {
      const { feeRouter, admin, buyBurn, next } = await loadFixture(routerFixture);
      await feeRouter.connect(admin).proposeDestination(next.address);
      await expect(feeRouter.connect(admin).cancelDestination())
        .to.emit(feeRouter, "DestinationProposalCancelled")
        .withArgs(next.address);
      expect(await feeRouter.pendingBuyBurn()).to.equal(ethers.ZeroAddress);
      expect(await feeRouter.pendingSince()).to.equal(0n);
      await time.increase(DELAY);
      await expect(feeRouter.connect(admin).executeDestination()).to.be.revertedWithCustomError(
        feeRouter,
        "NothingPending"
      );
      expect(await feeRouter.buyBurn()).to.equal(await buyBurn.getAddress());
    });
  });

  describe("ownership (two-step)", function () {
    it("hands control over only once the new owner accepts", async function () {
      const { feeRouter, admin, carol, bob, next } = await loadFixture(routerFixture);
      await feeRouter.connect(admin).transferOwnership(carol.address);
      expect(await feeRouter.owner()).to.equal(admin.address);
      expect(await feeRouter.pendingOwner()).to.equal(carol.address);
      await expect(feeRouter.connect(bob).acceptOwnership())
        .to.be.revertedWithCustomError(feeRouter, "OwnableUnauthorizedAccount")
        .withArgs(bob.address);
      await feeRouter.connect(carol).acceptOwnership();
      expect(await feeRouter.owner()).to.equal(carol.address);
      await expect(feeRouter.connect(admin).proposeDestination(next.address)).to.be.revertedWithCustomError(
        feeRouter,
        "OwnableUnauthorizedAccount"
      );
      await feeRouter.connect(carol).proposeDestination(next.address);
    });
  });
});
