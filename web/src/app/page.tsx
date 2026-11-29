import Link from "next/link";
import { Stats, Tape, Ticket, TokenPanel } from "@/components/Home";
import { BRAND } from "@/lib/brand";

const icons = {
  call: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 17l6-6 4 4 8-8" />
      <path d="M14 7h7v7" />
    </svg>
  ),
  put: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 7l6 6 4-4 8 8" />
      <path d="M14 17h7v-7" />
    </svg>
  ),
  burn: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3c1 3 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-6 1-9z" />
    </svg>
  ),
};

const FAQ: [string, string][] = [
  [
    "What exactly is an option here?",
    "A contract between two wallets. The writer locks collateral and sets a strike, an expiry and a premium, all in HYPE. Whoever buys it pays the premium and can exercise until expiry: a call buys the writer's stock tokens at the strike, a put sells stock tokens to the writer at the strike. If it is never exercised, the writer gets the collateral back at expiry.",
  ],
  [
    "Who sets the prices?",
    "Writers do. Anyone can write an option at any strike and premium, and anyone can buy it. Settlement is physical, so no price feed is involved: the tokens and the HYPE change hands at the strike written into the option.",
  ],
  [
    "Can a writer fail to pay?",
    "No. Collateral is locked before an option can be sold: the full number of tokens for a call, the full strike value in HYPE for a put. Exercising moves that collateral directly.",
  ],
  [
    "Why HYPE?",
    "HYPE is Elysium's native coin, so there is nothing to bridge or approve: premiums, strikes and put collateral are sent straight from your wallet. The desk also accepts wrapped HYPE.",
  ],
  [
    "Where do the fees go?",
    `The desk takes 1% of each premium. It goes to the FeeRouter, which sends it to BuyBurn, which buys $${BRAND.ticker} and burns it. Every buy and every burn is an on-chain transaction anyone can check.`,
  ],
  [
    "Who controls the contracts?",
    "Settings sit behind a 48-hour timelock, so every change is public two days before it takes effect. A guardian can only pause new offers and purchases; exercising, cancelling and expiry never pause, and no one can move locked collateral.",
  ],
];

export default function Home() {
  return (
    <>
      <div className="wrap">
        <section className="hero">
          <div>
            <p className="eyebrow">Elysium · paid in HYPE</p>
            <h1>
              Options on tokenized stocks.
              <br />
              <span className="grad">Strike in HYPE.</span>
            </h1>
            <p className="lead">
              Buy and write covered calls and cash-secured puts on the stock tokens traded on Elysium. Every option is fully
              collateralized and settles on-chain, straight from your wallet.
            </p>
            <div className="row">
              <Link className="btn primary" href="/trade/">
                Open the desk
              </Link>
              <Link className="btn ghost" href="/docs/">
                How it works
              </Link>
            </div>
          </div>
          <Ticket />
        </section>
      </div>
      <Tape />
      <div className="wrap">
        <Stats />

        <section className="sec">
          <div className="sec-h">
            <p className="eyebrow">The desk</p>
            <h2>Two sides of every stock.</h2>
            <p>Everything runs from your wallet. Nothing to sign up for.</p>
          </div>
          <div className="prod">
            <Link className="card big" href="/trade/">
              <span className="icon">{icons.call}</span>
              <h3>Covered calls</h3>
              <p>
                Lock your stock tokens and sell the right to buy them at your strike. You keep the premium either way, and sell at the
                strike only if the option is exercised.
              </p>
              <div className="foot">
                <span className="tag">Physical settlement</span>
                <span className="tag">Exercise any time</span>
              </div>
            </Link>
            <Link className="card big" href="/trade/">
              <span className="icon">{icons.put}</span>
              <h3>Cash-secured puts</h3>
              <p>
                Lock HYPE and sell the right to sell you the stock at your strike. You keep the premium either way, and buy at the strike
                only if the option is exercised.
              </p>
              <div className="foot">
                <span className="tag">Collateral in HYPE</span>
                <span className="tag">No price feed</span>
              </div>
            </Link>
            <Link className="card" href="/docs/#token">
              <span className="icon">{icons.burn}</span>
              <h3>Buy and burn</h3>
              <p>The desk&apos;s 1% fee on every premium buys ${BRAND.ticker} and burns it, on-chain.</p>
              <div className="foot">
                <span className="tag violet">${BRAND.ticker}</span>
              </div>
            </Link>
          </div>
        </section>

        <section className="sec">
          <div className="sec-h">
            <p className="eyebrow">How an option trade works</p>
            <h2>Lock, sell, settle.</h2>
          </div>
          <div className="steps">
            <div className="card">
              <h3>The writer locks collateral</h3>
              <p>Tokens for a call, strike times size in HYPE for a put. It sits in the options contract, which has no function that can move it anywhere else.</p>
            </div>
            <div className="card">
              <h3>A buyer pays the premium</h3>
              <p>The premium goes straight to the writer in HYPE, less the 1% fee. Writers can limit how long an offer can be bought, and cancel it any time before it sells.</p>
            </div>
            <div className="card">
              <h3>Exercise or expire</h3>
              <p>Until expiry the holder can exercise and swap at the strike. After expiry the collateral goes back to the writer; anyone can trigger that, and the keeper does.</p>
            </div>
          </div>
        </section>

        <section className="sec">
          <div className="sec-h">
            <p className="eyebrow">Built in</p>
            <h2>What the code guarantees.</h2>
            <p>Every contract is published and verified on the Elysium explorer.</p>
          </div>
          <ul className="checks">
            <li>
              <span>
                <b>Full collateral.</b> No option can be sold before the writer has locked everything it could ever pay out.
              </span>
            </li>
            <li>
              <span>
                <b>No price feed.</b> Calls and puts settle at their strike, so no outside price can move anyone&apos;s collateral.
              </span>
            </li>
            <li>
              <span>
                <b>Settlement never pauses.</b> Exercising, expiring and cancelling keep working even while new offers are paused.
              </span>
            </li>
            <li>
              <span>
                <b>No one can block the other side.</b> A payment a wallet refuses is held for its owner to claim, so the other party&apos;s action still goes through.
              </span>
            </li>
            <li>
              <span>
                <b>48-hour timelock.</b> Every settings change is public two days before it runs.
              </span>
            </li>
          </ul>
          <TokenPanel />
        </section>

        <section className="sec">
          <div className="sec-h">
            <p className="eyebrow">FAQ</p>
            <h2>Questions, answered.</h2>
          </div>
          <div className="faq">
            {FAQ.map(([q, a]) => (
              <details key={q}>
                <summary>{q}</summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
        </section>

        <section className="cta">
          <h2>Trade stock options on Elysium from your wallet.</h2>
          <div className="row">
            <Link className="btn primary" href="/trade/">
              Open the desk
            </Link>
            <Link className="btn ghost" href="/docs/">
              Read the docs
            </Link>
          </div>
        </section>
      </div>
    </>
  );
}
