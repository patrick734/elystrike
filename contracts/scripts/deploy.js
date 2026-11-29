// Deploys Elystrike.
//   Local demo (mock wrapped HYPE, stock tokens and swap venue, seeded): npx hardhat run scripts/deploy.js --network localhost
//   Elysium:                                                              npx hardhat run scripts/deploy.js --network elysium
// Live deploys read their roles from the environment: ADMIN_MULTISIG (the timelock's proposer and executor),
// GUARDIAN_MULTISIG and KEEPER_ADDRESS. launch.sh sets all of them.
const fs = require("fs");
const path = require("path");
const { ethers, network } = require("hardhat");
const config = require("../config/elysium.json");

// DEPLOY_LIVE=1 runs the live path against a local copy of the chain (FORK=1), as a rehearsal.
const LIVE = network.name === "elysium" || process.env.DEPLOY_LIVE === "1";
const REAL_ROLES = network.name === "elysium";
const L = config.launch;
const hype = (n) => ethers.parseEther(String(n));
const ADMIN = ethers.ZeroHash;

async function deploy(name, args = []) {
  const c = await ethers.deployContract(name, args);
  await c.waitForDeployment();
  console.log(`  ${name.padEnd(24)} ${await c.getAddress()}`);
  return c;
}

const send = async (p) => (await p).wait();

async function main() {
  const [deployer, ...rest] = await ethers.getSigners();
  const roles = REAL_ROLES
    ? { admin: required("ADMIN_MULTISIG"), guardian: required("GUARDIAN_MULTISIG"), keeper: required("KEEPER_ADDRESS") }
    : process.env.LOCAL_SINGLE_WALLET === "1"
      ? { admin: deployer.address, guardian: deployer.address, keeper: rest[2].address }
      : { admin: rest[0].address, guardian: rest[1].address, keeper: rest[2].address };

  console.log(`Deploying Elystrike to ${network.name} from ${deployer.address}`);
  const out = { network: network.name, chainId: Number((await ethers.provider.getNetwork()).chainId), roles, markets: {} };

  const timelock = await deploy("ElystrikeTimelock", [LIVE ? L.timelockDelaySeconds : 60, [roles.admin], [roles.admin], ethers.ZeroAddress]);
  out.timelock = await timelock.getAddress();
  out.block = (await timelock.deploymentTransaction().wait()).blockNumber;

  const env = LIVE ? await liveEnv() : await localEnv();
  out.whype = env.whype;

  // A live deploy normally goes out before the token launches on Montra: BuyBurn then starts without a token and
  // the deployer sets it once with set-token.sh. The local demo mints its own.
  const pendingToken = LIVE && !process.env.TOKEN_ADDRESS;
  const token = process.env.TOKEN_ADDRESS
    ? await existingToken(process.env.TOKEN_ADDRESS)
    : pendingToken
      ? null
      : await localToken(deployer, env.swap, env.whype, env.stocks);
  out.token = token ? await token.getAddress() : null;
  if (token) {
    const meta = await ethers.getContractAt(["function symbol() view returns (string)", "function name() view returns (string)"], token);
    out.tokenSymbol = await meta.symbol();
    out.tokenName = await meta.name();
  }
  out.tokenSetter = pendingToken ? deployer.address : null;
  if (pendingToken) console.log(`  ${"token".padEnd(24)} not yet: set it after the ${config.launchpad.name} launch with ./set-token.sh`);

  // Buy-and-burn path: wrapped HYPE fees, then the token's pool (registered once it trades, by ./govern.sh register-pool).
  const swap = LIVE ? await deploy("ElystrikeSwapAdapter", [deployer.address, config.uniswap.poolManager, env.whype]) : env.swap;
  out.swapAdapter = await swap.getAddress();

  const buyBurn = await deploy("ElystrikeBuyBurn", [
    token ?? ethers.ZeroAddress,
    swap,
    deployer.address,
    roles.guardian,
    roles.keeper,
    L.buyBurnMinIntervalSeconds,
    pendingToken ? deployer.address : ethers.ZeroAddress,
  ]);
  out.buyBurn = await buyBurn.getAddress();
  // Small runs: a young launchpad pool is thin, so big buys would move its price a lot.
  await send(buyBurn.setInputLimit(env.whype, hype(L.buyBurnMaxHypePerRun)));

  const feeRouter = await deploy("ElystrikeFeeRouter", [out.timelock, buyBurn]);
  out.feeRouter = await feeRouter.getAddress();

  const options = await deploy("ElystrikeOptions", [env.whype, feeRouter, deployer.address, roles.guardian, hype(L.options.minNotionalHype)]);
  out.options = await options.getAddress();
  if (L.options.feeBps !== 100) await send(options.setFee(L.options.feeBps));

  console.log("Markets");
  for (const [ticker, t] of Object.entries(env.stocks)) {
    await send(options.setMarket(t.address, true));
    out.markets[ticker] = { token: t.address, name: t.name };
  }
  const listed = Object.keys(out.markets);
  console.log(listed.length ? `  ${listed.length} listed on the options desk: ${listed.join(" ")}` : "  none listed yet (add them to config/elysium.json launch.markets)");

  if (!LIVE) await seedLocal(out, env, rest);

  // The dev wallet keeps the lister role: it can list and delist stocks (nothing else) without the timelock.
  await send(options.grantRole(await options.LISTER_ROLE(), LIVE ? roles.admin : deployer.address));
  out.lister = LIVE ? roles.admin : deployer.address;

  console.log("Handing governance to the timelock");
  for (const c of [buyBurn, options]) {
    await send(c.grantRole(ADMIN, out.timelock));
    await send(c.renounceRole(ADMIN, deployer.address));
  }
  if (LIVE) await send(swap.transferOwnership(out.timelock));
  out.pendingTimelockAcceptances = LIVE ? [out.swapAdapter] : [];

  const label = REAL_ROLES ? network.name : LIVE ? "fork" : network.name;
  const file = path.join(__dirname, "..", "deployments", `${label}.json`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(out, null, 2) + "\n");
  console.log(`\nWrote ${path.relative(process.cwd(), file)}`);
  if (LIVE) console.log("Next: the timelock accepts ownership of the swap adapter (./govern.sh handoff).");
}

/** BuyBurn burns with burn(uint256) where the token has it, and sends to the dead address otherwise. */
async function existingToken(address) {
  if (!ethers.isAddress(address)) throw new Error("TOKEN_ADDRESS is not a valid address");
  if ((await ethers.provider.getCode(address)) === "0x") throw new Error(`No contract at TOKEN_ADDRESS ${address}`);
  const token = await ethers.getContractAt("MockERC20", address);
  console.log(`  ${"token".padEnd(24)} ${address} (${await token.symbol()})`);
  return token;
}

async function localToken(deployer, swap, whype, stocks) {
  const t = await deploy("MockERC20", ["Elystrike", "ESTK", 18]);
  await send(t.mint(deployer.address, hype(1_000_000_000)));
  // The mock venue sells it at 0.001 HYPE, so the keeper's buy-and-burn has something to do locally.
  await send(t.mint(swap, hype(100_000_000)));
  await send(swap.setRate(whype, t, hype(1_000)));
  return t;
}

function required(name) {
  const v = process.env[name];
  if (!v || !ethers.isAddress(v)) throw new Error(`${name} must be set to an address for a live deploy`);
  return v;
}

/** The stock tokens to list, from config/elysium.json, each checked on-chain. */
async function liveEnv() {
  const stocks = {};
  for (const ticker of L.markets) {
    const t = config.stockTokens[ticker];
    if (!t || !ethers.isAddress(t.address)) throw new Error(`Market ${ticker} needs an address in config/elysium.json stockTokens`);
    if ((await ethers.provider.getCode(t.address)) === "0x") throw new Error(`No contract at ${ticker}'s address ${t.address}`);
    stocks[ticker] = { address: t.address, name: t.name };
  }
  return { whype: config.tokens.whype.address, stocks };
}

// Demo prices in HYPE, for the local desk only.
const DEMO = {
  wNVDAx: ["Wrapped NVIDIA xStock", 4.6],
  EQTSLA: ["EQX Tokenized TSLA", 9.8],
  wSPYx: ["Wrapped SP500 xStock", 16.4],
  EQAAPL: ["EQX Tokenized AAPL", 5.7],
  wQQQx: ["Wrapped Nasdaq xStock", 14.8],
};

async function localEnv() {
  console.log("Local demo: mock wrapped HYPE, stock tokens and swap venue");
  const whype = await deploy("MockWETH");
  const swap = await deploy("MockSwapAdapter");
  const stocks = {};
  for (const [ticker, [name, price]] of Object.entries(DEMO)) {
    const token = await ethers.deployContract("MockERC20", [name, ticker, 18]);
    stocks[ticker] = { address: await token.getAddress(), name, price, token };
  }
  console.log(`  ${Object.keys(stocks).length} mock stock tokens`);
  return { whype: await whype.getAddress(), whypeToken: whype, swap, stocks };
}

/** Gives the local demo something to show: calls and puts on several stocks, one of them already bought. */
async function seedLocal(out, env, [, , , demo, trader]) {
  console.log("Seeding the local demo");
  const H = 3600;
  const now = (await ethers.provider.getBlock("latest")).timestamp;
  const options = await ethers.getContractAt("ElystrikeOptions", out.options);
  const ceil2 = (n) => hype((Math.ceil(n * 100) / 100).toFixed(2));
  let first = null;
  for (const ticker of Object.keys(DEMO).slice(0, 4)) {
    const s = env.stocks[ticker];
    await send(s.token.mint(demo.address, hype(20)));
    await send(s.token.connect(demo).approve(options, ethers.MaxUint256));
    const expiry = now + 14 * 24 * H;
    const strikeCall = ceil2(s.price * 1.08);
    const strikePut = ceil2(s.price * 0.92);
    const id = await options.count();
    await send(options.connect(demo).write(0, s.address, hype(2), strikeCall, ceil2(s.price * 2 * 0.018), expiry, 0));
    await send(options.connect(demo).write(1, s.address, hype(2), strikePut, ceil2(s.price * 2 * 0.015), expiry, 0, { value: strikePut * 2n }));
    if (first === null) first = id;
  }
  const o = await options.get(first);
  await send(options.connect(trader).buy(first, { value: o.premium }));
  out.demoUser = demo.address;
  out.demoTrader = trader.address;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
