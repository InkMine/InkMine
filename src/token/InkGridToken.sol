// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {ERC20Fixed} from "./ERC20Fixed.sol";
import {InkGridConfig} from "../InkGridConfig.sol";

/// @notice The entire initial supply is minted once in the constructor. Holders can burn their GEM.
/// There is no later mint and no owner.
contract InkGridToken is ERC20Fixed {
    constructor(uint256 supply, address recipient)
        ERC20Fixed(InkGridConfig.TOKEN_NAME, InkGridConfig.TOKEN_SYMBOL, supply, recipient)
    {}

    function burn(uint256 amount) external {
        if (balanceOf[msg.sender] < amount) revert InsufficientBalance();
        balanceOf[msg.sender] -= amount;
        totalSupply -= amount;
        emit Transfer(msg.sender, address(0), amount);
    }
}
