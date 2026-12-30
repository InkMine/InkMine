// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {InkGridConfig} from "./InkGridConfig.sol";
import {RewardStreams} from "./RewardStreams.sol";

interface IBurnMine {
    function retired() external view returns (bool);
    function paused() external view returns (bool);
}

interface IPoolToken {
    function balanceOf(address) external view returns (uint256);
    function transferFrom(address, address, uint256) external returns (bool);
    function transfer(address, uint256) external returns (bool);
}

interface IBurnableGem is IPoolToken {
    function totalSupply() external view returns (uint256);
    function burn(uint256 amount) external;
}

/// @notice Permanent, nontransferable Burn positions. The mine funds this pool solely from
/// settled losing deployments. No owner, withdrawal, swap, or administrative funding mechanism.
contract BurnPool {
    using RewardStreams for RewardStreams.Book;

    uint256 private constant SCALE = 1e36;
    address public constant BURN_SINK = address(0xdead);
    IBurnMine public immutable mine;
    IBurnableGem public immutable gameToken;
    IPoolToken public immutable usdc;
    uint256 public immutable startedAt = block.timestamp;
    bool public immutable useBurnSink;

    uint256 public totalBurned;
    uint256 public totalFundedUsdc;
    uint256 public totalClaimedUsdc;
    uint256 public heldUsdc;
    mapping(address => uint256) public burnedOf;
    RewardStreams.Book private streams;
    uint256 private rewardPerGem;
    mapping(address => uint256) private paid;
    mapping(address => uint256) private accrued;
    uint256 private locked = 1;

    event Funded(uint256 indexed roundId, uint256 amount);
    event StreamStarted(uint256 amount, uint256 start);
    event Burned(address indexed account, uint256 amount);
    event Claimed(address indexed account, uint256 amount);
    error NotMine();
    error Retired();
    error Paused();
    error BadValue();
    error TransferFailed();
    error NothingToClaim();
    error Reentrant();

    modifier nonReentrant() {
        if (locked != 1) revert Reentrant();
        locked = 2;
        _;
        locked = 1;
    }

    constructor(address gem, address currency) {
        mine = IBurnMine(msg.sender);
        gameToken = IBurnableGem(gem);
        usdc = IPoolToken(currency);
        // Legacy test GEM has no burn method. Select the mode once, never on a failed user burn.
        // A token that silently accepts an unknown call still has to pass the supply checks below.
        bool sink;
        if (block.chainid == InkGridConfig.INK_SEPOLIA_CHAIN_ID || block.chainid == 31337) {
            (bool supported,) = gem.call(abi.encodeCall(IBurnableGem.burn, (0)));
            sink = !supported;
        }
        useBurnSink = sink;
    }

    /// @dev The immutable mine grants only the exact per-round allowance. Donations are never credited.
    function fund(uint256 roundId, uint256 amount) external nonReentrant {
        if (msg.sender != address(mine)) revert NotMine();
        if (amount == 0) revert BadValue();
        _pull(usdc, address(this), amount);
        totalFundedUsdc += amount;
        emit Funded(roundId, amount);
        if (totalBurned == 0) heldUsdc += amount;
        else _start(amount);
    }

    /// @notice Burn wallet GEM, or send to 0xdead on test networks with legacy GEM only.
    /// If no positions exist, the first burn starts a fresh 24-hour stream of the held USDC.
    function burn(uint256 amount) external nonReentrant {
        if (amount == 0) revert BadValue();
        if (mine.retired()) revert Retired();
        if (mine.paused()) revert Paused();
        _checkpoint(msg.sender);
        if (useBurnSink) {
            _pull(gameToken, BURN_SINK, amount);
        } else {
            uint256 beforeBal = _pull(gameToken, address(this), amount);
            uint256 supply = gameToken.totalSupply();
            gameToken.burn(amount);
            if (gameToken.totalSupply() != supply - amount || gameToken.balanceOf(address(this)) != beforeBal) {
                revert TransferFailed();
            }
        }
        burnedOf[msg.sender] += amount;
        totalBurned += amount;
        if (heldUsdc != 0) {
            uint256 amountHeld = heldUsdc;
            heldUsdc = 0;
            _start(amountHeld);
        }
        emit Burned(msg.sender, amount);
    }

    function earned(address account) external view returns (uint256) {
        uint256 rpt = rewardPerGem;
        if (totalBurned != 0) rpt += streams.pending() * SCALE / totalBurned;
        return accrued[account] + burnedOf[account] * (rpt - paid[account]) / SCALE;
    }

    function unstreamedUsdc() external view returns (uint256) {
        return streams.unstreamed();
    }

    function claim() external nonReentrant {
        _checkpoint(msg.sender);
        uint256 amount = accrued[msg.sender];
        if (amount == 0) revert NothingToClaim();
        accrued[msg.sender] = 0;
        totalClaimedUsdc += amount;
        if (!usdc.transfer(msg.sender, amount)) revert TransferFailed();
        emit Claimed(msg.sender, amount);
    }

    function _pull(IPoolToken token, address to, uint256 amount) private returns (uint256 beforeBal) {
        beforeBal = token.balanceOf(to);
        if (!token.transferFrom(msg.sender, to, amount) || token.balanceOf(to) != beforeBal + amount) {
            revert TransferFailed();
        }
    }

    function _start(uint256 amount) private {
        streams.add(amount);
        emit StreamStarted(amount, block.timestamp);
    }

    function _checkpoint(address account) private {
        // Funding alone never changes the denominator. Only a burn changes it, after this checkpoint.
        if (totalBurned != 0) rewardPerGem += streams.checkpoint() * SCALE / totalBurned;
        accrued[account] += burnedOf[account] * (rewardPerGem - paid[account]) / SCALE;
        paid[account] = rewardPerGem;
    }
}
