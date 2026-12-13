// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {IAccessControl} from "@openzeppelin/contracts/access/IAccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {TestCOAL} from "./mocks/TestCOAL.sol";
import {ResearchEscrow} from "../src/ResearchEscrow.sol";

contract ResearchEscrowTest is Test {
    TestCOAL coal;
    ResearchEscrow esc;
    address admin = address(0xA11CE);
    address arbiter = address(0xA4B1);
    address guardian = address(0x6A2D);
    address requester = address(0xC1);
    address solver = address(0x501);
    address mallory = address(0xBAD);
    bytes32 constant REF = keccak256("request-uuid-1");
    bytes32 constant WORK = keccak256("submission-1");
    uint256 constant AMT = 500e18;
    uint64 constant REVIEW = 7 days;
    uint64 constant ARB = 30 days;
    uint64 deadline;

    function setUp() public {
        vm.warp(1_000_000);
        deadline = uint64(block.timestamp + 10 days);
        coal = new TestCOAL();
        esc = new ResearchEscrow(coal, admin, REVIEW, ARB);
        vm.startPrank(admin);
        esc.grantRole(esc.ARBITER_ROLE(), arbiter);
        esc.grantRole(esc.GUARDIAN_ROLE(), guardian);
        vm.stopPrank();
        coal.mint(requester, 10_000e18);
        coal.mint(mallory, 10_000e18);
        vm.prank(requester);
        coal.approve(address(esc), type(uint256).max);
        vm.prank(mallory);
        coal.approve(address(esc), type(uint256).max);
    }

    // ------------------------------------------------------------------ helpers

    function _fund() internal returns (bytes32 id) {
        vm.prank(requester);
        id = esc.fund(REF, AMT, deadline);
    }

    function _assigned() internal returns (bytes32 id) {
        id = _fund();
        vm.prank(requester);
        esc.assign(id, solver);
    }

    function _submitted() internal returns (bytes32 id) {
        id = _assigned();
        vm.prank(solver);
        esc.submit(id, WORK);
    }

    function _status(bytes32 id) internal view returns (ResearchEscrow.Status s) {
        (,,,,,, s) = esc.escrows(id);
    }

    function _assertBurned(bytes32 id, uint256 supplyBefore) internal view {
        assertEq(uint256(_status(id)), uint256(ResearchEscrow.Status.Burned));
        assertEq(coal.totalSupply(), supplyBefore - AMT, "escrow is destroyed, not paid to anyone");
        assertEq(coal.balanceOf(address(esc)), 0);
        assertEq(coal.balanceOf(solver), 0);
        assertEq(coal.balanceOf(admin), 0);
    }

    function _assertRefunded(bytes32 id) internal view {
        assertEq(uint256(_status(id)), uint256(ResearchEscrow.Status.Refunded));
        assertEq(coal.balanceOf(requester), 10_000e18);
        assertEq(coal.balanceOf(address(esc)), 0);
    }

    // ------------------------------------------------------------------ funding

    function test_fundLocksCoalUnderAnIdTiedToTheRequester() public {
        bytes32 id = _fund();
        assertEq(id, keccak256(abi.encode(requester, REF)));
        assertEq(coal.balanceOf(address(esc)), AMT);
        assertEq(uint256(_status(id)), uint256(ResearchEscrow.Status.Funded));
    }

    function test_someoneElseUsingTheSameRefCannotSquatIt() public {
        vm.prank(mallory);
        bytes32 theirs = esc.fund(REF, 1, deadline);
        assertTrue(theirs != _fund());
    }

    function test_rejectsZeroAmountBadDeadlineAndReuse() public {
        vm.startPrank(requester);
        vm.expectRevert(ResearchEscrow.ZeroAmount.selector);
        esc.fund(REF, 0, deadline);
        vm.expectRevert(ResearchEscrow.BadDeadline.selector);
        esc.fund(REF, AMT, uint64(block.timestamp));
        vm.expectRevert(ResearchEscrow.BadDeadline.selector);
        esc.fund(REF, AMT, uint64(block.timestamp + 366 days));
        esc.fund(REF, AMT, deadline);
        vm.expectRevert(ResearchEscrow.AlreadyExists.selector);
        esc.fund(REF, AMT, deadline);
        vm.stopPrank();
    }

    // ------------------------------------------------------------------ assignment and submission

    function test_onlyTheRequesterAssignsOnceAndNeverThemselves() public {
        bytes32 id = _fund();
        vm.prank(mallory);
        vm.expectRevert(ResearchEscrow.NotAllowed.selector);
        esc.assign(id, mallory);
        vm.startPrank(requester);
        vm.expectRevert(ResearchEscrow.NotAllowed.selector);
        esc.assign(id, requester);
        vm.expectRevert(ResearchEscrow.ZeroAddress.selector);
        esc.assign(id, address(0));
        esc.assign(id, solver);
        vm.expectRevert(ResearchEscrow.AlreadyAssigned.selector);
        esc.assign(id, mallory);
        vm.stopPrank();
    }

    function test_onlyTheAssignedSolverSubmitsOnTimeAndOnce() public {
        bytes32 id = _assigned();
        vm.prank(mallory);
        vm.expectRevert(ResearchEscrow.NotAllowed.selector);
        esc.submit(id, WORK);
        vm.prank(solver);
        vm.expectRevert(ResearchEscrow.ZeroAmount.selector);
        esc.submit(id, bytes32(0));
        vm.warp(deadline);
        vm.prank(solver);
        esc.submit(id, WORK);
        vm.prank(solver);
        vm.expectRevert(ResearchEscrow.WrongState.selector);
        esc.submit(id, WORK);
    }

    function test_lateSubmissionIsRefused() public {
        bytes32 id = _assigned();
        vm.warp(uint256(deadline) + 1);
        vm.prank(solver);
        vm.expectRevert(ResearchEscrow.TooLate.selector);
        esc.submit(id, WORK);
    }

    // ------------------------------------------------------------------ accept and burn

    function test_acceptanceBurnsTheCoalAndPaysNobody() public {
        bytes32 id = _submitted();
        uint256 supply = coal.totalSupply();
        vm.prank(requester);
        esc.accept(id);
        _assertBurned(id, supply);
    }

    function test_onlyTheRequesterAcceptsAndOnlySubmittedWork() public {
        bytes32 id = _assigned();
        vm.prank(requester);
        vm.expectRevert(ResearchEscrow.WrongState.selector);
        esc.accept(id);
        vm.prank(solver);
        esc.submit(id, WORK);
        vm.prank(solver);
        vm.expectRevert(ResearchEscrow.NotAllowed.selector);
        esc.accept(id);
        vm.prank(arbiter);
        vm.expectRevert(ResearchEscrow.NotAllowed.selector);
        esc.accept(id);
    }

    function test_nothingHappensTwice() public {
        bytes32 id = _submitted();
        vm.startPrank(requester);
        esc.accept(id);
        vm.expectRevert(ResearchEscrow.WrongState.selector);
        esc.accept(id);
        vm.expectRevert(ResearchEscrow.WrongState.selector);
        esc.refund(id);
        vm.stopPrank();
    }

    // ------------------------------------------------------------------ cancel and refund

    function test_requesterCancelsOnlyWhileNobodyIsAssigned() public {
        bytes32 id = _fund();
        vm.prank(mallory);
        vm.expectRevert(ResearchEscrow.NotAllowed.selector);
        esc.cancel(id);
        vm.prank(requester);
        esc.cancel(id);
        _assertRefunded(id);
    }

    function test_cannotCancelOnceASolverIsWorking() public {
        bytes32 id = _assigned();
        vm.prank(requester);
        vm.expectRevert(ResearchEscrow.AlreadyAssigned.selector);
        esc.cancel(id);
    }

    function test_expiredWithoutWorkRefundsTheRequesterWhoeverCalls() public {
        bytes32 id = _assigned();
        vm.warp(deadline);
        vm.expectRevert(ResearchEscrow.TooEarly.selector);
        esc.refund(id);
        vm.warp(uint256(deadline) + 1);
        vm.prank(mallory);
        esc.refund(id);
        _assertRefunded(id);
        assertEq(coal.balanceOf(mallory), 10_000e18);
    }

    function test_submittedWorkCannotBeRefundedByJustWaitingForTheDeadline() public {
        bytes32 id = _submitted();
        vm.warp(uint256(deadline) + 1);
        vm.prank(requester);
        vm.expectRevert(ResearchEscrow.TooEarly.selector);
        esc.refund(id);
    }

    function test_silenceAfterSubmissionRefundsOnlyAfterReviewAndArbitrationWindows() public {
        bytes32 id = _submitted();
        uint256 at = block.timestamp;
        vm.warp(at + REVIEW + ARB);
        vm.expectRevert(ResearchEscrow.TooEarly.selector);
        esc.refund(id);
        vm.warp(at + REVIEW + ARB + 1);
        esc.refund(id);
        _assertRefunded(id);
    }

    // ------------------------------------------------------------------ disputes

    function test_requesterDisputesAtOnceButSolverMustWaitOutTheReviewWindow() public {
        bytes32 id = _submitted();
        uint256 at = block.timestamp;
        vm.prank(mallory);
        vm.expectRevert(ResearchEscrow.NotAllowed.selector);
        esc.dispute(id);
        vm.prank(solver);
        vm.expectRevert(ResearchEscrow.TooEarly.selector);
        esc.dispute(id);
        vm.warp(at + REVIEW + 1);
        vm.prank(solver);
        esc.dispute(id);
        assertEq(uint256(_status(id)), uint256(ResearchEscrow.Status.Disputed));

        bytes32 other = keccak256("request-uuid-2");
        vm.startPrank(requester);
        bytes32 id2 = esc.fund(other, AMT, uint64(block.timestamp + 1 days));
        esc.assign(id2, solver);
        vm.stopPrank();
        vm.prank(solver);
        esc.submit(id2, WORK);
        vm.prank(requester);
        esc.dispute(id2);
        assertEq(uint256(_status(id2)), uint256(ResearchEscrow.Status.Disputed));
    }

    function test_arbiterDecidesBurnOrRefund() public {
        bytes32 id = _submitted();
        vm.prank(requester);
        esc.dispute(id);
        bytes32 role = esc.ARBITER_ROLE();
        vm.prank(mallory);
        vm.expectRevert(abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, mallory, role));
        esc.resolve(id, true);
        uint256 supply = coal.totalSupply();
        vm.prank(arbiter);
        esc.resolve(id, true);
        _assertBurned(id, supply);
    }

    function test_arbiterCanSideWithTheRequester() public {
        bytes32 id = _submitted();
        vm.prank(requester);
        esc.dispute(id);
        vm.prank(arbiter);
        esc.resolve(id, false);
        _assertRefunded(id);
    }

    function test_arbiterCannotJudgeUndisputedWorkOrTheirOwnCase() public {
        bytes32 id = _submitted();
        vm.prank(arbiter);
        vm.expectRevert(ResearchEscrow.WrongState.selector);
        esc.resolve(id, true);
        vm.startPrank(admin);
        esc.grantRole(esc.ARBITER_ROLE(), requester);
        esc.grantRole(esc.ARBITER_ROLE(), solver);
        vm.stopPrank();
        vm.prank(requester);
        esc.dispute(id);
        vm.prank(requester);
        vm.expectRevert(ResearchEscrow.NotAllowed.selector);
        esc.resolve(id, false);
        vm.prank(solver);
        vm.expectRevert(ResearchEscrow.NotAllowed.selector);
        esc.resolve(id, true);
    }

    function test_requesterCanConcedeADispute() public {
        bytes32 id = _submitted();
        uint256 supply = coal.totalSupply();
        vm.startPrank(requester);
        esc.dispute(id);
        esc.accept(id);
        vm.stopPrank();
        _assertBurned(id, supply);
    }

    function test_anIdleArbiterCannotTrapTheCoal() public {
        bytes32 id = _submitted();
        vm.prank(requester);
        esc.dispute(id);
        uint256 at = block.timestamp;
        vm.warp(at + ARB);
        vm.expectRevert(ResearchEscrow.TooEarly.selector);
        esc.refund(id);
        vm.warp(at + ARB + 1);
        esc.refund(id);
        _assertRefunded(id);
    }

    function test_onceRefundableADisputeCannotReopenIt() public {
        bytes32 id = _submitted();
        vm.warp(block.timestamp + REVIEW + ARB + 1);
        vm.prank(solver);
        vm.expectRevert(ResearchEscrow.TooLate.selector);
        esc.dispute(id);
        esc.refund(id);
        _assertRefunded(id);
    }

    function test_aLateArbiterCannotBurnRefundableCoal() public {
        bytes32 id = _submitted();
        vm.prank(requester);
        esc.dispute(id);
        vm.warp(block.timestamp + ARB + 1);
        vm.prank(arbiter);
        vm.expectRevert(ResearchEscrow.TooLate.selector);
        esc.resolve(id, true);
        esc.refund(id);
        _assertRefunded(id);
    }

    // ------------------------------------------------------------------ pause and config

    function test_pauseStopsNewMoneyButNeverTheExits() public {
        bytes32 id = _submitted();
        vm.prank(guardian);
        esc.pause();
        vm.prank(requester);
        vm.expectRevert(Pausable.EnforcedPause.selector);
        esc.fund(keccak256("x"), AMT, deadline);
        uint256 supply = coal.totalSupply();
        vm.prank(requester);
        esc.accept(id);
        _assertBurned(id, supply);
    }

    function test_onlyAdminUnpauses() public {
        vm.prank(guardian);
        esc.pause();
        vm.prank(guardian);
        vm.expectRevert();
        esc.unpause();
        vm.prank(admin);
        esc.unpause();
        _fund();
    }

    function test_constructorBoundsTheWindows() public {
        vm.expectRevert(ResearchEscrow.ZeroAddress.selector);
        new ResearchEscrow(coal, address(0), REVIEW, ARB);
        vm.expectRevert(ResearchEscrow.OutOfBounds.selector);
        new ResearchEscrow(coal, admin, 0, ARB);
        vm.expectRevert(ResearchEscrow.OutOfBounds.selector);
        new ResearchEscrow(coal, admin, 91 days, ARB);
        vm.expectRevert(ResearchEscrow.OutOfBounds.selector);
        new ResearchEscrow(coal, admin, REVIEW, 181 days);
    }

    function testFuzz_coalIsNeverCreatedOrLost(uint96 amount, bool burn) public {
        amount = uint96(bound(amount, 1, 10_000e18));
        uint256 supply = coal.totalSupply();
        vm.startPrank(requester);
        bytes32 id = esc.fund(REF, amount, deadline);
        esc.assign(id, solver);
        vm.stopPrank();
        vm.prank(solver);
        esc.submit(id, WORK);
        vm.prank(requester);
        if (burn) esc.accept(id);
        else esc.dispute(id);
        if (!burn) {
            vm.prank(arbiter);
            esc.resolve(id, false);
        }
        assertEq(coal.balanceOf(address(esc)), 0);
        assertEq(coal.totalSupply(), burn ? supply - amount : supply);
        assertEq(coal.balanceOf(requester), burn ? 10_000e18 - amount : 10_000e18);
    }
}
