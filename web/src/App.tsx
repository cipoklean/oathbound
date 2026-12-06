import { useEffect, useState } from "react";
import { AnimatePresence, motion, MotionConfig } from "framer-motion";
import { ArrowLeft, FileCheck2, Shield, Sparkles } from "lucide-react";
import { Header, type PageView } from "./components/Header";
import { LandingPage } from "./components/LandingPage";
import { DeclarePanel } from "./components/DeclarePanel";
import { LedgerPanel } from "./components/LedgerPanel";
import { ReputationPanel } from "./components/ReputationPanel";
import { ProtocolFooter } from "./components/ProtocolFooter";
import { useWallet } from "./hooks/useWallet";
import { useOathbound } from "./hooks/useOathbound";
import { formatAmount } from "./lib/format";

type ActiveTab = "declare" | "ledger" | "reputation";

const EASE = [0.22, 1, 0.36, 1] as const;

export function App() {
  const wallet = useWallet();
  const { stats, promises, distinctHolders, loading, refreshing, rpcError, refresh, fetchAgentProfile } = useOathbound();

  const [dark, setDark] = useState(true);
  const [view, setView] = useState<PageView>("landing");
  const [tab, setTab] = useState<ActiveTab>("declare");
  const [inspectAddr, setInspectAddr] = useState("");

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);

  const handleLaunchApp = (targetTab: ActiveTab = "declare") => {
    setTab(targetTab);
    setView("app");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleSelectView = (next: PageView) => {
    setView(next);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleInspectAddress = (addr: string) => {
    setInspectAddr(addr);
    setTab("reputation");
    setView("app");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <MotionConfig reducedMotion="user">
      <div id="top" className="min-h-screen bg-[var(--bg)] text-[var(--ink)]">
        <Header
          view={view}
          onSelectView={handleSelectView}
          wallet={wallet}
          blockNumber={stats?.blockNumber ?? null}
          dark={dark}
          onToggleTheme={() => setDark((d) => !d)}
          onInspectAddress={handleInspectAddress}
        />

        <AnimatePresence mode="wait">
          {view === "landing" ? (
            <motion.div
              key="landing"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.28, ease: EASE }}
            >
              <LandingPage stats={stats} distinctHolders={distinctHolders} onLaunchApp={handleLaunchApp} />
            </motion.div>
          ) : (
            <motion.main
              key="app"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.28, ease: EASE }}
              className="mx-auto max-w-6xl px-4 pt-8 sm:px-6"
            >
              {/* Compact App Subheader */}
              <div className="mb-6 flex flex-col justify-between gap-4 border-b border-[var(--border)] pb-6 sm:flex-row sm:items-end">
                <div>
                  <button
                    type="button"
                    onClick={() => handleSelectView("landing")}
                    className="mb-2 inline-flex items-center gap-1.5 text-xs font-medium text-[var(--ink-muted)] hover:text-[var(--ink)] cursor-pointer"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    <span>Back to Overview</span>
                  </button>
                  <h1 className="text-2xl font-semibold tracking-tight text-[var(--ink)]">
                    Oathbound Console
                  </h1>
                  <p className="mt-1 text-sm text-[var(--ink-secondary)]">
                    Interact directly with the verified PromiseBond and AgentReputation contracts on chain 56.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2">
                    <span className="text-[var(--ink-muted)]">Promises: </span>
                    <span className="font-mono font-semibold text-[var(--ink)] tabular-nums">
                      {stats ? stats.promiseCount : "0"}
                    </span>
                  </div>
                  <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2">
                    <span className="text-[var(--ink-muted)]">Escrowed: </span>
                    <span className="font-mono font-semibold text-[var(--ink)] tabular-nums">
                      {stats ? formatAmount(stats.totalOpenStake) : "0"}
                    </span>
                  </div>
                  <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2">
                    <span className="text-[var(--ink-muted)]">Min bond: </span>
                    <span className="font-mono font-semibold text-[var(--accent)] tabular-nums">
                      {stats ? formatAmount(stats.minBond) : "0.001"}
                    </span>
                  </div>
                </div>
              </div>

              {rpcError && (
                <div className="mb-6 rounded-xl border border-[var(--danger)]/30 bg-[var(--danger-soft)] px-4 py-3 text-xs text-[var(--danger)]">
                  RPC notice: {rpcError}
                </div>
              )}

              {/* Workspace Tab Navigation with sliding spring indicator */}
              <div
                role="tablist"
                aria-label="Oathbound workspace views"
                className="mb-6 inline-flex w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1 sm:w-auto"
              >
                {(
                  [
                    { id: "declare", label: "Declare Promise" },
                    { id: "ledger", label: `Live Ledger (${stats ? stats.promiseCount : 0})` },
                    { id: "reputation", label: "Reputation Lookup" },
                  ] as const
                ).map((item) => {
                  const active = tab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setTab(item.id)}
                      className={`relative flex-1 rounded-lg px-4 py-2 text-xs font-semibold transition-colors sm:flex-initial sm:text-sm cursor-pointer ${
                        active ? "text-[var(--ink)]" : "text-[var(--ink-secondary)] hover:text-[var(--ink)]"
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="workspace-tab-pill"
                          transition={{ type: "spring", stiffness: 450, damping: 34 }}
                          className="absolute inset-0 rounded-lg bg-[var(--surface-subtle)]"
                        />
                      )}
                      <span className="relative z-10">{item.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Active Panel with smooth crossfade */}
              <AnimatePresence mode="wait">
                <motion.div
                  key={tab}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.22, ease: EASE }}
                >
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
                </motion.div>
              </AnimatePresence>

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
                    Past the deadline with no attestation, anyone may call <code className="font-mono text-[var(--ink)]">expire()</code>. Any stake burns to <code className="font-mono text-[var(--ink)]">0x...dEaD</code> with zero third-party transfers.
                  </p>
                </div>
              </section>
            </motion.main>
          )}
        </AnimatePresence>

        <ProtocolFooter />
      </div>
    </MotionConfig>
  );
}

export default App;
