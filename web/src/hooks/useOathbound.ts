import { useCallback, useEffect, useState } from "react";
import {
  AGENT_ID_ABI,
  AGENT_REPUTATION_ABI,
  CONTRACTS,
  PROMISE_BOND_ABI,
  publicClient,
  type AgentProfile,
  type OnChainPromise,
  type PromiseStatus,
  type ProtocolStats,
} from "../lib/contracts";
import type { Address } from "viem";

const STATUS_MAP: PromiseStatus[] = ["Open", "Kept", "Broken"];

export function useOathbound() {
  const [stats, setStats] = useState<ProtocolStats | null>(null);
  const [promises, setPromises] = useState<OnChainPromise[]>([]);
  const [distinctHolders, setDistinctHolders] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [rpcError, setRpcError] = useState<string | null>(null);

  const load = useCallback(async (isInitial = false) => {
    if (isInitial) setLoading(true);
    else setRefreshing(true);
    setRpcError(null);

    try {
      const [
        promiseCount,
        totalOpenStake,
        totalPendingRefunds,
        minBond,
        minDeadline,
        maxDeadline,
        block,
      ] = await Promise.all([
        publicClient.readContract({
          address: CONTRACTS.promiseBond,
          abi: PROMISE_BOND_ABI,
          functionName: "promiseCount",
        }),
        publicClient.readContract({
          address: CONTRACTS.promiseBond,
          abi: PROMISE_BOND_ABI,
          functionName: "totalOpenStake",
        }),
        publicClient.readContract({
          address: CONTRACTS.promiseBond,
          abi: PROMISE_BOND_ABI,
          functionName: "totalPendingRefunds",
        }),
        publicClient.readContract({
          address: CONTRACTS.promiseBond,
          abi: PROMISE_BOND_ABI,
          functionName: "MIN_BOND",
        }),
        publicClient.readContract({
          address: CONTRACTS.promiseBond,
          abi: PROMISE_BOND_ABI,
          functionName: "MIN_DEADLINE",
        }),
        publicClient.readContract({
          address: CONTRACTS.promiseBond,
          abi: PROMISE_BOND_ABI,
          functionName: "MAX_DEADLINE",
        }),
        publicClient.getBlock({ blockTag: "latest" }),
      ]);

      const countNum = Number(promiseCount);
      setStats({
        promiseCount: countNum,
        totalOpenStake,
        totalPendingRefunds,
        minBond,
        minDeadline,
        maxDeadline,
        blockNumber: block.number,
        blockTimestamp: block.timestamp,
      });

      if (countNum === 0) {
        setPromises([]);
        setDistinctHolders(0);
      } else {
        // Fetch most recent 100 promises newest-first
        const start = Math.max(0, countNum - 100);
        const ids = Array.from({ length: countNum - start }, (_, idx) => countNum - 1 - idx);
        const results = await Promise.all(
          ids.map((id) =>
            publicClient.readContract({
              address: CONTRACTS.promiseBond,
              abi: PROMISE_BOND_ABI,
              functionName: "getPromise",
              args: [BigInt(id)],
            }),
          ),
        );
        const mapped: OnChainPromise[] = results.map((raw, idx) => ({
          id: ids[idx],
          promiser: raw.promiser,
          counterparty: raw.counterparty,
          deadline: raw.deadline,
          statusCode: raw.status,
          status: STATUS_MAP[raw.status] ?? "Open",
          createdBlock: raw.createdBlock,
          taskHash: raw.taskHash,
          stake: raw.stake,
        }));
        const unique = new Set<string>();
        for (const p of mapped) {
          unique.add(p.promiser.toLowerCase());
          if (p.status === "Kept") unique.add(p.counterparty.toLowerCase());
        }
        setDistinctHolders(unique.size);
        setPromises(mapped);
      }
    } catch (err: unknown) {
      const msg = (err as { shortMessage?: string; message?: string })?.shortMessage ||
        (err as { message?: string })?.message ||
        "Could not reach chain 56 RPC.";
      setRpcError(msg);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load(true);
    const interval = setInterval(() => {
      void load(false);
    }, 20_000);
    return () => clearInterval(interval);
  }, [load]);

  const fetchAgentProfile = useCallback(async (addr: Address): Promise<AgentProfile> => {
    const [profile, idBal, pendingRefund] = await Promise.all([
      publicClient.readContract({
        address: CONTRACTS.agentReputation,
        abi: AGENT_REPUTATION_ABI,
        functionName: "profileOf",
        args: [addr],
      }),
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

    return {
      address: addr,
      hasAgentId: idBal > 0n,
      kept: profile[0],
      broken: profile[1],
      bondedKept: profile[2],
      uniqueCounterparties: profile[3],
      attestedCount: profile[4],
      scoreBps: profile[5],
      pendingRefund,
    };
  }, []);

  return {
    stats,
    promises,
    distinctHolders,
    loading,
    refreshing,
    rpcError,
    refresh: () => load(false),
    fetchAgentProfile,
  };
}
