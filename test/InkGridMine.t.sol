// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {StdStorage, stdStorage} from "forge-std/StdStorage.sol";
import {BurnPool} from "../src/BurnPool.sol";
import {AutoMiner} from "../src/AutoMiner.sol";
import {InkGridMine} from "../src/InkGridMine.sol";
import {InkGridToken} from "../src/token/InkGridToken.sol";
import {ERC20Fixed} from "../src/token/ERC20Fixed.sol";
import {PrizeVault} from "../src/PrizeVault.sol";
import {MockHKT} from "../src/mocks/MockHKT.sol";
import {MockQUOTRON} from "../src/mocks/MockQUOTRON.sol";
import {MockUSDC} from "../src/mocks/MockUSDC.sol";
import {MockSwapAdapter} from "../src/mocks/MockSwapAdapter.sol";
import {InkGridConfig} from "../src/InkGridConfig.sol";

// Test-only accounting harness. No helper entrypoints are part of the production ABI.
contract MineHarness is InkGridMine {
    constructor(
        address t,
        address h,
        address q,
        address u,
        address v,
        address a,
        address p,
        address k,
        uint256 r,
        uint256 timeout,
        uint256 minimum
    ) InkGridMine(t, h, q, u, v, a, p, k, r, timeout, minimum) {}

    function settleAccounting(uint8 tile, bool hit) external {
        _settle(tile, hit);
    }

    function creditForTest(address account, uint256 amount) external {
        rewardPool -= amount;
        _addUnrefined(account, amount);
    }

    function seedStreamForTest(uint256 amount) external {
        totalUsdcLiabilities += amount;
        _startStakeStream(amount);
    }
}

contract DishonestAdapter {
    uint256 public mode;

    function setMode(uint256 value) external {
        mode = value;
    }

    function drain(MockUSDC u, address from, uint256 amount) external {
        u.transferFrom(from, address(this), amount);
    }

    function swapExactTokensForTokens(address tokenIn, uint256 amount, address, uint256, address)
        external
        returns (uint256)
    {
        if (mode == 1) MockUSDC(tokenIn).transferFrom(msg.sender, address(this), amount + 1);
        else if (mode == 2) MockUSDC(tokenIn).transferFrom(msg.sender, address(this), amount);
        return type(uint128).max;
    }
}

contract InkGridMineTest is Test {
    using stdStorage for StdStorage;

    InkGridMine internal mine;
    BurnPool internal burnPool;
    InkGridToken internal token;
    MockHKT internal hkt;
    MockQUOTRON internal quotron;
    MockUSDC internal usdc;
    MockSwapAdapter internal swap;
    PrizeVault internal vault;

    address internal keeper = address(0xBEEF);
    address internal admin = address(0xA11CE);
    address internal alice = address(0xA1);
    address internal bob = address(0xB0);
    address internal carol = address(0xC0);

    uint256 internal constant ROUND_BLOCKS = 10;
    uint256 internal constant TIMEOUT = 256;
    uint256 internal constant SUPPLY = InkGridConfig.GEM_TOTAL_SUPPLY;
    uint256 internal constant REWARD_ALLOC = InkGridConfig.GAME_MINING_RESERVE;
    uint256 internal constant USDC = InkGridConfig.USDC_UNIT;

    bytes32 internal secret = keccak256("round-secret");
    bytes32 internal jackpotSecret = keccak256("jackpot-secret");

    function setUp() public {
        vm.warp(1692803367 + (20791007 - 1) * 3 - ROUND_BLOCKS - 9);
        token = new InkGridToken(SUPPLY, address(this));
        hkt = new MockHKT(10_000_000 ether, address(this));
        quotron = new MockQUOTRON(1_000 ether, address(this));
        usdc = new MockUSDC(10_000_000 * USDC, address(this));
        swap = new MockSwapAdapter();
        vault = new PrizeVault(address(quotron));

        mine = new MineHarness(
            address(token),
            address(hkt),
            address(quotron),
            address(usdc),
            address(vault),
            address(swap),
            admin,
            keeper,
            ROUND_BLOCKS,
            TIMEOUT,
            0
        );
        vault.setMine(address(mine));
        burnPool = mine.burnPool();

        token.transfer(address(mine), REWARD_ALLOC);
        mine.syncRewards();
        token.transfer(alice, 1_000 ether);
        token.transfer(bob, 1_000 ether);
        token.transfer(carol, 1_000 ether);
        token.transfer(address(swap), 97_000 ether);
        hkt.transfer(address(swap), 5_000_000 ether);
        quotron.transfer(address(swap), 500 ether);

        swap.setRate(address(hkt), 1_000 ether);
        swap.setRate(address(quotron), 10 ether);
        swap.setRate(address(token), 2_000 ether);

        usdc.transfer(alice, 1_000 * USDC);
        usdc.transfer(bob, 1_000 * USDC);
        usdc.transfer(carol, 1_000 * USDC);
        vm.prank(alice);
        usdc.approve(address(mine), type(uint256).max);
        vm.prank(bob);
        usdc.approve(address(mine), type(uint256).max);
        vm.prank(carol);
        usdc.approve(address(mine), type(uint256).max);
        vm.prank(alice);
        token.approve(address(mine), type(uint256).max);
        vm.prank(bob);
        token.approve(address(mine), type(uint256).max);
        vm.prank(carol);
        token.approve(address(mine), type(uint256).max);

        vm.startPrank(keeper);
        mine.setSwapBounds(address(hkt), 1_000 ether, vm.getBlockTimestamp() + 30 minutes);
        mine.setSwapBounds(address(quotron), 10 ether, vm.getBlockTimestamp() + 30 minutes);
        mine.setSwapBounds(address(token), 2_000 ether, vm.getBlockTimestamp() + 30 minutes);
        vm.stopPrank();
    }

    function test_refundsWinAndLoseTiles() public {
        uint8 win = _previewWinningTile(secret);
        uint8 lose = win == 0 ? 1 : 0;

        vm.prank(alice);
        mine.deployForRound(0, _tiles(win), 1 * USDC);
        vm.prank(bob);
        mine.deployForRound(0, _tiles(lose), 1 * USDC);
        _closeAndReveal(secret);

        assertEq(mine.usdcClaimable(alice), 99 * USDC / 100);
        assertEq(mine.usdcClaimable(bob), 88 * USDC / 100);

        uint256 aliceBefore = usdc.balanceOf(alice);
        vm.prank(alice);
        mine.claimUsdc();
        assertEq(usdc.balanceOf(alice), aliceBefore + 99 * USDC / 100);
    }

    function test_feeSplitAccounting() public {
        uint8 win = _previewWinningTile(secret);
        uint8 lose = win == 0 ? 1 : 0;

        vm.prank(alice);
        mine.deployForRound(0, _tiles(win), 1 * USDC);
        vm.prank(bob);
        mine.deployForRound(0, _tiles(lose), 1 * USDC);
        _closeAndReveal(secret);

        assertEq(mine.protocolFeesAccrued(), 2 * USDC / 100);
        assertEq(mine.pendingHktUsdc(), 1 * USDC / 100);
        assertEq(mine.pendingQuotronUsdc(), 1 * USDC / 100);
        assertEq(mine.pendingBuybackUsdc(), 4 * USDC / 100);
        assertEq(burnPool.totalFundedUsdc(), 4 * USDC / 100);
        assertEq(mine.pendingMotherlodeHktUsdc(), 5 * USDC / 1000);
        assertEq(mine.stakingHoldUsdc(), 5 * USDC / 1000);

        uint256 accounted = mine.usdcClaimable(alice) + mine.usdcClaimable(bob) + mine.protocolFeesAccrued()
            + mine.pendingHktUsdc() + mine.pendingQuotronUsdc() + mine.pendingBuybackUsdc()
            + mine.pendingMotherlodeHktUsdc() + mine.stakingHoldUsdc();
        assertEq(accounted + burnPool.totalFundedUsdc(), 2 * USDC);
        assertEq(usdc.balanceOf(address(mine)), accounted);
        assertEq(mine.totalUsdcLiabilities(), accounted);
        assertEq(usdc.balanceOf(address(burnPool)), 40_000);
        assertEq(usdc.allowance(address(mine), address(burnPool)), 0);

        uint256 adminBefore = usdc.balanceOf(admin);
        vm.prank(admin);
        mine.claimProtocolFees();
        assertEq(usdc.balanceOf(admin), adminBefore + 2 * USDC / 100);
    }

    function test_losingRefundStaysExactly88PercentAndUnstakedSliceIsHeld() public {
        uint8 win = _previewWinningTile(secret);
        uint8 lose = win == 0 ? 1 : 0;

        vm.prank(alice);
        mine.deployForRound(0, _tiles(win), 10 * USDC);
        vm.prank(bob);
        mine.deployForRound(0, _tiles(lose), 10 * USDC);
        _closeAndReveal(secret);

        assertEq(mine.usdcClaimable(bob), 88 * USDC / 10);
        assertEq(mine.stakingHoldUsdc(), 5 * USDC / 100);
        assertEq(mine.protocolFeesAccrued(), 20 * USDC / 100);

        vm.prank(admin);
        mine.claimProtocolFees();
        vm.prank(alice);
        mine.claimUsdc();
        vm.prank(bob);
        mine.claimUsdc();
        mine.executeBuys();

        assertEq(mine.stakingHoldUsdc(), 5 * USDC / 100);
        assertEq(usdc.balanceOf(address(mine)), 5 * USDC / 100);
        assertEq(mine.pendingHktUsdc(), 0);
        assertEq(mine.pendingBuybackUsdc(), 0);
    }

    function test_deferredBuyDoesNotReduceRefunds() public {
        uint8 win = _previewWinningTile(secret);
        uint8 lose = win == 0 ? 1 : 0;

        vm.prank(alice);
        mine.deployForRound(0, _tiles(win), 1 * USDC);
        vm.prank(bob);
        mine.deployForRound(0, _tiles(lose), 1 * USDC);
        _closeAndReveal(secret);

        swap.setFailSwaps(true);
        mine.executeBuys();

        assertEq(mine.usdcClaimable(alice), 99 * USDC / 100);
        assertEq(mine.usdcClaimable(bob), 88 * USDC / 100);
        assertEq(mine.pendingHktUsdc(), 1 * USDC / 100);
        assertEq(mine.pendingQuotronUsdc(), 1 * USDC / 100);
        assertEq(mine.pendingBuybackUsdc(), 4 * USDC / 100);
        assertEq(burnPool.totalFundedUsdc(), 4 * USDC / 100);
        assertEq(mine.pendingMotherlodeHktUsdc(), 5 * USDC / 1000);

        vm.prank(alice);
        mine.claimUsdc();
        vm.prank(bob);
        mine.claimUsdc();

        swap.setFailSwaps(false);
        mine.executeBuys();
        assertEq(mine.pendingHktUsdc(), 0);
        assertEq(mine.hktClaimable(alice) + mine.hktClaimable(bob), 10 ether);
        assertEq(mine.motherlodeHktPot(), 5 ether);
    }

    function test_usdcAccountingHoldsThroughClaimsAndBuys() public {
        uint8 win = _previewWinningTile(secret);
        uint8 lose = win == 0 ? 1 : 0;

        vm.prank(alice);
        mine.deployForRound(0, _tiles(win), 2 * USDC);
        vm.prank(bob);
        mine.deployForRound(0, _tiles(lose), 4 * USDC);

        assertEq(usdc.balanceOf(address(mine)), 6 * USDC);
        assertEq(mine.totalUsdcLiabilities(), 6 * USDC);

        _closeAndReveal(secret);
        assertEq(usdc.balanceOf(address(mine)), mine.totalUsdcLiabilities());

        vm.prank(alice);
        mine.claimUsdc();
        vm.prank(bob);
        mine.claimUsdc();
        vm.prank(admin);
        mine.claimProtocolFees();
        mine.executeBuys();

        assertEq(usdc.balanceOf(address(mine)), mine.stakingHoldUsdc());
        assertEq(mine.totalUsdcLiabilities(), mine.stakingHoldUsdc());
        assertEq(mine.stakingHoldUsdc(), 2 * USDC / 100);
    }

    function test_emissionPaysWinningTileFromReservedPool() public {
        uint256 poolBefore = mine.rewardPool();
        (uint256 total, uint256 minerShare, uint256 motherlodeAdd) = mine.currentRoundEmission();
        assertEq(total, 1.2 ether);
        assertEq(minerShare, 1 ether);
        assertEq(motherlodeAdd, 0.2 ether);

        uint8 win = _previewWinningTile(secret);
        vm.prank(alice);
        mine.deployForRound(0, _tiles(win), 1 * USDC);
        _closeAndReveal(secret);

        bool hit = mine.motherlodeHitOf(1);
        uint256 potAfterAdd = motherlodeAdd;
        uint256 expectedUnrefined = minerShare;
        if (hit) {
            expectedUnrefined += (potAfterAdd * 8_000) / 10_000;
        }
        assertEq(mine.unrefinedOf(alice), expectedUnrefined);
        assertEq(mine.motherlodePot(), hit ? potAfterAdd - (potAfterAdd * 8_000) / 10_000 : potAfterAdd);
        assertEq(mine.rewardPool(), poolBefore - minerShare - motherlodeAdd);
        assertEq(mine.gemReleased(), minerShare + motherlodeAdd);
        assertEq(token.balanceOf(address(mine)), poolBefore);
    }

    function test_emissionTrancheSchedule() public view {
        assertEq(mine.emissionRateAt(0), 1.2 ether);
        assertEq(mine.emissionRateAt(InkGridConfig.EMISSION_T1_END - 1), 1.2 ether);
        assertEq(mine.emissionRateAt(InkGridConfig.EMISSION_T1_END), 0.9 ether);
        assertEq(mine.emissionRateAt(InkGridConfig.EMISSION_T2_END), 0.675 ether);
        assertEq(mine.emissionRateAt(InkGridConfig.EMISSION_T3_END), 0.50625 ether);
        assertEq(mine.emissionRateAt(InkGridConfig.EMISSION_T4_END), 0.3796875 ether);
        assertEq(mine.emissionRateAt(InkGridConfig.EMISSION_T5_END), 0.284765625 ether);
        assertEq(mine.emissionRateAt(InkGridConfig.EMISSION_T6_END), 0.21357421875 ether);
        assertEq(mine.emissionRateAt(InkGridConfig.EMISSION_T7_END), 0.1601806640625 ether);
        assertEq(mine.emissionRateAt(InkGridConfig.EMISSION_T8_END), 0.12 ether);
        assertEq(mine.emissionRateAt(InkGridConfig.GAME_MINING_RESERVE), 0.12 ether);

        assertEq(InkGridConfig.EMISSION_T1_ROUNDS, 105_000);
        assertEq((InkGridConfig.EMISSION_T1_RATE * 5) / 6, 1 ether);
        assertEq(InkGridConfig.EMISSION_T1_RATE - 1 ether, 0.2 ether);
        assertEq(InkGridConfig.GEM_TOTAL_SUPPLY, 1_000_000 ether);
        assertEq(InkGridConfig.GAME_MINING_RESERVE, 900_000 ether);
    }

    function test_secondTrancheKeepsMinerMotherlodeSplit() public {
        stdstore.target(address(mine)).sig("gemReleased()").checked_write(InkGridConfig.EMISSION_T1_END);
        assertEq(mine.currentEmissionRate(), 0.9 ether);

        uint8 win = _previewWinningTile(secret);
        vm.prank(alice);
        mine.deployForRound(0, _tiles(win), 1 * USDC);
        uint256 poolBefore = mine.rewardPool();
        _closeAndReveal(secret);

        bool hit = mine.motherlodeHitOf(1);
        uint256 minerShare = 0.75 ether;
        uint256 motherlodeAdd = 0.15 ether;
        uint256 expected = minerShare;
        if (hit) expected += (motherlodeAdd * 8_000) / 10_000;
        assertEq(mine.unrefinedOf(alice), expected);
        assertEq(mine.rewardPool(), poolBefore - minerShare - motherlodeAdd);
        assertEq(mine.gemReleased(), InkGridConfig.EMISSION_T1_END + minerShare + motherlodeAdd);
    }

    function test_emptyWinningTileKeepsMinerEmissionInPool() public {
        uint8 win = _previewWinningTile(secret);
        uint8 lose = win == 0 ? 1 : 0;
        uint256 poolBefore = mine.rewardPool();

        vm.prank(alice);
        mine.deployForRound(0, _tiles(lose), 1 * USDC);
        _closeAndReveal(secret);

        assertEq(mine.unrefinedOf(alice), 0);
        assertEq(mine.motherlodePot(), 0.2 ether);
        assertEq(mine.rewardPool(), poolBefore - 0.2 ether);
        assertEq(mine.gemReleased(), 0.2 ether);
        assertEq(mine.carriedHktUsdc(), 1 * USDC / 100);
    }

    function test_winningTilePaysProRata() public {
        uint8 win = _previewWinningTile(secret);

        vm.prank(alice);
        mine.deployForRound(0, _tiles(win), 1 * USDC);
        vm.prank(bob);
        mine.deployForRound(0, _tiles(win), 3 * USDC);
        _closeAndReveal(secret);

        uint256 aliceU = mine.unrefinedOf(alice);
        uint256 bobU = mine.unrefinedOf(bob);
        assertGt(aliceU, 0);
        assertGt(bobU, 0);
        assertEq(aliceU + bobU, _totalUnrefinedNow());
        assertApproxEqAbs(bobU, aliceU * 3, 3);
        assertEq(mine.usdcClaimable(alice), 99 * USDC / 100);
        assertEq(mine.usdcClaimable(bob), 297 * USDC / 100);
    }

    function test_motherlodePaysWinningTileProRata() public {
        bytes32 hitSecret = keccak256("fixture-hit");
        uint8 win = _previewWinningTile(hitSecret);

        vm.prank(alice);
        mine.deployForRound(0, _tiles(win), 1 * USDC);
        vm.prank(bob);
        mine.deployForRound(0, _tiles(win), 1 * USDC);
        MineHarness(payable(address(mine))).settleAccounting(win, true);

        assertTrue(mine.motherlodeHitOf(1));
        uint256 aliceU = mine.unrefinedOf(alice);
        uint256 bobU = mine.unrefinedOf(bob);
        assertGt(aliceU, 0);
        assertApproxEqAbs(aliceU, bobU, 3);
        assertEq(aliceU + bobU, _totalUnrefinedNow());
    }

    function test_motherlodeHitPaysEightyPercentAndKeepsSeed() public {
        bytes32 missSecret = keccak256("fixture-miss");
        uint8 win = _previewWinningTile(missSecret);
        vm.prank(alice);
        mine.deployForRound(0, _tiles(win), 1 * USDC);
        MineHarness(payable(address(mine))).settleAccounting(win, false);
        assertEq(mine.motherlodePot(), 0.2 ether);

        bytes32 hitSecret = keccak256("fixture-hit");
        win = _previewWinningTile(hitSecret);
        vm.prank(alice);
        mine.deployForRound(0, _tiles(win), 1 * USDC);
        uint256 unrefinedBefore = mine.unrefinedOf(alice);
        MineHarness(payable(address(mine))).settleAccounting(win, true);

        assertTrue(mine.motherlodeHitOf(2));
        uint256 potBeforePayout = 0.4 ether;
        uint256 paid = (potBeforePayout * 8_000) / 10_000;
        assertEq(mine.motherlodePot(), potBeforePayout - paid);
        assertEq(mine.unrefinedOf(alice), unrefinedBefore + 1 ether + paid);
    }

    function test_motherlodeHktPaysEightyPercentAndKeepsSeed() public {
        uint8 win = _previewWinningTile(secret);
        uint8 lose = win == 0 ? 1 : 0;

        bytes32 missSecret = keccak256("fixture-miss");
        win = _previewWinningTile(missSecret);
        lose = win == 0 ? 1 : 0;
        vm.prank(alice);
        mine.deployForRound(0, _tiles(win), 1 * USDC);
        vm.prank(bob);
        mine.deployForRound(0, _tiles(lose), 10 * USDC);
        MineHarness(payable(address(mine))).settleAccounting(win, false);
        mine.executeBuys();
        assertEq(mine.motherlodeHktPot(), 50 ether);

        bytes32 hitSecret = keccak256("fixture-hit");
        win = _previewWinningTile(hitSecret);
        lose = win == 0 ? 1 : 0;
        vm.prank(alice);
        mine.deployForRound(0, _tiles(win), 1 * USDC);
        vm.prank(bob);
        mine.deployForRound(0, _tiles(lose), 10 * USDC);
        MineHarness(payable(address(mine))).settleAccounting(win, true);

        assertTrue(mine.motherlodeHitOf(2));
        assertEq(mine.motherlodeHktPot(), 10 ether);
        // First round paid 100 HKT miner rewards; the hit then pays 80% of the 50 HKT Motherlode pot.
        assertEq(mine.hktClaimable(alice), 140 ether);
        mine.executeBuys();
        assertEq(mine.motherlodeHktPot(), 60 ether);
    }

    function test_motherlodeMissAccumulates() public {
        bytes32 missSecret = keccak256("fixture-miss");

        uint8 win = _previewWinningTile(missSecret);
        vm.prank(alice);
        mine.deployForRound(0, _tiles(win), 1 * USDC);
        MineHarness(payable(address(mine))).settleAccounting(win, false);

        assertFalse(mine.motherlodeHitOf(1));
        assertEq(mine.motherlodePot(), 0.2 ether);
        assertEq(mine.unrefinedOf(alice), 1 ether);
    }

    function test_motherlodeUsesOneIn625() public pure {
        assertEq(InkGridConfig.MOTHERLODE_MODULUS, 625);
    }

    function test_refiningFeeRedistributed() public {
        uint8 win = _previewWinningTile(secret);

        vm.prank(alice);
        mine.deployForRound(0, _tiles(win), 1 * USDC);
        vm.prank(bob);
        mine.deployForRound(0, _tiles(win), 1 * USDC);
        _closeAndReveal(secret);

        uint256 aliceU = mine.unrefinedOf(alice);
        uint256 bobBefore = mine.unrefinedOf(bob);
        uint256 aliceGemBefore = token.balanceOf(alice);
        uint256 fee = aliceU / 10;
        vm.expectEmit(true, false, false, true, address(mine));
        emit InkGridMine.TokensClaimed(alice, aliceU - fee, fee);
        vm.prank(alice);
        mine.claimTokens();
        assertEq(token.balanceOf(alice), aliceGemBefore + aliceU - fee);
        uint256 bobGross = bobBefore + fee;
        assertEq(mine.unrefinedOf(bob), bobGross);
        assertEq(mine.unrefinedPrincipal(bob), bobBefore);
        assertEq(mine.totalRefineFeesGem(), fee);
        assertEq(token.balanceOf(admin), 0);
        uint256 devFee = bobBefore / 10;
        uint256 bobWallet = token.balanceOf(bob);
        vm.expectEmit(true, false, false, true, address(mine));
        emit InkGridMine.RefineFeePaid(admin, devFee);
        vm.expectEmit(true, false, false, true, address(mine));
        emit InkGridMine.TokensClaimed(bob, bobGross - devFee, devFee);
        vm.prank(bob);
        mine.claimTokens();
        assertEq(token.balanceOf(bob), bobWallet + bobGross - devFee);
        assertEq(token.balanceOf(admin), devFee);
        assertEq(mine.totalRefineFeesGem(), fee);
        assertEq(mine.totalUnrefined(), 0);
        assertEq(mine.totalUnrefinedShares(), 0);
    }

    function test_refinedDistributionsStayExemptAcrossSuccessiveClaims() public {
        MineHarness h = MineHarness(payable(address(mine)));
        h.creditForTest(alice, 10 ether);
        h.creditForTest(bob, 10 ether);
        h.creditForTest(carol, 10 ether);
        uint256 bobBefore = token.balanceOf(bob);
        uint256 carolBefore = token.balanceOf(carol);
        vm.prank(alice);
        mine.claimTokens();
        assertEq(mine.unrefinedOf(bob), 10.5 ether);
        assertEq(mine.unrefinedOf(carol), 10.5 ether);
        // Bob's 0.5 GEM dividend passes through the middle claim without a second fee.
        vm.expectEmit(true, false, false, true, address(mine));
        emit InkGridMine.TokensClaimed(bob, 9.5 ether, 1 ether);
        vm.prank(bob);
        mine.claimTokens();
        assertEq(token.balanceOf(bob), bobBefore + 9.5 ether);
        assertEq(mine.unrefinedOf(carol), 11.5 ether);
        assertEq(mine.unrefinedPrincipal(carol), 10 ether);
        assertEq(mine.totalRefineFeesGem(), 2 ether);
        vm.prank(carol);
        mine.claimTokens();
        assertEq(token.balanceOf(carol), carolBefore + 10.5 ether);
        assertEq(token.balanceOf(admin), 1 ether);
        assertEq(mine.totalRefineFeesGem(), 2 ether);
        assertEq(mine.totalUnrefined(), 0);
        assertEq(token.balanceOf(address(mine)), mine.rewardPool());
    }

    function test_refineMiningAndMotherlodeTopUpThenClaimAgainWithFreshBasis() public {
        MineHarness h = MineHarness(payable(address(mine)));
        h.creditForTest(alice, 10 ether);
        h.creditForTest(bob, 10 ether);
        vm.prank(alice);
        mine.claimTokens();
        uint256 wallet = token.balanceOf(bob);
        assertEq(mine.unrefinedOf(bob), 11 ether);
        vm.prank(bob);
        mine.deployForRound(1, _tiles(0), USDC);
        h.settleAccounting(0, true);
        // The new 1 GEM mining credit and 0.16 Motherlode both add to the basis.
        assertEq(mine.unrefinedPrincipal(bob), 11.16 ether);
        assertEq(mine.unrefinedOf(bob), 12.16 ether);
        vm.expectEmit(true, false, false, true, address(mine));
        emit InkGridMine.TokensClaimed(bob, 11.044 ether, 1.116 ether);
        vm.prank(bob);
        mine.claimTokens();
        assertEq(token.balanceOf(bob), wallet + 11.044 ether);
        assertEq(token.balanceOf(admin), 1.116 ether);
        assertEq(mine.unrefinedPrincipal(bob), 0);
        assertEq(mine.unrefinedOf(bob), 0);
        vm.prank(bob);
        vm.expectRevert(InkGridMine.NothingToClaim.selector);
        mine.claimTokens();

        vm.prank(bob);
        mine.deployForRound(2, _tiles(0), USDC);
        h.settleAccounting(0, false);
        assertEq(mine.unrefinedPrincipal(bob), 1 ether);
        vm.prank(bob);
        mine.claimTokens();
        assertEq(token.balanceOf(bob), wallet + 11.044 ether + 0.9 ether);
        assertEq(token.balanceOf(admin), 1.216 ether);
        assertEq(mine.totalRefineFeesGem(), 1 ether);
        assertEq(mine.unrefinedPrincipal(bob), 0);
        assertEq(mine.totalUnrefinedShares(), 0);
        assertEq(token.balanceOf(address(mine)), mine.rewardPool() + mine.motherlodePot());
    }

    function test_refineTaxableBasisIsCappedAtBackedCreditAfterShareRounding() public {
        MineHarness h = MineHarness(payable(address(mine)));
        h.creditForTest(alice, 10);
        h.creditForTest(bob, 10);
        vm.prank(alice);
        mine.claimTokens();
        h.creditForTest(carol, 10);
        assertEq(mine.unrefinedPrincipal(carol), 10);
        assertEq(mine.unrefinedOf(carol), 9);
        uint256 wallet = token.balanceOf(carol);
        vm.prank(carol);
        mine.claimTokens();
        assertEq(token.balanceOf(carol), wallet + 9);
        assertEq(mine.unrefinedPrincipal(carol), 0);
        assertEq(mine.totalRefineFeesGem(), 1);
        assertEq(mine.unrefinedOf(bob), 12);
        vm.prank(bob);
        mine.claimTokens();
        assertEq(token.balanceOf(admin), 1);
        assertEq(token.balanceOf(address(mine)), mine.rewardPool());
    }

    function test_singleClaimantPaysCurrentRecipientAndNoRefineApr() public {
        MineHarness(payable(address(mine))).creditForTest(alice, 1 ether + 9);
        uint256 wallet = token.balanceOf(alice);
        uint256 pool = mine.rewardPool();
        address recipient = address(0xD3E);
        mine.setProtocolFeeRecipient(recipient);
        vm.expectEmit(true, false, false, true, address(mine));
        emit InkGridMine.RefineFeePaid(recipient, 0.1 ether);
        vm.expectEmit(true, false, false, true, address(mine));
        emit InkGridMine.TokensClaimed(alice, 0.9 ether + 9, 0.1 ether);
        vm.prank(alice);
        mine.claimTokens();
        assertEq(token.balanceOf(alice), wallet + 0.9 ether + 9);
        assertEq(token.balanceOf(recipient), 0.1 ether);
        assertEq(token.balanceOf(admin), 0);
        assertEq(mine.totalRefineFeesGem(), 0);
        assertEq(mine.protocolFeesAccrued(), 0);
        assertEq(mine.totalUnrefined(), 0);
        assertEq(mine.totalUnrefinedShares(), 0);
        assertEq(mine.unrefinedIndex(), 1 ether);
        mine.syncRewards();
        assertEq(mine.rewardPool(), pool);
        assertEq(token.balanceOf(address(mine)), pool);
        vm.prank(alice);
        vm.expectRevert(InkGridMine.NothingToClaim.selector);
        mine.claimTokens();
    }

    function test_finalClaimPaysRoundingDustWithoutTaxingTheDividend() public {
        MineHarness h = MineHarness(payable(address(mine)));
        h.creditForTest(alice, 10);
        h.creditForTest(bob, 9);
        vm.prank(alice);
        mine.claimTokens();
        assertEq(mine.totalRefineFeesGem(), 1);
        // The final wei belongs to Bob as a dividend. Only nine wei are principal.
        assertEq(mine.unrefinedShares(bob) * mine.unrefinedIndex() / 1e36, 9);
        assertEq(mine.unrefinedOf(bob), 10);
        assertEq(mine.unrefinedPrincipal(bob), 9);
        assertEq(mine.unrefinedOf(carol), 0);
        uint256 wallet = token.balanceOf(bob);
        vm.expectEmit(true, false, false, true, address(mine));
        emit InkGridMine.TokensClaimed(bob, 10, 0);
        vm.prank(bob);
        mine.claimTokens();
        assertEq(token.balanceOf(bob), wallet + 10);
        assertEq(token.balanceOf(admin), 0);
        assertEq(mine.totalRefineFeesGem(), 1);
        assertEq(mine.totalUnrefined(), 0);
        h.creditForTest(carol, 9);
        uint256 before = token.balanceOf(carol);
        vm.prank(carol);
        mine.claimTokens();
        assertEq(token.balanceOf(carol), before + 9);
        assertEq(token.balanceOf(admin), 0);
        assertEq(mine.totalRefineFeesGem(), 1);
        assertEq(token.balanceOf(address(mine)), mine.rewardPool());
    }

    function test_finalClaimTransfersAreAtomic() public {
        MineHarness(payable(address(mine))).creditForTest(alice, 10 ether);
        uint256 before = token.balanceOf(alice);
        vm.mockCall(address(token), abi.encodeCall(token.transfer, (admin, 1 ether)), abi.encode(false));
        vm.prank(alice);
        vm.expectRevert(InkGridMine.TransferFailed.selector);
        mine.claimTokens();
        assertEq(mine.unrefinedOf(alice), 10 ether);
        assertEq(mine.unrefinedPrincipal(alice), 10 ether);
        vm.clearMockedCalls();
        vm.mockCall(address(token), abi.encodeCall(token.transfer, (alice, 9 ether)), abi.encode(false));
        vm.prank(alice);
        vm.expectRevert(InkGridMine.TransferFailed.selector);
        mine.claimTokens();
        assertEq(token.balanceOf(admin), 0);
        assertEq(token.balanceOf(alice), before);
        assertEq(mine.unrefinedOf(alice), 10 ether);
        assertEq(mine.unrefinedPrincipal(alice), 10 ether);
        assertEq(mine.totalRefineFeesGem(), 0);
        vm.clearMockedCalls();
        vm.prank(alice);
        mine.claimTokens();
        assertEq(token.balanceOf(admin), 1 ether);
        assertEq(token.balanceOf(alice), before + 9 ether);
        assertEq(mine.unrefinedPrincipal(alice), 0);
        assertEq(mine.totalUnrefined(), 0);
    }

    function _startPlan(address player, uint8 tile, uint256 rounds) internal {
        AutoMiner bot = mine.autoMiner();
        (uint256 id,,) = mine.currentWindow();
        vm.startPrank(player);
        usdc.approve(address(bot), rounds * USDC);
        bot.start(id, _tiles(tile), USDC, rounds);
        vm.stopPrank();
    }

    function test_autoTopUpPreservesQueueAndCancelRefundsAllUnplayedRoundsEvenPaused() public {
        AutoMiner bot = mine.autoMiner();
        uint8[] memory tiles = new uint8[](2);
        tiles[0] = 3;
        tiles[1] = 7;
        vm.startPrank(alice);
        usdc.approve(address(bot), 12 * USDC);
        bot.start(1, tiles, 2 * USDC, 3);
        vm.stopPrank();
        _startPlan(bob, 2, 2);
        assertEq(bot.reserved(), 9 * USDC);
        vm.startPrank(alice);
        usdc.approve(address(bot), 8 * USDC);
        vm.expectEmit(true, false, false, true, address(bot));
        emit AutoMiner.ToppedUp(alice, 2, 8 * USDC);
        bot.topUp(2);
        vm.stopPrank();

        (uint8[] memory selected, uint256 cost, uint256 last, uint256 remaining, uint256 total) = bot.plan(alice);
        assertEq(keccak256(abi.encode(selected)), keccak256(abi.encode(tiles)));
        assertEq(cost, 4 * USDC);
        assertEq(last, 1);
        assertEq(remaining, 4);
        assertEq(total, 5);
        assertEq(bot.head(), alice);
        assertEq(bot.reserved(), 17 * USDC);
        assertEq(usdc.balanceOf(address(bot)), bot.reserved());
        assertEq(usdc.allowance(alice, address(bot)), 0);
        assertEq(mine.minerRoundDeploy(1, alice), 4 * USDC);
        assertEq(usdc.balanceOf(alice), 980 * USDC);

        _closeAndReveal(secret);
        bot.run(2, 1);
        assertEq(bot.head(), bob);
        assertEq(mine.minerTileDeploy(2, alice, 3), 2 * USDC);
        assertEq(mine.minerTileDeploy(2, alice, 7), 2 * USDC);
        mine.setPaused(true);
        (uint256 due,) = bot.due();
        assertEq(due, 0);
        vm.expectRevert(AutoMiner.InvalidWindow.selector);
        bot.run(2, 1);
        vm.startPrank(alice);
        vm.expectRevert(AutoMiner.InvalidWindow.selector);
        bot.topUp(1);
        vm.expectEmit(true, false, false, true, address(bot));
        emit AutoMiner.Stopped(alice, 12 * USDC);
        bot.stop();
        vm.expectRevert(AutoMiner.InvalidPlan.selector);
        bot.stop();
        vm.stopPrank();
        assertEq(usdc.balanceOf(alice), 992 * USDC);
        assertEq(bot.reserved(), USDC);
        assertEq(usdc.balanceOf(address(bot)), USDC);
        assertEq(bot.head(), bob);
        mine.setPaused(false);
        (due,) = bot.due();
        assertEq(due, 2);
        bot.run(2, 3);
        assertEq(bot.reserved(), 0);
        assertEq(bot.head(), address(0));
        assertEq(mine.minerRoundDeploy(2, bob), USDC);
    }

    function test_autoTopUpRequiresActivePlanExactReceiptAndBoundedOutstandingRounds() public {
        AutoMiner bot = mine.autoMiner();
        _startPlan(alice, 3, 2);
        vm.prank(bob);
        vm.expectRevert(AutoMiner.InvalidPlan.selector);
        bot.topUp(1);
        vm.startPrank(alice);
        vm.expectRevert(AutoMiner.InvalidPlan.selector);
        bot.topUp(0);
        vm.expectRevert(AutoMiner.InvalidPlan.selector);
        bot.topUp(100);
        vm.expectRevert(MockUSDC.InsufficientAllowance.selector);
        bot.topUp(1);
        usdc.approve(address(bot), 99 * USDC);
        vm.mockCall(
            address(usdc), abi.encodeCall(usdc.transferFrom, (alice, address(bot), 99 * USDC)), abi.encode(true)
        );
        vm.expectRevert(AutoMiner.TransferFailed.selector);
        bot.topUp(99);
        vm.clearMockedCalls();
        assertEq(bot.reserved(), USDC);
        assertEq(usdc.balanceOf(address(bot)), USDC);
        bot.topUp(99);
        (,,, uint256 remaining, uint256 total) = bot.plan(alice);
        assertEq(remaining, 100);
        assertEq(total, 101);
        vm.expectRevert(AutoMiner.InvalidPlan.selector);
        bot.topUp(1);
        bot.stop();
        assertEq(usdc.balanceOf(alice), 999 * USDC);
        vm.expectRevert(AutoMiner.InvalidPlan.selector);
        bot.topUp(1);
        vm.stopPrank();
    }

    function test_maintenanceInvalidatesIdleEntryAndDoesNotChargePrepaidRounds() public {
        AutoMiner bot = mine.autoMiner();
        _startPlan(alice, 3, 2);
        _closeAndReveal(secret);
        (uint256 prior,) = bot.due();
        assertEq(prior, 2);
        vm.prank(keeper);
        vm.expectRevert(InkGridMine.NotOwner.selector);
        mine.setPaused(true);
        vm.expectEmit(false, false, false, true, address(mine));
        emit InkGridMine.MaintenanceChanged(true);
        mine.setPaused(true);
        vm.expectRevert(InkGridMine.BadValue.selector);
        mine.setPaused(true);
        vm.warp(vm.getBlockTimestamp() + 1 days);
        (uint256 pending, uint256 deadline, uint256 played) = mine.currentWindow();
        assertEq(pending, 3);
        assertEq(deadline, 0);
        assertEq(played, 1);
        (uint256 due,) = bot.due();
        assertEq(due, 0);
        assertEq(bot.reserved(), USDC);
        vm.startPrank(bob);
        usdc.approve(address(bot), 2 * USDC);
        vm.expectRevert(InkGridMine.RoundClosed.selector);
        bot.start(pending, _tiles(5), USDC, 2);
        assertEq(usdc.balanceOf(bob), 1_000 * USDC);
        assertEq(usdc.allowance(bob, address(bot)), 2 * USDC);
        vm.expectRevert(InkGridMine.RoundClosed.selector);
        mine.deployForRound(0, _tiles(5), USDC);
        vm.stopPrank();
        mine.setPaused(false);
        (due, deadline) = bot.due();
        assertEq(due, pending);
        assertEq(deadline, vm.getBlockTimestamp() + ROUND_BLOCKS);
        vm.prank(bob);
        vm.expectRevert(InkGridMine.RoundClosed.selector);
        mine.deployForRound(prior, _tiles(5), USDC);
        vm.expectRevert(AutoMiner.InvalidWindow.selector);
        bot.run(prior, 1);
        bot.run(pending, 1);
        assertEq(mine.playedRounds(1), pending);
        assertEq(mine.minerRoundDeploy(pending, alice), USDC);
        assertEq(bot.reserved(), 0);
        vm.prank(alice);
        vm.expectRevert(AutoMiner.InvalidPlan.selector);
        bot.topUp(1);
        _closeAndReveal(secret);
        assertEq(mine.streakOf(alice), 2);
        mine.retire();
        vm.expectRevert(InkGridMine.BadValue.selector);
        mine.setPaused(false);
    }

    function test_maintenanceKeepsFundedDeadlinesSettlementBothStreamsAndExits() public {
        uint8 win = _previewWinningTile(secret);
        uint8 lose = win == 0 ? 1 : 0;
        _burn(alice, 25 ether);
        vm.startPrank(alice);
        mine.stake(100 ether);
        mine.deployForRound(1, _tiles(win), USDC);
        vm.stopPrank();
        vm.prank(bob);
        mine.deployForRound(1, _tiles(lose), USDC);
        uint256 close = mine.closesAt();
        uint256 end = mine.endBlock();
        uint64 beacon = mine.roundBeacon(1);
        mine.setPaused(true);
        vm.startPrank(alice);
        vm.expectRevert(InkGridMine.RoundClosed.selector);
        mine.deployForRound(1, _tiles(win), USDC);
        vm.expectRevert(InkGridMine.RoundClosed.selector);
        mine.stake(1 ether);
        vm.expectRevert(BurnPool.Paused.selector);
        burnPool.burn(1 ether);
        vm.expectRevert(InkGridMine.RoundClosed.selector);
        mine.enterDraw(1, 1);
        vm.stopPrank();
        vm.warp(vm.getBlockTimestamp() + 2);
        mine.setPaused(false);
        assertEq(mine.roundBeacon(1), beacon);
        assertEq(mine.endBlock(), end);
        (uint256 id, uint256 deadline,) = mine.currentWindow();
        assertEq(id, 1);
        assertEq(deadline, close);
        mine.setPaused(true);
        _closeAndReveal(secret);
        assertEq(mine.winningTileOf(1), win);
        assertTrue(mine.roundSettled(1));
        assertTrue(mine.paused());
        mine.executeBuys();
        assertEq(mine.pendingBuybackUsdc(), 0);
        assertEq(mine.hktClaimable(alice), 10 ether);
        vm.warp(vm.getBlockTimestamp() + 24 hours);
        vm.startPrank(alice);
        mine.claimUsdc();
        mine.claimTokens();
        mine.claimHkt();
        mine.claimStakingRewards();
        burnPool.claim();
        mine.unstake(100 ether);
        vm.stopPrank();
        assertEq(usdc.balanceOf(alice), 1_000 * USDC + 35_000);
        assertEq(hkt.balanceOf(alice), 10 ether);
        assertEq(mine.totalStaked(), 0);
        assertEq(burnPool.totalClaimedUsdc(), 40_000);
        assertEq(mine.totalUsdcLiabilities(), usdc.balanceOf(address(mine)));
        mine.setPaused(false);
        (id, deadline,) = mine.currentWindow();
        assertEq(id, 2);
        assertEq(deadline, vm.getBlockTimestamp() + ROUND_BLOCKS);
    }

    function test_exploreEventsSeparateBaseAndDeferredRewardsForAutoAndManualMiners() public {
        _startPlan(alice, 0, 2);
        vm.prank(bob);
        mine.deployForRound(1, _tiles(1), USDC);
        vm.expectEmit(true, true, false, true, address(mine));
        emit InkGridMine.MinerSettled(1, alice, 990_000, 260_000);
        vm.expectEmit(true, true, false, true, address(mine));
        emit InkGridMine.MinerSettled(1, bob, 880_000, 260_000);
        vm.expectEmit(true, true, false, true, address(mine));
        emit InkGridMine.MinerReward(1, alice, 1 ether, 0, 0);
        MineHarness(payable(address(mine))).settleAccounting(0, false);
        vm.expectEmit(true, true, false, true, address(mine));
        emit InkGridMine.MinerHkt(1, alice, 10 ether);
        mine.executeBuys();
        assertEq(mine.hktClaimable(alice), 10 ether);
        assertEq(mine.powerOf(alice), 260_000);
        assertEq(mine.powerOf(bob), 260_000);
    }

    function test_autoCreditsWalletAndFinishesWithoutExtraSpend() public {
        AutoMiner bot = mine.autoMiner();
        _startPlan(alice, _previewWinningTile(secret), 3);
        assertEq(usdc.balanceOf(alice), 997 * USDC);
        assertEq(bot.reserved(), 2 * USDC);
        assertEq(mine.minerRoundDeploy(1, alice), USDC);
        assertEq(mine.minerRoundDeploy(1, address(bot)), 0);
        vm.expectRevert(AutoMiner.InvalidWindow.selector);
        bot.run(1, 1);
        _closeAndReveal(secret);
        assertEq(mine.unrefinedOf(alice), 1 ether);
        assertGt(mine.availablePower(alice), 0);
        vm.warp(vm.getBlockTimestamp() + ROUND_BLOCKS * 3);
        (uint256 id,) = bot.due();
        assertEq(id, 5);
        vm.expectRevert(AutoMiner.InvalidWindow.selector);
        bot.run(2, 1);
        vm.prank(bob);
        bot.run(id, 3);
        assertEq(mine.minerRoundDeploy(5, alice), USDC);
        assertEq(bot.reserved(), USDC);
        _closeAndReveal(secret);
        bot.run(6, 1);
        assertEq(bot.head(), address(0));
        assertEq(bot.reserved(), 0);
        assertEq(usdc.balanceOf(address(bot)), 0);
        assertEq(usdc.balanceOf(alice), 997 * USDC);
        _closeAndReveal(secret);
        vm.expectRevert(AutoMiner.InvalidWindow.selector);
        bot.run(7, 1);
    }

    function test_autoQueueCancellationAndManualOverlap() public {
        AutoMiner bot = mine.autoMiner();
        _startPlan(alice, 2, 2);
        _startPlan(bob, 3, 5);
        _startPlan(carol, 4, 3);
        vm.prank(alice);
        mine.deployForRound(1, _tiles(2), USDC);
        assertEq(mine.minerTileDeploy(1, alice, 2), 2 * USDC);
        assertEq(mine.roundMinerCount(1), 3);
        vm.prank(bob);
        bot.stop();
        assertEq(usdc.balanceOf(bob), 999 * USDC);
        assertEq(bot.reserved(), 3 * USDC);
        _closeAndReveal(secret);
        bot.run(2, 1);
        assertEq(bot.head(), carol);
        bot.run(2, 3);
        assertEq(mine.roundDeployed(2), 2 * USDC);
        assertEq(mine.minerRoundDeploy(2, bob), 0);
        vm.expectRevert(AutoMiner.InvalidPlan.selector);
        bot.stop();
        vm.prank(carol);
        bot.stop();
        assertEq(bot.reserved(), 0);
        assertEq(bot.head(), address(0));
        assertEq(usdc.balanceOf(carol), 998 * USDC);
        vm.prank(carol);
        vm.expectRevert(AutoMiner.InvalidWindow.selector);
        bot.start(2, _tiles(4), USDC, 2);
    }

    function test_autoRejectsBadPlanAndStaleApprovalAtomically() public {
        AutoMiner bot = mine.autoMiner();
        vm.startPrank(alice);
        usdc.approve(address(bot), 10 * USDC);
        uint8[] memory duplicate = new uint8[](2);
        vm.expectRevert(InkGridMine.BadTiles.selector);
        bot.start(1, duplicate, USDC, 2);
        vm.expectRevert(AutoMiner.InvalidPlan.selector);
        bot.start(1, _tiles(0), USDC, 101);
        vm.warp(vm.getBlockTimestamp() + ROUND_BLOCKS);
        vm.expectRevert(InkGridMine.RoundClosed.selector);
        bot.start(1, _tiles(0), USDC, 2);
        assertEq(bot.reserved(), 0);
        assertEq(usdc.balanceOf(alice), 1000 * USDC);
        assertEq(usdc.allowance(alice,address(bot)), 10 * USDC);
        vm.stopPrank();
    }

    function test_autoAllTilesThreePlans() public {
        AutoMiner bot = mine.autoMiner();
        uint8[] memory tiles = new uint8[](25);
        for (uint8 i; i < 25; i++) tiles[i] = i;
        address[3] memory users = [alice, bob, carol];
        for (uint256 i; i < users.length; i++) {
            vm.startPrank(users[i]);
            usdc.approve(address(bot), 50 * USDC);
            bot.start(1, tiles, USDC, 2);
            vm.stopPrank();
        }
        _closeAndReveal(secret);
        uint256 before = gasleft();
        bot.run(2, 3);
        assertLt(before - gasleft(), 12_000_000);
        assertEq(mine.roundDeployed(2), 75 * USDC);
        assertEq(bot.reserved(), 0);
    }

    function test_emptyWindowsCostNothingAndDoNotBreakStreak() public {
        uint256 start = vm.getBlockTimestamp();
        uint256 reserve = mine.rewardPool();
        vm.warp(start + ROUND_BLOCKS * 8 + 3);
        (uint256 id, uint256 deadline, uint256 played) = mine.currentWindow();
        assertEq(id, 9);
        assertEq(deadline, start + ROUND_BLOCKS * 9);
        assertEq(played, 0);
        assertEq(mine.rewardPool(), reserve);
        vm.prank(alice);
        mine.deployForRound(9, _tiles(0), USDC);
        assertEq(mine.closesAt(), deadline);
        assertEq(mine.playedRounds(0), 9);
        _closeAndReveal(bytes32("one"));
        vm.warp(vm.getBlockTimestamp() + 50 * ROUND_BLOCKS);
        _play(alice, bytes32("two"));
        assertEq(mine.playedRounds(1), 60);
        assertEq(mine.streakOf(alice), 2);
    }

    function test_lateSignatureDoesNotMoveToNextRound() public {
        (, uint256 deadline,) = mine.currentWindow();
        vm.warp(deadline);
        vm.prank(alice);
        vm.expectRevert(InkGridMine.RoundClosed.selector);
        mine.deployForRound(1, _tiles(1), USDC);
        assertFalse(mine.roundOpen());
    }

    // Randamu test/data/testcases.json, Quicknet round 20791007.
    function test_publicQuicknetSettlement() public {
        bytes memory proof = hex"8d2c8bbc37170dbacc5e280a21d4e195cff5f32a19fd6a58633fa4e4670478b5fb39bc13dd8f8c4372c5a76191198ac5";
        uint256 timestamp = 1692803367 + (20791007 - 1) * 3;
        vm.warp(timestamp - ROUND_BLOCKS - 9);
        vm.prank(alice);
        mine.deployForRound(0, _tiles(0), USDC);
        assertEq(mine.roundBeacon(1), 20791007);
        vm.expectRevert(InkGridMine.RevealTooEarly.selector);
        mine.resolve(proof);
        vm.warp(timestamp);
        vm.expectRevert(InkGridMine.RoundClosed.selector);
        mine.deployForRound(0, _tiles(2), USDC);
        vm.expectRevert();
        mine.resolve(hex"1234");
        vm.expectRevert();
        mine.resolve(hex"8a60486975062d9f06633c284cf1a7b46fb343f56f329f180530ca40a9e86320244f4fbfc37ae866cf25ef499665a31f");
        vm.prank(carol);
        mine.resolve(proof);
        assertTrue(mine.roundSettled(1));
        assertEq(mine.winningTileOf(1), _preview(sha256(proof), 1));
        vm.expectRevert(InkGridMine.RoundClosed.selector);
        mine.resolve(proof);
    }

    function test_timeoutVoidsAndRefundsInFull() public {
        vm.prank(alice);
        mine.deployForRound(0, _tiles(3), 1 * USDC);
        vm.prank(bob);
        mine.deployForRound(0, _tiles(4), 2 * USDC);

        uint256 poolBefore = mine.rewardPool();
        vm.warp(mine.closesAt() + TIMEOUT + 10);

        vm.prank(keeper);
        vm.expectRevert(InkGridMine.RevealTooLate.selector);
        mine.resolve(hex"00");

        mine.voidRound();
        assertTrue(mine.roundVoided(1));
        assertEq(mine.usdcClaimable(alice), 1 * USDC);
        assertEq(mine.usdcClaimable(bob), 2 * USDC);
        assertEq(mine.rewardPool(), poolBefore);
        assertEq(mine.unrefinedOf(alice), 0);
        assertEq(mine.protocolFeesAccrued(), 0);
        assertEq(mine.stakingHoldUsdc(), 0);
    }

    function test_hktRewardAccounting() public {
        uint8 win = _previewWinningTile(secret);
        uint8 lose = win == 0 ? 1 : 0;
        vm.prank(alice);
        mine.deployForRound(0, _tiles(win), 1 * USDC);
        vm.prank(bob);
        mine.deployForRound(0, _tiles(lose), 1 * USDC);
        _closeAndReveal(secret);

        assertEq(mine.pendingHktUsdc(), 1 * USDC / 100);
        mine.executeBuys();
        assertEq(mine.hktClaimable(alice) + mine.hktClaimable(bob), 10 ether);
        assertEq(mine.hktClaimable(alice), 10 ether);
        assertEq(mine.hktClaimable(bob), 0);
    }

    function test_hktPaysWinningTileProRata() public {
        uint8 win = _previewWinningTile(secret);
        uint8 lose = win == 0 ? 1 : 0;
        vm.prank(alice);
        mine.deployForRound(0, _tiles(win), 1 * USDC);
        vm.prank(bob);
        mine.deployForRound(0, _tiles(win), 3 * USDC);
        vm.prank(carol);
        mine.deployForRound(0, _tiles(lose), 1 * USDC);
        _closeAndReveal(secret);
        mine.executeBuys();

        uint256 aliceH = mine.hktClaimable(alice);
        uint256 bobH = mine.hktClaimable(bob);
        assertEq(mine.hktClaimable(carol), 0);
        assertGt(aliceH, 0);
        assertApproxEqAbs(bobH, aliceH * 3, 3);
        assertEq(aliceH + bobH, 10 ether);
    }

    function test_quotronJackpotFillAndDraw() public {
        uint8 win = _previewWinningTile(secret);
        uint8 lose = win == 0 ? 1 : 0;
        vm.prank(alice);
        mine.deployForRound(0, _tiles(win), 1 * USDC);
        vm.prank(bob);
        mine.deployForRound(0, _tiles(lose), 10 * USDC);
        _closeAndReveal(secret);
        mine.executeBuys();

        assertGe(vault.quotronBalance(), 1 ether);
        assertFalse(mine.jackpotDrawOpen());
        assertEq(mine.epochTotalWeight(1), 0);
        uint256 before = mine.availablePower(alice);
        uint256 ticket = USDC / 10;
        vm.prank(alice);
        mine.enterDraw(1, ticket);
        assertTrue(mine.jackpotDrawOpen());
        vm.prank(bob);
        mine.enterDraw(1, ticket);
        vm.prank(alice);
        mine.enterDraw(1, ticket);
        assertEq(mine.availablePower(alice), before - 2 * ticket);
        assertEq(mine.epochTotalWeight(1), 3 * ticket);
        vm.warp(mine.drawClosesAt());
        vm.expectRevert(InkGridMine.RoundClosed.selector);
        mine.enterDraw(1, ticket);
        vm.warp(mine.drawClosesAt() + 10);
        _mockProof(jackpotSecret, mine.drawBeacon(1));
        vm.prank(carol);
        mine.resolveJackpot(abi.encode(jackpotSecret));
        assertEq(mine.jackpotFillEpoch(), 2);
        vm.expectRevert(InkGridMine.RoundClosed.selector);
        mine.enterDraw(1, ticket);
        address winner = mine.lastJackpotWinner();
        assertTrue(winner == alice || winner == bob);
        assertEq(quotron.balanceOf(winner), 1 ether);
        assertEq(mine.lastJackpotPaid(), 1 ether);
        assertLt(vault.quotronBalance(), 1 ether);
    }

    function test_publicQuicknetPrizeAndFaucet() public {
        vm.chainId(763373);
        uint256 start = usdc.balanceOf(carol);
        vm.startPrank(carol);
        usdc.faucet();
        assertEq(usdc.balanceOf(carol) - start, 100 * USDC);
        vm.expectRevert();
        usdc.faucet();
        vm.stopPrank();
        _play(alice, secret);
        quotron.transfer(address(vault), 1 ether);
        uint256 due = 1692803367 + (20905307 - 1) * 3;
        vm.warp(due - 69);
        vm.prank(alice);
        mine.enterDraw(1, USDC / 100);
        assertEq(mine.drawBeacon(1), 20905307);
        mine.setPaused(true);
        vm.warp(due);
        vm.prank(bob);
        mine.resolveJackpot(hex"8a60486975062d9f06633c284cf1a7b46fb343f56f329f180530ca40a9e86320244f4fbfc37ae866cf25ef499665a31f");
        assertEq(quotron.balanceOf(alice), 1 ether);
        assertEq(mine.lastJackpotWinner(), alice);
    }

    function test_manualPowerTimeoutAndReuse() public {
        _play(alice, secret);
        uint256 balance = mine.availablePower(alice);
        vm.startPrank(alice);
        vm.expectRevert(InkGridMine.BadValue.selector);
        mine.enterDraw(1, 0);
        vm.expectRevert(InkGridMine.BadValue.selector);
        mine.enterDraw(1, balance + 1);
        mine.enterDraw(1, balance);
        vm.stopPrank();
        assertEq(mine.availablePower(alice), 0);
        assertFalse(mine.jackpotDrawOpen());
        quotron.transfer(address(vault), 1 ether);
        mine.executeBuys();
        vm.expectRevert(InkGridMine.VoidTooEarly.selector);
        mine.voidJackpotDraw();
        vm.warp(mine.drawClosesAt() + TIMEOUT + 10);
        mine.voidJackpotDraw();
        assertEq(mine.availablePower(alice), balance);
        assertGe(vault.quotronBalance(), 1 ether);
        vm.prank(alice);
        mine.enterDraw(2, balance);
        assertEq(mine.availablePower(alice), 0);
        assertEq(mine.epochTotalWeight(2), balance);
    }

    function test_powerPrefersFewerTilesAndStreak() public {
        uint8 win = _previewWinningTile(secret);
        uint8 lose = win == 0 ? 1 : 0;

        vm.prank(alice);
        mine.deployForRound(0, _tiles(lose), 1 * USDC);

        uint8[] memory many = new uint8[](5);
        uint8 filled;
        for (uint8 i = 0; i < 25 && filled < 5; i++) {
            if (i == lose) continue;
            many[filled] = i;
            filled++;
        }
        vm.prank(bob);
        mine.deployForRound(0, many, 1 * USDC);
        _closeAndReveal(secret);

        uint256 aliceW = mine.availablePower(alice);
        uint256 bobW = mine.availablePower(bob);
        assertEq(aliceW, 260_000);
        assertEq(bobW, 60_000);
        assertGt(aliceW, bobW);
        assertEq(mine.streakOf(alice), 1);
        win;
    }

    function test_powerDividesOnceAfterCombiningStreakAndDistinctTileBonus() public {
        uint8[] memory tiles = new uint8[](3);
        tiles[1] = 1;
        tiles[2] = 2;
        vm.startPrank(alice);
        mine.deployForRound(1, tiles, 30);
        mine.deployForRound(1, _tiles(0), 50);
        vm.stopPrank();
        // (80 + floor(80 * 25 / 3)) / 100 = 7. Dividing each term first would give 6.
        assertTrue(mine.joinedRound(1, alice));
        assertFalse(mine.joinedRound(1, bob));
        assertEq(mine.roundMinerCount(1), 1);
        MineHarness(payable(address(mine))).settleAccounting(0, false);
        assertEq(mine.availablePower(alice), 7);
        vm.prank(alice);
        mine.deployForRound(2, tiles, 30);
        MineHarness(payable(address(mine))).settleAccounting(0, false);
        assertEq(mine.streakOf(alice), 2);
        assertEq(mine.availablePower(alice), 7 + 3);
    }

    function test_powerFullBoardStartsAtPointZeroTwoAndRejectsInvalidTiles() public {
        uint8[] memory tiles = new uint8[](25);
        for (uint8 i; i < 25; ++i) tiles[i] = i;
        vm.startPrank(alice);
        tiles[24] = 25;
        vm.expectRevert(InkGridMine.BadTiles.selector);
        mine.deployForRound(1, tiles, USDC);
        tiles[24] = 0;
        vm.expectRevert(InkGridMine.BadTiles.selector);
        mine.deployForRound(1, tiles, USDC);
        tiles[24] = 24;
        mine.deployForRound(1, tiles, USDC);
        vm.stopPrank();
        MineHarness(payable(address(mine))).settleAccounting(0, true);
        assertEq(mine.powerOf(alice), 20_000);
        assertEq(mine.powerBoostRemaining(), 240);
    }

    function test_powerBoostCoversNext240SettlementsAndCapsStreak() public {
        MineHarness h = MineHarness(payable(address(mine)));
        vm.prank(alice);
        mine.deployForRound(0, _tiles(0), USDC);
        h.settleAccounting(0, true);
        assertEq(mine.powerOf(alice), 260_000);
        // All miners qualify. The first boosted miner did not play the triggering round.
        uint256 expected;
        for (uint256 i = 1; i <= 240; i++) {
            vm.prank(bob);
            mine.deployForRound(0, _tiles(1), USDC);
            h.settleAccounting(1, false);
            expected += USDC * ((i < 100 ? i : 100) + 25) / 50;
            assertEq(mine.powerOf(bob), expected);
            assertEq(mine.powerBoostRemaining(), 240 - i);
        }
        assertEq(mine.streakOf(bob), 100);
        vm.prank(bob);
        mine.deployForRound(0, _tiles(1), USDC);
        h.settleAccounting(1, false);
        assertEq(mine.powerOf(bob), expected + 1_250_000);
        assertEq(mine.powerBoostRemaining(), 0);
    }

    function test_powerBoostOnlyRenewsForPaidHitsAndSkipsIdleVoidAndMaintenance() public {
        MineHarness h = MineHarness(payable(address(mine)));
        vm.prank(alice);
        mine.deployForRound(0, _tiles(0), USDC);
        h.settleAccounting(1, true);
        assertEq(mine.powerBoostRemaining(), 0);
        vm.prank(alice);
        mine.deployForRound(0, _tiles(0), USDC);
        h.settleAccounting(0, true);
        assertEq(mine.powerBoostRemaining(), 240);
        vm.warp(vm.getBlockTimestamp() + 2 days);
        mine.setPaused(true);
        vm.warp(vm.getBlockTimestamp() + 3 days);
        mine.setPaused(false);
        vm.prank(alice);
        mine.deployForRound(0, _tiles(0), USDC);
        vm.warp(mine.closesAt() + TIMEOUT + 10);
        mine.voidRound();
        assertEq(mine.powerBoostRemaining(), 240);
        vm.prank(bob);
        mine.deployForRound(0, _tiles(0), 3);
        h.settleAccounting(1, true);
        assertEq(mine.powerOf(bob), 1); // floor(3 * 26 / 50), including the fractional bonus
        assertEq(mine.powerBoostRemaining(), 239);
        vm.prank(bob);
        mine.deployForRound(0, _tiles(0), USDC);
        h.settleAccounting(0, true);
        assertEq(mine.powerOf(bob), 1 + 540_000);
        assertEq(mine.powerBoostRemaining(), 240);
    }

    function test_powerBoostNeedsRealPayoutAndAcceptsHktAlone() public {
        MineHarness h = MineHarness(payable(address(mine)));
        h.creditForTest(carol, mine.rewardPool());
        vm.prank(alice);
        mine.deployForRound(0, _tiles(0), USDC);
        vm.prank(bob);
        mine.deployForRound(0, _tiles(1), USDC);
        h.settleAccounting(0, true);
        assertEq(mine.powerBoostRemaining(), 0);
        mine.executeBuys();
        assertGt(mine.motherlodeHktPot(), 0);
        vm.prank(bob);
        mine.deployForRound(0, _tiles(0), USDC);
        h.settleAccounting(0, true);
        assertGt(mine.hktClaimable(bob), 0);
        assertEq(mine.unrefinedOf(bob), 0);
        assertEq(mine.powerBoostRemaining(), 240);
    }

    function test_powerBoostChangesOnlyOnceAfterAllSettlementBatches() public {
        for (uint256 round; round < 2; ++round) {
            uint256 prior = mine.powerBoostRemaining();
            _manyMiners(51);
            MineHarness(payable(address(mine))).settleAccounting(0, round == 0);
            assertTrue(mine.settling());
            while (mine.settling()) {
                assertEq(mine.powerBoostRemaining(), prior);
                mine.processSettlement();
            }
            assertEq(mine.powerBoostRemaining(), 240 - round);
            for (uint256 i; i < 51; i++) {
                assertEq(mine.powerOf(address(uint160(0x1000 + i))), round == 0 ? 260_000 : 800_000);
            }
        }
    }

    function test_streakSkipTwoRoundsKeepsAndResets() public {
        _play(alice, secret);
        assertEq(mine.streakOf(alice), 1);

        _play(bob, keccak256("r2"));
        _play(bob, keccak256("r3"));

        _play(alice, keccak256("r4"));
        assertEq(mine.streakOf(alice), 2);

        _play(bob, keccak256("r5"));
        _play(bob, keccak256("r6"));
        _play(bob, keccak256("r7"));
        _play(alice, keccak256("r8"));
        assertEq(mine.streakOf(alice), 1);
    }

    function test_ownerCannotPullUserFundsOrPool() public {
        vm.prank(alice);
        mine.deployForRound(0, _tiles(0), 1 * USDC);
        uint256 pool = mine.rewardPool();
        uint256 mineUsdc = usdc.balanceOf(address(mine));
        uint256 mineTokens = token.balanceOf(address(mine));

        vm.expectRevert(InkGridMine.NotProtocol.selector);
        mine.claimProtocolFees();

        vm.prank(keeper);
        vm.expectRevert(InkGridMine.NotProtocol.selector);
        mine.claimProtocolFees();

        assertEq(mine.rewardPool(), pool);
        assertEq(usdc.balanceOf(address(mine)), mineUsdc);
        assertEq(token.balanceOf(address(mine)), mineTokens);
    }

    function test_oneDeploySameAmountOnEachTile() public {
        uint8[] memory tiles = new uint8[](3);
        tiles[0] = 1;
        tiles[1] = 2;
        tiles[2] = 3;
        vm.prank(alice);
        mine.deployForRound(0, tiles, 3 * USDC / 10);
        assertEq(mine.minerTileDeploy(1, alice, 1), USDC / 10);
        assertEq(mine.minerTileDeploy(1, alice, 2), USDC / 10);
        assertEq(mine.minerTileDeploy(1, alice, 3), USDC / 10);
        assertEq(mine.minerTilesCovered(1, alice), 3);
    }

    function test_quotronVaultHoldsJackpotTokens() public {
        quotron.transfer(address(vault), 100 ether);
        assertEq(vault.quotronBalance(), 100 ether);
        assertEq(quotron.balanceOf(address(vault)), 100 ether);
    }

    function test_gameTokenHasNoMintSurface() public {
        (bool ok,) = address(token).call(abi.encodeWithSignature("mint(address,uint256)", alice, 1));
        assertFalse(ok);
        assertEq(token.totalSupply(), SUPPLY);
        assertEq(token.totalSupply(), 1_000_000 ether);
    }

    function test_tokenNameAndSymbolAreGem() public view {
        assertEq(token.name(), "Gem");
        assertEq(token.symbol(), "GEM");
    }

    function test_inkNetworkIdsAndMainnetTokenAddresses() public pure {
        assertEq(InkGridConfig.INK_MAINNET_CHAIN_ID, 57_073);
        assertEq(InkGridConfig.INK_SEPOLIA_CHAIN_ID, 763_373);
        assertEq(InkGridConfig.HKT_INK, 0xcf010BA185Fd6ee6027b141e2C32614D673f8258);
        assertEq(InkGridConfig.QUOTRON_INK, 0xfe858a0Dd13DB45Cc11E89902B44e139865e2012);
        assertEq(InkGridConfig.QUOTRON_UNIT, 1 ether);
        assertEq(InkGridConfig.GAME_NAME, "InkMine");
        assertEq(InkGridConfig.TOKEN_NAME, "Gem");
        assertEq(InkGridConfig.TOKEN_SYMBOL, "GEM");
        assertEq(InkGridConfig.USDC_DECIMALS, 6);
        assertEq(InkGridConfig.LOSE_REFUND_BPS, 8_800);
        assertEq(InkGridConfig.MOTHERLODE_MODULUS, 625);
        assertEq(InkGridConfig.MOTHERLODE_PAYOUT_BPS, 8_000);
    }

    function test_mockUsdcHasSixDecimals() public view {
        assertEq(usdc.decimals(), 6);
        assertEq(usdc.symbol(), "USDC");
    }

    function test_burnAndStakeReceiveOnlyTheirOwnStreams() public {
        vm.prank(alice);
        mine.stake(100 ether);
        vm.startPrank(bob);
        token.approve(address(burnPool), 25 ether);
        vm.expectEmit(true, false, false, true, address(burnPool));
        emit BurnPool.Burned(bob, 25 ether);
        burnPool.burn(25 ether);
        vm.expectRevert(InkGridMine.BadValue.selector);
        mine.unstake(1);
        vm.stopPrank();
        assertFalse(burnPool.useBurnSink());
        assertEq(token.allowance(bob, address(burnPool)), 0);
        assertEq(token.balanceOf(bob), 975 ether);
        assertEq(token.totalSupply(), SUPPLY - 25 ether);
        assertEq(token.balanceOf(address(burnPool)), 0);
        assertEq(token.balanceOf(address(mine)), REWARD_ALLOC + 100 ether);
        mine.syncRewards();
        assertEq(mine.rewardPool(), REWARD_ALLOC);
        assertEq(mine.totalStaked(), 100 ether);
        assertEq(mine.stakedOf(bob), 0);
        assertEq(burnPool.totalBurned(), 25 ether);
        assertEq(burnPool.burnedOf(bob), 25 ether);

        vm.prank(carol);
        mine.deployForRound(0, _tiles(1), 10 * USDC);
        vm.expectEmit(true, false, false, true, address(burnPool));
        emit BurnPool.Funded(1, 400_000);
        vm.expectEmit(true, false, false, true, address(mine));
        emit InkGridMine.StakingFunded(1, 50_000);
        MineHarness(payable(address(mine))).settleAccounting(0, false);
        assertEq(mine.totalStakingFundedUsdc(), 50_000);
        assertEq(mine.unstreamedStakingUsdc(), 50_000);
        assertEq(burnPool.totalFundedUsdc(), 400_000);
        assertEq(burnPool.unstreamedUsdc(), 400_000);
        assertEq(mine.pendingBuybackUsdc(), 400_000);
        assertEq(mine.totalUsdcLiabilities(), 9_600_000);
        assertEq(usdc.balanceOf(address(burnPool)), 400_000);
        vm.warp(vm.getBlockTimestamp() + 24 hours);
        assertEq(mine.stakingRewardOf(alice), 50_000);
        assertEq(mine.stakingRewardOf(bob), 0);
        assertEq(burnPool.earned(alice), 0);
        assertEq(burnPool.earned(bob), 400_000);
        vm.prank(alice);
        mine.claimStakingRewards();
        vm.expectEmit(true, false, false, true, address(burnPool));
        emit BurnPool.Claimed(bob, 400_000);
        vm.prank(bob);
        burnPool.claim();
        assertEq(usdc.balanceOf(alice), 1_000 * USDC + 50_000);
        assertEq(usdc.balanceOf(bob), 1_000 * USDC + 400_000);
        assertEq(mine.stakingRewardsOutstanding(), 0);
        assertEq(burnPool.totalClaimedUsdc(), 400_000);
        assertEq(usdc.balanceOf(address(burnPool)), 0);
        assertEq(mine.totalUsdcLiabilities(), 9_550_000);
        assertEq(mine.totalUsdcLiabilities(), usdc.balanceOf(address(mine)));
        vm.prank(bob);
        vm.expectRevert(BurnPool.NothingToClaim.selector);
        burnPool.claim();
    }

    function test_burnCheckpointsBeforeChangesAndCanClaimAfterRetirement() public {
        _burn(alice, 100 ether);
        vm.prank(alice);
        mine.stake(50 ether);
        _fundStakingSlice();
        uint256 start = vm.getBlockTimestamp();
        vm.warp(start + 6 hours);
        _burn(bob, 100 ether);
        assertEq(burnPool.earned(alice), 100_000);
        assertEq(burnPool.earned(bob), 0);
        vm.prank(alice);
        mine.unstake(50 ether);
        assertEq(mine.totalStaked(), 0);
        assertEq(mine.stakingHoldUsdc(), 37_500);
        assertEq(mine.stakingRewardOf(alice), 12_500);
        assertEq(burnPool.unstreamedUsdc(), 300_000);

        vm.warp(start + 12 hours);
        _burn(alice, 200 ether);
        assertEq(burnPool.earned(alice), 150_000);
        assertEq(burnPool.earned(bob), 50_000);
        assertEq(burnPool.burnedOf(alice), 300 ether);
        assertEq(burnPool.totalBurned(), 400 ether);
        vm.warp(start + 18 hours);
        vm.prank(alice);
        burnPool.claim();
        assertEq(burnPool.totalClaimedUsdc(), 225_000);
        assertEq(burnPool.earned(bob), 75_000);
        mine.retire();
        vm.prank(bob);
        vm.expectRevert(BurnPool.Retired.selector);
        burnPool.burn(1 ether);
        vm.warp(start + 24 hours);
        vm.startPrank(alice);
        burnPool.claim();
        mine.claimStakingRewards();
        vm.stopPrank();
        vm.prank(bob);
        burnPool.claim();
        assertEq(usdc.balanceOf(alice), 1_000 * USDC + 300_000 + 12_500);
        assertEq(usdc.balanceOf(bob), 1_000 * USDC + 100_000);
        assertEq(burnPool.totalClaimedUsdc(), 400_000);
        assertEq(mine.totalStakingFundedUsdc(), 50_000);
        assertEq(mine.stakingHoldUsdc(), 37_500);
    }

    function test_emptyPoolsResumeIndependentlyAndBurnStreamsOverlap() public {
        _fundStakingSlice();
        assertEq(mine.stakingHoldUsdc(), 50_000);
        assertEq(burnPool.heldUsdc(), 400_000);
        vm.warp(vm.getBlockTimestamp() + 2 days);
        vm.prank(bob);
        mine.stake(50 ether);
        assertEq(burnPool.heldUsdc(), 400_000);
        assertEq(burnPool.unstreamedUsdc(), 0);
        assertEq(mine.stakingHoldUsdc(), 0);
        _burn(alice, 100 ether);
        uint256 start = vm.getBlockTimestamp();
        assertEq(burnPool.heldUsdc(), 0);
        assertEq(burnPool.earned(alice), 0);
        assertEq(burnPool.unstreamedUsdc(), 400_000);
        vm.warp(start + 6 hours);
        vm.prank(carol);
        mine.deployForRound(0, _tiles(1), 10 * USDC);
        MineHarness(payable(address(mine))).settleAccounting(0, false);
        assertEq(burnPool.totalFundedUsdc(), 800_000);
        assertEq(burnPool.earned(alice), 100_000);
        assertEq(burnPool.unstreamedUsdc(), 700_000);
        vm.warp(start + 24 hours);
        assertEq(burnPool.earned(alice), 700_000);
        assertEq(burnPool.unstreamedUsdc(), 100_000);
        vm.warp(start + 30 hours);
        assertEq(burnPool.earned(alice), 800_000);
        assertEq(mine.stakingRewardOf(bob), 100_000);
        assertEq(mine.stakingRewardOf(alice), 0);
    }

    function test_burnRejectsMissingAllowanceNoOpBurnAndExternalFunding() public {
        vm.startPrank(alice);
        vm.expectRevert(BurnPool.BadValue.selector);
        burnPool.burn(0);
        vm.expectRevert(ERC20Fixed.InsufficientAllowance.selector);
        burnPool.burn(1 ether); // Existing approval to the mine does not authorize the pool.
        token.approve(address(burnPool), 1_001 ether);
        vm.expectRevert(ERC20Fixed.InsufficientBalance.selector);
        burnPool.burn(1_001 ether);
        vm.mockCall(address(token), abi.encodeCall(token.burn, (1 ether)), bytes(""));
        vm.expectRevert(BurnPool.TransferFailed.selector);
        burnPool.burn(1 ether);
        vm.stopPrank();
        assertEq(token.allowance(alice, address(burnPool)), 1_001 ether);
        assertEq(token.balanceOf(alice), 1_000 ether);
        assertEq(token.balanceOf(address(burnPool)), 0);
        assertEq(token.balanceOf(mine.BURN_SINK()), 0);
        assertEq(token.totalSupply(), SUPPLY);
        assertEq(burnPool.totalBurned(), 0);
        usdc.transfer(address(burnPool), USDC);
        vm.expectRevert(BurnPool.NotMine.selector);
        burnPool.fund(1, USDC);
        assertEq(burnPool.totalFundedUsdc(), 0);
        assertEq(burnPool.heldUsdc(), 0);
    }

    function test_failedBurnFundingRollsBackSettlementAndCanRetry() public {
        vm.prank(carol);
        mine.deployForRound(0, _tiles(1), 10 * USDC);
        usdc.transfer(address(burnPool), 400_000);
        vm.mockCall(
            address(usdc),
            abi.encodeCall(usdc.transferFrom, (address(mine), address(burnPool), 400_000)),
            abi.encode(true)
        );
        vm.expectRevert(BurnPool.TransferFailed.selector);
        MineHarness(payable(address(mine))).settleAccounting(0, false);
        assertEq(burnPool.totalFundedUsdc(), 0);
        assertEq(mine.totalUsdcLiabilities(), 10 * USDC);
        assertEq(mine.usdcClaimable(carol), 0);
        assertEq(mine.pendingBuybackUsdc(), 0);
        assertEq(mine.totalStakingFundedUsdc(), 0);
        vm.clearMockedCalls();
        MineHarness(payable(address(mine))).settleAccounting(0, false);
        assertEq(burnPool.totalFundedUsdc(), 400_000);
        assertEq(usdc.balanceOf(address(burnPool)), 800_000);
        assertEq(mine.totalUsdcLiabilities(), 9_600_000);
    }

    function test_legacyGemSinkOnlyOnTestChains() public {
        ERC20Fixed legacy = new ERC20Fixed("Legacy Gem", "GEM", 100 ether, alice);
        vm.chainId(InkGridConfig.INK_SEPOLIA_CHAIN_ID);
        BurnPool testPool = _legacyPool(legacy);
        assertTrue(testPool.useBurnSink());
        vm.startPrank(alice);
        legacy.approve(address(testPool), 25 ether);
        testPool.burn(25 ether);
        vm.stopPrank();
        assertEq(legacy.balanceOf(address(0xdead)), 25 ether);
        assertEq(legacy.balanceOf(alice), 75 ether);
        assertEq(testPool.burnedOf(alice), 25 ether);
        assertEq(legacy.totalSupply(), 100 ether);

        vm.chainId(InkGridConfig.INK_MAINNET_CHAIN_ID);
        BurnPool livePool = _legacyPool(legacy);
        assertFalse(livePool.useBurnSink());
        vm.startPrank(alice);
        legacy.approve(address(livePool), 25 ether);
        vm.expectRevert();
        livePool.burn(25 ether);
        vm.stopPrank();
        assertEq(livePool.totalBurned(), 0);
        assertEq(legacy.balanceOf(alice), 75 ether);
        assertEq(legacy.balanceOf(address(0xdead)), 25 ether);
    }

    function testFuzz_burnSplitPreservesOriginalPerTileRounding(uint32 value) public {
        uint256 amount = bound(value, 1, 500 * USDC);
        uint8[] memory tiles = new uint8[](2);
        tiles[0] = 1;
        tiles[1] = 2;
        vm.prank(carol);
        mine.deployForRound(0, tiles, amount * 2);
        MineHarness(payable(address(mine))).settleAccounting(0, false);
        uint256 original = amount * 8 / 100;
        uint256 refund = amount * 88 / 100;
        uint256 staking = amount - refund - original - 3 * (amount / 100) - amount / 200;
        assertEq(mine.usdcClaimable(carol), 2 * refund);
        assertEq(mine.pendingBuybackUsdc(), 2 * (original - original / 2));
        assertEq(burnPool.totalFundedUsdc(), 2 * (original / 2));
        assertEq(mine.stakingHoldUsdc(), 2 * staking);
        assertEq(mine.totalStakingFundedUsdc(), 2 * staking);
        assertEq(usdc.balanceOf(address(burnPool)) + mine.totalUsdcLiabilities(), 2 * amount);
    }

    function _legacyPool(ERC20Fixed legacy) internal returns (BurnPool) {
        MineHarness old = new MineHarness(
            address(legacy), address(hkt), address(quotron), address(usdc), address(vault),
            address(swap), admin, keeper, ROUND_BLOCKS, TIMEOUT, 0
        );
        return old.burnPool();
    }

    function _burn(address account, uint256 amount) internal {
        vm.startPrank(account);
        token.approve(address(burnPool), amount);
        burnPool.burn(amount);
        vm.stopPrank();
    }

    function _fundStakingSlice() internal {
        uint8 lose = _previewWinningTile(secret) == 0 ? 1 : 0;
        vm.prank(carol);
        mine.deployForRound(0, _tiles(lose), 10 * USDC);
        _closeAndReveal(secret);
    }

    function test_stakingSliceStreamsToStakersInUsdc() public {
        vm.prank(alice);
        mine.stake(100 ether);

        uint8 win = _previewWinningTile(secret);
        uint8 lose = win == 0 ? 1 : 0;
        vm.prank(alice);
        mine.deployForRound(0, _tiles(win), 10 * USDC);
        vm.prank(bob);
        mine.deployForRound(0, _tiles(lose), 10 * USDC);
        _closeAndReveal(secret);

        uint256 slice = 5 * USDC / 100;
        assertEq(mine.stakingHoldUsdc(), 0);
        assertEq(mine.unstreamedStakingUsdc(), slice);
        assertEq(mine.stakingRewardOf(alice), 0);

        vm.warp(vm.getBlockTimestamp() + 12 hours);
        assertEq(mine.stakingRewardOf(alice), slice / 2);
        assertEq(mine.unstreamedStakingUsdc(), slice / 2);

        vm.warp(vm.getBlockTimestamp() + 12 hours);
        assertEq(mine.stakingRewardOf(alice), slice);

        uint256 before = usdc.balanceOf(alice);
        vm.prank(alice);
        mine.claimStakingRewards();
        assertEq(usdc.balanceOf(alice), before + slice);
        assertEq(mine.stakingRewardOf(alice), 0);
    }

    function test_stakingRewardsSplitProRata() public {
        vm.prank(alice);
        mine.stake(100 ether);
        vm.prank(bob);
        mine.stake(300 ether);

        uint8 win = _previewWinningTile(secret);
        uint8 lose = win == 0 ? 1 : 0;
        vm.prank(carol);
        mine.deployForRound(0, _tiles(win), 10 * USDC);
        vm.prank(bob);
        mine.deployForRound(0, _tiles(lose), 10 * USDC);
        _closeAndReveal(secret);

        vm.warp(vm.getBlockTimestamp() + 24 hours);
        uint256 slice = 5 * USDC / 100;
        assertEq(mine.stakingRewardOf(alice), slice / 4);
        assertEq(mine.stakingRewardOf(bob), (slice * 3) / 4);
    }

    function test_emptyStakeHoldsSliceForLaterStakers() public {
        uint8 win = _previewWinningTile(secret);
        uint8 lose = win == 0 ? 1 : 0;
        vm.prank(alice);
        mine.deployForRound(0, _tiles(win), 10 * USDC);
        vm.prank(bob);
        mine.deployForRound(0, _tiles(lose), 10 * USDC);
        _closeAndReveal(secret);

        uint256 slice = 5 * USDC / 100;
        assertEq(mine.stakingHoldUsdc(), slice);
        assertEq(mine.unstreamedStakingUsdc(), 0);

        vm.prank(alice);
        mine.stake(50 ether);
        assertEq(mine.stakingHoldUsdc(), 0);
        assertEq(mine.unstreamedStakingUsdc(), slice);

        vm.warp(vm.getBlockTimestamp() + 24 hours);
        assertEq(mine.stakingRewardOf(alice), slice);
    }

    function test_unstakeAnytimeKeepsAccruedAndForfeitsUnstreamed() public {
        vm.prank(alice);
        mine.stake(100 ether);
        vm.prank(bob);
        mine.stake(100 ether);

        uint8 win = _previewWinningTile(secret);
        uint8 lose = win == 0 ? 1 : 0;
        vm.prank(carol);
        mine.deployForRound(0, _tiles(win), 10 * USDC);
        vm.prank(bob);
        mine.deployForRound(0, _tiles(lose), 10 * USDC);
        _closeAndReveal(secret);

        uint256 slice = 5 * USDC / 100;
        vm.warp(vm.getBlockTimestamp() + 12 hours);

        uint256 aliceGemBefore = token.balanceOf(alice);
        vm.prank(alice);
        mine.unstake(100 ether);
        assertEq(token.balanceOf(alice), aliceGemBefore + 100 ether);
        assertEq(mine.stakedOf(alice), 0);
        assertEq(mine.stakingRewardOf(alice), slice / 4);

        vm.warp(vm.getBlockTimestamp() + 12 hours);
        assertEq(mine.stakingRewardOf(alice), slice / 4);
        assertEq(mine.stakingRewardOf(bob), (slice * 3) / 4);

        uint256 aliceUsdcBefore = usdc.balanceOf(alice);
        vm.prank(alice);
        mine.claimStakingRewards();
        assertEq(usdc.balanceOf(alice), aliceUsdcBefore + slice / 4);
    }

    function test_lastUnstakeParksUnstreamedForLaterStakers() public {
        vm.prank(alice);
        mine.stake(100 ether);

        uint8 win = _previewWinningTile(secret);
        uint8 lose = win == 0 ? 1 : 0;
        vm.prank(alice);
        mine.deployForRound(0, _tiles(win), 10 * USDC);
        vm.prank(bob);
        mine.deployForRound(0, _tiles(lose), 10 * USDC);
        _closeAndReveal(secret);

        uint256 slice = 5 * USDC / 100;
        vm.warp(vm.getBlockTimestamp() + 12 hours);
        vm.prank(alice);
        mine.unstake(100 ether);

        assertEq(mine.stakingRewardOf(alice), slice / 2);
        assertEq(mine.stakingHoldUsdc(), slice / 2);
        assertEq(mine.totalStaked(), 0);

        vm.prank(bob);
        mine.stake(80 ether);
        vm.warp(vm.getBlockTimestamp() + 24 hours);
        assertEq(mine.stakingRewardOf(bob), slice / 2);
    }

    function test_tileMinerViews() public {
        uint8[] memory tiles = new uint8[](2);
        tiles[0] = 0;
        tiles[1] = 2;
        vm.prank(alice);
        mine.deployForRound(0, tiles, 1 * USDC);
        vm.prank(bob);
        mine.deployForRound(0, _tiles(0), 5 * USDC / 10);

        uint256[25] memory counts = mine.getTileMinerCounts(1);
        uint256[25] memory aliceDeploys = mine.getMinerTileDeploys(1, alice);
        assertEq(counts[0], 2);
        assertEq(counts[2], 1);
        assertEq(aliceDeploys[0], 5 * USDC / 10);
        assertEq(aliceDeploys[2], 5 * USDC / 10);
        assertEq(aliceDeploys[1], 0);
    }

    // -------------------------------------------------------------------------
    // Helpers
    // -------------------------------------------------------------------------

    function test_adapterHasNoStandingAllowanceAndRotationIsDelayed() public {
        assertEq(usdc.allowance(address(mine), address(swap)), 0);
        DishonestAdapter replacement = new DishonestAdapter();
        mine.setSwapAdapter(address(replacement));
        vm.expectRevert(InkGridMine.AdapterNotReady.selector);
        mine.activateSwapAdapter();
        vm.warp(vm.getBlockTimestamp() + 2 days);
        mine.activateSwapAdapter();
        assertEq(address(mine.swapAdapter()), address(replacement));
        assertEq(usdc.allowance(address(mine), address(swap)), 0);
        assertEq(usdc.allowance(address(mine), address(replacement)), 0);
        vm.prank(alice);
        mine.deployForRound(0, _tiles(0), USDC);
        vm.expectRevert();
        replacement.drain(usdc, address(mine), 1);
        assertEq(usdc.balanceOf(address(mine)), USDC);
    }

    function test_swapLyingAndOverspendAreAtomicAndPreserveRefunds() public {
        DishonestAdapter replacement = new DishonestAdapter();
        mine.setSwapAdapter(address(replacement));
        vm.warp(vm.getBlockTimestamp() + 2 days);
        mine.activateSwapAdapter();
        _freshBounds();
        vm.prank(alice);
        mine.deployForRound(0, _tiles(0), USDC);
        vm.prank(bob);
        mine.deployForRound(0, _tiles(1), USDC);
        MineHarness(payable(address(mine))).settleAccounting(0, false);
        uint256 balance = usdc.balanceOf(address(mine));
        uint256 liabilities = mine.totalUsdcLiabilities();
        for (uint256 mode; mode < 3; mode++) {
            replacement.setMode(mode);
            mine.executeBuys();
            assertEq(usdc.balanceOf(address(mine)), balance);
            assertEq(mine.totalUsdcLiabilities(), liabilities);
            assertEq(usdc.allowance(address(mine), address(replacement)), 0);
            assertEq(mine.hktClaimable(alice), 0);
        }
        vm.prank(alice);
        mine.claimUsdc();
        vm.prank(bob);
        mine.claimUsdc();
        assertEq(usdc.balanceOf(address(mine)), balance - 187 * USDC / 100);
    }

    function test_expiredOrUnmetBoundsKeepBudgetsPending() public {
        vm.prank(alice);
        mine.deployForRound(0, _tiles(0), USDC);
        vm.prank(bob);
        mine.deployForRound(0, _tiles(1), USDC);
        MineHarness(payable(address(mine))).settleAccounting(0, false);
        uint256 balance = usdc.balanceOf(address(mine));
        vm.warp(vm.getBlockTimestamp() + 1801);
        mine.executeBuys();
        assertEq(usdc.balanceOf(address(mine)), balance);
        _freshBounds();
        vm.prank(keeper);
        mine.setSwapBounds(address(hkt), 2000 ether, vm.getBlockTimestamp() + 1800);
        mine.executeBuys();
        assertEq(mine.pendingHktUsdc(), USDC / 100);
        assertEq(mine.hktClaimable(alice), 0);
        _freshBounds();
        mine.executeBuys();
        assertEq(mine.pendingHktUsdc(), 0);
        assertEq(mine.hktClaimable(alice), 10 ether);
        assertEq(usdc.allowance(address(mine), address(swap)), 0);
    }

    function test_largeRoundSettlementAndRewardsResumeWithoutDoubleCredit() public {
        _manyMiners(100);
        MineHarness(payable(address(mine))).settleAccounting(0, false);
        assertTrue(mine.settling());
        assertEq(burnPool.totalFundedUsdc(), 0);
        mine.setPaused(true);
        vm.expectRevert(InkGridMine.SettlementInProgress.selector);
        mine.voidRound();
        uint256 pool = mine.rewardPool();
        mine.syncRewards();
        assertEq(mine.rewardPool(), pool);
        while (mine.settling()) {
            uint256 beforePool = mine.rewardPool();
            mine.syncRewards();
            assertEq(mine.rewardPool(), beforePool);
            mine.processSettlement();
        }
        assertTrue(mine.roundSettled(1));
        assertEq(mine.protocolFeesAccrued(), USDC);
        assertEq(mine.pendingSettlementGem(), 0);
        assertEq(mine.totalUnrefined(), 1 ether);
        for (uint256 i; i < 100; i++) {
            address player = address(uint160(0x1000 + i));
            assertEq(mine.usdcClaimable(player), i % 2 == 0 ? 99 * USDC / 100 : 88 * USDC / 100);
        }
        mine.processSettlement();
        assertEq(burnPool.totalFundedUsdc(), 2 * USDC);
        assertEq(mine.pendingBuybackUsdc(), 2 * USDC);
        assertEq(mine.totalStakingFundedUsdc(), USDC / 4);
        assertEq(mine.usdcClaimable(address(0x1000)), 99 * USDC / 100);
        assertEq(mine.totalUsdcLiabilities(), usdc.balanceOf(address(mine)));
    }

    function test_largeTimeoutRefundResumesAndPaysExactlyOnce() public {
        _manyMiners(100);
        mine.setPaused(true);
        vm.warp(mine.closesAt() + TIMEOUT + 10);
        mine.voidRound();
        assertTrue(mine.refunding());
        while (mine.refunding()) mine.processSettlement();
        assertTrue(mine.roundVoided(1));
        assertEq(burnPool.totalFundedUsdc(), 0);
        assertEq(mine.totalStakingFundedUsdc(), 0);
        for (uint256 i; i < 100; i++) {
            address player = address(uint160(0x1000 + i));
            assertEq(mine.usdcClaimable(player), USDC);
            vm.prank(player);
            mine.claimUsdc();
        }
        assertEq(usdc.balanceOf(address(mine)), 0);
        assertEq(mine.totalUsdcLiabilities(), 0);
    }

    function test_hktBacklogAllocationUsesBoundedCursor() public {
        for (uint256 i; i < 70; i++) {
            vm.prank(alice);
            mine.deployForRound(0, _tiles(0), USDC);
            vm.prank(bob);
            mine.deployForRound(0, _tiles(1), USDC);
            MineHarness(payable(address(mine))).settleAccounting(0, false);
        }
        mine.executeBuys();
        assertEq(mine.hktRoundCursor(), 24);
        mine.executeBuys();
        assertEq(mine.hktRoundCursor(), 48);
        mine.executeBuys();
        assertEq(mine.hktRoundCursor(), 70);
        assertEq(mine.hktClaimable(alice), 700 ether);
        assertFalse(mine.hktAllocationPending());
        mine.executeBuys();
        assertEq(mine.hktClaimable(alice), 700 ether);
    }

    function test_hktAllocationResumesWithinLargeWinningTile() public {
        _manyMiners(100);
        MineHarness(payable(address(mine))).settleAccounting(0, false);
        while (mine.settling()) mine.processSettlement();
        mine.executeBuys();
        assertTrue(mine.hktAllocationPending());
        mine.executeBuys();
        assertTrue(mine.hktAllocationPending());
        mine.executeBuys();
        assertFalse(mine.hktAllocationPending());
        for (uint256 i; i < 100; i++) {
            assertEq(mine.hktClaimable(address(uint160(0x1000 + i))), i % 2 == 0 ? 10 ether : 0);
        }
    }

    function test_voidedRoundsDoNotBreakStreak() public {
        vm.prank(alice);
        mine.deployForRound(0, _tiles(0), USDC);
        MineHarness(payable(address(mine))).settleAccounting(0, false);
        for (uint256 i; i < 4; i++) {
            vm.prank(bob);
            mine.deployForRound(0, _tiles(1), USDC);
            vm.warp(mine.closesAt() + TIMEOUT + 10);
            mine.voidRound();
        }
        vm.prank(alice);
        mine.deployForRound(0, _tiles(0), USDC);
        MineHarness(payable(address(mine))).settleAccounting(0, false);
        assertEq(mine.streakOf(alice), 2);
    }

    function test_refiningSmallCreditsNeverCreateUnbackedClaims() public {
        MineHarness h = MineHarness(payable(address(mine)));
        h.creditForTest(alice, 9 ether);
        h.creditForTest(bob, 1 ether);
        vm.prank(alice);
        mine.claimTokens();
        h.creditForTest(carol, 1);
        assertLe(mine.unrefinedOf(bob) + mine.unrefinedOf(carol), mine.totalUnrefined());
        vm.prank(bob);
        mine.claimTokens();
        vm.prank(carol);
        mine.claimTokens();
        assertEq(mine.totalUnrefined(), 0);
        assertEq(mine.totalUnrefinedShares(), 0);
    }

    function test_stakingFullDayColdStorageGasAndPrincipalIsolation() public {
        vm.warp(1_800_000_000);
        vm.prank(alice);
        mine.stake(100 ether);
        uint256 pool = mine.rewardPool();
        mine.syncRewards();
        assertEq(mine.rewardPool(), pool);
        uint256 start = vm.getBlockTimestamp();
        usdc.transfer(address(mine), 1440 * USDC);
        for (uint256 i; i < 1440; i++) {
            vm.warp(start + i * 60);
            MineHarness(payable(address(mine))).seedStreamForTest(USDC);
        }
        vm.cool(address(mine));
        uint256 before = gasleft();
        vm.prank(alice);
        mine.unstake(100 ether);
        uint256 used = before - gasleft();
        emit log_named_uint("1440-stream unstake gas", used);
        assertLt(used, 500_000);
        assertEq(mine.totalStaked(), 0);
        assertEq(mine.stakeStreamCount(), 0);
        assertEq(mine.stakingRewardsOutstanding() + mine.stakingHoldUsdc(), 1440 * USDC);
    }

    function test_tenThousandStreamsExitRemainsBounded() public {
        vm.warp(1_800_000_000);
        vm.prank(alice);
        mine.stake(100 ether);
        uint256 start = vm.getBlockTimestamp();
        usdc.transfer(address(mine), 10000 * USDC);
        for (uint256 i; i < 10000; i++) {
            vm.warp(start + i);
            MineHarness(payable(address(mine))).seedStreamForTest(USDC);
        }
        vm.cool(address(mine));
        uint256 before = gasleft();
        vm.prank(alice);
        mine.unstake(100 ether);
        uint256 used = before - gasleft();
        emit log_named_uint("10000-stream unstake gas", used);
        assertLt(used, 500_000);
        assertEq(mine.stakingRewardsOutstanding() + mine.stakingHoldUsdc(), 10000 * USDC);
    }

    function test_stakingPrefixSumsMatchLinearVesting() public {
        vm.prank(alice);
        mine.stake(100 ether);
        uint256 start = vm.getBlockTimestamp();
        usdc.transfer(address(mine), 3 * USDC);
        MineHarness h = MineHarness(payable(address(mine)));
        h.seedStreamForTest(USDC);
        vm.warp(start + 6 hours);
        h.seedStreamForTest(2 * USDC);
        vm.warp(start + 18 hours);
        assertEq(mine.stakingRewardOf(alice), 175 * USDC / 100);
        assertEq(mine.unstreamedStakingUsdc(), 125 * USDC / 100);
        vm.warp(start + 24 hours);
        assertEq(mine.stakingRewardOf(alice), 250 * USDC / 100);
        assertEq(mine.stakeStreamCount(), 1);
        vm.warp(start + 30 hours);
        assertEq(mine.stakingRewardOf(alice), 3 * USDC);
        assertEq(mine.stakeStreamCount(), 0);
        vm.prank(alice);
        mine.claimStakingRewards();
        assertEq(mine.totalUsdcLiabilities(), 0);
    }

    function testFuzz_refineConservesCredits(uint96 a, uint96 b, uint96 c) public {
        uint256 aa = bound(a, 1, 100 ether);
        uint256 bb = bound(b, 1, 100 ether);
        uint256 cc = bound(c, 1, 100 ether);
        MineHarness h = MineHarness(payable(address(mine)));
        uint256 before = token.balanceOf(alice) + token.balanceOf(bob) + token.balanceOf(carol);
        h.creditForTest(alice, aa);
        h.creditForTest(bob, bb);
        vm.prank(alice);
        mine.claimTokens();
        uint256 reserve = mine.rewardPool();
        h.creditForTest(carol, cc);
        // Fractional shares below the smallest representable unit return to the reserve.
        uint256 dust = mine.rewardPool() + cc - reserve;
        assertEq(dust, mine.unrefinedShares(carol) == 0 ? cc : 0);
        assertEq(mine.unrefinedPrincipal(alice), 0);
        assertEq(mine.unrefinedPrincipal(bob), bb);
        assertEq(mine.unrefinedPrincipal(carol), cc - dust);
        assertLe(mine.unrefinedOf(bob) + mine.unrefinedOf(carol), mine.totalUnrefined());
        uint256 redistributed = aa / 10;
        uint256 devFee;
        uint256 bobGross = mine.unrefinedOf(bob);
        uint256 bobFee = (bb < bobGross ? bb : bobGross) / 10;
        if (dust == 0) redistributed += bobFee;
        else devFee = bobFee;
        uint256 bobBefore = token.balanceOf(bob);
        vm.prank(bob);
        mine.claimTokens();
        assertEq(token.balanceOf(bob), bobBefore + bobGross - bobFee);
        if (dust == 0) {
            uint256 carolGross = mine.totalUnrefined();
            devFee = (cc < carolGross ? cc : carolGross) / 10;
            uint256 carolBefore = token.balanceOf(carol);
            vm.prank(carol);
            mine.claimTokens();
            assertEq(token.balanceOf(carol), carolBefore + carolGross - devFee);
        } else {
            vm.prank(carol);
            vm.expectRevert(InkGridMine.NothingToClaim.selector);
            mine.claimTokens();
        }
        assertEq(token.balanceOf(admin), devFee);
        assertEq(mine.totalRefineFeesGem(), redistributed);
        assertEq(mine.unrefinedPrincipal(bob), 0);
        assertEq(mine.unrefinedPrincipal(carol), 0);
        assertEq(token.balanceOf(alice) + token.balanceOf(bob) + token.balanceOf(carol) - before + dust + devFee, aa + bb + cc);
        assertEq(mine.totalUnrefined(), 0);
        assertEq(mine.totalUnrefinedShares(), 0);
        assertEq(token.balanceOf(address(mine)), mine.rewardPool());
    }

    function _freshBounds() internal {
        vm.startPrank(keeper);
        mine.setSwapBounds(address(hkt), 1000 ether, vm.getBlockTimestamp() + 1800);
        mine.setSwapBounds(address(quotron), 10 ether, vm.getBlockTimestamp() + 1800);
        mine.setSwapBounds(address(token), 2000 ether, vm.getBlockTimestamp() + 1800);
        vm.stopPrank();
    }

    function _manyMiners(uint256 n) internal {
        for (uint256 i; i < n; i++) {
            address player = address(uint160(0x1000 + i));
            usdc.transfer(player, USDC);
            vm.startPrank(player);
            usdc.approve(address(mine), USDC);
            mine.deployForRound(0, _tiles(uint8(i % 2)), USDC);
            vm.stopPrank();
        }
    }

    function _tiles(uint8 tile) internal pure returns (uint8[] memory tiles) {
        tiles = new uint8[](1);
        tiles[0] = tile;
    }

    // Accounting fixtures isolate the external verifier. Real BLS vectors are tested separately.
    function _mockProof(bytes32 s, uint64 number) internal {
        vm.mockCall(address(mine.verifier()), abi.encodeCall(mine.verifier().verify, (abi.encode(s), number)), abi.encode(s));
    }

    function _closeAndReveal(bytes32 s) internal {
        vm.warp(mine.closesAt() + 10);
        _mockProof(s, mine.roundBeacon(mine.roundId()));
        mine.resolve(abi.encode(s));
    }

    function _play(address miner, bytes32 s) internal {
        vm.prank(miner);
        mine.deployForRound(0, _tiles(0), USDC / 10);
        _closeAndReveal(s);
    }

    function _preview(bytes32 s, uint256 id) internal view returns (uint8) {
        bytes32 seed = keccak256(abi.encode(s, block.chainid, address(mine), id));
        return uint8(uint256(keccak256(abi.encode(seed, mine.TILE_DOMAIN()))) % 25);
    }

    function _previewWinningTile(bytes32 s) internal view returns (uint8) {
        (uint256 id,,) = mine.currentWindow();
        return _preview(s, id);
    }

    function _totalUnrefinedNow() internal view returns (uint256) {
        return mine.unrefinedOf(alice) + mine.unrefinedOf(bob) + mine.unrefinedOf(carol);
    }
}
