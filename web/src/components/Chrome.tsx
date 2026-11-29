"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { useAccount, useDisconnect } from "wagmi";
import { BRAND } from "@/lib/brand";
import { CHAIN, DEPLOYMENT, addressUrl } from "@/lib/config";
import { short } from "@/lib/format";
import { useOpenWallet } from "./Wallet";

/** The mark: an E whose middle bar is crossed by a strike. */
export function Mark() {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true">
      <path d="M9 6.5h14M9 6.5v19M9 25.5h14M9 16h8" fill="none" stroke="var(--ink)" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M15.5 23.5L26.5 8.5" fill="none" stroke="var(--accent)" strokeWidth="3.4" strokeLinecap="round" />
    </svg>
  );
}

/** "ELY" + "STRIKE": the brand name split where the strike begins. */
export function Wordmark() {
  const name = BRAND.name.toUpperCase();
  const at = name.indexOf("STRIKE");
  return at > 0 ? (
    <span>
      {name.slice(0, at)}
      <b>{name.slice(at)}</b>
    </span>
  ) : (
    <span>
      <b>{name}</b>
    </span>
  );
}

const NAV = [
  ["/trade/", "Options"],
  ["/docs/", "Docs"],
] as const;

export function Header() {
  const path = usePathname() || "/";
  return (
    <header className="hdr">
      <div className="wrap hdr-in">
        <Link href="/" className="brand" aria-label={`${BRAND.name} home`}>
          <Mark />
          <Wordmark />
        </Link>
        <nav className="nav">
          {NAV.map(([href, label]) => (
            <Link key={href} href={href} className={path.startsWith(href) ? "on" : ""}>
              {label}
            </Link>
          ))}
        </nav>
        <div className="hdr-right">
          <span className="chain">
            <i />
            {CHAIN.name}
          </span>
          <Connect />
        </div>
      </div>
    </header>
  );
}

export function Connect({ wide }: { wide?: boolean }) {
  const open = useOpenWallet();
  const { address, isConnected } = useAccount();
  const { disconnect } = useDisconnect();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  if (!mounted || !isConnected || !address) {
    return (
      <button className={`btn primary small${wide ? " wide" : ""}`} onClick={open}>
        Connect wallet
      </button>
    );
  }
  return (
    <span className="acct">
      <button className="btn ghost small" title="Disconnect" onClick={() => disconnect()}>
        {short(address)}
      </button>
    </span>
  );
}

export function Footer() {
  const d = DEPLOYMENT;
  return (
    <footer className="ftr">
      <div className="wrap">
        <div className="ftr-in">
          <div>
            <Link href="/" className="brand" style={{ marginBottom: 12 }}>
              <Mark />
              <Wordmark />
            </Link>
            <p style={{ margin: 0 }}>{BRAND.tagline}</p>
          </div>
          <div>
            <h4>Protocol</h4>
            <Link href="/trade/">Options desk</Link>
            <Link href="/docs/#token">${BRAND.ticker}</Link>
            <Link href="/docs/">How it works</Link>
          </div>
          <div>
            <h4>Contracts</h4>
            {d ? (
              <>
                <a href={addressUrl(d.options)} target="_blank" rel="noopener">
                  Options desk ↗
                </a>
                <a href={addressUrl(d.buyBurn)} target="_blank" rel="noopener">
                  BuyBurn ↗
                </a>
                <Link href="/docs/#contracts">All contracts</Link>
              </>
            ) : (
              <Link href="/docs/#contracts">Contract list</Link>
            )}
          </div>
          <div>
            <h4>More</h4>
            <Link href="/docs/">Docs</Link>
            {BRAND.x && (
              <a href={BRAND.x} target="_blank" rel="noopener">
                X {BRAND.xHandle}
              </a>
            )}
            {BRAND.telegram && (
              <a href={BRAND.telegram} target="_blank" rel="noopener">
                Telegram
              </a>
            )}
            {BRAND.github && (
              <a href={BRAND.github} target="_blank" rel="noopener">
                Source code
              </a>
            )}
            <Link href="/terms/">Terms</Link>
            <Link href="/privacy/">Privacy</Link>
          </div>
        </div>
        <p className="fine">
          Built on {CHAIN.name}. {BRAND.name} is a set of open-source smart contracts and this interface to them. Everything settles
          on-chain, in HYPE, from your own wallet.
        </p>
      </div>
    </footer>
  );
}

export function CopyCA({ address }: { address: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <span className="ca">
      <span>{address}</span>
      <button
        onClick={() => {
          navigator.clipboard?.writeText(address);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}
      >
        {copied ? "Copied" : "Copy"}
      </button>
    </span>
  );
}
