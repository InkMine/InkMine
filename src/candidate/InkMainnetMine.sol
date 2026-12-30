// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {InkGridConfig as C} from "../InkGridConfig.sol";
import {InkGridMine} from "../InkGridMine.sol";

interface IOpeningAdapter {
    function gem() external view returns (address);
    function mine() external view returns (address);
}

interface IOpeningGem {
    function decimals() external view returns (uint8);
    function totalSupply() external view returns (uint256);
}

/// @dev Six equal budgets, denominated in GEM base units. No admin or price inputs.
library MainnetEmission {
    uint256 internal constant RESERVE = 90_000 ether;
    uint256 internal constant STEP = 15_000 ether;

    function next(uint256 released) internal pure returns (uint256) {
        if (released >= RESERVE) return 0;
        // stage is at most 5. The remainder is positive even at an exact boundary.
        unchecked {
            uint256 stage = released / STEP;
            uint256 rate = uint256(1.2 ether) >> stage;
            uint256 remaining = (stage + 1) * STEP - released;
            return rate < remaining ? rate : remaining;
        }
    }
}

/// @dev Read-only preflight. No owner, approvals or custody. Deployed once by the candidate.
/// It verifies wiring and funding. Identity, bytecode and price checks also belong in the release review.
contract InkOpeningCheck {
    error NotReady();

    function verify() external view {
        InkGridMine mine = InkGridMine(payable(msg.sender));
        IOpeningAdapter adapter = IOpeningAdapter(address(mine.swapAdapter()));
        if (
            mine.rewardPool() + mine.gemReleased() < MainnetEmission.RESERVE
                || mine.prizeVault().mine() != msg.sender || adapter.mine() != msg.sender
                || adapter.gem() != address(mine.gameToken()) || mine.keeper() == mine.owner()
                || mine.keeper() == mine.protocolFeeRecipient() || mine.owner() == mine.protocolFeeRecipient()
        ) revert NotReady();
    }
}

/// @notice Ink-only review candidate. Does not change the V5 deployment or its emission table.
/// @dev Starts paused. The dedicated owner may be a single signer or a contract wallet.
contract InkMainnetMine is InkGridMine {
    InkOpeningCheck private immutable opening = new InkOpeningCheck();

    constructor(
        address gem,
        address vault,
        address adapter,
        address governance,
        address treasury,
        address relayer,
        uint256 minimumPerTile
    ) InkGridMine(gem, C.HKT_INK, C.QUOTRON_INK, C.USDC_INK, vault, adapter, treasury, relayer, 60, 256, minimumPerTile) {
        if (
            block.chainid != C.INK_MAINNET_CHAIN_ID || governance == address(0) || adapter.code.length == 0
                || msg.sender == governance || msg.sender == treasury || msg.sender == relayer
                || governance == relayer || governance == treasury || treasury == relayer || minimumPerTile == 0
                || prizeVault.quotron() != C.QUOTRON_INK || IOpeningGem(gem).decimals() != 18
        ) revert BadValue();
        // Hookit can burn a rounding remainder at genesis. Reconcile the mint and burn logs separately.
        uint256 supply = IOpeningGem(gem).totalSupply();
        if (supply < MainnetEmission.RESERVE || supply > 100_000 ether) revert BadValue();
        owner = governance;
        paused = true;
        emit MaintenanceChanged(true);
    }

    function _beforeResume() internal view override {
        opening.verify();
    }

    function emissionRateAt(uint256 released) public pure override returns (uint256) {
        return MainnetEmission.next(released);
    }
}
