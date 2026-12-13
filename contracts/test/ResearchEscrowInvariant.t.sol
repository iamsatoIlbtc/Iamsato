// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {TestCOAL} from "./mocks/TestCOAL.sol";
import {ResearchEscrow} from "../src/ResearchEscrow.sol";

/// Drives random calls from two requesters, two solvers and an arbiter, ignoring refusals.
contract EscrowHandler is Test {
    TestCOAL public coal;
    ResearchEscrow public esc;
    address arbiter;
    address[2] requesters = [address(0xC1), address(0xC2)];
    address[2] solvers = [address(0x501), address(0x502)];
    bytes32[] public ids;
    uint256 public minted;
    uint256 public refs;

    constructor(TestCOAL coal_, ResearchEscrow esc_, address arbiter_) {
        coal = coal_;
        esc = esc_;
        arbiter = arbiter_;
        for (uint256 i; i < 2; i++) {
            coal.mint(requesters[i], 1_000_000e18);
            minted += 1_000_000e18;
            vm.prank(requesters[i]);
            coal.approve(address(esc), type(uint256).max);
        }
    }

    function count() external view returns (uint256) {
        return ids.length;
    }

    function fund(uint256 who, uint96 amount, uint32 span) external {
        if (ids.length >= 40) return;
        address r = requesters[who % 2];
        vm.prank(r);
        try esc.fund(
            bytes32(++refs), bound(amount, 1, 1_000e18), uint64(block.timestamp + bound(span, 1, 30 days))
        ) returns (
            bytes32 id
        ) {
            ids.push(id);
        } catch {}
    }

    function act(uint256 pick, uint8 what, uint256 who, bool yes) external {
        if (ids.length == 0) return;
        bytes32 id = ids[pick % ids.length];
        (address requester,, address solver,,,,) = esc.escrows(id);
        address actor = who % 2 == 0 ? requester : solver;
        uint256 op = what % 7;
        if (op == 0) {
            vm.prank(requester);
            try esc.assign(id, solvers[who % 2]) {} catch {}
        } else if (op == 1) {
            vm.prank(solver);
            try esc.submit(id, keccak256("w")) {} catch {}
        } else if (op == 2) {
            vm.prank(actor);
            try esc.accept(id) {} catch {}
        } else if (op == 3) {
            vm.prank(actor);
            try esc.dispute(id) {} catch {}
        } else if (op == 4) {
            vm.prank(arbiter);
            try esc.resolve(id, yes) {} catch {}
        } else if (op == 5) {
            vm.prank(actor);
            try esc.cancel(id) {} catch {}
        } else {
            try esc.refund(id) {} catch {}
        }
    }

    function wait_(uint32 by) external {
        vm.warp(block.timestamp + bound(by, 1, 15 days));
    }
}

contract ResearchEscrowInvariantTest is Test {
    TestCOAL coal;
    ResearchEscrow esc;
    EscrowHandler handler;

    function setUp() public {
        coal = new TestCOAL();
        esc = new ResearchEscrow(coal, address(this), 7 days, 30 days);
        address arbiter = address(0xA4B1);
        esc.grantRole(esc.ARBITER_ROLE(), arbiter);
        handler = new EscrowHandler(coal, esc, arbiter);
        targetContract(address(handler));
    }

    /// Held COAL equals what open escrows are owed, and COAL only ever leaves by refund or burn.
    function invariant_heldCoalMatchesOpenEscrowsAndNothingLeaks() public view {
        uint256 open;
        uint256 burned;
        for (uint256 i; i < handler.count(); i++) {
            (,,,, uint128 amount,, ResearchEscrow.Status s) = esc.escrows(handler.ids(i));
            if (s == ResearchEscrow.Status.Burned) burned += amount;
            else if (s != ResearchEscrow.Status.Refunded) open += amount;
        }
        assertEq(coal.balanceOf(address(esc)), open);
        assertEq(coal.totalSupply(), handler.minted() - burned);
        assertEq(coal.balanceOf(address(0xC1)) + coal.balanceOf(address(0xC2)) + open + burned, handler.minted());
    }
}
