import type { Metadata, Viewport } from "next";
import "@fontsource-variable/space-grotesk";
import "@fontsource-variable/geist";
import "@fontsource-variable/jetbrains-mono";
import { BRAND } from "@/lib/brand";
import { Footer, Header } from "@/components/Chrome";
import { Providers } from "./providers";
import "./globals.css";

const SITE =
  process.env.NEXT_PUBLIC_SITE_URL ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000");
const TITLE = `${BRAND.name}: stock options on Elysium, paid in HYPE`;
const DESCRIPTION =
  "Write and buy fully collateralized covered calls and cash-secured puts on tokenized stocks on Elysium. Premiums, strikes and collateral in HYPE; the desk's fees buy and burn the token.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: { default: TITLE, template: `%s · ${BRAND.name}` },
  description: DESCRIPTION,
  icons: { icon: "/icon.svg" },
  openGraph: { title: TITLE, description: DESCRIPTION, url: "/", siteName: BRAND.name, images: [{ url: "/og.png", width: 1200, height: 630 }] },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION, images: ["/og.png"], ...(BRAND.xHandle ? { site: BRAND.xHandle } : {}) },
};

export const viewport: Viewport = { themeColor: "#07090c" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <div className="glow" aria-hidden="true" />
        <Providers>
          <Header />
          <main>{children}</main>
          <Footer />
        </Providers>
      </body>
    </html>
  );
}
