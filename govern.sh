#!/usr/bin/env bash
# Dev-wallet governance transactions after launch:
#   ./govern.sh handoff         schedule the timelock handoff; run again after 48h to execute it
#   ./govern.sh list-stocks     list every stock in contracts/config/elysium.json that isn't listed yet
#   ./govern.sh list-market 0x<stock token> [TICKER]   list one stock on the desk now (LIST=0 to delist)
#   ./govern.sh register-pool   once the token trades on Montra: register its pool so BuyBurn can buy and burn
set -uo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
. "$ROOT/tools/env.sh"
load_launch_env "$ROOT/launch.env"
export DEPLOYER_ACCOUNT="${DEPLOYER_ACCOUNT:-elystrike-dev}"
[ -n "${ELYSIUM_RPC_URL:-}" ] && export ELYSIUM_RPC_URL
case "${1:-}" in
  handoff) S=scripts/handoff.js ;;
  register-pool) S=scripts/register-pool-send.js ;;
  list-stocks) S=scripts/list-stocks.js ;;
  list-market)
    [[ "${2:-}" =~ ^0x[0-9a-fA-F]{40}$ ]] || { echo "Usage: ./govern.sh list-market 0x<stock token address> [TICKER]"; exit 1; }
    export TOKEN="$2" TICKER="${3:-}"; S=scripts/list-market.js ;;
  *) sed -n 2,6p "$0"; exit 1 ;;
esac
cd "$ROOT/contracts" && npx hardhat run "$S" --network elysium || exit 1
case "${1:-}" in
  list-stocks|list-market) npm run export-abis --silent && echo "Site data updated. Publish it: git add -A && git commit -m \"List stocks\" && git push" ;;
esac
