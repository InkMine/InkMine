// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {ISwapAdapter} from "../interfaces/ISwapAdapter.sol";

interface IERC20Like {
    function transfer(address to, uint256 amount) external returns (bool);
    function balanceOf(address account) external view returns (uint256);
}

interface ISkipNft {
    function setSkipNFT(bool skip) external;
}

/// @notice Local mock swap. Fixed rates, optional forced failure. Never talks to a live pool.
contract MockSwapAdapter is ISwapAdapter {
    mapping(address => uint256) public tokensPerEth; // token wei out per 1 ETH in
    bool public failSwaps;

    error SwapFailed();
    error UnknownToken();
    error Slippage();
    error InsufficientInventory();

    function setRate(address token, uint256 tokensPerEth_) external {
        tokensPerEth[token] = tokensPerEth_;
    }

    function setFailSwaps(bool fail) external {
        failSwaps = fail;
    }

    /// @notice Lets the mock inventory wallet opt out of WIRED NFT sync.
    function skipWiredNfts(address wired) external {
        ISkipNft(wired).setSkipNFT(true);
    }

    function swapExactEthForTokens(address token, uint256 minOut, address recipient)
        external
        payable
        returns (uint256 amountOut)
    {
        if (failSwaps) revert SwapFailed();
        uint256 rate = tokensPerEth[token];
        if (rate == 0) revert UnknownToken();
        amountOut = (msg.value * rate) / 1 ether;
        if (amountOut < minOut) revert Slippage();
        if (IERC20Like(token).balanceOf(address(this)) < amountOut) revert InsufficientInventory();
        IERC20Like(token).transfer(recipient, amountOut);
    }

    receive() external payable {}
}
