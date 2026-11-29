// Renders the Elystrike promo video (1080×1080, 30 fps, MP4) frame by frame: every frame is drawn at its exact time,
// then ffmpeg encodes them.
//   node launch-kit/video.js            -> launch-kit/elystrike-promo.mp4
// Needs Playwright with Chromium, and ffmpeg.
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const { chromium } = require("playwright");

const here = __dirname;
const SITE = process.env.SITE || "elystrike.fun";
const S = fs.readFileSync(path.join(here, "SpaceGrotesk.woff2")).toString("base64");
const M = fs.readFileSync(path.join(here, "JetBrainsMono.woff2")).toString("base64");
const FPS = 30;
const DURATION = 18;
const SIZE = 1080;
const STOCKS = ["wNVDAx", "wSPYx", "wQQQx", "wMUx", "wSKHYx", "EQNVDA", "EQTSLA", "EQAAPL", "EQMETA", "EQGOOG", "EQAMZN", "EQMU", "EQSPY", "EQQQQ", "EQSPCX", "EQANT"];

const html = `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face{font-family:S;src:url(data:font/woff2;base64,${S}) format("woff2");font-weight:300 700}
@font-face{font-family:M;src:url(data:font/woff2;base64,${M}) format("woff2");font-weight:100 800}
:root{--g:#00e676;--ink:#f2f4f8;--ink2:#c9cfda;--muted:#8a92a2;--bg:#07090c;--panel:#11151b;--line:rgba(255,255,255,.09)}
*{box-sizing:border-box}
html,body{margin:0;width:${SIZE}px;height:${SIZE}px;overflow:hidden;background:var(--bg);color:var(--ink);font-family:S}
#glow{position:absolute;inset:-200px;background:radial-gradient(ellipse at 80% 15%,rgba(0,230,118,.20),transparent 50%),radial-gradient(ellipse at 10% 95%,rgba(41,121,255,.14),transparent 50%)}
#grid{position:absolute;inset:0;background-image:linear-gradient(rgba(255,255,255,.035) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.035) 1px,transparent 1px);background-size:60px 60px}
.scene{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;opacity:0}
.word{font-family:M;font-weight:800;letter-spacing:.16em}
.word b{color:var(--g);font-weight:800}
.big{font-weight:700;font-size:96px;letter-spacing:-3px;line-height:1.02}
.g{color:var(--g)}
.sub{font-family:M;font-size:26px;color:var(--ink2);letter-spacing:.04em}
.chips{display:flex;flex-wrap:wrap;gap:16px;justify-content:center;width:900px}
.chip{font-family:M;font-size:30px;font-weight:700;padding:16px 24px;border:1px solid var(--line);border-radius:16px;background:var(--panel)}
.card{width:640px;border:1px solid var(--line);border-radius:28px;background:linear-gradient(160deg,rgba(0,230,118,.08),transparent 45%),var(--panel);padding:40px;text-align:left;box-shadow:0 40px 120px -40px rgba(0,230,118,.35)}
.row{display:flex;justify-content:space-between;align-items:center;padding:18px 0;border-bottom:1px solid var(--line);font-size:28px}
.row span{color:var(--muted)}
.row b{font-family:M;font-weight:700}
.tag{font-family:M;font-size:22px;font-weight:700;padding:8px 14px;border-radius:10px}
.up{color:#2ee58a;background:rgba(46,229,138,.12)}
.down{color:#ff6b6b;background:rgba(255,107,107,.12)}
.btn{margin-top:30px;height:84px;border-radius:18px;background:var(--g);color:#03140a;font-weight:700;font-size:30px;display:flex;align-items:center;justify-content:center}
</style></head><body>
<div id="glow"></div><div id="grid"></div>

<div class="scene" id="s1">
  <svg id="mark" viewBox="0 0 32 32" width="360" height="360">
    <path id="e" d="M23 6.5H9V25.5H23M9 16h8" fill="none" stroke="#f2f4f8" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>
    <path id="k" d="M15.5 23.5L26.5 8.5" fill="none" stroke="#00e676" stroke-width="3.4" stroke-linecap="round"/>
  </svg>
  <div class="word" id="w1" style="font-size:72px;margin-top:40px">ELY<b>STRIKE</b></div>
</div>

<div class="scene" id="s2">
  <div class="big" id="l1">Stock options<br>on Elysium.</div>
  <div class="big g" id="l2" style="margin-top:22px">Strike in HYPE.</div>
</div>

<div class="scene" id="s3">
  <div class="sub" id="c0" style="margin-bottom:40px">TOKENIZED STOCKS ON THE DESK</div>
  <div class="chips">${STOCKS.map((s, i) => `<div class="chip" id="c${i + 1}">${s}</div>`).join("")}</div>
</div>

<div class="scene" id="s4">
  <div class="card" id="card">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">
      <div style="font-size:40px;font-weight:700" id="tk">wNVDAx</div>
      <div class="tag up" id="kind">CALL</div>
    </div>
    <div class="row"><span>Strike</span><b id="strike">5.20 HYPE</b></div>
    <div class="row"><span>Size</span><b id="size">2 wNVDAx</b></div>
    <div class="row"><span>Premium</span><b id="prem">0.18 HYPE</b></div>
    <div class="row" style="border:0"><span>Collateral</span><b id="coll">Locked in full</b></div>
    <div class="btn" id="buy">Buy option</div>
  </div>
  <div class="sub" id="cap" style="margin-top:44px">Write it. Buy it. Exercise any time.</div>
</div>

<div class="scene" id="s5">
  <svg viewBox="0 0 24 24" width="180" height="180" id="flame"><path d="M12 2c1.2 3.6 6 6 6 12a6 6 0 0 1-12 0c0-2.4 1.2-3.6 2.4-4.8 0 2.4 1.2 3.6 2.4 3.6 0-3.6-1.2-7.2 1.2-10.8z" fill="none" stroke="#00e676" stroke-width="1.6" stroke-linejoin="round"/></svg>
  <div class="big" id="b1" style="font-size:84px;margin-top:30px">Every fee buys<br>and burns <span class="g">$ESTK</span></div>
  <div class="sub" id="b2" style="margin-top:30px">1% of each premium · on-chain</div>
</div>

<div class="scene" id="s6">
  <svg viewBox="0 0 32 32" width="170" height="170"><path d="M9 6.5h14M9 6.5v19M9 25.5h14M9 16h8" fill="none" stroke="#f2f4f8" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M15.5 23.5L26.5 8.5" fill="none" stroke="#00e676" stroke-width="3.4" stroke-linecap="round"/></svg>
  <div class="word" style="font-size:64px;margin-top:34px">ELY<b>STRIKE</b></div>
  <div style="font-size:40px;color:var(--ink2);margin-top:26px">Covered calls · Cash-secured puts</div>
  <div class="word" id="url" style="font-size:44px;margin-top:70px;padding:20px 34px;border:1px solid rgba(0,230,118,.5);border-radius:18px;color:var(--g)">${SITE}</div>
</div>

<script>
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ease = (x) => { x = clamp(x); return 1 - Math.pow(1 - x, 3); };
const prog = (t, a, b) => clamp((t - a) / (b - a));
const $ = (id) => document.getElementById(id);
// Scene visibility: fade in over 0.35s from a, fade out over 0.35s to b.
const vis = (t, a, b) => Math.min(ease(prog(t, a, a + 0.35)), 1 - ease(prog(t, b - 0.35, b)));
const lift = (el, p, dy = 40) => { el.style.opacity = p; el.style.transform = "translateY(" + (1 - p) * dy + "px)"; };
const eLen = $("e").getTotalLength(), kLen = $("k").getTotalLength();
$("e").style.strokeDasharray = eLen; $("k").style.strokeDasharray = kLen;

window.render = (t) => {
  $("glow").style.transform = "translate(" + Math.sin(t / 3) * 30 + "px," + Math.cos(t / 4) * 20 + "px)";
  // 1. Logo: the E draws, then the strike cuts through it.
  $("s1").style.opacity = vis(t, 0, 2.8);
  $("e").style.strokeDashoffset = eLen * (1 - ease(prog(t, 0.15, 1.1)));
  $("k").style.strokeDashoffset = kLen * (1 - ease(prog(t, 1.0, 1.45)));
  $("mark").style.transform = "scale(" + (1 + 0.06 * Math.sin(Math.PI * prog(t, 1.0, 1.6))) + ")";
  lift($("w1"), ease(prog(t, 1.4, 1.9)));
  // 2. Headline.
  $("s2").style.opacity = vis(t, 2.6, 5.4);
  lift($("l1"), ease(prog(t, 2.7, 3.2)));
  lift($("l2"), ease(prog(t, 3.3, 3.8)));
  // 3. Stocks.
  $("s3").style.opacity = vis(t, 5.2, 8.8);
  lift($("c0"), ease(prog(t, 5.3, 5.7)), 20);
  for (let i = 1; i <= ${STOCKS.length}; i++) {
    const p = ease(prog(t, 5.5 + i * 0.09, 5.9 + i * 0.09));
    const c = $("c" + i);
    c.style.opacity = p;
    c.style.transform = "scale(" + (0.8 + 0.2 * p) + ")";
    const glowOn = t > 7.2 && Math.floor((t - 7.2) * 6) % ${STOCKS.length} === i - 1;
    c.style.borderColor = glowOn ? "rgba(0,230,118,.7)" : "rgba(255,255,255,.09)";
    c.style.color = glowOn ? "#00e676" : "#f2f4f8";
  }
  // 4. Option ticket: a call, then a put.
  $("s4").style.opacity = vis(t, 8.6, 12.9);
  const cp = ease(prog(t, 8.7, 9.2));
  $("card").style.transform = "translateY(" + (1 - cp) * 60 + "px) scale(" + (0.94 + 0.06 * cp) + ")";
  $("card").style.opacity = cp;
  lift($("cap"), ease(prog(t, 9.3, 9.7)), 20);
  const put = t > 10.9;
  const flip = Math.abs(Math.cos(Math.PI * prog(t, 10.6, 11.2)));
  $("card").style.transform += " rotateX(" + (t > 10.6 && t < 11.2 ? (1 - flip) * 8 : 0) + "deg)";
  $("tk").textContent = put ? "EQTSLA" : "wNVDAx";
  $("kind").textContent = put ? "PUT" : "CALL";
  $("kind").className = "tag " + (put ? "down" : "up");
  $("strike").textContent = put ? "9.80 HYPE" : "5.20 HYPE";
  $("size").textContent = put ? "1 EQTSLA" : "2 wNVDAx";
  $("prem").textContent = put ? "0.25 HYPE" : "0.18 HYPE";
  $("coll").textContent = put ? "9.80 HYPE locked" : "2 wNVDAx locked";
  const press = (t > 10.1 && t < 10.35) || (t > 12.0 && t < 12.25);
  $("buy").style.transform = "scale(" + (press ? 0.96 : 1) + ")";
  $("buy").textContent = (t > 10.3 && t < 10.9) || t > 12.2 ? "Bought ✓" : "Buy option";
  // 5. Buy and burn.
  $("s5").style.opacity = vis(t, 12.7, 15.5);
  const fp = ease(prog(t, 12.8, 13.3));
  $("flame").style.transform = "scale(" + (0.6 + 0.4 * fp + 0.05 * Math.sin(t * 9)) + ")";
  $("flame").style.opacity = fp;
  lift($("b1"), ease(prog(t, 13.0, 13.5)));
  lift($("b2"), ease(prog(t, 13.6, 14.0)), 20);
  // 6. End card.
  $("s6").style.opacity = ease(prog(t, 15.3, 15.8));
  const up = ease(prog(t, 15.9, 16.4));
  $("url").style.opacity = up;
  $("url").style.transform = "scale(" + (0.9 + 0.1 * up) + ")";
};
window.render(0);
</script></body></html>`;

(async () => {
  const frames = fs.mkdtempSync(path.join(os.tmpdir(), "elystrike-frames-"));
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: SIZE, height: SIZE } });
  await page.setContent(html);
  await page.evaluate(() => document.fonts.ready);
  const total = FPS * DURATION;
  for (let i = 0; i < total; i++) {
    await page.evaluate((t) => window.render(t), i / FPS);
    await page.screenshot({ path: path.join(frames, `f${String(i).padStart(5, "0")}.png`) });
  }
  await browser.close();
  const out = path.join(here, "elystrike-promo.mp4");
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", String(FPS), "-i", path.join(frames, "f%05d.png"),
    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18", "-preset", "slow", "-movflags", "+faststart", out]);
  fs.rmSync(frames, { recursive: true, force: true });
  console.log(`Wrote ${out}`);
})();
