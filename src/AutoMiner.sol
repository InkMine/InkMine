// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

interface IAutoMine {
    function deployForRound(uint256 expected, uint8[] calldata tiles, uint256 amount) external;
    function currentWindow() external view returns (uint256 id, uint256 deadline, uint256 played);
    function retired() external view returns (bool);
    function paused() external view returns (bool);
}

interface IAutoCurrency {
    function transferFrom(address from, address to, uint256 value) external returns (bool);
    function transfer(address to, uint256 value) external returns (bool);
    function approve(address spender, uint256 value) external returns (bool);
    function balanceOf(address player) external view returns (uint256);
}

/// @notice Fixed-tile, prepaid plans for one mine. A relayer cannot choose amounts,
/// beneficiaries or tiles. A skipped window never consumes a prepaid entry.
contract AutoMiner {
    IAutoMine public immutable mine;
    IAutoCurrency public immutable usdc;
    address public executing;
    uint256 public reserved;
    struct Plan {
        uint8[] tiles;
        uint256 cost;
        uint256 last;
        uint256 remaining;
        uint256 total;
        address prev;
        address next;
    }
    mapping(address => Plan) private plans;
    // Oldest last execution first. New and renewed plans go to the back.
    address public head;
    address private tail;
    bool private busy;
    error InvalidPlan();
    error InvalidWindow();
    error TransferFailed();
    event Started(address indexed player, uint256 rounds, uint256 perRound, uint8[] tiles);
    event Played(address indexed player, uint256 indexed id, uint256 remaining);
    event ToppedUp(address indexed player, uint256 extraRounds, uint256 amount);
    event Stopped(address indexed player, uint256 refund);

    constructor(address currency) {
        mine = IAutoMine(msg.sender);
        usdc = IAutoCurrency(currency);
    }

    modifier guarded() {
        if (busy) revert InvalidPlan();
        busy = true;
        _;
        busy = false;
    }

    function plan(address player) external view returns (
        uint8[] memory tiles, uint256 cost, uint256 last, uint256 remaining, uint256 total
    ) {
        Plan storage p = plans[player];
        return (p.tiles, p.cost, p.last, p.remaining, p.total);
    }

    function start(uint256 expected, uint8[] calldata tiles, uint256 perTile, uint256 rounds) external guarded {
        Plan storage p = plans[msg.sender];
        if (p.remaining != 0 || rounds < 2 || rounds > 100 || perTile == 0 ||
            tiles.length == 0 || tiles.length > 25) revert InvalidPlan();
        if (expected <= p.last) revert InvalidWindow();
        uint256 cost = perTile * tiles.length;
        _deposit(cost * rounds);
        p.tiles = tiles;
        p.cost = cost;
        p.remaining = rounds;
        p.total = rounds;
        emit Started(msg.sender, rounds, cost, tiles);
        // The mine validates the exact window and unique tile set atomically.
        _play(msg.sender, expected);
    }

    /// @notice Add prepaid entries to the caller's live plan. Tiles, cost, queue order
    /// and the last played window stay unchanged. At most 100 entries may be outstanding.
    function topUp(uint256 extraRounds) external guarded {
        Plan storage p = plans[msg.sender];
        if (p.remaining == 0 || extraRounds == 0 || extraRounds > 100 - p.remaining) revert InvalidPlan();
        if (mine.paused() || mine.retired()) revert InvalidWindow();
        uint256 amount = p.cost * extraRounds;
        _deposit(amount);
        p.remaining += extraRounds;
        p.total += extraRounds;
        emit ToppedUp(msg.sender, extraRounds, amount);
    }

    function _deposit(uint256 amount) private {
        uint256 beforeBal = usdc.balanceOf(address(this));
        if (!usdc.transferFrom(msg.sender, address(this), amount) ||
            usdc.balanceOf(address(this)) != beforeBal + amount) revert TransferFailed();
        reserved += amount;
    }

    function stop() external guarded {
        Plan storage p = plans[msg.sender];
        if (p.remaining == 0) revert InvalidPlan();
        _unlink(msg.sender);
        uint256 refund = p.cost * p.remaining;
        p.remaining = 0;
        reserved -= refund;
        if (!usdc.transfer(msg.sender, refund)) revert TransferFailed();
        emit Stopped(msg.sender, refund);
    }

    function due() public view returns (uint256 id, uint256 deadline) {
        if (head == address(0) || mine.retired() || mine.paused()) return (0, 0);
        (id, deadline,) = mine.currentWindow();
        if (block.timestamp >= deadline || plans[head].last >= id) return (0, 0);
    }

    /// @notice Permissionless. Anyone may pay gas to advance the bounded queue.
    function run(uint256 expected, uint256 limit) external guarded {
        (uint256 id,) = due();
        if (id == 0 || expected != id) revert InvalidWindow();
        if (limit == 0 || limit > 3) revert InvalidPlan();
        for (uint256 i; i < limit && head != address(0) && plans[head].last < id; ++i) {
            address player = head;
            _unlink(player);
            _play(player, id);
        }
    }

    function _play(address player, uint256 id) private {
        Plan storage p = plans[player];
        p.last = id;
        p.remaining--;
        reserved -= p.cost;
        executing = player;
        if (!usdc.approve(address(mine), p.cost)) revert TransferFailed();
        mine.deployForRound(id, p.tiles, p.cost);
        executing = address(0);
        emit Played(player, id, p.remaining);
        if (p.remaining > 0) {
            p.prev = tail;
            if (tail == address(0)) head = player;
            else plans[tail].next = player;
            tail = player;
        }
    }

    function _unlink(address player) private {
        Plan storage p = plans[player];
        if (p.prev == address(0)) head = p.next;
        else plans[p.prev].next = p.next;
        if (p.next == address(0)) tail = p.prev;
        else plans[p.next].prev = p.prev;
        p.prev = address(0);
        p.next = address(0);
    }
}
