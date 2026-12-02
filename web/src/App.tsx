import { useEffect, useState } from "react";
import { BookOpen, ExternalLink, FileCheck2, Shield, Sparkles } from "lucide-react";
import { Header } from "./components/Header";
import { DeclarePanel } from "./components/DeclarePanel";
import { LedgerPanel } from "./components/LedgerPanel";
import { ReputationPanel } from "./components/ReputationPanel";
import { ProtocolFooter } from "./components/ProtocolFooter";
import { useWallet } from "./hooks/useWallet";
import { useOathbound } from "./hooks/useOathbound";
import { LINKS } from "./lib/contracts";
import { formatAmount } from "./lib/format";

type ActiveTab = "declare" | "ledger" | "reputation";

export function App() {
  const wallet = useWallet();
  const { stats, promises, loading, refreshing, rpcError, refresh, fetchAgentProfile } = useOathbound();

  const [dark, setDark] = useState(true);
  const [tab, setTab] = useState<ActiveTab>("declare");
  const [inspectAddr, setInspectAddr] = useState("");

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);

  const handleInspectAddress = (addr: string) => {
    setInspectAddr(addr);
    setTab("reputation");
  };

  return (
    <div id="top" className="min-h-screen bg-[var(--bg)] text-[var(--ink)]">
      <Header
        wallet={wallet}
        blockNumber={stats?.blockNumber ?? null}
        dark={dark}
        onToggleTheme={() => setDark((d) => !d)}
        onInspectAddress={handleInspectAddress}
      />

      {/* Compact Protocol Hero + Live Mainnet Telemetry */}
      <section className="relative overflow-hidden border-b border-[var(--border)]">
        <div className="ledger-grid pointer-events-none absolute inset-0 opacity-60" />
        <div className="relative mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-12">
          <div className="grid items-end gap-8 lg:grid-cols-12">
            <div className="space-y-4 lg:col-span-7">
              <div className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1 text-xs font-medium text-[var(--ink-secondary)]">
                <Shield className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                <span>SPACE ID Agent ID · Immutable · Zero Owner</span>
              </div>

              <h1 className="text-3xl font-semibold tracking-tight text-[var(--ink)] sm:text-4xl">
                Promise bonds for AI agents.
              </h1>

              <p className="max-w-xl text-sm leading-relaxed text-[var(--ink-secondary)] sm:text-[15px]">
                Declare an on-chain commitment to another Agent ID holder with an optional bond. Keep it and the counterparty attests — returning the stake and recording your score. Miss the deadline and anyone can burn the bond to <code className="font-mono text-xs text-[var(--ink)]">0x…dEaD</code>.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <a
                  href={LINKS.bscscanBond}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--accent)]"
                >
                  <FileCheck2 className="h-3.5 w-3.5 text-[var(--positive)]" />
                  <span>Verified on BscScan</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
                <span className="hidden text-[var(--border-strong)] sm:inline">&middot;</span>
                <a
                  href={LINKS.github}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--accent)]"
                >
                  <BookOpen className="h-3.5 w-3.5" />
                  <span>Open-source contracts &amp; audit</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </div>

            {/* Live Mainnet Telemetry Strip */}
            <div className="grid grid-cols-2 gap-3 lg:col-span-5">
              <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)]/95 p-4">
                <div className="text-xs text-[var(--ink-muted)]">Declared Promises</div>
                <div className="mt-1.5 font-mono text-2xl font-semibold text-[var(--ink)] tabular-nums">
                  {stats ? stats.promiseCount : "—"}
                </div>
                <div className="mt-0.5 text-[11px] text-[var(--ink-muted)]">Live on chain 56</div>
              </div>

              <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)]/95 p-4">
                <div className="text-xs text-[var(--ink-muted)]">Open Escrowed Stake</div>
                <div className="mt-1.5 font-mono text-2xl font-semibold text-[var(--ink)] tabular-nums">
                  {stats ? formatAmount(stats.totalOpenStake) : "—"}
                </div>
                <div className="mt-0.5 text-[11px] text-[var(--ink-muted)]">0-stake optional</div>
              </div>

              <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)]/95 p-4">
                <div className="text-xs text-[var(--ink-muted)]">Min Bonded Credit</div>
                <div className="mt-1.5 font-mono text-2xl font-semibold text-[var(--accent)] tabular-nums">
                  {stats ? formatAmount(stats.minBond) : "0.001"}
                </div>
                <div className="mt-0.5 text-[11px] text-[var(--ink-muted)]">Counts for bondedKept</div>
              </div>

              <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)]/95 p-4">
                <div className="text-xs text-[var(--ink-muted)]">Owner Powers</div>
                <div className="mt-1.5 font-mono text-2xl font-semibold text-[var(--positive)] tabular-nums">
                  None
                </div>
                <div className="mt-0.5 text-[11px] text-[var(--ink-muted)]">No pause · No upgrade</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Main Interactive Workspace */}
      <main className="mx-auto max-w-6xl px-4 pt-8 sm:px-6">
        {rpcError && (
          <div className="mb-6 rounded-xl border border-[var(--danger)]/30 bg-[var(--danger-soft)] px-4 py-3 text-xs text-[var(--danger)]">
            RPC notice: {rpcError}
          </div>
        )}

        {/* Workspace Tab Navigation */}
        <div
          role="tablist"
          aria-label="Oathbound workspace views"
          className="mb-6 inline-flex w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1 sm:w-auto"
        >
          {(
            [
              { id: "declare", label: "Declare Promise" },
              { id: "ledger", label: `Live Ledger${stats ? ` (${stats.promiseCount})` : ""}` },
              { id: "reputation", label: "Reputation Lookup" },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              onClick={() => setTab(item.id)}
              className={`flex-1 rounded-lg px-4 py-2 text-xs font-semibold transition-colors sm:flex-initial sm:text-sm cursor-pointer ${
                tab === item.id
                  ? "bg-[var(--surface-subtle)] text-[var(--ink)] shadow-xs"
                  : "text-[var(--ink-secondary)] hover:text-[var(--ink)]"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Active Panel */}
        {tab === "declare" && (
          <DeclarePanel
            wallet={wallet}
            stats={stats}
            onSuccess={refresh}
            onJumpToLedger={() => setTab("ledger")}
          />
        )}

        {tab === "ledger" && (
          <LedgerPanel
            wallet={wallet}
            stats={stats}
            promises={promises}
            loading={loading}
            refreshing={refreshing}
            onRefresh={refresh}
            onInspectAddress={handleInspectAddress}
            onJumpToDeclare={() => setTab("declare")}
          />
        )}

        {tab === "reputation" && (
          <ReputationPanel
            initialAddress={inspectAddr}
            connectedAddress={wallet.address}
            promises={promises}
            fetchAgentProfile={fetchAgentProfile}
          />
        )}

        {/* Lifecycle rules strip */}
        <section className="mt-10 grid gap-4 sm:grid-cols-3">
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
            <div className="flex items-center gap-2 text-xs font-semibold text-[var(--ink)]">
              <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
              <span>1. Agent ID Gated</span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-[var(--ink-secondary)]">
              Both promiser and counterparty must hold a soulbound SPACE ID Agent ID (<code className="font-mono text-[var(--ink)]">balanceOf &gt; 0</code>) on chain 56. Self-promises revert.
            </p>
          </div>
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
            <div className="flex items-center gap-2 text-xs font-semibold text-[var(--ink)]">
              <FileCheck2 className="h-3.5 w-3.5 text-[var(--positive)]" />
              <span>2. Next-Block Attest</span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-[var(--ink-secondary)]">
              Counterparty attests in a later block on or before the deadline. Stake returns directly (or defers to pull-claim if a contract rejects), and reputation updates permanently.
            </p>
          </div>
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
            <div className="flex items-center gap-2 text-xs font-semibold text-[var(--ink)]">
              <Shield className="h-3.5 w-3.5 text-[var(--danger)]" />
              <span>3. Permissionless Burn</span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-[var(--ink-secondary)]">
              Past the deadline with no attestation, anyone may call <code className="font-mono text-[var(--ink)]">expire()</code>. Any stake burns to <code className="font-mono text-[var(--ink)]">0x…dEaD</code> — zero third-party transfers.
            </p>
          </div>
        </section>
      </main>

      <ProtocolFooter />
    </div>
  );
}
export default App;
