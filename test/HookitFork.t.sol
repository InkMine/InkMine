// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {InkGridConfig as Config} from "../src/InkGridConfig.sol";
import {Vm} from "forge-std/Vm.sol";
import {InkGridMine} from "../src/InkGridMine.sol";
import {BurnPool} from "../src/BurnPool.sol";
import {PrizeVault} from "../src/PrizeVault.sol";
import {InkV4Adapter} from "../src/candidate/InkV4Adapter.sol";
import {IERC20} from "forge-std/interfaces/IERC20.sol";

// Hookit LaunchFactoryOpenV3 ABI, hookit-launch-sdk 1.0.0. Local Forge tests only.
interface IOpen {
    struct Market {
        address quote;
        uint16 bps;
    }

    struct Params {
        string name;
        string symbol;
        string metadataURI;
        uint256 totalSupply;
        Market[] markets;
        int24 tickSpacing;
        uint32 hookId;
        bytes hookConfig;
        uint256 devBuyQuoteIn;
        uint256 minDevBuyTokensOut;
    }

    struct Allocation {
        address to;
        uint256 amount;
        bytes data;
    }

    struct Terms {
        uint256 startFdvQuote;
        uint256 quoteSeed;
        uint256 minQuoteSeed;
        uint256 launchTaxBuy;
        uint256 launchTaxSell;
        uint256 steadyTaxBps;
        uint256 lockSeconds;
        Allocation[] allocations;
    }

    struct Plugin {
        uint32 id;
        uint16 bps;
        bytes data;
    }

    struct HookConfig {
        uint16 version;
        uint256 modules;
        uint256 vest;
        Plugin[] plugins;
    }

    struct PoolKey {
        address currency0;
        address currency1;
        uint24 fee;
        int24 tickSpacing;
        address hooks;
    }
    function launchOpen(Params calldata, Terms calldata) external payable returns (uint256, address, bytes32);
    function launchFee() external view returns (uint256);
    function openInfo(uint256) external view returns (uint256, uint256, uint256, uint256);
    function poolKeyOfMarket(uint256, uint256) external view returns (PoolKey memory);
}

interface IV4Quote {
    struct Single {
        IOpen.PoolKey key;
        bool zeroForOne;
        uint128 amount;
        bytes data;
    }
    function quoteExactInputSingle(Single calldata) external returns (uint256, uint256);
}

contract HookitForkTest is Test {
    IOpen constant FACTORY = IOpen(0x30889B9CFd9AdCDd1aF95EBA34EFce855ED55A97);
    address constant HOOK = 0x8C7bcD647CC0A0fC98bee8574D602Be5BC9b7fFf;

    function testFork_OpenWithEth() public {
        _open(address(0));
    }

    function testFork_OpenWithHkt() public {
        _open(Config.HKT_INK);
    }

    function _open(address quote) internal {
        vm.skip(block.chainid != 57073);
        // Isolated Forge calls use distinct transaction gas checks for test actors.
        address launcher = makeAddr("local fork launcher");
        address reserve = makeAddr("local fork reserve");
        vm.deal(reserve, 1 ether);
        vm.deal(makeAddr("local keeper"), 1 ether);
        IOpen.Params memory p;
        p.name = "Gem";
        p.symbol = "GEM";
        p.metadataURI = "https://example.invalid/fork-only.json";
        p.totalSupply = Config.GEM_TOTAL_SUPPLY;
        p.markets = new IOpen.Market[](1);
        p.markets[0] = IOpen.Market(quote, 10000);
        p.tickSpacing = 60;
        uint256 modules = (300 << 7) | (1 << 4) | (3333 << 55) | (1 << 111) | (1 << 112) | (1667 << 113) | (5000 << 129);
        p.hookConfig = abi.encode(IOpen.HookConfig(1, modules, 0, new IOpen.Plugin[](0)));
        IOpen.Terms memory terms;
        terms.allocations = new IOpen.Allocation[](1);
        terms.allocations[0] = IOpen.Allocation(reserve, Config.GAME_MINING_RESERVE, "");
        uint256 fee = FACTORY.launchFee();
        vm.deal(launcher, fee + 1 ether);
        vm.recordLogs();
        vm.prank(launcher);
        (uint256 id, address token, bytes32 pool) = FACTORY.launchOpen{value: fee}(p, terms);
        (uint256 lp, uint256 allocated,,) = FACTORY.openInfo(id);
        assertEq(allocated, Config.GAME_MINING_RESERVE);
        assertEq(lp, Config.GEM_TOTAL_SUPPLY - Config.GAME_MINING_RESERVE);
        // Uniswap position rounding can leave base units at the factory.
        // Require the full mint and reconcile the difference to actual burns.
        uint256 minted;
        uint256 burned;
        Vm.Log[] memory logs = vm.getRecordedLogs();
        for (uint256 i; i < logs.length; ++i) {
            Vm.Log memory item = logs[i];
            if (
                item.emitter != token || item.topics.length != 3
                    || item.topics[0] != keccak256("Transfer(address,address,uint256)")
            ) continue;
            if (item.topics[1] == 0) minted += abi.decode(item.data, (uint256));
            if (item.topics[2] == 0) {
                assertEq(address(uint160(uint256(item.topics[1]))), address(FACTORY));
                burned += abi.decode(item.data, (uint256));
            }
        }
        assertEq(minted, Config.GEM_TOTAL_SUPPLY);
        assertLt(burned, 1e12); // Stop for review at one micro-GEM.
        assertEq(IERC20(token).totalSupply() + burned, minted);
        assertEq(IERC20(token).balanceOf(0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32) + burned, lp);
        emit log_named_uint("Pool rounding burn in GEM base units", burned);
        assertEq(IERC20(token).balanceOf(reserve), Config.GAME_MINING_RESERVE);
        IOpen.PoolKey memory key = FACTORY.poolKeyOfMarket(id, 0);
        assertEq(key.hooks, HOOK);
        assertEq(keccak256(abi.encode(key)), pool);
        assertTrue(
            (key.currency0 == token && key.currency1 == quote) || (key.currency1 == token && key.currency0 == quote)
        );
        _quoteBuyback(key, quote);
        _fundMine(token, reserve, key, quote, pool);
    }

    // Diagnostic quote for a hypothetical 1 USDC. No live execution or slippage policy.
    function _quoteBuyback(IOpen.PoolKey memory market, address quote) private {
        IV4Quote quoter = IV4Quote(0x8928074CA1b241D8Ec02815881c1Af11E8bC5219);
        IOpen.PoolKey memory key = IOpen.PoolKey(Config.USDC_INK, Config.HKT_INK, 21000, 210, address(0));
        assertEq(keccak256(abi.encode(key)), 0xf0b0751f8b4cc7778bd8238a1eeb50537137a82b0c78161b4a812c6a2216dbed);
        (uint256 amount,) = quoter.quoteExactInputSingle(IV4Quote.Single(key, true, 1e6, ""));
        assertGt(amount, 0);
        emit log_named_uint("HKT quote in base units", amount);
        if (quote == address(0)) {
            key = IOpen.PoolKey(address(0), Config.HKT_INK, 0, 60, 0xBD7E7815C640a67cAbD9a93A15D1f250AAeeaAc8);
            assertEq(keccak256(abi.encode(key)), 0xdc2f8c6d0a436fd2fb35c1003caf4acb25da7b58bd1475c7039917a30cb3ad59);
            (amount,) = quoter.quoteExactInputSingle(IV4Quote.Single(key, false, uint128(amount), ""));
            assertGt(amount, 0);
        }
        (uint256 gem,) =
            quoter.quoteExactInputSingle(IV4Quote.Single(market, market.currency0 == quote, uint128(amount), ""));
        assertGt(gem, 0);
        emit log_named_uint("Simulated GEM quote in base units", gem);
    }

    function _fundMine(address token, address reserve, IOpen.PoolKey memory key, address quote, bytes32 pool) private {
        PrizeVault vault = new PrizeVault(Config.QUOTRON_INK);
        InkV4Adapter swap = new InkV4Adapter(token, quote, key.fee, key.tickSpacing, pool);
        InkGridMine mine = new InkGridMine(
            token,
            Config.HKT_INK,
            Config.QUOTRON_INK,
            Config.USDC_INK,
            address(vault),
            address(swap),
            makeAddr("local dev"),
            makeAddr("local keeper"),
            60,
            256,
            0
        );
        swap.bind(address(mine));
        vm.expectRevert(InkV4Adapter.Invalid.selector);
        swap.bind(address(this));
        vm.expectRevert(InkV4Adapter.Invalid.selector);
        swap.swapExactTokensForTokens(Config.USDC_INK, 1e6, token, 1, address(this));
        vm.expectRevert(InkV4Adapter.Invalid.selector);
        swap.unlockCallback("");
        vault.setMine(address(mine));
        vm.prank(reserve);
        assertTrue(IERC20(token).transfer(address(mine), Config.GAME_MINING_RESERVE));
        mine.syncRewards();
        assertEq(mine.rewardPool(), Config.GAME_MINING_RESERVE);
        assertEq(IERC20(token).balanceOf(address(mine)), Config.GAME_MINING_RESERVE);
        assertEq(IERC20(token).balanceOf(reserve), 0);
        _exerciseBuys(mine, vault, token);
        _exerciseBurnStake(mine, IERC20(token));
    }

    function _exerciseBurnStake(InkGridMine mine, IERC20 gem) private {
        // Use only the winner's claimed GEM from this fork-local round.
        uint256 wallet = gem.balanceOf(address(this));
        uint256 gross = mine.unrefinedOf(address(this));
        address dev = mine.protocolFeeRecipient();
        uint256 feesBefore = gem.balanceOf(dev);
        mine.claimTokens();
        uint256 net = gross - gross / 10;
        assertEq(gem.balanceOf(address(this)), wallet + net);
        assertEq(gem.balanceOf(dev), feesBefore + gross / 10);
        assertEq(mine.totalRefineFeesGem(), 0);
        uint256 amount = 0.5 ether;
        assertGe(net, amount);
        uint256 supply = gem.totalSupply();
        uint256 principal = gem.balanceOf(address(mine));
        BurnPool burn = mine.burnPool();
        uint256 held = burn.heldUsdc();
        assertEq(held, 960_000); // 4% of 24 USDC on losing tiles
        assertEq(mine.stakingHoldUsdc(), 120_000);
        assertFalse(burn.useBurnSink());
        assertTrue(gem.approve(address(burn), amount));
        burn.burn(amount);
        assertEq(gem.totalSupply(), supply - amount);
        assertEq(gem.balanceOf(address(this)), wallet + net - amount);
        assertEq(gem.balanceOf(address(mine)), principal);
        assertEq(mine.stakedOf(address(this)), 0);
        assertEq(burn.burnedOf(address(this)), amount);
        assertEq(burn.unstreamedUsdc(), held);
        vm.warp(vm.getBlockTimestamp() + 24 hours);
        uint256 before = mine.usdc().balanceOf(address(this));
        burn.claim();
        assertEq(mine.usdc().balanceOf(address(this)), before + held);
        assertEq(mine.usdc().balanceOf(address(burn)), 0);
        assertEq(mine.stakingHoldUsdc(), 120_000);
        assertEq(mine.usdc().balanceOf(address(mine)), mine.totalUsdcLiabilities());
    }

    function _exerciseBuys(InkGridMine mine, PrizeVault vault, address token) private {
        // Historical public Quicknet round for the block 65,079,056 fixture.
        // These minimums are fixture assertions, never production prices.
        address usd = address(mine.usdc());
        deal(usd, address(this), 25e6);
        assertTrue(IERC20(usd).approve(address(mine), 25e6));
        uint8[] memory tiles = new uint8[](25);
        for (uint8 i; i < 25; ++i) {
            tiles[i] = i;
        }
        mine.deployForRound(1, tiles, 25e6);
        assertEq(mine.roundBeacon(1), 35258057);
        vm.warp(1798577535);
        vm.roll(block.number + 68);
        mine.resolve(
            hex"87ec9171ab0dd921bf73d88bcfd3627d4ed4793cf3ca81057a1609b5aa836c261ab71ca7cac02dd9892d14e597d3965f"
        );
        assertTrue(mine.roundSettled(1));
        assertEq(mine.pendingQuotronUsdc(), 240000);
        assertEq(mine.pendingBuybackUsdc(), 960_000);
        vm.startPrank(mine.keeper());
        mine.setSwapBounds(Config.HKT_INK, 100 ether, block.timestamp + 60);
        mine.setSwapBounds(Config.QUOTRON_INK, 0.0001 ether, block.timestamp + 60);
        mine.setSwapBounds(token, 150 ether, block.timestamp + 60);
        vm.stopPrank();
        uint256 refund = mine.usdcClaimable(address(this));
        uint256 before = gasleft();
        mine.executeBuys();
        emit log_named_uint("First executeBuys gas", before - gasleft());
        // ETH-paired GEM and QUOTRON both sell HKT. A hook may defer the second
        // conversion. Retry the original pending budget on a later block.
        if (mine.pendingBuybackUsdc() != 0) {
            assertEq(mine.pendingBuybackUsdc(), 960_000);
            assertEq(IERC20(usd).allowance(address(mine), address(mine.swapAdapter())), 0);
            assertEq(mine.usdcClaimable(address(this)), refund);
            vm.roll(block.number + 30);
            vm.warp(block.timestamp + 30);
            before = gasleft();
            mine.executeBuys();
            emit log_named_uint("Retry gas", before - gasleft());
        }
        assertEq(mine.pendingHktUsdc(), 0, "HKT deferred");
        assertEq(mine.pendingMotherlodeHktUsdc(), 0, "Motherlode deferred");
        assertEq(mine.pendingQuotronUsdc(), 0, "QUOTRON deferred");
        assertEq(mine.pendingBuybackUsdc(), 0, "GEM deferred");
        assertGe(IERC20(Config.HKT_INK).balanceOf(address(mine)), 36 ether);
        assertGe(vault.quotronBalance(), 0.000024 ether);
        assertGe(IERC20(token).balanceOf(mine.BURN_SINK()), 144 ether);
        assertEq(mine.usdcClaimable(address(this)), refund);
        assertEq(IERC20(usd).balanceOf(address(mine)), mine.totalUsdcLiabilities());
        assertEq(IERC20(usd).allowance(address(mine), address(mine.swapAdapter())), 0);
        assertEq(address(mine.swapAdapter()).balance, 0);
        assertEq(refund, 22110000);
        mine.claimUsdc();
        assertEq(IERC20(usd).balanceOf(address(this)), refund);
        uint256 winnings = mine.hktClaimable(address(this));
        assertGt(winnings, 0);
        mine.claimHkt();
        assertEq(IERC20(Config.HKT_INK).balanceOf(address(this)), winnings);
        assertEq(IERC20(usd).balanceOf(address(mine)), mine.totalUsdcLiabilities());
    }
}
