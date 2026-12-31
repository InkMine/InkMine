// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {InkGridMine} from "../src/InkGridMine.sol";
import {AutoMiner} from "../src/AutoMiner.sol";
import {EmissionHarness} from "./MainnetEmission.t.sol";
import {InkOpeningCheck} from "../src/candidate/InkMainnetMine.sol";
import {InkGridConfig as C} from "../src/InkGridConfig.sol";
import {PrizeVault} from "../src/PrizeVault.sol";
import {InkGridToken} from "../src/token/InkGridToken.sol";
import {MockUSDC} from "../src/mocks/MockUSDC.sol";
import {MockQUOTRON} from "../src/mocks/MockQUOTRON.sol";
import {MockSwapAdapter} from "../src/mocks/MockSwapAdapter.sol";

contract TestRoutes is MockSwapAdapter {
    address public immutable gem;
    constructor(address token) { gem = token; }
}

contract EmptyReceipt {
    function transferFrom(address, address, uint256) external pure returns (bool) { return true; }
    function balanceOf(address) external pure returns (uint256) { return 0; }
}

contract PrizeAndPolicyTest is Test {
    MockUSDC usd = MockUSDC(C.USDC_INK);
    MockQUOTRON hkt = MockQUOTRON(C.HKT_INK);
    MockQUOTRON q = MockQUOTRON(C.QUOTRON_INK);
    InkGridToken gem;
    EmissionHarness mine;
    PrizeVault vault;
    InkOpeningCheck rules;
    TestRoutes adapter;
    address miner = address(0xBEEF);

    function setUp() public {
        vm.chainId(57073);
        vm.warp(1_800_000_000);
        vm.etch(C.USDC_INK, type(MockUSDC).runtimeCode);
        vm.etch(C.QUOTRON_INK, type(MockQUOTRON).runtimeCode);
        vm.etch(C.HKT_INK, type(MockQUOTRON).runtimeCode);
        gem = new InkGridToken(100_000 ether, address(this));
        vault = new PrizeVault(C.QUOTRON_INK);
        adapter = new TestRoutes(address(gem));
        mine = new EmissionHarness(address(gem), address(vault), address(adapter));
        adapter.bindMine(address(mine));
        vault.setMine(address(mine));
        rules = mine.opening();
        assertEq(address(rules.parent()), address(mine));
        gem.transfer(address(mine), 90_000 ether);
        gem.transfer(address(adapter), 100 ether);
        deal(address(q), address(adapter), 100 ether);
        adapter.setRate(address(gem), 0.25 ether);
        adapter.setRate(address(q), 0.001 ether);
        mine.syncRewards();
        vm.prank(mine.owner());
        mine.setPaused(false);
        deal(address(usd), miner, 100_000e6);
        vm.prank(miner);
        usd.approve(address(mine), type(uint256).max);
        deal(address(hkt), address(this), 200_000 ether);
        deal(address(q), address(this), 10 ether);
        gem.approve(address(vault), type(uint256).max);
        q.approve(address(vault), type(uint256).max);
        hkt.approve(address(vault), type(uint256).max);
    }

    function _enter(uint256 amount) private {
        vm.prank(miner);
        mine.deployForRound(0, new uint8[](1), amount);
    }

    function _miss(uint256 amount) private {
        _enter(amount);
        mine.settleForTest(1, false);
    }

    function _ages(uint256 g, uint256 t) private view {
        (,, uint256 a,,, uint256 b) = rules.purchaseStatus();
        assertEq(a, g);
        assertEq(b, t);
    }

    function _quotes() private {
        vm.startPrank(mine.keeper());
        mine.setSwapBounds(address(gem), 0.2 ether, block.timestamp + 60);
        mine.setSwapBounds(address(q), 0.0009 ether, block.timestamp + 60);
        vm.stopPrank();
    }

    function testIndependentClocksAndStillLiveQuotes() public {
        (uint256 g, uint256 n,, uint256 t, uint256 m,) = rules.purchaseStatus();
        assertEq(g, 50e6);
        assertEq(n, 30);
        assertEq(t, 5e6);
        assertEq(m, 10);
        _quotes();
        for (uint256 i = 1; i <= 30; ++i) {
            _miss(1e6);
            _ages(i, (i - 1) % 10 + 1);
            mine.executeBuys();
            _ages(i % 30, i % 10);
            assertEq(mine.pendingBuybackUsdc(), (i % 30) * 40_000);
            assertEq(mine.pendingQuotronUsdc(), (i % 10) * 10_000);
            assertEq(mine.totalUsdcLiabilities(), usd.balanceOf(address(mine)));
        }
        assertEq(gem.balanceOf(mine.BURN_SINK()), 0.3 ether);
        assertEq(vault.quotronBalance(), 0.0003 ether);
        _miss(1e6);
        mine.executeBuys();
        _ages(1, 1);
    }

    function testAmountFailureRetryAndNewBudget() public {
        _miss(500e6);
        _quotes();
        mine.executeBuys();
        _ages(1, 0);
        assertEq(mine.pendingBuybackUsdc(), 20e6);
        _miss(750e6);
        adapter.setFailSwaps(true);
        mine.executeBuys();
        _ages(2, 1);
        assertEq(mine.pendingBuybackUsdc(), 50e6);
        assertEq(mine.pendingQuotronUsdc(), 7_500_000);
        assertEq(usd.allowance(address(mine), address(adapter)), 0);
        adapter.setFailSwaps(false);
        mine.executeBuys();
        _ages(0, 0);
        assertEq(gem.balanceOf(mine.BURN_SINK()), 12.5 ether);
        assertEq(mine.totalUsdcLiabilities(), usd.balanceOf(address(mine)));
    }

    function testIdleOpenVoidAndPauseDoNotAgeBudget() public {
        _miss(1e6);
        vm.warp(block.timestamp + 7 days);
        _ages(1, 1);
        _enter(1e6);
        _ages(1, 1);
        vm.warp(block.timestamp + 400);
        mine.voidRound();
        _ages(1, 1);
        vm.prank(mine.owner());
        mine.setPaused(true);
        vm.warp(block.timestamp + 3 days);
        _ages(1, 1);
        vm.prank(mine.owner());
        mine.setPaused(false);
        _enter(1e6);
        mine.settleForTest(0, false);
        _ages(2, 2);
    }

    function testAdjustmentsOwnerOnlyAndKeepWait() public {
        _miss(1e6);
        _miss(1e6);
        vm.expectRevert(InkOpeningCheck.NotOwner.selector);
        rules.setPurchasePolicy(true, 1e6, 1);
        vm.startPrank(mine.owner());
        vm.expectRevert(InkOpeningCheck.BadPolicy.selector);
        rules.setPurchasePolicy(false, 9_999, 10);
        vm.expectRevert(InkOpeningCheck.BadPolicy.selector);
        rules.setPurchasePolicy(true, 10_000e6 + 1, 10);
        vm.expectRevert(InkOpeningCheck.BadPolicy.selector);
        rules.setPurchasePolicy(false, 10_000, 0);
        vm.expectRevert(InkOpeningCheck.BadPolicy.selector);
        rules.setPurchasePolicy(true, 10_000, 1441);
        rules.setPurchasePolicy(true, 20e6, 2);
        vm.stopPrank();
        mine.executeBuys();
        _ages(2, 2);
        _quotes();
        mine.executeBuys();
        _ages(0, 2);
    }

    function testDonationsDoNotMintOrChangePowerAndPayNormalShares() public {
        mine.donate(0, 1 ether);
        mine.donate(1, 100 ether);
        mine.syncRewards();
        assertEq(mine.rewardPool(), 90_000 ether);
        assertEq(mine.gemReleased(), 0);
        assertEq(mine.powerOf(address(this)), 0);
        assertEq(mine.motherlodePot(), 1 ether);
        assertEq(mine.motherlodeHktPot(), 100 ether);
        _enter(1e6);
        mine.settleForTest(0, true);
        assertEq(mine.motherlodePot(), 0.24 ether);
        assertEq(mine.motherlodeHktPot(), 20 ether);
        assertEq(mine.hktClaimable(miner), 80 ether);
        assertEq(mine.gemReleased(), 1.2 ether);
        assertEq(mine.totalUnrefined(), 1.96 ether);
        assertEq(mine.totalStaked(), 0);
        assertEq(mine.usdcClaimable(address(this)), 0);
    }

    function testDonatedQuotronOpensOnlyWithPower() public {
        deal(address(q), address(vault), 0.9 ether);
        mine.donate(2, 0.1 ether);
        assertFalse(mine.jackpotDrawOpen());
        assertEq(vault.donationRoom(2, miner), 0);
        _miss(10e6);
        vm.prank(miner);
        mine.enterDraw(1, 1);
        assertTrue(mine.jackpotDrawOpen());
        assertEq(mine.ticketWeight(1, address(this)), 0);
        vm.expectRevert(PrizeVault.DonationUnavailable.selector);
        mine.donate(2, 0.1 ether);
    }

    function testDonationTriggersDrawAndNeverGrantsPower() public {
        _miss(10e6);
        vm.prank(miner);
        mine.enterDraw(1, 1);
        deal(address(q), address(vault), 0.95 ether);
        mine.donate(2, 0.05 ether);
        assertTrue(mine.jackpotDrawOpen());
        assertEq(mine.epochTotalWeight(1), 1);
        assertEq(mine.powerOf(address(this)), 0);
    }

    function _threeBounds() private {
        _quotes();
        vm.prank(mine.keeper());
        mine.setSwapBounds(address(hkt), 1 ether, vm.getBlockTimestamp() + 60);
    }

    function _invalidated() private view {
        assertEq(mine.quoteValidUntil(address(gem)), 0);
        assertEq(mine.quoteValidUntil(address(q)), 0);
        assertEq(mine.quoteValidUntil(address(hkt)), 0);
    }

    function testOwnerTransferExpiryCancelAndRoleSeparation() public {
        address admin = mine.owner();
        address next = address(0x789);
        vm.expectRevert(InkOpeningCheck.NotOwner.selector);
        rules.nominateOwner(next);
        vm.startPrank(admin);
        vm.expectRevert(InkOpeningCheck.BadPolicy.selector);
        rules.nominateOwner(address(0));
        address oldKeeper = mine.keeper();
        vm.expectRevert(InkOpeningCheck.BadPolicy.selector);
        rules.nominateOwner(oldKeeper);
        vm.expectRevert(InkGridMine.BadValue.selector);
        mine.setKeeper(admin);
        vm.expectRevert(InkGridMine.BadValue.selector);
        mine.setProtocolFeeRecipient(oldKeeper);
        rules.nominateOwner(next);
        mine.setKeeper(next);
        vm.stopPrank();
        vm.expectRevert(InkOpeningCheck.NotOwner.selector);
        rules.consumeNomination(next);
        vm.prank(next);
        vm.expectRevert(InkOpeningCheck.BadPolicy.selector);
        mine.acceptOwnership();
        vm.startPrank(admin);
        mine.setKeeper(oldKeeper);
        rules.cancelOwnerTransfer();
        vm.stopPrank();
        vm.prank(next);
        vm.expectRevert(InkOpeningCheck.NotOwner.selector);
        mine.acceptOwnership();
        vm.prank(admin);
        rules.nominateOwner(next);
        vm.warp(rules.ownerDeadline() + 1);
        vm.prank(next);
        vm.expectRevert(InkOpeningCheck.NotOwner.selector);
        mine.acceptOwnership();
        assertEq(mine.owner(), admin);
    }

    function testTwoStepHandoverInvalidatesOldIntentButPreservesClaims() public {
        _miss(10e6);
        uint256 refund = mine.usdcClaimable(miner);
        address admin = mine.owner();
        address next = address(0x789);
        vm.startPrank(admin);
        rules.nominateOwner(next);
        mine.setSwapAdapter(address(vault));
        vm.stopPrank();
        assertEq(mine.owner(), admin);
        vm.warp(rules.ownerDeadline());
        _threeBounds();
        vm.prank(next);
        mine.acceptOwnership();
        _invalidated();
        assertEq(mine.owner(), next);
        assertEq(rules.pendingOwner(), address(0));
        assertEq(rules.ownerDeadline(), 0);
        assertEq(mine.proposedAdapter(), address(0));
        assertEq(mine.adapterReadyAt(), 0);
        vm.prank(admin);
        vm.expectRevert(InkGridMine.NotOwner.selector);
        mine.setPaused(true);
        vm.prank(admin);
        vm.expectRevert(InkOpeningCheck.NotOwner.selector);
        rules.setPurchasePolicy(true, 10_000, 1);
        vm.startPrank(next);
        mine.setPaused(true);
        rules.setPurchasePolicy(true, 1e6, 30);
        vm.stopPrank();
        assertGt(refund, 0);
        assertEq(mine.usdcClaimable(miner), refund);
        vm.prank(miner);
        mine.claimUsdc();
        assertEq(mine.usdcClaimable(miner), 0);
    }

    function testTradingPauseDoesNotFreezeSettlementAndRestartNeedsFreshBounds() public {
        _threeBounds();
        vm.expectRevert(InkGridMine.NotOwner.selector);
        mine.setPurchasesPaused(true);
        vm.prank(mine.owner());
        mine.setPurchasesPaused(true);
        _invalidated();
        assertTrue(mine.purchasesPaused());
        assertFalse(mine.paused());
        vm.prank(mine.keeper());
        vm.expectRevert(InkGridMine.InvalidSwap.selector);
        mine.setSwapBounds(address(q), 1, vm.getBlockTimestamp() + 30);
        _miss(1_250e6);
        uint256 beforeBalance = usd.balanceOf(address(mine));
        mine.executeBuys();
        _ages(1, 1);
        assertEq(usd.balanceOf(address(mine)), beforeBalance);
        assertEq(mine.totalUsdcLiabilities(), beforeBalance);
        vm.prank(mine.owner());
        mine.setPurchasesPaused(false);
        mine.executeBuys();
        _ages(1, 1);
        _quotes();
        mine.executeBuys();
        _ages(0, 0);
        assertEq(mine.totalUsdcLiabilities(), usd.balanceOf(address(mine)));
    }

    function testReplaceKeeperAndCancelMatureAdapter() public {
        _threeBounds();
        address prior = mine.keeper();
        address admin = mine.owner();
        TestRoutes other = new TestRoutes(address(gem));
        vm.startPrank(admin);
        mine.setKeeper(address(0x419));
        mine.setSwapAdapter(address(other));
        vm.stopPrank();
        _invalidated();
        vm.prank(prior);
        vm.expectRevert(InkGridMine.NotKeeper.selector);
        mine.setSwapBounds(address(gem), 1, vm.getBlockTimestamp() + 30);
        vm.warp(mine.adapterReadyAt());
        vm.expectRevert(InkGridMine.NotOwner.selector);
        mine.cancelSwapAdapter();
        vm.startPrank(admin);
        mine.cancelSwapAdapter();
        vm.expectRevert(InkGridMine.AdapterNotReady.selector);
        mine.activateSwapAdapter();
        vm.stopPrank();
        assertEq(mine.adapterReadyAt(), 0);
        assertEq(address(mine.swapAdapter()), address(adapter));
    }

    function testDoublePauseWithKeeperOfflineAndPublicRefund() public {
        AutoMiner bot = mine.autoMiner();
        uint256 before = usd.balanceOf(miner);
        (uint256 window,,) = mine.currentWindow();
        vm.startPrank(miner);
        usd.approve(address(bot), 5e6);
        bot.start(window, new uint8[](1), 1e6, 5);
        vm.stopPrank();
        vm.startPrank(mine.owner());
        mine.setPaused(true);
        mine.setPurchasesPaused(true);
        vm.expectRevert(InkGridMine.RoundStillOpen.selector);
        mine.retire();
        vm.stopPrank();
        vm.prank(miner);
        bot.stop();
        assertEq(usd.balanceOf(miner), before - 1e6);
        uint256 deadline = 1692803367 + (uint256(mine.roundBeacon(window)) - 1) * 3 + 256;
        vm.warp(deadline);
        vm.expectRevert(InkGridMine.VoidTooEarly.selector);
        mine.voidRound();
        vm.warp(deadline + 1);
        vm.prank(address(0x987));
        mine.voidRound();
        vm.prank(miner);
        mine.claimUsdc();
        assertEq(usd.balanceOf(miner), before);
        assertEq(mine.totalUsdcLiabilities(), 0);
        assertEq(mine.gemReleased(), 0);
        assertEq(bot.reserved(), 0);
    }

    function testPausedDrawDoesNotStartAndTimeoutReturnsPower() public {
        _miss(10e6);
        uint256 available = mine.availablePower(miner);
        vm.prank(miner);
        mine.enterDraw(1, 1);
        vm.prank(mine.owner());
        mine.setPaused(true);
        deal(address(q), address(vault), 1 ether);
        mine.executeBuys();
        assertFalse(mine.jackpotDrawOpen());
        vm.prank(mine.owner());
        mine.setPaused(false);
        mine.executeBuys();
        assertTrue(mine.jackpotDrawOpen());
        vm.prank(mine.owner());
        mine.setPaused(true);
        uint256 deadline = 1692803367 + (uint256(mine.drawBeacon(1)) - 1) * 3 + 256;
        vm.warp(deadline);
        vm.expectRevert(InkGridMine.VoidTooEarly.selector);
        mine.voidJackpotDraw();
        vm.warp(deadline + 1);
        mine.voidJackpotDraw();
        assertEq(mine.availablePower(miner), available);
        assertEq(vault.quotronBalance(), 1 ether);
    }

    function testLimitsAndUtcRollover() public {
        for (uint8 kind; kind < 3; ++kind) {
            (uint256 min, uint256 max,,) = vault.limits(kind);
            vm.expectRevert(PrizeVault.DonationUnavailable.selector);
            mine.donate(kind, min - 1);
            vm.expectRevert(PrizeVault.DonationUnavailable.selector);
            mine.donate(kind, max + 1);
            mine.donate(kind, max);
            mine.donate(kind, max);
            assertEq(vault.donationRoom(kind, address(this)), 0);
            vm.expectRevert(PrizeVault.DonationUnavailable.selector);
            mine.donate(kind, min);
        }
        for (uint160 i = 10; i < 14; ++i) {
            address user = address(i);
            gem.transfer(user, 20 ether);
            vm.startPrank(user);
            gem.approve(address(vault), 20 ether);
            mine.donate(0, 10 ether);
            mine.donate(0, 10 ether);
            vm.stopPrank();
        }
        assertEq(mine.motherlodePot(), 100 ether);
        assertEq(vault.donationRoom(0, miner), 0);
        vm.warp(block.timestamp + 1 days);
        assertEq(vault.donationRoom(0, address(this)), 10 ether);
        mine.donate(0, 0.01 ether);
    }

    function testAccessExactTransferAndUnavailableWindows() public {
        vm.expectRevert(PrizeVault.NotMine.selector);
        vault.collectDonation(address(this), 0, 1 ether);
        vm.expectRevert(PrizeVault.UnknownAsset.selector);
        mine.donate(3, 1 ether);
        vm.etch(C.HKT_INK, type(EmptyReceipt).runtimeCode);
        vm.expectRevert(PrizeVault.TransferFailed.selector);
        mine.donate(1, 10_000 ether);
        assertEq(mine.motherlodeHktPot(), 0);
        assertEq(vault.donationRoom(1, address(this)), 10_000 ether);
        vm.prank(mine.owner());
        mine.setPaused(true);
        vm.expectRevert(PrizeVault.DonationUnavailable.selector);
        mine.donate(0, 1 ether);
        vm.prank(mine.owner());
        mine.setPaused(false);
        _enter(1e6);
        vm.warp(mine.closesAt());
        vm.expectRevert(PrizeVault.DonationUnavailable.selector);
        mine.donate(0, 1 ether);
        mine.settleForTest(1, false);
        vm.startPrank(mine.owner());
        vm.expectRevert();
        mine.retire();
        mine.setPaused(true);
        mine.retire();
        vm.stopPrank();
        assertEq(vault.donationRoom(0, miner), 0);
    }
}
