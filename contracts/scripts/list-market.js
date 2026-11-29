// Lists a stock token on the options desk, from the dev wallet (the lister). No timelock: listing only lets people
// write options on that token. LIST=0 delists it (existing options are unaffected).
//   TOKEN=0x... TICKER=NVDA npx hardhat run scripts/list-market.js --network elysium
const fs = require("fs");
const path = require("path");
const { ethers, network } = require("hardhat");

async function main() {
  const label = network.name === "hardhat" ? "fork" : network.name;
  const file = path.join(__dirname, "..", "deployments", `${label}.json`);
  if (!fs.existsSync(file)) throw new Error(`No deployment file ${file}. Deploy first.`);
  const d = JSON.parse(fs.readFileSync(file, "utf8"));
  const token = process.env.TOKEN;
  if (!token || !ethers.isAddress(token)) throw new Error("Set TOKEN to the stock token's address");
  if ((await ethers.provider.getCode(token)) === "0x") throw new Error(`No contract at ${token}`);
  const list = process.env.LIST !== "0";
  const [signer] = await ethers.getSigners();
  if (!signer) throw new Error("No dev wallet signer: keystore ~/.foundry/keystores/elystrike-dev (or DEPLOYER_ACCOUNT) not found.");
  const erc20 = new ethers.Contract(token, ["function symbol() view returns (string)", "function name() view returns (string)", "function decimals() view returns (uint8)"], ethers.provider);
  const [symbol, name, decimals] = await Promise.all([erc20.symbol(), erc20.name(), erc20.decimals()]);
  const ticker = (process.env.TICKER || symbol).toUpperCase();
  const desk = await ethers.getContractAt("ElystrikeOptions", d.options, signer);
  console.log(`${list ? "Listing" : "Delisting"} ${ticker} (${name}, ${decimals} decimals) at ${token} from ${signer.address}`);
  const tx = await desk.setMarket(token, list);
  await tx.wait();
  if (list) d.markets[ticker] = { token: ethers.getAddress(token), name: process.env.NAME || name };
  else delete d.markets[ticker];
  fs.writeFileSync(file, JSON.stringify(d, null, 2) + "\n");
  console.log(`Done: ${tx.hash}. Updated ${path.relative(process.cwd(), file)}.`);
}

main().catch((e) => {
  console.error(e.shortMessage || e.message);
  process.exit(1);
});
