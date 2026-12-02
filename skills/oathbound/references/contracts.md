# Oathbound Contract Reference (Chain 56 — BSC Mainnet)

## Canonical Addresses

- **PromiseBond:** `0x68b00E4F870d85Bb559d4A8fd3F602dc4c2c36e2`
- **AgentReputation:** `0xa0F66aEBcA195F5D38C2dED98a31C9fAfba7B200`
- **SPACE ID Agent ID Registry:** `0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F`
- **Burn Address:** `0x000000000000000000000000000000000000dEaD`

All source is open and verified on BscScan and Sourcify (`exact_match`).

## Protocol Constants & Rules

| Constant / Rule | Value | Meaning |
|---|---|---|
| `MIN_BOND` | `0.001` (`1000000000000000` wei) | Minimum stake for a kept promise to increment `bondedKept`. Smaller nonzero stakes and `0`-stake promises are still allowed; they increment `kept` only. |
| `MIN_DEADLINE` | `60` seconds (`1 minute`) | Minimum duration from declaration to deadline. |
| `MAX_DEADLINE` | `31536000` seconds (`365 days`) | Maximum duration from declaration to deadline. |
| Next-block attest | `block.number > createdBlock` | Blocks atomic same-block declare→attest flash-loan fabrication. |
| Unique `taskHash` | `usedTaskHash[promiser][taskHash]` | Each promiser can use a given non-zero `taskHash` at most once. |
| Refund push cap | `30_000` gas | If a promiser contract rejects or exceeds gas on `attest`, attestation still succeeds and stake moves to `pendingRefunds[promiser]` for `claimRefund`. |
| Cancellation | None | Every declared promise resolves exactly once via `attest` or `expire`. |
| Owner powers | None | Fully immutable; no admin, pause, or upgrade path. |

## Function Selectors

### PromiseBond (`0x68b00E4F870d85Bb559d4A8fd3F602dc4c2c36e2`)

- `declarePromise(bytes32,address,uint64)` — `0x012bd48b` (payable)
- `attest(uint256)` — `0x4af6ffc2`
- `expire(uint256)` — `0xbf81bf43`
- `claimRefund(address)` — `0xbffa55d5`
- `getPromise(uint256)` — `0xf7208593` (view)
- `promiseCount()` — `0x22261431` (view)
- `totalOpenStake()` — `0x87add331` (view)
- `totalPendingRefunds()` — `0x2177b1db` (view)
- `pendingRefunds(address)` — `0xb613b114` (view)
- `usedTaskHash(address,bytes32)` — `0x25e758e7` (view)

### AgentReputation (`0xa0F66aEBcA195F5D38C2dED98a31C9fAfba7B200`)

- `profileOf(address)` — `0x2f8eb9cb` → `(kept, broken, bondedKept, uniqueCounterparties, attestedCount, scoreBps)`
- `scoreOf(address)` — `0x133af456` → `(kept, broken, bondedKept, scoreBps)`

## Common Reverts & How to Explain Them

| Error | Cause & Resolution |
|---|---|
| `NotAgentIdHolder(account)` | Promiser has `balanceOf == 0` on the SPACE ID Agent ID registry. They must claim an Agent ID first. |
| `CounterpartyNotAgentIdHolder(account)` | Counterparty has `balanceOf == 0` on the Agent ID registry. Pick a counterparty who holds an Agent ID. |
| `SelfPromise()` | `counterparty == promiser`. A different Agent ID holder must judge the promise. |
| `EmptyTaskHash()` | `taskHash == bytes32(0)`. Provide a non-empty task description or non-zero 32-byte hash. |
| `DuplicateTaskHash()` | Promiser already declared a promise with this exact `taskHash`. Add a salt/nonce or distinct task text. |
| `DeadlineTooSoon()` / `DeadlineTooFar()` | Deadline outside `[now + 60s, now + 365 days]`. |
| `NotCounterparty(account)` | Only the stored `counterparty` may call `attest`. |
| `SameBlockAttest(promiseId)` | Wait for the next block (~1–3s on chain 56) before attesting. |
| `DeadlinePassed(promiseId)` | Deadline already lapsed; `attest` is closed and only `expire` remains. |
| `DeadlineNotPassed(promiseId)` | Deadline has not passed yet; wait until `block.timestamp > deadline` to call `expire`. |
| `PromiseNotOpen(promiseId)` | Promise already resolved as `Kept` or `Broken`. |
| `NothingToClaim()` | Caller has no deferred refund in `pendingRefunds`. |
