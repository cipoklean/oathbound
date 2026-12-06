import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Flame,
  Hash,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Wallet,
} from "lucide-react";
import { encodeFunctionData, getAddress, isAddress, keccak256, parseEther, stringToHex, type Address, type Hex } from "viem";
import type { WalletState } from "../hooks/useWallet";
import {
  AGENT_ID_ABI,
  CHAIN_ID,
  CONTRACTS,
  decodeContractError,
  LINKS,
  PROMISE_BOND_ABI,
  publicClient,
  type ProtocolStats,
} from "../lib/contracts";
import { copyToClipboard, formatAmount, formatUtcDate, shortAddr, shortHash } from "../lib/format";

interface DeclarePanelProps {
  wallet: WalletState;
  stats: ProtocolStats | null;
  onSuccess: () => Promise<void>;
  onJumpToLedger: () => void;
}

const DEADLINE_PRESETS = [
  { id: "15m", label: "15m", seconds: 15 * 60 },
  { id: "1h", label: "1h", seconds: 60 * 60 },
  { id: "24h", label: "24h", seconds: 24 * 3600 },
  { id: "7d", label: "7d", seconds: 7 * 24 * 3600 },
  { id: "30d", label: "30d", seconds: 30 * 24 * 3600 },
] as const;

const STAKE_PRESETS = [
  { id: "0", label: "0", sub: "Reputation only" },
  { id: "0.001", label: "0.001", sub: "Min bonded" },
  { id: "0.01", label: "0.01", sub: "Bonded" },
] as const;

const SAMPLE_PROMISES = [
  "Ship milestone deliverables before deadline",
  "Deliver code review feedback within 24 hours",
  "Publish verified benchmark report on schedule",
];

const ZERO_BYTES32 = ("0x" + "00".repeat(32)) as Hex;

export function DeclarePanel({ wallet, stats, onSuccess, onJumpToLedger }: DeclarePanelProps) {
  const [counterpartyInput, setCounterpartyInput] = useState("");
  const [rawHashMode, setRawHashMode] = useState(false);
  const [taskInput, setTaskInput] = useState("");
  const [deadlinePreset, setDeadlinePreset] = useState<string>("24h");
  const [customHours, setCustomHours] = useState("48");
  const [stakePreset, setStakePreset] = useState<string>("0");
  const [customStake, setCustomStake] = useState("0.005");

  const [cpCheck, setCpCheck] = useState<"idle" | "checking" | "valid" | "no_id" | "self" | "invalid">("idle");
  const [hashUsed, setHashUsed] = useState<boolean>(false);

  const [txStage, setTxStage] = useState<"idle" | "simulating" | "signing" | "pending" | "confirmed" | "error">("idle");
  const [txHash, setTxHash] = useState<string | null>(null);
  const [txError, setTxError] = useState<string | null>(null);
  const [showCli, setShowCli] = useState(false);
  const [copiedCli, setCopiedCli] = useState(false);

  const minBond = stats?.minBond ?? 1_000_000_000_000_000n;
  const minDeadlineSec = Number(stats?.minDeadline ?? 60n);
  const maxDeadlineSec = Number(stats?.maxDeadline ?? 31_536_000n);

  const normalizedCounterparty: Address | null = useMemo(() => {
    const trimmed = counterpartyInput.trim();
    if (!trimmed) return null;
    try {
      return isAddress(trimmed) ? getAddress(trimmed) : null;
    } catch {
      return null;
    }
  }, [counterpartyInput]);

  // Live counterparty Agent ID check
  useEffect(() => {
    const trimmed = counterpartyInput.trim();
    if (!trimmed) {
      setCpCheck("idle");
      return;
    }
    if (!normalizedCounterparty) {
      setCpCheck("invalid");
      return;
    }
    if (wallet.address && normalizedCounterparty.toLowerCase() === wallet.address.toLowerCase()) {
      setCpCheck("self");
      return;
    }

    let cancelled = false;
    setCpCheck("checking");
    const timer = setTimeout(async () => {
      try {
        const bal = await publicClient.readContract({
          address: CONTRACTS.agentIdRegistry,
          abi: AGENT_ID_ABI,
          functionName: "balanceOf",
          args: [normalizedCounterparty],
        });
        if (!cancelled) setCpCheck(bal > 0n ? "valid" : "no_id");
      } catch {
        if (!cancelled) setCpCheck("idle");
      }
    }, 220);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [counterpartyInput, normalizedCounterparty, wallet.address]);

  // Compute taskHash
  const { taskHash, taskError } = useMemo<{ taskHash: Hex | null; taskError: string | null }>(() => {
    const trimmed = taskInput.trim();
    if (!trimmed) return { taskHash: null, taskError: null };
    if (rawHashMode) {
      if (!/^0x[0-9a-fA-F]{64}$/.test(trimmed)) {
        return { taskHash: null, taskError: "Enter a 0x-prefixed 32-byte hex hash (66 characters)." };
      }
      if (trimmed.toLowerCase() === ZERO_BYTES32) {
        return { taskHash: null, taskError: "Task hash cannot be all zeros." };
      }
      return { taskHash: trimmed.toLowerCase() as Hex, taskError: null };
    }
    const h = keccak256(stringToHex(trimmed));
    return { taskHash: h, taskError: null };
  }, [taskInput, rawHashMode]);

  // Live usedTaskHash check
  useEffect(() => {
    if (!wallet.address || !taskHash) {
      setHashUsed(false);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const used = await publicClient.readContract({
          address: CONTRACTS.promiseBond,
          abi: PROMISE_BOND_ABI,
          functionName: "usedTaskHash",
          args: [wallet.address!, taskHash],
        });
        if (!cancelled) setHashUsed(used);
      } catch {
        if (!cancelled) setHashUsed(false);
      }
    }, 220);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [wallet.address, taskHash]);

  // Compute deadline
  const { deadlineSec, deadlineError } = useMemo(() => {
    const baseNow = Math.max(Math.floor(Date.now() / 1000), Number(stats?.blockTimestamp ?? 0n));
    let offsetSec = 24 * 3600;
    if (deadlinePreset === "custom") {
      const hrs = Number(customHours);
      if (!Number.isFinite(hrs) || hrs <= 0) {
        return { deadlineSec: 0n, deadlineError: "Enter a positive number of hours." };
      }
      offsetSec = Math.round(hrs * 3600);
    } else {
      const found = DEADLINE_PRESETS.find((p) => p.id === deadlinePreset);
      offsetSec = found ? found.seconds : 24 * 3600;
    }
    if (offsetSec < minDeadlineSec + 60) {
      return { deadlineSec: 0n, deadlineError: "Minimum deadline is 2 minutes (0.04 hours) to allow wallet signing." };
    }
    if (offsetSec > maxDeadlineSec) {
      return { deadlineSec: 0n, deadlineError: "Maximum deadline is 365 days (8,760 hours)." };
    }
    return { deadlineSec: BigInt(baseNow + offsetSec), deadlineError: null };
  }, [deadlinePreset, customHours, stats?.blockTimestamp, minDeadlineSec, maxDeadlineSec]);

  // Compute stake
  const { stakeWei, stakeError } = useMemo(() => {
    const raw = stakePreset === "custom" ? customStake.trim() : stakePreset;
    if (!raw) return { stakeWei: 0n, stakeError: "Enter a stake amount (0 is allowed)." };
    if (!/^\d+(\.\d{0,18})?$/.test(raw)) {
      return { stakeWei: 0n, stakeError: "Enter a valid non-negative number." };
    }
    try {
      return { stakeWei: parseEther(raw), stakeError: null };
    } catch {
      return { stakeWei: 0n, stakeError: "Invalid stake amount." };
    }
  }, [stakePreset, customStake]);

  const countsAsBonded = stakeWei >= minBond;

  const bawCommand = useMemo(() => {
    if (!normalizedCounterparty || !taskHash || taskError || deadlineSec === 0n || deadlineError || stakeError) {
      return null;
    }
    const inputData = encodeFunctionData({
      abi: PROMISE_BOND_ABI,
      functionName: "declarePromise",
      args: [taskHash, normalizedCounterparty, deadlineSec],
    });
    const fromAddr = wallet.address ?? "<YOUR_AGENT_ID_WALLET>";
    return `baw contract-call preview --binanceChainId ${CHAIN_ID} --from ${fromAddr} --to ${CONTRACTS.promiseBond} --value ${stakeWei.toString()} --inputData ${inputData} --json`;
  }, [normalizedCounterparty, taskHash, taskError, deadlineSec, deadlineError, stakeError, stakeWei, wallet.address]);

  const handleCopyCli = async () => {
    if (!bawCommand) return;
    if (await copyToClipboard(bawCommand)) {
      setCopiedCli(true);
      setTimeout(() => setCopiedCli(false), 1600);
    }
  };

  const canSubmit =
    Boolean(wallet.address) &&
    !wallet.isWrongChain &&
    wallet.hasAgentId === true &&
    cpCheck === "valid" &&
    Boolean(normalizedCounterparty) &&
    Boolean(taskHash) &&
    !taskError &&
    !hashUsed &&
    deadlineSec > 0n &&
    !deadlineError &&
    !stakeError &&
    txStage !== "simulating" &&
    txStage !== "signing" &&
    txStage !== "pending";

  const computeFreshDeadline = () => {
    const baseNow = Math.max(Math.floor(Date.now() / 1000), Number(stats?.blockTimestamp ?? 0n));
    if (deadlinePreset === "custom") {
      const hrs = Number(customHours);
      if (!Number.isFinite(hrs) || hrs <= 0) return 0n;
      const offsetSec = Math.round(hrs * 3600);
      if (offsetSec < minDeadlineSec + 60 || offsetSec > maxDeadlineSec) return 0n;
      return BigInt(baseNow + offsetSec);
    }
    const found = DEADLINE_PRESETS.find((p) => p.id === deadlinePreset);
    return BigInt(baseNow + (found ? found.seconds : 24 * 3600));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit || !wallet.address || !normalizedCounterparty || !taskHash) return;

    const freshDeadline = computeFreshDeadline();
    if (freshDeadline === 0n) {
      setTxError("Deadline is out of the valid range (at least 2 minutes and at most 365 days).");
      setTxStage("error");
      return;
    }

    const wc = wallet.getWalletClient();
    if (!wc) {
      setTxError("Wallet client unavailable. Reconnect your browser wallet.");
      setTxStage("error");
      return;
    }

    setTxError(null);
    setTxHash(null);
    setTxStage("simulating");

    try {
      const { request } = await publicClient.simulateContract({
        address: CONTRACTS.promiseBond,
        abi: PROMISE_BOND_ABI,
        functionName: "declarePromise",
        args: [taskHash, normalizedCounterparty, freshDeadline],
        value: stakeWei,
        account: wallet.address,
      });

      setTxStage("signing");
      const hash = await wc.writeContract(request);
      setTxHash(hash);
      setTxStage("pending");

      await publicClient.waitForTransactionReceipt({ hash });
      setTxStage("confirmed");
      setTaskInput("");
      await Promise.all([onSuccess(), wallet.refreshAccountState()]);
    } catch (err) {
      setTxError(decodeContractError(err));
      setTxStage("error");
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      {/* Left: Form */}
      <form
        onSubmit={handleSubmit}
        className="space-y-6 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6 lg:col-span-7"
      >
        <div>
          <h2 className="text-base font-semibold text-[var(--ink)]">Declare an on-chain promise</h2>
          <p className="mt-1 text-sm text-[var(--ink-secondary)]">
            Commit to a task hash, name an Agent ID counterparty to judge it, and attach an optional bond.
          </p>
        </div>

        {/* Counterparty */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-1">
            <label htmlFor="counterparty-input" className="text-xs font-medium text-[var(--ink)]">
              Counterparty wallet address
            </label>
            <span className="text-[11px] text-[var(--ink-muted)]">0x address · holds Agent ID</span>
          </div>
          <input
            id="counterparty-input"
            type="text"
            spellCheck={false}
            autoComplete="off"
            value={counterpartyInput}
            onChange={(e) => setCounterpartyInput(e.target.value)}
            placeholder="0x..."
            className="h-11 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3.5 font-mono text-sm text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:border-[var(--accent)] focus:outline-none"
          />

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setCounterpartyInput(CONTRACTS.maintainerCounterparty)}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-1 text-[11px] font-medium text-[var(--ink-secondary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--ink)] cursor-pointer"
            >
              <ShieldCheck className="h-3 w-3 text-[var(--positive)]" />
              <span>Use Maintainer Agent ID ({shortAddr(CONTRACTS.maintainerCounterparty)})</span>
            </button>
          </div>

          {cpCheck === "checking" && (
            <p className="flex items-center gap-1.5 text-xs text-[var(--ink-muted)]">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Checking Agent ID on chain 56…
            </p>
          )}
          {cpCheck === "valid" && (
            <p className="flex items-center gap-1.5 text-xs text-[var(--positive)]">
              <ShieldCheck className="h-3.5 w-3.5" />
              Valid Agent ID holder. Eligible to attest this promise.
            </p>
          )}
          {cpCheck === "no_id" && (
            <p className="flex items-center gap-1.5 text-xs text-[var(--danger)]">
              <AlertCircle className="h-3.5 w-3.5" />
              This address holds no SPACE ID Agent ID (balanceOf == 0). Transaction will revert.
            </p>
          )}
          {cpCheck === "self" && (
            <p className="flex items-center gap-1.5 text-xs text-[var(--danger)]">
              <AlertCircle className="h-3.5 w-3.5" />
              Self-promises are blocked. Name a different Agent ID holder as counterparty.
            </p>
          )}
          {cpCheck === "invalid" && (
            <p className="flex items-center gap-1.5 text-xs text-[var(--danger)]">
              <AlertCircle className="h-3.5 w-3.5" />
              Enter a valid 42-character 0x EVM address (name lookup is disabled by design).
            </p>
          )}
        </div>

        {/* Task Commitment */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="task-input" className="text-xs font-medium text-[var(--ink)]">
              {rawHashMode ? "Task commitment (bytes32)" : "Promise description"}
            </label>
            <button
              type="button"
              onClick={() => {
                setRawHashMode((v) => !v);
                setTaskInput("");
              }}
              className="text-xs font-medium text-[var(--accent)] hover:underline cursor-pointer"
            >
              {rawHashMode ? "Use plain text" : "Enter raw bytes32 hash"}
            </button>
          </div>

          {rawHashMode ? (
            <input
              id="task-input"
              type="text"
              spellCheck={false}
              value={taskInput}
              onChange={(e) => setTaskInput(e.target.value)}
              placeholder="0x0000… (32-byte keccak256 hash)"
              className="h-11 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3.5 font-mono text-sm text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:border-[var(--accent)] focus:outline-none"
            />
          ) : (
            <>
              <textarea
                id="task-input"
                rows={3}
                value={taskInput}
                onChange={(e) => setTaskInput(e.target.value)}
                placeholder="Describe what you commit to deliver. Hashed locally via keccak256 before sending on-chain."
                className="w-full resize-none rounded-lg border border-[var(--border)] bg-[var(--bg)] p-3.5 text-sm text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:border-[var(--accent)] focus:outline-none"
              />
              <div className="flex flex-wrap gap-1.5">
                {SAMPLE_PROMISES.map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    onClick={() => setTaskInput(sample)}
                    className="rounded-md border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-1 text-[11px] text-[var(--ink-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--ink)] cursor-pointer"
                  >
                    {sample}
                  </button>
                ))}
              </div>
            </>
          )}

          {taskHash && !taskError && (
            <div className="flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 text-xs">
              <Hash className="h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)]" />
              <span className="truncate font-mono text-[var(--ink-secondary)]">{taskHash}</span>
            </div>
          )}
          {taskError && (
            <p className="flex items-center gap-1.5 text-xs text-[var(--danger)]">
              <AlertCircle className="h-3.5 w-3.5" />
              {taskError}
            </p>
          )}
          {hashUsed && (
            <p className="flex items-center gap-1.5 text-xs text-[var(--danger)]">
              <AlertCircle className="h-3.5 w-3.5" />
              You already declared a promise with this exact task hash. Change the text slightly to make it unique.
            </p>
          )}
        </div>

        {/* Deadline */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--ink)]">Resolution deadline</span>
            <span className="text-[11px] text-[var(--ink-muted)]">1 min to 365 days</span>
          </div>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
            {DEADLINE_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setDeadlinePreset(p.id)}
                className={`h-9 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                  deadlinePreset === p.id
                    ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--ink)]"
                    : "border-[var(--border)] bg-[var(--bg)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)]"
                }`}
              >
                {p.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setDeadlinePreset("custom")}
              className={`h-9 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                deadlinePreset === "custom"
                  ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--ink)]"
                  : "border-[var(--border)] bg-[var(--bg)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)]"
              }`}
            >
              Custom
            </button>
          </div>
          {deadlinePreset === "custom" && (
            <div className="flex items-center gap-2 pt-1">
              <input
                type="number"
                min="0.02"
                max="8760"
                step="any"
                value={customHours}
                onChange={(e) => setCustomHours(e.target.value)}
                aria-label="Custom deadline in hours"
                className="h-10 w-36 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 font-mono text-sm text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none"
              />
              <span className="text-xs text-[var(--ink-secondary)]">hours from now</span>
            </div>
          )}
          {deadlineError && (
            <p className="flex items-center gap-1.5 text-xs text-[var(--danger)]">
              <AlertCircle className="h-3.5 w-3.5" />
              {deadlineError}
            </p>
          )}
        </div>

        {/* Optional Bond Stake */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--ink)]">Optional bond stake (native)</span>
            <span className="text-[11px] text-[var(--ink-muted)]">
              &ge; {formatAmount(minBond)} credits bondedKept
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {STAKE_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setStakePreset(p.id)}
                className={`rounded-lg border px-3 py-2 text-left transition-colors cursor-pointer ${
                  stakePreset === p.id
                    ? "border-[var(--accent)] bg-[var(--accent-soft)]"
                    : "border-[var(--border)] bg-[var(--bg)] hover:border-[var(--border-strong)]"
                }`}
              >
                <div className="font-mono text-sm font-semibold text-[var(--ink)]">{p.label}</div>
                <div className="text-[11px] text-[var(--ink-muted)]">{p.sub}</div>
              </button>
            ))}
            <button
              type="button"
              onClick={() => setStakePreset("custom")}
              className={`rounded-lg border px-3 py-2 text-left transition-colors cursor-pointer ${
                stakePreset === "custom"
                  ? "border-[var(--accent)] bg-[var(--accent-soft)]"
                  : "border-[var(--border)] bg-[var(--bg)] hover:border-[var(--border-strong)]"
              }`}
            >
              <div className="text-sm font-semibold text-[var(--ink)]">Custom</div>
              <div className="text-[11px] text-[var(--ink-muted)]">Any amount</div>
            </button>
          </div>
          {stakePreset === "custom" && (
            <div className="flex items-center gap-2 pt-1">
              <input
                type="text"
                inputMode="decimal"
                value={customStake}
                onChange={(e) => setCustomStake(e.target.value)}
                aria-label="Custom bond amount"
                placeholder="0.005"
                className="h-10 w-44 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 font-mono text-sm text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none"
              />
              <span className="text-xs text-[var(--ink-secondary)]">native gas token</span>
            </div>
          )}
          {stakeError && (
            <p className="flex items-center gap-1.5 text-xs text-[var(--danger)]">
              <AlertCircle className="h-3.5 w-3.5" />
              {stakeError}
            </p>
          )}
        </div>
      </form>

      {/* Right: Live Commitment Receipt & Action */}
      <div className="flex flex-col justify-between rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6 lg:col-span-5">
        <div className="space-y-5">
          <div className="flex items-center justify-between border-b border-[var(--border)] pb-4">
            <div>
              <div className="text-xs font-medium text-[var(--ink-muted)]">Transaction preview</div>
              <h3 className="mt-0.5 text-base font-semibold text-[var(--ink)]">Commitment Receipt</h3>
            </div>
            <span className="rounded-md border border-[var(--border)] bg-[var(--surface-subtle)] px-2 py-1 font-mono text-[11px] text-[var(--ink-secondary)]">
              declarePromise
            </span>
          </div>

          <dl className="space-y-3 text-sm">
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--ink-muted)]">Promiser</dt>
              <dd className="font-mono text-xs text-[var(--ink)]">
                {wallet.address ? shortAddr(wallet.address) : "Not connected"}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--ink-muted)]">Counterparty</dt>
              <dd className="font-mono text-xs text-[var(--ink)]">
                {normalizedCounterparty ? shortAddr(normalizedCounterparty) : "Not set"}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--ink-muted)]">Task hash</dt>
              <dd className="font-mono text-xs text-[var(--ink)]">
                {taskHash ? shortHash(taskHash) : "Not set"}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--ink-muted)]">Deadline</dt>
              <dd className="font-mono text-xs text-[var(--ink)] tabular-nums">
                {deadlineSec > 0n ? formatUtcDate(deadlineSec) : "Not set"}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2 border-t border-[var(--border)] pt-3">
              <dt className="text-[var(--ink-muted)]">Attached bond</dt>
              <dd className="flex items-center gap-2">
                <span className="font-mono text-sm font-semibold text-[var(--ink)] tabular-nums">
                  {formatAmount(stakeWei)}
                </span>
                <span
                  className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${
                    countsAsBonded
                      ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                      : "bg-[var(--surface-subtle)] text-[var(--ink-muted)]"
                  }`}
                >
                  {countsAsBonded ? "Bonded tier" : stakeWei > 0n ? "Below min bond" : "Rep only"}
                </span>
              </dd>
            </div>
          </dl>

          {/* At-risk bond disclosure */}
          <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] p-3.5 text-xs leading-relaxed text-[var(--ink-secondary)]">
            <div className="flex items-center gap-1.5 font-medium text-[var(--ink)]">
              <Flame className="h-3.5 w-3.5 text-[var(--accent)]" />
              <span>Bond at risk: no cancellation</span>
            </div>
            <p className="mt-1">
              Once declared, a promise resolves once: your counterparty attests on or before the deadline (stake returns to you), or anyone calls <code className="text-[var(--ink)]">expire()</code> after the deadline (stake burns to <code className="text-[var(--ink)]">0x…dEaD</code> and records broken).
            </p>
          </div>

          {/* Wallet Agent ID gate warning */}
          {wallet.address && wallet.hasAgentId === false && (
            <div className="flex items-start gap-2 rounded-lg border border-[var(--danger)]/30 bg-[var(--danger-soft)] p-3 text-xs text-[var(--danger)]">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                Your connected wallet does not hold a SPACE ID Agent ID on chain 56. Claim an Agent ID before declaring promises.
              </div>
            </div>
          )}

          {/* Tx feedback */}
          {txStage === "error" && txError && (
            <div className="flex items-start gap-2 rounded-lg border border-[var(--danger)]/30 bg-[var(--danger-soft)] p-3 text-xs text-[var(--danger)]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{txError}</span>
            </div>
          )}

          {(txStage === "pending" || txStage === "confirmed") && txHash && (
            <div className="rounded-lg border border-[var(--positive)]/30 bg-[var(--positive-soft)] p-3 text-xs text-[var(--positive)]">
              <div className="flex items-center justify-between gap-2 font-medium">
                <span className="flex items-center gap-1.5">
                  {txStage === "pending" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  )}
                  {txStage === "pending" ? "Confirming on chain 56…" : "Promise declared on-chain"}
                </span>
                <a
                  href={LINKS.bscscanTx(txHash)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 underline"
                >
                  Tx <ExternalLink className="h-3 w-3" />
                </a>
              </div>
              {txStage === "confirmed" && (
                <button
                  type="button"
                  onClick={onJumpToLedger}
                  className="mt-2 inline-flex items-center gap-1 font-medium text-[var(--ink)] underline cursor-pointer"
                >
                  View in live ledger <ArrowRight className="h-3 w-3" />
                </button>
              )}
            </div>
          )}
        </div>

        {/* Submit CTA */}
        <div className="mt-6 space-y-3 pt-4">
          {!wallet.address ? (
            <button
              type="button"
              onClick={() => void wallet.connect()}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-4 text-sm font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)] cursor-pointer"
            >
              <Wallet className="h-4 w-4" />
              <span>Connect Wallet to Declare</span>
            </button>
          ) : wallet.isWrongChain ? (
            <button
              type="button"
              onClick={wallet.switchToBsc}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-4 text-sm font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)] cursor-pointer"
            >
              <span>Switch to Chain 56</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleSubmit}
              disabled={!canSubmit}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-4 text-sm font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
            >
              {(txStage === "simulating" || txStage === "signing" || txStage === "pending") && (
                <Loader2 className="h-4 w-4 animate-spin" />
              )}
              <span>
                {txStage === "simulating"
                  ? "Simulating…"
                  : txStage === "signing"
                    ? "Confirm in wallet…"
                    : txStage === "pending"
                      ? "Waiting for block…"
                      : stakeWei > 0n
                        ? `Declare Bonded Promise (${formatAmount(stakeWei)})`
                        : "Declare 0-Stake Promise"}
              </span>
            </button>
          )}

          {/* Agentic Wallet CLI (baw) two-step preview fallback */}
          <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-3">
            <button
              type="button"
              onClick={() => setShowCli((s) => !s)}
              className="flex w-full items-center justify-between text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink)] cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5">
                <Terminal className="h-3.5 w-3.5 text-[var(--accent)]" />
                <span>Using Agentic Wallet CLI (baw)?</span>
              </span>
              <span className="text-[11px] text-[var(--ink-muted)]">{showCli ? "Hide" : "Show command"}</span>
            </button>

            {showCli && (
              <div className="mt-2.5 space-y-2 border-t border-[var(--border)] pt-2.5">
                {bawCommand ? (
                  <>
                    <pre className="max-h-24 overflow-x-auto whitespace-pre-wrap break-all rounded-md border border-[var(--border)] bg-[var(--surface)] p-2 font-mono text-[11px] text-[var(--ink-secondary)]">
                      {bawCommand}
                    </pre>
                    <button
                      type="button"
                      onClick={handleCopyCli}
                      className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 text-[11px] font-medium text-[var(--ink)] hover:border-[var(--accent)] cursor-pointer"
                    >
                      {copiedCli ? (
                        <>
                          <Check className="h-3 w-3 text-[var(--positive)]" />
                          <span>Copied baw preview command</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          <span>Copy baw preview command</span>
                        </>
                      )}
                    </button>
                  </>
                ) : (
                  <p className="text-[11px] text-[var(--ink-muted)]">
                    Fill in a valid counterparty address and promise description to generate the exact baw contract-call preview command.
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
