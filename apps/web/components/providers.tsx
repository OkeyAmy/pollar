"use client";

import { PollarClient } from "@pollar/core";
import { PollarProvider } from "@pollar/react";
import { useEffect, useState } from "react";
import { TallyProvider } from "@/components/tally-store";
import { TallyMark } from "@/components/site/mark";

const apiKey = process.env.NEXT_PUBLIC_POLLAR_PUBLISHABLE_KEY ?? "";

/**
 * One client per API key, shared across React StrictMode remounts and tabs that
 * reuse this module. Constructing a second client would share the same persisted
 * DPoP key and run a second refresh loop; the single-use refresh-token rotation
 * then trips Pollar's reuse detection and logs the user out.
 */
let pollarClient: PollarClient | null = null;
function getPollarClient(): PollarClient {
  if (!pollarClient) pollarClient = new PollarClient({ apiKey });
  return pollarClient;
}

/**
 * The Pollar client touches browser storage and a non-extractable WebCrypto key,
 * so it must not be constructed during prerender. Render a brand-consistent boot
 * frame on the server, then mount the provider in the browser.
 */
export function Providers({ children }: { children: React.ReactNode }) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) {
    return (
      <div className="app">
        <main id="main" className="app-gate">
          <div className="gate-card">
            <div className="gate-head">
              <span className="brand">
                <span className="brand-mark" aria-hidden="true">
                  <TallyMark className="brand-glyph" />
                </span>
                <span className="brand-word">
                  tally<span>.</span>
                </span>
              </span>
              <span className="chip chip-quiet mono">BOOT</span>
            </div>
            <h1 className="gate-title" style={{ fontSize: 46 }}>
              Loading the secure wallet.
            </h1>
            <div className="skeleton" style={{ height: 42, width: "52%" }} />
            <div className="skeleton" style={{ height: 130 }} />
            <p className="signer-note">Reading the Pollar session; no key leaves the browser.</p>
          </div>
        </main>
      </div>
    );
  }

  return (
    <PollarProvider client={getPollarClient()}>
      <TallyProvider>{children}</TallyProvider>
    </PollarProvider>
  );
}
