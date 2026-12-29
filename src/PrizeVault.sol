// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

interface IERC20View {
    function balanceOf(address account) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
}

interface ISkipNft {
    function setSkipNFT(bool skip) external;
}

/// @notice Holds QUOTRON for the grand prize. If a token exposes setSkipNFT, the vault opts out.
contract PrizeVault {
    address public immutable quotron;
    address public immutable deployer;
    address public mine;

    error NotMine();
    error NotDeployer();
    error MineAlreadySet();
    error TransferFailed();

    constructor(address quotron_) {
        quotron = quotron_;
        deployer = msg.sender;
        _trySkipNft();
    }

    function setMine(address mine_) external {
        if (msg.sender != deployer) revert NotDeployer();
        if (mine != address(0)) revert MineAlreadySet();
        mine = mine_;
        _trySkipNft();
    }

    function quotronBalance() external view returns (uint256) {
        return IERC20View(quotron).balanceOf(address(this));
    }

    function payWinner(address winner, uint256 amount) external {
        if (msg.sender != mine) revert NotMine();
        if (!IERC20View(quotron).transfer(winner, amount)) revert TransferFailed();
    }

    function _trySkipNft() internal {
        try ISkipNft(quotron).setSkipNFT(true) {} catch {}
    }
}
