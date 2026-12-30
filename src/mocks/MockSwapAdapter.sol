// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {ISwapAdapter} from "../interfaces/ISwapAdapter.sol";

interface IERC20Like {
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function balanceOf(address account) external view returns (uint256);
}

/// @notice Local mock swap. Fixed rates versus 1 USDC (6 decimals). Optional forced failure.
/// Never talks to a live pool.
contract MockSwapAdapter is ISwapAdapter {
    address public immutable creator = msg.sender;
    address public mine;
    mapping(address => uint256) public tokensPerUsdc; // token wei out per 1 USDC in
    bool public failSwaps;

    error NotCreator();
    error InvalidMine();
    error SwapFailed();
    error UnknownToken();
    error Slippage();
    error InsufficientInventory();

    modifier onlyCreator() {
        if (msg.sender != creator) revert NotCreator();
        _;
    }

    /// @dev TestSeasons binds the adapter before funding it. Standalone fixtures may leave it unbound.
    function bindMine(address mine_) external onlyCreator {
        if (mine != address(0) || mine_.code.length == 0) revert InvalidMine();
        mine = mine_;
    }

    function setRate(address token, uint256 tokensPerUsdc_) external onlyCreator {
        tokensPerUsdc[token] = tokensPerUsdc_;
    }

    function setFailSwaps(bool fail) external onlyCreator {
        failSwaps = fail;
    }

    function swapExactTokensForTokens(
        address tokenIn,
        uint256 amountIn,
        address tokenOut,
        uint256 minOut,
        address recipient
    ) external returns (uint256 amountOut) {
        if (mine != address(0) && msg.sender != mine) revert InvalidMine();
        if (failSwaps) revert SwapFailed();
        uint256 rate = tokensPerUsdc[tokenOut];
        if (rate == 0) revert UnknownToken();
        amountOut = (amountIn * rate) / 1e6;
        if (amountOut < minOut) revert Slippage();
        if (IERC20Like(tokenOut).balanceOf(address(this)) < amountOut) revert InsufficientInventory();
        if (!IERC20Like(tokenIn).transferFrom(msg.sender, address(this), amountIn)) revert SwapFailed();
        IERC20Like(tokenOut).transfer(recipient, amountOut);
    }
}
