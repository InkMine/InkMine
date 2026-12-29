// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/// @notice Minimal WIRED / ERC-404 surface used by the prize vault.
interface IWired404 {
    function setSkipNFT(bool skip) external;
    function getSkipNFT(address account) external view returns (bool);
    function balanceOf(address account) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
}
