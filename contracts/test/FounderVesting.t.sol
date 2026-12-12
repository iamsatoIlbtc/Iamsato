// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {ILBTC} from "../src/ILBTC.sol";
import {FounderVesting} from "../src/FounderVesting.sol";

contract FounderVestingTest is Test {
    ILBTC token;
    FounderVesting v;
    address admin = address(0xA11CE);
    address founder = address(0xF0);
    uint256 start = 1_800_000_000;

    function setUp() public {
        vm.warp(start);
        token = new ILBTC(admin);
        v = new FounderVesting(token, founder, start);
        vm.prank(admin);
        token.setMinter(ILBTC.Bucket.Founder, address(v));
    }

    function test_nothingVestsDuringTheCliff() public {
        vm.warp(start + 180 days - 1);
        assertEq(v.vested(block.timestamp), 0);
        vm.expectRevert(FounderVesting.NothingVested.selector);
        v.release();
    }

    function test_vestsLinearlyAfterTheCliffAndEndsAtTheFullAmount() public {
        vm.warp(start + 180 days + 360 days); // half of the linear period
        assertEq(v.vested(block.timestamp), 210_000e18);
        v.release();
        assertEq(token.balanceOf(founder), 210_000e18);

        vm.warp(start + 180 days + 720 days);
        v.release();
        assertEq(token.balanceOf(founder), 420_000e18);
        assertEq(token.issuedIn(ILBTC.Bucket.Founder), 420_000e18);

        vm.warp(start + 10_000 days);
        vm.expectRevert(FounderVesting.NothingVested.selector);
        v.release();
    }

    function test_noOneCanRedirectOrOverIssue() public {
        vm.warp(start + 100_000 days);
        vm.prank(address(0xBEEF)); // anyone may trigger, but the founder is paid
        v.release();
        assertEq(token.balanceOf(founder), 420_000e18);
        assertEq(token.balanceOf(address(0xBEEF)), 0);
        assertLe(token.totalIssued(), 420_000e18);
    }

    function testFuzz_neverMoreThanVestedAndNeverMoreThanTheBucket(uint256 t1, uint256 t2) public {
        t1 = bound(t1, 0, 3000 days);
        t2 = bound(t2, t1, 3000 days);
        vm.warp(start + t1);
        try v.release() {} catch {}
        vm.warp(start + t2);
        try v.release() {} catch {}
        assertLe(v.released(), v.vested(block.timestamp));
        assertLe(token.balanceOf(founder), 420_000e18);
    }
}
