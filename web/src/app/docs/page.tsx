import type { Metadata } from "next";
import { catalog } from "@/generated/catalog";
import { BRAND } from "@/lib/brand";
import { DEPLOYMENT, addressUrl } from "@/lib/deployment";

export const metadata: Metadata = { title: "Docs" };

const SECTIONS = [
  ["overview", "Overview"],
  ["options", "Options desk"],
  ["hype", "Paying in HYPE"],
  ["fees", "Fees"],
  ["token", "Buy and burn"],
  ["governance", "Governance and roles"],
  ["contracts", "Contracts"],
] as const;

function contracts(): [string, string][] {
  const d = DEPLOYMENT;
  if (!d) return [];
  const rows: [string, string][] = [
    ["Options desk (ElystrikeOptions)", d.options],
    ["FeeRouter", d.feeRouter],
    ["BuyBurn", d.buyBurn],
    ["Swap adapter", d.swapAdapter],
    ["Timelock", d.timelock],
    ["Wrapped HYPE", d.whype],
  ];
  if (d.token) rows.push([`Token${d.tokenSymbol ? ` ($${d.tokenSymbol})` : ""}`, d.token]);
  return rows;
}

export default function Docs() {
  const rows = contracts();
  const listed = Object.keys(DEPLOYMENT?.markets ?? {});
  const n = BRAND.name;
  const t = BRAND.ticker;
  return (
    <div className="wrap page">
      <div className="page-h">
        <div>
          <p className="eyebrow">Docs</p>
          <h1>How {n} works</h1>
        </div>
      </div>
      <div className="docs">
        <nav aria-label="Sections">
          {SECTIONS.map(([id, label]) => (
            <a key={id} href={`#${id}`}>
              {label}
            </a>
          ))}
        </nav>
        <article className="prose">
          <h2 id="overview">Overview</h2>
          <p>
            {n} is an options desk on {catalog.chainName} (chain id {catalog.chainId}) for the tokenized stocks traded there. Anyone can write
            a covered call or a cash-secured put, and anyone can buy one. Strikes, premiums and put collateral are all in HYPE, the
            chain&apos;s native coin. Options settle physically: the stock tokens and the HYPE change hands at the strike, so no price feed is
            involved anywhere.
          </p>
          <p>
            {listed.length
              ? `Listed on the desk: ${listed.join(", ")}.`
              : "Stock tokens are listed on the desk on-chain; the desk page shows every one that is listed."}
          </p>

          <h2 id="options">Options desk</h2>
          <p>
            <code>ElystrikeOptions</code> lists covered calls and cash-secured puts written by anyone. A strike is the HYPE price for one whole
            stock token; the premium is the total HYPE the buyer pays.
          </p>
          <ul>
            <li>
              <b>Write.</b> Pick call or put, size, strike, premium and expiry (1 hour to 180 days). A call locks the tokens; a put locks
              strike × size in HYPE, rounded up. The strike value has to be at least the desk&apos;s minimum (1 HYPE at launch).
            </li>
            <li>
              <b>Buying window.</b> Optionally limit how long the offer can be bought, so a premium priced for today isn&apos;t picked up
              days later. An unsold offer can be cancelled at any time.
            </li>
            <li>
              <b>Buy.</b> Pay the premium. It goes straight to the writer, less the fee.
            </li>
            <li>
              <b>Exercise.</b> Any time before expiry. A call holder pays the strike value in HYPE and receives the tokens; a put holder
              delivers the tokens and receives the locked HYPE.
            </li>
            <li>
              <b>Expiry.</b> After expiry anyone can return the collateral of an option that was not exercised, or of an offer nobody
              bought. The keeper does it automatically.
            </li>
            <li>
              <b>Transfer.</b> The holder can hand an option to another wallet, which can then exercise it.
            </li>
          </ul>

          <h2 id="hype">Paying in HYPE</h2>
          <p>
            Send HYPE straight from your wallet: there is nothing to approve for the HYPE side. The desk also accepts wrapped HYPE (approve it
            and send no HYPE), which is how smart-contract wallets usually pay. Inside, the desk holds wrapped HYPE, and pays every HYPE amount
            out as native HYPE.
          </p>
          <p>
            If a wallet can&apos;t receive HYPE (a contract that refuses it, say), the payment is kept for it as wrapped HYPE, and the other
            party&apos;s action still goes through. The owner collects it under Your options → Claim. The same holds for a stock token that
            refuses a transfer.
          </p>

          <h2 id="fees">Fees</h2>
          <table>
            <tbody>
              <tr>
                <th>Options desk</th>
                <td>1% of each premium, paid by the buyer out of the premium (hard cap 3%). Each option keeps the fee it was written with.</td>
              </tr>
              <tr>
                <th>Exercise, cancel, expiry</th>
                <td>No fee.</td>
              </tr>
            </tbody>
          </table>

          <h2 id="token">Buy and burn</h2>
          <p>
            Every fee goes to <code>FeeRouter</code>, which anyone can call to forward it to <code>BuyBurn</code>. BuyBurn can only spend what it
            holds on ${t}, and burns every token it buys (with the token&apos;s own burn, or by sending it to the dead address when the token has
            none). It has no withdrawal function. Runs are spaced at least an hour apart and capped in size, which bounds what a bad quote can
            cost, and each run must get at least the amount its own simulation promised, less 2%.
          </p>
          <p>
            ${t} launches on {catalog.launchpad.name}. Until its pool is registered on the swap adapter, fees simply wait in BuyBurn.
          </p>

          <h2 id="governance">Governance and roles</h2>
          <table>
            <tbody>
              <tr>
                <th>Timelock (48 hours)</th>
                <td>Owns the settings: listing markets, the fee within its cap, the minimum size, BuyBurn&apos;s limits, the swap pools, unpausing. Every change is scheduled in public first.</td>
              </tr>
              <tr>
                <th>Guardian</th>
                <td>Can pause new offers and purchases, and halt BuyBurn. Cannot unpause or move funds.</td>
              </tr>
              <tr>
                <th>Lister</th>
                <td>The dev wallet. Can list and delist stock tokens on the desk, with no wait, and nothing else. Delisting only stops new offers.</td>
              </tr>
              <tr>
                <th>Keeper</th>
                <td>A bot. Returns expired collateral and runs BuyBurn within its caps.</td>
              </tr>
              <tr>
                <th>Anyone</th>
                <td>Can expire options, route fees and burn held tokens.</td>
              </tr>
            </tbody>
          </table>
          <p>No contract can be upgraded, and none has a function that lets an admin take locked collateral.</p>

          <h2 id="contracts">Contracts</h2>
          {rows.length ? (
            <table>
              <tbody>
                {rows.map(([name, a]) => (
                  <tr key={a + name}>
                    <th>{name}</th>
                    <td>
                      <a href={addressUrl(a)} target="_blank" rel="noopener">
                        {a}
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p>The addresses appear here as soon as the contracts are deployed.</p>
          )}
          <p>All source code is MIT-licensed and verified on the {catalog.chainName} explorer.</p>
        </article>
      </div>
    </div>
  );
}
