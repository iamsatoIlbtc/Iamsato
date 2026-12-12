// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Burnable} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";

/// @title ILBTC (testnet, unaudited)
/// @notice The one ILBTC source. Lifetime economic issuance is capped at 21,000,000 across three
/// fixed buckets. Each bucket has one minter, set once. There is no pause, no upgrade and no way to
/// raise a cap. Burning never frees issuance: `totalIssued` only goes up.
contract ILBTC is ERC20, ERC20Burnable {
    enum Bucket {
        Public, // mining and research, via the emission settlement contract
        Liquidity, // protocol liquidity
        Founder // vesting contract
    }

    uint256 public constant PUBLIC_CAP = 19_950_000e18;
    uint256 public constant LIQUIDITY_CAP = 630_000e18;
    uint256 public constant FOUNDER_CAP = 420_000e18;
    uint256 public constant MAX_SUPPLY = PUBLIC_CAP + LIQUIDITY_CAP + FOUNDER_CAP;

    /// @notice Can set each bucket's minter once. Holds no other power.
    address public immutable admin;

    mapping(Bucket => address) public minterOf;
    mapping(Bucket => uint256) public issuedIn;
    uint256 public totalIssued;

    event MinterSet(Bucket indexed bucket, address indexed minter);
    event Issued(Bucket indexed bucket, address indexed to, uint256 amount);

    error NotAdmin();
    error NotMinter();
    error MinterAlreadySet();
    error ZeroAddress();
    error CapExceeded();

    constructor(address admin_) ERC20("IlBTC", "ILBTC") {
        if (admin_ == address(0)) revert ZeroAddress();
        admin = admin_;
    }

    function capOf(Bucket b) public pure returns (uint256) {
        if (b == Bucket.Public) return PUBLIC_CAP;
        if (b == Bucket.Liquidity) return LIQUIDITY_CAP;
        return FOUNDER_CAP;
    }

    function setMinter(Bucket b, address minter) external {
        if (msg.sender != admin) revert NotAdmin();
        if (minter == address(0)) revert ZeroAddress();
        if (minterOf[b] != address(0)) revert MinterAlreadySet();
        minterOf[b] = minter;
        emit MinterSet(b, minter);
    }

    function issue(Bucket b, address to, uint256 amount) external {
        if (msg.sender != minterOf[b]) revert NotMinter();
        uint256 newIssued = issuedIn[b] + amount;
        if (newIssued > capOf(b)) revert CapExceeded();
        issuedIn[b] = newIssued;
        totalIssued += amount;
        _mint(to, amount);
        emit Issued(b, to, amount);
    }
}
