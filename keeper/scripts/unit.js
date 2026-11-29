// Offline unit tests for the keeper: swap routes and revert decoding. Needs the compiled contracts (ABIs).
//   npm test
const assert = require("assert/strict");
const { ethers } = require("ethers");
const { buildRoute } = require("../src/routes");
const { reason } = require("../src/chain");
const abis = require("../src/abis");

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  PASS ${name}`);
  } catch (e) {
    console.log(`  FAIL ${name}\n       ${e.message}`);
    process.exitCode = 1;
  }
}

console.log("routes");
const WHYPE = "0x0269031ace34a7821e9D9980d087c35cE7c19EEF";
const NVDA = "0xc0D6457C16Cc70d6790Dd43521C899C87ce02f35";
const TOKEN = "0x1111111111111111111111111111111111111111";
const ctx = { dep: { whype: WHYPE, token: TOKEN, markets: { NVDA: { token: NVDA } } } };
const decode = (r) => ethers.AbiCoder.defaultAbiCoder().decode(["address[]"], r)[0].map(String);
test('"default" and [] mean the adapter default path (0x)', () => {
  assert.equal(buildRoute(ctx, "default", WHYPE, TOKEN).route, "0x");
  assert.equal(buildRoute(ctx, [], WHYPE, TOKEN).route, "0x");
});
test("wrapped HYPE straight into the token: WHYPE -> TOKEN", () => {
  const { route, path } = buildRoute(ctx, ["IN", "WHYPE", "TOKEN"], WHYPE, TOKEN);
  assert.deepEqual(path, [ethers.getAddress(WHYPE), TOKEN]);
  assert.deepEqual(decode(route), path);
});
test("wrapped HYPE through the token's native-HYPE pool: HYPE -> TOKEN", () => {
  const { path } = buildRoute(ctx, ["HYPE", "TOKEN"], WHYPE, TOKEN);
  assert.deepEqual(path, [ethers.ZeroAddress, TOKEN]);
});
test("a stock token through HYPE: NVDA -> HYPE -> TOKEN", () => {
  const { path } = buildRoute(ctx, ["IN", "HYPE", "TOKEN"], NVDA, TOKEN);
  assert.deepEqual(path, [ethers.getAddress(NVDA), ethers.ZeroAddress, TOKEN]);
});
test("a route that does not start at the input or end at the token is rejected", () => {
  assert.throws(() => buildRoute(ctx, ["IN", "HYPE"], WHYPE, TOKEN));
  assert.throws(() => buildRoute(ctx, ["HYPE", "TOKEN"], NVDA, TOKEN));
  assert.throws(() => buildRoute(ctx, ["IN", "NOPE", "TOKEN"], WHYPE, TOKEN));
  assert.throws(() => buildRoute({ dep: { whype: WHYPE, token: null } }, ["IN", "TOKEN"], WHYPE, TOKEN));
});

console.log("revert decoding");
test("custom errors decode by name, including nested ones", () => {
  const bb = new ethers.Interface(abis.BuyBurn);
  assert.equal(reason({ data: bb.encodeErrorResult("TooSoon", []) }), "TooSoon()");
  const ad = new ethers.Interface(abis.SwapAdapter);
  assert.equal(reason({ error: { data: ad.encodeErrorResult("InvalidRoute", []) } }), "InvalidRoute()");
  const desk = new ethers.Interface(abis.Options);
  assert.equal(reason({ data: desk.encodeErrorResult("TooEarly", []) }), "TooEarly()");
});

console.log(process.exitCode ? "\nunit tests FAILED" : `\nall ${passed} unit tests passed`);
