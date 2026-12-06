import { createPublicClient, fallback, http, decodeErrorResult, type Address, type Hex } from "viem";
import { bsc } from "viem/chains";

export const CHAIN_ID = 56;

export const CONTRACTS = {
  promiseBond: "0x68b00E4F870d85Bb559d4A8fd3F602dc4c2c36e2" as Address,
  agentReputation: "0xa0F66aEBcA195F5D38C2dED98a31C9fAfba7B200" as Address,
  agentIdRegistry: "0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F" as Address,
  burnAddress: "0x000000000000000000000000000000000000dEaD" as Address,
  maintainerCounterparty: "0xC43BAC43119bA8cd14c0613695c9628e6DCFf763" as Address,
} as const;

export const LINKS = {
  bscscanBond: `https://bscscan.com/address/${CONTRACTS.promiseBond}#code`,
  bscscanReputation: `https://bscscan.com/address/${CONTRACTS.agentReputation}#code`,
  bscscanRegistry: `https://bscscan.com/address/${CONTRACTS.agentIdRegistry}#code`,
  bscscanTx: (hash: string) => `https://bscscan.com/tx/${hash}`,
  bscscanAddress: (addr: string) => `https://bscscan.com/address/${addr}`,
  github: "https://github.com/cipoklean/oathbound",
  skillInstall: "npx skills add https://github.com/cipoklean/oathbound/tree/main/skills/oathbound",
} as const;

export const PROMISE_BOND_ABI = [
  {
    type: "function",
    name: "MIN_BOND",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "MIN_DEADLINE",
    inputs: [],
    outputs: [{ name: "", type: "uint64" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "MAX_DEADLINE",
    inputs: [],
    outputs: [{ name: "", type: "uint64" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "promiseCount",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "totalOpenStake",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "totalPendingRefunds",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "pendingRefunds",
    inputs: [{ name: "", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "usedTaskHash",
    inputs: [
      { name: "", type: "address" },
      { name: "", type: "bytes32" },
    ],
    outputs: [{ name: "", type: "bool" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "getPromise",
    inputs: [{ name: "promiseId", type: "uint256" }],
    outputs: [
      {
        name: "",
        type: "tuple",
        components: [
          { name: "promiser", type: "address" },
          { name: "deadline", type: "uint64" },
          { name: "counterparty", type: "address" },
          { name: "status", type: "uint8" },
          { name: "createdBlock", type: "uint64" },
          { name: "taskHash", type: "bytes32" },
          { name: "stake", type: "uint256" },
        ],
      },
    ],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "declarePromise",
    inputs: [
      { name: "taskHash", type: "bytes32" },
      { name: "counterparty", type: "address" },
      { name: "deadline", type: "uint64" },
    ],
    outputs: [{ name: "promiseId", type: "uint256" }],
    stateMutability: "payable",
  },
  {
    type: "function",
    name: "attest",
    inputs: [{ name: "promiseId", type: "uint256" }],
    outputs: [],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "expire",
    inputs: [{ name: "promiseId", type: "uint256" }],
    outputs: [],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "claimRefund",
    inputs: [{ name: "recipient", type: "address" }],
    outputs: [],
    stateMutability: "nonpayable",
  },
  { type: "error", name: "InvalidRegistry", inputs: [] },
  { type: "error", name: "NotAgentIdHolder", inputs: [{ name: "account", type: "address" }] },
  { type: "error", name: "CounterpartyNotAgentIdHolder", inputs: [{ name: "account", type: "address" }] },
  { type: "error", name: "SelfPromise", inputs: [] },
  { type: "error", name: "EmptyTaskHash", inputs: [] },
  { type: "error", name: "DuplicateTaskHash", inputs: [] },
  { type: "error", name: "DeadlineTooSoon", inputs: [] },
  { type: "error", name: "DeadlineTooFar", inputs: [] },
  { type: "error", name: "InvalidPromise", inputs: [{ name: "promiseId", type: "uint256" }] },
  { type: "error", name: "PromiseNotOpen", inputs: [{ name: "promiseId", type: "uint256" }] },
  { type: "error", name: "NotCounterparty", inputs: [{ name: "account", type: "address" }] },
  { type: "error", name: "SameBlockAttest", inputs: [{ name: "promiseId", type: "uint256" }] },
  { type: "error", name: "DeadlinePassed", inputs: [{ name: "promiseId", type: "uint256" }] },
  { type: "error", name: "DeadlineNotPassed", inputs: [{ name: "promiseId", type: "uint256" }] },
  { type: "error", name: "NothingToClaim", inputs: [] },
  { type: "error", name: "NoSurplus", inputs: [] },
  { type: "error", name: "TransferFailed", inputs: [] },
  { type: "error", name: "Reentrant", inputs: [] },
] as const;

export const AGENT_REPUTATION_ABI = [
  {
    type: "function",
    name: "profileOf",
    inputs: [{ name: "agent", type: "address" }],
    outputs: [
      { name: "kept_", type: "uint256" },
      { name: "broken_", type: "uint256" },
      { name: "bondedKept_", type: "uint256" },
      { name: "uniqueCounterparties_", type: "uint256" },
      { name: "attestedCount_", type: "uint256" },
      { name: "scoreBps", type: "uint256" },
    ],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "scoreOf",
    inputs: [{ name: "agent", type: "address" }],
    outputs: [
      { name: "kept_", type: "uint256" },
      { name: "broken_", type: "uint256" },
      { name: "bondedKept_", type: "uint256" },
      { name: "scoreBps", type: "uint256" },
    ],
    stateMutability: "view",
  },
] as const;

export const AGENT_ID_ABI = [
  {
    type: "function",
    name: "balanceOf",
    inputs: [{ name: "owner", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
    stateMutability: "view",
  },
] as const;

export const publicClient = createPublicClient({
  chain: bsc,
  transport: fallback([
    http("https://bsc.publicnode.com"),
    http("https://bsc-dataseed.bnbchain.org"),
    http("https://bsc-dataseed1.defibit.io"),
  ]),
});

export type PromiseStatus = "Open" | "Kept" | "Broken";

export interface OnChainPromise {
  id: number;
  promiser: Address;
  counterparty: Address;
  deadline: bigint;
  statusCode: number;
  status: PromiseStatus;
  createdBlock: bigint;
  taskHash: Hex;
  stake: bigint;
}

export interface AgentProfile {
  address: Address;
  hasAgentId: boolean;
  kept: bigint;
  broken: bigint;
  bondedKept: bigint;
  uniqueCounterparties: bigint;
  attestedCount: bigint;
  scoreBps: bigint;
  pendingRefund: bigint;
}

export interface ProtocolStats {
  promiseCount: number;
  totalOpenStake: bigint;
  totalPendingRefunds: bigint;
  minBond: bigint;
  minDeadline: bigint;
  maxDeadline: bigint;
  blockNumber: bigint;
  blockTimestamp: bigint;
}

const ERROR_MESSAGES: Record<string, string> = {
  NotAgentIdHolder: "Your wallet does not hold a SPACE ID Agent ID on chain 56.",
  CounterpartyNotAgentIdHolder: "The counterparty address does not hold a SPACE ID Agent ID.",
  SelfPromise: "Counterparty cannot be your own wallet address.",
  EmptyTaskHash: "Task commitment hash cannot be zero.",
  DuplicateTaskHash: "You already declared a promise with this exact task hash. Adjust the wording to make it unique.",
  DeadlineTooSoon: "Deadline must be at least 1 minute in the future.",
  DeadlineTooFar: "Deadline cannot be more than 365 days in the future.",
  InvalidPromise: "That promise ID does not exist.",
  PromiseNotOpen: "This promise has already been resolved.",
  NotCounterparty: "Only the named counterparty can attest this promise.",
  SameBlockAttest: "Wait for the next block (about 1 to 3 seconds) before attesting.",
  DeadlinePassed: "The deadline has already passed. Only expire() remains.",
  DeadlineNotPassed: "Deadline has not passed yet. Wait until after the deadline to expire.",
  NothingToClaim: "No deferred refund is pending for this wallet.",
  NoSurplus: "No unaccounted surplus BNB is present in the contract.",
  TransferFailed: "Native transfer failed at the recipient address.",
  Reentrant: "Reentrancy guard triggered.",
  InvalidRegistry: "Invalid Agent ID registry contract.",
};

export function decodeContractError(err: unknown): string {
  if (!err || typeof err !== "object") return "Transaction failed.";
  const e = err as { shortMessage?: string; message?: string; data?: Hex; cause?: { data?: Hex; shortMessage?: string } };
  const hexData = e.data ?? e.cause?.data;
  if (hexData && typeof hexData === "string" && hexData.startsWith("0x")) {
    try {
      const decoded = decodeErrorResult({ abi: PROMISE_BOND_ABI, data: hexData as Hex });
      if (decoded.errorName && ERROR_MESSAGES[decoded.errorName]) {
        return ERROR_MESSAGES[decoded.errorName];
      }
      return decoded.errorName;
    } catch {
      // fall through
    }
  }
  const msg = e.shortMessage || e.cause?.shortMessage || e.message || "Transaction rejected.";
  if (msg.toLowerCase().includes("user rejected") || msg.toLowerCase().includes("user denied")) {
    return "Transaction cancelled in wallet.";
  }
  for (const [key, readable] of Object.entries(ERROR_MESSAGES)) {
    if (msg.includes(key)) return readable;
  }
  return msg.length > 180 ? `${msg.slice(0, 177)}…` : msg;
}
