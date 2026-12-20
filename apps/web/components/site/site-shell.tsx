import Link from "next/link";
import type { ReactNode } from "react";
import { TallyMark } from "@/components/site/mark";

export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <Link className="brand" href="/" aria-label="Tally home">
      <span className="brand-mark" aria-hidden="true">
        <TallyMark className="brand-glyph" />
      </span>
      {compact ? null : (
        <span className="brand-word">
          tally<span>.</span>
        </span>
      )}
    </Link>
  );
}

export function SiteNav() {
  return (
    <header className="site-nav-wrap">
      <nav className="site-nav" aria-label="Main">
        <Brand />
        <div className="nav-links">
          <a href="#how">How it works</a>
          <a href="#simulate">Simulator</a>
          <a href="#proof">Receipts</a>
          <a href="#faq">FAQ</a>
          <Link className="btn btn-primary btn-sm" href="/app">
            Open console
          </Link>
        </div>
      </nav>
    </header>
  );
}

export function Kicker({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return <span className={className ? `kicker ${className}` : "kicker"}>{children}</span>;
}

export function Display({
  a,
  b,
  c,
  as = "h2",
  accent = "pink",
  className,
  id,
}: {
  a: string;
  b: string;
  c?: string;
  as?: "h1" | "h2";
  accent?: "pink" | "lime" | "blue";
  className?: string;
  id?: string;
}) {
  const Tag = as;
  return (
    <Tag className={className ? `display ${className}` : "display"} id={id}>
      {a}
      <i className={`accent-${accent}`}>{b}</i>
      {c}
    </Tag>
  );
}

export function SiteFooter() {
  return (
    <footer className="pie" id="footer">
      <div className="pie-inner">
        <div className="pie-word" aria-hidden="true">
          tally<span>.</span>
        </div>
        <div className="pie-row">
          <span className="pie-beta mono">SPEND CONTROL FOR AI AGENTS</span>
          <nav className="pie-links" aria-label="Footer">
            <Link href="/app">Console</Link>
            <a href="#how">How it works</a>
            <a href="#proof">Receipts</a>
            <Link href="/app/setup">Setup</Link>
          </nav>
          <span className="pie-beta mono">STELLAR TESTNET · USDC</span>
        </div>
        <p className="pie-line">
          The card is simulated on devnet. The payment, the policy decision and the receipt are
          real. Built with Pollar.
        </p>
      </div>
    </footer>
  );
}
