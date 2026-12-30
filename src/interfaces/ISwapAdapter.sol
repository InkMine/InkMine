// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/// @notice USDC-in swap used for HKT, QUOTRON, and game-token buybacks.
/// Local and Sepolia deployments use MockSwapAdapter. The Ink candidate is for fork rehearsal.
interface ISwapAdapter {
    function swapExactTokensForTokens(
        address tokenIn,
        uint256 amountIn,
        address tokenOut,
        uint256 minOut,
        address recipient
    ) external returns (uint256 amountOut);
}
