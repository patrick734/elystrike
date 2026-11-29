// Registers the Elystrike token's Uniswap v4 pool on the swap adapter once the token trades on the launchpad, which
// is what lets BuyBurn buy and burn it. Finds the pool on-chain (the PoolManager's Initialize events for the token
// against native or wrapped HYPE), picks the deepest one, and allowlists its hook in the same step. Read-only here;
// register-pool-send.js sends it.
// Before the timelock owns the adapter it prints one direct transaction for the deployer; after, the timelock
// proposer's schedule and execute pair.
//   node scripts/register-pool.js [deployments/elysium.json]
const fs = require("fs");
const path = require("path");
const { ethers } = require("ethers");
const config = require("../config/elysium.json");

const RPC = process.env.ELYSIUM_RPC_URL || config.network.rpcUrl;
const POOLS_SLOT = 6n;
const ADAPTER_ABI = [
  "function setPool((address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks) key)",
  "function setHookAllowed(address hook, bool allowed)",
  "function poolFor(address a, address b) view returns ((address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks) key, bool exists)",
  "function hookAllowed(address) view returns (bool)",
  "function owner() view returns (address)",
];
const TIMELOCK_ABI = [
  "function scheduleBatch(address[] targets, uint256[] values, bytes[] payloads, bytes32 predecessor, bytes32 salt, uint256 delay)",
  "function executeBatch(address[] targets, uint256[] values, bytes[] payloads, bytes32 predecessor, bytes32 salt)",
  "function getMinDelay() view returns (uint256)",
];
const INITIALIZE = new ethers.Interface([
  "event Initialize(bytes32 indexed id, address indexed currency0, address indexed currency1, uint24 fee, int24 tickSpacing, address hooks, uint160 sqrtPriceX96, int24 tick)",
]);

/** getLogs over a range, halving it whenever the RPC refuses a range that size. */
async function logs(provider, filter, from, to) {
  try {
    return await provider.getLogs({ ...filter, fromBlock: from, toBlock: to });
  } catch (e) {
    if (to - from < 2) throw e;
    const mid = Math.floor((from + to) / 2);
    return [...(await logs(provider, filter, from, mid)), ...(await logs(provider, filter, mid + 1, to))];
  }
}

/** Every pool pairing `token` with native or wrapped HYPE, with its live price and liquidity. */
async function findPools(provider, token) {
  const pm = config.uniswap.poolManager;
  const whype = config.tokens.whype.address;
  const head = await provider.getBlockNumber();
  const topic = INITIALIZE.getEvent("Initialize").topicHash;
  const pad = (a) => ethers.zeroPadValue(a, 32);
  const found = [];
  for (const other of [ethers.ZeroAddress, whype]) {
    const [c0, c1] = BigInt(token) < BigInt(other) ? [token, other] : [other, token];
    const filter = { address: pm, topics: [topic, null, pad(c0), pad(c1)] };
    for (const l of await logs(provider, filter, config.uniswap.fromBlock || 0, head)) {
      const e = INITIALIZE.parseLog(l).args;
      found.push({ id: e.id, key: { currency0: e.currency0, currency1: e.currency1, fee: Number(e.fee), tickSpacing: Number(e.tickSpacing), hooks: e.hooks } });
    }
  }
  const manager = new ethers.Contract(pm, ["function extsload(bytes32) view returns (bytes32)"], provider);
  for (const p of found) {
    const slot = ethers.keccak256(ethers.concat([p.id, ethers.toBeHex(POOLS_SLOT, 32)]));
    p.sqrtP = BigInt(await manager.extsload(slot)) & ((1n << 160n) - 1n);
    p.liquidity = BigInt(await manager.extsload(ethers.toBeHex(BigInt(slot) + 3n, 32))) & ((1n << 128n) - 1n);
    const raw = Number(p.sqrtP) / 2 ** 96;
    // Tokens per HYPE (both 18 decimals).
    p.perHype = p.key.currency0.toLowerCase() === token.toLowerCase() ? 1 / (raw * raw) : raw * raw;
  }
  return found.sort((a, b) => (b.liquidity > a.liquidity ? 1 : b.liquidity < a.liquidity ? -1 : 0));
}

// Inspects the pools and adapter for deployment `d` and builds the registration transaction(s).
// Returns { status, ... } where status is one of: no-pool, no-liquidity, registered, direct (deployer still owns the
// adapter) or timelock.
async function plan(provider, d) {
  if (!d.token) {
    // The file may predate set-token; the contract is the source of truth.
    const bb = new ethers.Contract(d.buyBurn, ["function token() view returns (address)"], provider);
    const onchain = await bb.token();
    if (onchain === ethers.ZeroAddress) throw new Error("The token is not set yet. Run ./set-token.sh first.");
    d = { ...d, token: onchain };
  }
  const pools = await findPools(provider, d.token);
  if (!pools.length) return { status: "no-pool", token: d.token };
  const best = pools[0];
  const base = { ...best, token: d.token, others: pools.length - 1 };
  if (best.sqrtP === 0n || best.liquidity === 0n) return { status: "no-liquidity", ...base };

  const adapter = new ethers.Contract(d.swapAdapter, ADAPTER_ABI, provider);
  const other = best.key.currency0.toLowerCase() === d.token.toLowerCase() ? best.key.currency1 : best.key.currency0;
  const [current, exists] = await adapter.poolFor(other, d.token);
  const sameKey = exists && current.fee === BigInt(best.key.fee) && current.tickSpacing === BigInt(best.key.tickSpacing) && current.hooks === best.key.hooks;
  if (sameKey) return { status: "registered", ...base };

  const payloads = [];
  const hooked = best.key.hooks !== ethers.ZeroAddress;
  if (hooked && !(await adapter.hookAllowed(best.key.hooks))) payloads.push(adapter.interface.encodeFunctionData("setHookAllowed", [best.key.hooks, true]));
  payloads.push(adapter.interface.encodeFunctionData("setPool", [best.key]));

  const owner = await adapter.owner();
  if (owner.toLowerCase() !== d.timelock.toLowerCase()) {
    return { status: "direct", owner, txs: payloads.map((data) => ({ to: d.swapAdapter, value: "0", data })), ...base };
  }
  const timelock = new ethers.Contract(d.timelock, TIMELOCK_ABI, provider);
  const delay = await timelock.getMinDelay();
  const targets = payloads.map(() => d.swapAdapter), values = payloads.map(() => 0n), predecessor = ethers.ZeroHash;
  const salt = ethers.id(`elystrike-register-pool-${best.id}`);
  const tl = new ethers.Interface(TIMELOCK_ABI);
  return {
    status: "timelock",
    delay,
    schedule: { to: d.timelock, value: "0", data: tl.encodeFunctionData("scheduleBatch", [targets, values, payloads, predecessor, salt, delay]) },
    execute: { to: d.timelock, value: "0", data: tl.encodeFunctionData("executeBatch", [targets, values, payloads, predecessor, salt]) },
    ...base,
  };
}

function describe(p) {
  const k = p.key;
  console.log(`Token ${p.token}\nPool ${p.id}\n  ${k.currency0} / ${k.currency1}, fee ${k.fee}, tick spacing ${k.tickSpacing}, hook ${k.hooks}`);
  if (p.others) console.log(`  (the deepest of ${p.others + 1} pools against HYPE)`);
}

async function main() {
  const file = path.resolve(process.argv[2] || path.join(__dirname, "..", "deployments", "elysium.json"));
  if (!fs.existsSync(file)) throw new Error(`No deployment file at ${file}. Deploy first.`);
  const d = JSON.parse(fs.readFileSync(file, "utf8"));
  const provider = new ethers.JsonRpcProvider(RPC, config.network.chainId, { staticNetwork: true });
  const p = await plan(provider, d);
  if (p.status === "no-pool") throw new Error(`No Uniswap v4 pool pairs ${p.token} with HYPE yet. Run this again once the token trades.`);
  describe(p);
  if (p.status === "no-liquidity") throw new Error("The pool exists but has no liquidity yet. Run this again once it does.");
  console.log(`  live: ${p.perHype.toFixed(2)} tokens per HYPE, liquidity ${p.liquidity}`);
  if (p.status === "registered") return console.log("Already registered on the adapter. Nothing to do.");
  if (p.status === "direct") {
    console.log(`\nThe adapter is still owned by ${p.owner} (handoff not executed yet). ./govern.sh register-pool sends:`);
    return console.log(JSON.stringify(p.txs, null, 2));
  }
  console.log("\nStep 1, schedule (dev wallet, now). ./govern.sh register-pool sends it:");
  console.log(JSON.stringify(p.schedule, null, 2));
  console.log(`\nStep 2, execute (dev wallet, after ${Number(p.delay) / 3600}h):`);
  console.log(JSON.stringify(p.execute, null, 2));
}

module.exports = { plan, findPools };

if (require.main === module) {
  main().catch((e) => {
    console.error(e.shortMessage || e.message);
    process.exit(1);
  });
}
