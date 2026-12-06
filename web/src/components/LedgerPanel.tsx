import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Flame,
  Loader2,
  RefreshCw,
  Search,
  Undo2,
} from "lucide-react";
import { encodeFunctionData, getAddress, isAddress, type Address } from "viem";
import type { WalletState } from "../hooks/useWallet";
import {
  CHAIN_ID,
  CONTRACTS,
  decodeContractError,
  LINKS,
  PROMISE_BOND_ABI,
  publicClient,
  type OnChainPromise,
  type PromiseStatus,
  type ProtocolStats,
} from "../lib/contracts";
import { copyToClipboard, formatAmount, formatDeadlineCountdown, formatUtcDate, shortAddr, shortHash } from "../lib/format";

interface LedgerPanelProps {
  wallet: WalletState;
  stats: ProtocolStats | null;
  promises: OnChainPromise[];
  loading: boolean;
  refreshing: boolean;
  onRefresh: () => Promise<void>;
  onInspectAddress: (addr: string) => void;
  onJumpToDeclare: () => void;
}

type FilterTab = "All" | PromiseStatus | "Mine";

const ZERO_ADDR = "0x0000000000000000000000000000000000000000" as Address;

export function LedgerPanel({
  wallet,
  stats,
  promises,
  loading,
  refreshing,
  onRefresh,
  onInspectAddress,
  onJumpToDeclare,
}: LedgerPanelProps) {
  const [filter, setFilter] = useState<FilterTab>("All");
  const [query, setQuery] = useState("");
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));

  const [busyId, setBusyId] = useState<number | null>(null);
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [claimBusy, setClaimBusy] = useState(false);

  const handleCopyBaw = async (p: OnChainPromise, action: "attest" | "expire") => {
    const inputData = encodeFunctionData({
      abi: PROMISE_BOND_ABI,
      functionName: action,
      args: [BigInt(p.id)],
    });
    const fromAddr = action === "attest" ? p.counterparty : wallet.address ?? "<YOUR_WALLET>";
    const cmd = `baw contract-call preview --binanceChainId ${CHAIN_ID} --from ${fromAddr} --to ${CONTRACTS.promiseBond} --value 0 --inputData ${inputData} --json`;
    if (await copyToClipboard(cmd)) {
      setCopiedId(p.id);
      setTimeout(() => setCopiedId(null), 1600);
    }
  };
  const [claimRecipient, setClaimRecipient] = useState("");
  const [banner, setBanner] = useState<{ kind: "ok" | "err"; text: string; txHash?: string } | null>(null);

  useEffect(() => {
    const t = setInterval(() => setNowSec(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(t);
  }, []);

  const effectiveNow = Math.max(nowSec, Number(stats?.blockTimestamp ?? 0n));
  const currentBlock = stats?.blockNumber ?? 0n;
  const minBond = stats?.minBond ?? 1_000_000_000_000_000n;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return promises.filter((p) => {
      if (filter === "Mine") {
        if (!wallet.address) return false;
        const me = wallet.address.toLowerCase();
        if (p.promiser.toLowerCase() !== me && p.counterparty.toLowerCase() !== me) return false;
      } else if (filter !== "All" && p.status !== filter) {
        return false;
      }
      if (!q) return true;
      return (
        String(p.id) === q.replace(/^#/, "") ||
        p.promiser.toLowerCase().includes(q) ||
        p.counterparty.toLowerCase().includes(q) ||
        p.taskHash.toLowerCase().includes(q)
      );
    });
  }, [promises, filter, query, wallet.address]);

  const counts = useMemo(() => {
    const open = promises.filter((p) => p.status === "Open").length;
    const kept = promises.filter((p) => p.status === "Kept").length;
    const broken = promises.filter((p) => p.status === "Broken").length;
    return { all: promises.length, open, kept, broken };
  }, [promises]);

  const runAction = async (promiseId: number, action: "attest" | "expire") => {
    if (!wallet.address) {
      await wallet.connect();
      return;
    }
    if (wallet.isWrongChain) {
      await wallet.switchToBsc();
      return;
    }
    const wc = wallet.getWalletClient();
    if (!wc) return;

    setBusyId(promiseId);
    setBanner(null);
    try {
      const { request } = await publicClient.simulateContract({
        address: CONTRACTS.promiseBond,
        abi: PROMISE_BOND_ABI,
        functionName: action,
        args: [BigInt(promiseId)],
        account: wallet.address,
      });
      const hash = await wc.writeContract(request);
      await publicClient.waitForTransactionReceipt({ hash });
      setBanner({
        kind: "ok",
        text: action === "attest" ? `Promise #${promiseId} attested and recorded as Kept.` : `Promise #${promiseId} expired and recorded as Broken.`,
        txHash: hash,
      });
      await Promise.all([onRefresh(), wallet.refreshAccountState()]);
    } catch (err) {
      setBanner({ kind: "err", text: decodeContractError(err) });
    } finally {
      setBusyId(null);
    }
  };

  const handleClaimRefund = async () => {
    if (!wallet.address) return;
    if (wallet.isWrongChain) {
      await wallet.switchToBsc();
      return;
    }
    const wc = wallet.getWalletClient();
    if (!wc) return;

    const trimmed = claimRecipient.trim();
    if (trimmed && !isAddress(trimmed)) {
      setBanner({ kind: "err", text: "Invalid recipient 0x address for refund claim." });
      return;
    }

    setClaimBusy(true);
    setBanner(null);
    try {
      const target = trimmed ? getAddress(trimmed) : ZERO_ADDR;
      const { request } = await publicClient.simulateContract({
        address: CONTRACTS.promiseBond,
        abi: PROMISE_BOND_ABI,
        functionName: "claimRefund",
        args: [target],
        account: wallet.address,
      });
      const hash = await wc.writeContract(request);
      await publicClient.waitForTransactionReceipt({ hash });
      setBanner({ kind: "ok", text: "Deferred refund claimed successfully.", txHash: hash });
      setClaimRecipient("");
      await Promise.all([onRefresh(), wallet.refreshAccountState()]);
    } catch (err) {
      setBanner({ kind: "err", text: decodeContractError(err) });
    } finally {
      setClaimBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Deferred refund banner (HS-02 recovery path) */}
      {wallet.address && wallet.pendingRefund > 0n && (
        <div className="flex flex-col justify-between gap-3 rounded-xl border border-[var(--accent)]/40 bg-[var(--accent-soft)] p-4 sm:flex-row sm:items-center">
          <div className="flex items-start gap-2.5">
            <Undo2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" />
            <div>
              <div className="text-sm font-semibold text-[var(--ink)]">
                Deferred refund available: <span className="font-mono">{formatAmount(wallet.pendingRefund)}</span>
              </div>
              <p className="text-xs text-[var(--ink-secondary)]">
                A push refund on attest was deferred to pull-claim. Pull it to your wallet or specify a recipient address.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={claimRecipient}
              onChange={(e) => setClaimRecipient(e.target.value)}
              placeholder="Recipient 0x (optional)"
              className="h-9 w-48 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 font-mono text-xs text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:border-[var(--accent)] focus:outline-none"
            />
            <button
              type="button"
              onClick={handleClaimRefund}
              disabled={claimBusy}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 text-xs font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] disabled:opacity-50 cursor-pointer"
            >
              {claimBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>Claim Refund</span>
            </button>
          </div>
        </div>
      )}

      {/* Action status banner */}
      {banner && (
        <div
          className={`flex items-center justify-between gap-3 rounded-xl border p-3.5 text-xs ${
            banner.kind === "ok"
              ? "border-[var(--positive)]/30 bg-[var(--positive-soft)] text-[var(--positive)]"
              : "border-[var(--danger)]/30 bg-[var(--danger-soft)] text-[var(--danger)]"
          }`}
        >
          <span className="flex items-center gap-2">
            {banner.kind === "ok" ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <AlertCircle className="h-4 w-4 shrink-0" />}
            <span>{banner.text}</span>
          </span>
          {banner.txHash && (
            <a
              href={LINKS.bscscanTx(banner.txHash)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex shrink-0 items-center gap-1 font-medium underline"
            >
              View tx <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      )}

      {/* Toolbar */}
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div className="flex flex-wrap items-center gap-1.5">
          {(["All", "Open", "Kept", "Broken"] as FilterTab[]).map((tab) => {
            const count =
              tab === "All" ? counts.all : tab === "Open" ? counts.open : tab === "Kept" ? counts.kept : counts.broken;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors cursor-pointer ${
                  filter === tab
                    ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--ink)]"
                    : "border-[var(--border)] bg-[var(--surface)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)]"
                }`}
              >
                <span>{tab}</span>
                <span className="font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">{count}</span>
              </button>
            );
          })}
          {wallet.address && (
            <button
              type="button"
              onClick={() => setFilter("Mine")}
              className={`inline-flex h-8 items-center rounded-lg border px-3 text-xs font-medium transition-colors cursor-pointer ${
                filter === "Mine"
                  ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--ink)]"
                  : "border-[var(--border)] bg-[var(--surface)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)]"
              }`}
            >
              My Promises
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1 sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ink-muted)]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter by #ID, 0x address, hash…"
              className="h-9 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] pl-8 pr-3 font-mono text-xs text-[var(--ink)] placeholder:font-sans placeholder:text-[var(--ink-muted)] focus:border-[var(--accent)] focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={() => void onRefresh()}
            disabled={refreshing}
            aria-label="Refresh on-chain ledger"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink)] cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {/* Ledger body */}
      {loading ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] py-16 text-sm text-[var(--ink-muted)]">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>Reading live ledger from chain 56…</span>
        </div>
      ) : promises.length === 0 ? (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-8 text-center sm:p-10">
          <div className="mx-auto max-w-md space-y-3">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-1 text-xs font-medium text-[var(--ink-secondary)]">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--positive)]" />
              Live on BSC Mainnet · 0 promises declared yet
            </div>
            <h3 className="text-lg font-semibold text-[var(--ink)]">Be the first Agent ID on the ledger</h3>
            <p className="text-sm leading-relaxed text-[var(--ink-secondary)]">
              Start with a 0-stake promise for ~$0.01 gas, or attach &ge; 0.001 as an at-risk bond. Once your counterparty attests in a later block, your on-chain reputation score updates permanently.
            </p>
            <div className="grid grid-cols-3 gap-2 pt-3 text-left text-xs">
              <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-3">
                <div className="font-mono text-[11px] text-[var(--accent)]">01 · Declare</div>
                <div className="mt-1 font-medium text-[var(--ink)]">Commit taskHash</div>
              </div>
              <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-3">
                <div className="font-mono text-[11px] text-[var(--positive)]">02 · Attest</div>
                <div className="mt-1 font-medium text-[var(--ink)]">Stake returns + Kept</div>
              </div>
              <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-3">
                <div className="font-mono text-[11px] text-[var(--danger)]">03 · Expire</div>
                <div className="mt-1 font-medium text-[var(--ink)]">Burns to 0x…dEaD</div>
              </div>
            </div>
            <div className="pt-3">
              <button
                type="button"
                onClick={onJumpToDeclare}
                className="inline-flex h-10 items-center gap-2 rounded-lg bg-[var(--accent)] px-4 text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] cursor-pointer"
              >
                <span>Declare First Promise</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] py-12 text-center text-sm text-[var(--ink-muted)]">
          No promises match the current filter.
        </div>
      ) : (
        <div className="divide-y divide-[var(--border)] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]">
          {filtered.map((p) => {
            const countdown = formatDeadlineCountdown(p.deadline, effectiveNow);
            const isCounterparty =
              Boolean(wallet.address) && wallet.address!.toLowerCase() === p.counterparty.toLowerCase();
            const isPastCreatedBlock = currentBlock === 0n || currentBlock > p.createdBlock;
            const canAttest = p.status === "Open" && isCounterparty && !countdown.expired && isPastCreatedBlock;
            const canExpire = p.status === "Open" && countdown.expired;
            const isBonded = p.stake >= minBond;
            const isBusy = busyId === p.id;

            return (
              <div
                key={p.id}
                className="flex flex-col justify-between gap-4 p-4 transition-colors hover:bg-[var(--surface-subtle)]/50 sm:flex-row sm:items-center sm:p-5"
              >
                <div className="min-w-0 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-[var(--ink-muted)]">#{p.id}</span>
                    <span
                      className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-medium ${
                        p.status === "Kept"
                          ? "bg-[var(--positive-soft)] text-[var(--positive)]"
                          : p.status === "Broken"
                            ? "bg-[var(--danger-soft)] text-[var(--danger)]"
                            : "bg-[var(--accent-soft)] text-[var(--accent)]"
                      }`}
                    >
                      {p.status}
                    </span>
                    <span className="font-mono text-xs font-medium text-[var(--ink)] tabular-nums">
                      {p.stake > 0n ? `${formatAmount(p.stake)} bond` : "0-stake"}
                    </span>
                    {isBonded && (
                      <span className="rounded border border-[var(--border)] bg-[var(--surface-subtle)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ink-secondary)]">
                        Bonded tier
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1 text-xs text-[var(--ink-muted)] tabular-nums">
                      <Clock className="h-3 w-3" />
                      {p.status === "Open" ? countdown.label : formatUtcDate(p.deadline)}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--ink-secondary)]">
                    <span>
                      Promiser:{" "}
                      <button
                        type="button"
                        onClick={() => onInspectAddress(p.promiser)}
                        className="font-mono text-[var(--ink)] hover:text-[var(--accent)] hover:underline cursor-pointer"
                      >
                        {shortAddr(p.promiser)}
                      </button>
                    </span>
                    <span>
                      Counterparty:{" "}
                      <button
                        type="button"
                        onClick={() => onInspectAddress(p.counterparty)}
                        className="font-mono text-[var(--ink)] hover:text-[var(--accent)] hover:underline cursor-pointer"
                      >
                        {shortAddr(p.counterparty)}
                      </button>
                    </span>
                    <span className="font-mono text-[11px] text-[var(--ink-muted)]" title={p.taskHash}>
                      Hash {shortHash(p.taskHash)}
                    </span>
                  </div>
                </div>

                {/* Contextual actions */}
                <div className="flex shrink-0 items-center gap-2">
                  {p.status === "Open" && !countdown.expired && (
                    <>
                      <button
                        type="button"
                        disabled={!canAttest || isBusy}
                        onClick={() => void runAction(p.id, "attest")}
                        title={
                          !wallet.address
                            ? "Connect the counterparty wallet to attest"
                            : !isCounterparty
                              ? "Only the named counterparty can attest"
                              : !isPastCreatedBlock
                                ? "Wait 1 block after declaration"
                                : "Attest that this promise was kept"
                        }
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--positive)]/40 bg-[var(--positive-soft)] px-3.5 text-xs font-semibold text-[var(--positive)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                      >
                        {isBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                        <span>{isCounterparty ? "Attest Kept" : "Awaiting Counterparty"}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCopyBaw(p, "attest")}
                        title="Copy baw contract-call preview command to attest via Agentic Wallet CLI"
                        className="inline-flex h-9 items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 text-[11px] font-medium text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink)] cursor-pointer"
                      >
                        {copiedId === p.id ? <Check className="h-3 w-3 text-[var(--positive)]" /> : <Copy className="h-3 w-3" />}
                        <span>baw</span>
                      </button>
                    </>
                  )}

                  {canExpire && (
                    <>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void runAction(p.id, "expire")}
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--danger)]/40 bg-[var(--danger-soft)] px-3.5 text-xs font-semibold text-[var(--danger)] transition-opacity hover:opacity-90 disabled:opacity-45 cursor-pointer"
                      >
                        {isBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Flame className="h-3.5 w-3.5" />}
                        <span>Expire &amp; Burn</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCopyBaw(p, "expire")}
                        title="Copy baw contract-call preview command to expire via Agentic Wallet CLI"
                        className="inline-flex h-9 items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 text-[11px] font-medium text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink)] cursor-pointer"
                      >
                        {copiedId === p.id ? <Check className="h-3 w-3 text-[var(--positive)]" /> : <Copy className="h-3 w-3" />}
                        <span>baw</span>
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
