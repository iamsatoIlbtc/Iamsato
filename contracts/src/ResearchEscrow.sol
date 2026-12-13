// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {ERC20Burnable} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeCast} from "@openzeppelin/contracts/utils/math/SafeCast.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/// @title ResearchEscrow (testnet, unaudited)
/// @notice COAL posted for a research request is locked here. Accepted work burns it; nobody receives
/// it. Otherwise it goes back to the requester. COAL can only ever be burned or returned.
///
/// Funded -> (assign) -> (submit) Submitted -> accept = Burned
///                                          -> dispute -> Disputed -> arbiter: Burned or Refunded
/// Refunds: cancel before anyone is assigned; deadline passed with no work; or nobody decided in time.
///
/// This contract pays the solver nothing. Any ILBTC research reward is decided elsewhere and must not
/// be triggered by an escrow burn alone: one person can be both requester and solver with two wallets.
/// Trust assumption: arbiters decide disputes. An idle arbiter only ever results in a refund.
contract ResearchEscrow is AccessControl, Pausable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    bytes32 public constant ARBITER_ROLE = keccak256("ARBITER_ROLE");
    bytes32 public constant GUARDIAN_ROLE = keccak256("GUARDIAN_ROLE");

    uint64 public constant MAX_DEADLINE = 365 days;
    uint64 public constant MAX_REVIEW_WINDOW = 90 days;
    uint64 public constant MAX_ARBITRATION_TIMEOUT = 180 days;

    enum Status {
        None,
        Funded,
        Submitted,
        Disputed,
        Burned,
        Refunded
    }

    struct Escrow {
        address requester;
        uint64 deadline;
        address solver;
        /// @dev When the current Submitted or Disputed state began.
        uint64 since;
        uint128 amount;
        /// @dev Hash of the submitted work.
        bytes32 work;
        Status status;
    }

    ERC20Burnable public immutable coal;
    /// @notice Time the requester has to decide before the solver can escalate. Fixed at deployment.
    uint64 public immutable reviewWindow;
    /// @notice Time after which an undecided escrow returns to the requester. Fixed at deployment.
    uint64 public immutable arbitrationTimeout;

    mapping(bytes32 => Escrow) public escrows;

    event Funded(bytes32 indexed id, address indexed requester, bytes32 ref, uint256 amount, uint64 deadline);
    event Assigned(bytes32 indexed id, address indexed solver);
    event Submitted(bytes32 indexed id, bytes32 work);
    event Disputed(bytes32 indexed id, address indexed by);
    event Resolved(bytes32 indexed id, address indexed arbiter, bool accepted);
    event Burned(bytes32 indexed id, uint256 amount);
    event Refunded(bytes32 indexed id, address indexed requester, uint256 amount);

    error ZeroAmount();
    error ZeroAddress();
    error BadDeadline();
    error AlreadyExists();
    error AlreadyAssigned();
    error NotAllowed();
    error WrongState();
    error TooEarly();
    error TooLate();
    error OutOfBounds();

    constructor(ERC20Burnable coal_, address admin, uint64 reviewWindow_, uint64 arbitrationTimeout_) {
        if (address(coal_) == address(0) || admin == address(0)) revert ZeroAddress();
        if (reviewWindow_ == 0 || reviewWindow_ > MAX_REVIEW_WINDOW) revert OutOfBounds();
        if (arbitrationTimeout_ == 0 || arbitrationTimeout_ > MAX_ARBITRATION_TIMEOUT) revert OutOfBounds();
        coal = coal_;
        reviewWindow = reviewWindow_;
        arbitrationTimeout = arbitrationTimeout_;
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    // ------------------------------------------------------------------ requester and solver

    /// @notice Lock COAL for a request. `ref` is the public request reference. The id includes the
    /// sender, so nobody can take another requester's id by funding first.
    function fund(bytes32 ref, uint256 amount, uint64 deadline)
        external
        whenNotPaused
        nonReentrant
        returns (bytes32 id)
    {
        if (amount == 0) revert ZeroAmount();
        if (deadline <= block.timestamp || deadline > block.timestamp + MAX_DEADLINE) revert BadDeadline();
        id = keccak256(abi.encode(msg.sender, ref));
        Escrow storage e = escrows[id];
        if (e.status != Status.None) revert AlreadyExists();
        e.requester = msg.sender;
        e.deadline = deadline;
        e.amount = SafeCast.toUint128(amount);
        e.status = Status.Funded;
        IERC20(address(coal)).safeTransferFrom(msg.sender, address(this), amount);
        emit Funded(id, msg.sender, ref, amount, deadline);
    }

    /// @notice Pick the solver. Once only, so a solver cannot be swapped out after doing the work.
    function assign(bytes32 id, address solver) external {
        Escrow storage e = escrows[id];
        if (msg.sender != e.requester) revert NotAllowed();
        if (e.status != Status.Funded) revert WrongState();
        if (block.timestamp > e.deadline) revert TooLate();
        if (solver == address(0)) revert ZeroAddress();
        if (solver == e.requester) revert NotAllowed();
        if (e.solver != address(0)) revert AlreadyAssigned();
        e.solver = solver;
        emit Assigned(id, solver);
    }

    function submit(bytes32 id, bytes32 work) external {
        Escrow storage e = escrows[id];
        if (msg.sender != e.solver) revert NotAllowed();
        if (e.status != Status.Funded) revert WrongState();
        if (block.timestamp > e.deadline) revert TooLate();
        if (work == bytes32(0)) revert ZeroAmount();
        e.work = work;
        e.status = Status.Submitted;
        e.since = uint64(block.timestamp);
        emit Submitted(id, work);
    }

    /// @notice Accept the work, or concede a dispute. Burns the COAL.
    function accept(bytes32 id) external nonReentrant {
        Escrow storage e = escrows[id];
        if (e.status != Status.Submitted && e.status != Status.Disputed) revert WrongState();
        if (msg.sender != e.requester) revert NotAllowed();
        _burn(id, e);
    }

    /// @notice Send submitted work to an arbiter. The requester may do so at once; the solver only
    /// after the requester has had the whole review window. Closed once a refund is available.
    function dispute(bytes32 id) external {
        Escrow storage e = escrows[id];
        if (e.status != Status.Submitted) revert WrongState();
        if (block.timestamp > _refundableAfter(e)) revert TooLate();
        if (msg.sender != e.requester) {
            if (msg.sender != e.solver) revert NotAllowed();
            if (block.timestamp <= uint256(e.since) + reviewWindow) revert TooEarly();
        }
        e.status = Status.Disputed;
        e.since = uint64(block.timestamp);
        emit Disputed(id, msg.sender);
    }

    /// @notice Take the COAL back while nobody has been assigned.
    function cancel(bytes32 id) external nonReentrant {
        Escrow storage e = escrows[id];
        if (msg.sender != e.requester) revert NotAllowed();
        if (e.status != Status.Funded) revert WrongState();
        if (e.solver != address(0)) revert AlreadyAssigned();
        _refund(id, e);
    }

    /// @notice Return expired or undecided COAL to the requester. Anyone may call; it only ever pays
    /// the requester. Never paused.
    function refund(bytes32 id) external nonReentrant {
        Escrow storage e = escrows[id];
        if (e.status != Status.Funded && e.status != Status.Submitted && e.status != Status.Disputed) {
            revert WrongState();
        }
        if (block.timestamp <= _refundableAfter(e)) revert TooEarly();
        _refund(id, e);
    }

    // ------------------------------------------------------------------ arbitration and emergency

    /// @notice Decide a disputed escrow. An arbiter may not judge a case they are a party to.
    function resolve(bytes32 id, bool accepted) external onlyRole(ARBITER_ROLE) nonReentrant {
        Escrow storage e = escrows[id];
        if (e.status != Status.Disputed) revert WrongState();
        if (block.timestamp > _refundableAfter(e)) revert TooLate();
        if (msg.sender == e.requester || msg.sender == e.solver) revert NotAllowed();
        emit Resolved(id, msg.sender, accepted);
        if (accepted) _burn(id, e);
        else _refund(id, e);
    }

    /// @notice Stops new funding only. Submitting, deciding and refunding keep working.
    function pause() external onlyRole(GUARDIAN_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _unpause();
    }

    // ------------------------------------------------------------------ internal

    /// @dev The single rule for when an open escrow stops being decidable and may only be refunded.
    function _refundableAfter(Escrow storage e) private view returns (uint256) {
        if (e.status == Status.Funded) return e.deadline;
        if (e.status == Status.Submitted) return uint256(e.since) + reviewWindow + arbitrationTimeout;
        return uint256(e.since) + arbitrationTimeout;
    }

    function _burn(bytes32 id, Escrow storage e) private {
        e.status = Status.Burned;
        uint256 amount = e.amount;
        coal.burn(amount);
        emit Burned(id, amount);
    }

    function _refund(bytes32 id, Escrow storage e) private {
        e.status = Status.Refunded;
        uint256 amount = e.amount;
        IERC20(address(coal)).safeTransfer(e.requester, amount);
        emit Refunded(id, e.requester, amount);
    }
}
