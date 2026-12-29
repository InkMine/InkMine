// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {ERC20Fixed} from "./ERC20Fixed.sol";
import {InkGridConfig} from "../InkGridConfig.sol";

/// @notice Fixed-supply game token. Entire supply is minted once in the constructor.
/// There is no later mint and no owner.
contract InkGridToken is ERC20Fixed {
    constructor(uint256 supply, address recipient)
        ERC20Fixed(InkGridConfig.TOKEN_NAME, InkGridConfig.TOKEN_SYMBOL, supply, recipient)
    {}
}
