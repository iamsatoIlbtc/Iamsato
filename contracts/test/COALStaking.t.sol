// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {TestCOAL} from "./mocks/TestCOAL.sol";
import {COALStaking} from "../src/COALStaking.sol";

contract COALStakingTest is Test {
    TestCOAL coal;
    COALStaking st;
    address admin = address(0xA11CE);
    address slasher = address(0x51A5);
    address guardian = address(0x6A2D);
    address alice = address(0xA1);
    address mallory = address(0xBAD);
    bytes32 agent = keccak256("agent-1");
    uint256 constant MIN = 10_000e18;
    uint256 constant DELAY = 7 days;

    function setUp() public {
        coal = new TestCOAL();
        st = new COALStaking(coal, admin, MIN, DELAY);
        vm.startPrank(admin);
        st.grantRole(st.SLASHER_ROLE(), slasher);
        st.grantRole(st.GUARDIAN_ROLE(), guardian);
        vm.stopPrank();
        coal.mint(alice, 100_000e18);
        coal.mint(mallory, 100_000e18);
        vm.prank(alice);
        coal.approve(address(st), type(uint256).max);
        vm.prank(mallory);
        coal.approve(address(st), type(uint256).max);
    }

    function test_launchesWithTenThousandMinimumAndSevenDays() public view {
        assertEq(st.minStake(), 10_000e18);
        assertEq(st.unlockDelay(), 7 days);
    }

    function test_eligibleOnlyAtOrAboveTheMinimum() public {
        vm.startPrank(alice);
        st.stake(agent, MIN - 1);
        assertFalse(st.isEligible(agent));
        st.stake(agent, 1);
        assertTrue(st.isEligible(agent));
        vm.stopPrank();
    }

    function test_stakingMoreDoesNotChangeAnythingElse() public {
        vm.startPrank(alice);
        st.stake(agent, MIN);
        st.stake(agent, 50_000e18);
        vm.stopPrank();
        assertEq(st.activeStake(agent), 60_000e18);
        assertEq(coal.balanceOf(address(st)), 60_000e18);
    }

    function test_anAgentBelongsToTheFirstWalletThatStakesForIt() public {
        vm.prank(alice);
        st.stake(agent, MIN);
        vm.prank(mallory);
        vm.expectRevert(COALStaking.NotOwner.selector);
        st.stake(agent, 1e18);
        vm.prank(mallory);
        vm.expectRevert(COALStaking.NotOwner.selector);
        st.requestUnlock(agent, 1e18);
        vm.prank(mallory);
        vm.expectRevert(COALStaking.NotOwner.selector);
        st.withdraw(agent);
    }

    function test_unlockingStopsCountingAtOnceAndPaysAfterTheDelay() public {
        vm.startPrank(alice);
        st.stake(agent, MIN);
        st.requestUnlock(agent, 1e18);
        assertFalse(st.isEligible(agent)); // dropped below the minimum immediately
        vm.expectRevert(COALStaking.StillLocked.selector);
        st.withdraw(agent);
        vm.warp(block.timestamp + DELAY);
        uint256 before = coal.balanceOf(alice);
        st.withdraw(agent);
        assertEq(coal.balanceOf(alice) - before, 1e18);
        vm.expectRevert(COALStaking.NothingToWithdraw.selector);
        st.withdraw(agent);
        vm.stopPrank();
    }

    function test_unlockingInPiecesNeverShortensTheWait() public {
        vm.startPrank(alice);
        st.stake(agent, 20_000e18);
        st.requestUnlock(agent, 5_000e18);
        vm.warp(block.timestamp + DELAY - 1);
        st.requestUnlock(agent, 5_000e18); // restarts the timer for the whole bucket
        vm.warp(block.timestamp + 1);
        vm.expectRevert(COALStaking.StillLocked.selector);
        st.withdraw(agent);
        vm.warp(block.timestamp + DELAY);
        st.withdraw(agent);
        vm.stopPrank();
        assertEq(coal.balanceOf(alice), 100_000e18 - 20_000e18 + 10_000e18);
    }

    function test_cannotUnlockMoreThanIsActive() public {
        vm.startPrank(alice);
        st.stake(agent, MIN);
        vm.expectRevert(COALStaking.NotEnoughActive.selector);
        st.requestUnlock(agent, MIN + 1);
        vm.stopPrank();
    }

    function test_slashingBurnsActiveFirstThenUnlockingAndNobodyIsPaid() public {
        vm.startPrank(alice);
        st.stake(agent, 12_000e18);
        st.requestUnlock(agent, 4_000e18); // 8,000 active, 4,000 unlocking
        vm.stopPrank();
        uint256 supply = coal.totalSupply();
        vm.prank(slasher);
        st.slash(agent, 9_000e18, keccak256("evidence"));
        (, uint128 active, uint128 unlocking,) = st.positions(agent);
        assertEq(active, 0);
        assertEq(unlocking, 3_000e18);
        assertEq(coal.totalSupply(), supply - 9_000e18); // burned, not transferred
        assertEq(coal.balanceOf(slasher), 0);
        assertEq(coal.balanceOf(address(st)), 3_000e18);
    }

    function test_slashingIsRoleGatedAndBounded() public {
        vm.prank(alice);
        st.stake(agent, MIN);
        vm.expectRevert();
        st.slash(agent, 1, keccak256("e"));
        vm.prank(alice); // even the owner cannot slash
        vm.expectRevert();
        st.slash(agent, 1, keccak256("e"));
        vm.prank(slasher);
        vm.expectRevert(COALStaking.SlashTooLarge.selector);
        st.slash(agent, MIN + 1, keccak256("e"));
        vm.prank(slasher);
        vm.expectRevert(COALStaking.ZeroAmount.selector);
        st.slash(agent, 0, keccak256("e"));
    }

    function test_theMinimumIsAdjustableByTheAdminOnlyAndWithinBounds() public {
        vm.prank(alice);
        st.stake(agent, 6_000e18);
        assertFalse(st.isEligible(agent));

        vm.prank(alice);
        vm.expectRevert();
        st.setMinStake(1);

        vm.expectEmit(false, false, false, true);
        emit COALStaking.MinStakeChanged(10_000e18, 5_000e18);
        vm.prank(admin);
        st.setMinStake(5_000e18);
        assertTrue(st.isEligible(agent)); // applies to eligibility at once

        uint256 tooHigh = st.MAX_MIN_STAKE() + 1;
        vm.prank(admin);
        vm.expectRevert(COALStaking.OutOfBounds.selector);
        st.setMinStake(tooHigh);
        vm.prank(admin);
        st.setMinStake(0); // zero is allowed: the project may open mining wide on a testnet
        assertTrue(st.isEligible(agent));
    }

    function test_theUnlockDelayIsAdjustableAndOnlyAffectsLaterRequests() public {
        vm.prank(alice);
        st.stake(agent, MIN);
        vm.prank(alice);
        st.requestUnlock(agent, 1e18); // made under a 7 day delay
        vm.prank(admin);
        st.setUnlockDelay(30 days);
        vm.warp(block.timestamp + DELAY);
        vm.prank(alice);
        st.withdraw(agent); // still 7 days for the earlier request
        vm.prank(alice);
        st.requestUnlock(agent, 1e18);
        vm.warp(block.timestamp + DELAY);
        vm.prank(alice);
        vm.expectRevert(COALStaking.StillLocked.selector);
        st.withdraw(agent);
        vm.prank(admin);
        vm.expectRevert(COALStaking.OutOfBounds.selector);
        st.setUnlockDelay(366 days);
    }

    function test_pauseStopsStakingButNeverWithdrawals() public {
        vm.prank(alice);
        st.stake(agent, MIN);
        vm.prank(alice);
        st.requestUnlock(agent, 1e18);
        vm.prank(guardian);
        st.pause();
        vm.prank(alice);
        vm.expectRevert();
        st.stake(agent, 1e18);
        vm.prank(alice);
        vm.expectRevert();
        st.requestUnlock(agent, 1e18);
        vm.warp(block.timestamp + DELAY);
        vm.prank(alice);
        st.withdraw(agent); // funds are never trapped by a pause
    }

    function test_zeroAmountsAndBadConstructionAreRefused() public {
        vm.prank(alice);
        vm.expectRevert(COALStaking.ZeroAmount.selector);
        st.stake(agent, 0);
        uint256 tooHigh = st.MAX_MIN_STAKE() + 1;
        vm.expectRevert(COALStaking.OutOfBounds.selector);
        new COALStaking(coal, admin, tooHigh, DELAY);
    }

    /// Whatever is staked, unlocked, slashed and withdrawn, the contract holds exactly active + unlocking.
    function testFuzz_theContractAlwaysHoldsWhatItOwes(uint96 stakeAmt, uint96 unlockAmt, uint96 slashAmt) public {
        uint256 s = bound(stakeAmt, 1, 100_000e18);
        uint256 u = bound(unlockAmt, 0, s);
        vm.startPrank(alice);
        st.stake(agent, s);
        if (u > 0) st.requestUnlock(agent, u);
        vm.stopPrank();
        uint256 sl = bound(slashAmt, 0, s);
        if (sl > 0) {
            vm.prank(slasher);
            st.slash(agent, sl, keccak256("e"));
        }
        (, uint128 active, uint128 unlocking,) = st.positions(agent);
        assertEq(coal.balanceOf(address(st)), uint256(active) + unlocking);
        assertEq(uint256(active) + unlocking, s - sl);
    }
}
