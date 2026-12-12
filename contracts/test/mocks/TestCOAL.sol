// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Burnable} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";

/// @dev Test double only. Never deployed.
contract TestCOAL is ERC20, ERC20Burnable {
    constructor() ERC20("Test COAL", "tCOAL") {}

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}
