import { useCallback, useEffect, useRef, useState } from "react";
import { createWalletClient, custom, getAddress, type Address, type WalletClient } from "viem";
import { bsc } from "viem/chains";
import { AGENT_ID_ABI, CHAIN_ID, CONTRACTS, PROMISE_BOND_ABI, publicClient } from "../lib/contracts";

export interface Eip1193Provider {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
  on?: (event: string, listener: (...args: unknown[]) => void) => void;
  removeListener?: (event: string, listener: (...args: unknown[]) => void) => void;
  isMetaMask?: boolean;
  isBinance?: boolean;
}

export interface DetectedWallet {
  id: string;
  name: string;
  icon?: string;
  provider: Eip1193Provider;
}

interface Eip6963AnnounceDetail {
  info: {
    uuid: string;
    name: string;
    icon?: string;
    rdns?: string;
  };
  provider: Eip1193Provider;
}

function getFallbackProviders(): DetectedWallet[] {
  if (typeof window === "undefined") return [];
  const win = window as unknown as {
    ethereum?: Eip1193Provider;
    binancew3w?: { ethereum?: Eip1193Provider };
  };
  const found: DetectedWallet[] = [];
  if (win.binancew3w?.ethereum) {
    found.push({
      id: "injected-binancew3w",
      name: "Binance Web3 Wallet",
      provider: win.binancew3w.ethereum,
    });
  }
  if (win.ethereum && win.ethereum !== win.binancew3w?.ethereum) {
    found.push({
      id: "injected-ethereum",
      name: win.ethereum.isBinance
        ? "Binance Wallet"
        : win.ethereum.isMetaMask
          ? "MetaMask"
          : "Browser Wallet",
      provider: win.ethereum,
    });
  }
  return found;
}

export interface WalletState {
  address: Address | null;
  chainId: number | null;
  isWrongChain: boolean;
  hasAgentId: boolean | null;
  pendingRefund: bigint;
  connecting: boolean;
  hasProvider: boolean;
  wallets: DetectedWallet[];
  activeWalletName: string | null;
  error: string | null;
  connect: (walletId?: string) => Promise<void>;
  disconnect: () => void;
  switchToBsc: () => Promise<boolean>;
  getWalletClient: () => WalletClient | null;
  refreshAccountState: () => Promise<void>;
}

export function useWallet(): WalletState {
  const [wallets, setWallets] = useState<DetectedWallet[]>(() => getFallbackProviders());
  const [activeWalletName, setActiveWalletName] = useState<string | null>(null);
  const activeProviderRef = useRef<Eip1193Provider | null>(null);

  const [address, setAddress] = useState<Address | null>(null);
  const [chainId, setChainId] = useState<number | null>(null);
  const [hasAgentId, setHasAgentId] = useState<boolean | null>(null);
  const [pendingRefund, setPendingRefund] = useState<bigint>(0n);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hasProvider = wallets.length > 0;
  const isWrongChain = Boolean(address && chainId !== null && chainId !== CHAIN_ID);

  // EIP-6963 multi-wallet discovery + legacy injected fallbacks
  useEffect(() => {
    if (typeof window === "undefined") return;
    const byProvider = new Map<Eip1193Provider, DetectedWallet>();
    for (const w of getFallbackProviders()) {
      byProvider.set(w.provider, w);
    }

    const syncList = () => {
      const list = Array.from(byProvider.values());
      // Prioritize Binance Wallet first when present for Agent ID holders
      list.sort((a, b) => {
        const aBin = a.name.toLowerCase().includes("binance") ? 0 : 1;
        const bBin = b.name.toLowerCase().includes("binance") ? 0 : 1;
        return aBin - bBin;
      });
      setWallets(list);
    };

    const onAnnounce = (event: Event) => {
      const detail = (event as CustomEvent<Eip6963AnnounceDetail>).detail;
      if (!detail?.provider || !detail?.info?.name) return;
      byProvider.set(detail.provider, {
        id: detail.info.rdns || detail.info.uuid,
        name: detail.info.name,
        icon: detail.info.icon,
        provider: detail.provider,
      });
      syncList();
    };

    window.addEventListener("eip6963:announceProvider", onAnnounce);
    window.dispatchEvent(new Event("eip6963:requestProvider"));
    syncList();

    return () => {
      window.removeEventListener("eip6963:announceProvider", onAnnounce);
    };
  }, []);

  const refreshAccountState = useCallback(
    async (target?: Address | null) => {
      const addr = target ?? address;
      if (!addr) {
        setHasAgentId(null);
        setPendingRefund(0n);
        return;
      }
      try {
        const [idBal, refund] = await Promise.all([
          publicClient.readContract({
            address: CONTRACTS.agentIdRegistry,
            abi: AGENT_ID_ABI,
            functionName: "balanceOf",
            args: [addr],
          }),
          publicClient.readContract({
            address: CONTRACTS.promiseBond,
            abi: PROMISE_BOND_ABI,
            functionName: "pendingRefunds",
            args: [addr],
          }),
        ]);
        setHasAgentId(idBal > 0n);
        setPendingRefund(refund);
      } catch {
        // Keep prior state on transient RPC error
      }
    },
    [address],
  );

  // Passive account restore from primary detected provider
  useEffect(() => {
    if (address || wallets.length === 0) return;
    let mounted = true;
    const primary = wallets[0];

    (async () => {
      try {
        const [accounts, hexChain] = await Promise.all([
          primary.provider.request({ method: "eth_accounts" }) as Promise<string[]>,
          primary.provider.request({ method: "eth_chainId" }) as Promise<string>,
        ]);
        if (!mounted) return;
        if (accounts && accounts.length > 0) {
          activeProviderRef.current = primary.provider;
          setActiveWalletName(primary.name);
          setChainId(parseInt(hexChain, 16));
          const normalized = getAddress(accounts[0]);
          setAddress(normalized);
          void refreshAccountState(normalized);
        }
      } catch {
        // Ignore passive restore errors
      }
    })();

    return () => {
      mounted = false;
    };
  }, [wallets, address, refreshAccountState]);

  // Listen to accountsChanged / chainChanged on the active provider
  useEffect(() => {
    const provider = activeProviderRef.current;
    if (!provider) return;

    const onAccountsChanged = (accs: unknown) => {
      const list = Array.isArray(accs) ? (accs as string[]) : [];
      if (list.length === 0) {
        setAddress(null);
        setHasAgentId(null);
        setPendingRefund(0n);
        setActiveWalletName(null);
        activeProviderRef.current = null;
      } else {
        const normalized = getAddress(list[0]);
        setAddress(normalized);
        void refreshAccountState(normalized);
      }
    };

    const onChainChanged = (hex: unknown) => {
      if (typeof hex === "string") setChainId(parseInt(hex, 16));
    };

    provider.on?.("accountsChanged", onAccountsChanged);
    provider.on?.("chainChanged", onChainChanged);

    return () => {
      provider.removeListener?.("accountsChanged", onAccountsChanged);
      provider.removeListener?.("chainChanged", onChainChanged);
    };
  }, [address, refreshAccountState]);

  const switchToBscWith = useCallback(async (provider: Eip1193Provider): Promise<boolean> => {
    try {
      await provider.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: "0x38" }],
      });
      setChainId(CHAIN_ID);
      return true;
    } catch (err: unknown) {
      const code = (err as { code?: number })?.code;
      if (code === 4902) {
        try {
          await provider.request({
            method: "wallet_addEthereumChain",
            params: [
              {
                chainId: "0x38",
                chainName: "BNB Smart Chain",
                nativeCurrency: { name: "BNB", symbol: "BNB", decimals: 18 },
                rpcUrls: ["https://bsc-dataseed.bnbchain.org", "https://bsc.publicnode.com"],
                blockExplorerUrls: ["https://bscscan.com"],
              },
            ],
          });
          setChainId(CHAIN_ID);
          return true;
        } catch {
          return false;
        }
      }
      return false;
    }
  }, []);

  const switchToBsc = useCallback(async (): Promise<boolean> => {
    const provider = activeProviderRef.current ?? wallets[0]?.provider;
    if (!provider) return false;
    return switchToBscWith(provider);
  }, [wallets, switchToBscWith]);

  const connect = useCallback(
    async (walletId?: string) => {
      const chosen = walletId ? wallets.find((w) => w.id === walletId) : wallets[0];
      if (!chosen) {
        setError("No browser wallet detected. Install a Web3 wallet extension or use the Agentic Wallet CLI command below.");
        return;
      }
      setConnecting(true);
      setError(null);
      try {
        const accounts = (await chosen.provider.request({ method: "eth_requestAccounts" })) as string[];
        const hexChain = (await chosen.provider.request({ method: "eth_chainId" })) as string;
        const cid = parseInt(hexChain, 16);
        activeProviderRef.current = chosen.provider;
        setActiveWalletName(chosen.name);
        setChainId(cid);
        if (accounts && accounts.length > 0) {
          const normalized = getAddress(accounts[0]);
          setAddress(normalized);
          await refreshAccountState(normalized);
        }
        if (cid !== CHAIN_ID) {
          await switchToBscWith(chosen.provider);
        }
      } catch (err: unknown) {
        const msg = (err as { message?: string })?.message || "Wallet connection cancelled.";
        setError(msg.length > 120 ? `${msg.slice(0, 117)}…` : msg);
      } finally {
        setConnecting(false);
      }
    },
    [wallets, refreshAccountState, switchToBscWith],
  );

  const disconnect = useCallback(() => {
    setAddress(null);
    setHasAgentId(null);
    setPendingRefund(0n);
    setActiveWalletName(null);
    activeProviderRef.current = null;
    setError(null);
  }, []);

  const getWalletClient = useCallback((): WalletClient | null => {
    const provider = activeProviderRef.current;
    if (!provider || !address) return null;
    return createWalletClient({
      account: address,
      chain: bsc,
      transport: custom(provider),
    });
  }, [address]);

  return {
    address,
    chainId,
    isWrongChain,
    hasAgentId,
    pendingRefund,
    connecting,
    hasProvider,
    wallets,
    activeWalletName,
    error,
    connect,
    disconnect,
    switchToBsc,
    getWalletClient,
    refreshAccountState,
  };
}
