// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {InkGridMine} from "../src/InkGridMine.sol";
import {BurnPool} from "../src/BurnPool.sol";
import {InkGridConfig as Config} from "../src/InkGridConfig.sol";
import {PrizeVault} from "../src/PrizeVault.sol";
import {InkGridToken} from "../src/token/InkGridToken.sol";
import {MockSwapAdapter} from "../src/mocks/MockSwapAdapter.sol";
import {MockQUOTRON} from "../src/mocks/MockQUOTRON.sol";
import {MockUSDC} from "../src/mocks/MockUSDC.sol";

/// @dev Forge tests only. No signer or broadcasts. The optional fork reads Ink state,
/// then funds fresh test addresses in memory. No live swaps or Hookit issuance.
contract ReleaseRehearsalTest is Test {
    address constant USDC = Config.USDC_INK;

    function test_StandaloneMine() public {
        _rehearse(
            address(new MockUSDC(1_000_000e6, address(this))),
            makeAddr("HKT"),
            address(new MockQUOTRON(901 ether, address(this)))
        );
    }

    function testFork_InkAssets() public {
        vm.skip(block.chainid != 57073);
        // Isolated Forge calls use distinct transaction gas checks for test actors.
        address player = makeAddr("test player");
        address winner = makeAddr("test winner");
        address buyer = makeAddr("test buyer");
        vm.deal(buyer, 1 ether);
        deal(USDC, address(this), 25e6);
        deal(Config.HKT_INK, buyer, 2 ether);
        vm.prank(buyer);
        assertTrue(MockUSDC(Config.HKT_INK).transfer(player, 1 ether));
        assertEq(MockUSDC(Config.HKT_INK).balanceOf(player), 1 ether);

        PrizeVault vault = new PrizeVault(Config.QUOTRON_INK);
        vault.setMine(address(this));
        // Two half-unit deposits cross the one-token award threshold.
        deal(Config.QUOTRON_INK, buyer, 1 ether);
        vm.startPrank(buyer);
        assertTrue(MockUSDC(Config.QUOTRON_INK).transfer(address(vault), 0.5 ether));
        assertTrue(MockUSDC(Config.QUOTRON_INK).transfer(address(vault), 0.5 ether));
        vm.stopPrank();
        assertEq(vault.quotronBalance(), 1 ether);
        vault.payWinner(winner, 1 ether);
        assertEq(vault.quotronBalance(), 0);
        assertEq(MockUSDC(Config.QUOTRON_INK).balanceOf(winner), 1 ether);
        _rehearse(USDC, Config.HKT_INK, Config.QUOTRON_INK);
    }

    function _rehearse(address usd, address hkt, address quotron) private {
        uint256 due = 1692803367 + (20791007 - 1) * 3;
        vm.warp(due - 69);
        address owner = makeAddr("governance");
        address keeper = makeAddr("keeper");
        address dev = makeAddr("recipient");
        vm.deal(owner, 1 ether);
        vm.deal(dev, 1 ether);
        InkGridToken gem = new InkGridToken(Config.GEM_TOTAL_SUPPLY, address(this));
        MockSwapAdapter swap = new MockSwapAdapter();
        vm.startPrank(owner);
        PrizeVault vault = new PrizeVault(quotron);
        InkGridMine mine =
            new InkGridMine(address(gem), hkt, quotron, usd, address(vault), address(swap), dev, keeper, 60, 256, 0);
        vault.setMine(address(mine));
        vm.stopPrank();
        assertEq(mine.owner(), owner);
        assertEq(mine.keeper(), keeper);
        assertEq(mine.protocolFeeRecipient(), dev);
        assertEq(address(mine.autoMiner().mine()), address(mine));
        BurnPool burn = mine.burnPool();
        assertEq(address(burn.mine()), address(mine));
        assertEq(address(burn.usdc()), usd);
        assertEq(address(burn.gameToken()), address(gem));
        assertFalse(burn.useBurnSink());
        assertLe(address(burn).code.length, 24576);
        assertLe(type(BurnPool).creationCode.length + 2 * 32, 49152);
        assertEq(vault.mine(), address(mine));
        assertLe(address(mine).code.length, 24576);
        assertLe(type(InkGridMine).creationCode.length + 11 * 32, 49152);
        assertTrue(gem.transfer(address(mine), Config.GAME_MINING_RESERVE));
        mine.syncRewards();
        mine.syncRewards();
        assertEq(mine.rewardPool(), 900_000 ether);
        assertEq(gem.balanceOf(address(this)), 100_000 ether);
        assertTrue(MockUSDC(usd).approve(address(mine), 25e6));
        uint8[] memory tiles = new uint8[](25);
        for (uint8 i; i < 25; ++i) {
            tiles[i] = i;
        }
        mine.deployForRound(1, tiles, 25e6);
        vm.warp(due + 12);
        (uint256 id, uint256 deadline,) = mine.currentWindow();
        assertEq(id, 1);
        assertEq(deadline, due - 9);
        mine.resolve(
            hex"8d2c8bbc37170dbacc5e280a21d4e195cff5f32a19fd6a58633fa4e4670478b5fb39bc13dd8f8c4372c5a76191198ac5"
        );
        assertTrue(mine.roundSettled(1));
        (id, deadline,) = mine.currentWindow();
        assertEq(id, 2);
        assertEq(deadline, block.timestamp + 60);
        assertEq(mine.protocolFeesAccrued(), 250000);
        assertEq(mine.pendingBuybackUsdc(), 960_000);
        assertEq(mine.totalStakingFundedUsdc(), 120_000);
        assertEq(burn.totalFundedUsdc(), 960_000);
        assertEq(MockUSDC(usd).balanceOf(address(burn)), 960_000);
        assertEq(MockUSDC(usd).balanceOf(address(mine)), mine.totalUsdcLiabilities());
        vm.prank(dev);
        mine.claimProtocolFees();
        assertEq(MockUSDC(usd).balanceOf(dev), 250000);
    }
}
