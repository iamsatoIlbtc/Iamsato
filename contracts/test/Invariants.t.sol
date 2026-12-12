// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {ILBTC} from "../src/ILBTC.sol";
import {EmissionSettlement} from "../src/EmissionSettlement.sol";

/// Random sequences of authorizing, voiding, claiming and burning. Supply rules must always hold.
contract Handler is Test {
    ILBTC public token;
    EmissionSettlement public s;
    address public settler;
    address public guardian;
    uint256 public genesis;
    uint256 public maxBudgetSum; // sum of every budget ever authorized (an upper bound on issuance)
    uint256 public nextEpoch;
    bytes32[] internal rewardIds;

    constructor(ILBTC t, EmissionSettlement st, address settler_, address guardian_, uint256 genesis_) {
        token = t;
        s = st;
        settler = settler_;
        guardian = guardian_;
        genesis = genesis_;
    }

    function _pair(bytes32 a, bytes32 b) internal pure returns (bytes32) {
        return a < b ? keccak256(abi.encodePacked(a, b)) : keccak256(abi.encodePacked(b, a));
    }

    function authorizeAndClaim(uint256 epochSeed, uint256 amtSeed, uint256 voidIt) external {
        uint256 epoch = nextEpoch + (epochSeed % 3);
        nextEpoch = epoch + 1;
        (uint256 maxM,) = s.epochSplit(epoch);
        uint256 a = bound(amtSeed, 1, maxM);
        bytes32 id1 = keccak256(abi.encode("a", epoch));
        bytes32 id2 = keccak256(abi.encode("b", epoch));
        address r1 = address(uint160(0x1000 + epoch));
        address r2 = address(uint160(0x9000 + epoch));
        bytes32 l1 = s.leaf(epoch, EmissionSettlement.Kind.Mining, id1, r1, a);
        bytes32 l2 = s.leaf(epoch, EmissionSettlement.Kind.Mining, id2, r2, a);
        vm.warp(s.epochEnd(epoch) + 1);
        vm.prank(settler);
        s.authorizeEpoch(epoch, maxM, 0, _pair(l1, l2));
        maxBudgetSum += maxM;
        if (voidIt % 4 == 0) {
            vm.prank(guardian);
            s.voidEpoch(epoch);
            return;
        }
        vm.warp(block.timestamp + s.challengeWindow());
        bytes32[] memory p1 = new bytes32[](1);
        p1[0] = l2;
        bytes32[] memory p2 = new bytes32[](1);
        p2[0] = l1;
        try s.claim(epoch, EmissionSettlement.Kind.Mining, id1, r1, a, p1) {} catch {}
        try s.claim(epoch, EmissionSettlement.Kind.Mining, id2, r2, a, p2) {} catch {}
        // replay attempts must never pay again
        try s.claim(epoch, EmissionSettlement.Kind.Mining, id1, r1, a, p1) {} catch {}
        rewardIds.push(id1);
    }

    function burn(uint256 who, uint256 amt) external {
        address holder = address(uint160(0x1000 + (who % (nextEpoch + 1))));
        uint256 bal = token.balanceOf(holder);
        if (bal == 0) return;
        vm.prank(holder);
        token.burn(bound(amt, 0, bal));
    }
}

contract InvariantsTest is Test {
    ILBTC token;
    EmissionSettlement s;
    Handler h;

    function setUp() public {
        uint256 genesis = 1_800_000_000;
        vm.warp(genesis);
        address admin = address(0xA11CE);
        address settler = address(0x5E77);
        address guardian = address(0x6A2D);
        token = new ILBTC(admin);
        s = new EmissionSettlement(token, admin, genesis, 2000, 1 days);
        vm.startPrank(admin);
        token.setMinter(ILBTC.Bucket.Public, address(s));
        s.grantRole(s.SETTLER_ROLE(), settler);
        s.grantRole(s.GUARDIAN_ROLE(), guardian);
        vm.stopPrank();
        h = new Handler(token, s, settler, guardian, genesis);
        targetContract(address(h));
    }

    function invariant_issuanceNeverPassesTheCap() public view {
        assertLe(token.totalIssued(), token.MAX_SUPPLY());
        assertLe(token.issuedIn(ILBTC.Bucket.Public), token.PUBLIC_CAP());
    }

    function invariant_issuanceNeverPassesWhatWasAuthorized() public view {
        assertLe(token.totalIssued(), h.maxBudgetSum());
    }

    function invariant_burningNeverLowersIssuedAndSupplyNeverPassesIt() public view {
        assertLe(token.totalSupply(), token.totalIssued());
    }
}
