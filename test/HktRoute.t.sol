// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {Vm} from "forge-std/Vm.sol";
import {IERC20} from "forge-std/interfaces/IERC20.sol";
import {IOpen} from "./HookitFork.t.sol";
import {InkGridConfig as C} from "../src/InkGridConfig.sol";
import {InkMainnetMine} from "../src/candidate/InkMainnetMine.sol";
import {InkV4Adapter} from "../src/candidate/InkV4Adapter.sol";
import {PrizeVault} from "../src/PrizeVault.sol";

interface IHktStateView {
    function getSlot0(bytes32 id) external view returns (uint160, int24, uint24, uint24);
}

/// @dev Local historical fixtures at Ink blocks 65,079,056 and 65,129,447.
/// Spot is used solely to size a hypothetical launch. All funds and swaps live in Forge.
contract HktRouteTest is Test {
    IOpen constant FACTORY = IOpen(0x30889B9CFd9AdCDd1aF95EBA34EFce855ED55A97);
    IHktStateView constant VIEW = IHktStateView(0x76Fd297e2D437cd7f76d50F01AfE6160f86e9990);
    bytes32 constant USDC_HKT = 0xf0b0751f8b4cc7778bd8238a1eeb50537137a82b0c78161b4a812c6a2216dbed;
    IERC20 constant HKT = IERC20(C.HKT_INK);
    IERC20 constant USD = IERC20(C.USDC_INK);
    IERC20 constant QUOTRON = IERC20(C.QUOTRON_INK);
    address constant LAUNCHER = address(0x88888888888);
    address constant OWNER = address(0xAA01);
    address constant KEEPER = address(0xAA02);
    address constant TREASURY = address(0xAA03);
    IERC20 gem;
    InkV4Adapter adapter;
    PrizeVault vault;
    InkMainnetMine mine;

    // USDC (6) is currency0 and HKT (18) is currency1. Split before multiplying
    // to evaluate floor(raw USDC * sqrtPriceX96^2 / 2^192) without overflow.
    function _hkt(uint256 squared, uint64 usdc) private pure returns (uint256) {
        return (squared >> 192) * usdc + ((uint256(uint192(squared)) * usdc) >> 192);
    }

    function _launch() private {
        (uint160 root,,,) = VIEW.getSlot0(USDC_HKT);
        assertLt(root, 1 << 128);
        uint256 squared = uint256(root) * root;
        IOpen.Params memory p;
        p.name = "Gem";
        p.symbol = "GEM";
        p.metadataURI = "https://example.invalid/fork-only.json";
        p.totalSupply = 100_000 ether;
        p.markets = new IOpen.Market[](1);
        p.markets[0] = IOpen.Market(address(HKT), 10_000);
        p.tickSpacing = 60;
        // 4% hook. Auto-burn 1%, deepen liquidity 1%, creator 2%.
        uint256 modules = (400 << 7) | (1 << 4) | (5000 << 55) | (1 << 111) | (1 << 112) | (2500 << 113) | (2500 << 129);
        p.hookConfig = abi.encode(IOpen.HookConfig(1, modules, 0, new IOpen.Plugin[](0)));
        IOpen.Terms memory t;
        t.allocations = new IOpen.Allocation[](1);
        t.allocations[0] = IOpen.Allocation(LAUNCHER, 90_000 ether, "");
        t.quoteSeed = _hkt(squared, 150e6);
        t.startFdvQuote = _hkt(squared, 400_000e6);
        emit log_named_decimal_uint("Target FDV in HKT", t.startFdvQuote, 18);
        emit log_named_decimal_uint("Seed budget in HKT", t.quoteSeed, 18);
        vm.deal(LAUNCHER, 1 ether);
        deal(address(HKT), LAUNCHER, t.quoteSeed);
        uint256 fee = FACTORY.launchFee();
        vm.startPrank(LAUNCHER);
        assertTrue(HKT.approve(address(FACTORY), t.quoteSeed));
        (uint256 id, address token, bytes32 pool) = FACTORY.launchOpen{value: fee}(p, t);
        vm.stopPrank();

        gem = IERC20(token);
        (uint256 lp, uint256 reserve, uint256 fdv, uint256 used) = FACTORY.openInfo(id);
        assertEq(lp, 10_000 ether);
        assertEq(reserve, 90_000 ether);
        assertEq(gem.balanceOf(LAUNCHER), reserve);
        assertEq(fdv, t.startFdvQuote);
        assertGt(used, 0);
        assertEq(HKT.balanceOf(LAUNCHER) + used, t.quoteSeed);
        emit log_named_decimal_uint("HKT deposited", used, 18);
        IOpen.PoolKey memory key = FACTORY.poolKeyOfMarket(id, 0);
        assertEq(keccak256(abi.encode(key)), pool);
        (uint160 price,,,) = VIEW.getSlot0(pool);
        uint256 ratio = (uint256(1 ether) * price >> 96) * price >> 96;
        uint256 hktPerGem = key.currency0 == token ? ratio : 1e36 / ratio;
        uint256 usdcPerGem = hktPerGem * 1 ether / _hkt(squared, 1e6);
        emit log_named_decimal_uint("HKT per GEM", hktPerGem, 18);
        emit log_named_decimal_uint("Opening marginal USDC per GEM", usdcPerGem, 18);
        assertApproxEqRel(usdcPerGem, 4 ether, 0.01 ether);

        vm.startPrank(LAUNCHER);
        vault = new PrizeVault(C.QUOTRON_INK);
        adapter = new InkV4Adapter(token, address(HKT), key.fee, key.tickSpacing, pool);
        mine = new InkMainnetMine(token, address(vault), address(adapter), OWNER, TREASURY, KEEPER, 10_000);
        adapter.bind(address(mine));
        vault.setMine(address(mine));
        assertTrue(gem.transfer(address(mine), reserve));
        vm.stopPrank();
        mine.syncRewards();
        assertEq(mine.rewardPool(), reserve);
        assertEq(adapter.quote(), C.HKT_INK);
        assertEq(OWNER.code.length, 0);
        assertEq(mine.owner(), OWNER);
        assertTrue(mine.paused());
        vm.deal(OWNER, 1 ether);
        vm.deal(KEEPER, 1 ether);
        vm.prank(OWNER);
        mine.setPaused(false);
    }

    function _settle() private {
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
        assertEq(mine.pendingQuotronUsdc(), 240_000);
        assertEq(mine.pendingBuybackUsdc(), 960_000);
        assertEq(mine.pendingHktUsdc(), 240_000);
        assertEq(mine.pendingMotherlodeHktUsdc(), 120_000);
    }

    // Compare actual USDC, liabilities and token receipts to the per-route events.
    function _execute(uint256 spend) private {
        uint256 cash = USD.balanceOf(address(mine));
        uint256 pot = QUOTRON.balanceOf(address(vault));
        uint256 burned = gem.balanceOf(mine.BURN_SINK());
        vm.recordLogs();
        mine.executeBuys();
        Vm.Log[] memory logs = vm.getRecordedLogs();
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].emitter != address(mine)) continue;
            bytes32 topic = logs[i].topics[0];
            if (topic == keccak256("QuotronBought(uint256,uint256)")) {
                (uint256 paid, uint256 bought) = abi.decode(logs[i].data, (uint256, uint256));
                assertEq(paid, 240_000);
                assertGt(bought, 0);
                pot += bought;
                emit log_named_decimal_uint("QUOTRON deposited in vault", bought, 18);
            } else if (topic == keccak256("BuybackExecuted(uint256,uint256)")) {
                (uint256 paid, uint256 bought) = abi.decode(logs[i].data, (uint256, uint256));
                assertEq(paid, 960_000);
                assertGt(bought, 0);
                burned += bought;
                emit log_named_decimal_uint("GEM delivered to sink", bought, 18);
            }
        }
        assertEq(QUOTRON.balanceOf(address(vault)), pot);
        assertEq(vault.quotronBalance(), pot);
        assertEq(gem.balanceOf(mine.BURN_SINK()), burned);
        assertEq(USD.balanceOf(address(mine)), cash - spend);
        assertEq(mine.totalUsdcLiabilities(), cash - spend);
        assertEq(mine.usdcClaimable(address(this)), 22_110_000);
        assertEq(USD.allowance(address(mine), address(adapter)), 0);
        assertEq(address(adapter).balance, 0);
        assertEq(USD.balanceOf(address(adapter)), 0);
        assertEq(HKT.balanceOf(address(adapter)), 0);
        assertEq(QUOTRON.balanceOf(address(adapter)), 0);
        assertEq(gem.balanceOf(address(adapter)), 0);
    }

    function _run(bool deferQuotron, bool deferGem) private {
        vm.skip(block.chainid != C.INK_MAINNET_CHAIN_ID);
        _launch();
        _settle();
        // Deliberately unfillable minimums simulate a stale quote on just one leg.
        // All bounds are specific to these historical fixtures.
        vm.startPrank(KEEPER);
        mine.setSwapBounds(C.HKT_INK, 100 ether, vm.getBlockTimestamp() + 60);
        mine.setSwapBounds(C.QUOTRON_INK, deferQuotron ? 10 ether : 0.0001 ether, vm.getBlockTimestamp() + 60);
        mine.setSwapBounds(address(gem), deferGem ? 1 ether : 0.2 ether, vm.getBlockTimestamp() + 60);
        vm.stopPrank();
        uint256 deferred = deferQuotron ? 240_000 : deferGem ? 960_000 : 0;
        _execute(1_560_000 - deferred);
        assertEq(mine.pendingHktUsdc(), 0);
        assertEq(mine.pendingMotherlodeHktUsdc(), 0);
        uint256 hkt = HKT.balanceOf(address(mine));
        assertEq(hkt, mine.hktClaimable(address(this)) + mine.motherlodeHktPot());
        assertGe(hkt, 36 ether);
        assertEq(mine.pendingQuotronUsdc(), deferQuotron ? 240_000 : 0);
        assertEq(mine.pendingBuybackUsdc(), deferGem ? 960_000 : 0);
        if (deferred != 0) {
            vm.warp(vm.getBlockTimestamp() + 10);
            vm.roll(vm.getBlockNumber() + 10);
            if (deferQuotron) {
                assertEq(vault.quotronBalance(), 0);
                assertGt(gem.balanceOf(mine.BURN_SINK()), 0);
                vm.prank(KEEPER);
                mine.setSwapBounds(C.QUOTRON_INK, 0.0001 ether, vm.getBlockTimestamp() + 60);
            } else {
                assertGt(vault.quotronBalance(), 0);
                assertEq(gem.balanceOf(mine.BURN_SINK()), 0);
                vm.prank(KEEPER);
                mine.setSwapBounds(address(gem), 0.2 ether, vm.getBlockTimestamp() + 60);
            }
            _execute(deferred);
        }
        assertEq(mine.pendingQuotronUsdc(), 0);
        assertEq(mine.pendingBuybackUsdc(), 0);
        assertGe(vault.quotronBalance(), 0.000024 ether);
        assertGe(gem.balanceOf(mine.BURN_SINK()), 0.192 ether);
        _execute(0);
        assertEq(HKT.balanceOf(address(mine)), hkt);
        mine.claimUsdc();
        assertEq(USD.balanceOf(address(this)), 22_110_000);
    }

    function testFork_HktGemFullBatch() external {
        _run(false, false);
    }

    function testFork_HktGemRetryQuotronOnly() external {
        _run(true, false);
    }

    function testFork_HktGemRetryBuybackOnly() external {
        _run(false, true);
    }
}
