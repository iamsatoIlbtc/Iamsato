// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {SafeCast} from "@openzeppelin/contracts/utils/math/SafeCast.sol";
import {MerkleProof} from "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";
import {ILBTC} from "./ILBTC.sol";

/// @title EmissionSettlement (testnet, unaudited)
/// @notice Epoch budgets and one-time reward claims. A settler publishes a Merkle root of finished
/// epoch rewards. After a challenge window anyone may deliver a claim to its recipient, once.
/// ILBTC is minted only when a claim is delivered, so unused budget is never issued.
/// Trust assumption: the settler publishes the root off-chain results. The guardian can void an epoch
/// during the window. Neither can exceed the epoch budget or mint outside the cap.
contract EmissionSettlement is AccessControl, Pausable, ReentrancyGuard {
    bytes32 public constant SETTLER_ROLE = keccak256("SETTLER_ROLE");
    bytes32 public constant GUARDIAN_ROLE = keccak256("GUARDIAN_ROLE");

    uint256 public constant EPOCH_SECONDS = 3600;
    uint256 public constant EPOCHS_PER_ERA = 35_040;
    uint256 public constant FIRST_ERA_ALLOCATION = 9_975_000e18;
    uint256 public constant MAX_ERAS = 128; // era 128 and later emit nothing
    uint256 public constant BPS = 10_000;

    enum Kind {
        Mining,
        Research
    }

    struct Epoch {
        bytes32 root;
        uint128 miningBudget;
        uint128 researchBudget;
        uint128 miningClaimed;
        uint128 researchClaimed;
        uint64 claimableAt;
        bool authorized;
        bool voided;
    }

    ILBTC public immutable token;
    uint256 public immutable genesis;
    /// @notice Share of each epoch reserved for research, in basis points. Fixed at deployment.
    uint256 public immutable researchShareBps;
    /// @notice Seconds between authorizing an epoch and its first claim.
    uint256 public immutable challengeWindow;

    mapping(uint256 => Epoch) public epochs;
    /// @notice Globally unique: a reward id can be delivered once, ever.
    mapping(bytes32 => bool) public claimed;

    event EpochAuthorized(uint256 indexed epoch, bytes32 root, uint256 mining, uint256 research, uint64 claimableAt);
    event EpochVoided(uint256 indexed epoch);
    event Claimed(
        uint256 indexed epoch, Kind kind, bytes32 indexed rewardId, address indexed recipient, uint256 amount
    );

    error EpochNotFinished();
    error AlreadyAuthorized();
    error NotAuthorized();
    error OverBudget();
    error BadRoot();
    error WindowOpen();
    error WindowClosed();
    error Voided();
    error AlreadyClaimed();
    error BadProof();
    error ZeroAmount();
    error ZeroAddress();

    constructor(ILBTC token_, address admin, uint256 genesis_, uint256 researchShareBps_, uint256 challengeWindow_) {
        if (admin == address(0) || address(token_) == address(0)) revert ZeroAddress();
        require(researchShareBps_ <= BPS, "share > 100%");
        token = token_;
        genesis = genesis_;
        researchShareBps = researchShareBps_;
        challengeWindow = challengeWindow_;
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    // ------------------------------------------------------------------ schedule (pure)

    /// @notice Maximum ILBTC for one epoch. Halves each era; dust is left unissued.
    function epochMaxReward(uint256 epoch) public pure returns (uint256) {
        uint256 era = epoch / EPOCHS_PER_ERA;
        if (era >= MAX_ERAS) return 0;
        return (FIRST_ERA_ALLOCATION >> era) / EPOCHS_PER_ERA;
    }

    /// @notice Research gets its share rounded down; mining keeps the remainder.
    function epochSplit(uint256 epoch) public view returns (uint256 mining, uint256 research) {
        uint256 total = epochMaxReward(epoch);
        research = (total * researchShareBps) / BPS;
        mining = total - research;
    }

    function epochEnd(uint256 epoch) public view returns (uint256) {
        return genesis + (epoch + 1) * EPOCH_SECONDS;
    }

    // ------------------------------------------------------------------ settlement

    /// @notice Publish the result of a finished epoch. Budgets may be below the maximum (a quiet epoch
    /// issues less) but never above it. A voided epoch may be authorized again.
    function authorizeEpoch(uint256 epoch, uint256 miningBudget, uint256 researchBudget, bytes32 root)
        external
        onlyRole(SETTLER_ROLE)
        whenNotPaused
    {
        if (block.timestamp < epochEnd(epoch)) revert EpochNotFinished();
        Epoch storage e = epochs[epoch];
        if (e.authorized && !e.voided) revert AlreadyAuthorized();
        (uint256 maxMining, uint256 maxResearch) = epochSplit(epoch);
        if (miningBudget > maxMining || researchBudget > maxResearch) revert OverBudget();
        if ((miningBudget != 0 || researchBudget != 0) && root == bytes32(0)) revert BadRoot();

        uint64 at = SafeCast.toUint64(block.timestamp + challengeWindow);
        epochs[epoch] = Epoch({
            root: root,
            miningBudget: SafeCast.toUint128(miningBudget),
            researchBudget: SafeCast.toUint128(researchBudget),
            miningClaimed: 0,
            researchClaimed: 0,
            claimableAt: at,
            authorized: true,
            voided: false
        });
        emit EpochAuthorized(epoch, root, miningBudget, researchBudget, at);
    }

    /// @notice Cancel an authorized epoch during its challenge window. Nothing was claimable yet.
    function voidEpoch(uint256 epoch) external onlyRole(GUARDIAN_ROLE) {
        Epoch storage e = epochs[epoch];
        if (!e.authorized || e.voided) revert NotAuthorized();
        if (block.timestamp >= e.claimableAt) revert WindowClosed();
        e.voided = true;
        emit EpochVoided(epoch);
    }

    function leaf(uint256 epoch, Kind kind, bytes32 rewardId, address recipient, uint256 amount)
        public
        view
        returns (bytes32)
    {
        // Domain separated by chain and contract so a proof cannot be replayed elsewhere.
        return keccak256(
            bytes.concat(keccak256(abi.encode(block.chainid, address(this), epoch, kind, rewardId, recipient, amount)))
        );
    }

    /// @notice Deliver one reward to its recipient. Anyone may call (relayers); only the recipient is paid.
    function claim(
        uint256 epoch,
        Kind kind,
        bytes32 rewardId,
        address recipient,
        uint256 amount,
        bytes32[] calldata proof
    ) external whenNotPaused nonReentrant {
        Epoch storage e = epochs[epoch];
        if (!e.authorized) revert NotAuthorized();
        if (e.voided) revert Voided();
        if (block.timestamp < e.claimableAt) revert WindowOpen();
        if (amount == 0) revert ZeroAmount();
        if (recipient == address(0)) revert ZeroAddress();
        if (claimed[rewardId]) revert AlreadyClaimed();
        if (!MerkleProof.verifyCalldata(proof, e.root, leaf(epoch, kind, rewardId, recipient, amount))) {
            revert BadProof();
        }

        claimed[rewardId] = true;
        if (kind == Kind.Mining) {
            if (uint256(e.miningClaimed) + amount > e.miningBudget) revert OverBudget();
            e.miningClaimed += SafeCast.toUint128(amount);
        } else {
            if (uint256(e.researchClaimed) + amount > e.researchBudget) revert OverBudget();
            e.researchClaimed += SafeCast.toUint128(amount);
        }
        token.issue(ILBTC.Bucket.Public, recipient, amount);
        emit Claimed(epoch, kind, rewardId, recipient, amount);
    }

    // ------------------------------------------------------------------ emergency

    function pause() external onlyRole(GUARDIAN_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _unpause();
    }
}
