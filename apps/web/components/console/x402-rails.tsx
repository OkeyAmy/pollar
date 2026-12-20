"use client";

import { useEffect, useState } from "react";
import {
  ApiError,
  getX402Rails,
  type X402RailCapability,
  type X402RailsResponse,
  type X402RailStatus,
} from "@/lib/api";
import { shortAddress } from "@/lib/format";

function capabilityLabel(capability: X402RailCapability | undefined): string {
  if (!capability) return "no testnet exact lane";
  const payer = capability.feePayer ? ` · fee payer ${shortAddress(capability.feePayer)}` : "";
  return `${capability.scheme} · x402 v${capability.x402Version}${payer}`;
}

function RailRow({ rail, preferred }: { rail: X402RailStatus; preferred: boolean }) {
  const testnet = rail.stellarTestnet.find((capability) => capability.scheme === "exact");
  return (
    <div className="activity-row">
      <span
        className={`activity-icon${rail.reachable ? " is-in" : ""}`}
        aria-hidden="true"
      >
        {rail.reachable ? "✓" : "×"}
      </span>
      <span className="activity-main">
        <b>
          {rail.name}
          {preferred ? <span className="chip chip-ok" style={{ marginLeft: 8 }}>preferred</span> : null}
        </b>
        <span>
          {rail.reachable ? capabilityLabel(testnet) : (rail.error ?? "unreachable")}
          {rail.reachable && !testnet ? " · no Stellar testnet" : ""}
        </span>
      </span>
      <span className="activity-amount">
        {rail.latencyMs === null ? "—" : `${rail.latencyMs}ms`}
        <small>
          <a className="inline-link" href={rail.docs} target="_blank" rel="noreferrer">
            docs ↗
          </a>
        </small>
      </span>
    </div>
  );
}

export function X402Rails() {
  const [data, setData] = useState<X402RailsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    let controller: AbortController | null = null;

    const load = async () => {
      controller?.abort();
      controller = new AbortController();
      try {
        const next = await getX402Rails(controller.signal);
        if (cancelled) return;
        setData(next);
        setError(null);
      } catch (err) {
        if (cancelled || (err instanceof DOMException && err.name === "AbortError")) return;
        setError(err instanceof ApiError ? err.sentence : "x402 rails are unavailable.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 60_000);
    return () => {
      cancelled = true;
      controller?.abort();
      window.clearInterval(timer);
    };
  }, []);

  if (loading && !data) {
    return <div className="skeleton" style={{ height: 72 }} />;
  }

  if (error) {
    return (
      <p className="field-error" role="status">
        {error}
      </p>
    );
  }

  if (!data || data.rails.length === 0) {
    return (
      <p className="muted" style={{ fontSize: 13 }}>
        No x402 rails configured. Set X402_RAILS to a hosted facilitator.
      </p>
    );
  }

  return (
    <>
      <p className="muted" style={{ fontSize: 12, marginBottom: 10 }}>
        Hosted facilitators. Tally forwards a signed payload to /verify and /settle;
        it does not implement the x402 payment route.
      </p>
      <div className="activity-list">
        {data.rails.map((rail) => (
          <RailRow key={rail.id} rail={rail} preferred={rail.id === data.preferred} />
        ))}
      </div>
    </>
  );
}
