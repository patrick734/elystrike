// Renders the Elystrike brand kit: logo, X profile picture and banner, the share card, and the site icon.
//   node launch-kit/render.js      (needs Playwright with Chromium)
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const here = __dirname;
const web = path.join(here, "..", "web", "public");
const S = fs.readFileSync(path.join(here, "SpaceGrotesk.woff2")).toString("base64");
const M = fs.readFileSync(path.join(here, "JetBrainsMono.woff2")).toString("base64");
const GOLD = "#ffc53d";
const INK = "#f2f4f8";
const BG = "#07090c";

// The mark: an E whose middle bar is crossed by a strike.
const E = `<path d="M9 6.5h14M9 6.5v19M9 25.5h14M9 16h8" fill="none" stroke="${INK}" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>`;
const STRIKE = `<path d="M15.5 23.5L26.5 8.5" fill="none" stroke="${GOLD}" stroke-width="3.4" stroke-linecap="round"/>`;
const mark = `<svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg">${E}${STRIKE}</svg>`;
const iconSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="${BG}"/><g transform="translate(3.2 3.2) scale(0.8)">${E}${STRIKE}</g></svg>\n`;

const base = `<style>@font-face{font-family:S;src:url(data:font/woff2;base64,${S}) format("woff2");font-weight:300 700}
@font-face{font-family:M;src:url(data:font/woff2;base64,${M}) format("woff2");font-weight:100 800}
html,body{margin:0;background:${BG}}</style>`;
const bg = `radial-gradient(ellipse at 82% 18%,rgba(255,197,61,.17),transparent 55%),radial-gradient(ellipse at 8% 100%,rgba(91,140,255,.14),transparent 50%),${BG}`;
const grid = `<div style="position:absolute;inset:0;background-image:linear-gradient(rgba(255,255,255,.035) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.035) 1px,transparent 1px);background-size:56px 56px"></div>`;
const word = `<span style="font-family:M;font-weight:800;letter-spacing:.14em">ELY<span style="color:${GOLD}">STRIKE</span></span>`;
const line = "Covered calls · Cash-secured puts · Paid in HYPE";

const logo = `${base}<div style="width:1000px;height:1000px;display:grid;place-items:center;background:${bg}"><div style="width:620px;height:620px">${mark}</div></div>`;

// X crops the profile picture to a circle: the mark stays well inside it.
const profile = `${base}<div style="width:800px;height:800px;display:grid;place-items:center;background:${bg}"><div style="width:440px;height:440px">${mark}</div></div>`;

// X covers the banner's lower left with the profile picture on desktop: the text sits right of it.
const header = `${base}<div style="width:1500px;height:500px;position:relative;overflow:hidden;color:${INK};font-family:S;background:${bg}">${grid}
<div style="position:absolute;right:120px;top:110px;width:280px;height:280px">${mark}</div>
<div style="position:absolute;left:440px;top:130px;width:760px">
<div style="font-size:76px;line-height:1">${word}</div>
<div style="font-weight:500;font-size:38px;color:#c9cfda;margin-top:26px;line-height:1.25">Stock options on Elysium.<br>Strike in HYPE.</div>
<div style="font-family:M;font-size:20px;color:${GOLD};margin-top:26px;letter-spacing:.04em">${line}</div></div></div>`;

const og = `${base}<div style="width:1200px;height:630px;position:relative;overflow:hidden;color:${INK};font-family:S;background:${bg}">${grid}
<div style="position:absolute;left:80px;top:78px;display:flex;align-items:center;gap:18px"><div style="width:62px;height:62px">${mark}</div><div style="font-size:38px">${word}</div></div>
<div style="position:absolute;left:80px;top:212px;font-weight:700;font-size:86px;letter-spacing:-2.5px;line-height:1.02">Options on tokenized stocks.<br><span style="color:${GOLD}">Strike in HYPE.</span></div>
<div style="position:absolute;left:80px;bottom:70px;font-family:M;font-size:22px;color:#c9cfda">${line} · Elysium</div></div>`;

(async () => {
  const browser = await chromium.launch();
  for (const [name, html, w, h] of [
    ["elystrike-logo.png", logo, 1000, 1000],
    ["elystrike-x-profile.png", profile, 800, 800],
    ["elystrike-x-header.png", header, 1500, 500],
    ["og.png", og, 1200, 630],
  ]) {
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    await page.setContent(html);
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(here, name) });
  }
  await browser.close();
  fs.writeFileSync(path.join(here, "elystrike-logo.svg"), iconSvg);
  fs.writeFileSync(path.join(web, "icon.svg"), iconSvg);
  fs.copyFileSync(path.join(here, "og.png"), path.join(web, "og.png"));
  console.log("Rendered the brand kit into launch-kit/ and copied the icon and share card into web/public/");
})();
