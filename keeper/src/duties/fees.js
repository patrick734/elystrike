// Protocol-fee pipeline: FeeRouter -> BuyBurn -> Elystrike token bought and burned.
const { ethers } = require("ethers");
const abis = require("../abis");
const { exec, reason, blockTime } = require("../chain");
const { logger } = require("../log");
const { buildRoute } = require("../routes");

const BPS = 10_000n;

// Fees arrive as wrapped HYPE (the options desk's premium fee), plus anything listed in config.buyBurn.extraInputs.
function feeTokens(ctx) {
  const list = [{ symbol: "WHYPE", address: ethers.getAddress(ctx.dep.whype) }];
  for (const a of ctx.cfg.buyBurn.extraInputs || []) list.push({ symbol: symbolOf(ctx, a), address: ethers.getAddress(a) });
  return list;
}

function erc20(ctx, address) {
  return new ethers.Contract(address, abis.ERC20, ctx.provider);
}

// ---------------------------------------------------------------- FeeRouter.routeMany

async function runFeeRouter(ctx) {
  const log = logger("route", "FeeRouter");
  if (!ctx.cfg.feeRouter.enabled || !ctx.dep.feeRouter) return;
  const router = new ethers.Contract(ctx.dep.feeRouter, abis.FeeRouter, ctx.runner);
  const held = [];
  for (const t of feeTokens(ctx)) {
    const bal = await erc20(ctx, t.address).balanceOf(ctx.dep.feeRouter);
    if (bal > 0n) held.push({ ...t, bal });
  }
  if (held.length === 0) return log.info("nothing to route");
  log.info("routing to BuyBurn", { tokens: held.map((t) => `${t.symbol}:${t.bal}`).join(",") });
  await exec(ctx, log, router, "routeMany", [held.map((t) => t.address)], "routeMany");
}

// ---------------------------------------------------------------- BuyBurn.buyAndBurn

async function runBuyBurn(ctx) {
  const log = logger("buyburn", "BuyBurn");
  const cfg = ctx.cfg.buyBurn;
  if (!cfg.enabled || !ctx.dep.buyBurn) return;
  const bb = new ethers.Contract(ctx.dep.buyBurn, abis.BuyBurn, ctx.runner);

  if (!(await bb.hasRole(await bb.KEEPER_ROLE(), ctx.keeper))) {
    return log.warn("keeper address lacks KEEPER_ROLE on BuyBurn; skipping", { keeper: ctx.keeper });
  }
  if (await bb.halted()) return log.info("halted by the guardian, skipping");
  // A deployment made before the token launched records none; set-token.sh sets it on-chain later.
  if (!ctx.dep.token) {
    const t = await bb.token();
    if (t === ethers.ZeroAddress) return log.info("token not set yet; fees wait in BuyBurn");
    ctx.dep.token = t;
  }
  // lastRun and minInterval are shared by every input: at most one buy per interval.
  const [last, interval, now] = await Promise.all([bb.lastRun(), bb.minInterval(), blockTime(ctx.provider)]);
  if (now < last + interval) return log.info("rate limited by minInterval", { nextInSec: last + interval - now });

  const candidates = [];
  for (const t of feeTokens(ctx)) {
    const [bal, cap] = await Promise.all([erc20(ctx, t.address).balanceOf(ctx.dep.buyBurn), bb.maxInputPerRun(t.address)]);
    if (bal === 0n) continue;
    if (cap === 0n) {
      log.warn("fee token held but its maxInputPerRun is 0; governance must set a limit", { token: t.symbol, balance: bal });
      continue;
    }
    candidates.push({ ...t, bal, cap, amount: bal < cap ? bal : cap });
  }
  if (candidates.length === 0) return log.info("no fees waiting");

  for (const c of candidates) {
    const tlog = logger("buyburn", c.symbol);
    let route;
    let hops;
    try {
      const spec = cfg.routes[c.symbol] ?? cfg.routes[c.address] ?? cfg.routes[c.address.toLowerCase()] ?? cfg.defaultRoute;
      ({ route, path: hops } = buildRoute(ctx, spec, c.address, ctx.dep.token));
    } catch (e) {
      tlog.error("bad route config", { reason: e.message });
      continue;
    }
    const pathText = hops ? hops.map((a) => symbolOf(ctx, a)).join("->") : "adapter-default";

    // Quote by simulating the real call with minOut = 1: it returns exactly what the swap delivers.
    let quoted;
    try {
      quoted = await bb.buyAndBurn.staticCall(c.address, c.amount, 1n, route, { from: ctx.keeper });
    } catch (e) {
      tlog.warn("quote failed, skipping this token (is the token's pool registered? ./govern.sh register-pool)", {
        amountIn: c.amount,
        path: pathText,
        reason: reason(e),
      });
      continue;
    }
    const minOut = (quoted * (BPS - BigInt(cfg.slippageBps))) / BPS;
    if (minOut === 0n) {
      tlog.warn("quote returned nothing, skipping", { amountIn: c.amount, path: pathText });
      continue;
    }
    tlog.info("buying and burning", {
      amountIn: ethers.formatEther(c.amount),
      path: pathText,
      quoted: ethers.formatEther(quoted),
      minOut: ethers.formatEther(minOut),
    });
    const r = await exec(ctx, tlog, bb, "buyAndBurn", [c.address, c.amount, minOut, route], "buyAndBurn");
    if (r.ok) return; // the shared minInterval allows one per run
  }
}

function symbolOf(ctx, a) {
  if (a === ethers.ZeroAddress) return "HYPE";
  if (a.toLowerCase() === String(ctx.dep.whype).toLowerCase()) return "WHYPE";
  if (a.toLowerCase() === String(ctx.dep.token).toLowerCase()) return ctx.dep.tokenSymbol || "TOKEN";
  for (const [t, m] of Object.entries(ctx.dep.markets || {})) if (a.toLowerCase() === m.token.toLowerCase()) return t;
  return a;
}

module.exports = { runFeeRouter, runBuyBurn };
