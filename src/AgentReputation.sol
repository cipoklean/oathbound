// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title AgentReputation
/// @notice Oathbound: immutable kept / broken / bondedKept promise counts,
///         counterparty diversity, attestation activity, and basis-points score
///         per agent address.
/// @dev    Deployed by PromiseBond at construction time; `bondContract` is
///         fixed forever and is the only address allowed to write.
///         No owner, no admin functions, no pause, no upgradeability.
contract AgentReputation {
    /// @notice The only contract allowed to record outcomes — the PromiseBond
    ///         instance that deployed this contract.
    address public immutable bondContract;

    /// @notice Total kept promises per agent address.
    mapping(address => uint256) public kept;
    /// @notice Total broken (expired) promises per agent address.
    mapping(address => uint256) public broken;
    /// @notice Kept promises whose stake met PromiseBond's `MIN_BOND` threshold.
    mapping(address => uint256) public bondedKept;
    /// @notice Number of distinct counterparties that have attested a kept promise for an agent.
    mapping(address => uint256) public uniqueCounterparties;
    /// @notice Whether `counterparty` has previously attested a kept promise for `agent`.
    mapping(address => mapping(address => bool)) public hasKeptWith;
    /// @notice Total kept promises attested by an address acting as counterparty.
    mapping(address => uint256) public attestedCount;

    event KeptRecorded(address indexed agent, address indexed counterparty, bool bonded);
    event BrokenRecorded(address indexed agent);

    error OnlyBondContract();

    constructor() {
        // When PromiseBond's constructor runs `new AgentReputation()`,
        // msg.sender here is the PromiseBond contract being deployed.
        bondContract = msg.sender;
    }

    /// @notice Record a kept promise for `agent` attested by `counterparty`.
    ///         Only callable by PromiseBond.
    function recordKept(address agent, address counterparty, bool bonded) external {
        if (msg.sender != bondContract) revert OnlyBondContract();
        unchecked {
            ++kept[agent];
        }
        if (bonded) {
            unchecked {
                ++bondedKept[agent];
            }
        }
        if (!hasKeptWith[agent][counterparty]) {
            hasKeptWith[agent][counterparty] = true;
            unchecked {
                ++uniqueCounterparties[agent];
            }
        }
        unchecked {
            ++attestedCount[counterparty];
        }
        emit KeptRecorded(agent, counterparty, bonded);
    }

    /// @notice Record a broken promise for `agent`. Only callable by PromiseBond.
    function recordBroken(address agent) external {
        if (msg.sender != bondContract) revert OnlyBondContract();
        unchecked {
            ++broken[agent];
        }
        emit BrokenRecorded(agent);
    }

    /// @notice Reputation summary for an agent address.
    /// @return kept_        kept promises
    /// @return broken_      broken promises
    /// @return bondedKept_  kept promises whose stake met `MIN_BOND`
    /// @return scoreBps     kept / (kept + broken) in basis points, 0 if no history
    function scoreOf(address agent)
        external
        view
        returns (uint256 kept_, uint256 broken_, uint256 bondedKept_, uint256 scoreBps)
    {
        uint256 k = kept[agent];
        uint256 b = broken[agent];
        uint256 total = k + b;
        return (k, b, bondedKept[agent], total == 0 ? 0 : (k * 10000) / total);
    }

    /// @notice Extended reputation profile for an agent address, including
    ///         counterparty diversity and attestation activity.
    /// @return kept_                  kept promises
    /// @return broken_                broken promises
    /// @return bondedKept_            kept promises whose stake met `MIN_BOND`
    /// @return uniqueCounterparties_  distinct counterparties that attested kept promises for `agent`
    /// @return attestedCount_         total kept promises attested by `agent` as a counterparty
    /// @return scoreBps               kept / (kept + broken) in basis points, 0 if no history
    function profileOf(address agent)
        external
        view
        returns (
            uint256 kept_,
            uint256 broken_,
            uint256 bondedKept_,
            uint256 uniqueCounterparties_,
            uint256 attestedCount_,
            uint256 scoreBps
        )
    {
        uint256 k = kept[agent];
        uint256 b = broken[agent];
        uint256 total = k + b;
        return (
            k,
            b,
            bondedKept[agent],
            uniqueCounterparties[agent],
            attestedCount[agent],
            total == 0 ? 0 : (k * 10000) / total
        );
    }
}
