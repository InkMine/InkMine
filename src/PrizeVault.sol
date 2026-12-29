// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {IWired404} from "./interfaces/IWired404.sol";

interface IERC20View {
    function balanceOf(address account) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
}

/// @notice Holds WIRED for the grand prize. Opts out of NFT sync when the token supports setSkipNFT.
contract PrizeVault {
    address public immutable wired;
    address public immutable deployer;
    address public mine;

    error NotMine();
    error NotDeployer();
    error MineAlreadySet();
    error TransferFailed();

    constructor(address wired_) {
        wired = wired_;
        deployer = msg.sender;
        _trySkipNft();
    }

    function setMine(address mine_) external {
        if (msg.sender != deployer) revert NotDeployer();
        if (mine != address(0)) revert MineAlreadySet();
        mine = mine_;
        _trySkipNft();
    }

    function wiredBalance() external view returns (uint256) {
        return IERC20View(wired).balanceOf(address(this));
    }

    function payWinner(address winner, uint256 amount) external {
        if (msg.sender != mine) revert NotMine();
        if (!IERC20View(wired).transfer(winner, amount)) revert TransferFailed();
    }

    function _trySkipNft() internal {
        try IWired404(wired).setSkipNFT(true) {} catch {}
    }
}
