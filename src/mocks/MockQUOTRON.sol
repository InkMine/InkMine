// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {ERC20Fixed} from "../token/ERC20Fixed.sol";

/// @notice Local stand-in for QUOTRON. Not the Ink token. Mint happens only in this mock constructor.
/// Mainnet QUOTRON is a plain ERC-20: name QUOTRONS, symbol QUOTRON, 18 decimals, 901 tokens.
contract MockQUOTRON is ERC20Fixed {
    constructor(uint256 supply, address recipient) ERC20Fixed("Mock QUOTRON", "mQUOTRON", supply, recipient) {}
}
