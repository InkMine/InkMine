// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {AutoMiner} from "../src/AutoMiner.sol";
import {BurnPool} from "../src/BurnPool.sol";
import {InkGridMine} from "../src/InkGridMine.sol";
import {InkMineDiagnostics as Lens} from "../src/InkMineDiagnostics.sol";
import {PrizeVault} from "../src/PrizeVault.sol";
import {MockHKT} from "../src/mocks/MockHKT.sol";
import {MockQUOTRON} from "../src/mocks/MockQUOTRON.sol";
import {MockSwapAdapter} from "../src/mocks/MockSwapAdapter.sol";
import {MockUSDC} from "../src/mocks/MockUSDC.sol";
import {InkGridToken} from "../src/token/InkGridToken.sol";

contract InkMineDiagnosticsTest is Test {
    uint64 private constant BEACON = 20_791_007;
    uint256 private constant DUE = 1_692_803_367 + (BEACON - 1) * 3;
    uint256 private constant TIMEOUT = 123;
    uint256 private constant POOL = 1_000 ether;
    Lens private lens;
    InkGridMine private mine;
    InkGridToken private gem;
    MockUSDC private usdc;

    function setUp() public {
        vm.warp(DUE - 60 - 9);
        gem = new InkGridToken(2 * POOL, address(this));
        usdc = new MockUSDC(1_000e6, address(this));
        MockQUOTRON quotron = new MockQUOTRON(1 ether, address(this));
        PrizeVault vault = new PrizeVault(address(quotron));
        mine = new InkGridMine(
            address(gem),
            address(new MockHKT(1 ether, address(this))),
            address(quotron),
            address(usdc),
            address(vault),
            address(new MockSwapAdapter()),
            address(this),
            address(this),
            60,
            TIMEOUT,
            0
        );
        vault.setMine(address(mine));
        gem.transfer(address(mine), POOL);
        mine.syncRewards();
        usdc.approve(address(mine), type(uint256).max);
        lens = new Lens();
    }

    function test_idleWindowsAndRetirementHaveNoActiveBeacon() public {
        vm.warp(vm.getBlockTimestamp() + 120);
        Lens.RoundStatus memory s = lens.roundStatus(mine);
        assertEq(uint8(s.phase), uint8(Lens.Phase.Idle));
        assertEq(s.windowId, 3);
        assertEq(s.closesAt, vm.getBlockTimestamp() + 60);
        assertEq(s.beacon, 0);
        assertEq(s.proofDeadline, 0);
        assertEq(mine.roundId(), 0);
        mine.retire();
        _expectPhase(Lens.Phase.Retired);
    }

    function test_closeAndProofBoundaries() public {
        mine.deployForRound(1, new uint8[](1), 1e6);
        Lens.RoundStatus memory s = lens.roundStatus(mine);
        assertEq(uint8(s.phase), uint8(Lens.Phase.Open));
        assertEq(s.windowId, 1);
        assertEq(s.miners, 1);
        assertEq(s.beacon, BEACON);
        assertEq(s.proofDueAt, DUE);
        assertEq(s.proofDeadline, DUE + TIMEOUT);
        vm.warp(s.closesAt);
        _expectPhase(Lens.Phase.WaitingForProof);
        vm.warp(DUE);
        _expectPhase(Lens.Phase.ProofReady);
        vm.warp(DUE + TIMEOUT);
        _expectPhase(Lens.Phase.ProofReady);
        vm.warp(DUE + TIMEOUT + 1);
        _expectPhase(Lens.Phase.Expired);
    }

    function test_maintenanceBlocksEntryButExposesPendingProofAndRefund() public {
        mine.setPaused(true);
        Lens.RoundStatus memory idle = lens.roundStatus(mine);
        assertTrue(idle.paused);
        assertEq(idle.closesAt, 0);
        assertEq(uint8(idle.phase), uint8(Lens.Phase.Paused));
        mine.setPaused(false);
        mine.deployForRound(idle.windowId, new uint8[](1), 1e6);
        mine.setPaused(true);
        _expectPhase(Lens.Phase.Paused);
        vm.warp(DUE);
        _expectPhase(Lens.Phase.ProofReady);
        assertTrue(lens.roundStatus(mine).paused);
        vm.warp(DUE + TIMEOUT + 1);
        _expectPhase(Lens.Phase.Expired);
        mine.voidRound();
        _expectPhase(Lens.Phase.Paused);
    }

    function test_earlyBlockCloseAndBatchedRefund() public {
        _fundBatch(0);
        vm.roll(mine.endBlock());
        _expectPhase(Lens.Phase.WaitingForProof);
        vm.warp(DUE + TIMEOUT + 1);
        mine.voidRound();
        Lens.RoundStatus memory s = lens.roundStatus(mine);
        assertEq(uint8(s.phase), uint8(Lens.Phase.Refunding));
        assertEq(s.miners, 25);
        assertEq(s.settlementCursor, 24);
        mine.processSettlement();
        _expectPhase(Lens.Phase.Idle);
        assertEq(lens.roundStatus(mine).settlementCursor, 0);
        mine.deployForRound(2, new uint8[](1), 1e6);
        assertEq(lens.roundStatus(mine).settlementCursor, 0);
    }

    function test_winnerBatchRemainsBackedAndSettlingAfterProofDeadline() public {
        bytes memory proof =
            hex"8d2c8bbc37170dbacc5e280a21d4e195cff5f32a19fd6a58633fa4e4670478b5fb39bc13dd8f8c4372c5a76191198ac5";
        bytes32 seed = keccak256(abi.encode(sha256(proof), block.chainid, address(mine), uint256(1)));
        _fundBatch(uint8(uint256(keccak256(abi.encode(seed, mine.TILE_DOMAIN()))) % 25));
        vm.warp(DUE);
        mine.resolve(proof);
        assertEq(lens.roundStatus(mine).settlementCursor, 24);
        vm.warp(DUE + TIMEOUT + 1);
        mine.processSettlement();
        _expectPhase(Lens.Phase.Settling);
        assertEq(lens.roundStatus(mine).settlementCursor, 25);
        assertGt(mine.pendingSettlementGem(), 0);
        (Lens.Reserve memory u, Lens.Reserve memory g) = lens.reserves(mine);
        _checkReserve(u, 25e6, 25e6);
        _checkReserve(g, POOL, POOL);
        mine.processSettlement();
        _expectPhase(Lens.Phase.Idle);
        assertEq(mine.pendingSettlementGem(), 0);
    }

    function test_principalBurnAndUnsyncedSurplus() public {
        BurnPool burn = mine.burnPool();
        gem.approve(address(mine), 7 ether);
        mine.stake(7 ether);
        gem.approve(address(burn), 3 ether);
        burn.burn(3 ether);
        gem.transfer(address(mine), 1 ether);
        usdc.transfer(address(mine), 5);
        (Lens.Reserve memory u, Lens.Reserve memory g) = lens.reserves(mine);
        _checkReserve(u, 5, 0);
        _checkReserve(g, POOL + 8 ether, POOL + 7 ether);
        assertEq(mine.rewardPool(), POOL);
        mine.syncRewards();
        (, g) = lens.reserves(mine);
        _checkReserve(g, POOL + 8 ether, POOL + 8 ether);
    }

    function test_burnReserveCountsHeldStreamingAndUnclaimedFundsSeparately() public {
        BurnPool burn = mine.burnPool();
        uint8[] memory tiles = new uint8[](25);
        for (uint8 i; i < 25; i++) tiles[i] = i;
        mine.deployForRound(1, tiles, 25e6);
        vm.warp(DUE);
        mine.resolve(
            hex"8d2c8bbc37170dbacc5e280a21d4e195cff5f32a19fd6a58633fa4e4670478b5fb39bc13dd8f8c4372c5a76191198ac5"
        );
        (Lens.Reserve memory u,) = lens.reserves(mine);
        _checkReserve(u, 24_040_000, 24_040_000);
        _checkReserve(lens.burnReserve(burn), 960_000, 960_000);
        gem.approve(address(burn), 1 ether);
        burn.burn(1 ether);
        vm.warp(DUE + 12 hours);
        _checkReserve(lens.burnReserve(burn), 960_000, 960_000);
        burn.claim();
        _checkReserve(lens.burnReserve(burn), 480_000, 480_000);
        usdc.transfer(address(burn), 5);
        _checkReserve(lens.burnReserve(burn), 480_005, 480_000);
        deal(address(usdc), address(burn), 1);
        _checkReserve(lens.burnReserve(burn), 1, 480_000);
    }

    function test_prepaidBudgetIsSeparateAndShortfallsDoNotRevert() public {
        AutoMiner autoMiner = mine.autoMiner();
        usdc.approve(address(autoMiner), 3e6);
        autoMiner.start(1, new uint8[](1), 1e6, 3);
        (Lens.Reserve memory u,) = lens.reserves(mine);
        _checkReserve(u, 1e6, 1e6);
        _checkReserve(lens.autoReserve(autoMiner), 2e6, 2e6);
        // Simulate accounting mismatches in the local token fixtures.
        deal(address(usdc), address(autoMiner), 1e6);
        deal(address(usdc), address(mine), 0);
        deal(address(gem), address(mine), POOL - 1);
        Lens.Reserve memory g;
        (u, g) = lens.reserves(mine);
        _checkReserve(u, 0, 1e6);
        _checkReserve(g, POOL - 1, POOL);
        _checkReserve(lens.autoReserve(autoMiner), 1e6, 2e6);
    }

    function _fundBatch(uint8 tile) private {
        uint8[] memory tiles = new uint8[](1);
        tiles[0] = tile;
        for (uint256 i; i < 25; i++) {
            address player = address(uint160(0x1000 + i));
            usdc.transfer(player, 1e6);
            vm.startPrank(player);
            usdc.approve(address(mine), 1e6);
            mine.deployForRound(1, tiles, 1e6);
            vm.stopPrank();
        }
    }

    function _expectPhase(Lens.Phase expected) private view {
        assertEq(uint8(lens.roundStatus(mine).phase), uint8(expected));
    }

    function _checkReserve(Lens.Reserve memory r, uint256 balance, uint256 accounted) private pure {
        assertEq(r.balance, balance);
        assertEq(r.accounted, accounted);
        assertEq(r.surplus, balance > accounted ? balance - accounted : 0);
        assertEq(r.shortfall, balance < accounted ? accounted - balance : 0);
    }
}
