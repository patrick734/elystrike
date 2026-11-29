# Elystrike ($ESTK)

Stock options on Elysium, paid in HYPE. Anyone can write a covered call or a cash-secured put on the tokenized stocks
traded on Elysium (chain id 99901), and anyone can buy one. Strikes, premiums and put collateral are in HYPE. Options
settle physically (the stock tokens and the HYPE change hands at the strike), so no price feed is involved anywhere.
The desk's 1% fee on every premium buys $ESTK and burns it.

- **ElystrikeOptions**: the desk. Writers lock the full collateral (the tokens for a call, strike × size in HYPE for a
  put); buyers pay the premium and can exercise any time before expiry. Takes native HYPE (or wrapped HYPE), pays out
  native HYPE, and keeps anything a wallet refuses for it to claim, so no one can block the other side.
- **ElystrikeFeeRouter** → **ElystrikeBuyBurn**: fees go to BuyBurn, which buys the token through
  **ElystrikeSwapAdapter** (Uniswap v4, native or wrapped HYPE pools) and burns it, or sends it to the dead address
  when the token has no `burn`. Nothing can be withdrawn from BuyBurn.
- **ElystrikeTimelock** (48 hours) owns the settings.

| Folder | Contents |
|---|---|
| `contracts/` | Hardhat project: the contracts, their tests, and the deploy, verify and governance scripts |
| `keeper/` | The keeper bot: returns expired collateral, routes fees, buys and burns |
| `web/` | Next.js site (static export): the options desk, docs, terms and privacy |
| `tools/` | Wallet tools: encrypted keystores, the keeper key straight into a GitHub secret |
| `launch-kit/` | Brand kit: logo, X profile picture and banner, share card (`node launch-kit/render.js` redraws them) |

## Tests

```bash
cd contracts && npm install && npx hardhat test       # 87 tests, including real swaps through Uniswap v4's PoolManager
cd ../keeper && npm install && npm test
```

The keeper also has an end-to-end test against a local node; see `keeper/README.md`.

## Running the site locally

```bash
cd contracts && npx hardhat node                                  # terminal 1
npx hardhat run scripts/deploy.js --network localhost && npm run export-abis
cd ../web && npm install && NEXT_PUBLIC_ENABLE_LOCAL=1 npm run dev  # seeded local demo
```

## Settings

Everything about the chain and the launch is in `contracts/config/elysium.json`:

- `stockTokens`: the stock tokens to list, by ticker: `{ "NVDA": { "name": "NVIDIA", "address": "0x..." } }`.
- `launch.markets`: which of them the deploy lists (more can be listed later through the timelock).
- `launch.options`: the fee (1%) and the smallest option (1 HYPE of strike value).
- `launch.buyBurnMaxHypePerRun`, `buyBurnMinIntervalSeconds`: how much one buy-and-burn may spend, and how often.

The site's own links come from the host's environment (Vercel: Settings, Environment Variables), so nothing shows
before it exists: `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_X_URL`, `NEXT_PUBLIC_TELEGRAM_URL`, `NEXT_PUBLIC_GITHUB_URL`,
`NEXT_PUBLIC_CONTACT_EMAIL`. The name, ticker and tagline can be changed the same way (`NEXT_PUBLIC_BRAND_NAME`,
`NEXT_PUBLIC_BRAND_TICKER`, `NEXT_PUBLIC_BRAND_TAGLINE`).

## Launch

1. **New wallets.** A dev wallet (deploys, then proposes and executes timelock changes and acts as guardian) and a
   keeper wallet (a bot that only returns collateral and runs buy-and-burn). Keys are generated on your computer and
   never shown:
   ```bash
   node tools/wallet.js create elystrike-dev        # encrypted keystore; prints the address only
   node tools/wallet.js keeper-secret                # key goes straight into the GitHub secret KEEPER_PRIVATE_KEY
   ```
   The keystore password is kept in `~/.foundry/elystrike.pw`: back up that file and `~/.foundry/keystores/elystrike-dev`
   together. Put the keeper address in `launch.env` (copy `launch.env.example`), and send a little HYPE to both wallets for gas.
2. **Stocks.** `contracts/config/elysium.json` holds the stock tokens found on Elysium (xStocks and EQX tokenized
   stocks). After the deploy, `./govern.sh list-stocks` lists every one the desk doesn't list yet, from the dev wallet
   with no timelock wait; `./govern.sh list-market 0x<token> TICKER` lists a single new one. The dev wallet can only
   list and delist; it can't touch fees, limits or anyone's collateral.
3. **Rehearse, then deploy.** `./launch.sh --rehearsal` runs the whole deploy on a local copy of Elysium and spends
   nothing; `./launch.sh` deploys for real.
4. **Publish.** Commit and push (the site and the keeper pick up `contracts/deployments/elysium.json`), then
   `./verify.sh` publishes the source on the Elysium explorer.
5. **Timelock handoff.** `./govern.sh handoff`, and again after 48 hours.
6. **Token.** Launch $ESTK on Montra, then `./set-token.sh 0x<token>` and, once it trades,
   `./govern.sh register-pool` (it finds the token's pool on-chain).
7. **Keeper live.** Set the GitHub repository variable `KEEPER_LIVE=1`.
