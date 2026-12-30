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
    /// @dev Circle USDC for Ink fork rehearsals. Local and Ink Sepolia deployments use MockUSDC.
    address internal constant USDC_INK = 0x2D270e6886d130D724215A266106e6832161EAEd;

    uint256 internal constant TILE_COUNT = 25;

    uint256 internal constant BPS = 10_000;
    uint256 internal constant WIN_REFUND_BPS = 9_900; // 99% of winning-tile deploy
    uint256 internal constant WIN_PROTOCOL_BPS = 100; // 1% of winning-tile deploy
    uint256 internal constant LOSE_REFUND_BPS = 8_800; // 88% of losing-tile deploy
    uint256 internal constant LOSE_BUYBACK_BPS = 400; // 4% buys GEM to 0xdead
    uint256 internal constant LOSE_BURN_BPS = 400; // 4% USDC streamed exclusively to Burn positions
    uint256 internal constant LOSE_HKT_BPS = 100; // 1% buys HKT for winning-tile miners
    uint256 internal constant LOSE_QUOTRON_BPS = 100; // 1% buys QUOTRON for the jackpot
    uint256 internal constant LOSE_PROTOCOL_BPS = 100; // 1% protocol
    uint256 internal constant LOSE_MOTHERLODE_HKT_BPS = 50; // 0.5% buys HKT for Motherlode
    uint256 internal constant LOSE_STAKING_BPS = 50; // 0.5% of losing deploy, paid to GEM stakers in USDC
    uint256 internal constant STAKE_STREAM_DURATION = 24 hours;

    uint256 internal constant GEM_TOTAL_SUPPLY = 1_000_000 ether;
    /// @dev Hookit requires the pool to keep at least 10% of supply, so the game reserve is 900,000 GEM.
    uint256 internal constant GAME_MINING_RESERVE = 900_000 ether;
    uint256 internal constant EMISSION_T1_RATE = 1.2 ether;
    uint256 internal constant EMISSION_FLOOR_RATE = 0.12 ether;
    uint256 internal constant EMISSION_T1_ROUNDS = 105_000;
    uint256 internal constant MOTHERLODE_MODULUS = 625;
    uint256 internal constant MOTHERLODE_PAYOUT_BPS = 8_000; // 80% paid, 20% seeds the next pot
    uint256 internal constant REFINE_FEE_BPS = 1_000; // 10%

    /// @dev Cumulative GEM released from the reserve at the end of each of the first eight tranches.
    /// Each tranche budget is 126_000 * 0.95^(n-1), matching rate * duration when every round
    /// releases the full tranche rate. Clocked by GEM released, not calendar time.
    uint256 internal constant EMISSION_T1_END = 126_000 ether;
    uint256 internal constant EMISSION_T2_END = 245_700 ether;
    uint256 internal constant EMISSION_T3_END = 359_415 ether;
    uint256 internal constant EMISSION_T4_END = 467_444.25 ether;
    uint256 internal constant EMISSION_T5_END = 570_072.0375 ether;
    uint256 internal constant EMISSION_T6_END = 667_568.435625 ether;
    uint256 internal constant EMISSION_T7_END = 760_190.01384375 ether;
    uint256 internal constant EMISSION_T8_END = 848_180.5131515625 ether;

    uint256 internal constant EMISSION_T2_RATE = 0.9 ether;
    uint256 internal constant EMISSION_T3_RATE = 0.675 ether;
    uint256 internal constant EMISSION_T4_RATE = 0.50625 ether;
    uint256 internal constant EMISSION_T5_RATE = 0.3796875 ether;
    uint256 internal constant EMISSION_T6_RATE = 0.284765625 ether;
    uint256 internal constant EMISSION_T7_RATE = 0.21357421875 ether;
    uint256 internal constant EMISSION_T8_RATE = 0.1601806640625 ether;

    uint256 internal constant DEFAULT_ROUND_BLOCKS = 60; // One second per block on Ink.
    uint256 internal constant DEFAULT_REVEAL_TIMEOUT = 256;
    uint256 internal constant STREAK_CAP = 100;
    uint256 internal constant STREAK_SKIP_KEEP = 2; // skipping up to 2 rounds keeps the streak
    uint256 internal constant QUOTRON_UNIT = 1 ether; // 1 QUOTRON
    uint256 internal constant USDC_DECIMALS = 6;
    uint256 internal constant USDC_UNIT = 1e6;
}
