// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {InkGridConfig} from "./InkGridConfig.sol";
import {ISwapAdapter} from "./interfaces/ISwapAdapter.sol";
import {PrizeVault} from "./PrizeVault.sol";

interface IERC20Mine {
    function balanceOf(address account) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
}

/// @title InkGridMine
/// @notice Local v1 mine: 5x5 fee-return rounds, reserved-pool emission, HKT slice, WIRED jackpot.
/// @dev Commit-reveal randomness is not VRF. The keeper who knows the secret can grind block hashes
///      only in the weak sense that a block hash is unknown until mined; miners must trust that the
///      keeper committed before deploys and that the future block hash is not colluded with the keeper.
///      This contract is unaudited. Owner and keeper cannot withdraw miner ETH, mined rewards, or the
///      reserved reward pool.
contract InkGridMine {
    uint256 public constant TILE_COUNT = InkGridConfig.TILE_COUNT;
    uint256 public constant BPS = InkGridConfig.BPS;
    address public constant BURN_SINK = address(0xdead);

    bytes32 public constant TILE_DOMAIN = keccak256("INKGRID_TILE");
    bytes32 public constant MOTHERLODE_DOMAIN = keccak256("INKGRID_MOTHERLODE");
    bytes32 public constant SOLO_DOMAIN = keccak256("INKGRID_SOLO_WINNER");
    bytes32 public constant SOLO_LAYOUT_DOMAIN = keccak256("INKGRID_SOLO_LAYOUT");
    bytes32 public constant JACKPOT_DOMAIN = keccak256("INKGRID_JACKPOT");

    IERC20Mine public immutable gameToken;
    IERC20Mine public immutable hkt;
    IERC20Mine public immutable wired;
    PrizeVault public immutable prizeVault;

    address public owner;
    address public keeper;
    address public adminFeeRecipient;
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
    uint256 public totalUnrefined;
    uint256 public unrefinedIndex; // 1e18 scale; actual = shares * index / 1e18
    uint256 public totalUnrefinedShares;

    uint256 public adminFeesAccrued;
    uint256 public pendingHktEth;
    uint256 public pendingWiredEth;
    uint256 public pendingBuybackEth;
    uint256 public carriedHktEth;
    uint256 public totalEthLiabilities;

    uint256 public jackpotEpoch;
    uint256 public jackpotFillEpoch;
    uint256 public jackpotTotalWeight;
    uint256 public jackpotDrawBlock;
    bool public jackpotDrawOpen;
    address public lastJackpotWinner;
    uint256 public lastJackpotPaid;

    mapping(uint256 => uint256) public soloMask;
    mapping(uint256 => uint256) public roundDeployed;
    mapping(uint256 => uint8) public winningTileOf;
    mapping(uint256 => bool) public roundSettled;
    mapping(uint256 => bool) public roundVoided;
    mapping(uint256 => bool) public motherlodeHitOf;
    mapping(uint256 => address) public soloWinnerOf;
    mapping(uint256 => uint256) public roundHktEth;
    mapping(uint256 => bool) public roundHktAllocated;
    mapping(uint256 => uint256) public tileTotal;
    mapping(uint256 => mapping(uint8 => uint256)) public tileDeployed;
    mapping(uint256 => mapping(uint8 => address[])) internal tileMiners;
    mapping(uint256 => address[]) internal roundMiners;
    mapping(uint256 => mapping(address => bool)) public joinedRound;
    mapping(uint256 => mapping(address => mapping(uint8 => uint256))) public minerTileDeploy;
    mapping(uint256 => mapping(address => uint256)) public minerRoundDeploy;
    mapping(uint256 => mapping(address => uint8)) public minerTilesCovered;

    mapping(address => uint256) public ethClaimable;
    mapping(address => uint256) public hktClaimable;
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
    event AdminFeeRecipientUpdated(address indexed recipient);
    event SwapAdapterUpdated(address indexed adapter);
    event RoundBlocksUpdated(uint256 roundBlocks);
    event TileCommitted(uint256 indexed nextRoundId, bytes32 commitment);
    event JackpotCommitted(bytes32 commitment);
    event RoundOpened(uint256 indexed roundId, uint256 startBlock, uint256 endBlock, uint256 soloMask);
    event Deployed(uint256 indexed roundId, address indexed miner, uint256 amountPerTile, uint8[] tiles);
    event RoundSettled(
        uint256 indexed roundId,
        uint8 winningTile,
        bool motherlodeHit,
        uint256 roundReward,
        uint256 motherlodePaid,
        uint256 adminFee,
        uint256 protocolFee
    );
    event RoundVoided(uint256 indexed roundId);
    event EthClaimed(address indexed miner, uint256 amount);
    event TokensClaimed(address indexed miner, uint256 payout, uint256 refineFee);
    event HktClaimed(address indexed miner, uint256 amount);
    event HktBought(uint256 ethSpent, uint256 hktBought);
    event WiredBought(uint256 ethSpent, uint256 wiredBought);
    event BuybackExecuted(uint256 ethSpent, uint256 tokensBought);
    event BuyDeferred(bytes32 indexed kind, uint256 ethAmount);
    event JackpotDrawOpened(uint256 indexed epoch, uint256 drawBlock, uint256 totalWeight);
    event JackpotPaid(uint256 indexed epoch, address indexed winner, uint256 amount);
    event JackpotDrawVoided(uint256 indexed epoch);
    event AdminFeesClaimed(address indexed recipient, uint256 amount);
    event RewardsSynced(uint256 added, uint256 rewardPool);

    error NotOwner();
    error NotKeeper();
    error NotAdmin();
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
        address wired_,
        address prizeVault_,
        address swapAdapter_,
        address adminFeeRecipient_,
        address keeper_,
        uint256 roundBlocks_,
        uint256 revealTimeout_,
        uint256 minDeployPerTile_
    ) {
        if (
            gameToken_ == address(0) || hkt_ == address(0) || wired_ == address(0) || prizeVault_ == address(0)
                || swapAdapter_ == address(0) || adminFeeRecipient_ == address(0) || keeper_ == address(0)
        ) revert ZeroAddress();

        gameToken = IERC20Mine(gameToken_);
        hkt = IERC20Mine(hkt_);
        wired = IERC20Mine(wired_);
        prizeVault = PrizeVault(prizeVault_);
        swapAdapter = ISwapAdapter(swapAdapter_);
        adminFeeRecipient = adminFeeRecipient_;
        keeper = keeper_;
        owner = msg.sender;
        roundBlocks = roundBlocks_ == 0 ? InkGridConfig.DEFAULT_ROUND_BLOCKS : roundBlocks_;
        revealTimeout = revealTimeout_ == 0 ? InkGridConfig.DEFAULT_REVEAL_TIMEOUT : revealTimeout_;
        minDeployPerTile = minDeployPerTile_;
        unrefinedIndex = 1 ether;
        jackpotEpoch = 1;
        jackpotFillEpoch = 1;
        _syncRewards();
    }

    receive() external payable {
        revert TransferFailed();
    }

    // -------------------------------------------------------------------------
    // Owner / keeper config. No path withdraws miner ETH, rewards, or the pool.
    // -------------------------------------------------------------------------

    function setKeeper(address keeper_) external onlyOwner {
        if (keeper_ == address(0)) revert ZeroAddress();
        keeper = keeper_;
        emit KeeperUpdated(keeper_);
    }

    function setAdminFeeRecipient(address recipient_) external onlyOwner {
        if (recipient_ == address(0)) revert ZeroAddress();
        adminFeeRecipient = recipient_;
        emit AdminFeeRecipientUpdated(recipient_);
    }

    function setSwapAdapter(address adapter_) external onlyOwner {
        if (adapter_ == address(0)) revert ZeroAddress();
        swapAdapter = ISwapAdapter(adapter_);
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

    function deploy(uint8[] calldata tiles) external payable nonReentrant {
        uint256 n = tiles.length;
        if (n == 0 || n > TILE_COUNT) revert BadTiles();
        if (msg.value == 0 || msg.value % n != 0) revert BadValue();
        uint256 amountPerTile = msg.value / n;
        if (amountPerTile < minDeployPerTile) revert BadValue();

        if (!roundOpen) _openRound();
        if (block.number >= endBlock) revert RoundClosed();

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

        minerRoundDeploy[id][msg.sender] += msg.value;
        roundDeployed[id] += msg.value;
        totalEthLiabilities += msg.value;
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

        _settle(secret, futureHash, winningTile, motherlodeHit);
    }

    function voidRound() external nonReentrant {
        if (!roundOpen) revert RoundClosed();
        if (block.number <= endBlock + revealTimeout) revert VoidTooEarly();

        uint256 id = roundId;
        address[] storage miners = roundMiners[id];
        for (uint256 i = 0; i < miners.length; i++) {
            address miner = miners[i];
            uint256 refund = minerRoundDeploy[id][miner];
            ethClaimable[miner] += refund;
        }

        roundOpen = false;
        roundVoided[id] = true;
        tileCommitment = bytes32(0);
        emit RoundVoided(id);
    }

    function claimEth() external nonReentrant {
        uint256 amount = ethClaimable[msg.sender];
        if (amount == 0) revert NothingToClaim();
        ethClaimable[msg.sender] = 0;
        totalEthLiabilities -= amount;
        (bool ok,) = msg.sender.call{value: amount}("");
        if (!ok) revert TransferFailed();
        emit EthClaimed(msg.sender, amount);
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

    function claimAdminFees() external nonReentrant {
        if (msg.sender != adminFeeRecipient) revert NotAdmin();
        uint256 amount = adminFeesAccrued;
        if (amount == 0) revert NothingToClaim();
        adminFeesAccrued = 0;
        totalEthLiabilities -= amount;
        (bool ok,) = msg.sender.call{value: amount}("");
        if (!ok) revert TransferFailed();
        emit AdminFeesClaimed(msg.sender, amount);
    }

    /// @notice Anyone can try the deferred buys. Failures leave ETH pending and never touch refunds.
    function executeBuys() external nonReentrant {
        _buyHkt();
        _buyWired();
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
        uint256 prize = InkGridConfig.WIRED_UNIT;
        if (prizeVault.wiredBalance() < prize) revert JackpotNotReady();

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

    function isSoloTile(uint256 id, uint8 tile) public view returns (bool) {
        return (soloMask[id] & (1 << tile)) != 0;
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

    function wiredJackpotBalance() public view returns (uint256) {
        return prizeVault.wiredBalance();
    }

    function currentSoloMask() external view returns (uint256) {
        return soloMask[roundId];
    }

    function getTileTotals(uint256 id) external view returns (uint256[25] memory totals) {
        for (uint8 i = 0; i < 25; i++) {
            totals[i] = tileDeployed[id][i];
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
        _assignSoloTiles(id);
        emit RoundOpened(id, startBlock, endBlock, soloMask[id]);
    }

    function _assignSoloTiles(uint256 id) internal {
        uint8[25] memory idx;
        for (uint8 i = 0; i < 25; i++) {
            idx[i] = i;
        }
        uint256 seed = uint256(
            keccak256(abi.encode(block.prevrandao, blockhash(block.number - 1), id, SOLO_LAYOUT_DOMAIN))
        );
        for (uint256 i = 24; i > 0; i--) {
            seed = uint256(keccak256(abi.encode(seed, i)));
            uint256 j = seed % (i + 1);
            (idx[i], idx[j]) = (idx[j], idx[i]);
        }
        uint256 mask;
        for (uint256 k = 0; k < InkGridConfig.SOLO_TILE_COUNT; k++) {
            mask |= (1 << idx[k]);
        }
        soloMask[id] = mask;
    }

    function _settle(bytes32 secret, bytes32 futureHash, uint8 winningTile, bool motherlodeHit) internal {
        uint256 id = roundId;
        winningTileOf[id] = winningTile;
        motherlodeHitOf[id] = motherlodeHit;

        uint256 adminFee;
        uint256 protocolFee;
        uint256 losingDeploy;
        uint256 winTileTotal = tileDeployed[id][winningTile];

        address[] storage miners = roundMiners[id];
        for (uint256 i = 0; i < miners.length; i++) {
            address miner = miners[i];
            uint256 refund;
            for (uint8 tile = 0; tile < 25; tile++) {
                uint256 amount = minerTileDeploy[id][miner][tile];
                if (amount == 0) continue;
                uint256 adminCut = (amount * InkGridConfig.ADMIN_FEE_BPS) / BPS;
                adminFee += adminCut;
                uint256 afterAdmin = amount - adminCut;
                if (tile == winningTile) {
                    refund += afterAdmin;
                } else {
                    uint256 protocolCut = afterAdmin / 10;
                    protocolFee += protocolCut;
                    refund += afterAdmin - protocolCut;
                    losingDeploy += amount;
                }
            }
            ethClaimable[miner] += refund;
            _updateStreakAndTickets(id, miner);
        }

        adminFeesAccrued += adminFee;

        uint256 hktEth = (losingDeploy * InkGridConfig.LOSE_HKT_BPS) / BPS;
        uint256 wiredEth = (losingDeploy * InkGridConfig.LOSE_WIRED_BPS) / BPS;
        if (hktEth + wiredEth > protocolFee) {
            // Rounding guard: never allocate more than the collected protocol fee.
            if (protocolFee < wiredEth) {
                wiredEth = protocolFee;
                hktEth = 0;
            } else {
                hktEth = protocolFee - wiredEth;
            }
        }
        uint256 buybackEth = protocolFee - hktEth - wiredEth;

        pendingWiredEth += wiredEth;
        pendingBuybackEth += buybackEth;

        if (winTileTotal == 0) {
            carriedHktEth += hktEth;
        } else {
            uint256 hktForRound = hktEth + carriedHktEth;
            carriedHktEth = 0;
            roundHktEth[id] = hktForRound;
            pendingHktEth += hktForRound;
            pendingHktRounds.push(id);
        }

        uint256 roundReward;
        uint256 motherlodePaid;
        if (rewardPool >= InkGridConfig.EMISSION_DENOM) {
            roundReward = rewardPool / InkGridConfig.EMISSION_DENOM;
        }
        uint256 motherlodeAdd = roundReward / InkGridConfig.MOTHERLODE_DIVISOR;
        if (motherlodeAdd > 0) {
            rewardPool -= motherlodeAdd;
            motherlodePot += motherlodeAdd;
        }

        if (winTileTotal > 0 && roundReward > 0) {
            rewardPool -= roundReward;
            _payTileReward(id, winningTile, roundReward, secret, futureHash);
        }

        if (motherlodeHit && winTileTotal > 0 && motherlodePot > 0) {
            motherlodePaid = motherlodePot;
            motherlodePot = 0;
            _payTileReward(id, winningTile, motherlodePaid, secret, futureHash);
        }

        if (winTileTotal > 0 && isSoloTile(id, winningTile)) {
            soloWinnerOf[id] = _pickSoloWinner(id, winningTile, secret, futureHash);
        }

        roundOpen = false;
        roundSettled[id] = true;
        tileCommitment = bytes32(0);

        emit RoundSettled(id, winningTile, motherlodeHit, roundReward, motherlodePaid, adminFee, protocolFee);
        _maybeOpenJackpotDraw();
    }

    function _payTileReward(uint256 id, uint8 tile, uint256 reward, bytes32 secret, bytes32 futureHash) internal {
        if (reward == 0) return;
        uint256 total = tileDeployed[id][tile];
        if (total == 0) return;

        if (isSoloTile(id, tile)) {
            address winner = _pickSoloWinner(id, tile, secret, futureHash);
            soloWinnerOf[id] = winner;
            _addUnrefined(winner, reward);
            return;
        }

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

    function _pickSoloWinner(uint256 id, uint8 tile, bytes32 secret, bytes32 futureHash)
        internal
        view
        returns (address)
    {
        uint256 total = tileDeployed[id][tile];
        uint256 entropy = uint256(keccak256(abi.encode(secret, futureHash, SOLO_DOMAIN, id, tile)));
        uint256 pick = entropy % total;
        address[] storage miners = tileMiners[id][tile];
        for (uint256 i = 0; i < miners.length; i++) {
            uint256 stake = minerTileDeploy[id][miners[i]][tile];
            if (pick < stake) return miners[i];
            pick -= stake;
        }
        return miners[miners.length - 1];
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
        uint256 ethAmt = pendingHktEth;
        if (ethAmt == 0) return;
        pendingHktEth = 0;
        totalEthLiabilities -= ethAmt;
        try swapAdapter.swapExactEthForTokens{value: ethAmt}(address(hkt), 0, address(this)) returns (uint256 bought) {
            emit HktBought(ethAmt, bought);
            _allocateHkt(bought);
        } catch {
            pendingHktEth = ethAmt;
            totalEthLiabilities += ethAmt;
            emit BuyDeferred(keccak256("HKT"), ethAmt);
        }
    }

    function _allocateHkt(uint256 bought) internal {
        if (bought == 0) return;
        uint256 remaining = bought;
        uint256 rounds = pendingHktRounds.length;
        uint256 totalHktEth;
        uint256 unallocated;
        for (uint256 i = 0; i < rounds; i++) {
            uint256 id = pendingHktRounds[i];
            if (!roundHktAllocated[id]) {
                totalHktEth += roundHktEth[id];
                unallocated++;
            }
        }
        if (totalHktEth == 0 || unallocated == 0) return;

        uint256 processed;
        for (uint256 i = 0; i < rounds; i++) {
            uint256 id = pendingHktRounds[i];
            if (roundHktAllocated[id]) continue;
            processed++;
            uint256 slice;
            if (processed == unallocated) {
                slice = remaining;
            } else {
                slice = (bought * roundHktEth[id]) / totalHktEth;
                remaining -= slice;
            }
            _creditRoundHkt(id, slice);
            roundHktAllocated[id] = true;
        }
    }

    function _creditRoundHkt(uint256 id, uint256 amount) internal {
        if (amount == 0) return;
        uint8 tile = winningTileOf[id];
        uint256 total = tileDeployed[id][tile];
        if (total == 0) return;

        if (isSoloTile(id, tile)) {
            address winner = soloWinnerOf[id];
            if (winner == address(0)) {
                winner = tileMiners[id][tile][0];
            }
            hktClaimable[winner] += amount;
            return;
        }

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

    function _buyWired() internal {
        uint256 ethAmt = pendingWiredEth;
        if (ethAmt == 0) return;
        pendingWiredEth = 0;
        totalEthLiabilities -= ethAmt;
        try swapAdapter.swapExactEthForTokens{value: ethAmt}(address(wired), 0, address(prizeVault)) returns (
            uint256 bought
        ) {
            emit WiredBought(ethAmt, bought);
        } catch {
            pendingWiredEth = ethAmt;
            totalEthLiabilities += ethAmt;
            emit BuyDeferred(keccak256("WIRED"), ethAmt);
        }
    }

    function _buyback() internal {
        uint256 ethAmt = pendingBuybackEth;
        if (ethAmt == 0) return;
        pendingBuybackEth = 0;
        totalEthLiabilities -= ethAmt;
        try swapAdapter.swapExactEthForTokens{value: ethAmt}(address(gameToken), 0, BURN_SINK) returns (
            uint256 bought
        ) {
            emit BuybackExecuted(ethAmt, bought);
        } catch {
            pendingBuybackEth = ethAmt;
            totalEthLiabilities += ethAmt;
            emit BuyDeferred(keccak256("BUYBACK"), ethAmt);
        }
    }

    function _maybeOpenJackpotDraw() internal {
        if (jackpotDrawOpen) return;
        if (jackpotCommitment == bytes32(0)) return;
        if (prizeVault.wiredBalance() < InkGridConfig.WIRED_UNIT) return;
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

    function _syncRewards() internal {
        uint256 accounted = rewardPool + motherlodePot + totalUnrefined;
        uint256 bal = gameToken.balanceOf(address(this));
        if (bal > accounted) {
            uint256 added = bal - accounted;
            rewardPool += added;
            emit RewardsSynced(added, rewardPool);
        }
    }
}
