// Lists every stock token in config/elysium.json (stockTokens) that the desk doesn't list yet, from the dev wallet
// (the lister). One transaction per stock; already-listed ones are skipped, so it's safe to run again.
//   npx hardhat run scripts/list-stocks.js --network elysium
const fs = require("fs");
const path = require("path");
const { ethers, network } = require("hardhat");
const config = require("../config/elysium.json");

async function main() {
  const label = network.name === "hardhat" ? "fork" : network.name;
  const file = path.join(__dirname, "..", "deployments", `${label}.json`);
  if (!fs.existsSync(file)) throw new Error(`No deployment file ${file}. Deploy first.`);
  const d = JSON.parse(fs.readFileSync(file, "utf8"));
  const [signer] = await ethers.getSigners();
  if (!signer) throw new Error("No dev wallet signer: keystore ~/.foundry/keystores/elystrike-dev (or DEPLOYER_ACCOUNT) not found.");
  const desk = await ethers.getContractAt("ElystrikeOptions", d.options, signer);
  let listed = 0;
  for (const [ticker, t] of Object.entries(config.stockTokens)) {
    const m = await desk.markets(t.address);
    if (m.listed) {
      console.log(`  ${ticker.padEnd(8)} already listed`);
    } else if ((await ethers.provider.getCode(t.address)) === "0x") {
      console.log(`  ${ticker.padEnd(8)} skipped: no contract at ${t.address}`);
      continue;
    } else {
      const tx = await desk.setMarket(t.address, true);
      await tx.wait();
      listed++;
      console.log(`  ${ticker.padEnd(8)} listed  ${tx.hash}`);
    }
    d.markets[ticker] = { token: ethers.getAddress(t.address), name: t.name };
  }
  fs.writeFileSync(file, JSON.stringify(d, null, 2) + "\n");
  console.log(`\n${listed} newly listed. Updated ${path.relative(process.cwd(), file)}.`);
}

main().catch((e) => {
  console.error(e.shortMessage || e.message);
  process.exit(1);
});
