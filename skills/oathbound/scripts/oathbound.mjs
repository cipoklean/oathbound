#!/usr/bin/env node
/**
 * Oathbound — read-only RPC queries & unsigned calldata builder for Agentic Wallet (`baw`).
 * Zero external dependencies (Node >= 18). Never reads keys, never signs, never broadcasts.
 */

const CONFIG = {
  chainId: 56,
  rpcUrl: process.env.OATHBOUND_RPC_URL || "https://bsc.publicnode.com",
  promiseBond: "0x68b00E4F870d85Bb559d4A8fd3F602dc4c2c36e2",
  agentReputation: "0xa0F66aEBcA195F5D38C2dED98a31C9fAfba7B200",
  agentIdRegistry: "0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F",
  minBondWei: 1_000_000_000_000_000n, // 0.001 native token
  minDeadlineSec: 60n,
  maxDeadlineSec: 365n * 86400n,
};

const SEL = {
  declarePromise: "0x012bd48b", // declarePromise(bytes32,address,uint64)
  attest: "0x4af6ffc2", // attest(uint256)
  expire: "0xbf81bf43", // expire(uint256)
  claimRefund: "0xbffa55d5", // claimRefund(address)
  getPromise: "0xf7208593", // getPromise(uint256)
  promiseCount: "0x22261431", // promiseCount()
  totalOpenStake: "0x87add331", // totalOpenStake()
  totalPendingRefunds: "0x2177b1db", // totalPendingRefunds()
  pendingRefunds: "0xb613b114", // pendingRefunds(address)
  usedTaskHash: "0x25e758e7", // usedTaskHash(address,bytes32)
  minBond: "0xe0de0fee", // MIN_BOND()
  minDeadline: "0x85ae341d", // MIN_DEADLINE()
  maxDeadline: "0x6f0e530f", // MAX_DEADLINE()
  profileOf: "0x2f8eb9cb", // profileOf(address)
  scoreOf: "0x133af456", // scoreOf(address)
  balanceOf: "0x70a08231", // balanceOf(address)
};

const STATUS_NAMES = ["Open", "Kept", "Broken"];
const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";
const ZERO_BYTES32 = "0x" + "00".repeat(32);

// ---- Pure-JS Keccak-256 (Ethereum / Solidity padding 0x01, NOT NIST SHA3) ----

const KECCAK_RC = [
  0x0000000000000001n, 0x0000000000008082n, 0x800000000000808an, 0x8000000080008000n,
  0x000000000000808bn, 0x0000000080000001n, 0x8000000080008081n, 0x8000000000008009n,
  0x000000000000008an, 0x0000000000000088n, 0x0000000080008009n, 0x000000008000000an,
  0x000000008000808bn, 0x800000000000008bn, 0x8000000000008089n, 0x8000000000008003n,
  0x8000000000008002n, 0x8000000000000080n, 0x000000000000800an, 0x800000008000000an,
  0x8000000080008081n, 0x8000000000008080n, 0x0000000080000001n, 0x8000000080008008n,
];
const KECCAK_ROTC = [
  1, 3, 6, 10, 15, 21, 28, 36, 45, 55, 2, 14,
  27, 41, 56, 8, 25, 43, 62, 18, 39, 61, 20, 44,
];
const KECCAK_PILN = [
  10, 7, 11, 17, 18, 3, 5, 16, 8, 21, 24, 4,
  15, 23, 19, 13, 12, 2, 20, 14, 22, 9, 6, 1,
];
const MASK64 = 0xffffffffffffffffn;

function rotl64(x, n) {
  const s = BigInt(n);
  return ((x << s) | (x >> (64n - s))) & MASK64;
}

function keccakF1600(st) {
  const bc = new Array(5);
  for (let r = 0; r < 24; r++) {
    for (let i = 0; i < 5; i++) {
      bc[i] = st[i] ^ st[i + 5] ^ st[i + 10] ^ st[i + 15] ^ st[i + 20];
    }
    for (let i = 0; i < 5; i++) {
      const t = bc[(i + 4) % 5] ^ rotl64(bc[(i + 1) % 5], 1);
      for (let j = 0; j < 25; j += 5) st[j + i] ^= t;
    }
    let t = st[1];
    for (let i = 0; i < 24; i++) {
      const j = KECCAK_PILN[i];
      bc[0] = st[j];
      st[j] = rotl64(t, KECCAK_ROTC[i]);
      t = bc[0];
    }
    for (let j = 0; j < 25; j += 5) {
      for (let i = 0; i < 5; i++) bc[i] = st[j + i];
      for (let i = 0; i < 5; i++) {
        st[j + i] ^= (~bc[(i + 1) % 5] & bc[(i + 2) % 5]) & MASK64;
      }
    }
    st[0] ^= KECCAK_RC[r];
  }
}

function keccak256Utf8(text) {
  const input = new TextEncoder().encode(text);
  const rate = 136; // (1600 - 512) / 8
  const st = new Array(25).fill(0n);
  const padLen = rate - (input.length % rate);
  const padded = new Uint8Array(input.length + padLen);
  padded.set(input);
  padded[input.length] ^= 0x01;
  padded[padded.length - 1] ^= 0x80;

  for (let off = 0; off < padded.length; off += rate) {
    for (let i = 0; i < rate / 8; i++) {
      let lane = 0n;
      for (let b = 0; b < 8; b++) {
        lane |= BigInt(padded[off + i * 8 + b]) << BigInt(b * 8);
      }
      st[i] ^= lane;
    }
    keccakF1600(st);
  }

  let hex = "0x";
  for (let i = 0; i < 4; i++) {
    let lane = st[i];
    for (let b = 0; b < 8; b++) {
      hex += Number((lane >> BigInt(b * 8)) & 0xffn)
        .toString(16)
        .padStart(2, "0");
    }
  }
  return hex;
}

// ---- ABI encoding / decoding helpers ----

function assertAddress(val, label) {
  if (typeof val !== "string" || !/^0x[0-9a-fA-F]{40}$/.test(val)) {
    throw new Error(`Invalid ${label} address: ${val} (must be a 0x-prefixed 20-byte hex address; name lookup is not supported)`);
  }
  return val.toLowerCase();
}

function pad32Hex(hexNoPrefix) {
  if (hexNoPrefix.length > 64) throw new Error(`Value exceeds 32 bytes: 0x${hexNoPrefix}`);
  return hexNoPrefix.padStart(64, "0");
}

function encAddress(addr) {
  return pad32Hex(assertAddress(addr, "address").slice(2));
}

function encUint(val) {
  const n = BigInt(val);
  if (n < 0n) throw new Error(`Negative uint not allowed: ${val}`);
  return pad32Hex(n.toString(16));
}

function encBytes32(hex) {
  if (typeof hex !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(hex)) {
    throw new Error(`Invalid bytes32 hex: ${hex}`);
  }
  return hex.slice(2).toLowerCase();
}

function wordAt(hexData, index) {
  const body = hexData.startsWith("0x") ? hexData.slice(2) : hexData;
  const start = index * 64;
  if (body.length < start + 64) throw new Error(`Short ABI return data at word ${index}`);
  return body.slice(start, start + 64);
}

function decUint(hexData, index = 0) {
  return BigInt("0x" + wordAt(hexData, index));
}

function decAddress(hexData, index = 0) {
  return "0x" + wordAt(hexData, index).slice(24);
}

function decBytes32(hexData, index = 0) {
  return "0x" + wordAt(hexData, index);
}

function parseEtherToWei(str) {
  const s = String(str ?? "0").trim();
  if (!/^\d+(\.\d+)?$/.test(s)) throw new Error(`Invalid stake amount: ${s}`);
  const [whole, frac = ""] = s.split(".");
  if (frac.length > 18) throw new Error(`Stake has more than 18 decimal places: ${s}`);
  const fracPadded = frac.padEnd(18, "0");
  return BigInt(whole) * 10n ** 18n + BigInt(fracPadded);
}

function formatWei(wei) {
  const w = BigInt(wei);
  const whole = w / 10n ** 18n;
  const frac = (w % 10n ** 18n).toString().padStart(18, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : `${whole}`;
}

function parseDeadline(spec, nowSec) {
  const s = String(spec).trim();
  if (/^\d+$/.test(s)) return BigInt(s);
  const m = s.match(/^(\d+)([smhd])$/i);
  if (!m) {
    throw new Error(`Invalid deadline "${spec}". Use Unix seconds (e.g. 1796500000) or relative duration (e.g. 10m, 24h, 7d).`);
  }
  const qty = BigInt(m[1]);
  const mult = { s: 1n, m: 60n, h: 3600n, d: 86400n }[m[2].toLowerCase()];
  return nowSec + qty * mult;
}

// ---- JSON-RPC ----

let rpcId = 1;
async function rpc(method, params = []) {
  const res = await fetch(CONFIG.rpcUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: rpcId++, method, params }),
  });
  if (!res.ok) throw new Error(`RPC HTTP ${res.status} from ${CONFIG.rpcUrl}`);
  const json = await res.json();
  if (json.error) throw new Error(`RPC error: ${json.error.message || JSON.stringify(json.error)}`);
  return json.result;
}

async function ethCall(to, data) {
  return rpc("eth_call", [{ to, data }, "latest"]);
}

async function getLatestBlock() {
  const blk = await rpc("eth_getBlockByNumber", ["latest", false]);
  return {
    number: BigInt(blk.number),
    timestamp: BigInt(blk.timestamp),
  };
}

// ---- Contract readers ----

async function readAgentIdBalance(addr) {
  const res = await ethCall(CONFIG.agentIdRegistry, SEL.balanceOf + encAddress(addr));
  return decUint(res, 0);
}

async function readUsedTaskHash(promiser, taskHash) {
  const res = await ethCall(CONFIG.promiseBond, SEL.usedTaskHash + encAddress(promiser) + encBytes32(taskHash));
  return decUint(res, 0) !== 0n;
}

async function readPendingRefunds(addr) {
  const res = await ethCall(CONFIG.promiseBond, SEL.pendingRefunds + encAddress(addr));
  return decUint(res, 0);
}

async function readPromise(promiseId) {
  const id = BigInt(promiseId);
  const count = decUint(await ethCall(CONFIG.promiseBond, SEL.promiseCount), 0);
  if (id < 0n || id >= count) {
    const rangeHint = count === 0n ? "no promises declared yet" : `valid IDs: 0..${count - 1n}`;
    throw new Error(`InvalidPromise(${id}): only ${count} promise(s) exist (${rangeHint})`);
  }
  const res = await ethCall(CONFIG.promiseBond, SEL.getPromise + encUint(id));
  const statusIdx = Number(decUint(res, 3));
  return {
    promiseId: id.toString(),
    promiser: decAddress(res, 0),
    deadline: decUint(res, 1),
    counterparty: decAddress(res, 2),
    statusCode: statusIdx,
    status: STATUS_NAMES[statusIdx] ?? `Unknown(${statusIdx})`,
    createdBlock: decUint(res, 4),
    taskHash: decBytes32(res, 5),
    stakeWei: decUint(res, 6),
  };
}

// ---- CLI arg parser ----

function parseFlags(args) {
  const out = { _: [] };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = args[i + 1];
      if (next === undefined || next.startsWith("--")) {
        out[key] = true;
      } else {
        out[key] = next;
        i++;
      }
    } else {
      out._.push(a);
    }
  }
  return out;
}

function buildBawPreview(from, to, valueWei, inputData) {
  return `baw contract-call preview --binanceChainId ${CONFIG.chainId} --from ${from} --to ${to} --value ${valueWei.toString()} --inputData ${inputData} --json`;
}

// ---- Subcommands ----

async function cmdCheckId(args) {
  const addr = assertAddress(args._[0] || args.address, "wallet");
  const bal = await readAgentIdBalance(addr);
  return {
    address: addr,
    registry: CONFIG.agentIdRegistry,
    hasAgentId: bal > 0n,
    balance: bal.toString(),
  };
}

async function cmdProfile(args) {
  const addr = assertAddress(args._[0] || args.address, "agent");
  const [profHex, idBal, pending] = await Promise.all([
    ethCall(CONFIG.agentReputation, SEL.profileOf + encAddress(addr)),
    readAgentIdBalance(addr),
    readPendingRefunds(addr),
  ]);
  const kept = decUint(profHex, 0);
  const broken = decUint(profHex, 1);
  const bondedKept = decUint(profHex, 2);
  const uniqueCounterparties = decUint(profHex, 3);
  const attestedCount = decUint(profHex, 4);
  const scoreBps = decUint(profHex, 5);
  return {
    address: addr,
    contracts: { promiseBond: CONFIG.promiseBond, agentReputation: CONFIG.agentReputation },
    hasAgentId: idBal > 0n,
    kept: kept.toString(),
    broken: broken.toString(),
    bondedKept: bondedKept.toString(),
    uniqueCounterparties: uniqueCounterparties.toString(),
    attestedCount: attestedCount.toString(),
    scoreBps: scoreBps.toString(),
    scorePercent: `${(Number(scoreBps) / 100).toFixed(2)}%`,
    pendingRefundWei: pending.toString(),
    pendingRefundNative: formatWei(pending),
  };
}

async function cmdPromise(args) {
  const idStr = args._[0] ?? args.id;
  if (idStr === undefined) throw new Error("Usage: promise <promiseId>");
  const [p, blk] = await Promise.all([readPromise(idStr), getLatestBlock()]);
  const isOpen = p.status === "Open";
  return {
    promiseId: p.promiseId,
    promiser: p.promiser,
    counterparty: p.counterparty,
    status: p.status,
    taskHash: p.taskHash,
    stakeWei: p.stakeWei.toString(),
    stakeNative: formatWei(p.stakeWei),
    countsAsBonded: p.stakeWei >= CONFIG.minBondWei,
    deadline: p.deadline.toString(),
    deadlineIso: new Date(Number(p.deadline) * 1000).toISOString(),
    createdBlock: p.createdBlock.toString(),
    currentBlock: blk.number.toString(),
    currentTimestamp: blk.timestamp.toString(),
    canAttestNow: isOpen && blk.number > p.createdBlock && blk.timestamp <= p.deadline,
    canExpireNow: isOpen && blk.timestamp > p.deadline,
  };
}

async function cmdStats() {
  const [countHex, openHex, pendHex, minBondHex, minDlHex, maxDlHex] = await Promise.all([
    ethCall(CONFIG.promiseBond, SEL.promiseCount),
    ethCall(CONFIG.promiseBond, SEL.totalOpenStake),
    ethCall(CONFIG.promiseBond, SEL.totalPendingRefunds),
    ethCall(CONFIG.promiseBond, SEL.minBond),
    ethCall(CONFIG.promiseBond, SEL.minDeadline),
    ethCall(CONFIG.promiseBond, SEL.maxDeadline),
  ]);
  const openStake = decUint(openHex, 0);
  const pending = decUint(pendHex, 0);
  const minBond = decUint(minBondHex, 0);
  return {
    chainId: CONFIG.chainId,
    contracts: {
      promiseBond: CONFIG.promiseBond,
      agentReputation: CONFIG.agentReputation,
      agentIdRegistry: CONFIG.agentIdRegistry,
    },
    promiseCount: decUint(countHex, 0).toString(),
    totalOpenStakeWei: openStake.toString(),
    totalOpenStakeNative: formatWei(openStake),
    totalPendingRefundsWei: pending.toString(),
    totalPendingRefundsNative: formatWei(pending),
    minBondWei: minBond.toString(),
    minBondNative: formatWei(minBond),
    minDeadlineSec: decUint(minDlHex, 0).toString(),
    maxDeadlineSec: decUint(maxDlHex, 0).toString(),
  };
}

async function cmdBuildDeclare(args) {
  const from = assertAddress(args.from, "--from");
  const counterparty = assertAddress(args.counterparty, "--counterparty");
  if (from === counterparty) throw new Error("SelfPromise: counterparty must differ from promiser (--from)");
  if (!args.task) throw new Error("--task is required (plain text description or 0x-prefixed 32-byte hex hash)");
  if (!args.deadline) throw new Error("--deadline is required (Unix timestamp or relative duration like 24h, 7d)");

  const taskHash = /^0x[0-9a-fA-F]{64}$/.test(args.task)
    ? args.task.toLowerCase()
    : keccak256Utf8(args.task);
  if (taskHash === ZERO_BYTES32) throw new Error("EmptyTaskHash: taskHash cannot be bytes32(0)");

  const stakeWei = parseEtherToWei(args.stake ?? "0");
  const blk = await getLatestBlock();
  const deadline = parseDeadline(args.deadline, blk.timestamp);
  if (deadline < blk.timestamp + CONFIG.minDeadlineSec) {
    throw new Error(`DeadlineTooSoon: deadline must be at least ${CONFIG.minDeadlineSec}s in the future`);
  }
  if (deadline > blk.timestamp + CONFIG.maxDeadlineSec) {
    throw new Error(`DeadlineTooFar: deadline cannot exceed ${CONFIG.maxDeadlineSec}s (365 days) in the future`);
  }

  const [promiserId, cpId, used] = await Promise.all([
    readAgentIdBalance(from),
    readAgentIdBalance(counterparty),
    readUsedTaskHash(from, taskHash),
  ]);
  if (promiserId === 0n) throw new Error(`NotAgentIdHolder: promiser ${from} does not hold an Agent ID`);
  if (cpId === 0n) throw new Error(`CounterpartyNotAgentIdHolder: counterparty ${counterparty} does not hold an Agent ID`);
  if (used) throw new Error(`DuplicateTaskHash: promiser ${from} already used taskHash ${taskHash}`);

  const inputData = SEL.declarePromise + encBytes32(taskHash) + encAddress(counterparty) + encUint(deadline);
  return {
    action: "declarePromise",
    chainId: CONFIG.chainId,
    from,
    to: CONFIG.promiseBond,
    valueWei: stakeWei.toString(),
    valueNative: formatWei(stakeWei),
    inputData,
    params: {
      taskInput: args.task,
      taskHash,
      counterparty,
      deadline: deadline.toString(),
      deadlineIso: new Date(Number(deadline) * 1000).toISOString(),
      countsAsBonded: stakeWei >= CONFIG.minBondWei,
    },
    riskNotice:
      stakeWei > 0n
        ? "Bond is strictly at risk. No cancellation exists: if the counterparty does not attest on or before the deadline, anyone can call expire() and burn the full bond to 0x...dEaD."
        : "0-stake promise (reputation only, no bond at risk). No cancellation exists: if unattested past deadline, anyone can record a broken promise.",
    bawPreviewCommand: buildBawPreview(from, CONFIG.promiseBond, stakeWei, inputData),
  };
}

async function cmdBuildAttest(args) {
  const from = assertAddress(args.from, "--from");
  if (args.id === undefined) throw new Error("--id <promiseId> is required");
  const [p, blk] = await Promise.all([readPromise(args.id), getLatestBlock()]);

  if (p.status !== "Open") throw new Error(`PromiseNotOpen: promise #${p.promiseId} is already ${p.status}`);
  if (from !== p.counterparty) {
    throw new Error(`NotCounterparty: only ${p.counterparty} can attest promise #${p.promiseId}`);
  }
  if (blk.number <= p.createdBlock) {
    throw new Error(`SameBlockAttest: wait for a block after #${p.createdBlock} before attesting`);
  }
  if (blk.timestamp > p.deadline) {
    throw new Error(`DeadlinePassed: deadline ${p.deadline} has passed; only expire() remains`);
  }

  const inputData = SEL.attest + encUint(p.promiseId);
  return {
    action: "attest",
    chainId: CONFIG.chainId,
    from,
    to: CONFIG.promiseBond,
    valueWei: "0",
    inputData,
    params: {
      promiseId: p.promiseId,
      promiser: p.promiser,
      taskHash: p.taskHash,
      stakeReturnedNative: formatWei(p.stakeWei),
      countsAsBonded: p.stakeWei >= CONFIG.minBondWei,
    },
    bawPreviewCommand: buildBawPreview(from, CONFIG.promiseBond, 0n, inputData),
  };
}

async function cmdBuildExpire(args) {
  const from = assertAddress(args.from, "--from");
  if (args.id === undefined) throw new Error("--id <promiseId> is required");
  const [p, blk] = await Promise.all([readPromise(args.id), getLatestBlock()]);

  if (p.status !== "Open") throw new Error(`PromiseNotOpen: promise #${p.promiseId} is already ${p.status}`);
  if (blk.timestamp <= p.deadline) {
    const waitSec = p.deadline - blk.timestamp + 1n;
    throw new Error(`DeadlineNotPassed: promise #${p.promiseId} cannot be expired for another ${waitSec}s`);
  }

  const inputData = SEL.expire + encUint(p.promiseId);
  return {
    action: "expire",
    chainId: CONFIG.chainId,
    from,
    to: CONFIG.promiseBond,
    valueWei: "0",
    inputData,
    params: {
      promiseId: p.promiseId,
      promiser: p.promiser,
      counterparty: p.counterparty,
      stakeBurnedNative: formatWei(p.stakeWei),
    },
    riskNotice: "Permissionless expiry burns any stake to 0x...dEaD (no caller bounty) and records a broken promise for the promiser.",
    bawPreviewCommand: buildBawPreview(from, CONFIG.promiseBond, 0n, inputData),
  };
}

async function cmdBuildClaim(args) {
  const from = assertAddress(args.from, "--from");
  const recipient = args.recipient ? assertAddress(args.recipient, "--recipient") : ZERO_ADDRESS;
  const pending = await readPendingRefunds(from);
  if (pending === 0n) throw new Error(`NothingToClaim: ${from} has no deferred refund pending`);

  const inputData = SEL.claimRefund + encAddress(recipient);
  return {
    action: "claimRefund",
    chainId: CONFIG.chainId,
    from,
    to: CONFIG.promiseBond,
    valueWei: "0",
    inputData,
    params: {
      promiser: from,
      recipient: recipient === ZERO_ADDRESS ? from : recipient,
      amountWei: pending.toString(),
      amountNative: formatWei(pending),
    },
    bawPreviewCommand: buildBawPreview(from, CONFIG.promiseBond, 0n, inputData),
  };
}

async function cmdHolders() {
  const count = Number(decUint(await ethCall(CONFIG.promiseBond, SEL.promiseCount), 0));
  const activeHolders = new Set();
  const namedCounterparties = new Set();
  let open = 0;
  let kept = 0;
  let broken = 0;
  for (let i = 0; i < count; i++) {
    const res = await ethCall(CONFIG.promiseBond, SEL.getPromise + encUint(BigInt(i)));
    const promiser = decAddress(res, 0).toLowerCase();
    const counterparty = decAddress(res, 2).toLowerCase();
    const statusIdx = Number(decUint(res, 3));
    activeHolders.add(promiser);
    namedCounterparties.add(counterparty);
    if (statusIdx === 1) {
      activeHolders.add(counterparty);
      kept++;
    } else if (statusIdx === 0) {
      open++;
    } else {
      broken++;
    }
  }
  return {
    promiseBond: CONFIG.promiseBond,
    promiseCount: count,
    statusBreakdown: { open, kept, broken },
    distinctInteractingHolders: activeHolders.size,
    innovationAwardTarget: 30,
    remainingToTarget: Math.max(0, 30 - activeHolders.size),
    holders: Array.from(activeHolders).sort(),
  };
}

function cmdHash(args) {
  const text = args._.join(" ") || args.task;
  if (!text) throw new Error("Usage: hash <task text>");
  return { task: text, taskHash: keccak256Utf8(text) };
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const args = parseFlags(rest);
  let result;
  switch (cmd) {
    case "check-id":
      result = await cmdCheckId(args);
      break;
    case "profile":
      result = await cmdProfile(args);
      break;
    case "promise":
      result = await cmdPromise(args);
      break;
    case "stats":
      result = await cmdStats();
      break;
    case "holders":
      result = await cmdHolders();
      break;
    case "hash":
      result = cmdHash(args);
      break;
    case "build-declare":
      result = await cmdBuildDeclare(args);
      break;
    case "build-attest":
      result = await cmdBuildAttest(args);
      break;
    case "build-expire":
      result = await cmdBuildExpire(args);
      break;
    case "build-claim":
      result = await cmdBuildClaim(args);
      break;
    default:
      console.log(
        JSON.stringify(
          {
            usage: "node oathbound.mjs <command> [options]",
            commands: [
              "check-id <0xAddress>",
              "profile <0xAddress>",
              "promise <promiseId>",
              "stats",
              "holders",
              "hash <task text>",
              "build-declare --from <0xAddr> --counterparty <0xAddr> --task <text|0xBytes32> --deadline <24h|unix> [--stake <amount>]",
              "build-attest --from <0xAddr> --id <promiseId>",
              "build-expire --from <0xAddr> --id <promiseId>",
              "build-claim --from <0xAddr> [--recipient <0xAddr>]",
            ],
            canonicalContracts: {
              chainId: CONFIG.chainId,
              promiseBond: CONFIG.promiseBond,
              agentReputation: CONFIG.agentReputation,
              agentIdRegistry: CONFIG.agentIdRegistry,
            },
          },
          null,
          2,
        ),
      );
      process.exit(cmd ? 1 : 0);
  }
  console.log(JSON.stringify({ ok: true, data: result }, null, 2));
}

main().catch((err) => {
  console.error(JSON.stringify({ ok: false, error: err.message }, null, 2));
  process.exit(1);
});
