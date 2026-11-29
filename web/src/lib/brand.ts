import { catalog } from "@/generated/catalog";
import { DEPLOYMENT } from "./deployment";

const token = DEPLOYMENT?.token && /^0x[0-9a-fA-F]{40}$/.test(DEPLOYMENT.token) ? DEPLOYMENT.token : null;

/**
 * Everything the site says about itself. Links show only once they are set in the host's environment
 * (Vercel: Settings, Environment Variables), so nothing here points anywhere before it exists.
 */
export const BRAND = {
  name: process.env.NEXT_PUBLIC_BRAND_NAME || "Elystrike",
  ticker: process.env.NEXT_PUBLIC_BRAND_TICKER || "ESTK",
  /** Set NEXT_PUBLIC_SITE_URL to the site's own address. */
  domain: (process.env.NEXT_PUBLIC_SITE_URL || "").replace(/^https?:\/\//, "").replace(/\/$/, ""),
  tagline: process.env.NEXT_PUBLIC_BRAND_TAGLINE || "Stock options on Elysium, paid in HYPE.",
  /** NEXT_PUBLIC_X_URL, e.g. https://x.com/yourhandle */
  x: process.env.NEXT_PUBLIC_X_URL || "",
  xHandle: (process.env.NEXT_PUBLIC_X_URL || "").replace(/^https?:\/\/(www\.)?(x|twitter)\.com\//, "@").replace(/\/$/, ""),
  /** NEXT_PUBLIC_TELEGRAM_URL */
  telegram: process.env.NEXT_PUBLIC_TELEGRAM_URL || "",
  /** NEXT_PUBLIC_GITHUB_URL */
  github: process.env.NEXT_PUBLIC_GITHUB_URL || "",
  /** NEXT_PUBLIC_CONTACT_EMAIL, shown on the terms and privacy pages when set. */
  email: process.env.NEXT_PUBLIC_CONTACT_EMAIL || "",
  /** The token: present only once it is launched and set on-chain (set-token.sh writes it here). */
  token: token
    ? {
        address: token,
        symbol: DEPLOYMENT?.tokenSymbol || process.env.NEXT_PUBLIC_BRAND_TICKER || "ESTK",
        name: DEPLOYMENT?.tokenName || "Elystrike",
        launchpad: catalog.launchpad.name,
        launchpadUrl: catalog.launchpad.url,
      }
    : null,
};
