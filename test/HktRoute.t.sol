// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {Vm} from "forge-std/Vm.sol";
import {IERC20} from "forge-std/interfaces/IERC20.sol";
import {IOpen} from "./HookitFork.t.sol";
import {InkGridConfig as C} from "../src/InkGridConfig.sol";
import {InkMainnetMine} from "../src/candidate/InkMainnetMine.sol";
import {InkV4Adapter, IV4Manager} from "../src/candidate/InkV4Adapter.sol";
import {PrizeVault} from "../src/PrizeVault.sol";

interface IHktStateView {
    function getSlot0(bytes32 id) external view returns (uint160, int24, uint24, uint24);
}

interface ILaunchIdentity {
    function creator() external view returns (address);
}

/// @dev Local historical fixtures at Ink blocks 65,079,056 and 65,129,447.
/// Spot is used solely to size a hypothetical launch. All funds and swaps live in Forge.
contract HktRouteTest is Test {
    IOpen constant FACTORY = IOpen(0x30889B9CFd9AdCDd1aF95EBA34EFce855ED55A97);
    IHktStateView constant VIEW = IHktStateView(0x76Fd297e2D437cd7f76d50F01AfE6160f86e9990);
    bytes32 constant USDC_HKT = 0xf0b0751f8b4cc7778bd8238a1eeb50537137a82b0c78161b4a812c6a2216dbed;
    bytes32 constant ETH_USDC = 0x45a5aed4efc11ff55290b5504f357d6204f7027d14de4af56c1c23faecfb2583;
    bytes32 constant ETH_HKT = 0xdc2f8c6d0a436fd2fb35c1003caf4acb25da7b58bd1475c7039917a30cb3ad59;
    IERC20 constant HKT = IERC20(C.HKT_INK);
    IERC20 constant USD = IERC20(C.USDC_INK);
    IERC20 constant QUOTRON = IERC20(C.QUOTRON_INK);
    address constant LAUNCHER = address(0x88888888888);
    address constant OWNER = address(0xAA01);
    address constant KEEPER = address(0xAA02);
    address constant TREASURY = address(0xAA03);
    address constant FEE_ESCROW = 0xC099bD7D9Cb55A41A04bfD232394895694318fc0;
    IV4Manager constant UNI = IV4Manager(0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32);
    IV4Manager.Key private launchKey;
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
        _launchAs(LAUNCHER);
    }

    // The Open V3 sender earns creator credit. The mine deployer always receives
    // the allocation and independently deploys and binds the three contracts.
    function _issue(address issuer, uint64 seedUsdc) private returns (uint256 squared) {
        (uint160 root,,,) = VIEW.getSlot0(USDC_HKT);
        assertLt(root, 1 << 128);
        squared = uint256(root) * root;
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
        t.quoteSeed = _hkt(squared, seedUsdc);
        t.startFdvQuote = _hkt(squared, 400_000e6);
        emit log_named_decimal_uint("Target FDV in HKT", t.startFdvQuote, 18);
        emit log_named_decimal_uint("Seed budget in HKT", t.quoteSeed, 18);
        vm.deal(LAUNCHER, 1 ether);
        vm.deal(TREASURY, 1 ether);
        if (seedUsdc != 0) {
            deal(address(HKT), issuer, t.quoteSeed);
        } else {
            assertEq(HKT.balanceOf(issuer), 0);
            assertEq(HKT.allowance(issuer, address(FACTORY)), 0);
        }
        uint256 fee = FACTORY.launchFee();
        vm.startPrank(issuer);
        if (seedUsdc != 0) assertTrue(HKT.approve(address(FACTORY), t.quoteSeed));
        (uint256 id, address token, bytes32 pool) = FACTORY.launchOpen{value: fee}(p, t);
        if (seedUsdc != 0) assertTrue(HKT.approve(address(FACTORY), 0));
        vm.stopPrank();

        gem = IERC20(token);
        assertEq(ILaunchIdentity(token).creator(), issuer);
        assertEq(HKT.allowance(issuer, address(FACTORY)), 0);
        (uint256 lp, uint256 reserve, uint256 fdv, uint256 used) = FACTORY.openInfo(id);
        assertEq(lp, 10_000 ether);
        assertEq(reserve, 90_000 ether);
        assertEq(gem.balanceOf(LAUNCHER), reserve);
        assertEq(fdv, t.startFdvQuote);
        if (seedUsdc != 0) assertGt(used, 0);
        else assertEq(used, 0);
        assertEq(HKT.balanceOf(issuer) + used, t.quoteSeed);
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

        launchKey = IV4Manager.Key(key.currency0, key.currency1, key.fee, key.tickSpacing, key.hooks);
    }

    function _fund() private {
        address token = address(gem);
        IV4Manager.Key memory key = launchKey;
        bytes32 pool = keccak256(abi.encode(key));
        uint256 reserve = 90_000 ether;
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
        assertEq(mine.gemReleased(), 0);
    }

    function _launchAs(address issuer) private {
        _issue(issuer, 150e6);
        _fund();
        // Exercise individual swaps on the small one-round fixture.
        vm.startPrank(OWNER);
        mine.opening().setPurchasePolicy(true, 50e6, 1);
        mine.opening().setPurchasePolicy(false, 5e6, 1);
        vm.stopPrank();
        vm.prank(OWNER);
        mine.setPaused(false);
    }

    // These local trades use the deployed hook with the actual pool's currency ordering.
    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        require(msg.sender == address(UNI));
        (bool sell, uint256 amount) = abi.decode(data, (bool, uint256));
        IERC20 input = sell ? gem : HKT;
        IERC20 output = sell ? HKT : gem;
        bool forward = launchKey.currency0 == address(input);
        uint160 limit = forward ? 4295128740 : 1461446703485210103287273052203988822378723970341;
        int256 delta = UNI.swap(launchKey, IV4Manager.Params(forward, -int256(amount), limit), "");
        int128 spent = forward ? int128(delta >> 128) : int128(delta);
        int128 received = forward ? int128(delta) : int128(delta >> 128);
        require(int256(spent) == -int256(amount) && received > 0, "not a full trade");
        UNI.sync(address(input));
        require(input.transfer(address(UNI), amount));
        require(UNI.settle() == amount);
        UNI.take(address(output), address(this), uint128(received));
        return abi.encode(uint128(received));
    }

    function testFork_ZeroHktBeforeFirstBuyer() external {
        vm.skip(block.chainid != C.INK_MAINNET_CHAIN_ID);
        _issue(TREASURY, 0);
        // An isolated depth check with 0.9 GEM borrowed from the synthetic reserve.
        // No miner has earned GEM at this point. Reconcile the full reserve after the check.
        vm.prank(LAUNCHER);
        assertTrue(gem.transfer(address(this), 0.9 ether));
        // PoolManager wraps the hook's rejection of the opening sell.
        vm.expectPartialRevert(bytes4(0x90bfb865));
        UNI.unlock(abi.encode(true, 0.9 ether));
        assertEq(HKT.balanceOf(address(this)), 0);
        assertTrue(gem.transfer(LAUNCHER, 0.9 ether));
        assertEq(gem.balanceOf(LAUNCHER), 90_000 ether);
    }

    function testFork_ZeroHktBuyAndSellWhilePaused() external {
        vm.skip(block.chainid != C.INK_MAINNET_CHAIN_ID);
        uint256 squared = _issue(TREASURY, 0);
        _fund();
        vm.warp(vm.getBlockTimestamp() + 30 minutes);
        vm.roll(vm.getBlockNumber() + 1800);
        assertTrue(mine.paused());
        assertEq(mine.gemReleased(), 0);
        assertEq(mine.rewardPool(), 90_000 ether);
        uint256 demand = _hkt(squared, 25e6);
        // Only the simulated market participant receives HKT on this fork.
        deal(address(HKT), address(this), demand);
        uint256 bought = abi.decode(UNI.unlock(abi.encode(false, demand)), (uint256));
        assertEq(HKT.balanceOf(address(this)), 0);
        assertEq(gem.balanceOf(address(this)), bought);
        assertGt(bought, 0.9 ether);
        emit log_named_decimal_uint("Initial buyer HKT input", demand, 18);
        emit log_named_decimal_uint("GEM received by initial buyer", bought, 18);
        vm.warp(vm.getBlockTimestamp() + 60);
        vm.roll(vm.getBlockNumber() + 60);
        uint256 received = abi.decode(UNI.unlock(abi.encode(true, 0.9 ether)), (uint256));
        assertEq(HKT.balanceOf(address(this)), received);
        assertGt(received, 0);
        assertEq(gem.balanceOf(address(this)), bought - 0.9 ether);
        emit log_named_decimal_uint("HKT received for 0.9 GEM", received, 18);
        emit log_named_decimal_uint(
            "Approx USDC equivalent at opening spot", received * 1 ether / _hkt(squared, 1e6), 18
        );
        assertEq(mine.gemReleased(), 0);
        assertEq(gem.balanceOf(address(mine)), 90_000 ether);
        vm.prank(OWNER);
        mine.setPaused(false);
        assertFalse(mine.paused());
        assertEq(mine.gemReleased(), 0);
    }

    // A 5 USDC GEM threshold and 5 USDC prize threshold do not have to be
    // crossed together. A fresh bound for GEM alone must preserve the prize.
    function testFork_DefaultAmountsAndAllPrizeAssets() external {
        vm.skip(block.chainid != C.INK_MAINNET_CHAIN_ID);
        _issue(TREASURY, 150e6);
        _fund();
        vm.prank(OWNER);
        mine.setPaused(false);
        // 25 tiles at 52.10 USDC each. Losing volume is 1,250.40 USDC.
        _settleGrid(1_302_500_000);
        assertEq(mine.pendingBuybackUsdc(), 50_016_000);
        assertEq(mine.pendingQuotronUsdc(), 12_504_000);
        vm.startPrank(KEEPER);
        mine.setSwapBounds(address(gem), 0.2 ether, vm.getBlockTimestamp() + 30);
        mine.setSwapBounds(C.QUOTRON_INK, 0.0001 ether, vm.getBlockTimestamp() + 30);
        mine.setSwapBounds(C.HKT_INK, 100 ether, vm.getBlockTimestamp() + 30);
        vm.stopPrank();
        mine.executeBuys();
        assertEq(mine.pendingBuybackUsdc(), 0);
        assertEq(mine.pendingQuotronUsdc(), 0);
        assertEq(mine.totalUsdcLiabilities(), USD.balanceOf(address(mine)));
        assertEq(USD.allowance(address(mine), address(adapter)), 0);
        uint256 prize = vault.quotronBalance();
        uint256 hktPot = mine.motherlodeHktPot();
        assertGe(prize, 0.0012504 ether);
        assertGe(gem.balanceOf(mine.BURN_SINK()), 10.0032 ether);
        emit log_named_decimal_uint("GEM received by burn sink", gem.balanceOf(mine.BURN_SINK()), 18);
        emit log_named_decimal_uint("QUOTRON received by prize vault", prize, 18);
        mine.claimHkt();
        assertTrue(HKT.approve(address(vault), 1 ether));
        mine.donate(1, 1 ether);
        assertEq(mine.motherlodeHktPot(), hktPot + 1 ether);
        // A local donor fixture, no manipulation of the production vault balance.
        deal(C.QUOTRON_INK, address(this), 0.001 ether);
        assertTrue(QUOTRON.approve(address(vault), 0.001 ether));
        mine.donate(2, 0.001 ether);
        assertEq(vault.quotronBalance(), prize + 0.001 ether);
    }

    function testFork_DefaultWaitAndDonate() external {
        vm.skip(block.chainid != C.INK_MAINNET_CHAIN_ID);
        _issue(TREASURY, 150e6);
        _fund();
        vm.prank(OWNER);
        mine.setPaused(false);
        _settle();
        vm.startPrank(KEEPER);
        mine.setSwapBounds(address(gem), 0.2 ether, vm.getBlockTimestamp() + 30);
        mine.setSwapBounds(C.QUOTRON_INK, 0.0001 ether, vm.getBlockTimestamp() + 30);
        vm.stopPrank();
        mine.executeBuys();
        assertEq(mine.pendingBuybackUsdc(), 960_000);
        assertEq(mine.pendingQuotronUsdc(), 240_000);
        mine.claimTokens();
        uint256 pot = mine.motherlodePot();
        uint256 reserve = mine.rewardPool();
        assertTrue(gem.approve(address(vault), 0.1 ether));
        mine.donate(0, 0.1 ether);
        mine.syncRewards();
        assertEq(mine.motherlodePot(), pot + 0.1 ether);
        assertEq(mine.rewardPool(), reserve);
        assertEq(gem.allowance(address(this), address(vault)), 0);
        assertEq(mine.gemReleased(), 1.2 ether);
    }

    function testFork_ZeroSeedOnlyBuybackDue() external {
        vm.skip(block.chainid != C.INK_MAINNET_CHAIN_ID);
        _issue(TREASURY, 0);
        _fund();
        vm.prank(OWNER);
        mine.setPaused(false);
        _settleGrid(150e6);
        assertEq(mine.pendingBuybackUsdc(), 5_760_000);
        vm.startPrank(OWNER);
        mine.opening().setPurchasePolicy(true, 5e6, 30);
        vm.stopPrank();
        assertEq(mine.pendingQuotronUsdc(), 1_440_000);
        uint256 cash = USD.balanceOf(address(mine));
        vm.prank(KEEPER);
        mine.setSwapBounds(address(gem), 0.2 ether, vm.getBlockTimestamp() + 30);
        mine.executeBuys();
        assertEq(mine.pendingBuybackUsdc(), 0);
        assertEq(mine.pendingQuotronUsdc(), 1_440_000);
        assertEq(vault.quotronBalance(), 0);
        assertGe(gem.balanceOf(mine.BURN_SINK()), 1.152 ether);
        assertEq(USD.balanceOf(address(mine)), cash - 5_760_000);
        assertEq(mine.totalUsdcLiabilities(), cash - 5_760_000);
        vm.warp(vm.getBlockTimestamp() + 30 minutes);
        vm.roll(vm.getBlockNumber() + 1800);
        (,,,,, uint256 waited) = mine.opening().purchaseStatus();
        assertEq(waited, 1);
        vm.startPrank(OWNER);
        mine.opening().setPurchasePolicy(false, 5e6, 1);
        vm.stopPrank();
        vm.prank(KEEPER);
        mine.setSwapBounds(C.QUOTRON_INK, 0.0001 ether, vm.getBlockTimestamp() + 30);
        mine.executeBuys();
        assertEq(mine.pendingQuotronUsdc(), 0);
        assertGe(vault.quotronBalance(), 0.000144 ether);
        assertEq(USD.balanceOf(address(mine)), cash - 7_200_000);
        assertEq(mine.totalUsdcLiabilities(), cash - 7_200_000);
        assertEq(USD.allowance(address(mine), address(adapter)), 0);
    }

    function _settleGrid(uint256 amount) private {
        deal(address(USD), address(this), amount);
        assertTrue(USD.approve(address(mine), amount));
        uint8[] memory tiles = new uint8[](25);
        for (uint8 i; i < 25; ++i) {
            tiles[i] = i;
        }
        mine.deployForRound(1, tiles, amount);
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
    }

    function _settle() private {
        _settleGrid(25e6);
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

    function _checkRevenue(address issuer) private {
        vm.skip(block.chainid != C.INK_MAINNET_CHAIN_ID);
        _launchAs(issuer);
        _settle();
        assertEq(mine.protocolFeeRecipient(), TREASURY);
        assertEq(mine.protocolFeesAccrued(), 250_000);
        vm.prank(KEEPER);
        mine.setSwapBounds(address(gem), 0.2 ether, vm.getBlockTimestamp() + 60);
        vm.recordLogs();
        mine.executeBuys();
        Vm.Log[] memory logs = vm.getRecordedLogs();
        uint256 credit;
        for (uint256 i; i < logs.length; ++i) {
            Vm.Log memory entry = logs[i];
            if (entry.emitter != FEE_ESCROW || entry.topics.length != 3) continue;
            if (entry.topics[0] != keccak256("Credited(address,address,uint256)")) continue;
            if (address(uint160(uint256(entry.topics[2]))) != C.HKT_INK) continue;
            address recipient = address(uint160(uint256(entry.topics[1])));
            if (recipient == issuer) credit += abi.decode(entry.data, (uint256));
            else assertTrue(recipient != LAUNCHER && recipient != TREASURY);
        }
        assertGt(credit, 0);
        emit log_named_decimal_uint("Issuing wallet HKT credit", credit, 18);
        assertEq(mine.pendingBuybackUsdc(), 0);
        assertEq(mine.pendingQuotronUsdc(), 240_000);
        uint256 beforeUsdc = USD.balanceOf(TREASURY);
        vm.prank(TREASURY);
        mine.claimProtocolFees();
        assertEq(USD.balanceOf(TREASURY), beforeUsdc + 250_000);
        assertEq(mine.protocolFeesAccrued(), 0);
        assertEq(mine.usdcClaimable(address(this)), 22_110_000);
        assertEq(USD.balanceOf(address(mine)), mine.totalUsdcLiabilities());
    }

    function testFork_CreatorCreditToLauncher() external {
        _checkRevenue(LAUNCHER);
    }

    function testFork_CreatorCreditToDevWhenDevLaunches() external {
        _checkRevenue(TREASURY);
    }

    function testFork_QuotronOnlyUsesEthUsdcWithoutHkt() external {
        vm.skip(block.chainid != C.INK_MAINNET_CHAIN_ID);
        _launch();
        _settle();
        (uint160 directBefore,,,) = VIEW.getSlot0(ETH_USDC);
        (uint160 hktBefore,,,) = VIEW.getSlot0(USDC_HKT);
        (uint160 ethHktBefore,,,) = VIEW.getSlot0(ETH_HKT);
        // Only fund the prize leg. No HKT or GEM quote is set.
        vm.prank(KEEPER);
        mine.setSwapBounds(C.QUOTRON_INK, 0.0001 ether, vm.getBlockTimestamp() + 60);
        _execute(240_000);
        (uint160 directAfter,,,) = VIEW.getSlot0(ETH_USDC);
        (uint160 hktAfter,,,) = VIEW.getSlot0(USDC_HKT);
        (uint160 ethHktAfter,,,) = VIEW.getSlot0(ETH_HKT);
        assertGt(directBefore, 0);
        assertGt(directAfter, directBefore);
        assertEq(hktAfter, hktBefore);
        assertEq(ethHktAfter, ethHktBefore);
        assertGt(vault.quotronBalance(), 0);
        assertEq(mine.pendingQuotronUsdc(), 0);
        assertEq(mine.pendingHktUsdc(), 240_000);
        assertEq(mine.pendingMotherlodeHktUsdc(), 120_000);
        assertEq(mine.pendingBuybackUsdc(), 960_000);
        _execute(0);
    }

    function testFork_HktGemRetryQuotronOnly() external {
        _run(true, false);
    }

    function testFork_HktGemRetryBuybackOnly() external {
        _run(false, true);
    }
}
