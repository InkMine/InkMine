// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {BurnPool} from "../src/BurnPool.sol";
import {InkGridMine} from "../src/InkGridMine.sol";
import {TestSeasons, SeasonSetup} from "../src/mocks/TestSeasons.sol";
import {MockUSDC} from "../src/mocks/MockUSDC.sol";
import {MockSwapAdapter} from "../src/mocks/MockSwapAdapter.sol";

contract SeasonsTest is Test {
    function test_seasonInventoryCoversTenAllTileRoundsAt125Usdc() public {
        vm.warp(1_800_000_000);
        TestSeasons registry = SeasonSetup.deploy(address(this), address(this));
        InkGridMine mine = registry.reset(0);
        address swap = address(mine.swapAdapter());
        assertEq(mine.hkt().balanceOf(swap), 100_000_000 ether);
        assertEq(mine.quotron().balanceOf(swap), 10_000_000 ether);
        assertEq(mine.gameToken().balanceOf(swap), 100_000 ether);
        assertEq(mine.hkt().balanceOf(address(this)), 5_000_000 ether);
        assertEq(mine.quotron().balanceOf(address(this)), 500 ether);
        assertEq(mine.rewardPool(), 900_000 ether);
        assertEq(MockSwapAdapter(swap).tokensPerUsdc(address(mine.gameToken())), 1 ether);
        uint8[] memory tiles = new uint8[](25);
        for (uint8 i; i < 25; i++) tiles[i] = i;
        mine.usdc().approve(address(mine.autoMiner()), 1_250e6);
        mine.autoMiner().start(1, tiles, 5e6, 10);
        for (uint256 i = 1; i <= 10; ++i) {
            if (i > 1) mine.autoMiner().run(i, 1);
            assertEq(mine.roundDeployed(i), 125e6);
            vm.warp(mine.closesAt() + 10);
            bytes memory proof = abi.encode(i);
            vm.mockCall(
                address(mine.verifier()),
                abi.encodeCall(mine.verifier().verify, (proof, mine.roundBeacon(i))),
                abi.encode(keccak256(proof))
            );
            mine.resolve(proof);
            assertEq(mine.pendingBuybackUsdc(), 4_800_000);
            assertEq(mine.pendingQuotronUsdc(), 1_200_000);
            uint256 until = vm.getBlockTimestamp() + 30 minutes;
            mine.setSwapBounds(address(mine.hkt()), 1_000 ether, until);
            mine.setSwapBounds(address(mine.quotron()), 100 ether, until);
            mine.setSwapBounds(address(mine.gameToken()), 1 ether, until);
            mine.executeBuys();
            (,,,, bool buys, bool allocating) = mine.upkeep();
            assertFalse(buys);
            assertFalse(allocating);
            assertEq(MockUSDC(address(mine.usdc())).allowance(address(mine), swap), 0);
            assertEq(mine.usdc().balanceOf(address(mine)), mine.totalUsdcLiabilities());
        }
        assertEq(mine.autoMiner().reserved(), 0);
        assertEq(mine.gameToken().balanceOf(swap), 99_952 ether);
        assertEq(mine.gameToken().balanceOf(mine.BURN_SINK()), 48 ether);
        assertEq(mine.quotron().balanceOf(swap), 9_998_800 ether);
        assertEq(mine.quotronJackpotBalance(), 1_200 ether);
        assertEq(mine.hkt().balanceOf(swap), 99_982_000 ether);
        assertEq(mine.usdc().balanceOf(swap), 78e6);
        assertEq(mine.usdcClaimable(address(this)), 1_105_500_000);
        assertEq(mine.protocolFeesAccrued(), 12_500_000);
        assertEq(mine.totalStakingFundedUsdc(), 6e6);
        assertEq(mine.burnPool().totalFundedUsdc(), 48e6);
        assertEq(mine.totalUsdcLiabilities(), 1_124e6);
        registry.reset(1);
        assertTrue(mine.retired());
    }

    function test_seasonAdapterRejectsOperatorControlsAndUnrelatedSwaps() public {
        TestSeasons registry = SeasonSetup.deploy(address(this), address(this));
        InkGridMine mine = registry.reset(0);
        MockSwapAdapter swap = MockSwapAdapter(address(mine.swapAdapter()));
        address gem = address(mine.gameToken());
        address usd = address(mine.usdc());
        assertEq(swap.creator(), address(registry));
        assertEq(swap.mine(), address(mine));
        vm.expectRevert(MockSwapAdapter.NotCreator.selector);
        swap.setRate(gem, 10 ether);
        vm.expectRevert(MockSwapAdapter.NotCreator.selector);
        swap.setFailSwaps(true);
        vm.expectRevert(MockSwapAdapter.NotCreator.selector);
        swap.bindMine(address(this));
        vm.prank(address(registry));
        vm.expectRevert(MockSwapAdapter.InvalidMine.selector);
        swap.bindMine(address(this));
        vm.expectRevert(MockSwapAdapter.InvalidMine.selector);
        swap.swapExactTokensForTokens(usd, 1e6, gem, 1, address(this));
        assertEq(swap.tokensPerUsdc(gem), 1 ether);
        assertFalse(swap.failSwaps());
        assertEq(mine.gameToken().balanceOf(address(swap)), 100_000 ether);
        assertEq(mine.gameToken().balanceOf(address(mine)), 900_000 ether);
    }

    function test_maintenanceIsOperatorAndCurrentSeasonOnly() public {
        vm.warp(1_800_000_000);
        TestSeasons registry = SeasonSetup.deploy(address(101), address(102));
        vm.expectRevert();
        registry.setPaused(0, true);
        InkGridMine mine = registry.reset(0);
        vm.prank(address(101));
        vm.expectRevert();
        registry.setPaused(1, true);
        vm.prank(address(102));
        vm.expectRevert();
        registry.setPaused(1, true);
        vm.expectRevert(InkGridMine.NotOwner.selector);
        mine.setPaused(true);
        vm.warp(vm.getBlockTimestamp() + 185);
        (uint256 initial,,) = mine.currentWindow();
        assertEq(initial, 4);
        registry.setPaused(1, true);
        assertTrue(mine.paused());
        vm.warp(vm.getBlockTimestamp() + 6 hours);
        (uint256 next, uint256 close, uint256 played) = mine.currentWindow();
        assertEq(next, 5);
        assertEq(close, 0);
        assertEq(played, 0);
        assertEq(mine.roundId(), 0);
        registry.setPaused(1, false);
        assertFalse(mine.paused());
        (next, close, played) = mine.currentWindow();
        assertEq(next, 5);
        assertEq(close, vm.getBlockTimestamp() + 60);
        assertEq(played, 0);
        vm.warp(close);
        (next, close,) = mine.currentWindow();
        assertEq(next, 6);
        assertEq(close, vm.getBlockTimestamp() + 60);
        InkGridMine fresh = registry.reset(1);
        assertTrue(mine.retired());
        vm.expectRevert();
        registry.setPaused(1, true);
        assertFalse(fresh.paused());
        registry.setPaused(2, true);
        assertTrue(fresh.paused());
    }

    function test_resetKeepsIndependentBurnAndStakeClaimsInOriginalSeason() public {
        uint256 due = 1_692_803_367 + (20_791_007 - 1) * 3;
        vm.warp(due - 69);
        address recipient = address(0xD3E);
        TestSeasons registry = SeasonSetup.deploy(recipient, address(this));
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
        a.setSwapBounds(address(a.gameToken()), 1 ether, due + 30 minutes);
        a.executeBuys();
        uint256 gross = a.unrefinedOf(address(this));
        a.claimTokens();
        assertEq(a.gameToken().balanceOf(recipient), gross / 10);
        assertEq(a.gameToken().balanceOf(address(this)), gross - gross / 10);
        assertEq(a.totalRefineFeesGem(), 0);
        assertEq(a.powerOf(address(this)), 500_000); // (25 + 25) / 100
        uint256 supply = pool.gameToken().totalSupply();
        a.gameToken().approve(address(a), 0.4 ether);
        a.stake(0.4 ether);
        a.gameToken().approve(address(pool), 0.5 ether);
        pool.burn(0.5 ether);
        assertEq(pool.gameToken().totalSupply(), supply - 0.5 ether);
        assertEq(a.gameToken().balanceOf(a.BURN_SINK()), 0.96 ether);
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
        a.unstake(0.4 ether);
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
