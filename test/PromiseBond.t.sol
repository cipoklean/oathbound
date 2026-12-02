// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {PromiseBond, IAgentIDRegistry} from "../src/PromiseBond.sol";
import {AgentReputation} from "../src/AgentReputation.sol";
import {MockAgentID} from "./mocks/MockAgentID.sol";

contract RejectingReceiver {
    receive() external payable {
        revert("no thanks");
    }
}

contract GasGuzzlingReceiver {
    uint256 public sink;

    receive() external payable {
        // Burns far more than REFUND_GAS_LIMIT (30,000) via cold/warm storage writes
        for (uint256 i = 0; i < 50; ++i) {
            sink = i + 1;
        }
    }
}

contract ReenteringPromiser {
    PromiseBond public immutable bond;
    address public immutable counterparty;
    bool public reenterAttempted;
    bool public reenterReverted;

    constructor(PromiseBond bond_, address counterparty_) {
        bond = bond_;
        counterparty = counterparty_;
    }

    receive() external payable {
        reenterAttempted = true;
        // Attempt to re-enter declarePromise during attest refund callback
        try bond.declarePromise(keccak256("reenter-task"), counterparty, uint64(block.timestamp + 1 days)) {
            reenterReverted = false;
        } catch {
            reenterReverted = true;
            // Propagate revert so the push fails and triggers deferred refund
            revert("reentrancy blocked");
        }
    }
}

contract ReturnBombReceiver {
    fallback() external payable {
        assembly {
            // Return 64 KB of data to attempt a return-data memory-expansion bomb
            return(0, 65536)
        }
    }
}

contract ReenteringClaimer {
    PromiseBond public immutable bond;
    address public immutable counterparty;
    bool public rejectInitialPush = true;

    constructor(PromiseBond bond_, address counterparty_) {
        bond = bond_;
        counterparty = counterparty_;
    }

    function allowClaim() external {
        rejectInitialPush = false;
    }

    receive() external payable {
        if (rejectInitialPush) revert("defer me");
        // Attempt to re-enter claimRefund and declarePromise during claimRefund callback
        (bool ok1, bytes memory err1) =
            address(bond).call(abi.encodeWithSelector(PromiseBond.claimRefund.selector, payable(address(0))));
        require(!ok1 && bytes4(err1) == PromiseBond.Reentrant.selector, "claimRefund reentry not blocked");

        (bool ok2, bytes memory err2) = address(bond)
            .call(
                abi.encodeWithSelector(
                    PromiseBond.declarePromise.selector,
                    keccak256("claim-reenter"),
                    counterparty,
                    uint64(block.timestamp + 1 days)
                )
            );
        require(!ok2 && bytes4(err2) == PromiseBond.Reentrant.selector, "declarePromise reentry not blocked");
    }
}

contract NonRegistryContract {
    function foo() external pure returns (uint256) {
        return 42;
    }
}

contract ForceFeeder {
    constructor(address payable target) payable {
        selfdestruct(target);
    }
}

contract PromiseBondTest is Test {
    PromiseBond bond;
    AgentReputation rep;
    MockAgentID registry;

    address alice = makeAddr("alice"); // Agent ID holder
    address bob = makeAddr("bob"); // Agent ID holder
    address dave = makeAddr("dave"); // Agent ID holder
    address carol = makeAddr("carol"); // not a holder

    address constant DEAD = 0x000000000000000000000000000000000000dEaD;
    bytes32 constant TASK = keccak256("deliver the thing");
    bytes32 constant TASK_2 = keccak256("deliver the second thing");
    bytes32 constant TASK_3 = keccak256("deliver the third thing");

    function setUp() public {
        // Set a realistic timestamp so subtraction / bounds math never underflows
        vm.warp(1_700_000_000);
        registry = new MockAgentID();
        bond = new PromiseBond(address(registry));
        rep = bond.reputation();
        registry.mint(alice);
        registry.mint(bob);
        registry.mint(dave);
        vm.deal(alice, 10 ether);
        vm.deal(bob, 10 ether);
        vm.deal(dave, 10 ether);
    }

    function _declare(address promiser, address counterparty, uint256 stake, uint64 deadline)
        internal
        returns (uint256)
    {
        return _declareWithHash(promiser, counterparty, TASK, stake, deadline);
    }

    function _declareWithHash(address promiser, address counterparty, bytes32 taskHash, uint256 stake, uint64 deadline)
        internal
        returns (uint256)
    {
        vm.prank(promiser);
        return bond.declarePromise{value: stake}(taskHash, counterparty, deadline);
    }

    function _deadline() internal view returns (uint64) {
        return uint64(block.timestamp + 1 days);
    }

    // ---- constructor ----

    function test_RevertConstructorZeroAddress() public {
        vm.expectRevert(PromiseBond.InvalidRegistry.selector);
        new PromiseBond(address(0));
    }

    function test_RevertConstructorEOA() public {
        vm.expectRevert(PromiseBond.InvalidRegistry.selector);
        new PromiseBond(alice);
    }

    function test_RevertConstructorNonRegistryContract() public {
        NonRegistryContract bad = new NonRegistryContract();
        vm.expectRevert();
        new PromiseBond(address(bad));
    }

    // ---- declarePromise ----

    function test_DeclareNoStake() public {
        vm.expectEmit(true, true, true, true);
        emit PromiseBond.PromiseDeclared(0, alice, bob, TASK, _deadline(), 0);
        uint256 id = _declare(alice, bob, 0, _deadline());
        assertEq(id, 0);
        assertEq(bond.promiseCount(), 1);
        assertEq(bond.totalOpenStake(), 0);
        assertTrue(bond.usedTaskHash(alice, TASK));

        PromiseBond.Promise memory p = bond.getPromise(0);
        assertEq(p.promiser, alice);
        assertEq(p.counterparty, bob);
        assertEq(p.taskHash, TASK);
        assertEq(p.stake, 0);
        assertEq(p.createdBlock, uint64(block.number));
        assertEq(uint8(p.status), uint8(PromiseBond.Status.Open));
    }

    function test_DeclareWithStake() public {
        uint256 id = _declare(alice, bob, 1 ether, _deadline());
        assertEq(bond.getPromise(id).stake, 1 ether);
        assertEq(address(bond).balance, 1 ether);
        assertEq(bond.totalOpenStake(), 1 ether);
    }

    function test_RevertDeclareEmptyTaskHash() public {
        vm.expectRevert(PromiseBond.EmptyTaskHash.selector);
        _declareWithHash(alice, bob, bytes32(0), 0, _deadline());
    }

    function test_RevertDeclareDuplicateTaskHashSamePromiser() public {
        _declareWithHash(alice, bob, TASK, 0, _deadline());

        vm.expectRevert(PromiseBond.DuplicateTaskHash.selector);
        _declareWithHash(alice, bob, TASK, 0, _deadline());

        // Different promiser CAN use the same taskHash
        uint256 bobId = _declareWithHash(bob, alice, TASK, 0, _deadline());
        assertEq(bobId, 1);
        assertTrue(bond.usedTaskHash(bob, TASK));
    }

    function test_RevertDeclareNonHolderPromiser() public {
        vm.expectRevert(abi.encodeWithSelector(PromiseBond.NotAgentIdHolder.selector, carol));
        _declare(carol, bob, 0, _deadline());
    }

    function test_RevertDeclareNonHolderCounterparty() public {
        vm.expectRevert(abi.encodeWithSelector(PromiseBond.CounterpartyNotAgentIdHolder.selector, carol));
        _declare(alice, carol, 0, _deadline());
    }

    function test_RevertDeclareSelfPromise() public {
        vm.expectRevert(PromiseBond.SelfPromise.selector);
        _declare(alice, alice, 0, _deadline());
    }

    function test_RevertDeclareDeadlineTooSoon() public {
        uint64 nowTs = uint64(block.timestamp);
        uint64 belowMin = uint64(block.timestamp + bond.MIN_DEADLINE() - 1);

        vm.expectRevert(PromiseBond.DeadlineTooSoon.selector);
        _declare(alice, bob, 0, nowTs);

        vm.expectRevert(PromiseBond.DeadlineTooSoon.selector);
        _declare(alice, bob, 0, nowTs - 1);

        vm.expectRevert(PromiseBond.DeadlineTooSoon.selector);
        _declare(alice, bob, 0, belowMin);
    }

    function test_RevertDeclareDeadlineTooFar() public {
        uint64 aboveMax = uint64(block.timestamp + bond.MAX_DEADLINE() + 1);

        vm.expectRevert(PromiseBond.DeadlineTooFar.selector);
        _declare(alice, bob, 0, aboveMax);

        vm.expectRevert(PromiseBond.DeadlineTooFar.selector);
        _declare(alice, bob, 0, type(uint64).max);
    }

    function test_DeclareAtExactDeadlineBounds() public {
        uint64 minD = uint64(block.timestamp + bond.MIN_DEADLINE());
        uint64 maxD = uint64(block.timestamp + bond.MAX_DEADLINE());

        uint256 id1 = _declareWithHash(alice, bob, TASK, 0, minD);
        uint256 id2 = _declareWithHash(alice, bob, TASK_2, 0, maxD);

        assertEq(bond.getPromise(id1).deadline, minD);
        assertEq(bond.getPromise(id2).deadline, maxD);
    }

    // ---- attest ----

    function test_RevertSameBlockAttest() public {
        uint256 id = _declare(alice, bob, 0, _deadline());

        vm.expectRevert(abi.encodeWithSelector(PromiseBond.SameBlockAttest.selector, id));
        vm.prank(bob);
        bond.attest(id);

        // Next block succeeds
        vm.roll(block.number + 1);
        vm.prank(bob);
        bond.attest(id);
        assertEq(uint8(bond.getPromise(id).status), uint8(PromiseBond.Status.Kept));
    }

    function test_Attest() public {
        uint256 id = _declare(alice, bob, 0, _deadline());
        vm.roll(block.number + 1);

        vm.expectEmit(true, true, true, true);
        emit AgentReputation.KeptRecorded(alice, bob, false);
        vm.expectEmit(true, true, true, true);
        emit PromiseBond.PromiseAttested(id, alice, bob, 0);

        vm.prank(bob);
        bond.attest(id);

        assertEq(uint8(bond.getPromise(id).status), uint8(PromiseBond.Status.Kept));
        (uint256 kept, uint256 broken, uint256 bondedKept, uint256 scoreBps) = rep.scoreOf(alice);
        assertEq(kept, 1);
        assertEq(broken, 0);
        assertEq(bondedKept, 0);
        assertEq(scoreBps, 10000);
    }

    function test_AttestReturnsStakeAndCountsBonded() public {
        uint256 id = _declare(alice, bob, 1 ether, _deadline());
        uint256 before = alice.balance;
        vm.roll(block.number + 1);

        vm.expectEmit(true, true, true, true);
        emit AgentReputation.KeptRecorded(alice, bob, true);
        vm.expectEmit(true, true, true, true);
        emit PromiseBond.PromiseAttested(id, alice, bob, 1 ether);

        vm.prank(bob);
        bond.attest(id);

        assertEq(alice.balance, before + 1 ether);
        assertEq(address(bond).balance, 0);
        assertEq(bond.totalOpenStake(), 0);
        (,, uint256 bondedKept,) = rep.scoreOf(alice);
        assertEq(bondedKept, 1);
    }

    function test_MinBondThreshold() public {
        // 1 wei: escrowed & refunded, increments kept, NOT bondedKept
        uint256 id1 = _declareWithHash(alice, bob, TASK, 1 wei, _deadline());
        // 0.000999 ether (below 0.001 ether MIN_BOND): escrowed & refunded, NOT bondedKept
        uint256 id2 = _declareWithHash(alice, bob, TASK_2, 0.000999 ether, _deadline());
        // 0.001 ether (exact MIN_BOND): increments bondedKept
        uint256 id3 = _declareWithHash(alice, bob, TASK_3, 0.001 ether, _deadline());

        assertEq(bond.totalOpenStake(), 1 wei + 0.000999 ether + 0.001 ether);
        uint256 aliceBefore = alice.balance;

        vm.roll(block.number + 1);

        vm.prank(bob);
        bond.attest(id1);
        (uint256 kept1,, uint256 bonded1,) = rep.scoreOf(alice);
        assertEq(kept1, 1);
        assertEq(bonded1, 0);

        vm.prank(bob);
        bond.attest(id2);
        (uint256 kept2,, uint256 bonded2,) = rep.scoreOf(alice);
        assertEq(kept2, 2);
        assertEq(bonded2, 0);

        vm.prank(bob);
        bond.attest(id3);
        (uint256 kept3,, uint256 bonded3,) = rep.scoreOf(alice);
        assertEq(kept3, 3);
        assertEq(bonded3, 1);

        assertEq(alice.balance, aliceBefore + 1 wei + 0.000999 ether + 0.001 ether);
        assertEq(bond.totalOpenStake(), 0);
        assertEq(address(bond).balance, 0);
    }

    function test_RevertAttestNotCounterparty() public {
        uint256 id = _declare(alice, bob, 0, _deadline());
        vm.roll(block.number + 1);
        vm.expectRevert(abi.encodeWithSelector(PromiseBond.NotCounterparty.selector, alice));
        vm.prank(alice);
        bond.attest(id);
    }

    function test_RevertAttestAfterDeadline() public {
        uint256 id = _declare(alice, bob, 0, _deadline());
        vm.roll(block.number + 1);
        vm.warp(block.timestamp + 2 days);
        vm.expectRevert(abi.encodeWithSelector(PromiseBond.DeadlinePassed.selector, id));
        vm.prank(bob);
        bond.attest(id);
    }

    function test_AttestAtExactDeadline() public {
        uint64 d = _deadline();
        uint256 id = _declare(alice, bob, 0, d);
        vm.roll(block.number + 1);
        vm.warp(d);
        vm.prank(bob);
        bond.attest(id);
        assertEq(uint8(bond.getPromise(id).status), uint8(PromiseBond.Status.Kept));
    }

    // ---- push-refund fallback & claimRefund (HS-02) ----

    function test_PromiserRejectsReceive_AttestDefersRefund_ClaimRecovers() public {
        RejectingReceiver r = new RejectingReceiver();
        registry.mint(address(r));
        vm.deal(address(r), 1 ether);

        vm.prank(address(r));
        uint256 id = bond.declarePromise{value: 1 ether}(TASK, bob, _deadline());
        vm.roll(block.number + 1);

        vm.expectEmit(true, true, false, true);
        emit PromiseBond.RefundDeferred(id, address(r), 1 ether);
        vm.expectEmit(true, true, true, true);
        emit PromiseBond.PromiseAttested(id, address(r), bob, 0);

        vm.prank(bob);
        bond.attest(id);

        // Promise is Kept, reputation updated, stake moved to pendingRefunds
        assertEq(uint8(bond.getPromise(id).status), uint8(PromiseBond.Status.Kept));
        (uint256 kept,, uint256 bondedKept,) = rep.scoreOf(address(r));
        assertEq(kept, 1);
        assertEq(bondedKept, 1);
        assertEq(bond.totalOpenStake(), 0);
        assertEq(bond.pendingRefunds(address(r)), 1 ether);
        assertEq(bond.totalPendingRefunds(), 1 ether);
        assertEq(address(bond).balance, 1 ether);

        // Promiser recovers funds to an arbitrary recipient via claimRefund
        address payable recovery = payable(makeAddr("recovery"));
        vm.expectEmit(true, true, false, true);
        emit PromiseBond.RefundClaimed(address(r), recovery, 1 ether);

        vm.prank(address(r));
        bond.claimRefund(recovery);

        assertEq(recovery.balance, 1 ether);
        assertEq(bond.pendingRefunds(address(r)), 0);
        assertEq(bond.totalPendingRefunds(), 0);
        assertEq(address(bond).balance, 0);
    }

    function test_PromiserGasGuzzler_AttestDefersRefund_ClaimRecovers() public {
        GasGuzzlingReceiver g = new GasGuzzlingReceiver();
        registry.mint(address(g));
        vm.deal(address(g), 0.5 ether);

        vm.prank(address(g));
        uint256 id = bond.declarePromise{value: 0.5 ether}(TASK, bob, _deadline());
        vm.roll(block.number + 1);

        vm.expectEmit(true, true, false, true);
        emit PromiseBond.RefundDeferred(id, address(g), 0.5 ether);
        vm.expectEmit(true, true, true, true);
        emit PromiseBond.PromiseAttested(id, address(g), bob, 0);

        vm.prank(bob);
        bond.attest(id);

        assertEq(uint8(bond.getPromise(id).status), uint8(PromiseBond.Status.Kept));
        assertEq(bond.pendingRefunds(address(g)), 0.5 ether);
        assertEq(bond.totalPendingRefunds(), 0.5 ether);

        // Gas guzzler can even claim back to itself (address(0) => msg.sender) with full gas
        vm.expectEmit(true, true, false, true);
        emit PromiseBond.RefundClaimed(address(g), address(g), 0.5 ether);

        vm.prank(address(g));
        bond.claimRefund(payable(address(0)));

        assertEq(address(g).balance, 0.5 ether);
        assertEq(bond.pendingRefunds(address(g)), 0);
        assertEq(bond.totalPendingRefunds(), 0);
        assertEq(g.sink(), 50);
    }

    function test_RevertClaimRefundNothingToClaim() public {
        vm.expectRevert(PromiseBond.NothingToClaim.selector);
        vm.prank(alice);
        bond.claimRefund(payable(alice));
    }

    function test_RevertClaimRefundToRejectingTarget() public {
        RejectingReceiver r = new RejectingReceiver();
        registry.mint(address(r));
        vm.deal(address(r), 0.1 ether);

        vm.prank(address(r));
        uint256 id = bond.declarePromise{value: 0.1 ether}(TASK, bob, _deadline());
        vm.roll(block.number + 1);
        vm.prank(bob);
        bond.attest(id);

        // Claiming back to itself (which reverts on receive) reverts cleanly without losing balance
        vm.expectRevert(PromiseBond.TransferFailed.selector);
        vm.prank(address(r));
        bond.claimRefund(payable(address(0)));

        assertEq(bond.pendingRefunds(address(r)), 0.1 ether);
        assertEq(bond.totalPendingRefunds(), 0.1 ether);
    }

    // ---- reentrancy guard on declarePromise (HS-06) ----

    function test_ReentrancyIntoDeclarePromiseBlockedDuringAttest() public {
        ReenteringPromiser attacker = new ReenteringPromiser(bond, bob);
        registry.mint(address(attacker));
        vm.deal(address(attacker), 1 ether);

        vm.prank(address(attacker));
        uint256 id = bond.declarePromise{value: 1 ether}(TASK, bob, _deadline());
        vm.roll(block.number + 1);

        // During attest, push refund invokes attacker.receive(), which attempts to call
        // declarePromise. nonReentrant blocks it -> push fails -> refund is safely deferred.
        vm.expectEmit(true, true, false, true);
        emit PromiseBond.RefundDeferred(id, address(attacker), 1 ether);
        vm.expectEmit(true, true, true, true);
        emit PromiseBond.PromiseAttested(id, address(attacker), bob, 0);

        vm.prank(bob);
        bond.attest(id);

        assertEq(bond.promiseCount(), 1);
        assertEq(uint8(bond.getPromise(id).status), uint8(PromiseBond.Status.Kept));
        assertEq(bond.pendingRefunds(address(attacker)), 1 ether);
        assertEq(bond.totalPendingRefunds(), 1 ether);
    }

    function test_ReturnBombReceiverCannotGriefAttest() public {
        ReturnBombReceiver bomber = new ReturnBombReceiver();
        registry.mint(address(bomber));
        vm.deal(address(bomber), 0.2 ether);

        vm.prank(address(bomber));
        uint256 id = bond.declarePromise{value: 0.2 ether}(TASK, bob, _deadline());
        vm.roll(block.number + 1);

        // Even when the receiver returns 64 KB of data within the 30k gas cap,
        // the 0-returndata assembly call ignores the return bomb cleanly.
        uint256 gasBefore = gasleft();
        vm.prank(bob);
        bond.attest(id);
        uint256 gasUsed = gasBefore - gasleft();

        assertLt(gasUsed, 300_000);
        assertEq(uint8(bond.getPromise(id).status), uint8(PromiseBond.Status.Kept));
        assertEq(address(bomber).balance, 0.2 ether);
        assertEq(bond.pendingRefunds(address(bomber)), 0);
        assertEq(bond.totalPendingRefunds(), 0);
    }

    function test_ReentrancyDuringClaimRefundBlocked() public {
        ReenteringClaimer claimer = new ReenteringClaimer(bond, bob);
        registry.mint(address(claimer));
        vm.deal(address(claimer), 0.3 ether);

        vm.prank(address(claimer));
        uint256 id = bond.declarePromise{value: 0.3 ether}(TASK, bob, _deadline());
        vm.roll(block.number + 1);

        vm.prank(bob);
        bond.attest(id);
        assertEq(bond.pendingRefunds(address(claimer)), 0.3 ether);

        claimer.allowClaim();
        vm.prank(address(claimer));
        bond.claimRefund(payable(address(0)));

        assertEq(address(claimer).balance, 0.3 ether);
        assertEq(bond.pendingRefunds(address(claimer)), 0);
        assertEq(bond.totalPendingRefunds(), 0);
        assertEq(bond.promiseCount(), 1);
    }

    // ---- expire ----

    function test_ExpireBurnsStake() public {
        uint256 id = _declare(alice, bob, 1 ether, _deadline());
        uint256 deadBefore = DEAD.balance;

        vm.warp(block.timestamp + 2 days);

        vm.expectEmit(true, true, true, true);
        emit PromiseBond.PromiseExpired(id, alice, bob, 1 ether);

        bond.expire(id); // permissionless: called by an unrelated EOA

        assertEq(uint8(bond.getPromise(id).status), uint8(PromiseBond.Status.Broken));
        assertEq(DEAD.balance, deadBefore + 1 ether);
        assertEq(address(bond).balance, 0);
        assertEq(bond.totalOpenStake(), 0);

        (uint256 kept, uint256 broken, uint256 bondedKept, uint256 scoreBps) = rep.scoreOf(alice);
        assertEq(kept, 0);
        assertEq(broken, 1);
        assertEq(bondedKept, 0);
        assertEq(scoreBps, 0);
    }

    function test_ExpireNoStake() public {
        uint256 id = _declare(alice, bob, 0, _deadline());
        vm.warp(block.timestamp + 2 days);

        vm.expectEmit(true, true, true, true);
        emit PromiseBond.PromiseExpired(id, alice, bob, 0);

        bond.expire(id);
        assertEq(uint8(bond.getPromise(id).status), uint8(PromiseBond.Status.Broken));
    }

    function test_RevertExpireBeforeDeadline() public {
        uint256 id = _declare(alice, bob, 0, _deadline());
        vm.expectRevert(abi.encodeWithSelector(PromiseBond.DeadlineNotPassed.selector, id));
        bond.expire(id);
    }

    // ---- burnSurplus (HS-09) ----

    function test_BurnSurplusPreservesOpenStakeAndPendingRefunds() public {
        // 1. Open promise stake
        _declareWithHash(alice, bob, TASK, 1 ether, _deadline());

        // 2. Pending refund
        RejectingReceiver r = new RejectingReceiver();
        registry.mint(address(r));
        vm.deal(address(r), 0.5 ether);
        vm.prank(address(r));
        uint256 rId = bond.declarePromise{value: 0.5 ether}(TASK, bob, _deadline());
        vm.roll(block.number + 1);
        vm.prank(bob);
        bond.attest(rId);

        // No surplus yet -> reverts
        vm.expectRevert(PromiseBond.NoSurplus.selector);
        bond.burnSurplus();

        // Force-feed 0.25 ether via selfdestruct
        new ForceFeeder{value: 0.25 ether}(payable(address(bond)));
        assertEq(address(bond).balance, 1.75 ether);

        uint256 deadBefore = DEAD.balance;
        vm.expectEmit(false, false, false, true);
        emit PromiseBond.SurplusBurned(0.25 ether);
        bond.burnSurplus();

        assertEq(DEAD.balance, deadBefore + 0.25 ether);
        assertEq(address(bond).balance, 1.5 ether);
        assertEq(bond.totalOpenStake(), 1 ether);
        assertEq(bond.totalPendingRefunds(), 0.5 ether);

        // Second call reverts NoSurplus
        vm.expectRevert(PromiseBond.NoSurplus.selector);
        bond.burnSurplus();
    }

    // ---- resolution is final ----

    function test_RevertDoubleResolve() public {
        uint256 id = _declare(alice, bob, 0, _deadline());
        vm.roll(block.number + 1);
        vm.prank(bob);
        bond.attest(id);

        vm.expectRevert(abi.encodeWithSelector(PromiseBond.PromiseNotOpen.selector, id));
        bond.expire(id);

        vm.expectRevert(abi.encodeWithSelector(PromiseBond.PromiseNotOpen.selector, id));
        vm.prank(bob);
        bond.attest(id);
    }

    function test_RevertInvalidPromiseId() public {
        vm.expectRevert(abi.encodeWithSelector(PromiseBond.InvalidPromise.selector, 0));
        bond.attest(0);
        vm.expectRevert(abi.encodeWithSelector(PromiseBond.InvalidPromise.selector, 0));
        bond.expire(0);
        vm.expectRevert(abi.encodeWithSelector(PromiseBond.InvalidPromise.selector, 0));
        bond.getPromise(0);
    }

    // ---- reputation & profileOf ----

    function test_ScoreEmptyIsZero() public view {
        (uint256 kept, uint256 broken, uint256 bondedKept, uint256 scoreBps) = rep.scoreOf(carol);
        assertEq(kept, 0);
        assertEq(broken, 0);
        assertEq(bondedKept, 0);
        assertEq(scoreBps, 0);

        (uint256 pKept, uint256 pBroken, uint256 pBondedKept, uint256 pUnique, uint256 pAttested, uint256 pScoreBps) =
            rep.profileOf(carol);
        assertEq(pKept, 0);
        assertEq(pBroken, 0);
        assertEq(pBondedKept, 0);
        assertEq(pUnique, 0);
        assertEq(pAttested, 0);
        assertEq(pScoreBps, 0);
    }

    function test_ScoreRatioBasisPoints() public {
        // one kept + one broken => 5000 bps
        uint256 kept = _declareWithHash(alice, bob, TASK, 0, _deadline());
        uint256 broke = _declareWithHash(alice, bob, TASK_2, 0, _deadline());
        vm.roll(block.number + 1);
        vm.prank(bob);
        bond.attest(kept);
        vm.warp(block.timestamp + 2 days);
        bond.expire(broke);

        (,,, uint256 scoreBps) = rep.scoreOf(alice);
        assertEq(scoreBps, 5000);
    }

    function test_ReputationSignals_UniqueCounterparties_AttestedCount_ProfileOf() public {
        // Two kept promises for alice with bob, one kept with dave, one broken with bob
        uint256 id1 = _declareWithHash(alice, bob, TASK, 0.001 ether, _deadline());
        uint256 id2 = _declareWithHash(alice, bob, TASK_2, 0, _deadline());
        uint256 id3 = _declareWithHash(alice, dave, TASK_3, 0.01 ether, _deadline());
        uint256 id4 = _declareWithHash(alice, bob, keccak256("broken-task"), 0, _deadline());

        // Also have bob declare a promise attested by alice so alice.attestedCount == 1
        uint256 bobId = _declareWithHash(bob, alice, TASK, 0, _deadline());

        vm.roll(block.number + 1);

        vm.prank(bob);
        bond.attest(id1);
        assertEq(rep.uniqueCounterparties(alice), 1);
        assertTrue(rep.hasKeptWith(alice, bob));
        assertFalse(rep.hasKeptWith(alice, dave));
        assertEq(rep.attestedCount(bob), 1);

        // Second kept with same counterparty bob -> uniqueCounterparties stays 1, attestedCount becomes 2
        vm.prank(bob);
        bond.attest(id2);
        assertEq(rep.uniqueCounterparties(alice), 1);
        assertEq(rep.attestedCount(bob), 2);

        // Kept with second counterparty dave -> uniqueCounterparties becomes 2
        vm.prank(dave);
        bond.attest(id3);
        assertEq(rep.uniqueCounterparties(alice), 2);
        assertTrue(rep.hasKeptWith(alice, dave));
        assertEq(rep.attestedCount(dave), 1);

        // Alice attests bob's promise
        vm.prank(alice);
        bond.attest(bobId);
        assertEq(rep.attestedCount(alice), 1);

        // Expire alice's 4th promise
        vm.warp(block.timestamp + 2 days);
        bond.expire(id4);

        // Verify profileOf(alice): 3 kept, 1 broken, 2 bondedKept, 2 uniqueCounterparties, 1 attestedCount, 7500 bps
        (
            uint256 kept_,
            uint256 broken_,
            uint256 bondedKept_,
            uint256 uniqueCounterparties_,
            uint256 attestedCount_,
            uint256 scoreBps
        ) = rep.profileOf(alice);
        assertEq(kept_, 3);
        assertEq(broken_, 1);
        assertEq(bondedKept_, 2);
        assertEq(uniqueCounterparties_, 2);
        assertEq(attestedCount_, 1);
        assertEq(scoreBps, 7500);
    }

    function test_RevertDirectReputationWrite() public {
        vm.expectRevert(AgentReputation.OnlyBondContract.selector);
        rep.recordKept(alice, bob, false);
        vm.expectRevert(AgentReputation.OnlyBondContract.selector);
        rep.recordBroken(alice);
    }
}
