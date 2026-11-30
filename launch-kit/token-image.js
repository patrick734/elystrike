// Renders the $ESTK token image for launchpads (square, safe inside a circle crop): 1000×1000 and 512×512 PNG.
//   node launch-kit/token-image.js
const path = require("path");
const { chromium } = require("playwright");

const mark = `<svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg"><path d="M9 6.5h14M9 6.5v19M9 25.5h14M9 16h8" fill="none" stroke="#f2f4f8" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M15.5 23.5L26.5 8.5" fill="none" stroke="#00e676" stroke-width="3.4" stroke-linecap="round"/></svg>`;
const html = (n) => `<!doctype html><html><body style="margin:0;width:${n}px;height:${n}px;display:grid;place-items:center;
background:radial-gradient(circle at 70% 25%,rgba(0,230,118,.24),transparent 55%),radial-gradient(circle at 15% 90%,rgba(41,121,255,.16),transparent 50%),#07090c">
<div style="width:${Math.round(n * 0.6)}px;height:${Math.round(n * 0.6)}px;transform:translateX(-${Math.round(n * 0.02)}px)">${mark}</div></body></html>`;

(async () => {
  const browser = await chromium.launch();
  for (const n of [1000, 512]) {
    const page = await browser.newPage({ viewport: { width: n, height: n } });
    await page.setContent(html(n));
    await page.screenshot({ path: path.join(__dirname, `estk-token-${n}.png`) });
  }
  await browser.close();
  console.log("Wrote launch-kit/estk-token-1000.png and estk-token-512.png");
})();
