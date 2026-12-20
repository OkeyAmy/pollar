"use client";

import { usePollar } from "@pollar/react";
import {
  createBrowserPayer,
  createMockPayer,
  type PollarClientLike,
} from "@tally/pollar";
import { explorerUrl, fromUnits, type SignerEvent } from "@tally/shared";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTally } from "@/components/tally-store";
import { CopyButton, Sheet, SignatureBadge } from "@/components/ui";
import {
  ApiError,
  claimSignerJob,
  getSignerPending,
  postSignerResult,
  type SignerPaymentExt,
} from "@/lib/api";
import { clockTime, onchainAmount, shortHash } from "@/lib/format";

const MOCK_SIGNER = (process.env.NEXT_PUBLIC_TALLY_SIGNER_MODE ?? process.env.NEXT_PUBLIC_TAB_SIGNER_MODE) === "mock";

/**
 * Pollar's SDK adds `x-pollar-timeout-ms` to every /tx request, but Pollar's
 * CORS allow-list does not include that header. The browser therefore blocks
 * the request with a bare "Failed to fetch". Strip it for the duration of one
 * send, then restore the original fetch.
 *
 * Verified against the live endpoint: with the header the fetch rejects, without
 * it the request reaches the API (401 without a session).
 */
function withoutPollarTimeoutHeader(): () => void {
  if (typeof window === "undefined") return () => {};
  const original = window.fetch;
  // Pollar's CORS allow-list. Anything else triggers a failed preflight before
  // the request leaves the browser, so keep only what the server explicitly
  // allows. This is the exact list from its preflight response.
  const allowed = new Set([
    "authorization",
    "dpop",
    "content-type",
    "x-pollar-api-key",
    "x-pollar-sdk",
    "accept",
    "accept-language",
  ]);
  const clean = (headers: Headers): Headers => {
    for (const key of [...headers.keys()]) {
      if (!allowed.has(key.toLowerCase())) headers.delete(key);
    }
    // A token/proof with a stray newline makes fetch throw "Failed to fetch"
    // before the request leaves the browser.
    for (const [key, value] of [...headers.entries()]) {
      if (/[\r\n]/.test(value)) headers.set(key, value.replace(/[\r\n]+/g, ""));
    }
    return headers;
  };
  const describe = (headers: Headers) => [...headers.keys()].sort().join(",");
  const freshSignal = () => {
    try {
      return AbortSignal.timeout(30_000);
    } catch {
      return undefined;
    }
  };

  window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    if (!url.includes("sdk.api.pollar.xyz")) return original(input, init);

    const call = (next: RequestInfo | URL, nextInit?: RequestInit) => {
      const headerNames = next instanceof Request ? describe(next.headers) : "init";
      const meta =
        next instanceof Request
          ? ` mode=${next.mode} cred=${next.credentials} aborted=${next.signal.aborted}`
          : "";
      return original(next, nextInit).catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        const name = error instanceof Error ? error.name : typeof error;
        throw new Error(
          `${message} name=${name} [${url}] headers=${headerNames}${meta} origin=${window.location.origin} v7`,
        );
      });
    };

    if (input instanceof Request) {
      const headers = clean(new Headers(input.headers));
      // `init.headers` wins over the Request's own headers, so clean it there
      // too. The SDK does pass one in some code paths.
      const nextInit = init ? { ...init } : {};
      if (nextInit.headers) {
        nextInit.headers = clean(new Headers(nextInit.headers));
      }
      // Replace a stale/aborted SDK signal. A fresh 30 s budget is enough for
      // the submit call and avoids an abort surfacing as "Failed to fetch".
      nextInit.signal = freshSignal();
      return call(new Request(input, { headers }), nextInit);
    }
    const headers = clean(new Headers(init?.headers));
    return call(input, { ...init, headers, signal: freshSignal() });
  }) as typeof fetch;
  return () => {
    window.fetch = original;
  };
}

/* ── job model ───────────────────────────────────────────────────────────── */

type JobPhase = "queued" | "claimed" | "signing" | "waiting" | "settled" | "failed" | "cancelled";

interface Job {
  chargeId: string;
  payment: SignerPaymentExt;
  phase: JobPhase;
  error?: string | null;
  hash?: string | null;
  at: number;
}

interface LastSignature {
  chargeId: string;
  merchantName: string;
  amount: string;
  asset: string;
  hash: string | null;
  explorer: string | null;
  at: string;
  kind: "stellar";
  verified?: boolean;
}

type Connection = "idle" | "connecting" | "online" | "offline";

function errorText(error: unknown): { code: string; message: string } {
  if (error instanceof ApiError) return { code: error.code, message: error.sentence };
  if (error instanceof Error) {
    const match = error.message.match(/\b([A-Z][A-Z0-9_]{3,})\b/);
    return { code: match?.[1] ?? "SIGNER_ERROR", message: error.message };
  }
  return { code: "SIGNER_ERROR", message: String(error) };
}

function paymentChainLabel(_payment: SignerPaymentExt): string {
  return "Stellar testnet";
}

/* ── the console ─────────────────────────────────────────────────────────── */

export function SignerConsole({
  open = true,
  onClose,
}: {
  open?: boolean;
  onClose?: () => void;
}) {
  const { phase, health, refresh, agents, signatureGate, cards, selectedCardId } = useTally();
  const { getClient, confirmations } = usePollar();

  const selectedCard = cards.find((card) => card.id === selectedCardId) ?? cards[0] ?? null;

  const [windowOpen, setWindowOpen] = useState(true);
  const [connection, setConnection] = useState<Connection>("idle");
  const [signerId, setSignerId] = useState<string | null>(null);
  const [generation, setGeneration] = useState(0);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [last, setLast] = useState<LastSignature | null>(null);
  const [signerError, setSignerError] = useState<{ code: string; message: string } | null>(null);

  const queueRef = useRef<SignerPaymentExt[]>([]);
  const processingRef = useRef(false);
  const seenRef = useRef<Set<string>>(new Set());
  const cancelledRef = useRef<Set<string>>(new Set());
  const enabled = phase === "ready";

  /**
   * Signer calls need a fresh Pollar Bearer token too (the API checks it after
   * the stored expiry). Refresh once, then give up with a clear sentence.
   */
  const freshBearer = useCallback(async (): Promise<string> => {
    const client = getClient();
    const read = (): string | null => {
      const auth = client.getAuthState();
      return auth.step === "authenticated" ? (auth.session.token.accessToken ?? null) : null;
    };
    let token = read();
    if (!token) {
      try {
        await client.refresh();
      } catch {
        // fall through to the error below
      }
      token = read();
    }
    if (!token) {
      throw new Error("Sign in again to sign. The Pollar access token is missing or expired.");
    }
    return token;
  }, [getClient]);

  /**
   * Retry once after an SDK refresh when the API rejects a stale Bearer token.
   * The API re-verifies the Pollar token on claim/result after the stored expiry.
   */
  const withFreshAuth = useCallback(
    async <T,>(fn: (bearer: string) => Promise<T>): Promise<T> => {
      let bearer = await freshBearer();
      try {
        return await fn(bearer);
      } catch (error) {
        if (
          error instanceof ApiError &&
          (error.status === 401 ||
            error.code === "POLLAR_TOKEN_EXPIRED" ||
            error.code === "UNAUTHORIZED")
        ) {
          try {
            await getClient().refresh();
          } catch {
            // fall through: freshBearer throws the sign-in sentence
          }
          bearer = await freshBearer();
          return fn(bearer);
        }
        throw error;
      }
    },
    [freshBearer, getClient],
  );

  const updateJob = useCallback((chargeId: string, patch: Partial<Job>) => {
    setJobs((current) => {
      const index = current.findIndex((job) => job.chargeId === chargeId);
      if (index === -1) return current;
      const next = [...current];
      next[index] = { ...next[index], ...patch };
      return next;
    });
  }, []);

  /* ── the signing loop ─────────────────────────────────────────────────── */

  const processNext = useCallback(async () => {
    if (processingRef.current) return;
    if (!windowOpen) return;
    const payment = queueRef.current.shift();
    if (!payment) return;

    if (cancelledRef.current.has(payment.chargeId)) {
      updateJob(payment.chargeId, { phase: "cancelled" });
      void processNext();
      return;
    }

    processingRef.current = true;
    let claimed = false;
    setSignerError(null);

    try {
      updateJob(payment.chargeId, { phase: "claimed" });
      try {
        await withFreshAuth((bearer) => claimSignerJob(payment.chargeId, bearer));
        claimed = true;
      } catch (error) {
        if (error instanceof ApiError && error.status === 409) {
          updateJob(payment.chargeId, {
            phase: "failed",
            error:
              error.code === "ALREADY_CLAIMED"
                ? "ALREADY_CLAIMED: another signing window claimed this job."
                : `${error.code}: ${error.message}`,
          });
          return;
        }
        throw error;
      }

      updateJob(payment.chargeId, { phase: "signing" });

      const payer = MOCK_SIGNER
        ? createMockPayer({ delayMs: 450 })
        : createBrowserPayer(getClient() as unknown as PollarClientLike, {
            usdcIssuer: process.env.NEXT_PUBLIC_STELLAR_USDC_ISSUER || undefined,
          });

      const restoreFetch = withoutPollarTimeoutHeader();
      let outcome: Awaited<ReturnType<typeof payer.pay>>;
      try {
        outcome = await payer.pay(payment);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        throw new Error(`PAY: ${message}`);
      } finally {
        restoreFetch();
      }

      try {
        await withFreshAuth((bearer) =>
          postSignerResult(
            {
              chargeId: payment.chargeId,
              status: outcome.status,
              hash: outcome.hash,
              explorerUrl: outcome.explorerUrl,
              error: outcome.error,
              signedAt: new Date().toISOString(),
            },
            bearer,
          ),
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        throw new Error(`REPORT: ${message}`);
      }

      updateJob(payment.chargeId, {
        phase: outcome.status === "error" ? "failed" : "settled",
        hash: outcome.hash,
        error: outcome.error,
      });

      if (outcome.status === "error") {
        setSignerError({
          code: outcome.error?.includes("SDK_CONFIRMATION_UNAVAILABLE")
            ? "SDK_CONFIRMATION_UNAVAILABLE"
            : "SETTLEMENT_ERROR",
          message: outcome.error ?? "The payment failed.",
        });
      } else {
        setLast({
          chargeId: payment.chargeId,
          merchantName: payment.merchantName,
          amount: payment.amount,
          asset: payment.asset,
          hash: outcome.hash,
          explorer: outcome.explorerUrl,
          at: new Date().toISOString(),
          kind: "stellar",
        });
      }

      await refresh();
    } catch (error) {
      const err = errorText(error);
      updateJob(payment.chargeId, { phase: "failed", error: err.message });
      setSignerError(err);
      if (claimed) {
        try {
          await withFreshAuth((bearer) =>
            postSignerResult(
              {
                chargeId: payment.chargeId,
                status: "error",
                hash: null,
                explorerUrl: null,
                error: err.message,
                signedAt: new Date().toISOString(),
              },
              bearer,
            ),
          );
          await refresh();
        } catch {
          // The console stays alive; the job will expire on the server.
        }
      }
    } finally {
      processingRef.current = false;
      if (queueRef.current.length > 0) {
        // Yield so the UI can paint the phase change before the next modal.
        window.setTimeout(() => void processNext(), 60);
      }
    }
  }, [freshBearer, getClient, refresh, updateJob, windowOpen, withFreshAuth]);

  const enqueue = useCallback(
    (payment: SignerPaymentExt) => {
      if (seenRef.current.has(payment.chargeId)) return;
      seenRef.current.add(payment.chargeId);
      setJobs((current) => [
        {
          chargeId: payment.chargeId,
          payment,
          phase: "queued",
          at: Date.now(),
        },
        ...current,
      ]);
      queueRef.current.push(payment);
      void processNext();
    },
    [processNext],
  );

  const recoverPending = useCallback(async () => {
    if (!enabled) return;
    try {
      const pending = await getSignerPending();
      for (const payment of pending) {
        if (cancelledRef.current.has(payment.chargeId)) continue;
        enqueue(payment);
      }
    } catch (error) {
      setSignerError(errorText(error));
    }
  }, [enabled, enqueue]);

  /* ── SSE ──────────────────────────────────────────────────────────────── */

  useEffect(() => {
    if (!enabled || !windowOpen) {
      setConnection("idle");
      return;
    }
    setConnection("connecting");
    const source = new EventSource("/api/v1/signer/stream");

    const parse = (event: MessageEvent): SignerEvent | null => {
      try {
        return JSON.parse(event.data) as SignerEvent;
      } catch {
        return null;
      }
    };

    source.onopen = () => setConnection("online");
    source.onerror = () => setConnection("offline");

    source.addEventListener("hello", (event) => {
      const parsed = parse(event as MessageEvent);
      if (parsed?.type === "hello") setSignerId(parsed.signerId);
      setConnection("online");
      setSignerError(null);
      void recoverPending();
    });

    source.addEventListener("payment.queued", (event) => {
      const parsed = parse(event as MessageEvent);
      if (parsed?.type !== "payment.queued") return;
      enqueue(parsed.payment);
    });

    source.addEventListener("payment.cancelled", (event) => {
      const parsed = parse(event as MessageEvent);
      if (parsed?.type !== "payment.cancelled") return;
      cancelledRef.current.add(parsed.chargeId);
      setJobs((current) =>
        current.map((job) =>
          job.chargeId === parsed.chargeId && (job.phase === "queued" || job.phase === "claimed")
            ? { ...job, phase: "cancelled" }
            : job,
        ),
      );
    });

    source.addEventListener("charge.settled", () => void refresh());
    source.addEventListener("charge.failed", () => void refresh());

    return () => {
      source.close();
      setConnection("idle");
    };
  }, [enabled, windowOpen, generation, enqueue, recoverPending, refresh]);

  /* ── reflect Pollar's confirmation prompt in the job phase ───────────── */

  useEffect(() => {
    setJobs((current) =>
      current.map((job) => {
        if (confirmations.length > 0 && job.phase === "signing") return { ...job, phase: "waiting" };
        if (confirmations.length === 0 && job.phase === "waiting") return { ...job, phase: "signing" };
        return job;
      }),
    );
  }, [confirmations.length]);

  /* ── reopening the window resumes anything already queued ────────────── */

  useEffect(() => {
    if (windowOpen && enabled && queueRef.current.length > 0) {
      void processNext();
    }
  }, [windowOpen, enabled, processNext]);

  /* ── derived ──────────────────────────────────────────────────────────── */

  const counts = useMemo(() => {
    let pending = 0;
    let signed = 0;
    let failed = 0;
    for (const job of jobs) {
      if (job.phase === "queued" || job.phase === "claimed" || job.phase === "signing") pending += 1;
      else if (job.phase === "settled") signed += 1;
      else if (job.phase === "failed") failed += 1;
    }
    return { pending, signed, failed };
  }, [jobs]);

  const badge = MOCK_SIGNER
    ? "SIMULATED"
    : health?.mode === "mainnet"
      ? "MAINNET"
      : "LIVE DEVNET";

  const connectionLabel =
    connection === "online"
      ? "Online"
      : connection === "connecting"
        ? "Connecting"
        : connection === "offline"
          ? "Offline"
          : "Closed";

  const retryJob = (job: Job) => {
    seenRef.current.delete(job.chargeId);
    cancelledRef.current.delete(job.chargeId);
    updateJob(job.chargeId, { phase: "queued", error: null });
    queueRef.current.push(job.payment);
    seenRef.current.add(job.chargeId);
    void processNext();
  };

  const activeJob = jobs.find((job) => job.phase === "waiting" || job.phase === "signing") ?? null;
  const pendingConfirmation = confirmations[0] ?? null;

  return (
    <>
    <aside
      className="signer"
      aria-label="Payment console"
      data-open={open}
      aria-hidden={!open}
      inert={!open}
    >
      <div className="signer-head">
        <div className="signer-title">
          <h2>Payment console</h2>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span className="conn" aria-live="polite">
              <span
                className={`dot ${
                  connection === "online"
                    ? "dot-live"
                    : connection === "offline"
                      ? "dot-red"
                      : "dot-muted"
                }`}
              />
              {connectionLabel}
            </span>
            {onClose ? (
              <button className="icon-btn signer-close" onClick={onClose} aria-label="Close payment console">
                ×
              </button>
            ) : null}
          </div>
        </div>
        <div className="meta-strip">
          <span className={MOCK_SIGNER ? "chip chip-red" : "chip chip-ink"}>{badge}</span>
          <SignatureBadge compact />
        </div>
        <p className="signer-note">
          Approval: {signatureGate.label}. {signatureGate.detail}
        </p>
      </div>

      <div className="signer-body">
        <div className={`signer-window${windowOpen ? " is-open" : ""}`}>
          <div className="window-line">
            <span className="window-ring" aria-hidden="true" />
            {windowOpen ? "Ready to sign" : "Signing paused"}
          </div>
          <p className="signer-note">
            {windowOpen
              ? "This browser signs approved payments with your wallet. Close it and queued payments wait."
              : "This console is paused. Queued payments wait until you resume it."}
          </p>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <button
              className={windowOpen ? "btn btn-sm" : "btn btn-sm btn-primary"}
              onClick={() => setWindowOpen((open) => !open)}
            >
              {windowOpen ? "Pause payments" : "Resume payments"}
            </button>
            <button
              className="btn btn-sm btn-quiet"
              onClick={() => setGeneration((n) => n + 1)}
              disabled={!windowOpen}
            >
              Reconnect
            </button>
          </div>
        </div>

        {confirmations.length > 0 ? (
          <div className="signer-window is-open" role="status">
            <div className="window-line">
              <span className="dot dot-pulse" aria-hidden="true" />
              Waiting for your wallet
            </div>
            <p className="signer-note">
              Confirm the payment in the card above. Nothing moves until you sign.
            </p>
          </div>
        ) : null}

        <div className="signer-counts">
          <div className="signer-count">
            <span>Pending</span>
            <b>{counts.pending}</b>
          </div>
          <div className="signer-count">
            <span>Signed</span>
            <b>{counts.signed}</b>
          </div>
          <div className="signer-count">
            <span>Failed</span>
            <b style={{ color: counts.failed ? "var(--signal-red-ink)" : undefined }}>{counts.failed}</b>
          </div>
        </div>

        <div className="signer-block">
          <span className="micro">Last payment</span>
          {last ? (
            <div className="last-sig">
              <div className="last-sig-head">
                <span className="mono" style={{ fontSize: 10, color: "var(--muted)" }}>
                  "STELLAR PAYMENT"
                </span>
                <span className="mono" style={{ fontSize: 9, color: "var(--muted)" }}>
                  {clockTime(last.at)}
                </span>
              </div>
              <b>{onchainAmount(last.amount, last.asset)}</b>
              <span style={{ fontSize: 11 }}>{last.merchantName}</span>
              {last.hash ? (
                <div className="copy-row">
                  <span className="hash" title={last.hash}>
                    {shortHash(last.hash, 10, 6)}
                  </span>
                  {last.explorer ? (
                    <a
                      className="btn btn-sm btn-quiet"
                      href={last.explorer}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Explorer ↗
                    </a>
                  ) : null}
                </div>
              ) : (
                <span className="signer-note">Reported without a hash.</span>
              )}
              <span className="signer-note">Reported by this browser. The API verifies it on-chain.</span>
            </div>
          ) : (
            <p className="signer-note">No payment yet. Use Try it as the agent to make one.</p>
          )}
        </div>

        {signerError ? (
          <div className="error-box" role="alert" style={{ padding: 10 }}>
            <div style={{ display: "grid", gap: 3 }}>
              <span className="code">{signerError.code}</span>
              <p>{signerError.message}</p>
            </div>
            <button className="btn btn-sm" onClick={() => setSignerError(null)}>
              Dismiss
            </button>
          </div>
        ) : null}

        <details className="signer-details">
          <summary>
            <span>Jobs · this window</span>
            <span className="mono">{jobs.length}</span>
          </summary>
          {jobs.length === 0 ? (
            <p className="signer-note">
              Connected to the payment bus. Nothing queued. Charges with a passing policy gate land
              here as single-use jobs.
            </p>
          ) : (
            <div style={{ display: "grid", gap: 6 }}>
              {jobs.slice(0, 6).map((job) => (
                <div className="job" key={job.chargeId}>
                  <div className="job-top">
                    <b>{job.payment.merchantName}</b>
                    <span className="mono" style={{ fontSize: 11 }}>
                      {onchainAmount(job.payment.amount, job.payment.asset)}
                    </span>
                  </div>
                  <div className="job-meta">
                    <span>{paymentChainLabel(job.payment)}</span>
                    <span>
                      {job.phase === "waiting"
                        ? "waiting for you"
                        : job.phase.toUpperCase()}
                    </span>
                  </div>
                  {job.error ? <span className="job-error">{job.error}</span> : null}
                  {job.phase === "failed" ? (
                    <button className="btn btn-sm btn-quiet" onClick={() => retryJob(job)}>
                      Retry
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </details>

        <p className="signer-note" style={{ borderTop: "1px solid var(--line)", paddingTop: 10 }}>
          Two checks. Tally enforces the card limits; your wallet signs the payment. Passing the limits
          never moves money on its own.
        </p>
        {agents.length === 0 ? null : (
          <p className="signer-note">
            {agents.length} agent{agents.length === 1 ? "" : "s"} can request charges. None of them
            can sign.
          </p>
        )}
      </div>

    </aside>
    {pendingConfirmation && activeJob ? (
      <PaymentConfirmModal
        payment={activeJob.payment}
        onConfirm={() => pendingConfirmation.confirm()}
        onReject={() => pendingConfirmation.reject()}
      />
    ) : null}
    </>
  );
}

/* ── clean Tally approval card (drives Pollar's pending confirmation) ─────── */

function PaymentConfirmModal({
  payment,
  onConfirm,
  onReject,
}: {
  payment: SignerPaymentExt;
  onConfirm: () => void;
  onReject: () => void;
}) {
  const display = `$${Number(payment.amount).toFixed(2)}`;
  const network = "Stellar testnet";

  return (
    <div
      className="tab-confirm-scrim"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tab-confirm-title"
    >
      <div className="tab-confirm-card">
        <div className="tab-confirm-eyebrow">Wallet approval · {network}</div>
        <h2 id="tab-confirm-title">Confirm payment</h2>
        <p className="tab-confirm-merchant">{payment.merchantName}</p>

        <div className="tab-confirm-amount">
          {display}
          <span>{payment.asset}</span>
        </div>

        <dl className="tab-confirm-rows">
          <div>
            <dt>To</dt>
            <dd>{shortHash(payment.destination, 6, 4)}</dd>
          </div>
          <div>
            <dt>Network</dt>
            <dd>{network}</dd>
          </div>
          <div>
            <dt>Fee</dt>
            <dd>Sponsored / Stellar network fee</dd>
          </div>
          <div>
            <dt>Card</dt>
            <dd>Policy checked</dd>
          </div>
        </dl>

        <p className="tab-confirm-note">
          Tally already checked the card. This signature moves {display} from your Pollar wallet to{" "}
          {payment.merchantName}.
        </p>

        <div className="tab-confirm-actions">
          <button type="button" className="btn btn-quiet" onClick={onReject}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" onClick={onConfirm}>
            Confirm payment
          </button>
        </div>
      </div>
    </div>
  );
}

/* ── compact bar for narrow viewports ────────────────────────────────────── */

export function SignerInlineBar({ onOpen }: { onOpen: () => void }) {
  const { health } = useTally();
  return (
    <div className="signer-inline-bar">
      <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
        <span className={`dot ${health?.signerOnline ? "dot-live" : "dot-muted"}`} />
        Wallet signer {health?.signerOnline ? "online" : "offline"}
      </span>
      <button className="btn btn-sm" onClick={onOpen}>
        Open payment console
      </button>
    </div>
  );
}
