import { useState } from "react";
import { Check, Copy, ExternalLink, Lock, Terminal } from "lucide-react";
import { CONTRACTS, LINKS } from "../lib/contracts";
import { copyToClipboard, shortAddr } from "../lib/format";

export function ProtocolFooter() {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const copy = async (key: string, val: string) => {
    if (await copyToClipboard(val)) {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1600);
    }
  };

  const contractRows = [
    { label: "PromiseBond", addr: CONTRACTS.promiseBond, href: LINKS.bscscanBond, note: "Verified · Immutable" },
    { label: "AgentReputation", addr: CONTRACTS.agentReputation, href: LINKS.bscscanReputation, note: "Verified · Immutable" },
    { label: "SPACE ID Agent ID", addr: CONTRACTS.agentIdRegistry, href: LINKS.bscscanRegistry, note: "ERC-721 · Soulbound" },
  ];

  return (
    <footer className="mt-16 border-t border-[var(--border)] bg-[var(--surface)]/50">
      <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
        <div className="grid gap-8 lg:grid-cols-2">
          {/* Agentic Wallet Skill */}
          <div className="min-w-0 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-[var(--ink)]">
                <Terminal className="h-4 w-4 text-[var(--accent)]" />
                <span>Agentic Wallet Skill</span>
              </div>
              <span className="rounded-md border border-[var(--border)] bg-[var(--surface-subtle)] px-2 py-0.5 font-mono text-[11px] text-[var(--ink-secondary)]">
                skills/oathbound
              </span>
            </div>
            <p className="mt-2 text-sm leading-relaxed text-[var(--ink-secondary)]">
              Let AI agents declare promises, attest outcomes, and check address-keyed reputation in plain language. Every write runs a two-step preview and requires explicit user confirmation.
            </p>
            <div className="mt-3.5 flex items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5">
              <code className="overflow-x-auto whitespace-nowrap font-mono text-xs text-[var(--ink)]">
                {LINKS.skillInstall}
              </code>
              <button
                type="button"
                onClick={() => copy("skill", LINKS.skillInstall)}
                aria-label="Copy skill install command"
                className="shrink-0 rounded-md border border-[var(--border)] bg-[var(--surface)] p-1.5 text-[var(--ink-secondary)] transition-colors hover:text-[var(--ink)] cursor-pointer"
              >
                {copiedKey === "skill" ? (
                  <Check className="h-3.5 w-3.5 text-[var(--positive)]" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          </div>

          {/* Canonical Verified Contracts */}
          <div className="min-w-0 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-[var(--ink)]">
                <Lock className="h-4 w-4 text-[var(--accent)]" />
                <span>Canonical Mainnet Contracts</span>
              </div>
              <span className="text-xs text-[var(--ink-muted)]">Zero owner · Zero approvals</span>
            </div>
            <div className="mt-3 divide-y divide-[var(--border)]">
              {contractRows.map((row) => (
                <div key={row.label} className="flex items-center justify-between gap-3 py-2.5 first:pt-1 last:pb-0">
                  <div>
                    <div className="text-xs font-medium text-[var(--ink)]">{row.label}</div>
                    <div className="text-[11px] text-[var(--ink-muted)]">{row.note}</div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-xs text-[var(--ink-secondary)]">{shortAddr(row.addr, 8, 6)}</span>
                    <button
                      type="button"
                      onClick={() => copy(row.label, row.addr)}
                      aria-label={`Copy ${row.label} address`}
                      className="rounded p-1 text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)] cursor-pointer"
                    >
                      {copiedKey === row.label ? (
                        <Check className="h-3.5 w-3.5 text-[var(--positive)]" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                    <a
                      href={row.href}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={`View ${row.label} on BscScan`}
                      className="rounded p-1 text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--accent)]"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Bottom bar */}
        <div className="mt-8 flex flex-col items-start justify-between gap-3 border-t border-[var(--border)] pt-6 text-xs text-[var(--ink-muted)] sm:flex-row sm:items-center">
          <p>
            Oathbound: immutable promise-bond contracts on chain 56. Bonds are strictly at-risk collateral with no yield, no admin keys, and no third-party transfers.
          </p>
          <div className="flex items-center gap-4">
            <a
              href={LINKS.github}
              target="_blank"
              rel="noreferrer"
              className="font-medium text-[var(--ink-secondary)] hover:text-[var(--ink)]"
            >
              GitHub
            </a>
            <a
              href={LINKS.bscscanBond}
              target="_blank"
              rel="noreferrer"
              className="font-medium text-[var(--ink-secondary)] hover:text-[var(--ink)]"
            >
              BscScan
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
}
