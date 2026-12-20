import Image from "next/image";
import Link from "next/link";
import type { CSSProperties } from "react";
import { Display, Kicker, SiteFooter, SiteNav } from "@/components/site/site-shell";
import { TallyMark } from "@/components/site/mark";
import { ProofPanel } from "@/components/site/proof-panel";
import { Simulator } from "@/components/site/simulator";
import { StoryScroll } from "@/components/site/story-scroll";

const TICKER = [
  "PER-CHARGE CAP $5",
  "DAILY CAP $10",
  "CARD BUDGET $25",
  "APPROVAL ABOVE $3",
  "TOKEN LIFE 5 MIN",
  "MERCHANT-BOUND",
  "SINGLE USE",
  "BROWSER-SIGNED",
  "NO KEY ON THE SERVER",
  "USDC ON STELLAR",
];

function TickerBand() {
  return (
    <div className="ticker" aria-hidden="true">
      <div className="ticker-track">
        {[0, 1].map((copy) => (
          <div className="ticker-copy" key={copy}>
            {TICKER.map((item) => (
              <span key={`${copy}-${item}`}>{item}</span>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

function Hero() {
  return (
    <section id="hero" className="hero">
      <div className="hero-inner">
        <div className="hero-meta mono">
          <span>SPEND CONTROL FOR AI AGENTS</span>
          <span className="live-dot">LIVE · STELLAR TESTNET</span>
        </div>

        <div className="hero-grid">
          <div className="hero-copy">
            <h1 className="hero-title">
              <span>Give your agent</span>
              <span>
                <i className="accent-pink">a budget,</i>
              </span>
              <span>not your card.</span>
            </h1>

            <p className="hero-lead">
              One card, one budget, one set of rules. Your agent buys APIs and data; you keep the
              wallet, the limits and the final say. Settled in USDC on Stellar in seconds.
            </p>

            <div className="cta-row">
              <Link className="btn btn-primary btn-lg" href="/app">
                Open the console
              </Link>
              <a className="hero-link" href="#simulate">
                See the policy →
              </a>
            </div>

            <ul className="hero-facts" aria-label="The short version">
              <li>
                <b>05</b>
                <span>checks before money moves</span>
              </li>
              <li>
                <b>5 min</b>
                <span>single-use charge token</span>
              </li>
              <li>
                <b>00</b>
                <span>keys on the server</span>
              </li>
            </ul>
          </div>

          <div className="hero-stage">
            <div className="hero-halo" aria-hidden="true" />
            <Image
              className="hero-art-img"
              src="/art/tally-hero.png"
              alt="A dark Tally agent spend card and a lime spend token"
              width={1800}
              height={1200}
              priority
              sizes="(max-width: 960px) 92vw, 48vw"
            />

            <Link className="card glass hero-float hero-float-charge" href="/app">
              <span className="float-label mono">Charge · just now</span>
              <span className="amount-xl">$2.50</span>
              <span className="muted">
                Soroban RPC Starter · Scout · <b className="tag-lime">auto-approved</b>
              </span>
            </Link>

            <Link className="card glass hero-float hero-float-proof" href="#proof">
              <span className="check-dot" aria-hidden="true">
                ✓
              </span>
              <span className="float-proof-text">
                <b>Receipt verified</b>
                <span className="mono muted">8f2c…91ab · Stellar testnet</span>
              </span>
            </Link>

            <span className="hero-stage-caption mono">SCOUT · SOROBAN RPC STARTER · 09:41 UTC</span>
          </div>
        </div>
      </div>
      <TickerBand />
    </section>
  );
}

function Story() {
  const bubble = (at: number): CSSProperties => ({ "--at": at }) as CSSProperties;
  return (
    <StoryScroll>
      <div className="story-stage">
        <div className="story-inner">
          <div className="story-copy">
            <Kicker>00 — A day in the life</Kicker>
            <h2 className="display display-s" id="story-title">
              The agent asks.
              <br />
              <i className="accent-pink">The card answers.</i>
            </h2>
            <p className="lede">
              Scout needs a market dataset at 09:41. It does not have your card. It has a card of
              its own: a budget, a store list, and an approval line it cannot cross.
            </p>
            <p className="story-foot">
              Two charges. One is under the line. One is not. Both leave a receipt.
            </p>
            <div className="story-progress" aria-hidden="true">
              <span />
            </div>
          </div>

          <div className="story-thread" aria-label="A purchase conversation between Scout and Tally">
            <div className="story-thread-head mono">
              <span>SCOUT · AGENT</span>
              <span>09:41 UTC</span>
            </div>

            <div className="story-bubble is-agent" style={bubble(0.02)}>
              <span className="story-who mono">SCOUT</span>
              <p>exa-starter · $2.50</p>
            </div>
            <div className="story-bubble is-tally" style={bubble(0.14)}>
              <span className="story-who mono">TALLY</span>
              <p>Approved. Under your $3 line. Signing the exact payment.</p>
            </div>
            <div className="story-bubble is-agent" style={bubble(0.28)}>
              <span className="story-who mono">SCOUT</span>
              <p>firecrawl-1k · $4.00</p>
            </div>
            <div className="story-bubble is-tally is-hold" style={bubble(0.42)}>
              <span className="story-who mono">TALLY</span>
              <p>That one is above your line. It waits for you.</p>
            </div>
            <div className="story-bubble is-you" style={bubble(0.55)}>
              <span className="story-who mono">YOU</span>
              <p>Approve.</p>
            </div>
            <div className="story-bubble is-tally" style={bubble(0.67)}>
              <span className="story-who mono">TALLY</span>
              <p>Paid. Receipt 8f2c…91ab is verified on Stellar.</p>
            </div>

            <div className="story-receipt" style={{ "--at": 0.78 } as CSSProperties}>
              <div className="story-receipt-head mono">
                <span>RECEIPT</span>
                <span>#A41C</span>
              </div>
              <div className="story-receipt-row">
                <span>Firecrawl</span>
                <b className="mono">$4.00</b>
              </div>
              <div className="story-receipt-row mono">
                <span>Policy</span>
                <span>OK_APPROVAL_REQUIRED → approved</span>
              </div>
              <div className="story-receipt-row mono">
                <span>Tx</span>
                <span>8f2c…91ab ↗</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </StoryScroll>
  );
}

function Steps() {
  return (
    <section id="how" className="section">
      <div className="section-inner">
        <div className="section-head">
          <Kicker>01 — How it works</Kicker>
          <Display a="Three steps. " b="No" c=" card numbers." accent="pink" />
        </div>

        <ol className="steps-grid">
          <li className="card glass step">
            <span className="step-n accent-pink">1</span>
            <h3>Create an agent</h3>
            <p className="muted">
              It gets a scoped key that can only ask for charges. It never sees a wallet, a seed
              phrase, or your card.
            </p>
            <div className="agent-mini" aria-hidden="true">
              <span className="agent-mini-mark">
                <TallyMark />
              </span>
              <div className="agent-mini-copy">
                <b>Scout</b>
                <span className="mono">agt_7f3a… · active</span>
              </div>
              <span className="agent-mini-key mono">key ••••</span>
            </div>
          </li>

          <li className="card glass step step-stagger-1">
            <span className="step-n accent-blue">2</span>
            <h3>Set the limits</h3>
            <p className="muted">
              Budget, per-purchase cap, daily cap, approval line, merchant list, expiry. The ladder
              is enforced by the API, not by trust.
            </p>
            <div className="ladder-mini" aria-hidden="true">
              {[
                { label: "Budget", value: "$25", width: "100%" },
                { label: "Daily", value: "$10", width: "40%" },
                { label: "Per charge", value: "$5", width: "20%" },
                { label: "Approval", value: "$3", width: "12%" },
              ].map((row, index) => (
                <div className="ladder-row" key={row.label}>
                  <span>{row.label}</span>
                  <span className="ladder-track">
                    <i className={index === 0 ? "is-ink" : index === 3 ? "is-pink" : "is-lime"} style={{ width: row.width }} />
                  </span>
                  <b className="mono">{row.value}</b>
                </div>
              ))}
            </div>
          </li>

          <li className="card glass step step-stagger-2">
            <span className="step-n accent-pink">3</span>
            <h3>Let it buy</h3>
            <p className="muted">
              The policy check runs before money moves. Your browser signs the exact payment. The
              receipt is verified on-chain.
            </p>
            <div className="receipt-mini" aria-hidden="true">
              <div className="receipt-mini-head mono">
                <span>RECEIPT</span>
                <span className="tag-lime">PAID</span>
              </div>
              <div className="receipt-mini-body">
                <b>Soroban RPC Starter</b>
                <span>$2.50</span>
              </div>
              <div className="receipt-mini-foot mono">
                <span>5 checks passed</span>
                <span>8f2c…91ab</span>
              </div>
            </div>
          </li>
        </ol>
      </div>
    </section>
  );
}

function SimulatorSection() {
  return (
    <section id="simulate" className="section">
      <div className="section-inner">
        <div className="section-head section-head-end">
          <Kicker>02 — The policy, before the purchase</Kicker>
          <Display a="What would " b="Tally" c=" do?" accent="pink" />
          <p className="section-lede">
            Pick an amount and a store. This is the same decision the API makes before a charge
            reaches your wallet.
          </p>
        </div>
        <Simulator />
      </div>
    </section>
  );
}

function Ticket() {
  const rows: [string, string, boolean?][] = [
    ["Merchant", "Soroban RPC"],
    ["Description", "exa-starter"],
    ["Card amount", "$2.50", true],
    ["Policy", "OK · 5 checks"],
    ["Token", "single-use · 5 min"],
    ["Signer", "browser · Pollar"],
    ["Settlement", "USDC · Stellar"],
    ["Tx", "8f2c…91ab"],
  ];
  return (
    <div className="ticket">
      <div className="ticket-head">
        <span className="ticket-brand">tally</span>
        <span>CHARGE RECEIPT #A41C</span>
        <span className="ticket-faint">28.11.2026 · 09:41:12</span>
      </div>
      <dl className="ticket-rows">
        {rows.map(([key, value, strong]) => (
          <div key={key}>
            <dt>{key.toUpperCase()}</dt>
            <dd className={strong ? "strong" : undefined}>{value}</dd>
          </div>
        ))}
      </dl>
      <div className="ticket-foot">
        <span className="ticket-faint">PAID</span>
        <span className="ticket-total">$2.50</span>
      </div>
    </div>
  );
}

function Proof() {
  return (
    <section id="proof" className="section">
      <div className="section-inner">
        <div className="section-head section-head-center">
          <Kicker>03 — The receipt is the product</Kicker>
          <Display a="One charge. " b="Every" c=" check." accent="pink" className="narrow" />
        </div>
        <div className="proof-grid">
          <Ticket />
          <div className="proof-col">
            <ProofPanel />
            <p className="muted proof-story">
              The receipt carries the decision, the merchant, the amount and the hash. The API
              verifies the Stellar transaction on Horizon against the intent before it marks a charge settled.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

function Numbers() {
  const tiles = [
    { k: "Policy checks", v: "05", proof: "per charge", href: "#simulate" },
    { k: "Token life", v: "05 min", proof: "single use", href: "#proof" },
    { k: "Keys on the server", v: "00", proof: "browser signs", href: "#trust" },
    { k: "Card states", v: "04", proof: "open · paused · spent · void", href: "#trust" },
    { k: "Default approval line", v: "$3", proof: "under your control", href: "#simulate" },
    { k: "Default card expiry", v: "24 h", proof: "then it stops", href: "#faq" },
  ];
  return (
    <section id="numbers" className="section section-dark">
      <div className="section-inner">
        <div className="numbers-head">
          <div className="section-head">
            <Kicker className="on-dark">04 — The shape of the system</Kicker>
            <Display a="Small surface. " b="Hard" c=" limits." accent="lime" />
          </div>
          <span className="live-dot live-dot-lime mono">READ FROM THE POLICY ENGINE</span>
        </div>
        <div className="tile-grid">
          {tiles.map((tile) => (
            <a key={tile.k} href={tile.href} className="tile">
              <span className="tile-k mono">{tile.k}</span>
              <span className="tile-v">{tile.v}</span>
              <span className="tile-proof mono">{tile.proof} ↗</span>
            </a>
          ))}
        </div>
      </div>
    </section>
  );
}

function Trust() {
  const items = [
    {
      t: "The agent never holds the card.",
      d: "It gets a scoped key that can only ask for charges. The key is stored hashed, shown once, and revocable.",
    },
    {
      t: "One token. One merchant. Five minutes.",
      d: "A charge token is single-use, merchant-bound and amount-capped. Present it twice and it fails.",
    },
    {
      t: "Your browser is the only signer.",
      d: "The API has no keys. The Pollar session lives in this tab; close it and queued charges stop.",
    },
    {
      t: "A kill switch that means it.",
      d: "Pause or revoke the card and every outstanding token dies with it. The next request fails before money moves.",
    },
  ];
  return (
    <section id="trust" className="section">
      <div className="section-inner">
        <div className="section-head">
          <Kicker>05 — What you are trusting</Kicker>
          <Display a="The card is a " b="contract." accent="pink" />
        </div>
        <ol className="trust-list">
          {items.map((item, index) => (
            <li key={item.t}>
              <span className="trust-n mono">{String(index + 1).padStart(2, "0")}</span>
              <div>
                <h3>{item.t}</h3>
                <p className="muted">{item.d}</p>
              </div>
            </li>
          ))}
        </ol>
        <div className="illo illo-trust">
          <Image
            src="/art/tally-card.png"
            alt="A dark Tally agent spend card with a lime rail and a tally-mark emblem"
            width={1400}
            height={933}
            loading="lazy"
            sizes="(max-width: 900px) 90vw, 460px"
          />
          <svg className="spin-badge" viewBox="0 0 200 200" aria-hidden="true" focusable="false">
            <circle cx="100" cy="100" r="96" />
            <defs>
              <path id="tally-badge" d="M100,100 m-70,0 a70,70 0 1,1 140,0 a70,70 0 1,1 -140,0" />
            </defs>
            <text>
              <textPath href="#tally-badge">NO KEYS · NO CARD · NO LEAK · </textPath>
            </text>
          </svg>
        </div>
      </div>
    </section>
  );
}

function Faq() {
  const items = [
    {
      q: "Does the agent ever see my card number?",
      a: "No. It gets a scoped key and asks Tally for a single-use charge token. The card number is a display artifact; the token is what the merchant redeems.",
    },
    {
      q: "What happens above my approval line?",
      a: "The charge waits. You approve or decline in the console. Even after approval, your wallet still signs the exact payment.",
    },
    {
      q: "What if I close the browser?",
      a: "Queued payments stop. The API cannot sign by itself, and it holds no private keys. The agent can ask again when the signer is back.",
    },
    {
      q: "What does it settle in?",
      a: "USDC on Stellar testnet (and native XLM). The merchant gets the asset it asked for; the receipt is verified on Stellar Horizon and auditable via Soroban spend policies.",
    },
    {
      q: "Can I use it with Claude or Cursor?",
      a: "Yes. The MCP server exposes list_cards, get_budget, buy, list_charges and x402_fetch over the agent key. The browser signer still has to be open.",
    },
    {
      q: "Is the card real?",
      a: "The card is simulated on devnet. The policy decision, the USDC payment and the on-chain receipt are real. Production uses Pollar Cards behind KYC.",
    },
    {
      q: "What can the agent buy?",
      a: "API credits, datasets, compute and market data from merchants on the card's allowlist. A charge to anything else fails with MERCHANT_NOT_ALLOWED.",
    },
  ];
  return (
    <section id="faq" className="section">
      <div className="section-inner section-inner-narrow">
        <div className="section-head section-head-center">
          <Kicker>06 — Questions</Kicker>
          <h2 className="display display-s">The short answers.</h2>
        </div>
        <div className="faq-list">
          {items.map((item, index) => (
            <details key={item.q} className="card glass faq-item" name="faq" open={index === 0}>
              <summary>
                <span>{item.q}</span>
                <span className="faq-plus" aria-hidden="true">
                  +
                </span>
              </summary>
              <p className="muted">{item.a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

export default function Landing() {
  return (
    <div className="pub">
      <SiteNav />
      <main id="main" className="landing">
        <Hero />
        <Story />
        <Steps />
        <SimulatorSection />
        <Proof />
        <Numbers />
        <Trust />
        <Faq />
      </main>
      <SiteFooter />
    </div>
  );
}
