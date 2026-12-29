// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/// @notice Brand names and live-asset addresses. Nothing is deployed by this file.
library InkGridConfig {
    string internal constant GAME_NAME = "InkMine";
    string internal constant TOKEN_NAME = "Gem";
    string internal constant TOKEN_SYMBOL = "GEM";

    /// @dev Ink mainnet chain id. This package never deploys or spends there.
    uint256 internal constant INK_MAINNET_CHAIN_ID = 57_073;
    /// @dev Ink Sepolia testnet chain id. Test-launch scripts target this network only after approval.
    uint256 internal constant INK_SEPOLIA_CHAIN_ID = 763_373;

    /// @dev Documented Ink mainnet addresses. Testnet and local stacks use mocks, never these.
    /// Do not spend mainnet assets from this repository.
    address internal constant HKT_INK = 0xcf010BA185Fd6ee6027b141e2C32614D673f8258;
    /// @dev Ink mainnet QUOTRON. Name QUOTRONS, symbol QUOTRON, 18 decimals, totalSupply 901e18.
    address internal constant QUOTRON_INK = 0xfe858a0Dd13DB45Cc11E89902B44e139865e2012;

    uint256 internal constant TILE_COUNT = 25;

    uint256 internal constant BPS = 10_000;
    uint256 internal constant ADMIN_FEE_BPS = 100; // 1% of every deploy
    uint256 internal constant WIN_REFUND_BPS = 9_900; // 99%
    uint256 internal constant LOSE_REFUND_BPS = 8_910; // 89.1%
    uint256 internal constant LOSE_PROTOCOL_BPS = 990; // 9.9%
    uint256 internal constant LOSE_HKT_BPS = 100; // 1% of losing deploy
    uint256 internal constant LOSE_QUOTRON_BPS = 100; // 1% of losing deploy
    uint256 internal constant LOSE_BUYBACK_BPS = 790; // 7.9% of losing deploy

    uint256 internal constant EMISSION_DENOM = 60_000;
    uint256 internal constant MOTHERLODE_DIVISOR = 5;
    uint256 internal constant MOTHERLODE_MODULUS = 500;
    uint256 internal constant REFINE_FEE_BPS = 1_000; // 10%

    uint256 internal constant DEFAULT_ROUND_BLOCKS = 30; // ~60s if blocks are ~2s
    uint256 internal constant DEFAULT_REVEAL_TIMEOUT = 256;
    uint256 internal constant STREAK_CAP = 100;
    uint256 internal constant STREAK_SKIP_KEEP = 2; // skipping up to 2 rounds keeps the streak
    uint256 internal constant QUOTRON_UNIT = 1 ether; // 1 QUOTRON
}
