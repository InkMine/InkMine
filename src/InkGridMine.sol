// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {InkGridConfig} from "./InkGridConfig.sol";
import {ISwapAdapter} from "./interfaces/ISwapAdapter.sol";
import {PrizeVault} from "./PrizeVault.sol";

interface IERC20Mine {
    function balanceOf(address account) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function approve(address spender, uint256 amount) external returns (bool);
}

/// @title InkGridMine
/// @notice Local v1 mine: 5x5 fee-return rounds, reserved-pool emission, HKT slice, QUOTRON jackpot.
/// Winning-tile token, motherlode, and HKT rewards are shared pro-rata by deploy on that tile.
/// USDC refunds stay per miner. This is fee-return, not a losers-pay-winners pot.
/// @dev Commit-reveal randomness is not VRF. The keeper who knows the secret can grind block hashes
///      only in the weak sense that a block hash is unknown until mined; miners must trust that the
///      keeper committed before deploys and that the future block hash is not colluded with the keeper.
///      This contract is unaudited. Owner and keeper cannot withdraw miner USDC, mined rewards, the
///      reserved reward pool, staked GEM, or staking USDC.
contract InkGridMine {
    uint256 public constant TILE_COUNT = InkGridConfig.TILE_COUNT;
    uint256 public constant BPS = InkGridConfig.BPS;
    address public constant BURN_SINK = address(0xdead);

    bytes32 public constant TILE_DOMAIN = keccak256("INKGRID_TILE");
    bytes32 public constant MOTHERLODE_DOMAIN = keccak256("INKGRID_MOTHERLODE");
    bytes32 public constant JACKPOT_DOMAIN = keccak256("INKGRID_JACKPOT");

    IERC20Mine public immutable gameToken;
    IERC20Mine public immutable hkt;
    IERC20Mine public immutable quotron;
    IERC20Mine public immutable usdc;
    PrizeVault public immutable prizeVault;

    address public owner;
    address public keeper;
    address public protocolFeeRecipient;
    ISwapAdapter public swapAdapter;

    uint256 public roundBlocks;
    uint256 public revealTimeout;
    uint256 public minDeployPerTile;

    uint256 public roundId;
    bool public roundOpen;
    uint256 public startBlock;
    uint256 public endBlock;
    bytes32 public tileCommitment;
    bytes32 public jackpotCommitment;

    uint256 public rewardPool;
    uint256 public motherlodePot;
    uint256 public motherlodeHktPot;
    uint256 public gemReleased;
    uint256 public totalUnrefined;
    uint256 public unrefinedIndex; // 1e18 scale; actual = shares * index / 1e18
    uint256 public totalUnrefinedShares;

    uint256 public protocolFeesAccrued;
    uint256 public pendingHktUsdc;
    uint256 public pendingMotherlodeHktUsdc;
    uint256 public pendingQuotronUsdc;
    uint256 public pendingBuybackUsdc;
    uint256 public stakingHoldUsdc;
    uint256 public carriedHktUsdc;
    uint256 public totalUsdcLiabilities;

    uint256 public totalStaked;
    uint256 public rewardPerTokenStored;
    uint256 public lastStakingUpdate;
    uint256 public stakingRewardsOutstanding;

    struct StakeStream {
        uint128 amount;
        uint64 start;
        uint128 accounted;
    }

    StakeStream[] internal stakeStreams;

    uint256 public jackpotEpoch;
    uint256 public jackpotFillEpoch;
    uint256 public jackpotTotalWeight;
    uint256 public jackpotDrawBlock;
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
    mapping(uint256 => uint256) public tileTotal;
    mapping(uint256 => mapping(uint8 => uint256)) public tileDeployed;
    mapping(uint256 => mapping(uint8 => address[])) internal tileMiners;
    mapping(uint256 => address[]) internal roundMiners;
    mapping(uint256 => mapping(address => bool)) public joinedRound;
    mapping(uint256 => mapping(address => mapping(uint8 => uint256))) public minerTileDeploy;
    mapping(uint256 => mapping(address => uint256)) public minerRoundDeploy;
    mapping(uint256 => mapping(address => uint8)) public minerTilesCovered;

    mapping(address => uint256) public usdcClaimable;
    mapping(address => uint256) public hktClaimable;
    mapping(address => uint256) public stakedOf;
    mapping(address => uint256) public userRewardPerTokenPaid;
    mapping(address => uint256) public stakingRewards;
    mapping(address => uint256) public unrefinedShares;
    mapping(address => uint256) public streakOf;
    mapping(address => uint256) public lastPlayedRound;

    mapping(uint256 => mapping(address => uint256)) public ticketWeight;
    mapping(uint256 => address[]) internal ticketHolders;
    mapping(uint256 => mapping(address => bool)) internal ticketJoined;
    mapping(uint256 => uint256) public epochTotalWeight;

    uint256[] internal pendingHktRounds;

    uint256 private locked = 1;

    event KeeperUpdated(address indexed keeper);
    event ProtocolFeeRecipientUpdated(address indexed recipient);
    event SwapAdapterUpdated(address indexed adapter);
    event RoundBlocksUpdated(uint256 roundBlocks);
    event TileCommitted(uint256 indexed nextRoundId, bytes32 commitment);
    event JackpotCommitted(bytes32 commitment);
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
    event UsdcClaimed(address indexed miner, uint256 amount);
    event TokensClaimed(address indexed miner, uint256 payout, uint256 refineFee);
    event HktClaimed(address indexed miner, uint256 amount);
    event HktBought(uint256 usdcSpent, uint256 hktBought);
    event MotherlodeHktBought(uint256 usdcSpent, uint256 hktBought);
    event QuotronBought(uint256 usdcSpent, uint256 quotronBought);
    event BuybackExecuted(uint256 usdcSpent, uint256 tokensBought);
    event BuyDeferred(bytes32 indexed kind, uint256 usdcAmount);
    event JackpotDrawOpened(uint256 indexed epoch, uint256 drawBlock, uint256 totalWeight);
    event JackpotPaid(uint256 indexed epoch, address indexed winner, uint256 amount);
    event JackpotDrawVoided(uint256 indexed epoch);
    event ProtocolFeesClaimed(address indexed recipient, uint256 amount);
    event RewardsSynced(uint256 added, uint256 rewardPool);
    event StakingHoldAccrued(uint256 amount, uint256 totalHeld);
    event StakeStreamStarted(uint256 amount, uint256 start);
    event Staked(address indexed account, uint256 amount);
    event Unstaked(address indexed account, uint256 amount);
    event StakingRewardClaimed(address indexed account, uint256 amount);

    error NotOwner();
    error NotKeeper();
    error NotProtocol();
    error Reentrant();
    error RoundClosed();
    error RoundStillOpen();
    error BadTiles();
    error BadValue();
    error NeedCommitment();
    error BadSecret();
    error RevealTooEarly();
    error RevealTooLate();
    error VoidTooEarly();
    error NothingToClaim();
    error TransferFailed();
    error ZeroAddress();
    error DrawNotOpen();
    error JackpotNotReady();

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    modifier onlyKeeper() {
        if (msg.sender != keeper) revert NotKeeper();
        _;
    }

    modifier nonReentrant() {
        if (locked != 1) revert Reentrant();
        locked = 2;
        _;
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
        prizeVault = PrizeVault(prizeVault_);
        swapAdapter = ISwapAdapter(swapAdapter_);
        protocolFeeRecipient = protocolFeeRecipient_;
        keeper = keeper_;
        owner = msg.sender;
        roundBlocks = roundBlocks_ == 0 ? InkGridConfig.DEFAULT_ROUND_BLOCKS : roundBlocks_;
        revealTimeout = revealTimeout_ == 0 ? InkGridConfig.DEFAULT_REVEAL_TIMEOUT : revealTimeout_;
        minDeployPerTile = minDeployPerTile_;
        unrefinedIndex = 1 ether;
        jackpotEpoch = 1;
        jackpotFillEpoch = 1;
        lastStakingUpdate = block.timestamp;
        _approveSwap(swapAdapter_);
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
        keeper = keeper_;
        emit KeeperUpdated(keeper_);
    }

    function setProtocolFeeRecipient(address recipient_) external onlyOwner {
        if (recipient_ == address(0)) revert ZeroAddress();
        protocolFeeRecipient = recipient_;
        emit ProtocolFeeRecipientUpdated(recipient_);
    }

    function setSwapAdapter(address adapter_) external onlyOwner {
        if (adapter_ == address(0)) revert ZeroAddress();
        swapAdapter = ISwapAdapter(adapter_);
        _approveSwap(adapter_);
        emit SwapAdapterUpdated(adapter_);
    }

    function setRoundBlocks(uint256 roundBlocks_) external onlyOwner {
        if (roundOpen) revert RoundStillOpen();
        if (roundBlocks_ == 0) revert BadValue();
        roundBlocks = roundBlocks_;
        emit RoundBlocksUpdated(roundBlocks_);
    }

    function commit(bytes32 commitment) external onlyKeeper {
        if (roundOpen) revert RoundStillOpen();
        if (commitment == bytes32(0)) revert BadSecret();
        tileCommitment = commitment;
        emit TileCommitted(roundId + 1, commitment);
    }

    function commitJackpot(bytes32 commitment) external onlyKeeper {
        if (commitment == bytes32(0)) revert BadSecret();
        jackpotCommitment = commitment;
        emit JackpotCommitted(commitment);
        _maybeOpenJackpotDraw();
    }

    function syncRewards() external {
        _syncRewards();
    }

    // -------------------------------------------------------------------------
    // Play
    // -------------------------------------------------------------------------

    function deploy(uint8[] calldata tiles, uint256 amount) external nonReentrant {
        uint256 n = tiles.length;
        if (n == 0 || n > TILE_COUNT) revert BadTiles();
        if (amount == 0 || amount % n != 0) revert BadValue();
        uint256 amountPerTile = amount / n;
        if (amountPerTile < minDeployPerTile) revert BadValue();

        if (!roundOpen) _openRound();
        if (block.number >= endBlock) revert RoundClosed();

        uint256 beforeBal = usdc.balanceOf(address(this));
        if (!usdc.transferFrom(msg.sender, address(this), amount)) revert TransferFailed();
        if (usdc.balanceOf(address(this)) != beforeBal + amount) revert TransferFailed();

        uint256 id = roundId;
        if (!joinedRound[id][msg.sender]) {
            joinedRound[id][msg.sender] = true;
            roundMiners[id].push(msg.sender);
        }

        for (uint256 i = 0; i < n; i++) {
            uint8 tile = tiles[i];
            if (tile >= TILE_COUNT) revert BadTiles();
            for (uint256 j = 0; j < i; j++) {
                if (tiles[j] == tile) revert BadTiles();
            }
            if (minerTileDeploy[id][msg.sender][tile] == 0) {
                tileMiners[id][tile].push(msg.sender);
                minerTilesCovered[id][msg.sender] += 1;
            }
            minerTileDeploy[id][msg.sender][tile] += amountPerTile;
            tileDeployed[id][tile] += amountPerTile;
        }

        minerRoundDeploy[id][msg.sender] += amount;
        roundDeployed[id] += amount;
        totalUsdcLiabilities += amount;
        emit Deployed(id, msg.sender, amountPerTile, tiles);
    }

    function reveal(bytes32 secret) external onlyKeeper nonReentrant {
        if (!roundOpen) revert RoundClosed();
        if (block.number <= endBlock) revert RevealTooEarly();
        if (block.number > endBlock + revealTimeout) revert RevealTooLate();
        if (keccak256(abi.encode(secret)) != tileCommitment) revert BadSecret();

        bytes32 futureHash = blockhash(endBlock);
        if (futureHash == bytes32(0)) revert RevealTooLate();

        uint256 tileEntropy = uint256(keccak256(abi.encode(secret, futureHash, TILE_DOMAIN)));
        uint8 winningTile = uint8(tileEntropy % TILE_COUNT);
        bool motherlodeHit =
            uint256(keccak256(abi.encode(secret, futureHash, MOTHERLODE_DOMAIN))) % InkGridConfig.MOTHERLODE_MODULUS == 0;

        _settle(winningTile, motherlodeHit);
    }

    function voidRound() external nonReentrant {
        if (!roundOpen) revert RoundClosed();
        if (block.number <= endBlock + revealTimeout) revert VoidTooEarly();

        uint256 id = roundId;
        address[] storage miners = roundMiners[id];
        for (uint256 i = 0; i < miners.length; i++) {
            address miner = miners[i];
            uint256 refund = minerRoundDeploy[id][miner];
            usdcClaimable[miner] += refund;
        }

        roundOpen = false;
        roundVoided[id] = true;
        tileCommitment = bytes32(0);
        emit RoundVoided(id);
    }

    function claimUsdc() external nonReentrant {
        uint256 amount = usdcClaimable[msg.sender];
        if (amount == 0) revert NothingToClaim();
        usdcClaimable[msg.sender] = 0;
        totalUsdcLiabilities -= amount;
        if (!usdc.transfer(msg.sender, amount)) revert TransferFailed();
        emit UsdcClaimed(msg.sender, amount);
    }

    function stake(uint256 amount) external nonReentrant {
        if (amount == 0) revert BadValue();
        _updateStaking(msg.sender);

        uint256 beforeBal = gameToken.balanceOf(address(this));
        if (!gameToken.transferFrom(msg.sender, address(this), amount)) revert TransferFailed();
        if (gameToken.balanceOf(address(this)) != beforeBal + amount) revert TransferFailed();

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

        if (!gameToken.transfer(msg.sender, amount)) revert TransferFailed();
        emit Unstaked(msg.sender, amount);
    }

    function claimStakingRewards() external nonReentrant {
        _updateStaking(msg.sender);
        uint256 amount = stakingRewards[msg.sender];
        if (amount == 0) revert NothingToClaim();
        stakingRewards[msg.sender] = 0;
        stakingRewardsOutstanding -= amount;
        totalUsdcLiabilities -= amount;
        if (!usdc.transfer(msg.sender, amount)) revert TransferFailed();
        emit StakingRewardClaimed(msg.sender, amount);
    }

    function syncStaking() external {
        _updateStaking(address(0));
    }

    function claimTokens() external nonReentrant {
        uint256 actual = unrefinedOf(msg.sender);
        if (actual == 0) revert NothingToClaim();

        uint256 shares = unrefinedShares[msg.sender];
        unrefinedShares[msg.sender] = 0;
        totalUnrefinedShares -= shares;

        uint256 fee = (actual * InkGridConfig.REFINE_FEE_BPS) / BPS;
        uint256 payout = actual - fee;
        uint256 remaining = totalUnrefined - actual;

        if (remaining == 0) {
            payout += fee;
            fee = 0;
            totalUnrefined = 0;
            unrefinedIndex = 1 ether;
        } else {
            totalUnrefined = remaining + fee;
            if (totalUnrefinedShares == 0) {
                // Defensive: should not happen if remaining > 0.
                totalUnrefined = remaining;
                payout += fee;
                fee = 0;
            } else {
                unrefinedIndex = (totalUnrefined * 1 ether) / totalUnrefinedShares;
            }
        }

        if (!gameToken.transfer(msg.sender, payout)) revert TransferFailed();
        emit TokensClaimed(msg.sender, payout, fee);
    }

    function claimHkt() external nonReentrant {
        uint256 amount = hktClaimable[msg.sender];
        if (amount == 0) revert NothingToClaim();
        hktClaimable[msg.sender] = 0;
        if (!hkt.transfer(msg.sender, amount)) revert TransferFailed();
        emit HktClaimed(msg.sender, amount);
    }

    function claimProtocolFees() external nonReentrant {
        if (msg.sender != protocolFeeRecipient) revert NotProtocol();
        uint256 amount = protocolFeesAccrued;
        if (amount == 0) revert NothingToClaim();
        protocolFeesAccrued = 0;
        totalUsdcLiabilities -= amount;
        if (!usdc.transfer(msg.sender, amount)) revert TransferFailed();
        emit ProtocolFeesClaimed(msg.sender, amount);
    }

    /// @notice Anyone can try the deferred buys. Failures leave USDC pending and never touch refunds.
    function executeBuys() external nonReentrant {
        _buyHkt();
        _buyMotherlodeHkt();
        _buyQuotron();
        _buyback();
        _maybeOpenJackpotDraw();
    }

    function revealJackpot(bytes32 secret) external onlyKeeper nonReentrant {
        if (!jackpotDrawOpen) revert DrawNotOpen();
        if (block.number <= jackpotDrawBlock) revert RevealTooEarly();
        if (block.number > jackpotDrawBlock + revealTimeout) revert RevealTooLate();
        if (keccak256(abi.encode(secret)) != jackpotCommitment) revert BadSecret();

        bytes32 futureHash = blockhash(jackpotDrawBlock);
        if (futureHash == bytes32(0)) revert RevealTooLate();

        uint256 entropy = uint256(keccak256(abi.encode(secret, futureHash, JACKPOT_DOMAIN)));
        uint256 epoch = jackpotFillEpoch;
        uint256 totalWeight = epochTotalWeight[epoch];
        if (totalWeight == 0) revert JackpotNotReady();

        uint256 pick = entropy % totalWeight;
        address winner = _pickTicketHolder(epoch, pick);
        uint256 prize = InkGridConfig.QUOTRON_UNIT;
        if (prizeVault.quotronBalance() < prize) revert JackpotNotReady();

        prizeVault.payWinner(winner, prize);
        lastJackpotWinner = winner;
        lastJackpotPaid = prize;
        jackpotDrawOpen = false;
        jackpotCommitment = bytes32(0);
        jackpotFillEpoch = jackpotEpoch;
        jackpotTotalWeight = epochTotalWeight[jackpotFillEpoch];
        emit JackpotPaid(epoch, winner, prize);
        _maybeOpenJackpotDraw();
    }

    function voidJackpotDraw() external nonReentrant {
        if (!jackpotDrawOpen) revert DrawNotOpen();
        if (block.number <= jackpotDrawBlock + revealTimeout) revert VoidTooEarly();
        jackpotDrawOpen = false;
        jackpotCommitment = bytes32(0);
        emit JackpotDrawVoided(jackpotFillEpoch);
    }

    // -------------------------------------------------------------------------
    // Views
    // -------------------------------------------------------------------------

    function unrefinedOf(address miner) public view returns (uint256) {
        return (unrefinedShares[miner] * unrefinedIndex) / 1 ether;
    }

    function tileMinerCount(uint256 id, uint8 tile) external view returns (uint256) {
        return tileMiners[id][tile].length;
    }

    function roundMinerCount(uint256 id) external view returns (uint256) {
        return roundMiners[id].length;
    }

    function ticketHolderCount(uint256 epoch) external view returns (uint256) {
        return ticketHolders[epoch].length;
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

    function emissionRateAt(uint256 released) public pure returns (uint256) {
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
        if (totalStaked > 0) {
            uint256 newly = _pendingStreamDelta();
            rpt += (newly * 1e36) / totalStaked;
        }
        uint256 earned = (stakedOf[account] * (rpt - userRewardPerTokenPaid[account])) / 1e36;
        return stakingRewards[account] + earned;
    }

    function stakeStreamCount() external view returns (uint256) {
        return stakeStreams.length;
    }

    function unstreamedStakingUsdc() public view returns (uint256 remaining) {
        uint256 n = stakeStreams.length;
        for (uint256 i = 0; i < n; i++) {
            StakeStream storage stream = stakeStreams[i];
            remaining += uint256(stream.amount) - _streamedAmount(stream, block.timestamp);
        }
    }

    // -------------------------------------------------------------------------
    // Internal
    // -------------------------------------------------------------------------

    function _openRound() internal {
        if (tileCommitment == bytes32(0)) revert NeedCommitment();
        roundId += 1;
        uint256 id = roundId;
        roundOpen = true;
        startBlock = block.number;
        endBlock = block.number + roundBlocks;
        emit RoundOpened(id, startBlock, endBlock);
    }

    function _settle(uint8 winningTile, bool motherlodeHit) internal {
        uint256 id = roundId;
        winningTileOf[id] = winningTile;
        motherlodeHitOf[id] = motherlodeHit;

        uint256 protocolFee;
        uint256 buybackUsdc;
        uint256 hktUsdc;
        uint256 quotronUsdc;
        uint256 motherlodeHktUsdc;
        uint256 stakingUsdc;
        uint256 winTileTotal = tileDeployed[id][winningTile];

        address[] storage miners = roundMiners[id];
        for (uint256 i = 0; i < miners.length; i++) {
            address miner = miners[i];
            uint256 refund;
            for (uint8 tile = 0; tile < 25; tile++) {
                uint256 amount = minerTileDeploy[id][miner][tile];
                if (amount == 0) continue;
                if (tile == winningTile) {
                    uint256 winRefund = (amount * InkGridConfig.WIN_REFUND_BPS) / BPS;
                    refund += winRefund;
                    protocolFee += amount - winRefund;
                } else {
                    uint256 loseRefund = (amount * InkGridConfig.LOSE_REFUND_BPS) / BPS;
                    uint256 buybackCut = (amount * InkGridConfig.LOSE_BUYBACK_BPS) / BPS;
                    uint256 hktCut = (amount * InkGridConfig.LOSE_HKT_BPS) / BPS;
                    uint256 quotronCut = (amount * InkGridConfig.LOSE_QUOTRON_BPS) / BPS;
                    uint256 protocolCut = (amount * InkGridConfig.LOSE_PROTOCOL_BPS) / BPS;
                    uint256 motherlodeHktCut = (amount * InkGridConfig.LOSE_MOTHERLODE_HKT_BPS) / BPS;
                    uint256 stakingCut = amount - loseRefund - buybackCut - hktCut - quotronCut - protocolCut
                        - motherlodeHktCut;
                    refund += loseRefund;
                    buybackUsdc += buybackCut;
                    hktUsdc += hktCut;
                    quotronUsdc += quotronCut;
                    protocolFee += protocolCut;
                    motherlodeHktUsdc += motherlodeHktCut;
                    stakingUsdc += stakingCut;
                }
            }
            usdcClaimable[miner] += refund;
            _updateStreakAndTickets(id, miner);
        }

        protocolFeesAccrued += protocolFee;
        pendingBuybackUsdc += buybackUsdc;
        pendingQuotronUsdc += quotronUsdc;
        pendingMotherlodeHktUsdc += motherlodeHktUsdc;
        if (stakingUsdc > 0) {
            _allocateStakingUsdc(stakingUsdc);
        }

        if (winTileTotal == 0) {
            carriedHktUsdc += hktUsdc;
        } else {
            uint256 hktForRound = hktUsdc + carriedHktUsdc;
            carriedHktUsdc = 0;
            roundHktUsdc[id] = hktForRound;
            pendingHktUsdc += hktForRound;
            pendingHktRounds.push(id);
        }

        (, uint256 minerShare, uint256 motherlodeAdd) = currentRoundEmission();
        uint256 roundReward;
        uint256 motherlodePaid;
        uint256 motherlodeHktPaid;

        if (motherlodeAdd > 0) {
            rewardPool -= motherlodeAdd;
            motherlodePot += motherlodeAdd;
            gemReleased += motherlodeAdd;
        }

        if (winTileTotal > 0 && minerShare > 0) {
            rewardPool -= minerShare;
            gemReleased += minerShare;
            roundReward = minerShare;
            _payTileReward(id, winningTile, roundReward);
        }
        // Empty winning tile: miner GEM stays in the reserve, matching the previous undistributed-reward rule.
        // Motherlode still receives this round's GEM add. The HKT miner slice carries to the next round with winners.

        if (motherlodeHit && winTileTotal > 0) {
            if (motherlodePot > 0) {
                motherlodePaid = (motherlodePot * InkGridConfig.MOTHERLODE_PAYOUT_BPS) / BPS;
                motherlodePot -= motherlodePaid;
                if (motherlodePaid > 0) _payTileReward(id, winningTile, motherlodePaid);
            }
            if (motherlodeHktPot > 0) {
                motherlodeHktPaid = (motherlodeHktPot * InkGridConfig.MOTHERLODE_PAYOUT_BPS) / BPS;
                motherlodeHktPot -= motherlodeHktPaid;
                if (motherlodeHktPaid > 0) _creditTileHkt(id, winningTile, motherlodeHktPaid);
            }
        }

        roundOpen = false;
        roundSettled[id] = true;
        tileCommitment = bytes32(0);

        emit RoundSettled(
            id, winningTile, motherlodeHit, roundReward, motherlodePaid, motherlodeHktPaid, protocolFee
        );
        _maybeOpenJackpotDraw();
    }

    function _payTileReward(uint256 id, uint8 tile, uint256 reward) internal {
        if (reward == 0) return;
        uint256 total = tileDeployed[id][tile];
        if (total == 0) return;

        address[] storage miners = tileMiners[id][tile];
        uint256 paid;
        for (uint256 i = 0; i < miners.length; i++) {
            address miner = miners[i];
            uint256 share;
            if (i == miners.length - 1) {
                share = reward - paid;
            } else {
                share = (reward * minerTileDeploy[id][miner][tile]) / total;
                paid += share;
            }
            if (share > 0) _addUnrefined(miner, share);
        }
    }

    function _updateStreakAndTickets(uint256 id, address miner) internal {
        uint256 last = lastPlayedRound[miner];
        uint256 streak = streakOf[miner];
        if (last == 0) {
            streak = 1;
        } else {
            uint256 gap = id - last;
            // gap==1 consecutive; skipping up to 2 rounds means gap <= 3
            if (gap <= InkGridConfig.STREAK_SKIP_KEEP + 1) {
                streak = streak + 1;
                if (streak > InkGridConfig.STREAK_CAP) streak = InkGridConfig.STREAK_CAP;
            } else {
                streak = 1;
            }
        }
        streakOf[miner] = streak;
        lastPlayedRound[miner] = id;

        uint8 covered = minerTilesCovered[id][miner];
        uint256 deployed = minerRoundDeploy[id][miner];
        uint256 weight = deployed * streak + (deployed * 25) / covered;

        uint256 epoch = jackpotEpoch;
        if (!ticketJoined[epoch][miner]) {
            ticketJoined[epoch][miner] = true;
            ticketHolders[epoch].push(miner);
        }
        ticketWeight[epoch][miner] += weight;
        epochTotalWeight[epoch] += weight;
        if (!jackpotDrawOpen && epoch == jackpotFillEpoch) {
            jackpotTotalWeight = epochTotalWeight[epoch];
        }
    }

    function _addUnrefined(address miner, uint256 amount) internal {
        if (amount == 0) return;
        uint256 shares = (amount * 1 ether) / unrefinedIndex;
        if (shares == 0) shares = amount; // tiny remainder still credited
        unrefinedShares[miner] += shares;
        totalUnrefinedShares += shares;
        totalUnrefined += amount;
    }

    function _buyHkt() internal {
        uint256 usdcAmt = pendingHktUsdc;
        if (usdcAmt == 0) return;
        pendingHktUsdc = 0;
        totalUsdcLiabilities -= usdcAmt;
        try swapAdapter.swapExactTokensForTokens(address(usdc), usdcAmt, address(hkt), 0, address(this)) returns (
            uint256 bought
        ) {
            emit HktBought(usdcAmt, bought);
            _allocateHkt(bought);
        } catch {
            pendingHktUsdc = usdcAmt;
            totalUsdcLiabilities += usdcAmt;
            emit BuyDeferred(keccak256("HKT"), usdcAmt);
        }
    }

    function _buyMotherlodeHkt() internal {
        uint256 usdcAmt = pendingMotherlodeHktUsdc;
        if (usdcAmt == 0) return;
        pendingMotherlodeHktUsdc = 0;
        totalUsdcLiabilities -= usdcAmt;
        try swapAdapter.swapExactTokensForTokens(address(usdc), usdcAmt, address(hkt), 0, address(this)) returns (
            uint256 bought
        ) {
            motherlodeHktPot += bought;
            emit MotherlodeHktBought(usdcAmt, bought);
        } catch {
            pendingMotherlodeHktUsdc = usdcAmt;
            totalUsdcLiabilities += usdcAmt;
            emit BuyDeferred(keccak256("MOTHERLODE_HKT"), usdcAmt);
        }
    }

    function _allocateHkt(uint256 bought) internal {
        if (bought == 0) return;
        uint256 remaining = bought;
        uint256 rounds = pendingHktRounds.length;
        uint256 totalHktUsdc;
        uint256 unallocated;
        for (uint256 i = 0; i < rounds; i++) {
            uint256 id = pendingHktRounds[i];
            if (!roundHktAllocated[id]) {
                totalHktUsdc += roundHktUsdc[id];
                unallocated++;
            }
        }
        if (totalHktUsdc == 0 || unallocated == 0) return;

        uint256 processed;
        for (uint256 i = 0; i < rounds; i++) {
            uint256 id = pendingHktRounds[i];
            if (roundHktAllocated[id]) continue;
            processed++;
            uint256 slice;
            if (processed == unallocated) {
                slice = remaining;
            } else {
                slice = (bought * roundHktUsdc[id]) / totalHktUsdc;
                remaining -= slice;
            }
            _creditRoundHkt(id, slice);
            roundHktAllocated[id] = true;
        }
    }

    function _creditRoundHkt(uint256 id, uint256 amount) internal {
        _creditTileHkt(id, winningTileOf[id], amount);
    }

    function _creditTileHkt(uint256 id, uint8 tile, uint256 amount) internal {
        if (amount == 0) return;
        uint256 total = tileDeployed[id][tile];
        if (total == 0) return;

        address[] storage miners = tileMiners[id][tile];
        uint256 paid;
        for (uint256 i = 0; i < miners.length; i++) {
            address miner = miners[i];
            uint256 share;
            if (i == miners.length - 1) share = amount - paid;
            else {
                share = (amount * minerTileDeploy[id][miner][tile]) / total;
                paid += share;
            }
            hktClaimable[miner] += share;
        }
    }

    function _buyQuotron() internal {
        uint256 usdcAmt = pendingQuotronUsdc;
        if (usdcAmt == 0) return;
        pendingQuotronUsdc = 0;
        totalUsdcLiabilities -= usdcAmt;
        try swapAdapter.swapExactTokensForTokens(address(usdc), usdcAmt, address(quotron), 0, address(prizeVault))
        returns (uint256 bought) {
            emit QuotronBought(usdcAmt, bought);
        } catch {
            pendingQuotronUsdc = usdcAmt;
            totalUsdcLiabilities += usdcAmt;
            emit BuyDeferred(keccak256("QUOTRON"), usdcAmt);
        }
    }

    function _buyback() internal {
        uint256 usdcAmt = pendingBuybackUsdc;
        if (usdcAmt == 0) return;
        pendingBuybackUsdc = 0;
        totalUsdcLiabilities -= usdcAmt;
        try swapAdapter.swapExactTokensForTokens(address(usdc), usdcAmt, address(gameToken), 0, BURN_SINK) returns (
            uint256 bought
        ) {
            emit BuybackExecuted(usdcAmt, bought);
        } catch {
            pendingBuybackUsdc = usdcAmt;
            totalUsdcLiabilities += usdcAmt;
            emit BuyDeferred(keccak256("BUYBACK"), usdcAmt);
        }
    }

    function _maybeOpenJackpotDraw() internal {
        if (jackpotDrawOpen) return;
        if (jackpotCommitment == bytes32(0)) return;
        if (prizeVault.quotronBalance() < InkGridConfig.QUOTRON_UNIT) return;
        uint256 epoch = jackpotFillEpoch;
        if (epochTotalWeight[epoch] == 0) return;

        // New tickets after a previous draw go to jackpotEpoch. If fill epoch is behind, catch up
        // only when the fill epoch still has the snapshot weight.
        jackpotDrawOpen = true;
        jackpotDrawBlock = block.number;
        jackpotTotalWeight = epochTotalWeight[epoch];
        // Freeze this epoch: further tickets accrue on a new epoch.
        if (jackpotEpoch == jackpotFillEpoch) {
            jackpotEpoch += 1;
        }
        emit JackpotDrawOpened(epoch, jackpotDrawBlock, jackpotTotalWeight);
    }

    function _pickTicketHolder(uint256 epoch, uint256 pick) internal view returns (address) {
        address[] storage holders = ticketHolders[epoch];
        for (uint256 i = 0; i < holders.length; i++) {
            uint256 w = ticketWeight[epoch][holders[i]];
            if (pick < w) return holders[i];
            pick -= w;
        }
        return holders[holders.length - 1];
    }

    function _allocateStakingUsdc(uint256 amount) internal {
        _updateStaking(address(0));
        if (totalStaked == 0) {
            stakingHoldUsdc += amount;
            emit StakingHoldAccrued(amount, stakingHoldUsdc);
        } else {
            _startStakeStream(amount);
        }
    }

    function _startStakeStream(uint256 amount) internal {
        if (amount == 0) return;
        stakeStreams.push(
            StakeStream({amount: uint128(amount), start: uint64(block.timestamp), accounted: 0})
        );
        emit StakeStreamStarted(amount, block.timestamp);
    }

    function _updateStaking(address account) internal {
        uint256 newly = _pendingStreamDelta();
        _accountStreams();

        if (newly > 0) {
            if (totalStaked == 0) {
                stakingHoldUsdc += newly;
                emit StakingHoldAccrued(newly, stakingHoldUsdc);
            } else {
                rewardPerTokenStored += (newly * 1e36) / totalStaked;
                stakingRewardsOutstanding += newly;
            }
        }
        lastStakingUpdate = block.timestamp;

        if (account != address(0)) {
            uint256 earned =
                (stakedOf[account] * (rewardPerTokenStored - userRewardPerTokenPaid[account])) / 1e36;
            stakingRewards[account] += earned;
            userRewardPerTokenPaid[account] = rewardPerTokenStored;
        }
        _pruneFinishedStreams();
    }

    function _pendingStreamDelta() internal view returns (uint256 newly) {
        uint256 n = stakeStreams.length;
        for (uint256 i = 0; i < n; i++) {
            StakeStream storage stream = stakeStreams[i];
            newly += _streamedAmount(stream, block.timestamp) - uint256(stream.accounted);
        }
    }

    function _accountStreams() internal {
        uint256 n = stakeStreams.length;
        for (uint256 i = 0; i < n; i++) {
            StakeStream storage stream = stakeStreams[i];
            stream.accounted = uint128(_streamedAmount(stream, block.timestamp));
        }
    }

    function _streamedAmount(StakeStream storage stream, uint256 timestamp) internal view returns (uint256) {
        if (timestamp <= stream.start) return 0;
        uint256 elapsed = timestamp - stream.start;
        if (elapsed >= InkGridConfig.STAKE_STREAM_DURATION) return stream.amount;
        return (uint256(stream.amount) * elapsed) / InkGridConfig.STAKE_STREAM_DURATION;
    }

    function _parkUnstreamedStaking() internal {
        uint256 remaining;
        uint256 n = stakeStreams.length;
        for (uint256 i = 0; i < n; i++) {
            StakeStream storage stream = stakeStreams[i];
            remaining += uint256(stream.amount) - uint256(stream.accounted);
        }
        delete stakeStreams;
        if (remaining > 0) {
            stakingHoldUsdc += remaining;
            emit StakingHoldAccrued(remaining, stakingHoldUsdc);
        }
    }

    function _pruneFinishedStreams() internal {
        uint256 n = stakeStreams.length;
        uint256 write;
        for (uint256 i = 0; i < n; i++) {
            StakeStream memory stream = stakeStreams[i];
            if (stream.accounted < stream.amount) {
                if (write != i) stakeStreams[write] = stream;
                write++;
            }
        }
        while (stakeStreams.length > write) {
            stakeStreams.pop();
        }
    }

    function _approveSwap(address adapter) internal {
        if (!usdc.approve(adapter, type(uint256).max)) revert TransferFailed();
    }

    function _syncRewards() internal {
        uint256 accounted = rewardPool + motherlodePot + totalUnrefined + totalStaked;
        uint256 bal = gameToken.balanceOf(address(this));
        if (bal > accounted) {
            uint256 added = bal - accounted;
            rewardPool += added;
            emit RewardsSynced(added, rewardPool);
        }
    }
}
