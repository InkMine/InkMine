// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {ERC20Fixed} from "../token/ERC20Fixed.sol";

/// @notice Local stand-in for HKT. Not the Ink token. Mint happens only in this mock constructor.
contract MockHKT is ERC20Fixed {
    constructor(uint256 supply, address recipient) ERC20Fixed("Mock HKT", "mHKT", supply, recipient) {}
}
