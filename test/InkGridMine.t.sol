// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {InkGridMine} from "../src/InkGridMine.sol";
import {InkGridToken} from "../src/token/InkGridToken.sol";
import {PrizeVault} from "../src/PrizeVault.sol";
import {MockHKT} from "../src/mocks/MockHKT.sol";
import {MockWIRED} from "../src/mocks/MockWIRED.sol";
import {MockSwapAdapter} from "../src/mocks/MockSwapAdapter.sol";

contract InkGridMineTest is Test {
    InkGridMine internal mine;
    InkGridToken internal token;
    MockHKT internal hkt;
    MockWIRED internal wired;
    MockSwapAdapter internal swap;
    PrizeVault internal vault;

    address internal keeper = address(0xBEEF);
    address internal admin = address(0xA11CE);
    address internal alice = address(0xA1);
    address internal bob = address(0xB0);
    address internal carol = address(0xC0);

    uint256 internal constant ROUND_BLOCKS = 10;
    uint256 internal constant TIMEOUT = 256;
    uint256 internal constant SUPPLY = 1_000_000 ether;
    uint256 internal constant REWARD_ALLOC = 600_000 ether;

    bytes32 internal secret = keccak256("round-secret");
    bytes32 internal jackpotSecret = keccak256("jackpot-secret");

    function setUp() public {
        token = new InkGridToken(SUPPLY, address(this));
        hkt = new MockHKT(10_000_000 ether, address(this));
        wired = new MockWIRED(1_000 ether, address(this));
        wired.setSkipNFT(true);
        swap = new MockSwapAdapter();
        vault = new PrizeVault(address(wired));

        mine = new InkGridMine(
            address(token),
            address(hkt),
            address(wired),
            address(vault),
            address(swap),
            admin,
            keeper,
            ROUND_BLOCKS,
            TIMEOUT,
            0
        );
        vault.setMine(address(mine));

        token.transfer(address(mine), REWARD_ALLOC);
        mine.syncRewards();
        token.transfer(address(swap), 200_000 ether);
        hkt.transfer(address(swap), 5_000_000 ether);
        vm.prank(address(swap));
        wired.setSkipNFT(true);
        wired.transfer(address(swap), 500 ether);

        swap.setRate(address(hkt), 1_000 ether);
        swap.setRate(address(wired), 10 ether);
        swap.setRate(address(token), 2_000 ether);

        vm.deal(alice, 100 ether);
        vm.deal(bob, 100 ether);
        vm.deal(carol, 100 ether);

        _commit(secret);
        vm.prank(keeper);
        mine.commitJackpot(keccak256(abi.encode(jackpotSecret)));
    }

    function test_refundsWinAndLoseTiles() public {
        uint8 win = _previewWinningTile(secret);
        uint8 lose = win == 0 ? 1 : 0;

        vm.prank(alice);
        mine.deploy{value: 1 ether}(_tiles(win));
        vm.prank(bob);
        mine.deploy{value: 1 ether}(_tiles(lose));
        _closeAndReveal(secret);

        assertEq(mine.ethClaimable(alice), 0.99 ether);
        assertEq(mine.ethClaimable(bob), 0.891 ether);

        uint256 aliceBefore = alice.balance;
        vm.prank(alice);
        mine.claimEth();
        assertEq(alice.balance, aliceBefore + 0.99 ether);
    }

    function test_feeSplitAccounting() public {
        uint8 win = _previewWinningTile(secret);
        uint8 lose = win == 0 ? 1 : 0;

        vm.prank(alice);
        mine.deploy{value: 1 ether}(_tiles(win));
        vm.prank(bob);
        mine.deploy{value: 1 ether}(_tiles(lose));
        _closeAndReveal(secret);

        assertEq(mine.adminFeesAccrued(), 0.02 ether);
        assertEq(mine.pendingHktEth(), 0.01 ether);
        assertEq(mine.pendingWiredEth(), 0.01 ether);
        assertEq(mine.pendingBuybackEth(), 0.079 ether);

        uint256 accounted = mine.ethClaimable(alice) + mine.ethClaimable(bob) + mine.adminFeesAccrued()
            + mine.pendingHktEth() + mine.pendingWiredEth() + mine.pendingBuybackEth();
        assertEq(accounted, 2 ether);
        assertEq(address(mine).balance, 2 ether);

        uint256 adminBefore = admin.balance;
        vm.prank(admin);
        mine.claimAdminFees();
        assertEq(admin.balance, adminBefore + 0.02 ether);
    }

    function test_deferredBuyDoesNotReduceRefunds() public {
        uint8 win = _previewWinningTile(secret);
        uint8 lose = win == 0 ? 1 : 0;

        vm.prank(alice);
        mine.deploy{value: 1 ether}(_tiles(win));
        vm.prank(bob);
        mine.deploy{value: 1 ether}(_tiles(lose));
        _closeAndReveal(secret);

        swap.setFailSwaps(true);
        mine.executeBuys();

        assertEq(mine.ethClaimable(alice), 0.99 ether);
        assertEq(mine.ethClaimable(bob), 0.891 ether);
        assertEq(mine.pendingHktEth(), 0.01 ether);
        assertEq(mine.pendingWiredEth(), 0.01 ether);
        assertEq(mine.pendingBuybackEth(), 0.079 ether);

        vm.prank(alice);
        mine.claimEth();
        vm.prank(bob);
        mine.claimEth();

        swap.setFailSwaps(false);
        mine.executeBuys();
        assertEq(mine.pendingHktEth(), 0);
        assertEq(mine.hktClaimable(alice) + mine.hktClaimable(bob), 10 ether);
    }

    function test_emissionPaysWinningTileFromReservedPool() public {
        uint256 poolBefore = mine.rewardPool();
        uint256 expectedReward = poolBefore / 60_000;
        uint256 expectedMotherlodeAdd = expectedReward / 5;

        uint8 win = _previewWinningTile(secret);
        vm.prank(alice);
        mine.deploy{value: 1 ether}(_tiles(win));
        _closeAndReveal(secret);

        bool hit = mine.motherlodeHitOf(1);
        uint256 expectedUnrefined = expectedReward + (hit ? (mine.motherlodePot() + expectedMotherlodeAdd) : 0);
        if (hit) {
            expectedUnrefined = expectedReward + expectedMotherlodeAdd;
        }
        assertEq(mine.unrefinedOf(alice), expectedUnrefined);
        assertEq(mine.motherlodePot(), hit ? 0 : expectedMotherlodeAdd);
        assertEq(mine.rewardPool(), poolBefore - expectedReward - expectedMotherlodeAdd);
        assertEq(token.balanceOf(address(mine)), poolBefore);
    }

    function test_splitTilePaysProRata() public {
        bytes32 splitSecret = _grindSecret(secret, true, false, false);
        _commit(splitSecret);
        uint8 win = _previewWinningTile(splitSecret);
        assertFalse(_predictedSolo(win));

        vm.prank(alice);
        mine.deploy{value: 1 ether}(_tiles(win));
        vm.prank(bob);
        mine.deploy{value: 3 ether}(_tiles(win));
        _closeAndReveal(splitSecret);

        uint256 aliceU = mine.unrefinedOf(alice);
        uint256 bobU = mine.unrefinedOf(bob);
        assertGt(aliceU, 0);
        assertEq(aliceU + bobU, _totalUnrefinedNow());
        assertApproxEqAbs(bobU, aliceU * 3, 3);
        assertFalse(mine.isSoloTile(1, win));
    }

    function test_soloTilePaysOneMiner() public {
        bytes32 soloSecret = _grindSecret(secret, false, true, false);
        _commit(soloSecret);
        uint8 win = _previewWinningTile(soloSecret);
        assertTrue(_predictedSolo(win));

        vm.prank(alice);
        mine.deploy{value: 1 ether}(_tiles(win));
        vm.prank(bob);
        mine.deploy{value: 3 ether}(_tiles(win));
        _closeAndReveal(soloSecret);

        address winner = mine.soloWinnerOf(1);
        assertTrue(winner == alice || winner == bob);
        address loser = winner == alice ? bob : alice;
        assertEq(mine.unrefinedOf(winner), _totalUnrefinedNow());
        assertEq(mine.unrefinedOf(loser), 0);
        assertEq(mine.ethClaimable(alice), 0.99 ether);
        assertEq(mine.ethClaimable(bob), 2.97 ether);
        assertTrue(mine.isSoloTile(1, win));
    }

    function test_soloSplitLayoutVisibleBeforeDeploy() public {
        vm.prank(alice);
        mine.deploy{value: 1 ether}(_tiles(0));
        uint256 mask = mine.currentSoloMask();
        uint256 soloCount;
        for (uint8 i = 0; i < 25; i++) {
            if ((mask & (1 << i)) != 0) soloCount++;
            assertEq(mine.isSoloTile(1, i), (mask & (1 << i)) != 0);
        }
        assertEq(soloCount, 10);
        assertEq(mask, _predictSoloMask(1));
    }

    function test_motherlodeHitPaysPot() public {
        bytes32 hitSecret = _grindSecret(secret, false, false, true);
        _commit(hitSecret);

        uint256 poolBefore = mine.rewardPool();
        uint256 roundReward = poolBefore / 60_000;
        uint256 add = roundReward / 5;

        uint8 win = _previewWinningTile(hitSecret);
        vm.prank(alice);
        mine.deploy{value: 1 ether}(_tiles(win));
        _closeAndReveal(hitSecret);

        assertTrue(mine.motherlodeHitOf(1));
        assertEq(mine.motherlodePot(), 0);
        assertEq(mine.unrefinedOf(alice), roundReward + add);
    }

    function test_motherlodeMissAccumulates() public {
        bytes32 missSecret = _grindSecret(secret, false, false, false);
        _commit(missSecret);

        uint256 poolBefore = mine.rewardPool();
        uint256 roundReward = poolBefore / 60_000;
        uint256 add = roundReward / 5;

        uint8 win = _previewWinningTile(missSecret);
        vm.prank(alice);
        mine.deploy{value: 1 ether}(_tiles(win));
        _closeAndReveal(missSecret);

        assertFalse(mine.motherlodeHitOf(1));
        assertEq(mine.motherlodePot(), add);
        assertEq(mine.unrefinedOf(alice), roundReward);
    }

    function test_refiningFeeRedistributed() public {
        bytes32 splitSecret = _grindSecret(secret, true, false, false);
        _commit(splitSecret);
        uint8 win = _previewWinningTile(splitSecret);

        vm.prank(alice);
        mine.deploy{value: 1 ether}(_tiles(win));
        vm.prank(bob);
        mine.deploy{value: 1 ether}(_tiles(win));
        _closeAndReveal(splitSecret);

        uint256 aliceU = mine.unrefinedOf(alice);
        uint256 bobBefore = mine.unrefinedOf(bob);
        uint256 fee = aliceU / 10;
        vm.prank(alice);
        mine.claimTokens();
        assertEq(token.balanceOf(alice), aliceU - fee);
        assertApproxEqAbs(mine.unrefinedOf(bob), bobBefore + fee, 3);
    }

    function test_commitRevealRejectsWrongSecretAndEarlyReveal() public {
        vm.prank(alice);
        mine.deploy{value: 1 ether}(_tiles(0));

        vm.prank(keeper);
        vm.expectRevert(InkGridMine.RevealTooEarly.selector);
        mine.reveal(secret);

        vm.roll(mine.endBlock() + 1);
        vm.prank(keeper);
        vm.expectRevert(InkGridMine.BadSecret.selector);
        mine.reveal(keccak256("nope"));

        vm.prank(alice);
        vm.expectRevert(InkGridMine.NotKeeper.selector);
        mine.reveal(secret);

        vm.prank(keeper);
        mine.reveal(secret);
        assertTrue(mine.roundSettled(1));
        uint8 tile = mine.winningTileOf(1);
        bytes32 futureHash = blockhash(mine.endBlock());
        uint8 expected = uint8(uint256(keccak256(abi.encode(secret, futureHash, mine.TILE_DOMAIN()))) % 25);
        assertEq(tile, expected);
    }

    function test_timeoutVoidsAndRefundsInFull() public {
        vm.prank(alice);
        mine.deploy{value: 1 ether}(_tiles(3));
        vm.prank(bob);
        mine.deploy{value: 2 ether}(_tiles(4));

        uint256 poolBefore = mine.rewardPool();
        vm.roll(mine.endBlock() + TIMEOUT + 1);

        vm.prank(keeper);
        vm.expectRevert(InkGridMine.RevealTooLate.selector);
        mine.reveal(secret);

        mine.voidRound();
        assertTrue(mine.roundVoided(1));
        assertEq(mine.ethClaimable(alice), 1 ether);
        assertEq(mine.ethClaimable(bob), 2 ether);
        assertEq(mine.rewardPool(), poolBefore);
        assertEq(mine.unrefinedOf(alice), 0);
        assertEq(mine.adminFeesAccrued(), 0);
    }

    function test_hktRewardAccounting() public {
        uint8 win = _previewWinningTile(secret);
        uint8 lose = win == 0 ? 1 : 0;
        vm.prank(alice);
        mine.deploy{value: 1 ether}(_tiles(win));
        vm.prank(bob);
        mine.deploy{value: 1 ether}(_tiles(lose));
        _closeAndReveal(secret);

        assertEq(mine.pendingHktEth(), 0.01 ether);
        mine.executeBuys();
        assertEq(mine.hktClaimable(alice) + mine.hktClaimable(bob), 10 ether);

        if (mine.isSoloTile(1, win)) {
            address winner = mine.soloWinnerOf(1);
            assertEq(mine.hktClaimable(winner), 10 ether);
        } else {
            assertEq(mine.hktClaimable(alice), 10 ether);
            assertEq(mine.hktClaimable(bob), 0);
        }
    }

    function test_wiredJackpotFillAndDraw() public {
        uint8 win = _previewWinningTile(secret);
        uint8 lose = win == 0 ? 1 : 0;
        vm.prank(alice);
        mine.deploy{value: 1 ether}(_tiles(win));
        vm.prank(bob);
        mine.deploy{value: 10 ether}(_tiles(lose));
        _closeAndReveal(secret);
        mine.executeBuys();

        assertGe(vault.wiredBalance(), 1 ether);
        assertTrue(mine.jackpotDrawOpen());
        assertTrue(wired.getSkipNFT(address(vault)));

        vm.roll(mine.jackpotDrawBlock() + 1);
        vm.prank(keeper);
        mine.revealJackpot(jackpotSecret);

        address winner = mine.lastJackpotWinner();
        assertTrue(winner == alice || winner == bob);
        assertEq(wired.balanceOf(winner), 1 ether);
        assertEq(mine.lastJackpotPaid(), 1 ether);
        assertLt(vault.wiredBalance(), 1 ether);
    }

    function test_ticketWeightPrefersFewerTilesAndStreak() public {
        uint8 win = _previewWinningTile(secret);
        uint8 lose = win == 0 ? 1 : 0;

        vm.prank(alice);
        mine.deploy{value: 1 ether}(_tiles(lose));

        uint8[] memory many = new uint8[](5);
        uint8 filled;
        for (uint8 i = 0; i < 25 && filled < 5; i++) {
            if (i == lose) continue;
            many[filled] = i;
            filled++;
        }
        vm.prank(bob);
        mine.deploy{value: 1 ether}(many);
        _closeAndReveal(secret);

        uint256 aliceW = mine.ticketWeight(1, alice);
        uint256 bobW = mine.ticketWeight(1, bob);
        assertEq(aliceW, 1 ether * 1 + (1 ether * 25) / 1);
        assertEq(bobW, 1 ether * 1 + (1 ether * 25) / 5);
        assertGt(aliceW, bobW);
        assertEq(mine.streakOf(alice), 1);
        win;
    }

    function test_streakSkipTwoRoundsKeepsAndResets() public {
        _play(alice, secret);
        assertEq(mine.streakOf(alice), 1);

        _commit(keccak256("r2"));
        _play(bob, keccak256("r2"));
        _commit(keccak256("r3"));
        _play(bob, keccak256("r3"));

        _commit(keccak256("r4"));
        _play(alice, keccak256("r4"));
        assertEq(mine.streakOf(alice), 2);

        _commit(keccak256("r5"));
        _play(bob, keccak256("r5"));
        _commit(keccak256("r6"));
        _play(bob, keccak256("r6"));
        _commit(keccak256("r7"));
        _play(bob, keccak256("r7"));
        _commit(keccak256("r8"));
        _play(alice, keccak256("r8"));
        assertEq(mine.streakOf(alice), 1);
    }

    function test_ownerCannotPullUserFundsOrPool() public {
        vm.prank(alice);
        mine.deploy{value: 1 ether}(_tiles(0));
        uint256 pool = mine.rewardPool();
        uint256 mineEth = address(mine).balance;
        uint256 mineTokens = token.balanceOf(address(mine));

        vm.expectRevert(InkGridMine.NotAdmin.selector);
        mine.claimAdminFees();

        vm.prank(keeper);
        vm.expectRevert(InkGridMine.NotAdmin.selector);
        mine.claimAdminFees();

        assertEq(mine.rewardPool(), pool);
        assertEq(address(mine).balance, mineEth);
        assertEq(token.balanceOf(address(mine)), mineTokens);
    }

    function test_oneDeploySameAmountOnEachTile() public {
        uint8[] memory tiles = new uint8[](3);
        tiles[0] = 1;
        tiles[1] = 2;
        tiles[2] = 3;
        vm.prank(alice);
        mine.deploy{value: 0.3 ether}(tiles);
        assertEq(mine.minerTileDeploy(1, alice, 1), 0.1 ether);
        assertEq(mine.minerTileDeploy(1, alice, 2), 0.1 ether);
        assertEq(mine.minerTileDeploy(1, alice, 3), 0.1 ether);
        assertEq(mine.minerTilesCovered(1, alice), 3);
    }

    function test_wiredVaultSkipAvoidsSyncLimit() public {
        wired.transfer(address(vault), 100 ether);
        assertEq(vault.wiredBalance(), 100 ether);
        assertEq(wired.nftBalance(address(vault)), 0);
        assertTrue(wired.getSkipNFT(address(vault)));
    }

    function test_gameTokenHasNoMintSurface() public {
        (bool ok,) = address(token).call(abi.encodeWithSignature("mint(address,uint256)", alice, 1));
        assertFalse(ok);
        assertEq(token.totalSupply(), SUPPLY);
    }

    // -------------------------------------------------------------------------
    // Helpers
    // -------------------------------------------------------------------------

    function _commit(bytes32 s) internal {
        vm.prank(keeper);
        mine.commit(keccak256(abi.encode(s)));
    }

    function _tiles(uint8 tile) internal pure returns (uint8[] memory tiles) {
        tiles = new uint8[](1);
        tiles[0] = tile;
    }

    function _closeAndReveal(bytes32 s) internal {
        vm.roll(mine.endBlock() + 1);
        vm.prank(keeper);
        mine.reveal(s);
    }

    function _play(address miner, bytes32 s) internal {
        vm.prank(miner);
        mine.deploy{value: 0.1 ether}(_tiles(0));
        _closeAndReveal(s);
    }

    function _predictedEnd() internal view returns (uint256) {
        if (mine.roundOpen()) return mine.endBlock();
        return vm.getBlockNumber() + mine.roundBlocks();
    }

    function _futureHash(uint256 end) internal returns (bytes32 hash) {
        uint256 current = vm.getBlockNumber();
        vm.roll(end + 1);
        hash = blockhash(end);
        vm.roll(current);
    }

    function _previewWinningTile(bytes32 s) internal returns (uint8) {
        bytes32 futureHash = _futureHash(_predictedEnd());
        return uint8(uint256(keccak256(abi.encode(s, futureHash, mine.TILE_DOMAIN()))) % 25);
    }

    function _previewMotherlode(bytes32 s) internal returns (bool) {
        bytes32 futureHash = _futureHash(_predictedEnd());
        return uint256(keccak256(abi.encode(s, futureHash, mine.MOTHERLODE_DOMAIN()))) % 500 == 0;
    }

    function _grindSecret(bytes32 start, bool wantSplitWin, bool wantSoloWin, bool wantMotherlode)
        internal
        returns (bytes32)
    {
        for (uint256 i = 0; i < 20_000; i++) {
            bytes32 candidate = i == 0 ? start : keccak256(abi.encode(start, i));
            uint8 win = _previewWinningTile(candidate);
            bool solo = _predictedSolo(win);
            bool hit = _previewMotherlode(candidate);
            if (wantSplitWin && solo) continue;
            if (wantSoloWin && !solo) continue;
            if (wantMotherlode && !hit) continue;
            if (!wantMotherlode && hit && !wantSplitWin && !wantSoloWin) continue;
            return candidate;
        }
        revert("grind failed");
    }

    function _predictedSolo(uint8 tile) internal view returns (bool) {
        uint256 id = mine.roundOpen() ? mine.roundId() : mine.roundId() + 1;
        return (_predictSoloMask(id) & (1 << tile)) != 0;
    }

    function _predictSoloMask(uint256 id) internal view returns (uint256) {
        uint8[25] memory idx;
        for (uint8 i = 0; i < 25; i++) {
            idx[i] = i;
        }
        uint256 seed = uint256(
            keccak256(
                abi.encode(block.prevrandao, blockhash(vm.getBlockNumber() - 1), id, mine.SOLO_LAYOUT_DOMAIN())
            )
        );
        for (uint256 i = 24; i > 0; i--) {
            seed = uint256(keccak256(abi.encode(seed, i)));
            uint256 j = seed % (i + 1);
            (idx[i], idx[j]) = (idx[j], idx[i]);
        }
        uint256 mask;
        for (uint256 k = 0; k < 10; k++) {
            mask |= (1 << idx[k]);
        }
        return mask;
    }

    function _totalUnrefinedNow() internal view returns (uint256) {
        return mine.unrefinedOf(alice) + mine.unrefinedOf(bob) + mine.unrefinedOf(carol);
    }
}
