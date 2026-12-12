// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ILBTC} from "./ILBTC.sol";

/// @title FounderVesting (testnet, unaudited)
/// @notice The only minter of the founder bucket (420,000 ILBTC). Nothing vests for the cliff, then the
/// whole amount vests linearly. The beneficiary and schedule are fixed at deployment.
/// ASSUMPTION to confirm with the owner: the 24 months of linear vesting begin when the cliff ends,
/// and a month is 30 days.
contract FounderVesting {
    ILBTC public immutable token;
    address public immutable beneficiary;
    uint256 public immutable start;

    uint256 public constant CLIFF = 180 days;
    uint256 public constant LINEAR = 720 days; // 24 x 30 days
    uint256 public constant TOTAL = 420_000e18;

    uint256 public released;

    event Released(address indexed beneficiary, uint256 amount);

    error NothingVested();
    error ZeroAddress();

    constructor(ILBTC token_, address beneficiary_, uint256 start_) {
        if (address(token_) == address(0) || beneficiary_ == address(0)) revert ZeroAddress();
        token = token_;
        beneficiary = beneficiary_;
        start = start_;
    }

    function vested(uint256 timestamp) public view returns (uint256) {
        uint256 cliffEnd = start + CLIFF;
        if (timestamp < cliffEnd) return 0;
        uint256 elapsed = timestamp - cliffEnd;
        if (elapsed >= LINEAR) return TOTAL;
        return (TOTAL * elapsed) / LINEAR;
    }

    /// @notice Anyone may trigger; only the beneficiary is paid.
    function release() external {
        uint256 amount = vested(block.timestamp) - released;
        if (amount == 0) revert NothingVested();
        released += amount;
        token.issue(ILBTC.Bucket.Founder, beneficiary, amount);
        emit Released(beneficiary, amount);
    }
}
