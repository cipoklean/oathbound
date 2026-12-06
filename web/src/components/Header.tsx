import { useState } from "react";
import { motion } from "framer-motion";
import { AlertTriangle, Check, Copy, LogOut, Moon, ShieldCheck, Sun, Wallet } from "lucide-react";
import type { WalletState } from "../hooks/useWallet";
import { copyToClipboard, shortAddr } from "../lib/format";

export type PageView = "landing" | "app";

interface HeaderProps {
  view: PageView;
  onSelectView: (view: PageView) => void;
  wallet: WalletState;
  blockNumber: bigint | null;
  dark: boolean;
  onToggleTheme: () => void;
  onInspectAddress: (addr: string) => void;
}

export function Header({
  view,
  onSelectView,
  wallet,
  blockNumber,
  dark,
  onToggleTheme,
  onInspectAddress,
}: HeaderProps) {
  const [copied, setCopied] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);

  const handleCopy = async () => {
    if (!wallet.address) return;
    if (await copyToClipboard(wallet.address)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    }
  };

  const handleConnectClick = () => {
    if (wallet.wallets.length > 1) {
      setPickerOpen((o) => !o);
    } else {
      void wallet.connect();
    }
  };

  return (
    <header className="sticky top-0 z-30 border-b border-[var(--border)] bg-[var(--bg)]/90 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-3 sm:gap-3 sm:px-6">
        {/* Left: Brand + View Switcher */}
        <div className="flex min-w-0 items-center gap-2 sm:gap-5">
          <button
            type="button"
            onClick={() => onSelectView("landing")}
            className="flex shrink-0 items-center gap-2 focus:outline-none cursor-pointer"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--surface)]">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <circle cx="12" cy="12" r="8.5" stroke="var(--accent)" strokeWidth="2.2" />
                <circle cx="12" cy="12" r="2.6" fill="var(--ink)" />
              </svg>
            </span>
            <span className="hidden text-[15px] font-semibold tracking-tight text-[var(--ink)] sm:inline">
              Oathbound
            </span>
          </button>

          <nav
            aria-label="Primary view"
            className="flex shrink-0 items-center rounded-lg border border-[var(--border)] bg-[var(--surface)] p-0.5"
          >
            {(
              [
                { id: "landing", label: "Overview" },
                { id: "app", label: "App" },
              ] as const
            ).map((item) => {
              const active = view === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectView(item.id)}
                  className={`relative rounded-md px-2.5 py-1 text-xs font-medium transition-colors sm:px-3 cursor-pointer ${
                    active ? "text-[var(--ink)]" : "text-[var(--ink-secondary)] hover:text-[var(--ink)]"
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="nav-view-pill"
                      transition={{ type: "spring", stiffness: 460, damping: 34 }}
                      className="absolute inset-0 rounded-md bg-[var(--surface-subtle)]"
                    />
                  )}
                  <span className="relative z-10">{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="hidden items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs text-[var(--ink-secondary)] md:flex">
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--positive)]" />
            <span className="font-medium">Chain 56</span>
            {blockNumber !== null && (
              <span className="font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
                #{blockNumber.toLocaleString()}
              </span>
            )}
          </div>
        </div>

        {/* Right controls */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--ink-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--ink)] cursor-pointer"
          >
            {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          {!wallet.address ? (
            <div className="relative">
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                onClick={handleConnectClick}
                disabled={wallet.connecting}
                className="inline-flex h-9 items-center gap-2 rounded-lg bg-[var(--accent)] px-3.5 text-sm font-medium text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-60 cursor-pointer"
              >
                <Wallet className="h-4 w-4" />
                <span className="hidden sm:inline">{wallet.connecting ? "Connecting…" : "Connect Wallet"}</span>
                <span className="sm:hidden">{wallet.connecting ? "…" : "Connect"}</span>
              </motion.button>

              {pickerOpen && wallet.wallets.length > 1 && (
                <div className="absolute right-0 mt-2 w-60 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1.5 shadow-lg">
                  <div className="px-2.5 py-1.5 text-[11px] font-medium text-[var(--ink-muted)]">
                    Select browser wallet
                  </div>
                  {wallet.wallets.map((w) => (
                    <button
                      key={w.id}
                      type="button"
                      onClick={() => {
                        setPickerOpen(false);
                        void wallet.connect(w.id);
                      }}
                      className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[var(--ink)] transition-colors hover:bg-[var(--surface-subtle)] cursor-pointer"
                    >
                      {w.icon ? (
                        <img src={w.icon} alt="" className="h-4 w-4 rounded" />
                      ) : (
                        <Wallet className="h-4 w-4 text-[var(--accent)]" />
                      )}
                      <span className="truncate">{w.name}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-1.5">
              {wallet.isWrongChain && (
                <button
                  type="button"
                  onClick={wallet.switchToBsc}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--danger)]/40 bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger)] transition-opacity hover:opacity-90 cursor-pointer"
                >
                  <AlertTriangle className="h-3.5 w-3.5" />
                  <span>Switch to Chain 56</span>
                </button>
              )}

              <div className="flex h-9 items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] pl-2.5 pr-1.5">
                {wallet.hasAgentId === true && (
                  <span
                    title="Holds SPACE ID Agent ID on chain 56"
                    className="hidden items-center gap-1 rounded-md bg-[var(--positive-soft)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--positive)] lg:inline-flex"
                  >
                    <ShieldCheck className="h-3 w-3" />
                    Agent ID
                  </span>
                )}
                {wallet.hasAgentId === false && (
                  <span
                    title="No Agent ID found on chain 56"
                    className="hidden items-center gap-1 rounded-md bg-[var(--surface-subtle)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--ink-muted)] lg:inline-flex"
                  >
                    No Agent ID
                  </span>
                )}

                <button
                  type="button"
                  onClick={() => onInspectAddress(wallet.address!)}
                  className="font-mono text-xs font-medium text-[var(--ink)] hover:text-[var(--accent)] cursor-pointer"
                  title="Inspect your reputation profile"
                >
                  {shortAddr(wallet.address)}
                </button>

                <button
                  type="button"
                  onClick={handleCopy}
                  aria-label="Copy wallet address"
                  className="flex h-6 w-6 items-center justify-center rounded text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)] cursor-pointer"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-[var(--positive)]" /> : <Copy className="h-3.5 w-3.5" />}
                </button>

                <button
                  type="button"
                  onClick={wallet.disconnect}
                  aria-label="Disconnect wallet"
                  className="flex h-6 w-6 items-center justify-center rounded text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--danger)] cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {wallet.error && (
        <div className="border-t border-[var(--danger)]/20 bg-[var(--danger-soft)] px-4 py-2 text-center text-xs text-[var(--danger)]">
          {wallet.error}
        </div>
      )}
    </header>
  );
}
