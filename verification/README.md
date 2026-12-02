# Verification

BscScan's API (Etherscan V2) lists BSC chains 56/97 as paid-tier only, so the
guaranteed free path is BscScan's **Verify & Publish** web form using the
standard-JSON inputs in this directory.

## Deployed addresses

### BSC testnet (chain 97)

Hardened post-audit deployment (smoke-tested end to end on chain 97):

| Contract | Address | BscScan | Sourcify |
|---|---|---|---|
| PromiseBond | `0xb882A0f258043bDb381751BbdA4FE49fA6044285` | web form needed | exact_match |
| AgentReputation | `0x49fBF6621Eb5160cfb0C7ffE518415662b63f496` | web form needed | exact_match |
| MockAgentID (gate stand-in) | `0xc72c9e7EC9B5388BB595c3AE7BD1D75b74864aD3` | web form needed | exact_match |

Deployer (throwaway): `0xb999CFcD4CE07976Eb8B4e2f29045A60dcCB44D7`

### BSC mainnet (chain 56)

_Not deployed yet — see PLAN.md gate._

## Compiler settings (for the BscScan form)

- Compiler: **v0.8.30**
- Optimization: **Yes, 200 runs**
- EVM version: **shanghai**
- License: **MIT**
- Contract file to verify: the matching `.standard-json.json` in this dir.

## Constructor arguments (ABI-encoded)

| Contract | Args |
|---|---|
| PromiseBond **testnet** | `000000000000000000000000c72c9e7ec9b5388bb595c3ae7bd1d75b74864ad3` (MockAgentID address) |
| PromiseBond **mainnet** | `00000000000000000000000060b9262456de011f7d15a54cdd8c48baaa8b022f` (real Agent ID registry) |
| AgentReputation | none |
| MockAgentID | none |

## Routes

1. **BscScan web form (required by the hackathon).**
   Contract page → Contract tab → Verify & Publish → "via Standard JSON
   Input". Upload the matching file, enter the settings above and the
   constructor args if asked.
2. **Sourcify (already done for testnet).**
   `forge verify-contract <addr> <path>:<Name> --chain-id <56|97> --verifier sourcify`
   Free, no key. Note: BscScan does **not** import Sourcify results — this is
   a bonus (Sourcify repo + explorers that consume it), not a substitute.
3. **BscScan API (only if a paid key exists).**
   `forge verify-contract <addr> <path>:<Name> --chain-id <56|97> --verify --etherscan-api-key <key>`

Regenerate inputs anytime:
`forge verify-contract <addr> <path>:<Name> --show-standard-json-input > verification/<Name>.standard-json.json`
