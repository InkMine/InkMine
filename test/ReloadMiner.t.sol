// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {ReloadMiner, ReloadMinerFactory} from "../src/reload/ReloadMiner.sol";
import {InkMainnetMine} from "../src/candidate/InkMainnetMine.sol";
import {InkGridConfig as C} from "../src/InkGridConfig.sol";
import {InkGridToken} from "../src/token/InkGridToken.sol";
import {PrizeVault} from "../src/PrizeVault.sol";
import {MockUSDC} from "../src/mocks/MockUSDC.sol";
import {MockHKT} from "../src/mocks/MockHKT.sol";
import {MockQUOTRON} from "../src/mocks/MockQUOTRON.sol";

contract ReloadWiring {
    address public mine;
    address public gem;

    function bind(address m, address g) external {
        mine = m;
        gem = g;
    }
}

// No new entry points on the deployed mine. Only the local fixture can pick a tile or seed HKT.
contract ReloadHarness is InkMainnetMine {
    constructor(address gem, address vault, address adapter)
        InkMainnetMine(gem, vault, adapter, address(11), address(12), address(13), 10000)
    {}

    function win(uint8 tile) external {
        _settle(tile, false);
    }

    function seedHkt(address account, uint256 amount) external {
        hktClaimable[account] = amount;
    }
}

contract ReloadMinerTest is Test {
    ReloadHarness mine;
    ReloadMinerFactory factory;
    ReloadMiner a;
    MockUSDC usd = MockUSDC(C.USDC_INK);
    MockHKT hkt = MockHKT(C.HKT_INK);
    MockQUOTRON prize = MockQUOTRON(C.QUOTRON_INK);
    InkGridToken gem;
    PrizeVault vault;
    address constant ALICE = address(0xA11CE);
    address constant BOB = address(0xB0B);
    address constant CAROL = address(0xCA401);
    uint256 constant BANK = 1_000e6;
    // Public drand Quicknet round 35312716, also used to check the original mine's actual draw.
    bytes constant PROOF =
        hex"b1a483a376545fd055ce9514bc842b80aefa1fb9ceff2290e7698148bfd7b9e20c89005f3a7acb1ddf167049a8e295fb";

    function setUp() public {
        vm.chainId(57073);
        vm.warp(1798741445);
        vm.etch(C.USDC_INK, type(MockUSDC).runtimeCode);
        vm.etch(C.HKT_INK, type(MockHKT).runtimeCode);
        vm.etch(C.QUOTRON_INK, type(MockQUOTRON).runtimeCode);
        gem = new InkGridToken(100_000 ether, address(this));
        vault = new PrizeVault(C.QUOTRON_INK);
        ReloadWiring adapter = new ReloadWiring();
        mine = new ReloadHarness(address(gem), address(vault), address(adapter));
        adapter.bind(address(mine), address(gem));
        vault.setMine(address(mine));
        gem.transfer(address(mine), 90_000 ether);
        mine.syncRewards();
        _maintenance(true);
        factory = new ReloadMinerFactory(address(mine));
        a = _account(ALICE);
    }

    function _maintenance(bool open) private {
        vm.prank(address(11));
        mine.setPaused(!open);
    }

    function _account(address user) private returns (ReloadMiner account) {
        deal(C.USDC_INK, user, BANK);
        vm.startPrank(user);
        account = ReloadMiner(factory.create());
        // Even with an unlimited approval the relayer cannot debit the player.
        usd.approve(address(account), type(uint256).max);
        vm.stopPrank();
    }

    function _tiles(uint8 count) private pure returns (uint8[] memory result) {
        result = new uint8[](count);
        for (uint8 i; i < count; ++i) {
            result[i] = i;
        }
    }

    function _start(ReloadMiner account, uint256 rounds, uint256 amount) private {
        (uint256 id,,) = mine.currentWindow();
        vm.prank(account.owner());
        account.start(id, _tiles(1), 1e6, rounds, amount);
    }

    function _cash(ReloadMiner account) private view returns (uint256 cash) {
        (cash,,,,,,) = account.funds();
    }

    function _due(ReloadMiner account) private view returns (uint256 id) {
        (id,,) = account.due();
    }

    function test_immutableOwnerAndIndependentAttribution() public {
        assertEq(factory.accountOf(ALICE), address(a));
        assertTrue(factory.registered(address(a)));
        assertEq(a.owner(), ALICE);
        assertEq(address(a.mine()), address(mine));
        assertEq(address(a.factory()), address(factory));
        assertEq(address(a.gem()), address(gem));
        assertEq(address(a.hkt()), address(hkt));
        assertEq(address(a.quotron()), address(prize));
        assertEq(address(a.usdc()), address(usd));
        vm.prank(ALICE);
        vm.expectRevert(ReloadMinerFactory.AlreadyCreated.selector);
        factory.create();
        vm.expectRevert(ReloadMinerFactory.UnknownAccount.selector);
        factory.setActive(true);
        _start(a, 3, 2e6);
        assertEq(factory.activeAt(0), address(a));
        assertEq(mine.minerRoundDeploy(1, address(a)), 1e6);
        assertEq(mine.minerRoundDeploy(1, ALICE), 0);
        assertEq(usd.allowance(address(a), address(mine)), 0);
        assertEq(usd.balanceOf(address(factory)), 0);
        assertEq(_due(a), 0);
        vm.expectRevert(ReloadMiner.InvalidWindow.selector);
        a.run(1, 1);
    }

    function test_recycleRefundAndEnforceHardRoundCap() public {
        _start(a, 3, 1_020_000);
        mine.win(0);
        assertEq(_due(a), 2);
        assertEq(mine.usdcClaimable(address(a)), 990000);
        vm.prank(BOB);
        a.run(2, 1);
        assertEq(_cash(a), 10000);
        assertEq(mine.usdcClaimable(address(a)), 0);
        assertEq(usd.balanceOf(ALICE), BANK - 1_020_000);
        mine.win(0);
        a.run(3, 1);
        assertEq(_cash(a), 0);
        mine.win(0);
        assertEq(_due(a), 0);
        assertEq(factory.activeCount(), 0);
        (, uint256 perTile, uint256 last, uint256 remaining, uint256 total,,) = a.plan();
        assertEq(perTile, 1e6);
        assertEq(last, 3);
        assertEq(remaining, 0);
        assertEq(total, 3);
        vm.expectRevert(ReloadMiner.InvalidWindow.selector);
        a.run(4, 1);
        vm.prank(ALICE);
        a.withdraw();
        assertEq(usd.balanceOf(ALICE), BANK - 30000);
        assertEq(mine.usdcClaimable(address(a)), 0);
    }

    function test_onlyOwnerCanFundControlOrClaim() public {
        _start(a, 4, 2e6);
        vm.startPrank(BOB);
        vm.expectRevert(ReloadMiner.NotOwner.selector);
        a.start(1, _tiles(1), 1e6, 1, 1e6);
        vm.expectRevert(ReloadMiner.NotOwner.selector);
        a.topUp(1);
        vm.expectRevert(ReloadMiner.NotOwner.selector);
        a.pause();
        vm.expectRevert(ReloadMiner.NotOwner.selector);
        a.resume();
        vm.expectRevert(ReloadMiner.NotOwner.selector);
        a.stop();
        vm.expectRevert(ReloadMiner.NotOwner.selector);
        a.withdraw();
        vm.expectRevert(ReloadMiner.NotOwner.selector);
        a.claimTokens();
        vm.expectRevert(ReloadMiner.NotOwner.selector);
        a.claimHkt();
        vm.expectRevert(ReloadMiner.NotOwner.selector);
        a.claimQuotron();
        vm.expectRevert(ReloadMiner.NotOwner.selector);
        a.enterDraw(1, 1);
        vm.stopPrank();
        assertEq(usd.balanceOf(ALICE), BANK - 2e6);
    }

    function test_rejectBadCapsTilesAmountsAndWindowsAtomically() public {
        vm.startPrank(ALICE);
        vm.expectRevert();
        a.start(0, _tiles(1), 1e6, 3, 3e6);
        vm.expectRevert();
        a.start(2, _tiles(1), 1e6, 3, 3e6);
        vm.expectRevert();
        a.start(1, _tiles(0), 1e6, 3, 3e6);
        vm.expectRevert();
        a.start(1, _tiles(26), 1e6, 3, 3e6);
        vm.expectRevert();
        a.start(1, _tiles(2), 9999, 3, 3e6);
        vm.expectRevert();
        a.start(1, _tiles(2), 1e6, 3, 1e6);
        vm.expectRevert();
        a.start(1, _tiles(1), 1e6, 0, 3e6);
        vm.expectRevert();
        a.start(1, _tiles(1), 1e6, 1001, 3e6);
        uint8[] memory invalid = _tiles(2);
        invalid[1] = 0;
        vm.expectRevert();
        a.start(1, invalid, 1e6, 3, 3e6);
        invalid[1] = 25;
        vm.expectRevert();
        a.start(1, invalid, 1e6, 3, 3e6);
        vm.stopPrank();
        assertEq(usd.balanceOf(ALICE), BANK);
        assertEq(usd.balanceOf(address(a)), 0);
        assertEq(factory.activeCount(), 0);
        assertFalse(mine.roundOpen());
    }

    function test_stopReturnsDustImmediatelyAndLateRefundAfterRetirement() public {
        _start(a, 3, 1_000_001);
        vm.prank(ALICE);
        a.stop();
        assertEq(usd.balanceOf(ALICE), BANK - 1e6);
        assertEq(factory.activeCount(), 0);
        vm.prank(ALICE);
        vm.expectRevert(ReloadMiner.InvalidWindow.selector);
        a.start(1, _tiles(1), 1e6, 1, 1e6);
        _maintenance(false);
        mine.win(1);
        vm.prank(address(11));
        mine.retire();
        vm.prank(ALICE);
        a.withdraw();
        assertEq(usd.balanceOf(ALICE), BANK - 120000);
        assertEq(mine.usdcClaimable(address(a)), 0);
    }

    function test_mineMaintenanceAllowsWithdrawAndLateVoid() public {
        _start(a, 5, 2e6);
        _maintenance(false);
        assertEq(_due(a), 0);
        vm.prank(ALICE);
        a.withdraw();
        assertEq(factory.activeCount(), 0);
        assertEq(usd.balanceOf(ALICE), BANK - 1e6);
        vm.warp(mine.closesAt() + 300);
        mine.voidRound();
        assertEq(mine.usdcClaimable(address(a)), 1e6);
        vm.prank(address(11));
        mine.retire();
        vm.startPrank(ALICE);
        vm.expectRevert(ReloadMiner.InvalidPlan.selector);
        a.topUp(1);
        a.stop();
        vm.stopPrank();
        assertEq(usd.balanceOf(ALICE), BANK);
    }

    function test_failedMineClaimCannotTrapPrepaidBalance() public {
        _start(a, 4, 4e6);
        mine.win(0);
        vm.mockCallRevert(address(mine), abi.encodeWithSignature("claimUsdc()"), bytes("offline"));
        vm.prank(ALICE);
        a.stop();
        assertEq(usd.balanceOf(ALICE), BANK - 1e6);
        assertEq(factory.activeCount(), 0);
        assertEq(mine.usdcClaimable(address(a)), 990000);
        vm.clearMockedCalls();
        vm.prank(ALICE);
        a.withdraw();
        assertEq(usd.balanceOf(ALICE), BANK - 10000);
    }

    function test_voidRefundFundsNextEntryOnlyAfterFinalBatch() public {
        ReloadMiner b = _account(BOB);
        _start(a, 2, 1e6);
        // Put Bob just outside the first 24-player refund batch.
        for (uint160 i; i < 23; ++i) {
            address player = address(0x10000 + i);
            deal(C.USDC_INK, player, 10000);
            vm.startPrank(player);
            usd.approve(address(mine), 10000);
            mine.deployForRound(1, _tiles(1), 10000);
            vm.stopPrank();
        }
        _start(b, 2, 1e6);
        vm.warp(mine.closesAt() + 300);
        mine.voidRound();
        assertTrue(mine.refunding());
        assertEq(mine.usdcClaimable(address(a)), 1e6);
        assertEq(mine.usdcClaimable(address(b)), 0);
        assertEq(_due(a), 0);
        factory.prune(address(b));
        assertEq(factory.activeCount(), 2);
        vm.prank(BOB);
        b.stop();
        mine.processSettlement();
        assertTrue(mine.roundVoided(1));
        assertEq(_due(a), 2);
        assertEq(_due(b), 0);
        a.run(2, 1);
        assertEq(mine.usdcClaimable(address(a)), 0);
        assertEq(mine.minerRoundDeploy(2, address(a)), 1e6);
        assertEq(usd.balanceOf(ALICE), BANK - 1e6);
        assertEq(factory.activeCount(), 0);
        vm.prank(BOB);
        b.withdraw();
        assertEq(usd.balanceOf(BOB), BANK);
        assertEq(mine.minerRoundDeploy(2, address(b)), 0);
    }

    function test_failedEntryRollsBackClaimAndCanRetrySameRevision() public {
        _start(a, 2, 1_010_000);
        mine.win(0);
        address[] memory accounts = new address[](1);
        accounts[0] = address(a);
        uint256[] memory revisions = new uint256[](1);
        revisions[0] = 1;
        vm.mockCallRevert(address(mine), abi.encodeWithSelector(mine.deployForRound.selector), bytes("unavailable"));
        assertEq(factory.runBatch(2, accounts, revisions), 0);
        vm.clearMockedCalls();
        assertEq(mine.usdcClaimable(address(a)), 990000);
        assertEq(usd.allowance(address(a), address(mine)), 0);
        assertEq(usd.balanceOf(address(a)), 10000);
        assertEq(_cash(a), 10000);
        assertEq(factory.activeAt(0), address(a));
        assertEq(factory.runBatch(2, accounts, revisions), 1);
        assertEq(factory.activeCount(), 0);
        assertEq(mine.usdcClaimable(address(a)), 0);
        assertEq(mine.minerRoundDeploy(2, address(a)), 1e6);
        assertEq(_cash(a), 0);
        assertEq(usd.balanceOf(ALICE), BANK - 1_010_000);
    }

    function test_prepaidAndReloadKeepSeparateRefundsForSameWallet() public {
        _start(a, 2, 1_010_000);
        vm.startPrank(ALICE);
        usd.approve(address(mine.autoMiner()), 4e6);
        mine.autoMiner().start(1, _tiles(1), 2e6, 2);
        vm.stopPrank();
        mine.win(0);
        assertEq(mine.usdcClaimable(ALICE), 1_980_000);
        assertEq(mine.usdcClaimable(address(a)), 990000);
        a.run(2, 1);
        assertEq(mine.usdcClaimable(address(a)), 0);
        assertEq(mine.usdcClaimable(ALICE), 1_980_000);
        assertEq(mine.autoMiner().reserved(), 2e6);
        mine.autoMiner().run(2, 1);
        assertEq(mine.minerRoundDeploy(2, ALICE), 2e6);
        assertEq(mine.minerRoundDeploy(2, address(a)), 1e6);
        assertEq(usd.balanceOf(ALICE), BANK - 5_010_000);
    }

    function test_closedWindowsAreSkippedWithoutCharge() public {
        _start(a, 1000, 2e6);
        mine.win(0);
        vm.warp(vm.getBlockTimestamp() + 180);
        assertEq(_due(a), 5);
        vm.expectRevert(ReloadMiner.InvalidWindow.selector);
        a.run(2, 1);
        assertEq(mine.usdcClaimable(address(a)), 990000);
        assertEq(_cash(a), 1e6);
        a.run(5, 1);
        (,, uint256 last, uint256 remaining, uint256 cap,,) = a.plan();
        assertEq(last, 5);
        assertEq(remaining, 998);
        assertEq(cap, 1000);
        assertEq(_cash(a), 990000);
    }

    function test_firstRoundCanReusePriorFundsOnlyWhenOwnerStarts() public {
        _start(a, 1, 2e6);
        assertEq(factory.activeCount(), 0);
        mine.win(0);
        vm.prank(ALICE);
        a.start(2, _tiles(2), 600000, 1, 0);
        assertEq(_cash(a), 790000);
        assertEq(usd.balanceOf(ALICE), BANK - 2e6);
        assertEq(mine.minerTileDeploy(2, address(a), 0), 600000);
        assertEq(mine.minerTileDeploy(2, address(a), 1), 600000);
        assertEq(factory.activeCount(), 0);
        vm.prank(ALICE);
        a.withdraw();
        assertEq(usd.balanceOf(ALICE), BANK - 1210000);
    }

    function test_shortBalanceNeverPullsWalletOrSpendsStrayTransfers() public {
        _start(a, 3, 1e6);
        mine.win(1);
        deal(C.USDC_INK, BOB, 2e6);
        vm.prank(BOB);
        usd.transfer(address(a), 2e6);
        assertEq(a.surplus(), 2e6);
        assertTrue(a.depleted());
        factory.prune(address(a));
        assertEq(factory.activeCount(), 0);
        vm.expectRevert(ReloadMiner.InvalidWindow.selector);
        a.run(2, 1);
        assertEq(usd.balanceOf(ALICE), BANK - 1e6);
        vm.prank(ALICE);
        a.topUp(120000);
        assertEq(factory.activeCount(), 1);
        factory.prune(address(a));
        assertEq(factory.activeCount(), 1);
        assertEq(_due(a), 2);
        a.run(2, 1);
        assertEq(usd.balanceOf(address(a)), 2e6);
        assertEq(_cash(a), 0);
        vm.prank(ALICE);
        a.stop();
        assertEq(usd.balanceOf(address(a)), 0);
        assertEq(usd.balanceOf(ALICE), BANK - 1_120_000 + 2e6);
    }

    function test_pauseTopUpResumeRejectsStaleKeeperIntent() public {
        _start(a, 4, 2e6);
        mine.win(0);
        vm.startPrank(ALICE);
        vm.expectRevert(ReloadMiner.InvalidPlan.selector);
        a.withdraw();
        a.pause();
        a.topUp(54321);
        assertEq(_due(a), 0);
        assertEq(factory.activeCount(), 0);
        a.resume();
        vm.stopPrank();
        (uint256 id,, uint256 rev) = a.due();
        assertEq(id, 2);
        assertEq(rev, 3);
        vm.expectRevert(ReloadMiner.InvalidWindow.selector);
        a.run(2, 1);
        a.run(2, 3);
        assertEq(_cash(a), 1_044_321);
        vm.prank(ALICE);
        a.stop();
        mine.win(0);
        _start(a, 4, 2e6);
        mine.win(0);
        vm.expectRevert(ReloadMiner.InvalidWindow.selector);
        a.run(4, 3);
        a.run(4, 5);
    }

    function test_claimRewardsAndManualPowerWithRealQuicknetProof() public {
        _start(a, 2, 2e6);
        mine.win(0);
        deal(C.HKT_INK, address(mine), 55 ether);
        mine.seedHkt(address(a), 55 ether);
        deal(C.QUOTRON_INK, address(vault), 1 ether);
        (,, uint256 gross, uint256 principal, uint256 claimable, uint256 power,) = a.funds();
        assertEq(gross, 1 ether);
        assertEq(principal, 1 ether);
        assertEq(claimable, 55 ether);
        assertGt(power, 0);
        assertEq(mine.availablePower(ALICE), 0);
        assertEq(mine.epochTotalWeight(1), 0);
        vm.startPrank(ALICE);
        a.enterDraw(1, power / 2);
        a.stop();
        a.claimTokens();
        a.claimHkt();
        vm.stopPrank();
        assertEq(gem.balanceOf(ALICE), 0.9 ether);
        assertEq(gem.balanceOf(address(12)), 0.1 ether);
        assertEq(hkt.balanceOf(ALICE), 55 ether);
        assertEq(mine.ticketWeight(1, address(a)), power / 2);
        assertEq(mine.availablePower(address(a)), power - power / 2);
        assertEq(mine.drawBeacon(1), 35312716);
        vm.warp(mine.drawClosesAt() + 12);
        mine.resolveJackpot(PROOF);
        assertEq(mine.lastJackpotWinner(), address(a));
        (,,,,,, uint256 prizeBalance) = a.funds();
        assertEq(prizeBalance, 1 ether);
        vm.prank(ALICE);
        a.claimQuotron();
        assertEq(prize.balanceOf(ALICE), 1 ether);
        assertEq(prize.balanceOf(address(a)), 0);
    }

    function test_batchSkipsUnknownDuplicatesAndPausedPlans() public {
        ReloadMiner b = _account(BOB);
        ReloadMiner c = _account(CAROL);
        _start(a, 2, 2e6);
        _start(b, 2, 2e6);
        _start(c, 2, 2e6);
        vm.prank(BOB);
        b.pause();
        assertEq(factory.activeAt(1), address(c));
        mine.win(0);
        address[] memory who = new address[](3);
        uint256[] memory rev = new uint256[](3);
        who[0] = address(a);
        who[1] = address(b);
        who[2] = address(c);
        rev[0] = 1;
        rev[1] = 1;
        rev[2] = 1;
        assertEq(factory.runBatch{gas: 12_250_000}(2, who, rev), 5);
        assertEq(factory.activeCount(), 0);
        who[1] = BOB;
        who[2] = address(a);
        assertEq(factory.runBatch{gas: 12_250_000}(2, who, rev), 0);
        assertEq(mine.minerRoundDeploy(2, address(b)), 0);
        assertEq(mine.minerRoundDeploy(2, address(a)), 1e6);
        assertEq(mine.minerRoundDeploy(2, address(c)), 1e6);
        vm.expectRevert(ReloadMinerFactory.InvalidBatch.selector);
        factory.runBatch(2, new address[](4), new uint256[](4));
        vm.expectRevert(ReloadMinerFactory.InvalidBatch.selector);
        factory.runBatch(2, who, new uint256[](2));
        vm.expectRevert(ReloadMinerFactory.InvalidBatch.selector);
        factory.runBatch{gas: 500000}(2, who, rev);
    }

    function test_maximumBatchFullBoard() public {
        address[] memory who = new address[](3);
        uint256[] memory rev = new uint256[](3);
        who[0] = address(a);
        who[1] = address(_account(BOB));
        who[2] = address(_account(CAROL));
        for (uint256 i; i < 3; ++i) {
            ReloadMiner account = ReloadMiner(who[i]);
            vm.prank(account.owner());
            account.start(1, _tiles(25), 10000, 2, 500000);
            rev[i] = 1;
        }
        mine.win(0);
        uint256 beforeGas = gasleft();
        assertEq(factory.runBatch{gas: 12_250_000}(2, who, rev), 7);
        emit log_named_uint("Full board three accounts gas", beforeGas - gasleft());
        assertEq(mine.roundDeployed(2), 750000);
        assertEq(factory.activeCount(), 0);
        for (uint256 i; i < 3; ++i) {
            assertEq(mine.minerTilesCovered(2, who[i]), 25);
            assertEq(usd.allowance(who[i], address(mine)), 0);
        }
    }

    function testFuzz_microUsdcConservation(uint256 raw, uint8 tile) public {
        uint256 cost = bound(raw, 10000, 99e6);
        uint256 deposit = cost * 2 + 1;
        vm.prank(ALICE);
        a.start(1, _tiles(1), cost, 2, deposit);
        mine.win(tile % 25);
        uint256 r1 = mine.usdcClaimable(address(a));
        a.run(2, 1);
        mine.win(0);
        uint256 r2 = mine.usdcClaimable(address(a));
        vm.prank(ALICE);
        a.withdraw();
        assertEq(usd.balanceOf(ALICE), BANK - cost * 2 + r1 + r2);
        assertEq(usd.balanceOf(address(a)), 0);
        assertEq(usd.balanceOf(address(factory)), 0);
        assertEq(mine.usdcClaimable(address(a)), 0);
    }
}
