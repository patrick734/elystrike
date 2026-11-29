// Records the "How to use Elystrike" video: drives the real site in a browser against a local copy of the contracts,
// with a visible cursor and step captions, captures it frame by frame and encodes a 1920×1080 MP4.
//
//   cd contracts && npx hardhat node                                         (terminal 1)
//   npx hardhat run scripts/deploy.js --network localhost && npm run export-abis
//   cd ../web && NEXT_PUBLIC_ENABLE_LOCAL=1 NEXT_PUBLIC_LOCAL_NAME=Elysium npx next build && npx serve -l 4600 out
//   node launch-kit/howto.js                                                 -> launch-kit/elystrike-how-to.mp4
//
// The wallet is a test wallet that forwards to the local node (a Hardhat dev account, unlocked there).
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const { chromium } = require("playwright");

const URL = process.env.URL || "http://127.0.0.1:4600";
const RPC = process.env.RPC || "http://127.0.0.1:8545";
const SITE = process.env.SITE || "elystrike.fun";
const ACCOUNT = "0x14dC79964da2C08b23698B3D3cc7Ca32193d9955"; // Hardhat #7: holds HYPE, no stock tokens
// Drawn at 1280×720 CSS pixels and captured at 1.5× (1920×1080), so the site reads large and sharp.
const W = 1280;
const H = 720;
const here = __dirname;
const S = fs.readFileSync(path.join(here, "SpaceGrotesk.woff2")).toString("base64");
const M = fs.readFileSync(path.join(here, "JetBrainsMono.woff2")).toString("base64");

// Everything drawn on top of the site: cursor, click ripple, caption bar, title cards.
const overlay = ({ fontS, fontM, site }) => {
  const css = `
@font-face{font-family:HS;src:url(data:font/woff2;base64,${fontS}) format("woff2");font-weight:300 700}
@font-face{font-family:HM;src:url(data:font/woff2;base64,${fontM}) format("woff2");font-weight:100 800}
#hc{position:fixed;left:0;top:0;width:28px;height:28px;z-index:2147483647;pointer-events:none;transition:transform .75s cubic-bezier(.2,.7,.2,1);filter:drop-shadow(0 3px 6px rgba(0,0,0,.6))}
.hr{position:fixed;width:16px;height:16px;margin:-8px 0 0 -8px;border-radius:50%;border:3px solid #00e676;z-index:2147483646;pointer-events:none;animation:hr .6s ease-out forwards}
@keyframes hr{from{transform:scale(.4);opacity:1}to{transform:scale(3.4);opacity:0}}
#hb{position:fixed;left:50%;top:66px;transform:translateX(-50%) translateY(-16px);opacity:0;transition:all .45s ease;z-index:2147483645;pointer-events:none;
 display:flex;align-items:center;gap:14px;padding:12px 20px 12px 12px;border-radius:14px;background:rgba(10,13,17,.92);border:1px solid rgba(0,230,118,.45);box-shadow:0 20px 60px -20px rgba(0,0,0,.8);max-width:1220px}
#hb.on{opacity:1;transform:translateX(-50%) translateY(0)}
#hb i{font-style:normal;font-family:HM;font-weight:800;font-size:18px;color:#03140a;background:#00e676;border-radius:10px;min-width:38px;height:38px;display:grid;place-items:center}
#hb span{font-family:HS;font-size:22px;font-weight:600;color:#f2f4f8;white-space:nowrap}
#hb small{display:block;font-family:HS;font-size:15.5px;font-weight:400;color:#aab3c0;margin-top:2px;white-space:nowrap}
#ht{position:fixed;inset:0;z-index:2147483640;display:flex;flex-direction:column;align-items:center;justify-content:center;opacity:0;transition:opacity .6s ease;pointer-events:none;
 background:radial-gradient(ellipse at 80% 15%,rgba(0,230,118,.2),transparent 50%),radial-gradient(ellipse at 10% 95%,rgba(41,121,255,.14),transparent 50%),#07090c;color:#f2f4f8;text-align:center}
#ht.on{opacity:1}
#ht .w{font-family:HM;font-weight:800;letter-spacing:.16em;font-size:48px;margin-top:24px}
#ht .w b{color:#00e676}
#ht h1{font-family:HS;font-weight:700;font-size:70px;letter-spacing:-2px;margin:28px 0 0;line-height:1.05}
#ht p{font-family:HS;font-size:27px;color:#c9cfda;margin:22px 0 0}
#ht .u{font-family:HM;font-weight:800;font-size:34px;letter-spacing:.12em;color:#00e676;margin-top:38px;padding:14px 26px;border:1px solid rgba(0,230,118,.5);border-radius:16px}`;
  const mark = `<svg viewBox="0 0 32 32" width="124" height="124"><path d="M9 6.5h14M9 6.5v19M9 25.5h14M9 16h8" fill="none" stroke="#f2f4f8" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M15.5 23.5L26.5 8.5" fill="none" stroke="#00e676" stroke-width="3.4" stroke-linecap="round"/></svg>`;
  const install = () => {
    if (document.getElementById("hc")) return;
    const st = document.createElement("style");
    st.textContent = css;
    document.head.appendChild(st);
    const c = document.createElement("div");
    c.id = "hc";
    c.innerHTML = `<svg viewBox="0 0 24 24" width="28" height="28"><path d="M4 2.5l15 9.2-6.6 1.5 3.8 7.3-2.8 1.4-3.8-7.3L4.8 19z" fill="#fff" stroke="#07090c" stroke-width="1.4" stroke-linejoin="round"/></svg>`;
    c.style.transform = `translate(${innerWidth * 0.62}px, ${innerHeight * 0.55}px)`;
    document.body.appendChild(c);
    const b = document.createElement("div");
    b.id = "hb";
    b.innerHTML = "<i></i><div><span></span><small></small></div>";
    document.body.appendChild(b);
    const t = document.createElement("div");
    t.id = "ht";
    document.body.appendChild(t);
    window.__h = {
      cursor: (x, y) => (c.style.transform = `translate(${x - 4}px, ${y - 2}px)`),
      ripple: (x, y) => {
        const r = document.createElement("div");
        r.className = "hr";
        r.style.left = x + "px";
        r.style.top = y + "px";
        document.body.appendChild(r);
        setTimeout(() => r.remove(), 700);
      },
      caption: (n, text, sub) => {
        if (!text) return b.classList.remove("on");
        b.querySelector("i").textContent = n;
        b.querySelector("span").textContent = text;
        b.querySelector("small").textContent = sub || "";
        b.querySelector("small").style.display = sub ? "block" : "none";
        b.classList.add("on");
      },
      title: (kind) => {
        if (!kind) return t.classList.remove("on");
        t.innerHTML =
          kind === "intro"
            ? `${mark}<div class="w">ELY<b>STRIKE</b></div><h1>How to use it</h1><p>Stock options on Elysium, paid in HYPE</p>`
            : `${mark}<div class="w">ELY<b>STRIKE</b></div><p>Write it. Buy it. Exercise any time.</p><div class="u">${site}</div>`;
        t.classList.add("on");
      },
    };
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", install);
  else install();
};

// A browser wallet that forwards every request to the local node, where the dev account is unlocked.
const wallet = ({ account, rpc }) => {
  window.ethereum = {
    isMetaMask: true,
    request: async ({ method, params }) => {
      if (method === "eth_requestAccounts" || method === "eth_accounts") return [account];
      if (method === "wallet_switchEthereumChain" || method === "wallet_addEthereumChain") return null;
      const r = await fetch(rpc, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
      const j = await r.json();
      if (j.error) throw Object.assign(new Error(j.error.message), { code: j.error.code, data: j.error.data });
      return j.result;
    },
    on: () => {},
    removeListener: () => {},
  };
};

(async () => {
  const frames = fs.mkdtempSync(path.join(os.tmpdir(), "elystrike-howto-"));
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1.5 });
  await page.addInitScript(wallet, { account: ACCOUNT, rpc: RPC });
  await page.addInitScript(overlay, { fontS: S, fontM: M, site: SITE });
  const wait = (ms) => page.waitForTimeout(ms);
  const h = (fn, ...args) => page.evaluate(([f, a]) => window.__h[f](...a), [fn, args]);

  // Frame capture through the DevTools screencast: full-quality frames with their real timestamps.
  const cdp = await page.context().newCDPSession(page);
  const shots = [];
  cdp.on("Page.screencastFrame", async (f) => {
    const file = path.join(frames, `f${String(shots.length).padStart(6, "0")}.jpg`);
    fs.writeFileSync(file, Buffer.from(f.data, "base64"));
    shots.push({ file, t: f.metadata.timestamp });
    await cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {});
  });

  let cx = W * 0.62;
  let cy = H * 0.55;
  async function point(locator, { dx = 0.5, dy = 0.5, pause = 850 } = {}) {
    await locator.scrollIntoViewIfNeeded();
    const b = await locator.boundingBox();
    cx = b.x + b.width * dx;
    cy = b.y + b.height * dy;
    await h("cursor", cx, cy);
    await wait(pause);
  }
  async function click(locator, opts = {}) {
    await point(locator, opts);
    await h("ripple", cx, cy);
    await wait(120);
    await locator.click();
    await wait(opts.after ?? 900);
  }
  async function type(locator, text) {
    await click(locator, { after: 250 });
    await locator.fill("");
    await locator.pressSequentially(text, { delay: 110 });
    await wait(450);
  }
  async function done(label) {
    try {
      await page.locator(".tx.ok", { hasText: label }).first().waitFor({ timeout: 20_000 });
    } catch (e) {
      console.error("stuck at:", label, "| page says:", (await page.locator(".tx, .wm, .acct").allInnerTexts()).join(" | "));
      await page.screenshot({ path: path.join(os.tmpdir(), "howto-stuck.png") });
      throw e;
    }
    await wait(1600);
  }

  await page.goto(`${URL}/`, { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, everyNthFrame: 1 });
  // Keeps frames coming while nothing moves, so pauses last as long as they should.
  const tick = setInterval(() => page.evaluate(() => (document.body.dataset.k = String(Date.now()))).catch(() => {}), 100);

  // Intro.
  await h("title", "intro");
  await wait(3200);
  await h("title", "");
  await wait(900);

  // 1. The site.
  await h("caption", "1", `Go to ${SITE}`, "Options on tokenized stocks, settled on Elysium in HYPE");
  await wait(2600);
  await page.mouse.wheel(0, 300);
  await wait(1400);
  await page.mouse.wheel(0, -300);
  await wait(900);
  await click(page.getByRole("link", { name: "Open the desk" }).first(), { after: 1500 });

  // 2. Connect.
  await h("caption", "2", "Connect your wallet", "MetaMask, Rabby or any browser wallet on Elysium");
  await wait(1200);
  await click(page.getByRole("button", { name: "Connect wallet" }).first(), { after: 1100 });
  await click(page.getByRole("button", { name: /Browser wallet|MetaMask/ }).first(), { after: 1600 });

  // 3. Pick a stock.
  await h("caption", "3", "Pick a stock", "wNVDAx, EQTSLA, wSPYx and more, all tokens on Elysium");
  await wait(1000);
  await point(page.locator(".mkt", { hasText: "wSPYx" }).first(), { pause: 700 });
  await click(page.locator(".mkt", { hasText: "EQTSLA" }).first(), { after: 1400 });

  // 4. Buy a call.
  await h("caption", "4", "Buy an option", "Pay the premium in HYPE. Calls on the left, puts on the right");
  await wait(1000);
  const call = page.locator(".chain-cols > div").first();
  await point(call.locator("tbody tr").first(), { dx: 0.2, pause: 1300 });
  await click(call.getByRole("button", { name: "Buy" }).first(), { after: 300 });
  await done("Buying the option");

  // 5. Exercise.
  await h("caption", "5", "Exercise any time before expiry", "A call pays the strike in HYPE and delivers the stock");
  await click(page.getByText("Your options", { exact: true }), { after: 1400 });
  await click(page.getByRole("button", { name: /Exercise/ }).first(), { after: 300 });
  await done("Exercising");

  // 6. Write a put.
  await h("caption", "6", "Or write your own and earn the premium", "Cash-secured put: lock HYPE. Covered call: lock the stock");
  await click(page.getByText("Write", { exact: true }), { after: 1000 });
  await click(page.getByRole("tab", { name: "Cash-secured put" }), { after: 900 });
  const inputs = page.locator(".grid3 input");
  await type(inputs.nth(0), "1");
  await type(inputs.nth(1), "9.2");
  await type(inputs.nth(2), "0.3");
  await click(page.getByRole("button", { name: "1W", exact: true }), { after: 900 });
  await point(page.locator(".summary"), { dy: 0.3, pause: 1800 });
  await click(page.getByRole("button", { name: "Write cash-secured put" }), { after: 300 });
  await done("Writing the put");

  // 7. Cancel or expire.
  await h("caption", "7", "Cancel an unsold offer any time", "After expiry, unexercised collateral goes back to the writer");
  await click(page.getByText("Your options", { exact: true }), { after: 1500 });
  await click(page.getByRole("button", { name: "Cancel offer" }).first(), { after: 300 });
  await done("Cancelling");

  // Outro.
  await h("caption", "");
  await h("title", "outro");
  await wait(3800);

  clearInterval(tick);
  await cdp.send("Page.stopScreencast");
  await wait(300);
  await browser.close();

  // Each frame lasts until the next one: an ffmpeg concat list with real durations.
  const list = shots.map((s, i) => `file '${s.file}'\nduration ${Math.max(0.001, ((shots[i + 1]?.t ?? s.t + 0.5) - s.t)).toFixed(4)}`).join("\n");
  const listFile = path.join(frames, "list.txt");
  fs.writeFileSync(listFile, `${list}\nfile '${shots[shots.length - 1].file}'\n`);
  const out = path.join(here, "elystrike-how-to.mp4");
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", listFile,
    "-vf", "scale=1920:1080:flags=lanczos,fps=30", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18", "-preset", "slow", "-movflags", "+faststart", out]);
  fs.rmSync(frames, { recursive: true, force: true });
  console.log(`Wrote ${out} (${shots.length} frames)`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
