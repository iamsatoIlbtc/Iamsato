// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {ILBTC} from "../src/ILBTC.sol";

contract ILBTCTest is Test {
    ILBTC token;
    address admin = address(0xA11CE);
    address minterPublic = address(0xB0B);
    address minterLiq = address(0xC0C);
    address user = address(0xDEAD);

    function setUp() public {
        token = new ILBTC(admin);
        vm.startPrank(admin);
        token.setMinter(ILBTC.Bucket.Public, minterPublic);
        token.setMinter(ILBTC.Bucket.Liquidity, minterLiq);
        vm.stopPrank();
    }

    function test_capsSumToTwentyOneMillion() public view {
        assertEq(token.MAX_SUPPLY(), 21_000_000e18);
        assertEq(token.PUBLIC_CAP(), 19_950_000e18);
        assertEq(token.LIQUIDITY_CAP(), 630_000e18);
        assertEq(token.FOUNDER_CAP(), 420_000e18);
    }

    function test_minterCanIssueWithinItsBucketOnly() public {
        vm.prank(minterPublic);
        token.issue(ILBTC.Bucket.Public, user, 5e18);
        assertEq(token.balanceOf(user), 5e18);
        assertEq(token.totalIssued(), 5e18);

        vm.prank(minterPublic); // public minter has no power over the liquidity bucket
        vm.expectRevert(ILBTC.NotMinter.selector);
        token.issue(ILBTC.Bucket.Liquidity, user, 1);
    }

    function test_strangersCannotIssue() public {
        vm.expectRevert(ILBTC.NotMinter.selector);
        token.issue(ILBTC.Bucket.Public, user, 1);
        vm.prank(admin); // the admin cannot mint either
        vm.expectRevert(ILBTC.NotMinter.selector);
        token.issue(ILBTC.Bucket.Public, user, 1);
    }

    function test_bucketCapIsHard() public {
        vm.startPrank(minterLiq);
        token.issue(ILBTC.Bucket.Liquidity, user, 630_000e18);
        vm.expectRevert(ILBTC.CapExceeded.selector);
        token.issue(ILBTC.Bucket.Liquidity, user, 1);
        vm.stopPrank();
    }

    function test_minterSetOnceAndOnlyByAdmin() public {
        vm.prank(admin);
        vm.expectRevert(ILBTC.MinterAlreadySet.selector);
        token.setMinter(ILBTC.Bucket.Public, address(1));
        vm.expectRevert(ILBTC.NotAdmin.selector);
        token.setMinter(ILBTC.Bucket.Founder, address(1));
        vm.prank(admin);
        vm.expectRevert(ILBTC.ZeroAddress.selector);
        token.setMinter(ILBTC.Bucket.Founder, address(0));
    }

    function test_burningNeverFreesIssuance() public {
        vm.prank(minterLiq);
        token.issue(ILBTC.Bucket.Liquidity, user, 630_000e18);
        vm.prank(user);
        token.burn(630_000e18);
        assertEq(token.totalSupply(), 0);
        assertEq(token.totalIssued(), 630_000e18);
        vm.prank(minterLiq);
        vm.expectRevert(ILBTC.CapExceeded.selector); // no remint of burned issuance
        token.issue(ILBTC.Bucket.Liquidity, user, 1);
    }

    function testFuzz_issuanceNeverPassesTheCap(uint256 a, uint256 b) public {
        a = bound(a, 0, 40_000_000e18);
        b = bound(b, 0, 40_000_000e18);
        vm.startPrank(minterPublic);
        try token.issue(ILBTC.Bucket.Public, user, a) {} catch {}
        try token.issue(ILBTC.Bucket.Public, user, b) {} catch {}
        vm.stopPrank();
        assertLe(token.issuedIn(ILBTC.Bucket.Public), token.PUBLIC_CAP());
        assertLe(token.totalIssued(), token.MAX_SUPPLY());
        assertLe(token.totalSupply(), token.totalIssued());
    }
}
