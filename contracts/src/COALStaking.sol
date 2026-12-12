// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {ERC20Burnable} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeCast} from "@openzeppelin/contracts/utils/math/SafeCast.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/// @title COALStaking (testnet, unaudited)
/// @notice One deployment per chain, staking that chain's own COAL. An agent id is bound to the first
/// wallet that stakes for it. Eligibility is `active >= minStake`; stake never scales a reward.
/// Unlocking COAL stops counting at once and is paid out after `unlockDelay`. Slashed COAL is burned,
/// which only works for a COAL token that supports burning. Withdrawing is never blocked by a pause.
/// Trust assumption: slashers can burn staked COAL. Slash only on objective evidence.
contract COALStaking is AccessControl, Pausable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    bytes32 public constant SLASHER_ROLE = keccak256("SLASHER_ROLE");
    bytes32 public constant GUARDIAN_ROLE = keccak256("GUARDIAN_ROLE");

    uint256 public constant MAX_UNLOCK_DELAY = 365 days;
    uint256 public constant MAX_MIN_STAKE = 1_000_000_000e18;

    struct Position {
        address owner;
        uint128 active;
        uint128 unlocking;
        uint64 unlocksAt;
    }

    ERC20Burnable public immutable coal;
    /// @notice Adjustable by the admin (a multisig on a real deployment). Applies to eligibility at once.
    uint256 public minStake;
    /// @notice Adjustable by the admin. Applies to unlock requests made afterwards.
    uint256 public unlockDelay;

    mapping(bytes32 => Position) public positions;

    event Staked(bytes32 indexed agentId, address indexed owner, uint256 amount, uint256 active);
    event UnlockRequested(bytes32 indexed agentId, uint256 amount, uint64 unlocksAt);
    event Withdrawn(bytes32 indexed agentId, address indexed owner, uint256 amount);
    event Slashed(bytes32 indexed agentId, uint256 amount, bytes32 evidence);
    event MinStakeChanged(uint256 previous, uint256 current);
    event UnlockDelayChanged(uint256 previous, uint256 current);

    error ZeroAmount();
    error ZeroAddress();
    error NotOwner();
    error NotEnoughActive();
    error NothingToWithdraw();
    error StillLocked();
    error OutOfBounds();
    error SlashTooLarge();

    constructor(ERC20Burnable coal_, address admin, uint256 minStake_, uint256 unlockDelay_) {
        if (address(coal_) == address(0) || admin == address(0)) revert ZeroAddress();
        if (minStake_ > MAX_MIN_STAKE || unlockDelay_ > MAX_UNLOCK_DELAY) revert OutOfBounds();
        coal = coal_;
        minStake = minStake_;
        unlockDelay = unlockDelay_;
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    // ------------------------------------------------------------------ views

    function activeStake(bytes32 agentId) external view returns (uint256) {
        return positions[agentId].active;
    }

    /// @notice Whether the agent may mine. Unlocking stake does not count.
    function isEligible(bytes32 agentId) external view returns (bool) {
        return positions[agentId].active >= minStake;
    }

    // ------------------------------------------------------------------ staking

    function stake(bytes32 agentId, uint256 amount) external whenNotPaused nonReentrant {
        if (amount == 0) revert ZeroAmount();
        Position storage p = positions[agentId];
        if (p.owner == address(0)) p.owner = msg.sender;
        else if (p.owner != msg.sender) revert NotOwner();
        p.active += SafeCast.toUint128(amount);
        IERC20(address(coal)).safeTransferFrom(msg.sender, address(this), amount);
        emit Staked(agentId, msg.sender, amount, p.active);
    }

    /// @notice Move active stake into the unlocking bucket. Each request restarts the timer for the
    /// whole bucket, so unlocking in pieces never makes COAL available sooner.
    function requestUnlock(bytes32 agentId, uint256 amount) external whenNotPaused {
        Position storage p = positions[agentId];
        if (p.owner != msg.sender) revert NotOwner();
        if (amount == 0) revert ZeroAmount();
        if (amount > p.active) revert NotEnoughActive();
        p.active -= SafeCast.toUint128(amount);
        p.unlocking += SafeCast.toUint128(amount);
        p.unlocksAt = SafeCast.toUint64(block.timestamp + unlockDelay);
        emit UnlockRequested(agentId, amount, p.unlocksAt);
    }

    /// @notice Never paused: users can always leave once the delay has passed.
    function withdraw(bytes32 agentId) external nonReentrant {
        Position storage p = positions[agentId];
        if (p.owner != msg.sender) revert NotOwner();
        uint256 amount = p.unlocking;
        if (amount == 0) revert NothingToWithdraw();
        if (block.timestamp < p.unlocksAt) revert StillLocked();
        p.unlocking = 0;
        IERC20(address(coal)).safeTransfer(msg.sender, amount);
        emit Withdrawn(agentId, msg.sender, amount);
    }

    // ------------------------------------------------------------------ slashing

    /// @notice Burn staked COAL for provable abuse. Takes from active stake first, then unlocking.
    /// `evidence` is a hash of the public evidence record.
    function slash(bytes32 agentId, uint256 amount, bytes32 evidence) external onlyRole(SLASHER_ROLE) nonReentrant {
        Position storage p = positions[agentId];
        if (amount == 0) revert ZeroAmount();
        if (amount > uint256(p.active) + p.unlocking) revert SlashTooLarge();
        uint256 fromActive = amount > p.active ? p.active : amount;
        p.active -= SafeCast.toUint128(fromActive);
        p.unlocking -= SafeCast.toUint128(amount - fromActive);
        coal.burn(amount);
        emit Slashed(agentId, amount, evidence);
    }

    // ------------------------------------------------------------------ parameters and emergency

    function setMinStake(uint256 newMin) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (newMin > MAX_MIN_STAKE) revert OutOfBounds();
        emit MinStakeChanged(minStake, newMin);
        minStake = newMin;
    }

    function setUnlockDelay(uint256 newDelay) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (newDelay > MAX_UNLOCK_DELAY) revert OutOfBounds();
        emit UnlockDelayChanged(unlockDelay, newDelay);
        unlockDelay = newDelay;
    }

    function pause() external onlyRole(GUARDIAN_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _unpause();
    }
}
