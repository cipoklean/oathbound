import { useCallback, useEffect, useState } from "react";
import { createWalletClient, custom, getAddress, type Address, type WalletClient } from "viem";
import { bsc } from "viem/chains";
import { AGENT_ID_ABI, CHAIN_ID, CONTRACTS, PROMISE_BOND_ABI, publicClient } from "../lib/contracts";

interface Eip1193Provider {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
  on?: (event: string, listener: (...args: unknown[]) => void) => void;
  removeListener?: (event: string, listener: (...args: unknown[]) => void) => void;
}

function getProvider(): Eip1193Provider | undefined {
  if (typeof window === "undefined") return undefined;
  return (window as unknown as { ethereum?: Eip1193Provider }).ethereum;
}

export interface WalletState {
  address: Address | null;
  chainId: number | null;
  isWrongChain: boolean;
  hasAgentId: boolean | null;
  pendingRefund: bigint;
  connecting: boolean;
  hasProvider: boolean;
  error: string | null;
  connect: () => Promise<void>;
  disconnect: () => void;
  switchToBsc: () => Promise<boolean>;
  getWalletClient: () => WalletClient | null;
  refreshAccountState: () => Promise<void>;
}

export function useWallet(): WalletState {
  const [address, setAddress] = useState<Address | null>(null);
  const [chainId, setChainId] = useState<number | null>(null);
  const [hasAgentId, setHasAgentId] = useState<boolean | null>(null);
  const [pendingRefund, setPendingRefund] = useState<bigint>(0n);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hasProvider = Boolean(getProvider());
  const isWrongChain = Boolean(address && chainId !== null && chainId !== CHAIN_ID);

  const refreshAccountState = useCallback(async (target?: Address | null) => {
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
  }, [address]);

  useEffect(() => {
    const provider = getProvider();
    if (!provider) return;

    let mounted = true;
    (async () => {
      try {
        const [accounts, hexChain] = await Promise.all([
          provider.request({ method: "eth_accounts" }) as Promise<string[]>,
          provider.request({ method: "eth_chainId" }) as Promise<string>,
        ]);
        if (!mounted) return;
        setChainId(parseInt(hexChain, 16));
        if (accounts && accounts.length > 0) {
          const normalized = getAddress(accounts[0]);
          setAddress(normalized);
          void refreshAccountState(normalized);
        }
      } catch {
        // Ignore passive check failures
      }
    })();

    const onAccountsChanged = (accs: unknown) => {
      const list = Array.isArray(accs) ? (accs as string[]) : [];
      if (list.length === 0) {
        setAddress(null);
        setHasAgentId(null);
        setPendingRefund(0n);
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
      mounted = false;
      provider.removeListener?.("accountsChanged", onAccountsChanged);
      provider.removeListener?.("chainChanged", onChainChanged);
    };
  }, [refreshAccountState]);

  const switchToBsc = useCallback(async (): Promise<boolean> => {
    const provider = getProvider();
    if (!provider) return false;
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

  const connect = useCallback(async () => {
    const provider = getProvider();
    if (!provider) {
      setError("No browser wallet detected. Install a Web3 wallet extension to connect.");
      return;
    }
    setConnecting(true);
    setError(null);
    try {
      const accounts = (await provider.request({ method: "eth_requestAccounts" })) as string[];
      const hexChain = (await provider.request({ method: "eth_chainId" })) as string;
      const cid = parseInt(hexChain, 16);
      setChainId(cid);
      if (accounts && accounts.length > 0) {
        const normalized = getAddress(accounts[0]);
        setAddress(normalized);
        await refreshAccountState(normalized);
      }
      if (cid !== CHAIN_ID) {
        await switchToBsc();
      }
    } catch (err: unknown) {
      const msg = (err as { message?: string })?.message || "Wallet connection cancelled.";
      setError(msg.length > 120 ? `${msg.slice(0, 117)}…` : msg);
    } finally {
      setConnecting(false);
    }
  }, [refreshAccountState, switchToBsc]);

  const disconnect = useCallback(() => {
    setAddress(null);
    setHasAgentId(null);
    setPendingRefund(0n);
    setError(null);
  }, []);

  const getWalletClient = useCallback((): WalletClient | null => {
    const provider = getProvider();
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
    error,
    connect,
    disconnect,
    switchToBsc,
    getWalletClient,
    refreshAccountState,
  };
}
