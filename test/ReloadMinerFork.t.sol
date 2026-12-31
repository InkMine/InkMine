// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "forge-std/interfaces/IERC20.sol";
import {ReloadMiner, ReloadMinerFactory} from "../src/reload/ReloadMiner.sol";
import {InkGridConfig as C} from "../src/InkGridConfig.sol";
import {InkMainnetMine} from "../src/candidate/InkMainnetMine.sol";

/// @dev Local-only Ink fixture at block 65,246,254, four blocks after syncRewards.
/// The mine, assets, verifier and vault use their deployed code. No broadcast.
contract ReloadMinerForkTest is Test {
    InkMainnetMine constant MINE = InkMainnetMine(payable(0xeE4A11d5006e9Dd7F20dB89CA470c141275caA38));
    IERC20 constant USD = IERC20(C.USDC_INK);
    IERC20 constant GEM = IERC20(0x950001ef0f9CaCD550BE41016f6cD65b26b7C8C8);

    function testFork_ReloadActualMineAndUsdc() public {
        vm.skip(block.chainid != 57073 || block.number != 65246254);
        assertEq(block.timestamp, 1798744665);
        assertEq(address(MINE).codehash, 0x931ddd8dcd94981b0fe797d1bc3a738db694f5b7fafde0f880b8f2fbcd202786);
        assertTrue(MINE.paused());
        vm.prank(MINE.owner());
        MINE.setPaused(false);
        ReloadMinerFactory f = new ReloadMinerFactory(address(MINE));
        assertEq(address(f).codehash, 0xd5489d2aa915716b2ba46f690bcf1bced10e0189857452c29740d11a2ff76b38);
        address[] memory accounts = new address[](3);
        uint256[] memory revisions = new uint256[](3);
        uint8[] memory tiles = new uint8[](25);
        for (uint8 i; i < 25; i++) {
            tiles[i] = i;
        }
        for (uint256 i; i < 3; i++) {
            address player = address(uint160(0xBEE000 + i));
            vm.deal(player, 1 ether);
            deal(address(USD), player, 1e6);
            vm.startPrank(player);
            address account = f.create();
            assertTrue(USD.approve(account, 300000));
            ReloadMiner(account).start(1, tiles, 10000, 2, 300000);
            vm.stopPrank();
            assertEq(USD.allowance(player, account), 0);
            accounts[i] = account;
            revisions[i] = 1;
        }
        assertEq(MINE.roundBeacon(1), 35313790);
        vm.warp(MINE.closesAt() + 12);
        vm.roll(vm.getBlockNumber() + 72);
        MINE.resolve(
            hex"a8c632ffdb06f73862f41ef75df1a3380cbadfcc6016bfa681ef580b6a24faedcc40358d8dde1319d3487b73c7b367e7"
        );
        assertTrue(MINE.roundSettled(1));
        assertEq(MINE.usdcClaimable(accounts[0]), 221100);
        uint256 gasBefore = gasleft();
        assertEq(f.runBatch{gas: 12_250_000}(2, accounts, revisions), 7);
        emit log_named_uint("Ink: 3 x 25-tile reload gas", gasBefore - gasleft());
        assertEq(f.activeCount(), 0);
        assertEq(MINE.roundDeployed(2), 750000);
        assertEq(USD.balanceOf(address(f)), 0);
        vm.warp(MINE.closesAt() + 300);
        MINE.voidRound();
        for (uint256 i; i < 3; i++) {
            ReloadMiner account = ReloadMiner(accounts[i]);
            address player = account.owner();
            assertEq(USD.balanceOf(player), 700000);
            assertEq(USD.balanceOf(accounts[i]), 21100);
            assertEq(USD.allowance(accounts[i], address(MINE)), 0);
            vm.startPrank(player);
            account.withdraw();
            account.claimTokens();
            vm.stopPrank();
            assertEq(USD.balanceOf(player), 971100);
            assertEq(USD.balanceOf(accounts[i]), 0);
            assertGt(GEM.balanceOf(player), 0);
            assertEq(GEM.balanceOf(accounts[i]), 0);
            assertGt(MINE.availablePower(accounts[i]), 0);
        }
    }
}
