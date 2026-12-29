// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/// @notice Working names and live-asset addresses. Change names here; nothing is deployed by this file.
library InkGridConfig {
    string internal constant GAME_NAME = "InkGrid";
    string internal constant TOKEN_NAME = "InkGrid";
    string internal constant TOKEN_SYMBOL = "INKGRID";

    /// @dev Documented Ink addresses. Local tests and the local frontend use mocks, never these.
    address internal constant HKT_INK = 0xcf010BA185Fd6ee6027b141e2C32614D673f8258;
    address internal constant WIRED_INK = 0xC7d264d906B488ef6660005af5450c979F58006c;

    uint256 internal constant TILE_COUNT = 25;
    uint256 internal constant SOLO_TILE_COUNT = 10;
    uint256 internal constant SPLIT_TILE_COUNT = 15;

    uint256 internal constant BPS = 10_000;
    uint256 internal constant ADMIN_FEE_BPS = 100; // 1% of every deploy
    uint256 internal constant WIN_REFUND_BPS = 9_900; // 99%
    uint256 internal constant LOSE_REFUND_BPS = 8_910; // 89.1%
    uint256 internal constant LOSE_PROTOCOL_BPS = 990; // 9.9%
    uint256 internal constant LOSE_HKT_BPS = 100; // 1% of losing deploy
    uint256 internal constant LOSE_WIRED_BPS = 100; // 1% of losing deploy
    uint256 internal constant LOSE_BUYBACK_BPS = 790; // 7.9% of losing deploy

    uint256 internal constant EMISSION_DENOM = 60_000;
    uint256 internal constant MOTHERLODE_DIVISOR = 5;
    uint256 internal constant MOTHERLODE_MODULUS = 500;
    uint256 internal constant REFINE_FEE_BPS = 1_000; // 10%

    uint256 internal constant DEFAULT_ROUND_BLOCKS = 30; // ~60s if blocks are ~2s
    uint256 internal constant DEFAULT_REVEAL_TIMEOUT = 256;
    uint256 internal constant STREAK_CAP = 100;
    uint256 internal constant STREAK_SKIP_KEEP = 2; // skipping up to 2 rounds keeps the streak
    uint256 internal constant WIRED_UNIT = 1 ether; // 1 WIRED
    uint256 internal constant WIRED_SYNC_LIMIT = 64;
}
