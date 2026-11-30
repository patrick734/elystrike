// Renders the image for the "your stock tokens can earn while you hold them" post (1600×900, X's 16:9).
//   node launch-kit/post-earn.js      -> launch-kit/post-earn-premium.png
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const here = __dirname;
const S = fs.readFileSync(path.join(here, "SpaceGrotesk.woff2")).toString("base64");
const M = fs.readFileSync(path.join(here, "JetBrainsMono.woff2")).toString("base64");
const mark = `<svg viewBox="0 0 32 32" width="46" height="46"><path d="M9 6.5h14M9 6.5v19M9 25.5h14M9 16h8" fill="none" stroke="#f2f4f8" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M15.5 23.5L26.5 8.5" fill="none" stroke="#00e676" stroke-width="3.4" stroke-linecap="round"/></svg>`;

const html = `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face{font-family:S;src:url(data:font/woff2;base64,${S}) format("woff2");font-weight:300 700}
@font-face{font-family:M;src:url(data:font/woff2;base64,${M}) format("woff2");font-weight:100 800}
*{box-sizing:border-box}
body{margin:0;width:1600px;height:900px;overflow:hidden;color:#f2f4f8;font-family:S;
 background:radial-gradient(ellipse at 85% 10%,rgba(0,230,118,.18),transparent 50%),radial-gradient(ellipse at 5% 100%,rgba(41,121,255,.13),transparent 50%),#07090c}
.grid{position:absolute;inset:0;background-image:linear-gradient(rgba(255,255,255,.035) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.035) 1px,transparent 1px);background-size:56px 56px}
.brand{position:absolute;left:90px;top:70px;display:flex;align-items:center;gap:14px;font-family:M;font-weight:800;font-size:30px;letter-spacing:.14em}
.brand b{color:#00e676}
h1{position:absolute;left:90px;top:170px;margin:0;font-weight:700;font-size:78px;line-height:1.04;letter-spacing:-2px;width:700px}
h1 span{color:#00e676}
.lines{position:absolute;left:90px;top:520px;font-size:30px;color:#c9cfda;line-height:1.6}
.lines div::before{content:"✓";color:#00e676;font-weight:700;margin-right:16px}
.url{position:absolute;left:90px;bottom:70px;font-family:M;font-weight:800;font-size:28px;color:#00e676;letter-spacing:.1em}
.card{position:absolute;right:90px;top:140px;width:640px;border:1px solid rgba(255,255,255,.1);border-radius:28px;padding:38px;
 background:linear-gradient(160deg,rgba(0,230,118,.09),transparent 45%),#11151b;box-shadow:0 40px 120px -40px rgba(0,230,118,.4)}
.top{display:flex;justify-content:space-between;align-items:center;margin-bottom:10px}
.tk{font-size:40px;font-weight:700}
.tk small{display:block;font-size:20px;color:#8a92a2;font-weight:400;margin-top:2px}
.tag{font-family:M;font-size:22px;font-weight:700;padding:8px 14px;border-radius:10px;color:#2ee58a;background:rgba(46,229,138,.12)}
.row{display:flex;justify-content:space-between;padding:17px 0;border-bottom:1px solid rgba(255,255,255,.08);font-size:26px}
.row span{color:#8a92a2}
.row b{font-family:M;font-weight:700}
.swap{margin-top:22px;display:grid;grid-template-columns:1fr 1fr;gap:16px}
.prem{margin-top:26px;border-radius:18px;background:#00e676;color:#03140a;font-weight:700;font-size:30px;padding:20px 24px}
.prem small{display:block;font-size:19px;font-weight:500;margin-top:4px;color:#0a3a20}
.leg em{display:block;font-style:normal;font-size:18px;color:#8a92a2;margin-top:6px}
h1{width:720px}
.leg{border:1px solid rgba(255,255,255,.1);border-radius:18px;padding:18px;text-align:center;background:#0c0f14}
.leg span{display:block;font-size:19px;color:#8a92a2;margin-bottom:6px}
.leg b{font-family:M;font-size:30px}
.arrow{font-size:40px;color:#00e676}
.btn{margin-top:26px;height:76px;border-radius:18px;background:#00e676;color:#03140a;font-weight:700;font-size:28px;display:flex;align-items:center;justify-content:center}
</style></head><body><div class="grid"></div>
<div class="brand">${mark}<span>ELY<b>STRIKE</b></span></div>
<h1>Your stock tokens can <span>earn while you hold them.</span></h1>
<div class="lines"><div>Write a covered call</div><div>Keep the premium either way</div><div>Paid in HYPE, on Elysium</div></div>
<div class="url">elystrike.fun</div>
<div class="card">
  <div class="top"><div class="tk">wNVDAx<small>Wrapped NVIDIA xStock</small></div><div class="tag">COVERED CALL</div></div>
  <div class="row"><span>You lock</span><b>2 wNVDAx</b></div>
  <div class="row"><span>Strike</span><b>4.5 HYPE</b></div>
  <div class="row" style="border:0"><span>Expiry</span><b>1 week</b></div>
  <div class="prem">Premium → your wallet<small>in HYPE, the moment it's bought · yours either way</small></div>
  <div class="swap">
    <div class="leg"><span>If exercised</span><b>+9 HYPE</b><em>you sell at your strike</em></div>
    <div class="leg"><span>If not</span><b>2 wNVDAx</b><em>back to you at expiry</em></div>
  </div>
</div>
</body></html>`;

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  await page.setContent(html);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  const out = path.join(here, "post-earn-premium.png");
  await page.screenshot({ path: out });
  await browser.close();
  console.log(`Wrote ${out}`);
})();
