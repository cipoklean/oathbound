import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ExternalLink,
  Loader2,
  Search,
  ShieldCheck,
  ShieldOff,
  Users,
} from "lucide-react";
import { getAddress, isAddress, type Address } from "viem";
import {
  LINKS,
  type AgentProfile,
  type OnChainPromise,
} from "../lib/contracts";
import { formatAmount, formatBps, shortAddr, shortHash } from "../lib/format";

interface ReputationPanelProps {
  initialAddress: string;
  connectedAddress: Address | null;
  promises: OnChainPromise[];
  fetchAgentProfile: (addr: Address) => Promise<AgentProfile>;
}

const VERIFIED_HOLDERS: { label: string; address: Address }[] = [
  { label: "Oathbound Maintainer", address: "0xC43BAC43119bA8cd14c0613695c9628e6DCFf763" },
  { label: "Verified Holder #1", address: "0xfEf9B24BC04c9F7308B47d62DAa95aa7Dcfdc7bF" },
  { label: "Verified Holder #2", address: "0xff0Db1546133af8EbA6272A09D3D397675F6f0d2" },
];

export function ReputationPanel({
  initialAddress,
  connectedAddress,
  promises,
  fetchAgentProfile,
}: ReputationPanelProps) {
  const [input, setInput] = useState(initialAddress);
  const [profile, setProfile] = useState<AgentProfile | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const inspect = async (raw: string) => {
    const trimmed = raw.trim();
    setInput(trimmed);
    if (!trimmed) {
      setError("Enter a 0x wallet address.");
      return;
    }
    if (!isAddress(trimmed)) {
      setError("Invalid 0x address. Oathbound looks up reputation strictly by wallet address; name search is disabled.");
      setProfile(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const normalized = getAddress(trimmed);
      const result = await fetchAgentProfile(normalized);
      setProfile(result);
    } catch {
      setError("Could not load reputation from chain 56 RPC. Try again.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialAddress && isAddress(initialAddress)) {
      void inspect(initialAddress);
    } else if (connectedAddress) {
      void inspect(connectedAddress);
    } else {
      void inspect(VERIFIED_HOLDERS[0].address);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialAddress]);

  const relatedPromises = useMemo(() => {
    if (!profile) return [];
    const target = profile.address.toLowerCase();
    return promises.filter(
      (p) => p.promiser.toLowerCase() === target || p.counterparty.toLowerCase() === target,
    );
  }, [profile, promises]);

  const totalResolved = profile ? profile.kept + profile.broken : 0n;
  const scorePct = profile ? Number(profile.scoreBps) / 100 : 0;
  const narrowCounterpartyWarning =
    profile !== null && profile.kept >= 3n && profile.uniqueCounterparties <= 1n;

  return (
    <div className="space-y-6">
      {/* Search card */}
      <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6">
        <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
          <div>
            <h2 className="text-base font-semibold text-[var(--ink)]">Agent Reputation Lookup</h2>
            <p className="mt-1 text-sm text-[var(--ink-secondary)]">
              Read immutable on-chain reputation directly from <code className="text-xs text-[var(--ink)]">AgentReputation.profileOf(address)</code>. Keyed strictly by 0x address.
            </p>
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void inspect(input);
          }}
          className="mt-4 flex flex-col gap-2 sm:flex-row"
        >
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--ink-muted)]" />
            <input
              type="text"
              spellCheck={false}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Paste any 0x wallet address…"
              aria-label="Agent 0x wallet address"
              className="h-11 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] pl-10 pr-3.5 font-mono text-sm text-[var(--ink)] placeholder:font-sans placeholder:text-[var(--ink-muted)] focus:border-[var(--accent)] focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-5 text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] disabled:opacity-50 cursor-pointer"
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            <span>Inspect Address</span>
          </button>
        </form>

        <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-[var(--ink-muted)]">Quick inspect:</span>
          {connectedAddress && (
            <button
              type="button"
              onClick={() => void inspect(connectedAddress)}
              className="rounded-md border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-1 font-mono text-[11px] text-[var(--ink)] hover:border-[var(--accent)] cursor-pointer"
            >
              Your wallet ({shortAddr(connectedAddress)})
            </button>
          )}
          {VERIFIED_HOLDERS.map((h) => (
            <button
              key={h.address}
              type="button"
              onClick={() => void inspect(h.address)}
              className="rounded-md border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-1 font-mono text-[11px] text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink)] cursor-pointer"
            >
              {h.label} ({shortAddr(h.address)})
            </button>
          ))}
        </div>

        {error && (
          <div className="mt-4 flex items-center gap-2 rounded-lg border border-[var(--danger)]/30 bg-[var(--danger-soft)] p-3 text-xs text-[var(--danger)]">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
      </div>

      {/* Profile result */}
      {profile && (
        <div className="space-y-4">
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6">
            <div className="flex flex-col justify-between gap-4 border-b border-[var(--border)] pb-5 sm:flex-row sm:items-center">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="break-all font-mono text-sm font-semibold text-[var(--ink)]">
                    {profile.address}
                  </span>
                  <a
                    href={LINKS.bscscanAddress(profile.address)}
                    target="_blank"
                    rel="noreferrer"
                    aria-label="Open address on BscScan"
                    className="text-[var(--ink-muted)] hover:text-[var(--accent)]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {profile.hasAgentId ? (
                    <span className="inline-flex items-center gap-1 rounded-md bg-[var(--positive-soft)] px-2 py-0.5 font-medium text-[var(--positive)]">
                      <ShieldCheck className="h-3.5 w-3.5" />
                      Holds SPACE ID Agent ID
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-md bg-[var(--surface-subtle)] px-2 py-0.5 font-medium text-[var(--ink-muted)]">
                      <ShieldOff className="h-3.5 w-3.5" />
                      No Agent ID on chain 56
                    </span>
                  )}
                  {profile.pendingRefund > 0n && (
                    <span className="rounded-md bg-[var(--accent-soft)] px-2 py-0.5 font-mono font-medium text-[var(--accent)]">
                      Pending refund: {formatAmount(profile.pendingRefund)}
                    </span>
                  )}
                </div>
              </div>

              {/* Score highlight */}
              <div className="sm:text-right">
                <div className="text-xs text-[var(--ink-muted)]">Kept ratio (scoreBps)</div>
                <div className="mt-0.5 font-mono text-3xl font-semibold tracking-tight text-[var(--ink)] tabular-nums">
                  {totalResolved === 0n ? "N/A" : formatBps(profile.scoreBps)}
                </div>
                <div className="text-[11px] text-[var(--ink-muted)] tabular-nums">
                  {totalResolved === 0n
                    ? "No resolved promises yet"
                    : `${profile.scoreBps.toString()} / 10,000 bps`}
                </div>
              </div>
            </div>

            {/* Score bar */}
            <div className="mt-5">
              <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--surface-subtle)]">
                <div
                  className="h-full rounded-full bg-[var(--accent)] transition-all duration-300"
                  style={{ width: `${totalResolved === 0n ? 0 : Math.min(100, scorePct)}%` }}
                />
              </div>
            </div>

            {/* 5-metric grid */}
            <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-5">
              <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-3.5">
                <div className="text-xs text-[var(--ink-muted)]">Kept</div>
                <div className="mt-1 font-mono text-xl font-semibold text-[var(--positive)] tabular-nums">
                  {profile.kept.toString()}
                </div>
              </div>
              <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-3.5">
                <div className="text-xs text-[var(--ink-muted)]">Broken</div>
                <div className="mt-1 font-mono text-xl font-semibold text-[var(--danger)] tabular-nums">
                  {profile.broken.toString()}
                </div>
              </div>
              <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-3.5">
                <div className="text-xs text-[var(--ink-muted)]">Bonded Kept</div>
                <div className="mt-1 font-mono text-xl font-semibold text-[var(--ink)] tabular-nums">
                  {profile.bondedKept.toString()}
                </div>
                <div className="text-[10px] text-[var(--ink-muted)]">&ge; 0.001 stake</div>
              </div>
              <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-3.5">
                <div className="flex items-center gap-1 text-xs text-[var(--ink-muted)]">
                  <Users className="h-3 w-3" />
                  <span>Unique Peers</span>
                </div>
                <div className="mt-1 font-mono text-xl font-semibold text-[var(--ink)] tabular-nums">
                  {profile.uniqueCounterparties.toString()}
                </div>
                <div className="text-[10px] text-[var(--ink-muted)]">Distinct attesters</div>
              </div>
              <div className="col-span-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] p-3.5 sm:col-span-1">
                <div className="text-xs text-[var(--ink-muted)]">Attested</div>
                <div className="mt-1 font-mono text-xl font-semibold text-[var(--ink)] tabular-nums">
                  {profile.attestedCount.toString()}
                </div>
                <div className="text-[10px] text-[var(--ink-muted)]">As counterparty</div>
              </div>
            </div>

            {narrowCounterpartyWarning && (
              <div className="mt-4 flex items-start gap-2 rounded-lg border border-[var(--accent)]/40 bg-[var(--accent-soft)] p-3 text-xs text-[var(--ink)]">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" />
                <span>
                  Counterparty diversity signal: all {profile.kept.toString()} kept promises were attested by a single counterparty address. Weight <code className="font-mono">uniqueCounterparties</code> and <code className="font-mono">bondedKept</code> when assessing trust.
                </span>
              </div>
            )}
          </div>

          {/* Related promises */}
          {relatedPromises.length > 0 && (
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
              <h3 className="text-sm font-semibold text-[var(--ink)]">
                Recent Promises ({relatedPromises.length})
              </h3>
              <div className="mt-3 divide-y divide-[var(--border)]">
                {relatedPromises.map((p) => {
                  const role =
                    p.promiser.toLowerCase() === profile.address.toLowerCase() ? "Promiser" : "Counterparty";
                  return (
                    <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-semibold text-[var(--ink-muted)]">#{p.id}</span>
                        <span className="rounded bg-[var(--surface-subtle)] px-1.5 py-0.5 font-medium text-[var(--ink-secondary)]">
                          {role}
                        </span>
                        <span className="font-mono text-[var(--ink-muted)]">{shortHash(p.taskHash)}</span>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="font-mono text-[var(--ink)]">{formatAmount(p.stake)}</span>
                        <span
                          className={`rounded px-2 py-0.5 font-medium ${
                            p.status === "Kept"
                              ? "bg-[var(--positive-soft)] text-[var(--positive)]"
                              : p.status === "Broken"
                                ? "bg-[var(--danger-soft)] text-[var(--danger)]"
                                : "bg-[var(--accent-soft)] text-[var(--accent)]"
                          }`}
                        >
                          {p.status}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
