"use client";

import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { formatUnits, type Address } from "viem";
import { useAccount, usePublicClient } from "wagmi";
import { optionsAbi } from "@/generated/abis";
import { CHAIN_ID, DEPLOYMENT } from "@/lib/config";
import { OptionState, marketOf, useBalances, useMarkets, useNow, useOptions, type Market, type Option } from "@/lib/data";
import { amount, bps, countdown, fromInputUtc, hype, hypeNum, parse, price, short, toInputUtc, when } from "@/lib/format";
import { TxStatus, useTx } from "@/lib/tx";
import { Connect } from "./Chrome";
import { useOpenWallet } from "./Wallet";
import { MarketStrip, Stock } from "./Stock";
import { Empty, Field, KV, NotLive, NumberInput, Seg } from "./ui";

const CALL = 0;
const PUT = 1;
const DAY = 86400;
const unit = (m: Market) => 10n ** BigInt(m.decimals);
const offerCount = (n: number) => (n === 0 ? "No offers" : n === 1 ? "1 offer" : `${n} offers`);
/** HYPE value of `size` tokens at `strike` HYPE per whole token, rounded up like the contract. */
const strikeValue = (size: bigint, strike: bigint, one: bigint) => (size * strike + one - 1n) / one;

export function Desk() {
  const d = DEPLOYMENT;
  const { data: markets } = useMarkets();
  const { data: options } = useOptions();
  const now = useNow();
  const [ticker, setTicker] = useState<string>("");
  const [tab, setTab] = useState<"buy" | "write" | "mine">("buy");

  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("m");
    if (q) setTicker(q.toUpperCase());
  }, []);

  // Default to the stock with the most open offers.
  const open = useMemo(() => (options ?? []).filter((o) => o.state === OptionState.Offered && now < o.buyBy), [options, now]);
  useEffect(() => {
    if (!markets?.length || markets.some((m) => m.ticker === ticker)) return;
    const counts = new Map<string, number>();
    for (const o of open) {
      const t = marketOf(markets, o.token)?.ticker;
      if (t) counts.set(t, (counts.get(t) ?? 0) + 1);
    }
    const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    setTicker(best ?? markets[0].ticker);
  }, [ticker, markets, open]);

  if (!d) return <NotLive />;
  if (markets && markets.length === 0) {
    return (
      <div className="card">
        <Empty title="No stocks are listed on the desk yet.">Markets open here as soon as they are listed on-chain.</Empty>
      </div>
    );
  }
  const market = markets?.find((m) => m.ticker === ticker);

  return (
    <>
      {markets && <MarketStrip markets={markets} value={ticker} onChange={setTicker} />}
      {market && (
        <div className="card" style={{ marginTop: 12 }}>
          <div className="desk-head">
            <div className="row" style={{ gap: 16 }}>
              <Stock ticker={market.ticker} name={market.name} size="lg" />
              <div className="desk-price">
                <b>{offerCount(open.filter((o) => o.token.toLowerCase() === market.token.toLowerCase()).length)}</b>
                <span className="row muted" style={{ gap: 6, fontSize: 12.5 }}>
                  <i className="dot" />
                  Settled in HYPE
                </span>
              </div>
            </div>
            <Seg
              value={tab}
              onChange={setTab}
              options={[
                ["buy", "Buy"],
                ["write", "Write"],
                ["mine", "Your options"],
              ]}
            />
          </div>
          {tab === "buy" && <Chain market={market} offers={open.filter((o) => o.token.toLowerCase() === market.token.toLowerCase())} now={now} />}
          {tab === "write" && <Write market={market} markets={markets ?? []} now={now} />}
          {tab === "mine" && <Mine options={options ?? []} markets={markets ?? []} now={now} />}
        </div>
      )}
    </>
  );
}

/* ------------------------------------------------------------------ buy side */

function Chain({ market, offers, now }: { market: Market; offers: Option[]; now: number }) {
  const sorted = [...offers].sort((a, b) => a.expiry - b.expiry || Number(a.strike - b.strike));
  return (
    <div className="chain-cols">
      {[CALL, PUT].map((kind) => (
        <div key={kind}>
          <div className="side-h">
            <span className={`tag ${kind === CALL ? "up" : "down"}`}>{kind === CALL ? "CALLS" : "PUTS"}</span>
            <span className="note">{kind === CALL ? "Right to buy at the strike" : "Right to sell at the strike"} · prices in HYPE</span>
          </div>
          <Offers market={market} offers={sorted.filter((o) => o.kind === kind)} kind={kind} now={now} />
        </div>
      ))}
    </div>
  );
}

function Offers({ market, offers, kind, now }: { market: Market; offers: Option[]; kind: number; now: number }) {
  const { address } = useAccount();
  const openWallet = useOpenWallet();
  const tx = useTx();
  const d = DEPLOYMENT!;
  if (!offers.length) {
    return (
      <div className="card tight" style={{ background: "var(--bg-2)" }}>
        <Empty title={`No ${kind === CALL ? "calls" : "puts"} on ${market.ticker} for sale right now.`}>Write one from the Write tab, or check another stock.</Empty>
        <TxStatus {...tx} />
      </div>
    );
  }
  const buy = (o: Option) =>
    tx.run("Buying the option", ({ call }) => call({ address: d.options, abi: optionsAbi, functionName: "buy", args: [BigInt(o.id)], value: o.premium }));
  return (
    <div className="scroll-x">
      <table className="tbl">
        <thead>
          <tr>
            <th>Strike</th>
            <th>Expiry</th>
            <th>Size</th>
            <th>Premium</th>
            <th>B/E</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {offers.map((o) => {
            const perToken = (o.premium * unit(market)) / o.size;
            const breakeven = kind === CALL ? o.strike + perToken : o.strike > perToken ? o.strike - perToken : 0n;
            const mine = address && o.writer.toLowerCase() === address.toLowerCase();
            return (
              <tr key={o.id}>
                <td>
                  <b>{hypeNum(o.strike)}</b>
                  <div className="note" style={{ fontSize: 11.5 }}>
                    <span title={o.writer}>{short(o.writer)}</span>
                  </div>
                </td>
                <td>
                  {when(o.expiry).split(" · ")[0]}
                  <div className="note" style={{ fontSize: 11.5 }}>
                    buy within {countdown(o.buyBy, now)}
                  </div>
                </td>
                <td>{amount(o.size, market.decimals, 4)}</td>
                <td>
                  {hypeNum(o.premium)}
                  <div className="note" style={{ fontSize: 11.5 }}>
                    {hypeNum(perToken)} each
                  </div>
                </td>
                <td>{hypeNum(breakeven)}</td>
                <td>
                  {mine ? (
                    <span className="tag">Yours</span>
                  ) : !address ? (
                    <button className="btn buy small" onClick={openWallet}>
                      Buy
                    </button>
                  ) : (
                    <button className="btn buy small" disabled={tx.busy} onClick={() => buy(o)}>
                      Buy
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <TxStatus {...tx} />
    </div>
  );
}

/* ------------------------------------------------------------------ write side */

function useDeskFacts() {
  const client = usePublicClient({ chainId: CHAIN_ID });
  const d = DEPLOYMENT;
  return useQuery({
    queryKey: ["deskFacts", CHAIN_ID],
    enabled: Boolean(client && d),
    staleTime: 300_000,
    queryFn: async () => {
      const [feeBps, minNotional] = await Promise.all([
        client!.readContract({ address: d!.options, abi: optionsAbi, functionName: "feeBps" }),
        client!.readContract({ address: d!.options, abi: optionsAbi, functionName: "minNotional" }),
      ]);
      return { feeBps: Number(feeBps), minNotional };
    },
  });
}

function nextClose(now: number, days: number) {
  const t = new Date((now + days * DAY) * 1000);
  return Math.floor(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate(), 20) / 1000);
}

function Write({ market, markets, now }: { market: Market; markets: Market[]; now: number }) {
  const d = DEPLOYMENT!;
  const { address } = useAccount();
  const { data: balances } = useBalances(markets);
  const { data: facts } = useDeskFacts();
  const tx = useTx();

  const [kind, setKind] = useState<"call" | "put">("call");
  const [size, setSize] = useState("1");
  const [strike, setStrike] = useState("");
  const [premium, setPremium] = useState("");
  const [expiry, setExpiry] = useState(() => toInputUtc(nextClose(Math.floor(Date.now() / 1000), 7)));
  const [windowH, setWindowH] = useState("");

  const one = unit(market);
  const sizeWei = parse(size, market.decimals);
  const strikeWei = parse(strike, 18);
  const premiumWei = parse(premium, 18);
  const expiryTs = fromInputUtc(expiry);
  const notional = sizeWei && strikeWei ? strikeValue(sizeWei, strikeWei, one) : null;
  const collateral = kind === "call" ? sizeWei : notional;
  const have = kind === "call" ? balances?.[market.ticker] : balances?.HYPE;
  const fee = premiumWei && facts ? (premiumWei * BigInt(facts.feeBps)) / 10_000n : 0n;
  const years = (expiryTs - now) / (365 * DAY);
  const yieldOnStrike = premiumWei && notional && years > 0 ? Number(premiumWei - fee) / Number(notional) / years : null;
  const buyBy = windowH ? Math.min(now + Math.round(Number(windowH) * 3600), expiryTs) : 0;

  let problem = "";
  if (!sizeWei || !strikeWei || !premiumWei) problem = "Enter size, strike and premium.";
  else if (!(expiryTs > now + 3600)) problem = "Expiry must be at least an hour away.";
  else if (expiryTs > now + 180 * DAY) problem = "Expiry can be at most 180 days away.";
  else if (facts && notional !== null && notional < facts.minNotional) problem = `Strike x size must be at least ${hype(facts.minNotional, 2)}.`;
  else if (have !== undefined && collateral !== null && collateral > have) problem = `Not enough ${kind === "call" ? market.ticker : "HYPE"} in your wallet.`;

  const write = () =>
    tx.run(`Writing the ${kind}`, async ({ approve, call }) => {
      if (kind === "call") await approve(market.token, d.options, collateral!);
      return call({
        address: d.options,
        abi: optionsAbi,
        functionName: "write",
        args: [kind === "call" ? CALL : PUT, market.token, sizeWei!, strikeWei!, premiumWei!, BigInt(expiryTs), BigInt(buyBy)],
        value: kind === "put" ? collateral! : 0n,
      });
    });

  return (
    <div className="split">
      <div className="stack">
        <div className="row between">
          <Seg
            value={kind}
            onChange={setKind}
            options={[
              ["call", "Covered call", "call"],
              ["put", "Cash-secured put", "put"],
            ]}
          />
          <span className="note">
            {kind === "call" ? `Lock ${market.ticker}, earn a premium, sell at the strike if exercised.` : `Lock HYPE, earn a premium, buy ${market.ticker} at the strike if exercised.`}
          </span>
        </div>
        <div className="grid3">
          <Field
            label="Size"
            hint={have !== undefined && kind === "call" ? <button type="button" onClick={() => setSize(formatUnits(have, market.decimals))}>Max {amount(have, market.decimals, 4)}</button> : undefined}
          >
            <NumberInput value={size} onChange={setSize} unit={market.ticker} />
          </Field>
          <Field label="Strike (per token)">
            <NumberInput value={strike} onChange={setStrike} unit="HYPE" />
          </Field>
          <Field label="Premium (total)">
            <NumberInput value={premium} onChange={setPremium} unit="HYPE" />
          </Field>
        </div>
        <Field label="Expiry (UTC)">
          <span className="input">
            <input type="datetime-local" value={expiry} onChange={(e) => setExpiry(e.target.value)} />
          </span>
        </Field>
        <div className="chips">
          {[
            ["1D", 1],
            ["3D", 3],
            ["1W", 7],
            ["2W", 14],
            ["1M", 30],
          ].map(([l, days]) => (
            <button key={l} type="button" onClick={() => setExpiry(toInputUtc(nextClose(now, days as number)))}>
              {l}
            </button>
          ))}
        </div>
        <details>
          <summary className="note" style={{ cursor: "pointer" }}>
            Limit how long it can be bought (optional)
          </summary>
          <div className="grid2" style={{ marginTop: 12 }}>
            <Field label="Buyable for">
              <NumberInput value={windowH} onChange={setWindowH} unit="hours" placeholder="until expiry" />
            </Field>
          </div>
          <p className="note" style={{ marginTop: 8 }}>
            A premium is priced for today&apos;s market. A short buying window keeps your quote from being picked up days later. You can also cancel an unsold offer at any time.
          </p>
        </details>
      </div>
      <div className="stack">
        <div className="summary">
          <KV
            rows={[
              ["You lock now", collateral ? (kind === "call" ? `${amount(collateral, market.decimals)} ${market.ticker}` : hype(collateral)) : "—"],
              ["You receive when bought", premiumWei ? hype(premiumWei - fee) : "—"],
              ["Protocol fee", facts ? bps(facts.feeBps) : "…"],
              ["Annualized on strike value", yieldOnStrike ? `${(yieldOnStrike * 100).toFixed(1)}%` : "—"],
              [kind === "call" ? "If exercised you sell" : "If exercised you buy", sizeWei && notional ? `${amount(sizeWei, market.decimals)} ${market.ticker} for ${hype(notional)}` : "—"],
              ["If not, at expiry", "Collateral comes back"],
            ]}
          />
        </div>
        {address ? (
          <button className="btn primary wide" disabled={Boolean(problem) || tx.busy} onClick={write}>
            {kind === "call" ? "Write covered call" : "Write cash-secured put"}
          </button>
        ) : (
          <Connect wide />
        )}
        {problem && address && <p className="note">{problem}</p>}
        <TxStatus {...tx} />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ positions */

function useOwed(tokens: Address[]) {
  const client = usePublicClient({ chainId: CHAIN_ID });
  const { address } = useAccount();
  const d = DEPLOYMENT;
  return useQuery({
    queryKey: ["deskOwed", CHAIN_ID, address, tokens.join()],
    enabled: Boolean(client && d && address),
    refetchInterval: 30_000,
    queryFn: async () => {
      const out: { token: Address; amount: bigint }[] = [];
      for (const token of tokens) {
        const amount = await client!.readContract({ address: d!.options, abi: optionsAbi, functionName: "owed", args: [token, address!] });
        if (amount > 0n) out.push({ token, amount });
      }
      return out;
    },
  });
}

function Mine({ options, markets, now }: { options: Option[]; markets: Market[]; now: number }) {
  const d = DEPLOYMENT!;
  const { address } = useAccount();
  const tx = useTx();
  const me = address?.toLowerCase();
  const mine = options.filter((o) => me && (o.writer.toLowerCase() === me || o.holder.toLowerCase() === me)).sort((a, b) => b.id - a.id);
  const { data: owed } = useOwed([d.whype, ...markets.map((m) => m.token)]);

  if (!address) return <Empty title="Connect a wallet to see the options you wrote or bought.">{null}</Empty>;
  if (!mine.length && !owed?.length) return <Empty title="No options yet.">Buy one from the Buy tab or write your own.</Empty>;

  const STATE = ["", "For sale", "Active", "Exercised", "Expired", "Cancelled"];
  const act = (label: string, fn: string, o: Option, extra: { approve?: { token: Address; amount: bigint }; value?: bigint } = {}) =>
    tx.run(label, async ({ approve, call }) => {
      if (extra.approve) await approve(extra.approve.token, d.options, extra.approve.amount);
      return call({ address: d.options, abi: optionsAbi, functionName: fn, args: [BigInt(o.id)], value: extra.value ?? 0n });
    });

  return (
    <div className="pos">
      {owed?.map((w) => {
        const isHype = w.token.toLowerCase() === d.whype.toLowerCase();
        const m = marketOf(markets, w.token);
        return (
          <div className="pos-item" key={w.token}>
            <div>
              <div className="title">Payment waiting for you</div>
              <div className="meta">
                {isHype ? `${hype(w.amount)} (as wrapped HYPE)` : `${amount(w.amount, m?.decimals ?? 18)} ${m?.ticker ?? short(w.token)}`} could not be delivered when it was due, so it was kept for you.
              </div>
            </div>
            <div className="acts">
              <button
                className="btn ghost small"
                disabled={tx.busy}
                onClick={() => tx.run("Claiming", ({ call }) => call({ address: d.options, abi: optionsAbi, functionName: "claim", args: [w.token] }))}
              >
                Claim
              </button>
            </div>
          </div>
        );
      })}
      {mine.map((o) => {
        const m = marketOf(markets, o.token);
        const t = m?.ticker ?? "?";
        const decimals = m?.decimals ?? 18;
        const holder = o.holder.toLowerCase() === me;
        const writer = o.writer.toLowerCase() === me;
        const expired = now >= o.expiry;
        const due = strikeValue(o.size, o.strike, 10n ** BigInt(decimals));
        return (
          <div className="pos-item" key={o.id}>
            <div>
              <div className="title">
                <Stock ticker={t} size="sm" />
                <span className={`tag ${o.kind === CALL ? "up" : "down"}`}>{o.kind === CALL ? "CALL" : "PUT"}</span>
                <span className="num">{price(o.strike)}</span>
                <span className="tag">{holder ? "Holder" : "Writer"}</span>
                <span className="tag">{STATE[o.state]}</span>
              </div>
              <div className="meta">
                {amount(o.size, decimals)} {t} · premium {hype(o.premium)} · expires {when(o.expiry)}
              </div>
            </div>
            <div className="acts">
              {holder && o.state === OptionState.Active && !expired && (
                <button
                  className="btn primary small"
                  disabled={tx.busy}
                  onClick={() =>
                    o.kind === CALL ? act("Exercising", "exercise", o, { value: due }) : act("Exercising", "exercise", o, { approve: { token: o.token, amount: o.size } })
                  }
                >
                  Exercise {o.kind === CALL ? `· pay ${hype(due)}` : `· get ${hype(o.collateral)}`}
                </button>
              )}
              {writer && o.state === OptionState.Offered && !expired && (
                <button className="btn ghost small" disabled={tx.busy} onClick={() => act("Cancelling", "cancel", o)}>
                  Cancel offer
                </button>
              )}
              {(o.state === OptionState.Active || o.state === OptionState.Offered) && expired && (
                <button className="btn ghost small" disabled={tx.busy} onClick={() => act("Returning the collateral", "expire", o)}>
                  {writer ? "Reclaim collateral" : "Close out"}
                </button>
              )}
            </div>
          </div>
        );
      })}
      <TxStatus {...tx} />
    </div>
  );
}
