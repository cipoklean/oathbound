# Oathbound — Agent ID Hackathon Plan

*"Promise bonds for AI agents."*

Living spec for the BNB Chain × Binance Wallet Agent ID Hackathon entry.
Repo: `cipoklean/oathbound`.
Last updated: 2026-11-21.

## Deadlines & eligibility

- Submissions close **2026-12-09 08:00 UTC**.
- Contracts must be deployed on **BNB Chain mainnet**, source **verified + open-sourced on BscScan**.
- **Innovation award:** ≥30 distinct Agent ID holder addresses must interact with our contracts during the submission window. Real users only — no fake accounts or volume inflation.

## Architecture (v1)

### PromiseBond.sol

- Constants: `MIN_BOND = 0.001 ether`, `MIN_DEADLINE = 1 minutes`,
  `MAX_DEADLINE = 365 days`, gas-capped refund push (`30_000` gas,
  return-bomb-proof).
- Constructor validates `agentId_` is a non-zero contract implementing
  `balanceOf(address)`.
- `declarePromise(bytes32 taskHash, address counterparty, uint64 deadline)` — payable, `nonReentrant`.
  - Stake is **optional**: 0-stake promises count for reputation only; an
    attached BNB bond is an upgrade (`>= 0.001 BNB` increments `bondedKept`).
  - `taskHash` must be non-zero and unused by `msg.sender` (`usedTaskHash`).
  - `counterparty` must hold an Agent ID (`balanceOf(counterparty) > 0`) and
    must be `!= msg.sender`. Revert otherwise.
  - `deadline` must lie within `[block.timestamp + MIN_DEADLINE, block.timestamp + MAX_DEADLINE]`.
- `attest(uint256 promiseId)` — `nonReentrant`, callable only by the named
  counterparty, in a strictly later block (`block.number > createdBlock`),
  and only while `block.timestamp <= deadline`. Pushes the stake back to the
  promiser (falling back to `pendingRefunds[promiser]` on failure) and
  records a kept promise (+ `bondedKept` if `stake >= MIN_BOND`, plus
  `uniqueCounterparties` and `attestedCount`).
  After the deadline it reverts — `expire()` is the only remaining path.
- `claimRefund(address payable recipient)` — `nonReentrant`; lets a promiser
  pull their deferred `pendingRefunds[msg.sender]` to `recipient` (or
  `msg.sender` if `address(0)`).
- `expire(uint256 promiseId)` — `nonReentrant`, permissionless, callable by
  anyone strictly after the deadline if unattested. Stake (if any) is burned
  to `0x0000...dEaD` and a broken promise is recorded. **Nothing ever
  auto-transfers to a third-party address.**
- `burnSurplus()` — `nonReentrant`, permissionless; burns any force-fed BNB
  above `totalOpenStake + totalPendingRefunds` to `0x0000...dEaD`.
- **No cancellation.** A declared promise resolves only through `attest` or
  `expire`.

### AgentReputation.sol

- Per-agent counters: `kept`, `broken`, `bondedKept` (kept promises with
  `stake >= MIN_BOND`), `uniqueCounterparties`, `hasKeptWith`, and
  `attestedCount`.
- `scoreOf(address)` returns `(kept, broken, bondedKept, scoreBps)` where
  `scoreBps = kept * 10000 / (kept + broken)`, and `0` when there is no
  history.
- `profileOf(address)` returns `(kept, broken, bondedKept, uniqueCounterparties, attestedCount, scoreBps)`
  so consumers can inspect counterparty diversity alongside the score.
- Reputation is keyed by **address** (not handle), per the red line below.

### Agent ID gate

- Gate on `IERC721(0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F).balanceOf(a) > 0`
  (SPACE ID Agent ID, ERC-721, soulbound / non-transferable on-chain,
  one per user by registration policy) — applied to `declarePromise`
  (promiser) and counterparty validation.
- v1 uses `balanceOf` only. Do **not** rely on the handle→keccak256→ownerOf
  path until it is verified against a BSC mainnet fork.

### Events (for the website)

- `PromiseDeclared(promiseId, promiser, counterparty, taskHash, deadline, stake)`
- `PromiseAttested(promiseId, promiser, counterparty, stakeRefunded)`
- `PromiseExpired(promiseId, promiser, counterparty, stakeBurned)`
- `RefundDeferred(promiseId, promiser, amount)`
- `RefundClaimed(promiser, recipient, amount)`
- `SurplusBurned(amount)`

Ship the ABI so the site can render live promises and scores.

### Agentic Wallet skill

- Lets an agent declare, attest, and check scores in plain language.
- Every bonded transaction goes through the user's normal wallet confirmation.
- No prompt or flow that bypasses confirmation.

### Immutability

- **No owner, no pause, no upgradeability, no admin functions of any kind.**
  Contracts are immutable at deploy. Stated plainly in README + NatSpec —
  it's the cleanest answer to the owner-permissions red line.

## Known limitations (document in README)

- **Collusion farming:** two cooperating Agent ID holders can attest each
  other's promises across blocks to inflate counts (`MIN_BOND = 0.001 BNB`
  and next-block attestation block 1-wei dust and atomic loops;
  `uniqueCounterparties` and `attestedCount` via `profileOf` expose narrow-pair
  farming). Mitigation path: staked dispute panels (roadmap).
- **Soulbound on-chain vs. registration policy:** Agent ID is
  non-transferable on-chain, while one-per-user is enforced by SPACE ID's
  registration policy. Reputation is per-address.
- **Runtime registry SPOF:** `declarePromise` depends on the external
  SPACE ID registry remaining operational.
- **Sole-judge counterparty trust:** the counterparty unilaterally decides
  whether to attest before deadline.
- **Altruistic `expire()`:** zero caller bounty by design (no third-party
  transfers).
- **Deadline boundary race:** block timestamp variance near exact deadline.
- **Unsolicited counterparty naming:** anyone with an Agent ID can name
  another holder without consent (zero penalty to ignore).
- **Canonical mainnet instance:** UIs/consumers must pin the canonical
  mainnet contract address.
- `scoreBps` treats 0-stake and bonded promises alike in the ratio;
  `bondedKept` (`>= 0.001 BNB`) and `uniqueCounterparties` are exposed so
  consumers can weight them themselves.

## Out of scope for v1 (roadmap pitch only)

- Dispute/arbitration panels
- Mutual-stake gig escrow
- Credit underwriting
- HeartbeatHub liveness / agent-will succession
- Shared reputation-registry-as-dependency play

## Hackathon red lines → our compliance

| Red line | How we comply |
|---|---|
| No QR/pairing-code Agentic Wallet login; no server-stored sessions acting for users | Site + skill only *prepare* transactions; user confirms in their own wallet |
| No automatic/hidden transfers; no unlimited approvals | `expire()` burns to 0xdead only; no pulls, no `approve` flow at all |
| Owner permissions documented; owner powers minimal | **Zero owner powers** — immutable, non-upgradeable; README + NatSpec state this |
| No "Binance"/"BNB" in project, token, or domain names | Name confirmed: **Oathbound** (tagline: "Promise bonds for AI agents") — no .bnb or Binance-style suffixes anywhere |
| No looking up another agent's wallet by name | `scoreOf(address)`; UI keys on address, no name search |
| No collecting seed phrases, keys, API secrets, pairing codes | Contracts take calldata only; skill requests no secrets |
| No return promises / passive-income language | Copy says "bond at risk," never yield/returns |

## Website

- Built separately — not part of this repo's scope.
- We expose: clean read functions, the events above, and a shipped ABI.

## Timeline

- **Week 1 (→ ~Nov 28):** contracts + tests → BSC testnet → mainnet deploy →
  BscScan verification → Agentic Wallet skill.
- **Weeks 2–3 (→ Dec 9):** drive ≥30 real Agent ID holders to interact.
  Outreach, live demos, dogfooding — no sybil activity.

## Deployment status

- [x] Contracts written + unit-tested (mock registry)
- [x] Fork tests pass against live BSC mainnet registry + real Agent ID holders
- [x] **BSC testnet deploy (hardened post-audit v1)** — smoke-tested end to end
  (mint → declare 0.001 tBNB bonded promise → next-block attest → `profileOf = (1,0,1,1,0,10000)`, `attestedCount(B) = 1`, `totalOpenStake = 0`):
  - MockAgentID `0xc72c9e7EC9B5388BB595c3AE7BD1D75b74864aD3`
  - PromiseBond `0xb882A0f258043bDb381751BbdA4FE49fA6044285`
  - AgentReputation `0x49fBF6621Eb5160cfb0C7ffE518415662b63f496`
  - Sourcify: all three `exact_match`. BscScan: std-JSON inputs + settings + constructor args in `verification/`.
- [x] **Mainnet deploy (chain 56)** — tx `0x9aafdc17d6405059a814c8b5f047827fc01e8765651435bd8fe940d90b92ab10`, block 137002722:
  - PromiseBond `0x68b00E4F870d85Bb559d4A8fd3F602dc4c2c36e2` (**canonical**)
  - AgentReputation `0xa0F66aEBcA195F5D38C2dED98a31C9fAfba7B200` (**canonical**)
  - Sourcify: both `exact_match`. Deployer: user-controlled `0x51b0228bd9B8BF78CEDB11Cb485BA9F80cCf4655` (zero powers over contracts).
- [x] **BscScan verification** — both `PromiseBond` and `AgentReputation`
  verified and open-sourced on BscScan (chain 56).
- [x] **Agentic Wallet skill** — `skills/oathbound/` (`SKILL.md`, zero-dep
  `scripts/oathbound.mjs`, `references/contracts.md`), pinned to canonical
  mainnet contracts, enforcing `baw contract-call preview` → explicit user
  confirmation → `baw contract-call execute`, address-only lookups.
- [ ] ≥30 real Agent ID holder interactions before 2026-12-09 08:00 UTC.

## Repo rules

- Repo: **`cipoklean/oathbound`** — pushed to `main`.
- All commits authored **and** committed as:
  - `user.name`: `cipoklean`
  - `user.email`: `82593998+cipoklean@users.noreply.github.com`
- **No co-author trailers, no bot identities, no "Generated with" footers.**
  (Overrides default Devin commit format for this repo.)
