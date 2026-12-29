// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/// @notice ETH-in swap used for HKT, QUOTRON, and game-token buybacks.
/// Local tests use MockSwapAdapter. A live adapter is out of scope for v1.
interface ISwapAdapter {
    function swapExactEthForTokens(address token, uint256 minOut, address recipient)
        external
        payable
        returns (uint256 amountOut);
}
