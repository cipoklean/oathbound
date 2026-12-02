import { formatEther } from "viem";

export function shortAddr(addr: string, start = 6, end = 4): string {
  if (!addr || addr.length < start + end + 2) return addr;
  return `${addr.slice(0, start)}…${addr.slice(-end)}`;
}

export function shortHash(hash: string): string {
  if (!hash || hash.length < 18) return hash;
  return `${hash.slice(0, 10)}…${hash.slice(-8)}`;
}

export function formatAmount(wei: bigint, maxDecimals = 4): string {
  if (wei === 0n) return "0";
  const raw = formatEther(wei);
  const [whole, frac = ""] = raw.split(".");
  if (!frac) return whole;
  const trimmed = frac.slice(0, maxDecimals).replace(/0+$/, "");
  if (!trimmed) {
    return whole === "0" ? "<0.0001" : whole;
  }
  return `${whole}.${trimmed}`;
}

export function formatBps(bps: bigint): string {
  return `${(Number(bps) / 100).toFixed(1)}%`;
}

export function formatDeadlineCountdown(deadlineSec: bigint, nowSec: number): {
  label: string;
  expired: boolean;
} {
  const diff = Number(deadlineSec) - nowSec;
  if (diff <= 0) {
    const ago = Math.abs(diff);
    return { label: `Lapsed ${formatDuration(ago)} ago`, expired: true };
  }
  return { label: `${formatDuration(diff)} left`, expired: false };
}

export function formatDuration(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const mins = Math.floor(seconds / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hrs < 48) return remMins > 0 ? `${hrs}h ${remMins}m` : `${hrs}h`;
  const days = Math.floor(hrs / 24);
  const remHrs = hrs % 24;
  return remHrs > 0 ? `${days}d ${remHrs}h` : `${days}d`;
}

export function formatUtcDate(unixSec: bigint): string {
  const d = new Date(Number(unixSec) * 1000);
  return d.toISOString().replace("T", " ").slice(0, 16) + " UTC";
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
