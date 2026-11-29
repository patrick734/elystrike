// End-to-end check of the keeper against a local Hardhat node running the seeded demo deployment.
//
// First terminal:   cd contracts && npx hardhat node --port 8547
// Second terminal:  cd contracts && npx hardhat run scripts/deploy.js --network keeper
//                   cd ../keeper && npm run smoke
//
// Refuses to run on anything but a Hardhat chain (31337): it moves time.
const path = require("path");
const { spawnSync } = require("child_process");
const { ethers } = require("ethers");

const RPC_URL = process.env.RPC_URL || "http://127.0.0.1:8547";
const NETWORK = process.env.KEEPER_NETWORK || "keeper";
// Hardhat's well-known dev accounts (not secrets): #3 is the keeper deploy.js sets on local chains, #5 trades.
const HARDHAT_KEEPER_KEY = "0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6";
const HARDHAT_ACCOUNT_5 = "0x8b3a350cf5c34c9194ca85829a2df0ec3153be0318b5e2d3348e872092edffba";

process.env.KEEPER_NETWORK = NETWORK;
const { loadDeployment } = require("../src/config");
const abis = require("../src/abis");

let failures = 0;
const check = (ok, msg) => {
  console.log(`${ok ? "  PASS" : "  FAIL"} ${msg}`);
  if (!ok) failures++;
};

function runKeeper(label, extraEnv = {}) {
  console.log(`\n===== keeper --once (${label}) =====`);
  const r = spawnSync(process.execPath, [path.join(__dirname, "..", "src", "index.js"), "--once"], {
    env: { ...process.env, RPC_URL, KEEPER_NETWORK: NETWORK, KEEPER_CONFIG: path.join(__dirname, "smoke.config.json"), ...extraEnv },
    encoding: "utf8",
  });
  const out = (r.stdout || "") + (r.stderr || "");
  process.stdout.write(out);
  if (r.status !== 0) {
    console.log(`  FAIL keeper exited with ${r.status}`);
    failures++;
  }
  return out;
}

async function main() {
  const provider = new ethers.JsonRpcProvider(RPC_URL);
  if (Number((await provider.getNetwork()).chainId) !== 31337) throw new Error("smoke test only runs against a local Hardhat node");
  const dep = loadDeployment(NETWORK);
  const live = { DRY_RUN: "0", KEEPER_PRIVATE_KEY: HARDHAT_KEEPER_KEY };
  const desk = new ethers.Contract(dep.options, abis.Options, provider);
  const tok = new ethers.Contract(dep.token, [...abis.ERC20, "function totalSupply() view returns (uint256)"], provider);
  const whype = new ethers.Contract(dep.whype, abis.ERC20, provider);
  const warp = async (seconds) => {
    await provider.send("evm_increaseTime", [seconds]);
    await provider.send("evm_mine", []);
  };

  // 1. Dry run: simulates everything, sends nothing.
  const block = await provider.getBlockNumber();
  const dry = runKeeper("dry run");
  check(/DRY_RUN|nothing to|no fees/.test(dry), "dry run simulates");
  check((await provider.getBlockNumber()) === block, "dry run sent nothing");

  // 2. Buy a few more offers, so fees wait in the FeeRouter.
  const trader = new ethers.NonceManager(new ethers.Wallet(HARDHAT_ACCOUNT_5, provider));
  const all = await desk.list(0, await desk.count());
  let bought = 0;
  for (let id = 0; id < all.length && bought < 3; id++) {
    if (all[id].state !== 1n) continue;
    await (await desk.connect(trader).buy(id, { value: all[id].premium })).wait();
    bought++;
  }
  check(bought > 0 && (await whype.balanceOf(dep.feeRouter)) > 0n, `fees from ${bought} sale(s) wait in the FeeRouter`);

  // 3. Live: fees routed, bought and burned.
  const supplyBefore = await tok.totalSupply();
  const out = runKeeper("live, fees waiting", live);
  check((await whype.balanceOf(dep.feeRouter)) === 0n, "FeeRouter forwarded the fees");
  check(/buying and burning/.test(out) && (await tok.totalSupply()) < supplyBefore, "fees bought and burned some ESTK");

  // 4. Past the desk's 14-day options: their writers get the collateral back.
  await warp(15 * 24 * 3600);
  runKeeper("live, after expiry", live);
  const after = await desk.list(0, await desk.count());
  check(after.every((o) => o.state !== 1n && o.state !== 2n), "every expired option returned its collateral");
  check((await provider.getBalance(dep.options)) === 0n && (await whype.balanceOf(dep.options)) === 0n, "the desk holds no HYPE afterwards");

  console.log(failures ? `\n${failures} smoke check(s) FAILED` : "\nsmoke test passed");
  process.exit(failures ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
