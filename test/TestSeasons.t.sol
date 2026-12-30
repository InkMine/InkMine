// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {BurnPool} from "../src/BurnPool.sol";
import {InkGridMine} from "../src/InkGridMine.sol";
import {TestSeasons, SeasonSetup} from "../src/mocks/TestSeasons.sol";
import {MockUSDC} from "../src/mocks/MockUSDC.sol";

contract SeasonsTest is Test {
    function test_resetKeepsIndependentBurnAndStakeClaimsInOriginalSeason() public {
        uint256 due = 1_692_803_367 + (20_791_007 - 1) * 3;
        vm.warp(due - 69);
        TestSeasons registry = SeasonSetup.deploy(address(this), address(this));
        InkGridMine a = registry.reset(0);
        BurnPool pool = a.burnPool();
        assertFalse(pool.useBurnSink());
        assertEq(pool.startedAt(), due - 69);
        assertEq(address(pool.mine()), address(a));
        assertEq(address(pool.usdc()), address(a.usdc()));
        assertEq(address(pool.gameToken()), address(a.gameToken()));
        uint8[] memory tiles = new uint8[](25);
        for (uint8 i; i < 25; i++) tiles[i] = i;
        a.usdc().approve(address(a), 25e6);
        a.deployForRound(1, tiles, 25e6);
        vm.warp(due);
        a.resolve(
            hex"8d2c8bbc37170dbacc5e280a21d4e195cff5f32a19fd6a58633fa4e4670478b5fb39bc13dd8f8c4372c5a76191198ac5"
        );
        a.setSwapBounds(address(a.hkt()), 1_000 ether, due + 30 minutes);
        a.setSwapBounds(address(a.quotron()), 100 ether, due + 30 minutes);
        a.setSwapBounds(address(a.gameToken()), 2_000 ether, due + 30 minutes);
        a.executeBuys();
        a.claimTokens();
        uint256 supply = pool.gameToken().totalSupply();
        a.gameToken().approve(address(a), 0.5 ether);
        a.stake(0.5 ether);
        a.gameToken().approve(address(pool), 0.5 ether);
        pool.burn(0.5 ether);
        assertEq(pool.gameToken().totalSupply(), supply - 0.5 ether);
        assertEq(a.gameToken().balanceOf(a.BURN_SINK()), 1_920 ether);
        assertEq(a.totalStakingFundedUsdc(), 120_000);
        assertEq(pool.totalFundedUsdc(), 960_000);

        vm.warp(due + 12 hours);
        InkGridMine b = registry.reset(1);
        assertTrue(a.retired());
        BurnPool other = b.burnPool();
        assertTrue(address(other) != address(pool));
        assertEq(address(other.usdc()), address(b.usdc()));
        assertEq(address(other.mine()), address(b));
        assertEq(other.totalFundedUsdc(), 0);
        assertEq(other.totalBurned(), 0);
        assertEq(other.earned(address(this)), 0);
        assertEq(b.totalStaked(), 0);
        assertEq(b.totalStakingFundedUsdc(), 0);
        assertEq(b.totalRefineFeesGem(), 0);
        assertEq(pool.earned(address(this)), 480_000);
        assertEq(a.stakingRewardOf(address(this)), 60_000);
        vm.expectRevert(BurnPool.Retired.selector);
        pool.burn(1);
        vm.warp(due + 24 hours);
        uint256 oldBalance = a.usdc().balanceOf(address(this));
        uint256 newBalance = b.usdc().balanceOf(address(this));
        pool.claim();
        a.claimStakingRewards();
        a.unstake(0.5 ether);
        assertEq(a.usdc().balanceOf(address(this)), oldBalance + 1_080_000);
        assertEq(b.usdc().balanceOf(address(this)), newBalance);
        assertEq(pool.totalClaimedUsdc(), 960_000);
        assertEq(a.usdc().balanceOf(address(pool)), 0);
        assertEq(a.usdc().balanceOf(address(a)), a.totalUsdcLiabilities());
        assertEq(pool.burnedOf(address(this)), 0.5 ether);
    }

    function test_resetIsIsolatedAndKeepsRefunds() public {
        vm.warp(1_800_000_000);
        TestSeasons r = SeasonSetup.deploy(address(this), address(this));
        InkGridMine a = r.reset(0);
        vm.prank(address(1));
        vm.expectRevert();
        r.reset(1);
        MockUSDC currency = MockUSDC(address(a.usdc()));
        currency.approve(address(a), 1e6);
        uint8[] memory tiles = new uint8[](1);
        assertEq(a.roundBlocks(), 60);
        currency.approve(address(a.autoMiner()), 3e6);
        a.autoMiner().start(1, tiles, 1e6, 3);
        vm.expectRevert(InkGridMine.RoundStillOpen.selector);
        r.reset(1);
        vm.warp(a.closesAt() + a.revealTimeout() + 10);
        a.voidRound();
        InkGridMine b = r.reset(1);
        assertTrue(a.retired());
        assertEq(address(r.mines(1)), address(a));
        assertEq(address(r.mines(2)), address(b));
        assertTrue(address(a.usdc()) != address(b.usdc()));
        assertEq(b.rewardPool(), 900000 ether);
        assertEq(b.usdcClaimable(address(this)), 0);
        (uint256 id,,uint256 played) = b.currentWindow();
        assertEq(id, 1);
        assertEq(played, 0);
        vm.expectRevert();
        r.reset(1);
        vm.expectRevert(InkGridMine.RoundClosed.selector);
        a.deployForRound(1, tiles, 1e6);
        uint256 before = currency.balanceOf(address(this));
        (uint256 due,) = a.autoMiner().due();
        assertEq(due, 0);
        a.autoMiner().stop();
        assertEq(currency.balanceOf(address(this)), before + 2e6);
        before = currency.balanceOf(address(this));
        a.claimUsdc();
        assertEq(currency.balanceOf(address(this)), before + 1e6);
    }

    function test_noMainnetSeasons() public {
        vm.chainId(57073);
        vm.expectRevert();
        new TestSeasons(address(0), address(0), address(this), address(this));
    }
}
