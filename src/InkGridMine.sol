// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {BurnPool} from "./BurnPool.sol";
import {RewardStreams} from "./RewardStreams.sol";
import {AutoMiner} from "./AutoMiner.sol";
import {InkGridConfig} from "./InkGridConfig.sol";
import {ISwapAdapter} from "./interfaces/ISwapAdapter.sol";
import {QuicknetVerifier} from "./drand/QuicknetVerifier.sol";
import {PrizeVault} from "./PrizeVault.sol";

interface IERC20Mine {
    function balanceOf(address account) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function approve(address spender, uint256 amount) external returns (bool);
}

/// @title InkGridMine
/// @notice Scheduled mine: 5x5 fee-return rounds, reserved-pool emission, HKT slice, QUOTRON jackpot.
/// Winning-tile token, motherlode, and HKT rewards are shared pro-rata by deploy on that tile.
/// USDC refunds stay per miner. This is fee-return, not a losers-pay-winners pot.
/// @dev Quicknet proofs are public. The quote keeper has no exclusive draw privileges.
///      This contract is unaudited. Owner and keeper cannot withdraw miner USDC, mined rewards, the
///      reserved reward pool, staked GEM, or staking USDC.
contract InkGridMine {
    using RewardStreams for RewardStreams.Book;

    uint256 internal constant TILE_COUNT = InkGridConfig.TILE_COUNT;
    uint256 internal constant BPS = InkGridConfig.BPS;
    address public constant BURN_SINK = address(0xdead);

    bytes32 public constant TILE_DOMAIN = keccak256("INKGRID_TILE");
    bytes32 public constant MOTHERLODE_DOMAIN = keccak256("INKGRID_MOTHERLODE");
    bytes32 internal constant JACKPOT_DOMAIN = keccak256("INKGRID_JACKPOT");

    // Constructor-only token bindings. Using storage avoids repeating 32-byte literals in the runtime.
    IERC20Mine public gameToken;
    IERC20Mine public hkt;
    IERC20Mine public quotron;
    IERC20Mine public usdc;
    PrizeVault public prizeVault;
    AutoMiner public autoMiner;
    BurnPool public burnPool;

    address public owner;
    address public keeper;
    address public protocolFeeRecipient;
    ISwapAdapter public swapAdapter;

    uint256 public roundBlocks;
    uint256 public revealTimeout;
    uint256 public minDeployPerTile;

    // roundId is the last funded window. Empty windows require no transaction.
    uint256 private idleSince = block.timestamp;
    uint256 private idleBase;
    uint256[] public playedRounds;
    bool public retired;
    bool public paused;
    bool public purchasesPaused;
    uint256 public roundId;
    bool public roundOpen;
    uint256 public startBlock;
    uint256 public endBlock;
    QuicknetVerifier public verifier = new QuicknetVerifier();
    uint256 internal constant GENESIS = 1692803367;
    uint256 internal constant ENTRY_SECONDS = 60;
    uint256 public closesAt;
    mapping(uint256 => uint64) public roundBeacon;
    mapping(uint256 => uint64) public drawBeacon;
    mapping(address => uint256) public powerOf;
    /// @notice Remaining funded settlements with double Power, including a live round.
    uint256 public powerBoostRemaining;
    mapping(uint256 => bool) public drawVoided;
    mapping(address => uint256) public lastEntry;

    uint256 public rewardPool;
    uint256 public motherlodePot;
    uint256 public motherlodeHktPot;
    uint256 public gemReleased;
    uint256 public totalUnrefined;
    uint256 public unrefinedIndex; // Gross GEM = shares * index / SHARE_SCALE, except for final rounding dust.
    uint256 public totalUnrefinedShares;

    uint256 public protocolFeesAccrued;
    uint256 public pendingHktUsdc;
    uint256 public pendingMotherlodeHktUsdc;
    // A stamp is meaningful only while that budget is nonzero. Record the first
    // funded settlement, even when a large settlement completes in several calls.
    uint256 public firstQuotronRound;
    uint256 public firstBuybackRound;
    uint256 public pendingQuotronUsdc;
    uint256 public pendingBuybackUsdc;
    uint256 public stakingHoldUsdc;
    uint256 public carriedHktUsdc;
    uint256 public totalUsdcLiabilities;

    uint256 public totalStaked;
    uint256 public totalStakingFundedUsdc;
    uint256 public totalRefineFeesGem; // Cumulative GEM redistributed to other holders, for Refine APR.
    uint256 public rewardPerTokenStored;
    uint256 public lastStakingUpdate;
    uint256 public stakingRewardsOutstanding;

    RewardStreams.Book private stakeStreams;

    uint256 public jackpotFillEpoch;
    uint256 public drawClosesAt;
    bool public jackpotDrawOpen;
    address public lastJackpotWinner;
    uint256 public lastJackpotPaid;

    mapping(uint256 => uint256) public roundDeployed;
    mapping(uint256 => uint8) public winningTileOf;
    mapping(uint256 => bool) public roundSettled;
    mapping(uint256 => bool) public roundVoided;
    mapping(uint256 => bool) public motherlodeHitOf;
    mapping(uint256 => uint256) public roundHktUsdc;
    mapping(uint256 => bool) public roundHktAllocated;
    mapping(uint256 => mapping(uint8 => uint256)) public tileDeployed;
    mapping(uint256 => mapping(uint8 => address[])) internal tileMiners;
    mapping(uint256 => address[]) internal roundMiners;
    mapping(uint256 => mapping(address => mapping(uint8 => uint256))) public minerTileDeploy;
    mapping(uint256 => mapping(address => uint256)) public minerRoundDeploy;
    mapping(uint256 => mapping(address => uint8)) public minerTilesCovered;

    mapping(address => uint256) public usdcClaimable;
    mapping(address => uint256) public hktClaimable;
    mapping(address => uint256) public stakedOf;
    mapping(address => uint256) internal userRewardPerTokenPaid;
    mapping(address => uint256) internal stakingRewards;
    mapping(address => uint256) public unrefinedShares;
    /// @notice Direct miner and Motherlode credits since the last claim, excluding fee distributions.
    mapping(address => uint256) public unrefinedPrincipal;
    mapping(address => uint256) public streakOf;
    mapping(address => uint256) public lastPlayedRound;

    mapping(uint256 => mapping(address => uint256)) public ticketWeight;
    struct Entry { address player; uint256 through; }
    mapping(uint256 => Entry[]) internal entries;
    mapping(uint256 => uint256) public epochTotalWeight;

    uint256[] internal pendingHktRounds;

    uint256 internal constant BATCH_SIZE = 24;
    uint256 internal constant SHARE_SCALE = 1e36;
    uint256 internal constant ADAPTER_DELAY = 2 days;
    address public proposedAdapter;
    uint256 public adapterReadyAt;
    mapping(address => uint256) public minOutputPerUsdc;
    mapping(address => uint256) public quoteValidUntil;
    uint256 public voidedRounds;
    mapping(address => uint256) internal lastPlayedSequence;
    bool public settling;
    bool public refunding;
    uint256 public settlementCursor;
    uint256 public pendingSettlementGem;

    struct Settlement {
        uint256 protocol;
        uint256 buyback;
        uint256 burn;
        uint256 hktBudget;
        uint256 quotronBudget;
        uint256 motherHktBudget;
        uint256 staking;
        uint256 minerReward;
        uint256 motherGem;
        uint256 motherHkt;
        uint256 paidMiner;
        uint256 paidGem;
        uint256 creditedMotherGem;
        uint256 paidHkt;
        uint256 winnerCursor;
        bool feesDone;
    }
    Settlement internal settlement;
    uint256 public hktRoundCursor;

    struct HktBatch {
        uint256 end;
        uint256 budget;
        uint256 bought;
        uint256 remaining;
        uint256 slice;
        uint256 paid;
        uint256 minerCursor;
        bool roundStarted;
    }
    HktBatch internal hktBatch;
    uint256 private locked = 1;

    event KeeperUpdated(address indexed keeper);
    event ProtocolFeeRecipientUpdated(address indexed recipient);
    event SwapAdapterUpdated(address indexed adapter);
    event Retired();
    event MaintenanceChanged(bool paused);
    event PurchasesPaused(bool paused);
    event AdapterCancelled(address indexed adapter);
    event QuicknetProof(bytes32 indexed domain, uint256 indexed id, uint64 beacon, bytes signature);
    event PowerEntered(uint256 indexed epoch, address indexed player, uint256 power);
    event RoundOpened(uint256 indexed roundId, uint256 startBlock, uint256 endBlock);
    event Deployed(uint256 indexed roundId, address indexed miner, uint256 amountPerTile, uint8[] tiles);
    event RoundSettled(
        uint256 indexed roundId,
        uint8 winningTile,
        bool motherlodeHit,
        uint256 roundReward,
        uint256 motherlodePaid,
        uint256 motherlodeHktPaid,
        uint256 protocolFee
    );
    event RoundVoided(uint256 indexed roundId);
    event MinerSettled(uint256 indexed roundId, address indexed miner, uint256 refund, uint256 power);
    event MinerReward(uint256 indexed roundId, address indexed miner, uint256 gem, uint256 motherGem, uint256 motherHkt);
    event MinerHkt(uint256 indexed roundId, address indexed miner, uint256 amount);
    event UsdcClaimed(address indexed miner, uint256 amount);
    event TokensClaimed(address indexed miner, uint256 payout, uint256 refineFee);
    event RefineFeePaid(address indexed recipient, uint256 amount);
    event HktClaimed(address indexed miner, uint256 amount);
    event HktBought(uint256 usdcSpent, uint256 hktBought);
    event MotherlodeHktBought(uint256 usdcSpent, uint256 hktBought);
    event QuotronBought(uint256 usdcSpent, uint256 quotronBought);
    event BuybackExecuted(uint256 usdcSpent, uint256 tokensBought);
    event BuyDeferred(bytes32 indexed kind, uint256 usdcAmount);
    event JackpotDrawOpened(uint256 indexed epoch, uint256 closes, uint256 totalWeight);
    event JackpotPaid(uint256 indexed epoch, address indexed winner, uint256 amount);
    event JackpotDrawVoided(uint256 indexed epoch);
    event ProtocolFeesClaimed(address indexed recipient, uint256 amount);
    event RewardsSynced(uint256 added, uint256 rewardPool);
    event StakingHoldAccrued(uint256 amount, uint256 totalHeld);
    event StakeStreamStarted(uint256 amount, uint256 start);
    event Staked(address indexed account, uint256 amount);
    event StakingFunded(uint256 indexed roundId, uint256 amount);
    event Unstaked(address indexed account, uint256 amount);
    event StakingRewardClaimed(address indexed account, uint256 amount);

    event AdapterProposed(address indexed adapter, uint256 readyAt);
    event SwapBoundsUpdated(address indexed token, uint256 minimumPerUsdc, uint256 validUntil);
    error SettlementInProgress();
    error InvalidSwap();
    error AdapterNotReady();
    error NotOwner();
    error NotKeeper();
    error NotProtocol();
    error Reentrant();
    error RoundClosed();
    error RoundStillOpen();
    error BadTiles();
    error BadValue();
    error RevealTooEarly();
    error RevealTooLate();
    error VoidTooEarly();
    error NothingToClaim();
    error TransferFailed();
    error ZeroAddress();
    error DrawNotOpen();

    function _requireOwner() private view {
        if (msg.sender != owner) revert NotOwner();
    }

    modifier onlyOwner() {
        _requireOwner();
        _;
    }

    modifier onlyKeeper() {
        if (msg.sender != keeper) revert NotKeeper();
        _;
    }

    function _lock() private {
        if (locked != 1) revert Reentrant();
        locked = 2;
    }

    modifier nonReentrant() {
        _lock();
        _;
        _unlock();
    }

    function _unlock() private {
        locked = 1;
    }

    constructor(
        address gameToken_,
        address hkt_,
        address quotron_,
        address usdc_,
        address prizeVault_,
        address swapAdapter_,
        address protocolFeeRecipient_,
        address keeper_,
        uint256 roundBlocks_,
        uint256 revealTimeout_,
        uint256 minDeployPerTile_
    ) {
        if (
            gameToken_ == address(0) || hkt_ == address(0) || quotron_ == address(0) || usdc_ == address(0)
                || prizeVault_ == address(0) || swapAdapter_ == address(0) || protocolFeeRecipient_ == address(0)
                || keeper_ == address(0)
        ) revert ZeroAddress();

        gameToken = IERC20Mine(gameToken_);
        hkt = IERC20Mine(hkt_);
        quotron = IERC20Mine(quotron_);
        usdc = IERC20Mine(usdc_);
        autoMiner = new AutoMiner(usdc_);
        burnPool = new BurnPool(gameToken_, usdc_);
        prizeVault = PrizeVault(prizeVault_);
        swapAdapter = ISwapAdapter(swapAdapter_);
        protocolFeeRecipient = protocolFeeRecipient_;
        keeper = keeper_;
        owner = msg.sender;
        roundBlocks = roundBlocks_ == 0 ? InkGridConfig.DEFAULT_ROUND_BLOCKS : roundBlocks_;
        revealTimeout = revealTimeout_ == 0 ? InkGridConfig.DEFAULT_REVEAL_TIMEOUT : revealTimeout_;
        minDeployPerTile = minDeployPerTile_;
        unrefinedIndex = 1 ether;
        jackpotFillEpoch = 1;
        lastStakingUpdate = block.timestamp;

        _syncRewards();
    }

    receive() external payable {
        revert TransferFailed();
    }

    // -------------------------------------------------------------------------
    // Owner / keeper config. No path withdraws miner USDC, rewards, the pool,
    // staked GEM, or staking USDC.
    // -------------------------------------------------------------------------

    function setKeeper(address keeper_) external onlyOwner {
        if (keeper_ == address(0)) revert ZeroAddress();
        if (keeper_ == owner || keeper_ == protocolFeeRecipient) revert BadValue();
        _clearQuotes();
        keeper = keeper_;
        emit KeeperUpdated(keeper_);
    }

    function setProtocolFeeRecipient(address recipient_) external onlyOwner {
        if (recipient_ == address(0)) revert ZeroAddress();
        if (recipient_ == owner || recipient_ == keeper) revert BadValue();
        protocolFeeRecipient = recipient_;
        emit ProtocolFeeRecipientUpdated(recipient_);
    }

    function setSwapAdapter(address adapter_) external onlyOwner {
        if (adapter_.code.length == 0) revert ZeroAddress();
        proposedAdapter = adapter_;
        adapterReadyAt = block.timestamp + ADAPTER_DELAY;
        emit AdapterProposed(adapter_, adapterReadyAt);
    }

    /// @notice Stop purchases without stopping mining, claims, or distribution of purchased HKT.
    function setPurchasesPaused(bool value) external onlyOwner {
        if (purchasesPaused == value) revert BadValue();
        purchasesPaused = value;
        _clearQuotes();
        emit PurchasesPaused(value);
    }

    function cancelSwapAdapter() external onlyOwner {
        _cancelAdapter();
    }

    function _cancelAdapter() internal {
        if (proposedAdapter == address(0)) return;
        emit AdapterCancelled(proposedAdapter);
        proposedAdapter = address(0);
        adapterReadyAt = 0;
    }

    function activateSwapAdapter() external onlyOwner nonReentrant {
        if (proposedAdapter == address(0) || block.timestamp < adapterReadyAt) revert AdapterNotReady();
        _approveUsdc(address(swapAdapter), 0);
        swapAdapter = ISwapAdapter(proposedAdapter);
        proposedAdapter = address(0);
        adapterReadyAt = 0;
        _clearQuotes();
        emit SwapAdapterUpdated(address(swapAdapter));
    }

    function _clearQuotes() internal {
        delete quoteValidUntil[address(hkt)];
        delete quoteValidUntil[address(quotron)];
        delete quoteValidUntil[address(gameToken)];
    }

    function _approveUsdc(address spender, uint256 amount) internal {
        if (!usdc.approve(spender, amount)) revert TransferFailed();
    }

    /// @notice Keeper supplies a net-output floor from an independently checked quote.
    /// Quotes expire; unset or stale bounds leave budgets pending. They are not an oracle.
    function setSwapBounds(address token, uint256 minimumPerUsdc, uint256 validUntil) external onlyKeeper {
        if (purchasesPaused) revert InvalidSwap();
        if (token != address(hkt) && token != address(quotron) && token != address(gameToken)) revert BadValue();
        if (minimumPerUsdc == 0 || validUntil <= block.timestamp || validUntil > block.timestamp + 30 minutes) {
            revert BadValue();
        }
        minOutputPerUsdc[token] = minimumPerUsdc;
        quoteValidUntil[token] = validUntil;
        emit SwapBoundsUpdated(token, minimumPerUsdc, validUntil);
    }

    function _beforeBuy(address, uint256) internal view virtual {}

    /// @dev Self-call makes token movements and allowance changes atomic on a caught swap failure.
    function checkedSwap(uint256 amount, address token, address recipient) external returns (uint256 received) {
        if (msg.sender != address(this) || purchasesPaused) revert InvalidSwap();
        uint256 minimum = amount * minOutputPerUsdc[token] / 1e6;
        if (minimum == 0 || block.timestamp > quoteValidUntil[token]) revert InvalidSwap();
        _beforeBuy(token, amount);
        uint256 inputBefore = usdc.balanceOf(address(this));
        uint256 outputBefore = IERC20Mine(token).balanceOf(recipient);
        _approveUsdc(address(swapAdapter), 0);
        _approveUsdc(address(swapAdapter), amount);
        // The HKT and GEM hooks and the QUOTRON venue may all run in a single route.
        // Keep a finite per-buy cap. Any failure leaves the original USDC budget pending.
        swapAdapter.swapExactTokensForTokens{gas: 1_500_000}(address(usdc), amount, token, minimum, recipient);
        _approveUsdc(address(swapAdapter), 0);
        received = IERC20Mine(token).balanceOf(recipient) - outputBefore;
        if (received < minimum || usdc.balanceOf(address(this)) != inputBefore - amount) revert InvalidSwap();
    }

    function _beforeRetire() internal view virtual {}

    /// @notice Close entry only. No funds move and every existing claim remains available.
    function retire() external onlyOwner {
        if (roundOpen || jackpotDrawOpen) revert RoundStillOpen();
        _beforeRetire();
        retired = true;
        emit Retired();
    }

    /// @dev Standalone production candidates may require funding and bindings before resuming.
    function _beforeResume() internal view virtual {}

    /// @notice Gate new entries only. No active round or prize deadline is ever changed.
    /// Cancel a displayed idle window so old signed entries cannot land on resumption.
    function setPaused(bool value) external onlyOwner {
        if (retired || paused == value) revert BadValue();
        if (!value) _beforeResume();
        if (!roundOpen) {
            if (value) (idleBase,,) = currentWindow();
            else idleSince = block.timestamp;
        }
        paused = value;
        emit MaintenanceChanged(value);
    }

    function currentWindow() public view returns (uint256 id, uint256 deadline, uint256 played) {
        played = playedRounds.length;
        if (roundOpen || retired) return (roundId, closesAt, played);
        if (paused) return (idleBase + 1, 0, played);
        uint256 offset = (block.timestamp - idleSince) / roundBlocks + 1;
        return (idleBase + offset, idleSince + offset * roundBlocks, played);
    }

    // Ink produces one block per second. Also enforce a time cap if blocks stall.
    // Round 1 was published at GENESIS. Wait at least two extra periods after entry closes.
    function _beacon(uint256 close) internal pure returns (uint64) {
        return uint64((close - GENESIS) / 3 + 4);
    }

    function _verify(uint64 beacon, bytes calldata proof, uint256 id, bytes32 domain)
        internal returns (bytes32)
    {
        uint256 due = GENESIS + (uint256(beacon) - 1) * 3;
        if (block.timestamp < due) revert RevealTooEarly();
        if (block.timestamp > due + revealTimeout) revert RevealTooLate();
        bytes32 random = verifier.verify(proof, beacon);
        emit QuicknetProof(domain, id, beacon, proof);
        return keccak256(abi.encode(random, block.chainid, address(this), id));
    }

    function _expired(uint64 beacon) internal view returns (bool) {
        return block.timestamp > GENESIS + (uint256(beacon) - 1) * 3 + revealTimeout;
    }

    /// @notice One read for an idle relayer. Zero beacon means no proof is due.
    function upkeep() external view returns (uint256 nowAt, uint64 mineBeacon, uint64 prizeBeacon,
        bool processing, bool buys, bool allocating) {
        return (block.timestamp, roundOpen ? roundBeacon[roundId] : 0,
            jackpotDrawOpen ? drawBeacon[jackpotFillEpoch] : 0, settling || refunding,
            pendingHktUsdc | pendingMotherlodeHktUsdc | pendingQuotronUsdc | pendingBuybackUsdc != 0,
            hktAllocationPending());
    }

    function syncRewards() external nonReentrant {
        _syncRewards();
    }

    // -------------------------------------------------------------------------
    // Play
    // -------------------------------------------------------------------------

    /// @notice Bind a wallet submission to its displayed window. Zero opts into the inclusion window.
    function deployForRound(uint256 expected, uint8[] calldata tiles, uint256 amount) external nonReentrant {
        if (retired || paused) revert RoundClosed();
        uint256 n = tiles.length;
        if (n == 0 || n > TILE_COUNT) revert BadTiles();
        if (amount == 0 || amount % n != 0) revert BadValue();
        uint256 amountPerTile = amount / n;
        if (amountPerTile < minDeployPerTile) revert BadValue();

        if (settling || refunding) revert SettlementInProgress();
        if (!roundOpen) _openRound();
        if ((expected != 0 && expected != roundId) || block.number >= endBlock || block.timestamp >= closesAt) revert RoundClosed();

        _pullExact(usdc, amount);

        address player = msg.sender == address(autoMiner) ? autoMiner.executing() : msg.sender;
        uint256 id = roundId;
        if (minerRoundDeploy[id][player] == 0) roundMiners[id].push(player);
        uint256 seen;
        for (uint256 i = 0; i < n; i++) {
            uint8 tile = tiles[i];
            uint256 bit = uint256(1) << tile;
            if (tile >= TILE_COUNT || (seen & bit) != 0) revert BadTiles();
            seen |= bit;
            if (minerTileDeploy[id][player][tile] == 0) {
                tileMiners[id][tile].push(player);
                minerTilesCovered[id][player] += 1;
            }
            minerTileDeploy[id][player][tile] += amountPerTile;
            tileDeployed[id][tile] += amountPerTile;
        }

        minerRoundDeploy[id][player] += amount;
        roundDeployed[id] += amount;
        totalUsdcLiabilities += amount;
        emit Deployed(id, player, amountPerTile, tiles);
    }

    function resolve(bytes calldata proof) external nonReentrant {
        if (settling || refunding) revert SettlementInProgress();
        if (!roundOpen) revert RoundClosed();
        bytes32 seed = _verify(roundBeacon[roundId], proof, roundId, TILE_DOMAIN);
        uint8 tile = uint8(uint256(keccak256(abi.encode(seed, TILE_DOMAIN))) % TILE_COUNT);
        bool hit = uint256(keccak256(abi.encode(seed, MOTHERLODE_DOMAIN))) % InkGridConfig.MOTHERLODE_MODULUS == 0;
        _settle(tile, hit);
    }

    function voidRound() external nonReentrant {
        if (settling || refunding) revert SettlementInProgress();
        if (!roundOpen) revert RoundClosed();
        if (!_expired(roundBeacon[roundId])) revert VoidTooEarly();
        refunding = true;
        settlementCursor = 0;
        _processRefunds();
    }

    function processSettlement() external nonReentrant {
        if (refunding) _processRefunds();
        else if (settling) _processSettlement();
    }

    function _processRefunds() internal {
        address[] storage miners = roundMiners[roundId];
        uint256 stop = settlementCursor + BATCH_SIZE;
        if (stop > miners.length) stop = miners.length;
        for (uint256 i = settlementCursor; i < stop; i++) {
            usdcClaimable[miners[i]] += minerRoundDeploy[roundId][miners[i]];
        }
        settlementCursor = stop;
        if (stop == miners.length) {
            refunding = false;
            roundOpen = false;
            idleSince = block.timestamp;
            roundVoided[roundId] = true;
            voidedRounds++;
            emit RoundVoided(roundId);
        }
    }

    function claimUsdc() external nonReentrant {
        uint256 amount = usdcClaimable[msg.sender];
        if (amount == 0) revert NothingToClaim();
        usdcClaimable[msg.sender] = 0;
        _payUsdc(amount);
        emit UsdcClaimed(msg.sender, amount);
    }

    function _payUsdc(uint256 amount) internal {
        totalUsdcLiabilities -= amount;
        _pay(usdc, msg.sender, amount);
    }

    function _pay(IERC20Mine token, address recipient, uint256 amount) internal {
        if (!token.transfer(recipient, amount)) revert TransferFailed();
    }

    function _pullExact(IERC20Mine token, uint256 amount) internal {
        uint256 beforeBal = token.balanceOf(address(this));
        if (!token.transferFrom(msg.sender, address(this), amount)) revert TransferFailed();
        if (token.balanceOf(address(this)) != beforeBal + amount) revert TransferFailed();
    }

    function stake(uint256 amount) external nonReentrant {
        if (retired || paused) revert RoundClosed();
        if (amount == 0) revert BadValue();
        _updateStaking(msg.sender);
        _pullExact(gameToken, amount);
        stakedOf[msg.sender] += amount;
        totalStaked += amount;

        if (stakingHoldUsdc > 0) {
            uint256 held = stakingHoldUsdc;
            stakingHoldUsdc = 0;
            _startStakeStream(held);
        }
        emit Staked(msg.sender, amount);
    }

    function unstake(uint256 amount) external nonReentrant {
        if (amount == 0 || amount > stakedOf[msg.sender]) revert BadValue();
        _updateStaking(msg.sender);

        stakedOf[msg.sender] -= amount;
        totalStaked -= amount;
        if (totalStaked == 0) {
            _parkUnstreamedStaking();
        }

        _pay(gameToken, msg.sender, amount);
        emit Unstaked(msg.sender, amount);
    }

    function claimStakingRewards() external nonReentrant {
        _updateStaking(msg.sender);
        uint256 amount = stakingRewards[msg.sender];
        if (amount == 0) revert NothingToClaim();
        stakingRewards[msg.sender] = 0;
        stakingRewardsOutstanding -= amount;
        _payUsdc(amount);
        emit StakingRewardClaimed(msg.sender, amount);
    }

    function syncStaking() external nonReentrant {
        _updateStaking(address(0));
    }

    function claimTokens() external nonReentrant {
        if (settling) revert SettlementInProgress();
        uint256 actual = unrefinedOf(msg.sender);
        if (actual == 0) revert NothingToClaim();

        uint256 shares = unrefinedShares[msg.sender];
        unrefinedShares[msg.sender] = 0;
        totalUnrefinedShares -= shares;

        // Shares continue to earn until claimed. A fee distribution never increases the fee basis.
        uint256 principal = unrefinedPrincipal[msg.sender];
        delete unrefinedPrincipal[msg.sender];
        if (principal > actual) principal = actual; // Cap the basis to the backed amount after rounding.
        uint256 fee = (principal * InkGridConfig.REFINE_FEE_BPS) / BPS;
        uint256 payout = actual - fee;
        if (totalUnrefinedShares == 0) {
            // No other position can receive the fee. Close the ledger including all backed dust.
            totalUnrefined = 0;
            unrefinedIndex = 1 ether;
            if (fee != 0) {
                address recipient = protocolFeeRecipient;
                _pay(gameToken, recipient, fee);
                emit RefineFeePaid(recipient, fee);
            }
        } else {
            totalUnrefined -= payout;
            totalRefineFeesGem += fee;
            unrefinedIndex = (totalUnrefined * SHARE_SCALE) / totalUnrefinedShares;
        }

        _pay(gameToken, msg.sender, payout);
        emit TokensClaimed(msg.sender, payout, fee);
    }

    function claimHkt() external nonReentrant {
        uint256 amount = hktClaimable[msg.sender];
        if (amount == 0) revert NothingToClaim();
        hktClaimable[msg.sender] = 0;
        _pay(hkt, msg.sender, amount);
        emit HktClaimed(msg.sender, amount);
    }

    function claimProtocolFees() external nonReentrant {
        if (msg.sender != protocolFeeRecipient) revert NotProtocol();
        uint256 amount = protocolFeesAccrued;
        if (amount == 0) revert NothingToClaim();
        protocolFeesAccrued = 0;
        _payUsdc(amount);
        emit ProtocolFeesClaimed(msg.sender, amount);
    }

    /// @notice Anyone can try the deferred buys. Failures leave USDC pending and never touch refunds.
    function executeBuys() external nonReentrant {
        if (settling || refunding) revert SettlementInProgress();
        for (uint256 leg; leg < 4; ++leg) _buy(leg);
        _maybeOpenJackpotDraw();
    }

    /// @notice Power uses six decimal places. Timed-out entries are automatically spendable again.
    function availablePower(address player) public view returns (uint256) {
        uint256 prior = lastEntry[player];
        return powerOf[player] + (drawVoided[prior] ? ticketWeight[prior][player] : 0);
    }

    function enterDraw(uint256 epoch, uint256 amount) external nonReentrant {
        if (retired || paused) revert RoundClosed();
        if (epoch != jackpotFillEpoch || (jackpotDrawOpen && block.timestamp >= drawClosesAt)) revert RoundClosed();
        uint256 available = availablePower(msg.sender);
        if (amount == 0 || amount > available) revert BadValue();
        powerOf[msg.sender] = available - amount;
        lastEntry[msg.sender] = epoch;
        ticketWeight[epoch][msg.sender] += amount;
        uint256 total = epochTotalWeight[epoch] + amount;
        epochTotalWeight[epoch] = total;
        entries[epoch].push(Entry(msg.sender, total));
        emit PowerEntered(epoch, msg.sender, amount);
        _maybeOpenJackpotDraw();
    }

    function resolveJackpot(bytes calldata proof) external nonReentrant {
        if (!jackpotDrawOpen) revert DrawNotOpen();
        uint256 epoch = jackpotFillEpoch;
        bytes32 seed = _verify(drawBeacon[epoch], proof, epoch, JACKPOT_DOMAIN);
        uint256 pick = uint256(keccak256(abi.encode(seed, JACKPOT_DOMAIN))) % epochTotalWeight[epoch];
        Entry[] storage list = entries[epoch];
        uint256 lo;
        uint256 hi = list.length;
        while (lo < hi) {
            uint256 mid = (lo + hi) / 2;
            if (list[mid].through > pick) hi = mid;
            else lo = mid + 1;
        }
        address winner = list[lo].player;
        uint256 prize = InkGridConfig.QUOTRON_UNIT;
        prizeVault.payWinner(winner, prize);
        lastJackpotWinner = winner;
        lastJackpotPaid = prize;
        jackpotDrawOpen = false;
        jackpotFillEpoch++;
        emit JackpotPaid(epoch, winner, prize);
    }

    function voidJackpotDraw() external nonReentrant {
        if (!jackpotDrawOpen) revert DrawNotOpen();
        uint256 epoch = jackpotFillEpoch;
        if (!_expired(drawBeacon[epoch])) revert VoidTooEarly();
        jackpotDrawOpen = false;
        drawVoided[epoch] = true;
        jackpotFillEpoch++;
        emit JackpotDrawVoided(epoch);
    }

    // -------------------------------------------------------------------------
    // Views
    // -------------------------------------------------------------------------

    /// @notice Gross pending GEM, including already refined distributions, for legacy clients.
    function unrefinedOf(address miner) public view returns (uint256) {
        uint256 shares = unrefinedShares[miner];
        if (shares == 0) return 0;
        return shares == totalUnrefinedShares ? totalUnrefined : (shares * unrefinedIndex) / SHARE_SCALE;
    }

    function tileMinerCount(uint256 id, uint8 tile) external view returns (uint256) {
        return tileMiners[id][tile].length;
    }

    function roundMinerCount(uint256 id) external view returns (uint256) {
        return roundMiners[id].length;
    }

    function joinedRound(uint256 id, address miner) external view returns (bool) {
        return minerRoundDeploy[id][miner] != 0;
    }

    function quotronJackpotBalance() public view returns (uint256) {
        return prizeVault.quotronBalance();
    }

    function getTileTotals(uint256 id) external view returns (uint256[25] memory totals) {
        for (uint8 i = 0; i < 25; i++) {
            totals[i] = tileDeployed[id][i];
        }
    }

    function getTileMinerCounts(uint256 id) external view returns (uint256[25] memory counts) {
        for (uint8 i = 0; i < 25; i++) {
            counts[i] = tileMiners[id][i].length;
        }
    }

    function getMinerTileDeploys(uint256 id, address miner) external view returns (uint256[25] memory amounts) {
        for (uint8 i = 0; i < 25; i++) {
            amounts[i] = minerTileDeploy[id][miner][i];
        }
    }

    /// @notice Total GEM release rate for the current tranche, clocked by GEM already released.
    function currentEmissionRate() public view returns (uint256) {
        return emissionRateAt(gemReleased);
    }

    function emissionRateAt(uint256 released) public pure virtual returns (uint256) {
        if (released < InkGridConfig.EMISSION_T1_END) return InkGridConfig.EMISSION_T1_RATE;
        if (released < InkGridConfig.EMISSION_T2_END) return InkGridConfig.EMISSION_T2_RATE;
        if (released < InkGridConfig.EMISSION_T3_END) return InkGridConfig.EMISSION_T3_RATE;
        if (released < InkGridConfig.EMISSION_T4_END) return InkGridConfig.EMISSION_T4_RATE;
        if (released < InkGridConfig.EMISSION_T5_END) return InkGridConfig.EMISSION_T5_RATE;
        if (released < InkGridConfig.EMISSION_T6_END) return InkGridConfig.EMISSION_T6_RATE;
        if (released < InkGridConfig.EMISSION_T7_END) return InkGridConfig.EMISSION_T7_RATE;
        if (released < InkGridConfig.EMISSION_T8_END) return InkGridConfig.EMISSION_T8_RATE;
        return InkGridConfig.EMISSION_FLOOR_RATE;
    }

    function currentRoundEmission() public view returns (uint256 total, uint256 minerShare, uint256 motherlodeShare) {
        total = currentEmissionRate();
        if (rewardPool < total) total = rewardPool;
        minerShare = (total * 5) / 6;
        motherlodeShare = total - minerShare;
    }

    function stakingRewardOf(address account) public view returns (uint256) {
        uint256 rpt = rewardPerTokenStored;
        uint256 weight = totalStaked;
        if (weight > 0) rpt += (stakeStreams.pending() * 1e36) / weight;
        uint256 earned = (stakedOf[account] * (rpt - userRewardPerTokenPaid[account])) / 1e36;
        return stakingRewards[account] + earned;
    }

    function stakeStreamCount() external view returns (uint256) {
        return stakeStreams.count();
    }

    function unstreamedStakingUsdc() public view returns (uint256) {
        return stakeStreams.unstreamed();
    }

    // -------------------------------------------------------------------------
    // Internal
    // -------------------------------------------------------------------------

    function _openRound() internal {
        (roundId, closesAt,) = currentWindow();
        idleBase = roundId;
        playedRounds.push(roundId);
        uint256 id = roundId;
        roundOpen = true;
        startBlock = block.number;
        endBlock = block.number + (closesAt - block.timestamp);
        roundBeacon[id] = _beacon(closesAt);
        emit RoundOpened(id, startBlock, endBlock);
    }

    function _settle(uint8 winningTile, bool motherlodeHit) internal {
        settling = true;
        settlementCursor = 0;
        delete settlement;
        winningTileOf[roundId] = winningTile;
        motherlodeHitOf[roundId] = motherlodeHit;
        _processSettlement();
    }

    function _processSettlement() internal {
        uint256 id = roundId;
        uint8 winningTile = winningTileOf[id];
        Settlement storage q = settlement;
        if (!q.feesDone) {
            address[] storage miners = roundMiners[id];
            uint256 stop = settlementCursor + BATCH_SIZE;
            if (stop > miners.length) stop = miners.length;
            for (uint256 i = settlementCursor; i < stop; i++) {
                address miner = miners[i];
                uint256 refund;
                for (uint8 tile = 0; tile < 25; tile++) {
                    uint256 amount = minerTileDeploy[id][miner][tile];
                    if (amount == 0) continue;
                    if (tile == winningTile) {
                        uint256 winRefund = (amount * InkGridConfig.WIN_REFUND_BPS) / BPS;
                        refund += winRefund;
                        q.protocol += amount - winRefund;
                    } else {
                        uint256 loseRefund = (amount * InkGridConfig.LOSE_REFUND_BPS) / BPS;
                        // Preserve the original per-tile 8% floor and all residual staking dust.
                        // Buyback receives the odd micro-USDC when this combined slice is uneven.
                        uint256 combined = amount * (InkGridConfig.LOSE_BUYBACK_BPS + InkGridConfig.LOSE_BURN_BPS) / BPS;
                        uint256 burnCut = amount * InkGridConfig.LOSE_BURN_BPS / BPS;
                        uint256 hktCut = (amount * InkGridConfig.LOSE_HKT_BPS) / BPS;
                        uint256 quotronCut = (amount * InkGridConfig.LOSE_QUOTRON_BPS) / BPS;
                        uint256 protocolCut = (amount * InkGridConfig.LOSE_PROTOCOL_BPS) / BPS;
                        uint256 motherlodeHktCut = (amount * InkGridConfig.LOSE_MOTHERLODE_HKT_BPS) / BPS;
                        uint256 stakingCut =
                            amount - loseRefund - combined - hktCut - quotronCut - protocolCut - motherlodeHktCut;
                        refund += loseRefund;
                        q.buyback += combined - burnCut;
                        q.burn += burnCut;
                        q.hktBudget += hktCut;
                        q.quotronBudget += quotronCut;
                        q.protocol += protocolCut;
                        q.motherHktBudget += motherlodeHktCut;
                        q.staking += stakingCut;
                    }
                }
                usdcClaimable[miner] += refund;

                emit MinerSettled(id, miner, refund, _earnPower(id, miner));
            }
            settlementCursor = stop;
            if (stop < miners.length) return;
            protocolFeesAccrued += q.protocol;
            if (pendingBuybackUsdc == 0 && q.buyback != 0) firstBuybackRound = playedRounds.length - voidedRounds;
            if (pendingQuotronUsdc == 0 && q.quotronBudget != 0) firstQuotronRound = playedRounds.length - voidedRounds;
            pendingBuybackUsdc += q.buyback;
            if (q.burn != 0) {
                totalUsdcLiabilities -= q.burn;
                _approveUsdc(address(burnPool), q.burn);
                burnPool.fund(id, q.burn);
            }
            pendingQuotronUsdc += q.quotronBudget;
            pendingMotherlodeHktUsdc += q.motherHktBudget;
            if (q.staking > 0) _allocateStakingUsdc(q.staking);
            uint256 winTotal = tileDeployed[id][winningTile];
            if (winTotal == 0) {
                carriedHktUsdc += q.hktBudget;
            } else {
                uint256 budget = q.hktBudget + carriedHktUsdc;
                carriedHktUsdc = 0;
                roundHktUsdc[id] = budget;
                pendingHktUsdc += budget;
                if (budget > 0) pendingHktRounds.push(id);
                else roundHktAllocated[id] = true;
            }
            (, uint256 minerShare, uint256 motherAdd) = currentRoundEmission();
            rewardPool -= motherAdd;
            motherlodePot += motherAdd;
            gemReleased += motherAdd;
            if (winTotal > 0) {
                q.minerReward = minerShare;
                rewardPool -= minerShare;
                gemReleased += minerShare;
                if (motherlodeHitOf[id]) {
                    q.motherGem = motherlodePot * InkGridConfig.MOTHERLODE_PAYOUT_BPS / BPS;
                    motherlodePot -= q.motherGem;
                    q.motherHkt = motherlodeHktPot * InkGridConfig.MOTHERLODE_PAYOUT_BPS / BPS;
                    motherlodeHktPot -= q.motherHkt;
                }
            }
            pendingSettlementGem = q.minerReward + q.motherGem;
            q.feesDone = true;
        }
        address[] storage winners = tileMiners[id][winningTile];
        uint256 end = q.winnerCursor + BATCH_SIZE;
        if (end > winners.length) end = winners.length;
        for (uint256 i = q.winnerCursor; i < end; i++) {
            address miner = winners[i];
            uint256 weight = minerTileDeploy[id][miner][winningTile];
            uint256 total = tileDeployed[id][winningTile];
            bool last = i + 1 == winners.length;
            uint256 mined = last ? q.minerReward - q.paidMiner : q.minerReward * weight / total;
            uint256 gem = last ? q.motherGem - q.paidGem : q.motherGem * weight / total;
            uint256 hktAmount = last ? q.motherHkt - q.paidHkt : q.motherHkt * weight / total;
            q.paidMiner += mined;
            q.paidGem += gem;
            q.paidHkt += hktAmount;
            pendingSettlementGem -= mined + gem;
            mined = _addUnrefined(miner, mined);
            gem = _addUnrefined(miner, gem);
            q.creditedMotherGem += gem;
            hktClaimable[miner] += hktAmount;
            emit MinerReward(id, miner, mined, gem, hktAmount);
        }
        q.winnerCursor = end;
        if (end < winners.length) return;
        settling = false;
        roundOpen = false;
        idleSince = block.timestamp;
        roundSettled[id] = true;
        // Only completed games consume a round. A paid hit renews the next 240 games.
        if ((q.creditedMotherGem | q.motherHkt) != 0) powerBoostRemaining = 240;
        else if (powerBoostRemaining != 0) --powerBoostRemaining;
        emit RoundSettled(id, winningTile, motherlodeHitOf[id], q.minerReward, q.creditedMotherGem, q.motherHkt, q.protocol);
        _maybeOpenJackpotDraw();
    }

    function _earnPower(uint256 id, address miner) internal returns (uint256) {
        uint256 sequence = playedRounds.length - voidedRounds;
        uint256 gap = sequence - lastPlayedSequence[miner];
        // A new miner has zero stored streak. A gap of three skips two games.
        uint256 streak = gap <= InkGridConfig.STREAK_SKIP_KEEP + 1 ? streakOf[miner] + 1 : 1;
        if (streak > InkGridConfig.STREAK_CAP) streak = InkGridConfig.STREAK_CAP;
        streakOf[miner] = streak;
        lastPlayedRound[miner] = id;
        lastPlayedSequence[miner] = sequence;

        uint8 covered = minerTilesCovered[id][miner];
        uint256 deployed = minerRoundDeploy[id][miner];
        uint256 weight = (deployed * streak + (deployed * TILE_COUNT) / covered) / (powerBoostRemaining == 0 ? 100 : 50);

        powerOf[miner] += weight;
        return weight;
    }

    function _addUnrefined(address miner, uint256 amount) internal returns (uint256) {
        if (amount == 0) return 0;
        uint256 shares = (amount * SHARE_SCALE) / unrefinedIndex;
        // Never create unbacked shares. Sub-share dust remains in the mining reserve.
        if (shares == 0) {
            rewardPool += amount;
            return 0;
        }
        unrefinedShares[miner] += shares;
        unrefinedPrincipal[miner] += amount;
        totalUnrefinedShares += shares;
        totalUnrefined += amount;
        return amount;
    }

    // Leg order is fixed. Each leg gets a separate atomic swap, even when outputs coincide.
    function _buy(uint256 leg) private {
        uint256 amount;
        address token;
        address recipient = address(this);
        if (leg == 0) {
            if (hktAllocationPending()) {
                _allocateHktBatch();
                return;
            }
            amount = pendingHktUsdc;
            token = address(hkt);
        } else if (leg == 1) {
            amount = pendingMotherlodeHktUsdc;
            token = address(hkt);
        } else if (leg == 2) {
            amount = pendingQuotronUsdc;
            token = address(quotron);
            recipient = address(prizeVault);
        } else {
            amount = pendingBuybackUsdc;
            token = address(gameToken);
            recipient = BURN_SINK;
        }
        if (amount == 0) return;
        // Keep each budget intact until checkedSwap succeeds. executeBuys holds the lock.
        try this.checkedSwap(amount, token, recipient) returns (uint256 bought) {
            totalUsdcLiabilities -= amount;
            if (leg == 0) {
                pendingHktUsdc = 0;
                hktBatch = HktBatch(pendingHktRounds.length, amount, bought, bought, 0, 0, 0, false);
                emit HktBought(amount, bought);
                _allocateHktBatch();
            } else if (leg == 1) {
                pendingMotherlodeHktUsdc = 0;
                motherlodeHktPot += bought;
                emit MotherlodeHktBought(amount, bought);
            } else if (leg == 2) {
                pendingQuotronUsdc = 0;
                emit QuotronBought(amount, bought);
            } else {
                pendingBuybackUsdc = 0;
                emit BuybackExecuted(amount, bought);
            }
        } catch {
            bytes32 route = leg == 0 ? keccak256("HKT") : leg == 1 ? keccak256("MOTHERLODE_HKT")
                : leg == 2 ? keccak256("QUOTRON") : keccak256("BUYBACK");
            emit BuyDeferred(route, amount);
        }
    }

    function _allocateHktBatch() internal {
        HktBatch storage b = hktBatch;
        uint256 work;
        while (hktRoundCursor < b.end && work < BATCH_SIZE) {
            uint256 id = pendingHktRounds[hktRoundCursor];
            if (!b.roundStarted) {
                b.slice = hktRoundCursor + 1 == b.end ? b.remaining : b.bought * roundHktUsdc[id] / b.budget;
                b.remaining -= b.slice;
                b.roundStarted = true;
            }
            uint8 tile = winningTileOf[id];
            address[] storage miners = tileMiners[id][tile];
            address miner = miners[b.minerCursor];
            uint256 share = b.minerCursor + 1 == miners.length
                ? b.slice - b.paid
                : b.slice * minerTileDeploy[id][miner][tile] / tileDeployed[id][tile];
            hktClaimable[miner] += share;
            emit MinerHkt(id, miner, share);
            b.paid += share;
            b.minerCursor++;
            work++;
            if (b.minerCursor == miners.length) {
                roundHktAllocated[id] = true;
                hktRoundCursor++;
                b.minerCursor = 0;
                b.paid = 0;
                b.roundStarted = false;
            }
        }
    }

    function hktAllocationPending() public view returns (bool) {
        return hktRoundCursor < hktBatch.end;
    }

    function _maybeOpenJackpotDraw() internal {
        uint256 epoch = jackpotFillEpoch;
        uint256 weight = epochTotalWeight[epoch];
        if (paused || retired || jackpotDrawOpen || weight == 0 || prizeVault.quotronBalance() < InkGridConfig.QUOTRON_UNIT) return;
        jackpotDrawOpen = true;
        drawClosesAt = block.timestamp + ENTRY_SECONDS;
        drawBeacon[epoch] = _beacon(drawClosesAt);
        emit JackpotDrawOpened(epoch, drawClosesAt, weight);
    }

    function _allocateStakingUsdc(uint256 amount) internal {
        totalStakingFundedUsdc += amount;
        emit StakingFunded(roundId, amount);
        _updateStaking(address(0));
        if (totalStaked == 0) {
            _holdStakingUsdc(amount);
        } else {
            _startStakeStream(amount);
        }
    }

    function _startStakeStream(uint256 amount) internal {
        if (amount == 0) return;
        stakeStreams.add(amount);
        emit StakeStreamStarted(amount, block.timestamp);
    }

    function _holdStakingUsdc(uint256 amount) internal {
        stakingHoldUsdc += amount;
        emit StakingHoldAccrued(amount, stakingHoldUsdc);
    }

    function _updateStaking(address account) internal {
        uint256 newly = stakeStreams.checkpoint();
        if (newly > 0) {
            uint256 weight = totalStaked;
            if (weight == 0) {
                _holdStakingUsdc(newly);
            } else {
                rewardPerTokenStored += (newly * 1e36) / weight;
                stakingRewardsOutstanding += newly;
            }
        }
        lastStakingUpdate = block.timestamp;
        if (account != address(0)) {
            uint256 earned = (stakedOf[account] * (rewardPerTokenStored - userRewardPerTokenPaid[account])) / 1e36;
            stakingRewards[account] += earned;
            userRewardPerTokenPaid[account] = rewardPerTokenStored;
        }
    }

    function _parkUnstreamedStaking() internal {
        uint256 remaining = stakeStreams.park();
        if (remaining > 0) _holdStakingUsdc(remaining);
    }

    function _syncRewards() internal {
        uint256 accounted = rewardPool + motherlodePot + totalUnrefined + totalStaked + pendingSettlementGem;
        uint256 bal = gameToken.balanceOf(address(this));
        if (bal > accounted) {
            uint256 added = bal - accounted;
            rewardPool += added;
            emit RewardsSynced(added, rewardPool);
        }
    }
}
