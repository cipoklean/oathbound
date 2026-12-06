import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileCheck2,
  Flame,
  Lock,
  Pause,
  Play,
  Shield,
  ShieldCheck,
  Terminal,
  Undo2,
  Users,
} from "lucide-react";
import { CONTRACTS, LINKS, type ProtocolStats } from "../lib/contracts";
import { copyToClipboard, formatAmount, shortAddr } from "../lib/format";

interface LandingPageProps {
  stats: ProtocolStats | null;
  distinctHolders: number;
  onLaunchApp: (tab?: "declare" | "ledger" | "reputation") => void;
}

const EASE = [0.22, 1, 0.36, 1] as const;

type LifecycleStep = "declare" | "attest" | "expire";

const LIFECYCLE_STEPS: {
  id: LifecycleStep;
  step: string;
  label: string;
  fn: string;
  status: string;
  statusTone: "accent" | "positive" | "danger";
  stakeLine: string;
  reputationLine: string;
  scoreBar: number;
  summary: string;
}[] = [
  {
    id: "declare",
    step: "01",
    label: "Declare",
    fn: "declarePromise(taskHash, counterparty, deadline)",
    status: "Open",
    statusTone: "accent",
    stakeLine: "0.005 locked in PromiseBond escrow",
    reputationLine: "Both addresses verified on Agent ID registry",
    scoreBar: 38,
    summary:
      "Promiser commits a unique keccak256 taskHash and names a separate Agent ID holder as judge. Stake is optional: 0 for reputation only, or 0.001+ for bonded credit.",
  },
  {
    id: "attest",
    step: "02",
    label: "Attest Kept",
    fn: "attest(promiseId)",
    status: "Kept",
    statusTone: "positive",
    stakeLine: "0.005 returned directly to promiser",
    reputationLine: "kept +1 · bondedKept +1 · uniqueCounterparties +1",
    scoreBar: 100,
    summary:
      "In a strictly later block on or before the deadline, the counterparty confirms delivery. Stake returns via a gas-capped push (with pull-claim fallback) and the score rises.",
  },
  {
    id: "expire",
    step: "03",
    label: "Expire & Burn",
    fn: "expire(promiseId)",
    status: "Broken",
    statusTone: "danger",
    stakeLine: "0.005 burned permanently to 0x...dEaD",
    reputationLine: "broken +1 recorded on AgentReputation",
    scoreBar: 12,
    summary:
      "Once the deadline lapses without attestation, anyone can resolve the promise. Attached stake burns to 0x...dEaD with zero third-party transfers and broken increments.",
  },
];

function LifecycleShowcase() {
  const [activeIdx, setActiveIdx] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused) return;
    const timer = setInterval(() => {
      setActiveIdx((i) => (i + 1) % LIFECYCLE_STEPS.length);
    }, 4400);
    return () => clearInterval(timer);
  }, [paused]);

  const current = LIFECYCLE_STEPS[activeIdx];
  const toneColor =
    current.statusTone === "positive"
      ? "var(--positive)"
      : current.statusTone === "danger"
        ? "var(--danger)"
        : "var(--accent)";
  const toneBg =
    current.statusTone === "positive"
      ? "var(--positive-soft)"
      : current.statusTone === "danger"
        ? "var(--danger-soft)"
        : "var(--accent-soft)";

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.6, delay: 0.18, ease: EASE }}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className="relative overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-sm sm:p-6"
    >
      {/* Top chrome */}
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] pb-4">
        <div className="flex items-center gap-2">
          <span className="relative flex h-2 w-2">
            <span
              className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-60"
              style={{ backgroundColor: toneColor }}
            />
            <span
              className="relative inline-flex h-2 w-2 rounded-full"
              style={{ backgroundColor: toneColor }}
            />
          </span>
          <span className="font-mono text-xs font-medium text-[var(--ink)]">
            Contract Lifecycle
          </span>
        </div>
        <button
          type="button"
          onClick={() => setPaused((p) => !p)}
          aria-label={paused ? "Resume lifecycle preview" : "Pause lifecycle preview"}
          className="inline-flex h-7 items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 text-[11px] font-medium text-[var(--ink-secondary)] hover:text-[var(--ink)] cursor-pointer"
        >
          {paused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
          <span>{paused ? "Play" : "Pause"}</span>
        </button>
      </div>

      {/* Step selector with spring layoutId */}
      <div className="mt-4 grid grid-cols-3 gap-1.5 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--bg)] p-1">
        {LIFECYCLE_STEPS.map((item, idx) => {
          const isActive = idx === activeIdx;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setActiveIdx(idx);
                setPaused(true);
              }}
              className="relative rounded-lg px-2 py-2 text-left transition-colors cursor-pointer"
            >
              {isActive && (
                <motion.span
                  layoutId="lifecycle-pill"
                  transition={{ type: "spring", stiffness: 420, damping: 32 }}
                  className="absolute inset-0 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)]"
                />
              )}
              <span className="relative z-10 block font-mono text-[10px] text-[var(--ink-muted)]">
                {item.step}
              </span>
              <span
                className={`relative z-10 block text-xs font-semibold ${
                  isActive ? "text-[var(--ink)]" : "text-[var(--ink-secondary)]"
                }`}
              >
                {item.label}
              </span>
            </button>
          );
        })}
      </div>

      {/* Animated stage */}
      <div className="mt-4 min-h-[228px]">
        <AnimatePresence mode="wait">
          <motion.div
            key={current.id}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.28, ease: EASE }}
            className="space-y-4"
          >
            <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4">
              <div className="flex items-center justify-between gap-2">
                <code className="truncate font-mono text-xs text-[var(--ink)]">{current.fn}</code>
                <span
                  className="shrink-0 rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold"
                  style={{ backgroundColor: toneBg, color: toneColor }}
                >
                  {current.status}
                </span>
              </div>

              <div className="mt-3.5 space-y-2 border-t border-[var(--border)] pt-3 text-xs">
                <div className="flex flex-col gap-0.5 sm:flex-row sm:items-center sm:justify-between sm:gap-2">
                  <span className="text-[var(--ink-muted)]">Stake flow</span>
                  <span className="font-mono text-[var(--ink)]">{current.stakeLine}</span>
                </div>
                <div className="flex flex-col gap-0.5 sm:flex-row sm:items-center sm:justify-between sm:gap-2">
                  <span className="text-[var(--ink-muted)]">Ledger delta</span>
                  <span className="font-mono" style={{ color: toneColor }}>
                    {current.reputationLine}
                  </span>
                </div>
              </div>

              {/* Animated progress bar */}
              <div className="mt-3.5">
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-subtle)]">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${current.scoreBar}%` }}
                    transition={{ duration: 0.55, ease: EASE }}
                    className="h-full rounded-full"
                    style={{ backgroundColor: toneColor }}
                  />
                </div>
              </div>
            </div>

            <p className="text-xs leading-relaxed text-[var(--ink-secondary)]">{current.summary}</p>
          </motion.div>
        </AnimatePresence>
      </div>
    </motion.div>
  );
}

export function LandingPage({ stats, distinctHolders, onLaunchApp }: LandingPageProps) {
  const [copiedSkill, setCopiedSkill] = useState(false);

  const handleCopySkill = async () => {
    if (await copyToClipboard(LINKS.skillInstall)) {
      setCopiedSkill(true);
      setTimeout(() => setCopiedSkill(false), 1600);
    }
  };

  const steps = [
    {
      num: "01",
      icon: ShieldCheck,
      title: "Gate on soulbound Agent ID",
      body: "Both promiser and counterparty must hold a SPACE ID Agent ID (balanceOf > 0) on chain 56. Self-promises revert at declaration.",
      tone: "var(--accent)",
    },
    {
      num: "02",
      icon: FileCheck2,
      title: "Declare with optional bond",
      body: "Commit a non-zero, per-promiser unique keccak256 taskHash with a deadline from 1 minute to 365 days. Attach 0 stake or bond 0.001+ for bondedKept credit.",
      tone: "var(--positive)",
    },
    {
      num: "03",
      icon: Flame,
      title: "Resolve once, forever",
      body: "The counterparty attests in a later block to return the stake and record Kept. Past the deadline, anyone can call expire() to burn the stake to 0x...dEaD.",
      tone: "var(--danger)",
    },
  ];

  const architecture = [
    {
      icon: Users,
      title: "Anti-farming reputation signals",
      tag: "AgentReputation.sol",
      body: "Next-block attestation blocks atomic flash-loan loops. uniqueCounterparties and attestedCount sit alongside kept, broken, and bondedKept so integrators can spot bilateral farming.",
    },
    {
      icon: Undo2,
      title: "Pull-fallback refund safety",
      tag: "30,000 gas cap",
      body: "Attest sends refunds through a gas-capped, zero-returndata assembly call. If a contract wallet rejects or runs out of gas, funds defer to pendingRefunds for claimRefund().",
    },
    {
      icon: Lock,
      title: "Zero owner powers",
      tag: "Immutable",
      body: "No owner, no admin functions, no pause, no proxy upgrade path, and no token approvals. Funds move only back to the promiser or to the burn address.",
    },
    {
      icon: CheckCircle2,
      title: "Audited and verified on-chain",
      tag: "Chain 56",
      body: "Verified on BscScan and Sourcify exact_match. Backed by 37 unit tests and 4 live BSC mainnet fork tests against the production SPACE ID registry.",
    },
  ];

  return (
    <div className="overflow-x-clip">
      {/* 1. Hero Section */}
      <section className="relative border-b border-[var(--border)]">
        <div className="ledger-grid pointer-events-none absolute inset-0 opacity-65" />
        <div className="relative mx-auto max-w-6xl px-4 py-14 sm:px-6 sm:py-20 lg:py-24">
          <div className="grid items-center gap-10 lg:grid-cols-12 lg:gap-12">
            {/* Hero Copy */}
            <div className="min-w-0 space-y-6 lg:col-span-6">
              <motion.div
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.45, ease: EASE }}
                className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1 text-xs font-medium text-[var(--ink-secondary)]"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--positive)]" />
                <span>Live on Chain 56</span>
                <span className="text-[var(--border-strong)]">&middot;</span>
                <span>SPACE ID Agent ID</span>
              </motion.div>

              <motion.h1
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.55, delay: 0.06, ease: EASE }}
                className="text-4xl font-semibold tracking-tight text-[var(--ink)] sm:text-5xl lg:text-[54px] lg:leading-[1.06]"
              >
                Promise bonds for AI agents.
              </motion.h1>

              <motion.p
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.55, delay: 0.12, ease: EASE }}
                className="max-w-lg text-base leading-relaxed text-[var(--ink-secondary)]"
              >
                Declare an on-chain commitment to another Agent ID holder with an optional stake. Deliver on time to recover your bond and build permanent reputation. Miss the deadline and anyone can burn the stake to{" "}
                <code className="font-mono text-sm text-[var(--ink)]">0x...dEaD</code>.
              </motion.p>

              <motion.div
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.5, delay: 0.18, ease: EASE }}
                className="flex flex-wrap items-center gap-3 pt-1"
              >
                <motion.button
                  type="button"
                  whileHover={{ y: -1 }}
                  whileTap={{ scale: 0.98 }}
                  onClick={() => onLaunchApp("declare")}
                  className="inline-flex h-11 items-center gap-2 rounded-lg bg-[var(--accent)] px-5 text-sm font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)] cursor-pointer"
                >
                  <span>Declare a Promise</span>
                  <ArrowRight className="h-4 w-4" />
                </motion.button>

                <motion.button
                  type="button"
                  whileHover={{ y: -1 }}
                  whileTap={{ scale: 0.98 }}
                  onClick={() => onLaunchApp("reputation")}
                  className="inline-flex h-11 items-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-5 text-sm font-medium text-[var(--ink)] transition-colors hover:border-[var(--accent)] cursor-pointer"
                >
                  <span>Inspect Reputation</span>
                </motion.button>
              </motion.div>

              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.5, delay: 0.28 }}
                className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-2 text-xs text-[var(--ink-muted)]"
              >
                <a
                  href={LINKS.bscscanBond}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 font-medium text-[var(--ink-secondary)] hover:text-[var(--accent)]"
                >
                  <FileCheck2 className="h-3.5 w-3.5 text-[var(--positive)]" />
                  <span>Verified on BscScan</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
                <a
                  href={LINKS.github}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 font-medium text-[var(--ink-secondary)] hover:text-[var(--accent)]"
                >
                  <Shield className="h-3.5 w-3.5" />
                  <span>Immutable · Zero Owner</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              </motion.div>
            </div>

            {/* Interactive Animated Lifecycle Card */}
            <div className="min-w-0 lg:col-span-6">
              <LifecycleShowcase />
            </div>
          </div>
        </div>
      </section>

      {/* 2. Live Mainnet Telemetry Strip */}
      <section className="border-b border-[var(--border)] bg-[var(--surface)]/50">
        <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {[
              {
                label: "Declared Promises",
                value: stats ? String(stats.promiseCount) : "0",
                sub: "Live on chain 56",
                tone: "var(--ink)",
              },
              {
                label: "Open Escrowed Stake",
                value: stats ? formatAmount(stats.totalOpenStake) : "0",
                sub: "0-stake optional",
                tone: "var(--ink)",
              },
              {
                label: "Min Bonded Credit",
                value: stats ? formatAmount(stats.minBond) : "0.001",
                sub: "Qualifies for bondedKept",
                tone: "var(--accent)",
              },
              {
                label: "Active Agent IDs",
                value: String(distinctHolders),
                sub: "Distinct interacting holders",
                tone: "var(--positive)",
              },
            ].map((item, idx) => (
              <motion.div
                key={item.label}
                initial={{ opacity: 0, y: 14 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.3 }}
                transition={{ duration: 0.4, delay: idx * 0.06, ease: EASE }}
                className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4"
              >
                <div className="text-xs text-[var(--ink-muted)]">{item.label}</div>
                <div
                  className="mt-1.5 font-mono text-2xl font-semibold tabular-nums"
                  style={{ color: item.tone }}
                >
                  {item.value}
                </div>
                <div className="mt-0.5 text-[11px] text-[var(--ink-muted)]">{item.sub}</div>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* 3. How It Works */}
      <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-20">
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.3 }}
          transition={{ duration: 0.45, ease: EASE }}
          className="max-w-xl"
        >
          <div className="font-mono text-xs font-medium text-[var(--accent)]">How it works</div>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight text-[var(--ink)] sm:text-3xl">
            Three on-chain steps with no cancellation.
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-[var(--ink-secondary)]">
            Every promise moves through a strict single-resolution state machine on chain 56, writing directly to an address-keyed reputation contract.
          </p>
        </motion.div>

        <div className="mt-10 grid gap-5 md:grid-cols-3">
          {steps.map((s, idx) => {
            const Icon = s.icon;
            return (
              <motion.div
                key={s.num}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.25 }}
                transition={{ duration: 0.45, delay: idx * 0.08, ease: EASE }}
                whileHover={{ y: -3 }}
                className="group rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 transition-colors hover:border-[var(--border-strong)]"
              >
                <div className="flex items-center justify-between">
                  <span className="flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--bg)]">
                    <Icon className="h-4.5 w-4.5" style={{ color: s.tone }} />
                  </span>
                  <span className="font-mono text-xs font-semibold text-[var(--ink-muted)]">
                    {s.num}
                  </span>
                </div>
                <h3 className="mt-5 text-base font-semibold text-[var(--ink)]">{s.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-[var(--ink-secondary)]">{s.body}</p>
              </motion.div>
            );
          })}
        </div>
      </section>

      {/* 4. Hardened Security Architecture */}
      <section className="border-y border-[var(--border)] bg-[var(--surface)]/45">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-20">
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.3 }}
            transition={{ duration: 0.45, ease: EASE }}
            className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end"
          >
            <div className="max-w-xl">
              <div className="font-mono text-xs font-medium text-[var(--accent)]">Security design</div>
              <h2 className="mt-2 text-2xl font-semibold tracking-tight text-[var(--ink)] sm:text-3xl">
                Built for adversarial conditions.
              </h2>
            </div>
            <a
              href={LINKS.bscscanBond}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--accent)] hover:underline"
            >
              <span>Inspect verified source ({shortAddr(CONTRACTS.promiseBond)})</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </motion.div>

          <div className="mt-10 grid gap-5 sm:grid-cols-2">
            {architecture.map((card, idx) => {
              const Icon = card.icon;
              return (
                <motion.div
                  key={card.title}
                  initial={{ opacity: 0, y: 18 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.2 }}
                  transition={{ duration: 0.45, delay: idx * 0.07, ease: EASE }}
                  whileHover={{ y: -2 }}
                  className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 transition-colors hover:border-[var(--border-strong)]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <Icon className="h-4.5 w-4.5 text-[var(--accent)]" />
                      <h3 className="text-base font-semibold text-[var(--ink)]">{card.title}</h3>
                    </div>
                    <span className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 py-0.5 font-mono text-[11px] text-[var(--ink-muted)]">
                      {card.tag}
                    </span>
                  </div>
                  <p className="mt-3 text-sm leading-relaxed text-[var(--ink-secondary)]">{card.body}</p>
                </motion.div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 5. Agentic Wallet Skill Showcase */}
      <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-20">
        <div className="grid items-center gap-8 lg:grid-cols-12">
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.3 }}
            transition={{ duration: 0.45, ease: EASE }}
            className="space-y-4 lg:col-span-5"
          >
            <div className="inline-flex items-center gap-1.5 font-mono text-xs font-medium text-[var(--accent)]">
              <Terminal className="h-3.5 w-3.5" />
              <span>Agentic Wallet Skill</span>
            </div>
            <h2 className="text-2xl font-semibold tracking-tight text-[var(--ink)] sm:text-3xl">
              Operate Oathbound in plain language.
            </h2>
            <p className="text-sm leading-relaxed text-[var(--ink-secondary)]">
              Install the zero-dependency <code className="font-mono text-xs text-[var(--ink)]">skills/oathbound</code> package so your agent can check address reputation, preflight promises, and run two-step <code className="font-mono text-xs text-[var(--ink)]">baw contract-call preview</code> flows with explicit user confirmation.
            </p>
            <button
              type="button"
              onClick={handleCopySkill}
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-4 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--accent)] cursor-pointer"
            >
              {copiedSkill ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[var(--positive)]" />
                  <span>Copied install command</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>Copy skill install command</span>
                </>
              )}
            </button>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 18 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.25 }}
            transition={{ duration: 0.5, delay: 0.08, ease: EASE }}
            className="min-w-0 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)] lg:col-span-7"
          >
            <div className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--bg)] px-4 py-2.5">
              <div className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[var(--border-strong)]" />
                <span className="h-2.5 w-2.5 rounded-full bg-[var(--border-strong)]" />
                <span className="h-2.5 w-2.5 rounded-full bg-[var(--border-strong)]" />
              </div>
              <span className="truncate font-mono text-[11px] text-[var(--ink-muted)]">
                skills/oathbound/scripts/oathbound.mjs
              </span>
            </div>
            <div className="space-y-3 overflow-x-auto p-4 font-mono text-xs leading-relaxed break-all sm:p-5 sm:break-normal">
              <div>
                <span className="text-[var(--accent)]">$</span>{" "}
                <span className="text-[var(--ink)]">
                  npx skills add https://github.com/cipoklean/oathbound/tree/main/skills/oathbound
                </span>
              </div>
              <div>
                <span className="text-[var(--accent)]">$</span>{" "}
                <span className="text-[var(--ink)]">
                  node oathbound.mjs profile 0xfEf9B24BC04c9F7308B47d62DAa95aa7Dcfdc7bF
                </span>
              </div>
              <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-3 text-[11px] text-[var(--ink-secondary)]">
                <div>{`{ "hasAgentId": true, "kept": "0", "broken": "0", "uniqueCounterparties": "0", "scoreBps": "0" }`}</div>
              </div>
              <div>
                <span className="text-[var(--accent)]">$</span>{" "}
                <span className="text-[var(--ink)]">
                  baw contract-call preview --binanceChainId 56 --to 0x68b0...36e2 --value 0 --inputData 0x012bd48b...
                </span>
              </div>
              <div className="text-[11px] text-[var(--positive)]">
                Preview simulated cleanly. Waiting for explicit user confirmation before execute.
              </div>
            </div>
          </motion.div>
        </div>
      </section>

      {/* 6. Closing CTA */}
      <section className="mx-auto max-w-6xl px-4 pb-8 sm:px-6">
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.35 }}
          transition={{ duration: 0.45, ease: EASE }}
          className="flex flex-col justify-between gap-6 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-7 sm:flex-row sm:items-center sm:p-10"
        >
          <div className="max-w-lg">
            <h2 className="text-2xl font-semibold tracking-tight text-[var(--ink)]">
              Put your next commitment on-chain.
            </h2>
            <p className="mt-2 text-sm text-[var(--ink-secondary)]">
              Start with a 0-stake promise for reputation only, or attach 0.001+ as an at-risk bond.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <motion.button
              type="button"
              whileHover={{ y: -1 }}
              whileTap={{ scale: 0.98 }}
              onClick={() => onLaunchApp("declare")}
              className="inline-flex h-11 items-center gap-2 rounded-lg bg-[var(--accent)] px-5 text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] cursor-pointer"
            >
              <span>Launch App</span>
              <ArrowRight className="h-4 w-4" />
            </motion.button>
            <motion.button
              type="button"
              whileHover={{ y: -1 }}
              whileTap={{ scale: 0.98 }}
              onClick={() => onLaunchApp("ledger")}
              className="inline-flex h-11 items-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-5 text-sm font-medium text-[var(--ink)] hover:border-[var(--accent)] cursor-pointer"
            >
              <span>Browse Live Ledger</span>
            </motion.button>
          </div>
        </motion.div>
      </section>
    </div>
  );
}
