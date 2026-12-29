// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {InkGridMine} from "../src/InkGridMine.sol";
import {TestSeasons, SeasonSetup} from "../src/mocks/TestSeasons.sol";
import {MockUSDC} from "../src/mocks/MockUSDC.sol";

contract SeasonsTest is Test {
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
