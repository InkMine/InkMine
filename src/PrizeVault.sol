// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

interface IDonationMine {
    function prizeVault() external view returns (address);
    function gameToken() external view returns (address);
    function hkt() external view returns (address);
    function paused() external view returns (bool);
    function retired() external view returns (bool);
    function settling() external view returns (bool);
    function refunding() external view returns (bool);
    function roundOpen() external view returns (bool);
    function closesAt() external view returns (uint256);
    function endBlock() external view returns (uint256);
    function jackpotDrawOpen() external view returns (bool);
}

interface IERC20View {
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function balanceOf(address account) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
}

interface ISkipNft {
    function setSkipNFT(bool skip) external;
}

/// @notice Holds QUOTRON for the grand prize. If a token exposes setSkipNFT, the vault opts out.
contract PrizeVault {
    address public immutable quotron;
    address public immutable deployer;
    address public mine;

    struct Usage {
        uint64 day;
        uint192 amount;
    }

    // Only the current UTC day is needed. A donor cannot avoid the global cap by switching wallets.
    mapping(uint8 => mapping(address => Usage)) private walletUsage;
    mapping(uint8 => Usage) private globalUsage;
    error DonationUnavailable();
    error UnknownAsset();
    event Donated(address indexed donor, uint8 indexed kind, uint256 amount, uint256 indexed day);

    error NotMine();
    error NotDeployer();
    error MineAlreadySet();
    error TransferFailed();

    constructor(address quotron_) {
        quotron = quotron_;
        deployer = msg.sender;
        _trySkipNft();
    }

    function setMine(address mine_) external {
        if (msg.sender != deployer) revert NotDeployer();
        if (mine != address(0)) revert MineAlreadySet();
        mine = mine_;
        _trySkipNft();
    }

    function quotronBalance() external view returns (uint256) {
        return IERC20View(quotron).balanceOf(address(this));
    }

    /// @notice 0 = Motherlode GEM, 1 = Motherlode HKT, 2 = QUOTRON draw. All use 18 decimals.
    function limits(uint8 kind) public pure returns (uint256 min, uint256 max, uint256 walletDaily, uint256 globalDaily) {
        if (kind == 0) return (0.01 ether, 10 ether, 20 ether, 100 ether);
        if (kind == 1) return (1 ether, 10_000 ether, 20_000 ether, 100_000 ether);
        if (kind == 2) return (0.0001 ether, 0.1 ether, 0.2 ether, 1 ether);
        revert UnknownAsset();
    }

    function _used(Usage storage usage) private view returns (uint256) {
        return usage.day == block.timestamp / 1 days ? usage.amount : 0;
    }

    function donationRoom(uint8 kind, address donor) public view returns (uint256) {
        (uint256 min, uint256 max, uint256 walletDaily, uint256 globalDaily) = limits(kind);
        IDonationMine m = IDonationMine(mine);
        if (
            donor == address(0) || mine == address(0) || m.prizeVault() != address(this) || m.paused() || m.retired()
                || m.settling() || m.refunding()
                || (m.roundOpen() && (block.timestamp >= m.closesAt() || block.number >= m.endBlock()))
                || (kind == 2 && (m.jackpotDrawOpen() || IERC20View(quotron).balanceOf(address(this)) >= 1 ether))
        ) return 0;
        uint256 room = walletDaily - _used(walletUsage[kind][donor]);
        uint256 remaining = globalDaily - _used(globalUsage[kind]);
        if (remaining < room) room = remaining;
        if (max < room) room = max;
        return room < min ? 0 : room;
    }

    /// @dev Called under the bound mine's reentrancy guard. The mine always passes msg.sender.
    function collectDonation(address donor, uint8 kind, uint256 amount) external {
        if (msg.sender != mine) revert NotMine();
        (uint256 min,,,) = limits(kind);
        if (amount < min || amount > donationRoom(kind, donor)) revert DonationUnavailable();
        uint64 day = uint64(block.timestamp / 1 days);
        walletUsage[kind][donor] = Usage(day, uint192(_used(walletUsage[kind][donor]) + amount));
        globalUsage[kind] = Usage(day, uint192(_used(globalUsage[kind]) + amount));

        IDonationMine m = IDonationMine(mine);
        address recipient = kind == 2 ? address(this) : mine;
        IERC20View token = IERC20View(kind == 2 ? quotron : (kind == 0 ? m.gameToken() : m.hkt()));
        uint256 beforeBalance = token.balanceOf(recipient);
        if (!token.transferFrom(donor, recipient, amount) || token.balanceOf(recipient) != beforeBalance + amount) {
            revert TransferFailed();
        }
        emit Donated(donor, kind, amount, day);
    }

    function payWinner(address winner, uint256 amount) external {
        if (msg.sender != mine) revert NotMine();
        if (!IERC20View(quotron).transfer(winner, amount)) revert TransferFailed();
    }

    function _trySkipNft() internal {
        try ISkipNft(quotron).setSkipNFT(true) {} catch {}
    }
}
