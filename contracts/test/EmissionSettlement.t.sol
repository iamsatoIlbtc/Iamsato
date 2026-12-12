// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {ILBTC} from "../src/ILBTC.sol";
import {EmissionSettlement} from "../src/EmissionSettlement.sol";

contract EmissionSettlementTest is Test {
    ILBTC token;
    EmissionSettlement s;
    address admin = address(0xA11CE);
    address settler = address(0x5E77);
    address guardian = address(0x6A2D);
    address alice = address(0xA1);
    address bob = address(0xB2);
    uint256 genesis = 1_800_000_000;
    uint256 constant WINDOW = 1 days;

    function setUp() public {
        vm.warp(genesis);
        token = new ILBTC(admin);
        s = new EmissionSettlement(token, admin, genesis, 2000, WINDOW);
        vm.startPrank(admin);
        token.setMinter(ILBTC.Bucket.Public, address(s));
        s.grantRole(s.SETTLER_ROLE(), settler);
        s.grantRole(s.GUARDIAN_ROLE(), guardian);
        vm.stopPrank();
    }

    // ---- helpers ---------------------------------------------------------------

    function _pair(bytes32 a, bytes32 b) internal pure returns (bytes32) {
        return a < b ? keccak256(abi.encodePacked(a, b)) : keccak256(abi.encodePacked(b, a));
    }

    /// Four leaves: alice mining, bob mining, alice research, bob research.
    function _tree(uint256 epoch, uint256 amtA, uint256 amtB, uint256 resA, uint256 resB)
        internal
        view
        returns (bytes32 root, bytes32[][4] memory proofs, bytes32[4] memory ids)
    {
        ids = [keccak256("r1"), keccak256("r2"), keccak256("r3"), keccak256("r4")];
        bytes32[4] memory l;
        l[0] = s.leaf(epoch, EmissionSettlement.Kind.Mining, ids[0], alice, amtA);
        l[1] = s.leaf(epoch, EmissionSettlement.Kind.Mining, ids[1], bob, amtB);
        l[2] = s.leaf(epoch, EmissionSettlement.Kind.Research, ids[2], alice, resA);
        l[3] = s.leaf(epoch, EmissionSettlement.Kind.Research, ids[3], bob, resB);
        bytes32 p01 = _pair(l[0], l[1]);
        bytes32 p23 = _pair(l[2], l[3]);
        root = _pair(p01, p23);
        proofs[0] = new bytes32[](2);
        proofs[0][0] = l[1];
        proofs[0][1] = p23;
        proofs[1] = new bytes32[](2);
        proofs[1][0] = l[0];
        proofs[1][1] = p23;
        proofs[2] = new bytes32[](2);
        proofs[2][0] = l[3];
        proofs[2][1] = p01;
        proofs[3] = new bytes32[](2);
        proofs[3][0] = l[2];
        proofs[3][1] = p01;
    }

    function _finishEpoch(uint256 epoch) internal {
        vm.warp(s.epochEnd(epoch));
    }

    function _authorizeEpoch0(uint256 a, uint256 b, uint256 ra, uint256 rb)
        internal
        returns (bytes32[][4] memory proofs, bytes32[4] memory ids)
    {
        bytes32 root;
        (root, proofs, ids) = _tree(0, a, b, ra, rb);
        _finishEpoch(0);
        vm.prank(settler);
        s.authorizeEpoch(0, a + b, ra + rb, root);
    }

    // ---- schedule parity with src/lib/protocol/emission.ts ------------------------

    function test_firstEpochMatchesTheTypeScriptSchedule() public view {
        assertEq(s.epochMaxReward(0), 284_674657534246575342);
        (uint256 mining, uint256 research) = s.epochSplit(0);
        assertEq(research, (s.epochMaxReward(0) * 2000) / 10_000);
        assertEq(mining + research, s.epochMaxReward(0));
    }

    function test_halvesEachEraAndEndsAfterEraOneTwentySeven() public view {
        uint256 e = s.EPOCHS_PER_ERA();
        assertEq(s.epochMaxReward(e - 1), s.epochMaxReward(0));
        assertEq(s.epochMaxReward(e), (9_975_000e18 >> 1) / e);
        assertEq(s.epochMaxReward(e * 127), (9_975_000e18 >> 127) / e);
        assertEq(s.epochMaxReward(e * 128), 0);
        assertEq(s.epochMaxReward(type(uint256).max / 2), 0);
    }

    function test_lifetimeEmissionNeverExceedsThePublicBucket() public view {
        uint256 total;
        for (uint256 era = 0; era < 128; ++era) {
            total += s.epochMaxReward(era * s.EPOCHS_PER_ERA()) * s.EPOCHS_PER_ERA();
        }
        assertLe(total, 19_950_000e18);
        assertGt(total, 19_950_000e18 - 1e18); // and uses essentially all of it
    }

    // ---- authorizing -------------------------------------------------------------

    function test_cannotAuthorizeAnUnfinishedEpoch() public {
        vm.prank(settler);
        vm.expectRevert(EmissionSettlement.EpochNotFinished.selector);
        s.authorizeEpoch(0, 1, 0, keccak256("x"));
    }

    function test_onlyTheSettlerCanAuthorize() public {
        _finishEpoch(0);
        vm.expectRevert();
        s.authorizeEpoch(0, 1, 0, keccak256("x"));
        vm.prank(guardian);
        vm.expectRevert();
        s.authorizeEpoch(0, 1, 0, keccak256("x"));
    }

    function test_budgetsCannotExceedTheEpochMaximum() public {
        _finishEpoch(0);
        (uint256 maxM, uint256 maxR) = s.epochSplit(0);
        vm.startPrank(settler);
        vm.expectRevert(EmissionSettlement.OverBudget.selector);
        s.authorizeEpoch(0, maxM + 1, 0, keccak256("x"));
        vm.expectRevert(EmissionSettlement.OverBudget.selector);
        s.authorizeEpoch(0, 0, maxR + 1, keccak256("x"));
        s.authorizeEpoch(0, maxM, maxR, keccak256("x")); // exactly the maximum is fine
        vm.stopPrank();
    }

    function test_anEpochIsAuthorizedOnce() public {
        _authorizeEpoch0(1e18, 1e18, 0, 0);
        vm.prank(settler);
        vm.expectRevert(EmissionSettlement.AlreadyAuthorized.selector);
        s.authorizeEpoch(0, 1, 0, keccak256("again"));
    }

    function test_aQuietEpochMayIssueNothing() public {
        _finishEpoch(0);
        vm.prank(settler);
        s.authorizeEpoch(0, 0, 0, bytes32(0));
        assertEq(token.totalIssued(), 0);
    }

    function test_aRootIsRequiredWhenThereIsABudget() public {
        _finishEpoch(0);
        vm.prank(settler);
        vm.expectRevert(EmissionSettlement.BadRoot.selector);
        s.authorizeEpoch(0, 1, 0, bytes32(0));
    }

    // ---- claiming ----------------------------------------------------------------

    function test_claimsWaitForTheChallengeWindow() public {
        (bytes32[][4] memory p, bytes32[4] memory ids) = _authorizeEpoch0(10e18, 20e18, 5e18, 5e18);
        vm.expectRevert(EmissionSettlement.WindowOpen.selector);
        s.claim(0, EmissionSettlement.Kind.Mining, ids[0], alice, 10e18, p[0]);
        vm.warp(block.timestamp + WINDOW);
        s.claim(0, EmissionSettlement.Kind.Mining, ids[0], alice, 10e18, p[0]);
        assertEq(token.balanceOf(alice), 10e18);
    }

    function test_everyRewardPaysOnceNoMatterWhoCalls() public {
        (bytes32[][4] memory p, bytes32[4] memory ids) = _authorizeEpoch0(10e18, 20e18, 5e18, 5e18);
        vm.warp(block.timestamp + WINDOW);
        vm.prank(address(0xBEEF)); // a relayer
        s.claim(0, EmissionSettlement.Kind.Mining, ids[1], bob, 20e18, p[1]);
        assertEq(token.balanceOf(bob), 20e18);
        vm.expectRevert(EmissionSettlement.AlreadyClaimed.selector);
        s.claim(0, EmissionSettlement.Kind.Mining, ids[1], bob, 20e18, p[1]);
        assertEq(token.balanceOf(bob), 20e18);
    }

    function test_aProofCannotBeRedirectedOrInflated() public {
        (bytes32[][4] memory p, bytes32[4] memory ids) = _authorizeEpoch0(10e18, 20e18, 5e18, 5e18);
        vm.warp(block.timestamp + WINDOW);
        vm.expectRevert(EmissionSettlement.BadProof.selector); // wrong recipient
        s.claim(0, EmissionSettlement.Kind.Mining, ids[0], bob, 10e18, p[0]);
        vm.expectRevert(EmissionSettlement.BadProof.selector); // wrong amount
        s.claim(0, EmissionSettlement.Kind.Mining, ids[0], alice, 11e18, p[0]);
        vm.expectRevert(EmissionSettlement.BadProof.selector); // wrong kind
        s.claim(0, EmissionSettlement.Kind.Research, ids[0], alice, 10e18, p[0]);
        vm.expectRevert(EmissionSettlement.NotAuthorized.selector); // an epoch nobody authorized
        s.claim(1, EmissionSettlement.Kind.Mining, ids[0], alice, 10e18, p[0]);
    }

    function test_claimsCannotExceedTheAuthorizedBudget() public {
        // The root promises more than the budget. The budget wins.
        bytes32 id1 = keccak256("big1");
        bytes32 id2 = keccak256("big2");
        bytes32 l1 = s.leaf(0, EmissionSettlement.Kind.Mining, id1, alice, 8e18);
        bytes32 l2 = s.leaf(0, EmissionSettlement.Kind.Mining, id2, bob, 8e18);
        _finishEpoch(0);
        vm.prank(settler);
        s.authorizeEpoch(0, 10e18, 0, _pair(l1, l2));
        vm.warp(block.timestamp + WINDOW);
        bytes32[] memory p1 = new bytes32[](1);
        p1[0] = l2;
        bytes32[] memory p2 = new bytes32[](1);
        p2[0] = l1;
        s.claim(0, EmissionSettlement.Kind.Mining, id1, alice, 8e18, p1);
        vm.expectRevert(EmissionSettlement.OverBudget.selector);
        s.claim(0, EmissionSettlement.Kind.Mining, id2, bob, 8e18, p2);
        assertEq(token.totalIssued(), 8e18);
    }

    function test_miningAndResearchBudgetsAreSeparate() public {
        (bytes32[][4] memory p, bytes32[4] memory ids) = _authorizeEpoch0(10e18, 20e18, 5e18, 6e18);
        vm.warp(block.timestamp + WINDOW);
        s.claim(0, EmissionSettlement.Kind.Research, ids[2], alice, 5e18, p[2]);
        s.claim(0, EmissionSettlement.Kind.Research, ids[3], bob, 6e18, p[3]);
        (,,, uint128 mClaimed, uint128 rClaimed,,,) = s.epochs(0);
        assertEq(mClaimed, 0);
        assertEq(rClaimed, 11e18);
    }

    function test_zeroAndNullClaimsAreRefused() public {
        (bytes32[][4] memory p, bytes32[4] memory ids) = _authorizeEpoch0(10e18, 20e18, 5e18, 5e18);
        vm.warp(block.timestamp + WINDOW);
        vm.expectRevert(EmissionSettlement.ZeroAmount.selector);
        s.claim(0, EmissionSettlement.Kind.Mining, ids[0], alice, 0, p[0]);
        vm.expectRevert(EmissionSettlement.ZeroAddress.selector);
        s.claim(0, EmissionSettlement.Kind.Mining, ids[0], address(0), 10e18, p[0]);
    }

    function test_unauthorizedEpochsCannotBeClaimed() public {
        bytes32[] memory p = new bytes32[](0);
        vm.expectRevert(EmissionSettlement.NotAuthorized.selector);
        s.claim(7, EmissionSettlement.Kind.Mining, keccak256("x"), alice, 1, p);
    }

    // ---- guardian and pause --------------------------------------------------------

    function test_theGuardianCanVoidDuringTheWindowAndTheSettlerCanFixIt() public {
        (bytes32[][4] memory p, bytes32[4] memory ids) = _authorizeEpoch0(10e18, 20e18, 5e18, 5e18);
        vm.prank(guardian);
        s.voidEpoch(0);
        vm.warp(block.timestamp + WINDOW);
        vm.expectRevert(EmissionSettlement.Voided.selector);
        s.claim(0, EmissionSettlement.Kind.Mining, ids[0], alice, 10e18, p[0]);

        // The settler publishes a corrected epoch; the old proofs no longer match.
        (bytes32 root2, bytes32[][4] memory p2, bytes32[4] memory ids2) = _tree(0, 9e18, 20e18, 5e18, 5e18);
        vm.prank(settler);
        s.authorizeEpoch(0, 29e18, 10e18, root2);
        vm.warp(block.timestamp + WINDOW);
        s.claim(0, EmissionSettlement.Kind.Mining, ids2[0], alice, 9e18, p2[0]);
        assertEq(token.balanceOf(alice), 9e18);
    }

    function test_voidingIsImpossibleOnceClaimsOpen() public {
        _authorizeEpoch0(10e18, 20e18, 5e18, 5e18);
        vm.warp(block.timestamp + WINDOW);
        vm.prank(guardian);
        vm.expectRevert(EmissionSettlement.WindowClosed.selector);
        s.voidEpoch(0);
    }

    function test_onlyTheGuardianVoidsAndPauses() public {
        _authorizeEpoch0(10e18, 20e18, 5e18, 5e18);
        vm.expectRevert();
        s.voidEpoch(0);
        vm.expectRevert();
        s.pause();
    }

    function test_pauseStopsClaimsAndAuthorizing() public {
        (bytes32[][4] memory p, bytes32[4] memory ids) = _authorizeEpoch0(10e18, 20e18, 5e18, 5e18);
        vm.warp(block.timestamp + WINDOW);
        vm.prank(guardian);
        s.pause();
        vm.expectRevert();
        s.claim(0, EmissionSettlement.Kind.Mining, ids[0], alice, 10e18, p[0]);
        vm.prank(guardian);
        vm.expectRevert(); // a guardian cannot unpause; only the admin can
        s.unpause();
        vm.prank(admin);
        s.unpause();
        s.claim(0, EmissionSettlement.Kind.Mining, ids[0], alice, 10e18, p[0]);
    }

    // ---- fuzz --------------------------------------------------------------------

    function testFuzz_issuedNeverPassesTheEpochMaximum(uint256 epoch, uint256 a, uint256 b) public {
        epoch = bound(epoch, 0, 35_040 * 3);
        (uint256 maxM,) = s.epochSplit(epoch);
        a = bound(a, 1, maxM);
        b = bound(b, 1, maxM);
        bytes32 id1 = keccak256("f1");
        bytes32 id2 = keccak256("f2");
        bytes32 l1 = s.leaf(epoch, EmissionSettlement.Kind.Mining, id1, alice, a);
        bytes32 l2 = s.leaf(epoch, EmissionSettlement.Kind.Mining, id2, bob, b);
        vm.warp(s.epochEnd(epoch));
        vm.prank(settler);
        s.authorizeEpoch(epoch, maxM, 0, _pair(l1, l2));
        vm.warp(block.timestamp + WINDOW);
        bytes32[] memory p1 = new bytes32[](1);
        p1[0] = l2;
        bytes32[] memory p2 = new bytes32[](1);
        p2[0] = l1;
        try s.claim(epoch, EmissionSettlement.Kind.Mining, id1, alice, a, p1) {} catch {}
        try s.claim(epoch, EmissionSettlement.Kind.Mining, id2, bob, b, p2) {} catch {}
        assertLe(token.totalIssued(), maxM);
        assertLe(token.totalIssued(), token.MAX_SUPPLY());
    }
}
