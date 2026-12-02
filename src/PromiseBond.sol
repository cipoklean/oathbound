// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AgentReputation} from "./AgentReputation.sol";

/// @dev Minimal interface for the SPACE ID Agent ID registry
///      (ERC-721, soulbound / non-transferable on-chain, one per user by
///      registration policy). Only `balanceOf` is used: a balance > 0 means
///      the address holds an Agent ID.
interface IAgentIDRegistry {
    function balanceOf(address owner) external view returns (uint256);
}

/// @title PromiseBond
/// @notice Oathbound: an agent declares a promise on-chain; its counterparty
///         attests that it was kept; if the deadline lapses, anyone can expire
///         it — recording a broken promise and burning the attached bond.
/// @dev    Stake is OPTIONAL. A 0-stake promise affects reputation only;
///         an attached BNB bond is the upgrade (stakes >= `MIN_BOND` count
///         toward `bondedKept`).
///
///         Immutability: no owner, no admin functions, no pause, no upgrade
///         path. There is deliberately no cancellation: a declared promise
///         resolves exactly once, via `attest` or `expire`.
///
///         Funds move only (a) back to the promiser on attestation (directly
///         with a gas-capped push, or via promiser-initiated `claimRefund` if
///         the push fails), or (b) to the burn address on expiry or via
///         `burnSurplus` for force-fed BNB. Nothing ever transfers
///         automatically to a third-party address, and no token approvals
///         are ever requested.
contract PromiseBond {
    /// @notice SPACE ID Agent ID registry used to gate participation.
    IAgentIDRegistry public immutable agentId;

    /// @notice Reputation ledger, deployed alongside this contract and
    ///         writable only by it.
    AgentReputation public immutable reputation;

    /// @notice Minimum stake required for a kept promise to increment `bondedKept`.
    uint256 public constant MIN_BOND = 0.001 ether;
    /// @notice Minimum duration from declaration to promise deadline.
    uint64 public constant MIN_DEADLINE = 1 minutes;
    /// @notice Maximum duration from declaration to promise deadline.
    uint64 public constant MAX_DEADLINE = 365 days;

    uint256 private constant REFUND_GAS_LIMIT = 30_000;
    address private constant BURN_ADDRESS = 0x000000000000000000000000000000000000dEaD;

    enum Status {
        Open,
        Kept,
        Broken
    }

    struct Promise {
        address promiser; // slot 1: 20B
        uint64 deadline; // slot 1: 8B
        address counterparty; // slot 2: 20B
        Status status; // slot 2: 1B
        uint64 createdBlock; // slot 2: 8B
        bytes32 taskHash; // slot 3
        uint256 stake; // slot 4
    }

    /// @notice All promises, indexed by promiseId.
    Promise[] public promises;

    /// @notice Total BNB currently escrowed across all open promises.
    uint256 public totalOpenStake;
    /// @notice Deferred refunds owed to promisers whose push refund failed on `attest`.
    mapping(address => uint256) public pendingRefunds;
    /// @notice Total BNB currently reserved for deferred refunds.
    uint256 public totalPendingRefunds;
    /// @notice Tracks task hashes already used by a promiser to prevent replay.
    mapping(address => mapping(bytes32 => bool)) public usedTaskHash;

    uint256 private _locked = 1;

    event PromiseDeclared(
        uint256 indexed promiseId,
        address indexed promiser,
        address indexed counterparty,
        bytes32 taskHash,
        uint64 deadline,
        uint256 stake
    );
    event PromiseAttested(
        uint256 indexed promiseId, address indexed promiser, address indexed counterparty, uint256 stakeRefunded
    );
    event PromiseExpired(
        uint256 indexed promiseId, address indexed promiser, address indexed counterparty, uint256 stakeBurned
    );
    event RefundDeferred(uint256 indexed promiseId, address indexed promiser, uint256 amount);
    event RefundClaimed(address indexed promiser, address indexed recipient, uint256 amount);
    event SurplusBurned(uint256 amount);

    error InvalidRegistry();
    error EmptyTaskHash();
    error DuplicateTaskHash();
    error NotAgentIdHolder(address account);
    error CounterpartyNotAgentIdHolder(address account);
    error SelfPromise();
    error DeadlineTooSoon();
    error DeadlineTooFar();
    error InvalidPromise(uint256 promiseId);
    error PromiseNotOpen(uint256 promiseId);
    error NotCounterparty(address account);
    error SameBlockAttest(uint256 promiseId);
    error DeadlinePassed(uint256 promiseId);
    error DeadlineNotPassed(uint256 promiseId);
    error NothingToClaim();
    error NoSurplus();
    error TransferFailed();
    error Reentrant();

    /// @param agentId_ Address of the Agent ID registry. Mainnet:
    ///        0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F (SPACE ID Agent ID,
    ///        ERC-721, soulbound / non-transferable on-chain, one per user by
    ///        registration policy).
    constructor(address agentId_) {
        if (agentId_ == address(0) || agentId_.code.length == 0) revert InvalidRegistry();
        agentId = IAgentIDRegistry(agentId_);
        // Verify the target implements balanceOf(address) at deploy time.
        // forge-lint: disable-next-line(unused-return)
        agentId.balanceOf(address(this));
        reputation = new AgentReputation();
    }

    modifier nonReentrant() {
        if (_locked == 2) revert Reentrant();
        _locked = 2;
        _;
        _locked = 1;
    }

    /// @notice Declare a promise. `taskHash` is a non-zero, per-promiser unique
    ///         commitment to the promise content (e.g. keccak256 of an off-chain
    ///         task spec). Attach BNB as an optional bond.
    /// @param counterparty The Agent ID holder who judges the promise. Must be
    ///        an Agent ID holder and different from the promiser.
    /// @param deadline Unix timestamp after which the promise can be expired.
    ///        Must be between `block.timestamp + MIN_DEADLINE` and
    ///        `block.timestamp + MAX_DEADLINE`.
    /// @return promiseId Index of the new promise.
    function declarePromise(bytes32 taskHash, address counterparty, uint64 deadline)
        external
        payable
        nonReentrant
        returns (uint256 promiseId)
    {
        if (taskHash == bytes32(0)) revert EmptyTaskHash();
        if (agentId.balanceOf(msg.sender) == 0) revert NotAgentIdHolder(msg.sender);
        if (counterparty == msg.sender) revert SelfPromise();
        if (agentId.balanceOf(counterparty) == 0) {
            revert CounterpartyNotAgentIdHolder(counterparty);
        }
        if (uint256(deadline) < block.timestamp + MIN_DEADLINE) revert DeadlineTooSoon();
        if (uint256(deadline) > block.timestamp + MAX_DEADLINE) revert DeadlineTooFar();
        if (usedTaskHash[msg.sender][taskHash]) revert DuplicateTaskHash();

        usedTaskHash[msg.sender][taskHash] = true;
        if (msg.value > 0) totalOpenStake += msg.value;

        promiseId = promises.length;
        promises.push(
            Promise({
                promiser: msg.sender,
                deadline: deadline,
                counterparty: counterparty,
                status: Status.Open,
                // casting to 'uint64' is safe because block.number will not exceed 2^64 - 1
                // forge-lint: disable-next-line(unsafe-typecast)
                createdBlock: uint64(block.number),
                taskHash: taskHash,
                stake: msg.value
            })
        );

        emit PromiseDeclared(promiseId, msg.sender, counterparty, taskHash, deadline, msg.value);
    }

    /// @notice Counterparty attests that the promise was kept. Releases the
    ///         stake back to the promiser (falling back to `pendingRefunds`
    ///         if the push fails or exceeds `REFUND_GAS_LIMIT`) and records a
    ///         kept promise.
    /// @dev    Must be called in a strictly later block than declaration and
    ///         on or before the deadline — `expire` is the only path after.
    function attest(uint256 promiseId) external nonReentrant {
        Promise storage p = _getOpen(promiseId);
        if (msg.sender != p.counterparty) revert NotCounterparty(msg.sender);
        if (block.number <= p.createdBlock) revert SameBlockAttest(promiseId);
        if (block.timestamp > p.deadline) revert DeadlinePassed(promiseId);

        p.status = Status.Kept;
        uint256 stake = p.stake;
        if (stake > 0) totalOpenStake -= stake;
        reputation.recordKept(p.promiser, p.counterparty, stake >= MIN_BOND);

        uint256 refunded = 0;
        if (stake > 0) {
            address promiser = p.promiser;
            bool ok;
            // Low-level call with 0 return-data copy prevents return-bomb griefing
            // while bounding execution to REFUND_GAS_LIMIT.
            assembly {
                ok := call(REFUND_GAS_LIMIT, promiser, stake, 0, 0, 0, 0)
            }
            if (ok) {
                refunded = stake;
            } else {
                pendingRefunds[promiser] += stake;
                totalPendingRefunds += stake;
                emit RefundDeferred(promiseId, promiser, stake);
            }
        }

        emit PromiseAttested(promiseId, p.promiser, p.counterparty, refunded);
    }

    /// @notice Claim deferred BNB refunds credited when a push refund on
    ///         `attest` failed. Only the promiser (`msg.sender`) can pull
    ///         their own pending balance.
    /// @param recipient Destination address for the refund, or `address(0)`
    ///        to send to `msg.sender`.
    // forge-lint: disable-next-line(missing-zero-check)
    function claimRefund(address payable recipient) external nonReentrant {
        uint256 amount = pendingRefunds[msg.sender];
        if (amount == 0) revert NothingToClaim();

        address payable target = recipient == address(0) ? payable(msg.sender) : recipient;
        pendingRefunds[msg.sender] = 0;
        totalPendingRefunds -= amount;

        (bool ok,) = target.call{value: amount}("");
        if (!ok) revert TransferFailed();

        emit RefundClaimed(msg.sender, target, amount);
    }

    /// @notice Anyone may expire an open promise once its deadline has
    ///         passed. Records a broken promise and burns any stake to
    ///         0x000000000000000000000000000000000000dEaD.
    function expire(uint256 promiseId) external nonReentrant {
        Promise storage p = _getOpen(promiseId);
        if (block.timestamp <= p.deadline) revert DeadlineNotPassed(promiseId);

        p.status = Status.Broken;
        uint256 stake = p.stake;
        if (stake > 0) totalOpenStake -= stake;
        reputation.recordBroken(p.promiser);

        if (stake > 0) {
            (bool ok,) = BURN_ADDRESS.call{value: stake}("");
            if (!ok) revert TransferFailed();
        }

        emit PromiseExpired(promiseId, p.promiser, p.counterparty, stake);
    }

    /// @notice Permissionlessly burn any unaccounted BNB force-sent to this
    ///         contract (e.g. via `selfdestruct` or block rewards) beyond
    ///         `totalOpenStake + totalPendingRefunds`.
    function burnSurplus() external nonReentrant {
        uint256 accounted = totalOpenStake + totalPendingRefunds;
        uint256 bal = address(this).balance;
        if (bal <= accounted) revert NoSurplus();

        uint256 surplus = bal - accounted;
        (bool ok,) = BURN_ADDRESS.call{value: surplus}("");
        if (!ok) revert TransferFailed();

        emit SurplusBurned(surplus);
    }

    /// @notice Number of declared promises.
    function promiseCount() external view returns (uint256) {
        return promises.length;
    }

    /// @notice Full promise record (same data as the `promises` getter).
    function getPromise(uint256 promiseId) external view returns (Promise memory) {
        if (promiseId >= promises.length) revert InvalidPromise(promiseId);
        return promises[promiseId];
    }

    function _getOpen(uint256 promiseId) internal view returns (Promise storage p) {
        if (promiseId >= promises.length) revert InvalidPromise(promiseId);
        p = promises[promiseId];
        if (p.status != Status.Open) revert PromiseNotOpen(promiseId);
    }
}
