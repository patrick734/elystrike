// Read-only launch checks. Sends nothing and never needs a private key.
// Usage: node scripts/preflight.js
// Env: ADMIN_MULTISIG, GUARDIAN_MULTISIG, KEEPER_ADDRESS, TOKEN_ADDRESS (optional),
//      DEPLOYER_ADDRESS (optional, for the gas balance check), ELYSIUM_RPC_URL (optional).
// Exits 1 if any check fails, so a launch script can stop before deploying.
const { ethers } = require("ethers");
const config = require("../config/elysium.json");

const RPC = process.env.ELYSIUM_RPC_URL || config.network.rpcUrl;
const MIN_DEPLOYER_HYPE = ethers.parseEther(process.env.MIN_DEPLOYER_HYPE || "0.5");
const ERC20 = [
  "function symbol() view returns (string)",
  "function name() view returns (string)",
  "function decimals() view returns (uint8)",
  "function totalSupply() view returns (uint256)",
  "function burn(uint256)",
];

let failed = 0;
const ok = (msg) => console.log(`  ok    ${msg}`);
const warn = (msg) => console.log(`  warn  ${msg}`);
const fail = (msg) => {
  failed++;
  console.log(`  FAIL  ${msg}`);
};

async function withRetry(fn, tries = 4) {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (i >= tries) throw e;
      await new Promise((r) => setTimeout(r, 1500 * i));
    }
  }
}

async function main() {
  const provider = new ethers.JsonRpcProvider(RPC, config.network.chainId, { staticNetwork: true });

  console.log("Network");
  const chainId = await withRetry(() => provider.send("eth_chainId", []));
  if (BigInt(chainId) === BigInt(config.network.chainId)) ok(`chainId ${BigInt(chainId)} (${config.network.name})`);
  else fail(`chainId ${BigInt(chainId)}, expected ${config.network.chainId}`);
  const code = (a) => withRetry(() => provider.getCode(a));
  if ((await code(config.uniswap.poolManager)) !== "0x") ok(`Uniswap v4 PoolManager ${config.uniswap.poolManager}`);
  else fail(`no contract at the PoolManager address ${config.uniswap.poolManager}`);
  const whype = new ethers.Contract(config.tokens.whype.address, ERC20, provider);
  try {
    const [symbol, decimals] = await withRetry(() => Promise.all([whype.symbol(), whype.decimals()]));
    if (decimals === 18n) ok(`wrapped HYPE ${symbol} at ${config.tokens.whype.address}`);
    else fail(`wrapped HYPE has ${decimals} decimals, expected 18`);
  } catch (e) {
    fail(`could not read wrapped HYPE at ${config.tokens.whype.address}: ${e.shortMessage || e.message}`);
  }

  console.log("Roles");
  const roles = {};
  for (const name of ["ADMIN_MULTISIG", "GUARDIAN_MULTISIG", "KEEPER_ADDRESS"]) {
    const v = process.env[name];
    if (!v || !ethers.isAddress(v)) {
      fail(`${name} is not set to an address`);
      continue;
    }
    roles[name] = ethers.getAddress(v);
    const isContract = (await code(v)) !== "0x";
    const wantsContract = name !== "KEEPER_ADDRESS";
    if (wantsContract && !isContract) warn(`${name} ${roles[name]} is a plain wallet, not a multisig contract`);
    else ok(`${name} ${roles[name]}${isContract ? " (contract)" : ""}`);
  }
  if (roles.ADMIN_MULTISIG && roles.ADMIN_MULTISIG === roles.GUARDIAN_MULTISIG) ok("one wallet holds admin (via the 48h timelock) and guardian");

  if (process.env.DEPLOYER_ADDRESS) {
    console.log("Deployer");
    const d = process.env.DEPLOYER_ADDRESS;
    if (!ethers.isAddress(d)) fail("DEPLOYER_ADDRESS is not an address");
    else {
      const bal = await withRetry(() => provider.getBalance(d));
      const msg = `${ethers.getAddress(d)} holds ${ethers.formatEther(bal)} HYPE`;
      if (bal >= MIN_DEPLOYER_HYPE) ok(msg);
      else fail(`${msg}, needs at least ${ethers.formatEther(MIN_DEPLOYER_HYPE)} for gas`);
      if (Object.values(roles).includes(ethers.getAddress(d)) && roles.KEEPER_ADDRESS === ethers.getAddress(d)) fail("the deployer is also the keeper");
    }
  }

  console.log("Token");
  const w = process.env.TOKEN_ADDRESS;
  if (!w) ok(`no token yet: deploying first; plug it in after the ${config.launchpad.name} launch with ./set-token.sh`);
  else if (!ethers.isAddress(w)) fail("TOKEN_ADDRESS is not an address");
  else {
    const t = new ethers.Contract(w, ERC20, provider);
    try {
      const [symbol, supply] = await withRetry(() => Promise.all([t.symbol(), t.totalSupply()]));
      ok(`${symbol} at ${ethers.getAddress(w)}, supply ${ethers.formatEther(supply)}`);
      // A real burn must refuse to burn more than the caller holds; a fallback would accept it.
      const from = "0x0000000000000000000000000000000000000001";
      const over = await provider.call({ from, to: w, data: t.interface.encodeFunctionData("burn", [10n ** 30n]) }).then(() => true, () => false);
      const zero = await provider.call({ from, to: w, data: t.interface.encodeFunctionData("burn", [0n]) }).then(() => true, () => false);
      if (zero && !over) ok("burn(uint256) works: bought tokens are burned");
      else ok("no burn(uint256): bought tokens go to the dead address");
    } catch (e) {
      fail(`could not read the token at ${w}: ${e.shortMessage || e.message}`);
    }
  }

  console.log("Markets");
  const L = config.launch;
  if (!L.markets.length) warn("no markets in config/elysium.json launch.markets: the desk starts empty (list them any time with ./govern.sh list-market)");
  for (const ticker of L.markets) {
    const t = config.stockTokens[ticker];
    if (!t || !ethers.isAddress(t.address || "")) {
      fail(`${ticker}: add its address to config/elysium.json stockTokens`);
      continue;
    }
    if ((await code(t.address)) === "0x") {
      fail(`${ticker}: no contract at ${t.address}`);
      continue;
    }
    const s = new ethers.Contract(t.address, ERC20, provider);
    try {
      const [symbol, decimals, supply] = await withRetry(() => Promise.all([s.symbol(), s.decimals(), s.totalSupply()]));
      if (supply === 0n) warn(`${ticker}: ${symbol} has no supply yet`);
      else ok(`${ticker}: ${symbol}, ${decimals} decimals, supply ${ethers.formatUnits(supply, decimals)}`);
    } catch (e) {
      fail(`${ticker}: could not read ${t.address}: ${e.shortMessage || e.message}`);
    }
  }

  console.log(failed ? `\n${failed} check(s) failed. Fix them before deploying.` : "\nAll checks passed.");
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error("Preflight could not finish:", e.shortMessage || e.message);
  process.exit(1);
});
