"use client";

import Link from "next/link";
import { useMemo } from "react";
import { BRAND } from "@/lib/brand";
import { DEPLOYMENT } from "@/lib/config";
import { OptionState, marketOf, useBurns, useMarkets, useNow, useOptions } from "@/lib/data";
import { amount, countdown, hype, price, when } from "@/lib/format";
import { CopyCA } from "./Chrome";
import { Logo, Stock } from "./Stock";

/** The listed stocks, running under the hero. Renders nothing until markets load. */
export function Tape() {
  const { data } = useMarkets();
  const list = data ?? [];
  if (!list.length) return null;
  const items = [...list, ...list, ...list].slice(0, Math.max(list.length * 2, 12));
  return (
    <div className="tape" aria-label="Listed stocks">
      <div className="tape-in">
        {items.map((m, i) => (
          <span key={i}>
            <Logo ticker={m.ticker} size="sm" />
            <b>{m.ticker}</b>
            {m.name}
          </span>
        ))}
      </div>
    </div>
  );
}

/** A real offer from the desk, or the listed stocks when nothing is for sale. */
export function Ticket() {
  const { data: options } = useOptions();
  const { data: markets } = useMarkets();
  const now = useNow();
  const offer = useMemo(() => {
    const open = (options ?? []).filter((o) => o.state === OptionState.Offered && now < o.buyBy);
    return open.sort((a, b) => a.expiry - b.expiry)[0];
  }, [options, now]);

  if (offer) {
    const m = marketOf(markets, offer.token);
    const one = 10n ** BigInt(m?.decimals ?? 18);
    const perToken = (offer.premium * one) / offer.size;
    return (
      <div className="ticket">
        <div className="row between" style={{ marginBottom: 14 }}>
          <Stock ticker={m?.ticker ?? "?"} name={m?.name} size="lg" />
          <span className={`tag ${offer.kind === 0 ? "up" : "down"}`}>{offer.kind === 0 ? "CALL" : "PUT"}</span>
        </div>
        <div className="ticket-row">
          <span>Strike</span>
          <b>{price(offer.strike)}</b>
        </div>
        <div className="ticket-row">
          <span>Size</span>
          <b>
            {amount(offer.size, m?.decimals ?? 18)} {m?.ticker}
          </b>
        </div>
        <div className="ticket-row">
          <span>Expiry</span>
          <b>{when(offer.expiry)}</b>
        </div>
        <div className="ticket-row">
          <span>Premium</span>
          <b>
            {hype(offer.premium)} <span className="muted">({price(perToken)} each)</span>
          </b>
        </div>
        <Link className="btn primary wide" style={{ marginTop: 16 }} href={`/trade/?m=${m?.ticker ?? ""}`}>
          Buy on the desk · {countdown(offer.buyBy, now)} left
        </Link>
      </div>
    );
  }

  const top = (markets ?? []).slice(0, 6);
  if (!top.length) return null;
  return (
    <div className="ticket">
      <p className="eyebrow" style={{ marginBottom: 10 }}>
        On the desk
      </p>
      {top.map((m) => (
        <div className="ticket-row" key={m.ticker}>
          <Stock ticker={m.ticker} name={m.name} size="sm" />
          <Link className="muted" href={`/trade/?m=${m.ticker}`}>
            Write the first option →
          </Link>
        </div>
      ))}
      <Link className="btn primary wide" style={{ marginTop: 16 }} href="/trade/">
        Open the options desk
      </Link>
    </div>
  );
}

/** Live protocol figures. Each one appears only when it is above zero. */
export function Stats() {
  const { data: options } = useOptions();
  const { data: burns } = useBurns();
  if (!DEPLOYMENT) return null;

  let putCollateral = 0n;
  let premiums = 0n;
  let open = 0n;
  for (const o of options ?? []) {
    if ((o.state === OptionState.Active || o.state === OptionState.Offered) && o.kind === 1) putCollateral += o.collateral;
    if (o.state === OptionState.Active) open += 1n;
    if (o.state >= OptionState.Active && o.state !== OptionState.Cancelled) premiums += o.premium;
  }
  const items: [string, string][] = [];
  if (premiums > 0n) items.push(["Premiums paid to writers", hype(premiums, 2)]);
  if (putCollateral > 0n) items.push(["HYPE locked in puts", hype(putCollateral, 2)]);
  if (open > 0n) items.push(["Options open now", open.toString()]);
  if (burns?.spentHype) items.push(["Fees spent on buy and burn", hype(burns.spentHype, 2)]);
  if (!items.length) return null;
  return (
    <div className="stats">
      {items.map(([label, v]) => (
        <div key={label}>
          <b>{v}</b>
          <span>{label}</span>
        </div>
      ))}
    </div>
  );
}

export function TokenPanel() {
  const t = BRAND.token;
  const { data: burns } = useBurns();
  if (!t) return null;
  return (
    <div className="card" style={{ marginTop: 18 }}>
      <div className="row between">
        <div>
          <p className="eyebrow">${t.symbol}</p>
          <h3 style={{ marginTop: 8 }}>Desk fees buy and burn ${t.symbol}</h3>
          <p className="note" style={{ marginTop: 6, maxWidth: 560 }}>
            Every premium pays a 1% fee. BuyBurn spends it on ${t.symbol} and burns every token it buys; it has no withdrawal
            function.{burns?.burned ? ` Burned so far: ${amount(burns.burned, 18, 0)} ${t.symbol}.` : ""}
          </p>
        </div>
        <div className="stack" style={{ gap: 10, minWidth: 0, maxWidth: "100%" }}>
          <CopyCA address={t.address} />
          <a className="btn ghost small" href={t.launchpadUrl} target="_blank" rel="noopener">
            Trade ${t.symbol} on {t.launchpad} ↗
          </a>
        </div>
      </div>
    </div>
  );
}
