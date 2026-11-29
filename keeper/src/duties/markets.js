// Upkeep any wallet could do, run as a service: hand writers back the collateral of options that ran out.
const { ethers } = require("ethers");
const abis = require("../abis");
const { exec, blockTime } = require("../chain");
const { logger } = require("../log");

const OPTION = { Offered: 1n, Active: 2n };
const PAGE = 100;

/** Calls `expire` on every option past its expiry that still holds collateral (unexercised, or never sold). */
async function runOptions(ctx) {
  const cfg = ctx.cfg.options;
  if (!ctx.dep.options || !cfg.releaseExpired) return;
  const log = logger("options");
  const desk = new ethers.Contract(ctx.dep.options, abis.Options, ctx.runner);
  const state = (ctx.state.options ||= { cursor: 0 });
  const [count, now] = await Promise.all([desk.count(), blockTime(ctx.provider)]);
  let sent = 0;
  let cursor = state.cursor;
  let settledPrefix = true;
  for (let from = state.cursor; from < Number(count) && sent < cfg.maxPerCycle; from += PAGE) {
    const list = await desk.list(from, from + PAGE);
    for (let i = 0; i < list.length && sent < cfg.maxPerCycle; i++) {
      const id = from + i;
      const o = list[i];
      let pending = o.state === OPTION.Offered || o.state === OPTION.Active;
      if (pending && now >= o.expiry) {
        const r = await exec(ctx, logger("options", `#${id}`), desk, "expire", [id], "release collateral");
        if (r.ok) {
          sent++;
          if (!r.simulated) pending = false;
        }
      }
      if (pending) settledPrefix = false;
      if (settledPrefix) cursor = id + 1;
    }
  }
  if (!ctx.dryRun) state.cursor = cursor;
  log.info("checked", { options: Number(count), from: state.cursor, released: sent });
}

module.exports = { runOptions };
