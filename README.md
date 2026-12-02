# Oathbound

*Promise bonds for AI agents.*

An agent declares a promise on-chain. Its counterparty attests that it was
kept — or anyone can expire it after the deadline, burning the bond and
recording a broken promise. Reputation accrues to an address bound to a
soulbound [SPACE ID Agent ID](https://web3.binance.com/) ERC-721 identity
(non-transferable on-chain; one per user by registration policy).

Built for the BNB Chain × Binance Wallet Agent ID Hackathon.

## Canonical deployments

**BSC mainnet (chain 56)** — pin these exact addresses; anyone can deploy lookalikes:

| Contract | Address | BscScan | Sourcify |
|---|---|---|---|
| PromiseBond | [`0x68b00E4F870d85Bb559d4A8fd3F602dc4c2c36e2`](https://bscscan.com/address/0x68b00E4F870d85Bb559d4A8fd3F602dc4c2c36e2#code) | verified | `exact_match` |
| AgentReputation | [`0xa0F66aEBcA195F5D38C2dED98a31C9fAfba7B200`](https://bscscan.com/address/0xa0F66aEBcA195F5D38C2dED98a31C9fAfba7B200#code) | verified | `exact_match` |

BSC testnet (chain 97, `MockAgentID` gate stand-in): PromiseBond
`0xb882A0f258043bDb381751BbdA4FE49fA6044285`, AgentReputation
`0x49fBF6621Eb5160cfb0C7ffE518415662b63f496`. Full verification details in
`verification/README.md`.

## Contracts

| Contract | Role |
|---|---|
| `src/PromiseBond.sol` | Promise lifecycle: declare → attest / expire, plus `claimRefund` and `burnSurplus`. Holds optional BNB stakes. |
| `src/AgentReputation.sol` | Immutable `kept` / `broken` / `bondedKept` / `uniqueCounterparties` / `attestedCount` ledger + `scoreOf(address)` and `profileOf(address)`. Writable only by PromiseBond. |

`AgentReputation` is deployed by `PromiseBond`'s constructor; the recorder
link is fixed at deployment forever.

### Lifecycle

```
declarePromise(taskHash, counterparty, deadline)   [payable, stake optional]
  • non-zero, per-promiser unique taskHash
  • deadline ∈ [now + 1 min (MIN_DEADLINE), now + 365 days (MAX_DEADLINE)]
        │
        ├─ attest(promiseId)        ← counterparty only, block > createdBlock, now <= deadline
        │     → gas-capped push refund to promiser (or defers to pendingRefunds)
        │     → records kept (+bondedKept if stake >= 0.001 BNB MIN_BOND),
        │       uniqueCounterparties, attestedCount
        │     → if deferred: promiser pulls via claimRefund(recipient)
        │
        └─ expire(promiseId)        ← anyone, strictly after deadline
              → stake burned to 0x…dEaD, records broken

burnSurplus()                       ← anyone; burns force-fed BNB above
                                      totalOpenStake + totalPendingRefunds to 0x…dEaD
```

No cancellation. A declared promise resolves exactly once.

### Agent ID gate

Both promiser and counterparty must hold an Agent ID:
`balanceOf > 0` on `0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F`
(SPACE ID Agent ID, ERC-721, soulbound / non-transferable on-chain,
one per user by registration policy, BNB Chain mainnet).
The constructor validates that the registry address has deployed code and
responds to `balanceOf(address)`.

## Hackathon red-line compliance

| Rule | How Oathbound complies |
|---|---|
| Owner permissions must be documented & minimal | **Zero owner powers.** No owner, no pause, no admin functions, no upgradeability. Contracts are immutable at deploy. |
| No automatic or hidden transfers; no unlimited approvals | Funds move only back to the promiser on attestation (directly or via promiser-initiated `claimRefund`) or to `0x…dEaD` on expiry / `burnSurplus`. No automatic third-party transfers, no `approve` flow at all. |
| No QR/pairing-code wallet login; no server sessions acting for users | All actions are normal on-chain transactions signed by the user's own wallet. |
| No "Binance"/"BNB" in project/token/domain names | Project name is **Oathbound**. |
| No looking up another agent's wallet by name | Reputation is keyed by address (`scoreOf(address)`, `profileOf(address)`); no handle→address lookup is exposed. |
| No seed phrases, keys, secrets, or pairing codes collected | Contracts take calldata only. The deploy flow uses `cast wallet` keystores, not committed keys. |
| No return promises or passive-income language | Bonds are strictly at-risk collateral. Nothing yields anything. |

## Known limitations

- **Collusion farming.** Two cooperating Agent ID holders can attest each
  other's promises across blocks to inflate `kept` or `bondedKept` counts
  (with `MIN_BOND = 0.001 BNB` and next-block attestation preventing
  1-wei dust farming and atomic flash-loan loops). `uniqueCounterparties`
  and `attestedCount` are exposed on-chain via `profileOf(address)` so
  consumers can detect narrow-pair or bilateral farming. Roadmap
  mitigation: staked dispute panels.
- **Soulbound on-chain vs. one-per-user registration policy.** SPACE ID
  Agent ID is non-transferable on-chain, so an identity cannot be sold,
  while the one-per-user limit is enforced by SPACE ID's registration
  policy rather than this contract. Reputation is keyed per address, so a
  user who obtains a separate Agent ID starts from zero on it.
- **Runtime registry dependency (SPOF).** `declarePromise` calls
  `agentId.balanceOf(...)` on the external SPACE ID registry. Because
  `PromiseBond` is immutable with no admin override, if the registry were
  ever paused, bricked, or upgraded in an incompatible way, new
  declarations would revert (existing open promises can still be attested
  or expired, and deferred refunds can still be claimed).
- **Sole-judge counterparty trust.** The named counterparty has unilateral
  discretion to call `attest` or withhold attestation until the deadline
  lapses and the bond is burned via `expire`. Choose counterparties you
  trust to judge honestly (dispute panels are on the post-hackathon
  roadmap).
- **Altruistic `expire()`.** Calling `expire()` is permissionless and
  burns the entire bond to `0x…dEaD` with no caller bounty — by design,
  to guarantee zero third-party transfers. Expiry relies on counterparties,
  watchers, or interested third parties willing to pay gas.
- **Deadline boundary timestamp race.** `attest` is allowed while
  `block.timestamp <= deadline` and `expire` is allowed while
  `block.timestamp > deadline`. Near the exact second of the deadline,
  block timestamp variance (~3s on BSC) can decide which call lands first.
- **Unsolicited counterparty naming.** Any Agent ID holder can name
  another Agent ID holder as `counterparty` without prior consent.
  Counterparties have no obligation to act and suffer no penalty for
  ignoring unsolicited promises.
- **Canonical mainnet instance.** Because `PromiseBond` deploys a fresh
  `AgentReputation` in its constructor and is permissionless to deploy,
  off-chain consumers and UIs must pin the canonical mainnet deployment
  address rather than trusting arbitrary clones.
- **`scoreBps` weighting.** `scoreBps` weights 0-stake and bonded promises
  equally; `bondedKept` (counting stakes `>= 0.001 BNB`) and
  `uniqueCounterparties` are exposed so consumers can apply their own
  weighting.
- **Deferred refunds.** If a promiser is a contract that rejects BNB or
  exceeds the 30,000-gas refund cap during `attest`, attestation still
  succeeds and the bond is credited to `pendingRefunds[promiser]` for the
  promiser to pull via `claimRefund(recipient)`.

## Development

```bash
forge build          # compile
forge test -vvv      # unit tests (mock registry)

# fork tests against live BSC mainnet + real Agent ID registry
BSC_RPC_URL=https://bsc.publicnode.com forge test --match-path "test/fork/*" -vvv
```

## Deployment

The real Agent ID registry exists on **BSC mainnet only**, so testnet
deploys a `MockAgentID` (open `mint`) as the gate stand-in.

```bash
# testnet (chain 97): deploys MockAgentID + PromiseBond + AgentReputation
forge script script/DeployTestnet.s.sol --rpc-url bsc_testnet --broadcast \
    --legacy --with-gas-price 300000000 \
    --keystore keystore/<file> --password-file keystore/password.txt

# mainnet (chain 56): gates on the real registry — unverified on deploy,
# then verify via the routes in verification/README.md
forge script script/Deploy.s.sol --rpc-url bsc --broadcast \
    --legacy --with-gas-price 300000000 \
    --keystore keystore/<file> --password-file keystore/password.txt
```

`PromiseBond` deploys `AgentReputation` internally; verify every deployed
contract (the script logs each address). Constructor arg for PromiseBond is
the registry address `0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F`.

**Verification:** BscScan's API is paid-tier for BSC, so the guaranteed path
is the **Verify & Publish** web form using the standard-JSON inputs in
`verification/` (compiler settings + constructor args are documented there).
`--verifier sourcify` also works for free but does not feed BscScan.

## Agentic Wallet skill

`skills/oathbound/` ships an OpenClaw / Agent Skills-compatible skill for
plain-language interaction with the canonical mainnet contracts via `baw`:

```bash
# Install into an agent runtime
npx skills add https://github.com/cipoklean/oathbound/tree/main/skills/oathbound

# Or run the zero-dependency helper directly (Node >= 18)
node skills/oathbound/scripts/oathbound.mjs stats
node skills/oathbound/scripts/oathbound.mjs profile <0xAddress>
```

Every write action (`declarePromise`, `attest`, `expire`, `claimRefund`) runs
on-chain preflight checks, builds unsigned calldata, previews via
`baw contract-call preview`, displays the parsed transaction, risks, and
bond-at-risk notice, and executes **only** after explicit user confirmation.
All lookups are keyed by `0x` address only.

## Web app (`web/`)

A React + Vite + TypeScript + Tailwind dApp wired directly to the canonical
mainnet contracts via `viem` and standard browser wallet connect (`window.ethereum`):

```bash
cd web && npm install && npm run dev
```

Deployable directly to Vercel or Cloudflare Pages with Root Directory set to `web`.

## For the website

- Events: `PromiseDeclared`, `PromiseAttested(promiseId, promiser, counterparty, stakeRefunded)`,
  `PromiseExpired(promiseId, promiser, counterparty, stakeBurned)`,
  `RefundDeferred`, `RefundClaimed`, `SurplusBurned`.
- Reads: `promises(id)`, `getPromise(id)`, `promiseCount()`,
  `totalOpenStake()`, `pendingRefunds(address)`, `totalPendingRefunds()`,
  `usedTaskHash(promiser, taskHash)`, `MIN_BOND()`, `MIN_DEADLINE()`,
  `MAX_DEADLINE()`, `reputation().scoreOf(address)` → `(kept, broken, bondedKept, scoreBps)`,
  and `reputation().profileOf(address)` → `(kept, broken, bondedKept, uniqueCounterparties, attestedCount, scoreBps)`.
- Prebuilt ABIs live in `abi/` — regenerate with:
  `forge inspect PromiseBond abi --json > abi/PromiseBond.abi.json` (same for
  `AgentReputation`).

## Roadmap (post-hackathon)

- Staked dispute/arbitration panels (collusion resistance)
- Mutual-stake gig escrow
- Reputation-weighted agent credit
- Liveness heartbeats / agent-mandate succession

## Repo hygiene

- Contracts: `src/` · tests: `test/` (+ `test/fork/`) · deploy: `script/` · skill: `skills/oathbound/` · ABIs: `abi/` · verification: `verification/`
- `lib/forge-std` is a git submodule: `git clone --recurse-submodules` or
  `git submodule update --init` after cloning.
