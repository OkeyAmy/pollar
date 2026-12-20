"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { usePollar } from "@pollar/react";
import { useCallback, useMemo, useState } from "react";
import Image from "next/image";
import type { Charge } from "@tally/shared";
import { useTally } from "@/components/tally-store";
import { ConsoleUIContext } from "@/components/console-ui";
import { Rail } from "@/components/rail";
import { SignerConsole, SignerInlineBar } from "@/components/signer-console";
import { CreateAgentDialog, IssueCardDialog } from "@/components/tally-dialogs";
import { ReceiptDrawer } from "@/components/receipt-drawer";
import { ErrorBox, Toasts } from "@/components/ui";
import { SignInPanel } from "@/components/sign-in";
import { Brand } from "@/components/site/site-shell";
import { TallyMark } from "@/components/site/mark";

function GateScreen() {
  const router = useRouter();
  const { phase, bootError, retrySession, signOut } = useTally();

  if (phase === "signed-out") {
    return (
      <main id="main" className="app-gate">
        <div className="gate-card">
          <div className="gate-head">
            <Brand />
            <span className="chip chip-quiet mono">TESTNET · USDC</span>
          </div>
          <div className="gate-copy">
            <span className="micro">Sign in</span>
            <h1 className="gate-title">
              Give your agent
              <br />
              <i>a budget,</i>
              <br />
              not your card.
            </h1>
            <p className="gate-lede">
              Pollar creates the wallet. There is no seed phrase, no extension and no gas. Sign in,
              create an agent, issue a card, and watch a purchase settle in USDC on Stellar.
            </p>
          </div>
          <SignInPanel />
          <div className="gate-foot">
            <Link className="btn btn-sm btn-quiet" href="/app/setup">
              Setup checklist
            </Link>
            <Link className="link-cta" href="/">
              Back to the landing page
            </Link>
          </div>
          <div className="gate-art" aria-hidden="true">
            <Image src="/art/tally-token.png" alt="" width={900} height={900} priority />
          </div>
        </div>
      </main>
    );
  }

  if (phase === "waiting-wallet") {
    return (
      <main id="main" className="app-gate">
        <div className="gate-card">
          <div className="gate-head">
            <Brand />
            <span className="chip chip-quiet mono">POLLAR</span>
          </div>
          <h1 className="gate-title" style={{ fontSize: 52 }}>
            Creating your wallet.
          </h1>
          <p className="gate-lede">
            Tally is setting up the Stellar wallet for this session. This usually takes a few
            seconds.
          </p>
          <div className="skeleton" style={{ height: 110 }} />
          <button className="btn btn-sm btn-primary" onClick={() => retrySession()}>
            Check again
          </button>
        </div>
      </main>
    );
  }

  if (phase === "verifying") {
    return (
      <main id="main" className="app-gate">
        <div className="gate-card">
          <div className="gate-head">
            <Brand />
            <span className="chip chip-quiet mono">VERIFY</span>
          </div>
          <h1 className="gate-title" style={{ fontSize: 52 }}>
            Checking your sign-in.
          </h1>
          <p className="gate-lede">
            Tally verifies the Pollar token on the server before it loads your agents and cards.
            Nothing is trusted from the browser alone.
          </p>
          <div className="skeleton" style={{ height: 80 }} />
        </div>
      </main>
    );
  }

  return (
    <main id="main" className="app-gate">
      <div className="gate-card">
        <div className="gate-head">
          <Brand />
          <span className="chip chip-red mono">NOT ACCEPTED</span>
        </div>
        <h1 className="gate-title" style={{ fontSize: 48 }}>
          The sign-in was not accepted.
        </h1>
        <p className="gate-lede">
          The API rejected the Pollar token, or it could not be reached. Sign in again — nothing
          falls back to a browser-supplied wallet.
        </p>
        {bootError ? <ErrorBox error={bootError} onRetry={() => retrySession()} retryLabel="Retry" /> : null}
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button
            className="btn btn-primary"
            onClick={async () => {
              await signOut();
              router.replace("/");
            }}
          >
            Sign in again
          </button>
          <Link className="btn btn-quiet" href="/app/setup">
            Setup checklist
          </Link>
        </div>
        {bootError?.code === "API_UNREACHABLE" ? (
          <p className="signer-note">
            The web app is running, but the Tally API is not answering. Start it with{" "}
            <span className="mono">pnpm dev:api</span>.
          </p>
        ) : null}
      </div>
    </main>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const { phase, charges, csrfReady } = useTally();
  const { appConfig } = usePollar();
  const stellarEnabled = appConfig?.application?.chains?.includes("STELLAR") ?? null;
  const [agentOpen, setAgentOpen] = useState(false);
  const [tabOpen, setTabOpen] = useState(false);
  const [tabAgent, setTabAgent] = useState<string | null>(null);
  const [receiptId, setReceiptId] = useState<string | null>(null);
  const [signerOpen, setSignerOpen] = useState(false);

  const openTab = useCallback((agentId?: string | null) => {
    setTabAgent(agentId ?? null);
    setTabOpen(true);
  }, []);
  const openAgent = useCallback(() => setAgentOpen(true), []);
  const openReceipt = useCallback((charge: Charge) => setReceiptId(charge.id), []);
  const openSigner = useCallback(() => setSignerOpen(true), []);

  const ui = useMemo(
    () => ({ openTab, openAgent, openReceipt, openSigner }),
    [openTab, openAgent, openReceipt, openSigner],
  );

  if (phase !== "ready") {
    return (
      <div className="app">
        <GateScreen />
        <Toasts />
      </div>
    );
  }

  const receipt = receiptId ? charges.find((charge) => charge.id === receiptId) ?? null : null;

  return (
    <ConsoleUIContext.Provider value={ui}>
      <div className="app">
        <input id="rail-toggle" className="rail-toggle" type="checkbox" aria-label="Toggle navigation" />
        <div className="shell">
          <label className="rail-scrim" htmlFor="rail-toggle" aria-hidden="true" />
          <Rail />
          <main className="main" id="main">
            <div className="mobile-bar">
              <label className="rail-burger" htmlFor="rail-toggle" aria-label="Open navigation">
                ☰
              </label>
              <span className="brand-mini">
                <span className="brand-mark" aria-hidden="true">
                  <TallyMark className="brand-glyph" />
                </span>
                tally
              </span>
              <button className="btn btn-sm btn-quiet" onClick={openSigner}>
                Payments
              </button>
            </div>

            <SignerInlineBar onOpen={openSigner} />

            {stellarEnabled === false ? (
              <div className="error-box" role="status" style={{ marginBottom: 16 }}>
                <div style={{ display: "grid", gap: 4 }}>
                  <span className="code">STELLAR_CHAIN_NOT_ENABLED</span>
                  <p>
                    The Pollar app does not report a Stellar chain. Enable Stellar under
                    Wallets → Settings → Enabled chains, then reload. Until then, no Stellar wallet
                    can sign a card.
                  </p>
                </div>
                <Link className="btn btn-sm" href="/app/setup">
                  Setup steps
                </Link>
              </div>
            ) : null}

            {!csrfReady ? (
              <div className="error-box" role="status" style={{ marginBottom: 16 }}>
                <div style={{ display: "grid", gap: 4 }}>
                  <span className="code">NO_CSRF_TOKEN</span>
                  <p>
                    The API returned a session without a <span className="mono">csrfToken</span>.
                    Mutations (approve, revoke, signer claim/result) will be rejected. Reload, or sign
                    in again.
                  </p>
                </div>
              </div>
            ) : null}

            {children}
          </main>
          {signerOpen ? (
            <button className="scrim" aria-label="Close payment console" onClick={() => setSignerOpen(false)} />
          ) : null}
          <SignerConsole open={signerOpen} onClose={() => setSignerOpen(false)} />
        </div>

        <CreateAgentDialog
          open={agentOpen}
          onClose={() => setAgentOpen(false)}
          onCreated={() => setAgentOpen(false)}
        />
        <IssueCardDialog open={tabOpen} onClose={() => setTabOpen(false)} defaultAgentId={tabAgent} />
        <ReceiptDrawer charge={receipt} open={Boolean(receipt)} onClose={() => setReceiptId(null)} />
        <Toasts />
      </div>
    </ConsoleUIContext.Provider>
  );
}
