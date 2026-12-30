// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {InkMainnetMine, InkOpeningCheck, MainnetEmission} from "../src/candidate/InkMainnetMine.sol";
import {InkGridMine} from "../src/InkGridMine.sol";
import {InkGridConfig as C} from "../src/InkGridConfig.sol";
import {PrizeVault} from "../src/PrizeVault.sol";
import {InkGridToken} from "../src/token/InkGridToken.sol";
import {MockUSDC} from "../src/mocks/MockUSDC.sol";
import {MockQUOTRON} from "../src/mocks/MockQUOTRON.sol";

// Local test doubles only. No direct settlement interface on InkMainnetMine.
contract Wiring {
    address public mine;
    address public gem;

    function bind(address m, address g) external {
        mine = m;
        gem = g;
    }
}

contract EmissionHarness is InkMainnetMine {
    constructor(address token, address vault, address adapter)
        InkMainnetMine(token, vault, adapter, address(0xA11CE), address(2), address(3), 1) {}

    function settleForTest(uint8 tile, bool hit) external {
        _settle(tile, hit);
    }

    function moveReserveForTest(uint256 released) external {
        gemReleased = released;
        rewardPool = 90_000 ether - released;
        gameToken.transfer(address(0xdead), released);
    }
}

contract MainnetEmissionTest is Test {
    MockUSDC usd = MockUSDC(C.USDC_INK);
    InkGridToken gem;
    PrizeVault vault;
    Wiring adapter;

    function setUp() public {
        vm.chainId(57073);
        vm.warp(1_800_000_000);
        vm.etch(C.USDC_INK, type(MockUSDC).runtimeCode);
        vm.etch(C.QUOTRON_INK, type(MockQUOTRON).runtimeCode);
        gem = new InkGridToken(100_000 ether, address(this));
        vault = new PrizeVault(C.QUOTRON_INK);
        adapter = new Wiring();
    }

    function _candidate(address governance) private returns (InkMainnetMine) {
        return new InkMainnetMine(
            address(gem), address(vault), address(adapter), governance, address(2), address(3), 1
        );
    }

    function _open() private returns (EmissionHarness m) {
        m = new EmissionHarness(address(gem), address(vault), address(adapter));
        adapter.bind(address(m), address(gem));
        vault.setMine(address(m));
        gem.transfer(address(m), 90_000 ether);
        m.syncRewards();
        vm.prank(m.owner());
        m.setPaused(false);
    }

    function _enter(InkGridMine m, address miner) private {
        deal(C.USDC_INK, miner, 1e6);
        vm.startPrank(miner);
        usd.approve(address(m), 1e6);
        m.deployForRound(0, new uint8[](1), 1e6);
        vm.stopPrank();
    }

    function testDeploymentLimitsAndBindingGate() public {
        address governance = address(new Wiring());
        InkMainnetMine m = _candidate(governance);
        assertLe(address(m).code.length, 24_576);
        assertLe(type(InkMainnetMine).creationCode.length + 7 * 32, 49_152);
        assertEq(m.owner(), governance);
        assertTrue(m.paused());
        vm.expectRevert(InkGridMine.RoundClosed.selector);
        m.deployForRound(0, new uint8[](1), 1e6);
        vm.expectRevert(InkGridMine.NotOwner.selector);
        m.setPaused(false);
        vm.prank(governance);
        vm.expectRevert(InkOpeningCheck.NotReady.selector);
        m.setPaused(false);
        gem.transfer(address(m), 90_000 ether);
        m.syncRewards();
        vm.prank(governance);
        vm.expectRevert(InkOpeningCheck.NotReady.selector);
        m.setPaused(false);
        vault.setMine(address(m));
        adapter.bind(address(m), address(gem));
        vm.prank(governance);
        m.setPaused(false);
        (uint256 total, uint256 miners, uint256 mother) = m.currentRoundEmission();
        assertEq(total, 1.2 ether);
        assertEq(miners, 1 ether);
        assertEq(mother, 0.2 ether);
    }

    function testIndependentSingleSignerCanOpenAndPause() public {
        address admin = makeAddr("single signer");
        InkMainnetMine m = _candidate(admin);
        assertEq(admin.code.length, 0);
        assertEq(m.owner(), admin);
        vault.setMine(address(m));
        adapter.bind(address(m), address(gem));
        gem.transfer(address(m), 90_000 ether);
        m.syncRewards();
        vm.expectRevert(InkGridMine.NotOwner.selector);
        m.setPaused(false);
        vm.prank(admin);
        m.setPaused(false);
        assertFalse(m.paused());
        vm.prank(admin);
        m.setPaused(true);
        assertTrue(m.paused());
    }

    function testRejectInvalidOwnerAndWrongChain() public {
        vm.expectRevert(InkGridMine.BadValue.selector);
        _candidate(address(0));
        vm.expectRevert(InkGridMine.BadValue.selector);
        _candidate(address(this));
        vm.expectRevert(InkGridMine.BadValue.selector);
        _candidate(address(2));
        vm.expectRevert(InkGridMine.BadValue.selector);
        _candidate(address(3));
        vm.chainId(763373);
        vm.expectRevert(InkGridMine.BadValue.selector);
        _candidate(address(12345));
    }

    function testAllTranchesAndSingleWeiTail() public {
        InkMainnetMine m = _candidate(address(0xA11CE));
        uint256 rounds;
        uint256[6] memory rates = [uint256(1.2 ether), 0.6 ether, 0.3 ether, 0.15 ether, 0.075 ether, 0.0375 ether];
        for (uint256 i; i < 6; ++i) {
            uint256 start = i * 15_000 ether;
            uint256 end = start + 15_000 ether;
            assertEq(m.emissionRateAt(start), rates[i]);
            assertEq(m.emissionRateAt(end - rates[i]), rates[i]);
            assertEq(m.emissionRateAt(end - 1), 1);
            assertEq(15_000 ether % rates[i], 0);
            rounds += 15_000 ether / rates[i];
        }
        assertEq(rounds, 787500);
        assertEq(m.emissionRateAt(90_000 ether), 0);
        assertEq(m.emissionRateAt(type(uint256).max), 0);
    }

    function testFuzzNeverSpendNextBudget(uint256 raw) public pure {
        uint256 released = bound(raw, 0, 90_000 ether - 1);
        uint256 rate = MainnetEmission.next(released);
        uint256 i = released / 15_000 ether;
        assertGt(rate, 0);
        assertLe(rate, 1.2 ether / (2 ** i));
        assertLe(released + rate, (i + 1) * 15_000 ether);
    }

    function testMissBoundaryHitAndResume() public {
        EmissionHarness m = _open();
        m.moveReserveForTest(14_999 ether);
        _enter(m, address(100));
        m.settleForTest(1, false);
        // The final partial emission also uses 5:1. Only the pot is charged for a miss.
        uint256 pot = 1 ether - uint256(1 ether) * 5 / 6;
        assertEq(m.gemReleased(), 14_999 ether + pot);
        assertEq(m.motherlodePot(), pot);
        assertEq(m.currentEmissionRate(), 1 ether - pot);
        _enter(m, address(101));
        m.settleForTest(0, true);
        assertEq(m.gemReleased(), 15_000 ether);
        assertEq(m.rewardPool(), 75_000 ether);
        assertEq(m.currentEmissionRate(), 0.6 ether);
        assertEq(m.motherlodePot() + m.totalUnrefined(), 1 ether);
        vm.prank(m.owner());
        m.setPaused(true);
        vm.warp(block.timestamp + 30 days);
        vm.prank(m.owner());
        m.setPaused(false);
        assertEq(m.currentEmissionRate(), 0.6 ether);
    }

    function testEmptyVoidAndBatchSettlement() public {
        EmissionHarness m = _open();
        vm.warp(block.timestamp + 300);
        assertEq(m.gemReleased(), 0);
        _enter(m, address(100));
        vm.warp(block.timestamp + 400);
        m.voidRound();
        assertEq(m.gemReleased(), 0);
        for (uint160 i = 100; i < 125; ++i) _enter(m, address(i));
        m.settleForTest(0, false);
        assertEq(m.gemReleased(), 0);
        m.processSettlement();
        assertEq(m.gemReleased(), 1.2 ether);
        m.processSettlement();
        assertTrue(m.roundSettled(m.roundId()));
        assertEq(m.totalUnrefined(), 1 ether);
        assertEq(m.gemReleased(), 1.2 ether);
        assertEq(m.rewardPool(), 89_998.8 ether);
    }

    function testLastWeiAndDonationCannotRestartEmission() public {
        EmissionHarness m = _open();
        m.moveReserveForTest(90_000 ether - 1);
        _enter(m, address(100));
        m.settleForTest(0, false);
        assertEq(m.gemReleased(), 90_000 ether);
        assertEq(m.motherlodePot(), 1);
        assertEq(m.rewardPool(), 0);
        gem.transfer(address(m), 1 ether);
        m.syncRewards();
        assertEq(m.currentEmissionRate(), 0);
        _enter(m, address(101));
        m.settleForTest(0, false);
        assertEq(m.totalUnrefined(), 0);
        assertEq(m.gemReleased(), 90_000 ether);
        assertEq(m.rewardPool(), 1 ether);
    }
}
