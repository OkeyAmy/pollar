"use client";

import { useEffect, useRef, useState } from "react";

const CHECKS = [
  "Card is active and unexpired",
  "Merchant is on the allowlist",
  "Amount is under the per-charge cap",
  "Daily cap includes holds",
  "Budget reservation succeeds",
];

export function ProofPanel() {
  const [phase, setPhase] = useState<"idle" | "running" | "done">("idle");
  const [visible, setVisible] = useState(0);
  const timers = useRef<number[]>([]);

  useEffect(
    () => () => {
      for (const id of timers.current) window.clearTimeout(id);
    },
    [],
  );

  const run = () => {
    for (const id of timers.current) window.clearTimeout(id);
    timers.current = [];
    setVisible(0);
    setPhase("running");
    CHECKS.forEach((_, index) => {
      const id = window.setTimeout(() => {
        setVisible(index + 1);
        if (index === CHECKS.length - 1) setPhase("done");
      }, 240 + index * 280);
      timers.current.push(id);
    });
  };

  return (
    <div className={`proof-panel card glass${phase === "done" ? " is-ok" : ""}`}>
      <div className="proof-head">
        <span className="proof-icon" aria-hidden="true">
          {phase === "done" ? "✓" : phase === "running" ? "…" : "5"}
        </span>
        <div>
          <h3 className="proof-title">
            {phase === "done" ? "5 / 5 checks passed" : "Run the policy check"}
          </h3>
          <p className="proof-sub">
            A charge is checked before the wallet is asked. A failed check returns a stable code;
            no money moves.
          </p>
        </div>
      </div>

      <ul className="proof-checks">
        {CHECKS.map((label, index) => {
          const passed = visible > index;
          return (
            <li key={label} className={passed ? "proof-check is-pass" : "proof-check"}>
              <span className="proof-dot" aria-hidden="true">
                {passed ? "✓" : ""}
              </span>
              <span>{label}</span>
              <span className="mono">{passed ? "pass" : "—"}</span>
            </li>
          );
        })}
      </ul>

      <div className="proof-actions">
        <button
          className="btn btn-primary"
          onClick={run}
          disabled={phase === "running"}
          aria-busy={phase === "running"}
        >
          {phase === "running" ? "Checking…" : phase === "done" ? "Run again" : "Run the check"}
        </button>
        <span className="mono proof-hash">tx 8f2c…91ab</span>
      </div>
    </div>
  );
}
