// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "forge-std/interfaces/IERC20.sol";
import {IOpen} from "./HookitFork.t.sol";
import {InkGridConfig as Config} from "../src/InkGridConfig.sol";
import {InkMainnetMine, InkOpeningCheck} from "../src/candidate/InkMainnetMine.sol";
import {PrizeVault} from "../src/PrizeVault.sol";
import {InkV4Adapter, IV4Manager} from "../src/candidate/InkV4Adapter.sol";

interface IHookTerms {
    function configs(bytes32 pool) external view returns (uint256);
}

// A distinct contract caller models the governance address, without a production signer.
contract UsdtTestGovernance {}

/// @dev Read-only Ink forks at 65,129,447 or the original 65,079,056 fixture.
/// All issuance and swaps stay in Forge's local EVM. Quote bounds are fixture assertions.
contract UsdtRouteTest is Test {
    IOpen constant FACTORY = IOpen(0x30889B9CFd9AdCDd1aF95EBA34EFce855ED55A97);
    IERC20 constant USD = IERC20(Config.USDC_INK);
    IERC20 constant QUOTE = IERC20(0x0200C29006150606B650577BBE7B6248F58470c1);
    address constant STABLE = 0xa7b947ffE3b14E71bE2c60E316Ea315a24ccc73C;
    address constant UNI = 0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32;
    address constant SINK = address(0xdead);
    address constant LAUNCHER = address(0x88888888888);
    address constant TREASURY = address(0xBEEF);
    address constant KEEPER = address(0xCAFE);
    IERC20 gem;
    InkV4Adapter adapter;
    IV4Manager.Key private flowKey;

    function _launch() private {
        IOpen.Params memory p;
        p.name = "Gem";
        p.symbol = "GEM";
        p.metadataURI = "https://example.invalid/fork-only.json";
        p.totalSupply = 100_000 ether;
        p.markets = new IOpen.Market[](1);
        p.markets[0] = IOpen.Market(address(QUOTE), 10_000);
        p.tickSpacing = 60;
        // 400 bps hook tax. Burn 25%, deepen LP 25%, creator 50%. Base fee is separate.
        uint256 modules = (400 << 7) | (1 << 4) | (5000 << 55) | (1 << 111) | (1 << 112) | (2500 << 113) | (2500 << 129);
        p.hookConfig = abi.encode(IOpen.HookConfig(1, modules, 0, new IOpen.Plugin[](0)));
        IOpen.Terms memory t;
        t.allocations = new IOpen.Allocation[](1);
        t.allocations[0] = IOpen.Allocation(address(this), 90_000 ether, "");
        t.quoteSeed = 150e6;
        t.startFdvQuote = 400_000e6;
        vm.deal(LAUNCHER, 1 ether);
        deal(address(QUOTE), LAUNCHER, t.quoteSeed);
        uint256 fee = FACTORY.launchFee();
        vm.startPrank(LAUNCHER);
        QUOTE.approve(address(FACTORY), t.quoteSeed);
        (uint256 id, address token, bytes32 pool) = FACTORY.launchOpen{value: fee}(p, t);
        vm.stopPrank();
        gem = IERC20(token);
        (uint256 lp, uint256 reserve, uint256 fdv, uint256 used) = FACTORY.openInfo(id);
        assertEq(lp, 10_000 ether);
        assertEq(reserve, 90_000 ether);
        assertEq(gem.balanceOf(address(this)), reserve);
        assertEq(fdv, t.startFdvQuote);
        assertEq(used, 120_058_733);
        assertEq(QUOTE.balanceOf(LAUNCHER), t.quoteSeed - used);
        IOpen.PoolKey memory key = FACTORY.poolKeyOfMarket(id, 0);
        assertEq(keccak256(abi.encode(key)), pool);
        assertEq(key.currency0, address(QUOTE));
        assertEq(key.currency1, token);
        flowKey = IV4Manager.Key(key.currency0, key.currency1, key.fee, key.tickSpacing, key.hooks);
        assertEq(IHookTerms(key.hooks).configs(pool), modules);
        adapter = new InkV4Adapter(token, address(QUOTE), key.fee, key.tickSpacing, pool);
        assertEq(address(adapter.STABLE()), STABLE);
        assertEq(adapter.USDT0(), address(QUOTE));
        assertLe(address(adapter).code.length, 24576);
        assertLe(type(InkV4Adapter).creationCode.length + 5 * 32, 49152);
    }

    // Sensitivity only. The mined balance is modeled from the reserve. The full
    // round test below checks settlement separately. The adapter executes real
    // fork swaps with the 0.96 USDC budget from 24 losing tiles at 1 USDC each.
    function testFork_ActiveQuarterSale() external {
        _activeFlow(0.225 ether, 1e6);
    }

    function testFork_ActiveHalfSale() external {
        _activeFlow(0.45 ether, 1e6);
    }

    function testFork_ActiveFullSale() external {
        _activeFlow(0.9 ether, 1e6);
    }

    function testFork_ActiveFullSaleHigherDemand() external {
        _activeFlow(0.9 ether, 3e6);
    }

    function _activeFlow(uint256 sale, uint256 demand) private {
        vm.skip(block.chainid != Config.INK_MAINNET_CHAIN_ID);
        _launch();
        adapter.bind(address(this));
        deal(address(USD), address(this), 60 * 960_000);
        deal(address(QUOTE), address(this), 60 * demand);
        assertTrue(USD.approve(address(adapter), 60 * 960_000));
        uint256 proceeds;
        uint256 repurchased;
        for (uint256 i; i < 60; ++i) {
            vm.warp(vm.getBlockTimestamp() + 69);
            vm.roll(vm.getBlockNumber() + 69);
            repurchased += adapter.swapExactTokensForTokens(address(USD), 960_000, address(gem), 0.19 ether, SINK);
            IV4Manager(UNI).unlock(abi.encode(false, demand));
            proceeds += abi.decode(IV4Manager(UNI).unlock(abi.encode(true, sale)), (uint256));
        }
        assertEq(USD.balanceOf(address(this)), 0);
        assertEq(QUOTE.balanceOf(address(this)), proceeds);
        assertEq(gem.balanceOf(SINK), repurchased);
        assertEq(gem.balanceOf(address(this)), 90_000 ether - 60 * sale);
        _assertClean();

        // Uniswap v4 PoolManager stores pools at mapping slot 6. Token0 is
        // USDT0 (6 decimals) and token1 is GEM (18 decimals) in this fixture.
        bytes32 slot = keccak256(abi.encode(keccak256(abi.encode(flowKey)), uint256(6)));
        uint256 root = uint160(uint256(vm.load(UNI, slot)));
        uint256 price = (uint256(1 ether) * (1 << 192) / root) * 1e12 / root;
        emit log_named_decimal_uint("Closing marginal USDT0 per GEM", price, 18);
        emit log_named_decimal_uint("Repurchased GEM", repurchased, 18);
        emit log_named_decimal_uint("Sale proceeds USDT0", proceeds, 6);
    }

    // Test-only external trade leg. Require a full exact input on each side.
    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        require(msg.sender == UNI);
        (bool sell, uint256 amount) = abi.decode(data, (bool, uint256));
        uint160 limit = sell ? 1461446703485210103287273052203988822378723970341 : 4295128740;
        IV4Manager manager = IV4Manager(UNI);
        int256 delta = manager.swap(flowKey, IV4Manager.Params(!sell, -int256(amount), limit), "");
        int128 spent = sell ? int128(delta) : int128(delta >> 128);
        int128 received = sell ? int128(delta >> 128) : int128(delta);
        require(int256(spent) == -int256(amount) && received > 0);
        IERC20 input = sell ? gem : QUOTE;
        manager.sync(address(input));
        require(input.transfer(UNI, amount));
        require(manager.settle() == amount);
        manager.take(sell ? address(QUOTE) : address(gem), sell ? address(this) : address(0x123456), uint128(received));
        return abi.encode(uint128(received));
    }

    function _assertClean() private view {
        assertEq(USD.balanceOf(address(adapter)), 0);
        assertEq(QUOTE.balanceOf(address(adapter)), 0);
        assertEq(gem.balanceOf(address(adapter)), 0);
        assertEq(USD.allowance(address(adapter), STABLE), 0);
        assertEq(QUOTE.allowance(address(adapter), UNI), 0);
    }

    function testFork_UsdtBoundExactInputAndRollback() external {
        vm.skip(block.chainid != Config.INK_MAINNET_CHAIN_ID);
        _launch();
        vm.warp(vm.getBlockTimestamp() + 60);
        vm.roll(vm.getBlockNumber() + 60);
        deal(address(USD), address(this), 10e6);
        assertTrue(USD.approve(address(adapter), 10e6));
        vm.expectRevert(InkV4Adapter.Invalid.selector);
        adapter.swapExactTokensForTokens(address(USD), 10e6, address(gem), 1, SINK);
        adapter.bind(address(this));
        vm.expectRevert(InkV4Adapter.Invalid.selector);
        adapter.bind(address(this));
        vm.expectRevert(InkV4Adapter.Invalid.selector);
        adapter.uniswapV3SwapCallback(-1, 10e6, "");
        vm.expectRevert(InkV4Adapter.Invalid.selector);
        adapter.unlockCallback("");
        uint256 inBefore = USD.balanceOf(STABLE);
        uint256 outBefore = QUOTE.balanceOf(STABLE);
        uint256 poolBefore = gem.balanceOf(UNI);
        vm.expectRevert(InkV4Adapter.BelowMinimum.selector);
        adapter.swapExactTokensForTokens{gas: 1_500_000}(address(USD), 10e6, address(gem), 10 ether, SINK);
        assertEq(USD.balanceOf(STABLE), inBefore);
        assertEq(QUOTE.balanceOf(STABLE), outBefore);
        assertEq(gem.balanceOf(UNI), poolBefore);
        assertEq(gem.balanceOf(SINK), 0);
        assertEq(USD.balanceOf(address(this)), 10e6);
        assertEq(USD.allowance(address(this), address(adapter)), 10e6);
        _assertClean();
        uint256 beforeGas = gasleft();
        uint256 received =
            adapter.swapExactTokensForTokens{gas: 1_500_000}(address(USD), 10e6, address(gem), 2 ether, SINK);
        emit log_named_uint("Adapter gas including call", beforeGas - gasleft());
        emit log_named_uint("Slipstream USDT0 base units", outBefore - QUOTE.balanceOf(STABLE));
        emit log_named_uint("GEM received for 10 USDC", received);
        assertGe(received, 2 ether);
        assertEq(USD.balanceOf(address(this)), 0);
        assertEq(USD.allowance(address(this), address(adapter)), 0);
        assertEq(USD.balanceOf(STABLE), inBefore + 10e6);
        assertLt(QUOTE.balanceOf(STABLE), outBefore);
        assertEq(gem.balanceOf(SINK), received);
        _assertClean();
    }

    function _openMine() private returns (InkMainnetMine mine) {
        address governance = address(new UsdtTestGovernance());
        vm.deal(governance, 1 ether);
        vm.deal(KEEPER, 1 ether);
        PrizeVault vault = new PrizeVault(Config.QUOTRON_INK);
        mine = new InkMainnetMine(address(gem), address(vault), address(adapter), governance, TREASURY, KEEPER, 10_000);
        assertTrue(mine.paused());
        assertEq(mine.owner(), governance);
        assertEq(mine.keeper(), KEEPER);
        assertEq(mine.protocolFeeRecipient(), TREASURY);
        assertLe(address(mine).code.length, 24576);
        assertLe(type(InkMainnetMine).creationCode.length + 7 * 32, 49152);
        adapter.bind(address(mine));
        vault.setMine(address(mine));
        vm.prank(governance);
        vm.expectRevert(InkOpeningCheck.NotReady.selector);
        mine.setPaused(false);
        assertTrue(gem.transfer(address(mine), 90_000 ether));
        mine.syncRewards();
        assertEq(mine.rewardPool(), 90_000 ether);
        // Keep this historical route fixture focused on execution and rollback.
        vm.startPrank(governance);
        mine.opening().setPurchasePolicy(true, 50e6, 1);
        mine.opening().setPurchasePolicy(false, 5e6, 1);
        vm.stopPrank();
        vm.prank(governance);
        mine.setPaused(false);
        assertFalse(mine.paused());
    }

    function _settleAndClaim(InkMainnetMine mine) private {
        deal(address(USD), address(this), 25e6);
        assertTrue(USD.approve(address(mine), 25e6));
        uint8[] memory tiles = new uint8[](25);
        for (uint8 i; i < 25; ++i) {
            tiles[i] = i;
        }
        mine.deployForRound(1, tiles, 25e6);
        uint64 beacon = mine.roundBeacon(1);
        vm.warp(mine.closesAt() + 12);
        vm.roll(vm.getBlockNumber() + 72);
        if (beacon == 35258057) {
            mine.resolve(
                hex"87ec9171ab0dd921bf73d88bcfd3627d4ed4793cf3ca81057a1609b5aa836c261ab71ca7cac02dd9892d14e597d3965f"
            );
        } else {
            assertEq(beacon, 35274854);
            mine.resolve(
                hex"a213b6da031b85286208a714535cfea4ddd52ddfc1a4762d442a7cf55ffbd5f1b4a737b924c836a60b8ee82c31f264ac"
            );
        }
        assertTrue(mine.roundSettled(1));
        assertEq(mine.gemReleased(), 1.2 ether);
        assertEq(mine.rewardPool(), 90_000 ether - 1.2 ether);
        uint256 motherPaid = mine.motherlodeHitOf(1) ? 0.16 ether : 0;
        assertEq(mine.motherlodePot(), 0.2 ether - motherPaid);
        uint256 earned = 1 ether + motherPaid;
        assertEq(mine.unrefinedOf(address(this)), earned);
        mine.claimTokens();
        assertEq(gem.balanceOf(address(this)), earned - earned / 10);
        assertEq(gem.balanceOf(TREASURY), earned / 10);
        assertEq(mine.totalRefineFeesGem(), 0);
        assertEq(mine.totalUnrefined(), 0);
        assertEq(gem.balanceOf(address(mine)), mine.rewardPool() + mine.motherlodePot());
        emit log_named_uint("Miner net GEM", gem.balanceOf(address(this)));
    }

    function testFork_MainnetMineFullBatch() external {
        vm.skip(block.chainid != Config.INK_MAINNET_CHAIN_ID);
        _launch();
        InkMainnetMine mine = _openMine();
        _settleAndClaim(mine);
        // These are minimums for the two historical fixtures only.
        vm.startPrank(KEEPER);
        mine.setSwapBounds(Config.HKT_INK, 100 ether, vm.getBlockTimestamp() + 60);
        mine.setSwapBounds(Config.QUOTRON_INK, 0.0001 ether, vm.getBlockTimestamp() + 60);
        mine.setSwapBounds(address(gem), 0.2 ether, vm.getBlockTimestamp() + 60);
        vm.stopPrank();
        uint256 beforeGas = gasleft();
        mine.executeBuys();
        emit log_named_uint("USDT0 full buy batch gas", beforeGas - gasleft());
        assertEq(mine.pendingBuybackUsdc(), 0);
        assertEq(mine.pendingHktUsdc(), 0);
        assertEq(mine.pendingMotherlodeHktUsdc(), 0);
        assertEq(mine.pendingQuotronUsdc(), 0);
        assertGe(gem.balanceOf(SINK), 0.192 ether);
        assertGe(IERC20(Config.HKT_INK).balanceOf(address(mine)), 36 ether);
        assertGe(mine.prizeVault().quotronBalance(), 0.000024 ether);
        assertEq(USD.allowance(address(mine), address(adapter)), 0);
        assertEq(mine.usdcClaimable(address(this)), 22_110_000);
        assertEq(USD.balanceOf(address(mine)), mine.totalUsdcLiabilities());
        _assertClean();
        uint256 supply = gem.totalSupply();
        gem.approve(address(mine.burnPool()), 0.5 ether);
        mine.burnPool().burn(0.5 ether);
        assertEq(gem.totalSupply(), supply - 0.5 ether);
        gem.approve(address(mine), 0.3 ether);
        mine.stake(0.3 ether);
        mine.unstake(0.3 ether);
        assertEq(mine.totalStaked(), 0);
        assertEq(gem.balanceOf(address(mine)), mine.rewardPool() + mine.motherlodePot());
        mine.claimUsdc();
        assertEq(USD.balanceOf(address(this)), 22_110_000);
        assertEq(USD.balanceOf(address(mine)), mine.totalUsdcLiabilities());
    }

    function testFork_UsdtMineBuybackCanRetry() external {
        vm.skip(block.chainid != Config.INK_MAINNET_CHAIN_ID);
        _launch();
        InkMainnetMine mine = _openMine();
        _settleAndClaim(mine);
        uint256 budget = mine.pendingBuybackUsdc();
        uint256 before = USD.balanceOf(address(mine));
        uint256 refund = mine.usdcClaimable(address(this));
        assertEq(budget, 960_000);
        assertEq(refund, 22_110_000);
        // No quotes for other routes. Their budgets remain pending.
        vm.prank(KEEPER);
        mine.setSwapBounds(address(gem), 1 ether, vm.getBlockTimestamp() + 60);
        mine.executeBuys();
        assertEq(mine.pendingBuybackUsdc(), budget);
        assertEq(mine.totalUsdcLiabilities(), before);
        assertEq(USD.balanceOf(address(mine)), before);
        assertEq(gem.balanceOf(SINK), 0);
        assertEq(USD.allowance(address(mine), address(adapter)), 0);
        _assertClean();
        vm.prank(KEEPER);
        mine.setSwapBounds(address(gem), 0.2 ether, vm.getBlockTimestamp() + 60);
        mine.executeBuys();
        assertEq(mine.pendingBuybackUsdc(), 0);
        assertEq(USD.balanceOf(address(mine)), before - budget);
        assertEq(mine.totalUsdcLiabilities(), before - budget);
        assertEq(mine.usdcClaimable(address(this)), refund);
        assertEq(USD.allowance(address(mine), address(adapter)), 0);
        assertGe(gem.balanceOf(SINK), 0.192 ether);
        emit log_named_uint("GEM received for 0.96 USDC", gem.balanceOf(SINK));
        _assertClean();
        mine.claimUsdc();
        assertEq(USD.balanceOf(address(this)), refund);
    }
}
