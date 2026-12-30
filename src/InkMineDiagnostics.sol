// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {AutoMiner} from "./AutoMiner.sol";
import {BurnPool} from "./BurnPool.sol";
import {InkGridMine} from "./InkGridMine.sol";

/// @notice Optional read-only snapshots for a caller-selected InkMine deployment.
/// @dev No setup or permissions. All reads are bounded and use existing public getters.
contract InkMineDiagnostics {
    uint256 private constant QUICKNET_GENESIS = 1_692_803_367;

    enum Phase {
        Idle,
        Open,
        WaitingForProof,
        ProofReady,
        Expired,
        Settling,
        Refunding,
        Retired,
        Paused
    }

    struct RoundStatus {
        uint256 windowId;
        uint256 closesAt;
        uint256 endBlock;
        uint64 beacon;
        uint256 proofDueAt;
        uint256 proofDeadline;
        uint256 miners;
        uint256 settlementCursor;
        Phase phase;
        bool paused;
    }

    struct Reserve {
        uint256 balance;
        uint256 accounted;
        uint256 surplus;
        uint256 shortfall;
    }

    /// @notice Maintenance blocks entries but still exposes proof and settlement work.
    /// @dev The cursor counts miners processed for fees or refunds. Winner payouts may still be
    ///      running when the cursor reaches miners. Proof deadlines are inclusive, in Unix seconds.
    function roundStatus(InkGridMine mine) external view returns (RoundStatus memory s) {
        (s.windowId, s.closesAt,) = mine.currentWindow();
        // Older scheduled mines have no maintenance switch.
        try mine.paused() returns (bool value) { s.paused = value; } catch {}
        if (!mine.roundOpen()) {
            s.phase = mine.retired() ? Phase.Retired : s.paused ? Phase.Paused : Phase.Idle;
            return s;
        }

        s.endBlock = mine.endBlock();
        s.beacon = mine.roundBeacon(s.windowId);
        s.proofDueAt = QUICKNET_GENESIS + (uint256(s.beacon) - 1) * 3;
        s.proofDeadline = s.proofDueAt + mine.revealTimeout();
        s.miners = mine.roundMinerCount(s.windowId);
        bool settling = mine.settling();
        if (settling || mine.refunding()) {
            s.phase = settling ? Phase.Settling : Phase.Refunding;
            s.settlementCursor = mine.settlementCursor();
        } else if (block.number < s.endBlock && block.timestamp < s.closesAt) {
            s.phase = s.paused ? Phase.Paused : Phase.Open;
        } else if (block.timestamp < s.proofDueAt) {
            s.phase = Phase.WaitingForProof;
        } else {
            s.phase = block.timestamp <= s.proofDeadline ? Phase.ProofReady : Phase.Expired;
        }
    }

    /// @notice Mine balances in raw token units. The GEM calculation mirrors _syncRewards().
    /// @dev Only redeemable stake principal is held in the mine. Unallocated deposits can show
    ///      as surplus. This snapshot makes no claims about HKT, the prize vault or other assets.
    function reserves(InkGridMine mine) external view returns (Reserve memory usdc, Reserve memory gem) {
        usdc = _reserve(mine.usdc().balanceOf(address(mine)), mine.totalUsdcLiabilities());
        uint256 accounted = mine.rewardPool() + mine.motherlodePot() + mine.totalUnrefined() + mine.totalStaked()
            + mine.pendingSettlementGem();
        gem = _reserve(mine.gameToken().balanceOf(address(mine)), accounted);
    }

    /// @notice Prepaid USDC is held separately. This read is optional for mines without AutoMiner.
    function autoReserve(AutoMiner autoMiner) external view returns (Reserve memory) {
        return _reserve(autoMiner.usdc().balanceOf(address(autoMiner)), autoMiner.reserved());
    }

    /// @notice The Burn pool holds its own USDC, including held, unvested and unclaimed amounts.
    function burnReserve(BurnPool pool) external view returns (Reserve memory) {
        return _reserve(pool.usdc().balanceOf(address(pool)), pool.totalFundedUsdc() - pool.totalClaimedUsdc());
    }

    function _reserve(uint256 balance, uint256 accounted) private pure returns (Reserve memory r) {
        r.balance = balance;
        r.accounted = accounted;
        if (balance >= accounted) r.surplus = balance - accounted;
        else r.shortfall = accounted - balance;
    }
}
