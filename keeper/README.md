# Elystrike keeper

A small Node.js bot (ethers v6) that runs the protocol's routine duties, one cycle at a time:

| Duty | Calls | Who may call |
|---|---|---|
| Hand writers back the collateral of options that expired or never sold | `Options.expire` | anyone |
| Forward the desk's fees, then buy and burn the token | `FeeRouter.routeMany`, `BuyBurn.buyAndBurn` | anyone / keeper |

Every call is simulated from the keeper address first. A call whose simulation reverts is logged and skipped, so one
failing step never stops the rest of the cycle.

## Running

The keeper reads ABIs from `contracts/artifacts` (run `npx hardhat compile` there first) and addresses from
`contracts/deployments/<KEEPER_NETWORK>.json`.

```bash
node src/index.js --once                                   # dry run: simulates, sends nothing
DRY_RUN=0 KEEPER_PRIVATE_KEY=... node src/index.js         # live, looping
```

**Recommended:** GitHub Actions (`.github/workflows/keeper.yml`). The key lives only in the repository secret
`KEEPER_PRIVATE_KEY`, created by `node tools/wallet.js keeper-secret`, which prints the address and never the key. The
workflow runs a cycle about every 15 minutes and stays in dry-run mode until the repository variable `KEEPER_LIVE` is
`1`. The keeper wallet needs a little HYPE for gas.

| Variable | Default | Meaning |
|---|---|---|
| `KEEPER_PRIVATE_KEY` | none | Required when `DRY_RUN=0`. Read from the environment only, never logged. |
| `DRY_RUN` | dry run | Only `DRY_RUN=0` sends transactions. |
| `RPC_URL` | public Elysium RPC | JSON-RPC endpoint. |
| `KEEPER_NETWORK` | `elysium` | Picks the deployment file. |
| `KEEPER_CONFIG` | none | JSON file merged over `config.json`. |
| `KEEPER_STATE_FILE` | none | Keeps the options scan position between one-shot runs. |
| `LOG_JSON`, `LOG_LEVEL` | off, `info` | Log format and verbosity. |

`config.json`: `options.maxPerCycle` caps how many expired options one cycle releases; `buyBurn.slippageBps` is the
most a buy may come in under its simulated quote; `buyBurn.defaultRoute` is `"default"`, the swap adapter's own path
(the token's wrapped-HYPE pool, or its native-HYPE pool). Give a route per input in `buyBurn.routes`, as hops:
`"IN"`, `"WHYPE"`, `"HYPE"`, `"TOKEN"` or a market ticker.

Until the token's pool is registered on the swap adapter (`./govern.sh register-pool`, once the token trades),
buy-and-burn quotes revert and fees simply wait in BuyBurn.

## Tests

```bash
npm test                                         # offline: routes, revert decoding
```

End to end against a local node (port 8547):

```bash
cd ../contracts && npx hardhat node --port 8547                       # terminal 1
npx hardhat run scripts/deploy.js --network keeper                    # terminal 2
cd ../keeper && npm run smoke
```

The smoke test runs a dry cycle (asserts nothing was sent), buys a few offers so fees wait in the FeeRouter, runs a
live cycle (fees routed, bought and burned) and one after the options expire (collateral returned, the desk holds no
HYPE). It only runs on chain id 31337.
