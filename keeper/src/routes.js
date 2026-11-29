// Swap routes from config. A route is a list of hops; each hop is an address or a name:
//   "IN"            the token being sold
//   "WHYPE"         wrapped HYPE (deployment `whype`)
//   "HYPE"/"NATIVE" native HYPE, address(0) in Uniswap v4
//   "TOKEN"         the Elystrike token (deployment `token`)
//   "<TICKER>"      that market's stock token, e.g. "NVDA"
// Consecutive duplicates collapse, so ["IN","WHYPE","TOKEN"] for wrapped HYPE itself is WHYPE -> TOKEN.
// An empty list (or the string "default") encodes as "0x": the swap adapter's own default path, which takes the
// token's native-HYPE pool when wrapped HYPE has no pool of its own.
// Otherwise the route is abi.encode(address[] path), the format ElystrikeSwapAdapter.swap decodes. A path may start
// at native HYPE when wrapped HYPE is sold (the adapter unwraps it).
const { ethers } = require("ethers");

function resolveHop(ctx, hop, tokenIn) {
  if (ethers.isAddress(hop)) return ethers.getAddress(hop);
  const name = String(hop).toUpperCase();
  if (name === "IN") {
    if (!tokenIn) throw new Error(`route hop "IN" needs a token being sold`);
    return ethers.getAddress(tokenIn);
  }
  if (name === "WHYPE") return ethers.getAddress(ctx.dep.whype);
  if (name === "HYPE" || name === "NATIVE") return ethers.ZeroAddress;
  if (name === "TOKEN") {
    if (!ctx.dep.token) throw new Error("the Elystrike token is not set yet");
    return ethers.getAddress(ctx.dep.token);
  }
  const market = ctx.dep.markets && ctx.dep.markets[name];
  if (market) return ethers.getAddress(market.token);
  throw new Error(`unknown route hop "${hop}"`);
}

// Returns { route, path } where route is the bytes argument to pass on-chain.
function buildRoute(ctx, spec, tokenIn, tokenOut) {
  if (!spec || spec === "default" || (Array.isArray(spec) && spec.length === 0)) return { route: "0x", path: null };
  if (!Array.isArray(spec)) throw new Error(`route must be an array of hops or "default"`);
  const path = [];
  for (const hop of spec) {
    const a = resolveHop(ctx, hop, tokenIn);
    if (path.length === 0 || path[path.length - 1] !== a) path.push(a);
  }
  const whype = ctx.dep.whype ? ethers.getAddress(ctx.dep.whype) : null;
  const startsOk = path[0] === ethers.getAddress(tokenIn) || (path[0] === ethers.ZeroAddress && ethers.getAddress(tokenIn) === whype);
  if (tokenIn && !startsOk) throw new Error(`route must start at the token sold (${tokenIn})`);
  if (tokenOut && path[path.length - 1] !== ethers.getAddress(tokenOut)) throw new Error(`route must end at ${tokenOut}`);
  if (path.length < 2) throw new Error("route needs at least two hops");
  return { route: ethers.AbiCoder.defaultAbiCoder().encode(["address[]"], [path]), path };
}

module.exports = { buildRoute };
