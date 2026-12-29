// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/// @notice USDC-in swap used for HKT, QUOTRON, and game-token buybacks.
/// Local tests use MockSwapAdapter. A live adapter is out of scope for v1.
interface ISwapAdapter {
    function swapExactTokensForTokens(
        address tokenIn,
        uint256 amountIn,
        address tokenOut,
        uint256 minOut,
        address recipient
    ) external returns (uint256 amountOut);
}
