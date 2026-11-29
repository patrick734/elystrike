import type { Metadata } from "next";
import { BRAND } from "@/lib/brand";
import { catalog } from "@/generated/catalog";

export const metadata: Metadata = { title: "Terms of Service" };

function contact() {
  if (BRAND.email) return <a href={`mailto:${BRAND.email}`}>{BRAND.email}</a>;
  if (BRAND.x) return <a href={BRAND.x}>{BRAND.xHandle} on X</a>;
  return "our official channels";
}

export default function Terms() {
  const n = BRAND.name;
  return (
    <div className="wrap page">
      <article className="prose">
        <p className="eyebrow">Legal</p>
        <h1 style={{ fontSize: 40, margin: "10px 0 24px" }}>Terms of Service</h1>
        <p>
          These Terms of Service (&quot;Terms&quot;) cover the {n} website and interface (the &quot;Service&quot;). By using the Service you agree to them.
        </p>
        <h2>1. Agreement</h2>
        <p>By connecting a wallet or otherwise using {n} you accept these Terms and the Privacy Policy.</p>
        <h2>2. Eligibility</h2>
        <p>You may not use the Service if:</p>
        <ul>
          <li>you are located in, or a citizen or resident of, a jurisdiction where using it is prohibited by law or regulation;</li>
          <li>you are on a sanctions list maintained by the United States, the European Union, the United Nations or another authority;</li>
          <li>you are under 18 or under the age of majority where you live.</li>
        </ul>
        <h2>3. The Service</h2>
        <p>
          {n} is an interface to open-source smart contracts on {catalog.chainName}. Every transaction is signed in your own wallet and settles
          on-chain; we never hold your funds or keys. The contracts run independently of this website, and the interface may change at any
          time; the contracts, including exercising, cancelling and expiry, keep working without it.
        </p>
        <h2>4. Stock tokens</h2>
        <p>
          The desk moves tokenized stocks issued by third parties on {catalog.chainName}. Their terms, and any corporate actions, are set by
          their issuers.
        </p>
        <h2>5. Conduct</h2>
        <ul>
          <li>Follow the laws that apply to you.</li>
          <li>No market manipulation or wash trading.</li>
          <li>No attempts to exploit, attack or disrupt the contracts or the interface.</li>
          <li>No acting for a sanctioned person or entity.</li>
        </ul>
        <h2>6. Intellectual property</h2>
        <p>The {n} name, logo and website design belong to {n}. The smart contracts are open source under the MIT license.</p>
        <h2>7. Changes</h2>
        <p>We may update these Terms. Continuing to use the Service after a change means you accept the updated Terms.</p>
        <h2>8. Contact</h2>
        <p>Questions about these Terms: {contact()}.</p>
      </article>
    </div>
  );
}
