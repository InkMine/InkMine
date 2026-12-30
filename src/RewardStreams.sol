// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {InkGridConfig} from "./InkGridConfig.sol";

/// @dev Independent 24-hour linear contributions, aggregated before rounding to USDC units.
/// Prefix sums and binary search keep settlement and claiming bounded even with many streams.
library RewardStreams {
    struct Stream {
        uint256 start;
        uint256 cumulativeAmount;
        uint256 cumulativeWeightedStart;
    }

    struct Book {
        Stream[] entries;
        uint256 first;
        uint256 accounted;
    }

    function add(Book storage self, uint256 amount) internal {
        uint256 length = self.entries.length;
        uint256 cumulative = amount;
        uint256 weighted = amount * block.timestamp;
        if (length > self.first) {
            Stream storage last = self.entries[length - 1];
            cumulative += last.cumulativeAmount;
            weighted += last.cumulativeWeightedStart;
            if (last.start == block.timestamp) {
                last.cumulativeAmount = cumulative;
                last.cumulativeWeightedStart = weighted;
                return;
            }
        }
        self.entries.push(Stream(block.timestamp, cumulative, weighted));
    }

    function _maturedEnd(Book storage self) private view returns (uint256) {
        uint256 low = self.first;
        uint256 high = self.entries.length;
        if (block.timestamp < InkGridConfig.STAKE_STREAM_DURATION) return low;
        uint256 cutoff = block.timestamp - InkGridConfig.STAKE_STREAM_DURATION;
        while (low < high) {
            uint256 mid = low + (high - low) / 2;
            if (self.entries[mid].start <= cutoff) low = mid + 1;
            else high = mid;
        }
        return low;
    }

    function count(Book storage self) internal view returns (uint256) {
        return self.entries.length - _maturedEnd(self);
    }

    function _vested(Book storage self) private view returns (uint256) {
        uint256 length = self.entries.length;
        if (length == self.first) return 0;
        uint256 end = _maturedEnd(self);
        uint256 matured;
        uint256 maturedWeighted;
        if (end > self.first) {
            Stream storage lastMatured = self.entries[end - 1];
            matured = lastMatured.cumulativeAmount;
            maturedWeighted = lastMatured.cumulativeWeightedStart;
        }
        Stream storage latest = self.entries[length - 1];
        uint256 active = latest.cumulativeAmount - matured;
        uint256 weighted = latest.cumulativeWeightedStart - maturedWeighted;
        return matured + (block.timestamp * active - weighted) / InkGridConfig.STAKE_STREAM_DURATION;
    }

    function pending(Book storage self) internal view returns (uint256) {
        return _vested(self) - self.accounted;
    }

    function checkpoint(Book storage self) internal returns (uint256 newly) {
        uint256 vested = _vested(self);
        newly = vested - self.accounted;
        self.accounted = vested;
    }

    function unstreamed(Book storage self) internal view returns (uint256) {
        uint256 length = self.entries.length;
        return length == self.first ? 0 : self.entries[length - 1].cumulativeAmount - _vested(self);
    }

    /// @dev Called only after checkpointing the last withdrawing staker.
    function park(Book storage self) internal returns (uint256 remaining) {
        uint256 length = self.entries.length;
        if (length > self.first) remaining = self.entries[length - 1].cumulativeAmount - self.accounted;
        self.first = length;
        self.accounted = 0;
    }
}
