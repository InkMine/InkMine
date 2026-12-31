// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

interface IReloadAsset {
    function balanceOf(address account) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function approve(address spender, uint256 amount) external returns (bool);
    function allowance(address holder, address spender) external view returns (uint256);
}

interface IReloadMine {
    function usdc() external view returns (IReloadAsset);
    function gameToken() external view returns (IReloadAsset);
    function hkt() external view returns (IReloadAsset);
    function quotron() external view returns (IReloadAsset);
    function minDeployPerTile() external view returns (uint256);
    function currentWindow() external view returns (uint256 id, uint256 deadline, uint256 played);
    function roundOpen() external view returns (bool);
    function endBlock() external view returns (uint256);
    function paused() external view returns (bool);
    function retired() external view returns (bool);
    function settling() external view returns (bool);
    function refunding() external view returns (bool);
    function deployForRound(uint256 expected, uint8[] calldata tiles, uint256 amount) external;
    function usdcClaimable(address account) external view returns (uint256);
    function hktClaimable(address account) external view returns (uint256);
    function unrefinedOf(address account) external view returns (uint256);
    function unrefinedPrincipal(address account) external view returns (uint256);
    function availablePower(address account) external view returns (uint256);
    function claimUsdc() external;
    function claimTokens() external;
    function claimHkt() external;
    function enterDraw(uint256 epoch, uint256 amount) external;
}

interface IReloadRegistry {
    function setActive(bool active) external;
}

/// @notice One non-upgradeable mining account per wallet. The mine treats this account as
/// its own player, including its streak, Power, prize tickets and unrefined GEM.
/// @dev Only start and topUp can debit the owner. All other executions spend only credited
/// USDC and the account's mine refunds. Stray transfers can be withdrawn but never auto-spent.
contract ReloadMiner {
    uint256 public constant MAX_ROUNDS = 1000;
    address public immutable owner;
    IReloadMine public immutable mine;
    IReloadRegistry public immutable factory;
    IReloadAsset public immutable usdc;
    IReloadAsset public immutable gem;
    IReloadAsset public immutable hkt;
    IReloadAsset public immutable quotron;

    uint8[] private fixedTiles;
    uint256 private price;
    uint256 private lastPlayed;
    uint256 private left;
    uint256 private limit;
    bool private suspended;
    bool private busy;
    uint256 private version;
    uint256 private credited;

    error NotOwner();
    error Busy();
    error InvalidPlan();
    error InvalidWindow();
    error TransferFailed();

    event Started(uint256 indexed revision, uint256 rounds, uint256 perTile, uint8[] tiles);
    event Played(uint256 indexed id, uint256 indexed revision, uint256 amount, uint256 remaining);
    event Funded(uint256 amount);
    event PlanPaused(uint256 indexed revision, bool paused);
    event Stopped(uint256 indexed revision);
    event Paid(address indexed token, uint256 amount);
    event Reloaded(uint256 refund);

    constructor(address owner_, IReloadMine mine_) {
        if (owner_ == address(0)) revert InvalidPlan();
        owner = owner_;
        mine = mine_;
        factory = IReloadRegistry(msg.sender);
        usdc = mine_.usdc();
        gem = mine_.gameToken();
        hkt = mine_.hkt();
        quotron = mine_.quotron();
    }

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    modifier guarded() {
        if (busy) revert Busy();
        busy = true;
        _;
        busy = false;
    }

    function plan()
        external
        view
        returns (
            uint8[] memory tiles,
            uint256 perTile,
            uint256 last,
            uint256 remaining,
            uint256 total,
            bool paused,
            uint256 revision
        )
    {
        return (fixedTiles, price, lastPlayed, left, limit, suspended, version);
    }

    /// @notice USDC amounts and Power use six decimals. GEM, HKT and QUOTRON use eighteen.
    function funds()
        external
        view
        returns (
            uint256 cash,
            uint256 pendingUsdc,
            uint256 grossGem,
            uint256 principalGem,
            uint256 pendingHkt,
            uint256 availablePower,
            uint256 prizeBalance
        )
    {
        return (
            credited,
            mine.usdcClaimable(address(this)),
            mine.unrefinedOf(address(this)),
            mine.unrefinedPrincipal(address(this)),
            mine.hktClaimable(address(this)),
            mine.availablePower(address(this)),
            quotron.balanceOf(address(this))
        );
    }

    /// @notice USDC sent directly rather than deposited. It cannot extend a plan.
    function surplus() external view returns (uint256) {
        return usdc.balanceOf(address(this)) - credited;
    }

    /// @notice Amount is the new deposit in micro-USDC. The cap includes the first play.
    /// All validation and funding revert together if the chosen window has closed.
    function start(uint256 expected, uint8[] calldata tiles, uint256 perTile, uint256 rounds, uint256 amount)
        external
        onlyOwner
        guarded
    {
        if (
            left != 0 || rounds == 0 || rounds > MAX_ROUNDS || tiles.length == 0 || tiles.length > 25 || perTile == 0
                || perTile < mine.minDeployPerTile()
        ) revert InvalidPlan();
        // The original mine atomically rejects duplicate and out-of-range tiles.
        fixedTiles = tiles;
        price = perTile;
        limit = rounds;
        left = rounds;
        suspended = false;
        ++version;
        if (amount != 0) _deposit(amount);
        emit Started(version, rounds, perTile, tiles);
        _play(expected, version);
        if (left != 0) factory.setActive(true);
    }

    function topUp(uint256 amount) external onlyOwner guarded {
        if (left == 0 || amount == 0 || mine.retired()) revert InvalidPlan();
        _deposit(amount);
        if (!suspended) factory.setActive(true);
    }

    function _deposit(uint256 amount) private {
        uint256 beforeBal = usdc.balanceOf(address(this));
        if (!usdc.transferFrom(owner, address(this), amount) || usdc.balanceOf(address(this)) != beforeBal + amount) {
            revert TransferFailed();
        }
        credited += amount;
        emit Funded(amount);
    }

    function pause() external onlyOwner guarded {
        if (left == 0 || suspended) revert InvalidPlan();
        _suspend();
    }

    function _suspend() private {
        suspended = true;
        factory.setActive(false);
        emit PlanPaused(++version, true);
    }

    function resume() external onlyOwner guarded {
        if (left == 0 || !suspended || mine.retired() || mine.paused()) revert InvalidPlan();
        suspended = false;
        factory.setActive(true);
        emit PlanPaused(++version, false);
    }

    /// @notice Cancel future plays now. An already played round may settle later.
    /// Its eventual refund remains withdrawable even if the mine has retired.
    function stop() external onlyOwner guarded {
        if (left == 0) revert InvalidPlan();
        left = 0;
        suspended = false;
        factory.setActive(false);
        emit Stopped(++version);
        _withdraw();
    }

    function withdraw() external onlyOwner guarded {
        if (left != 0 && !suspended) {
            if (!mine.paused() && !mine.retired()) revert InvalidPlan();
            _suspend();
        } else {
            ++version;
        }
        _withdraw();
    }

    function _withdraw() private {
        // A late or unavailable settlement must never trap idle USDC.
        try mine.claimUsdc() {} catch {}
        credited = 0;
        _pay(usdc);
    }

    function claimTokens() external onlyOwner guarded {
        if (mine.unrefinedOf(address(this)) != 0) mine.claimTokens();
        _pay(gem);
    }

    function claimHkt() external onlyOwner guarded {
        if (mine.hktClaimable(address(this)) != 0) mine.claimHkt();
        _pay(hkt);
    }

    function enterDraw(uint256 epoch, uint256 amount) external onlyOwner guarded {
        mine.enterDraw(epoch, amount);
    }

    function claimQuotron() external onlyOwner guarded {
        _pay(quotron);
    }

    function _pay(IReloadAsset asset) private {
        uint256 amount = asset.balanceOf(address(this));
        if (amount == 0) return;
        if (!asset.transfer(owner, amount)) revert TransferFailed();
        emit Paid(address(asset), amount);
    }

    function _funded() private view returns (bool) {
        return credited + mine.usdcClaimable(address(this)) >= price * fixedTiles.length;
    }

    /// @notice The registry can omit depleted plans after settlement. A top-up re-lists them.
    function depleted() external view returns (bool) {
        if (left == 0 || suspended || mine.refunding() || mine.settling()) return false;
        (uint256 id,,) = mine.currentWindow();
        return id > lastPlayed && !_funded();
    }

    /// @notice Revision binds an execution to the owner's plan, expected to the current window.
    function due() public view returns (uint256 id, uint256 deadline, uint256 revision) {
        if (left == 0 || suspended || mine.retired() || mine.paused() || mine.settling() || mine.refunding()) {
            return (0, 0, version);
        }
        (id, deadline,) = mine.currentWindow();
        // Mirror the mine's dual time and block deadline.
        // forge-lint: disable-next-line(block-timestamp)
        if (
            lastPlayed >= id || block.timestamp >= deadline || (mine.roundOpen() && block.number >= mine.endBlock())
                || !_funded()
        ) return (0, 0, version);
        return (id, deadline, version);
    }

    function run(uint256 expected, uint256 revision) external guarded {
        _play(expected, revision);
    }

    function _play(uint256 expected, uint256 revision) private {
        (uint256 id,, uint256 current) = due();
        if (id == 0 || expected != id || revision != current) revert InvalidWindow();
        uint256 cost = price * fixedTiles.length;
        uint256 balance = usdc.balanceOf(address(this));
        uint256 refund = mine.usdcClaimable(address(this));
        if (refund != 0) {
            mine.claimUsdc();
            balance += refund;
            if (usdc.balanceOf(address(this)) != balance) revert TransferFailed();
            credited += refund;
            emit Reloaded(refund);
        }
        lastPlayed = id;
        --left;
        credited -= cost;
        if (left == 0) factory.setActive(false);
        if (!usdc.approve(address(mine), cost)) revert TransferFailed();
        mine.deployForRound(id, fixedTiles, cost);
        if (usdc.balanceOf(address(this)) != balance - cost || usdc.allowance(address(this), address(mine)) != 0) {
            revert TransferFailed();
        }
        emit Played(id, revision, cost, left);
    }
}

/// @notice Immutable account registry. No administrator, shared pot or upgrade path.
/// Active addresses are an unordered set. Pin pagination to a block because removal swaps the tail.
contract ReloadMinerFactory is IReloadRegistry {
    uint256 public constant VERSION = 1;
    IReloadMine public immutable mine;
    mapping(address => address) public accountOf;
    mapping(address => bool) public registered;
    address[] public activeAt;
    mapping(address => uint256) private position;
    error AlreadyCreated();
    error UnknownAccount();
    error InvalidBatch();
    event Created(address indexed owner, address indexed account);
    event ActiveChanged(address indexed account, bool active);
    event BatchPlayed(uint256 indexed id, uint8 successMask);

    constructor(address mine_) {
        if (mine_.code.length == 0) revert UnknownAccount();
        mine = IReloadMine(mine_);
    }

    function create() external returns (address account) {
        if (accountOf[msg.sender] != address(0)) revert AlreadyCreated();
        account = address(new ReloadMiner(msg.sender, mine));
        accountOf[msg.sender] = account;
        registered[account] = true;
        emit Created(msg.sender, account);
    }

    function activeCount() external view returns (uint256) {
        return activeAt.length;
    }

    function setActive(bool active) external {
        if (!registered[msg.sender]) revert UnknownAccount();
        if (active) {
            if (position[msg.sender] != 0) return;
            activeAt.push(msg.sender);
            position[msg.sender] = activeAt.length;
            emit ActiveChanged(msg.sender, true);
        } else {
            _remove(msg.sender);
        }
    }

    function _remove(address account) private {
        uint256 index = position[account];
        if (index == 0) return;
        uint256 length = activeAt.length;
        if (index != length) {
            address tail = activeAt[length - 1];
            activeAt[index - 1] = tail;
            position[tail] = index;
        }
        activeAt.pop();
        delete position[account];
        emit ActiveChanged(account, false);
    }

    function prune(address account) external {
        if (position[account] != 0 && ReloadMiner(account).depleted()) _remove(account);
    }

    /// @notice Permissionless bounded batch. Failure for one account never consumes another's funds.
    /// A set bit means the corresponding submitted account played exactly once.
    function runBatch(uint256 expected, address[] calldata accounts, uint256[] calldata revisions)
        external
        returns (uint8 successMask)
    {
        uint256 n = accounts.length;
        if (n == 0 || n > 3 || revisions.length != n || expected == 0 || gasleft() < 100_000 + 3_750_000 * n) {
            revert InvalidBatch();
        }
        for (uint8 i; i < n; ++i) {
            if (!registered[accounts[i]]) continue;
            try ReloadMiner(accounts[i]).run{gas: 3_600_000}(expected, revisions[i]) {
                // Each submitted position owns one of the low three bits.
                // forge-lint: disable-next-line(incorrect-shift)
                successMask |= uint8(1) << i;
            } catch {}
        }
        emit BatchPlayed(expected, successMask);
    }
}
