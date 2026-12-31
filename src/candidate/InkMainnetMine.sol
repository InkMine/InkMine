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

/// @dev Bound preflight and purchase policy. No approvals, custody or arbitrary calls.
contract InkOpeningCheck {
    error NotReady();
    error NotOwner();
    error BadPolicy();
    error TooEarly();

    InkGridMine public immutable parent = InkGridMine(payable(msg.sender));
    address public pendingOwner;
    uint256 public ownerDeadline;
    event OwnerNominated(address indexed nominee, uint256 deadline);
    event NominationCancelled(address indexed nominee);

    function nominateOwner(address nominee) external {
        if (msg.sender != parent.owner()) revert NotOwner();
        _checkNominee(nominee);
        pendingOwner = nominee;
        ownerDeadline = block.timestamp + 7 days;
        emit OwnerNominated(nominee, ownerDeadline);
    }

    function _checkNominee(address nominee) private view {
        if (nominee == address(0) || nominee == parent.owner() || nominee == parent.keeper()
            || nominee == parent.protocolFeeRecipient() || nominee == address(parent)
            || nominee == address(this)) revert BadPolicy();
    }

    function cancelOwnerTransfer() external {
        if (msg.sender != parent.owner()) revert NotOwner();
        emit NominationCancelled(pendingOwner);
        delete pendingOwner;
        delete ownerDeadline;
    }

    function consumeNomination(address nominee) external {
        if (msg.sender != address(parent) || pendingOwner != nominee || block.timestamp > ownerDeadline) revert NotOwner();
        _checkNominee(nominee);
        delete pendingOwner;
        delete ownerDeadline;
    }

    struct Policy {
        uint64 threshold;
        uint16 rounds;
    }
    Policy private gem = Policy(50e6, 30);
    Policy private quotron = Policy(5e6, 10);

    event PurchasePolicyChanged(bool indexed isGem, uint64 thresholdUsdc, uint16 maxRounds);

    /// @notice Threshold is in USDC base units. A change never resets an existing wait.
    function setPurchasePolicy(bool isGem, uint64 thresholdUsdc, uint16 maxRounds) external {
        if (msg.sender != parent.owner()) revert NotOwner();
        if (thresholdUsdc < 10_000 || thresholdUsdc > 10_000e6 || maxRounds == 0 || maxRounds > 1440) {
            revert BadPolicy();
        }
        if (isGem) gem = Policy(thresholdUsdc, maxRounds);
        else quotron = Policy(thresholdUsdc, maxRounds);
        emit PurchasePolicyChanged(isGem, thresholdUsdc, maxRounds);
    }

    function _settled() private view returns (uint256) {
        (,, uint256 played) = parent.currentWindow();
        return played - parent.voidedRounds() - (parent.roundOpen() ? 1 : 0);
    }

    function _age(uint256 settled, uint256 first) private pure returns (uint256) {
        return first == 0 || first > settled ? 0 : settled - first + 1;
    }

    function purchaseStatus() external view returns (
        uint256 gemThresholdUsdc, uint256 gemMaxRounds, uint256 gemRounds,
        uint256 quotronThresholdUsdc, uint256 quotronMaxRounds, uint256 quotronRounds
    ) {
        uint256 settled = _settled();
        return (
            gem.threshold, gem.rounds, parent.pendingBuybackUsdc() == 0 ? 0 : _age(settled, parent.firstBuybackRound()),
            quotron.threshold, quotron.rounds,
            parent.pendingQuotronUsdc() == 0 ? 0 : _age(settled, parent.firstQuotronRound())
        );
    }

    // The caller uses the actual input budget. A failed check leaves all USDC pending.
    function requireDue(address token, uint256 amount) external view {
        if (token == C.HKT_INK) return;
        bool isGem = token != C.QUOTRON_INK;
        Policy memory rule = isGem ? gem : quotron;
        if (amount >= rule.threshold) return;
        uint256 first = isGem ? parent.firstBuybackRound() : parent.firstQuotronRound();
        if (_age(_settled(), first) < rule.rounds) revert TooEarly();
    }

    function verify() external view {
        InkGridMine mine = parent;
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
    InkOpeningCheck public immutable opening = new InkOpeningCheck();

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

    event OwnershipTransferred(address indexed oldOwner, address indexed newOwner);

    function acceptOwnership() external {
        opening.consumeNomination(msg.sender);
        emit OwnershipTransferred(owner, msg.sender);
        owner = msg.sender;
        _cancelAdapter();
        _clearQuotes();
    }

    function _beforeRetire() internal view override {
        if (!paused) revert BadValue();
    }

    function _beforeBuy(address token, uint256 amount) internal view override {
        opening.requireDue(token, amount);
    }

    /// @notice Approve the vault for exactly amount. Only the sender's tokens can be donated.
    function donate(uint8 kind, uint256 amount) external nonReentrant {
        prizeVault.collectDonation(msg.sender, kind, amount);
        if (kind == 0) motherlodePot += amount;
        else if (kind == 1) motherlodeHktPot += amount;
        else _maybeOpenJackpotDraw();
    }

    function _beforeResume() internal view override {
        opening.verify();
    }

    function emissionRateAt(uint256 released) public pure override returns (uint256) {
        return MainnetEmission.next(released);
    }
}
