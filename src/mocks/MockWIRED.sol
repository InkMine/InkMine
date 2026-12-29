// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/// @notice Local 404-style mock of WIRED. 1e18 token units correspond to 1 NFT.
/// A normal holder syncs NFTs on transfer. setSkipNFT opts an account out.
/// Transfers that would mint or burn more than 64 NFTs revert unless the account skipped sync.
contract MockWIRED {
    string public constant name = "Mock WIRED";
    string public constant symbol = "mWIRED";
    uint8 public constant decimals = 18;
    uint256 public constant UNIT = 1 ether;
    uint256 public constant SYNC_LIMIT = 64;

    uint256 public totalSupply;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    mapping(address => bool) public skipNFT;
    mapping(address => uint256) public nftBalance;

    event Transfer(address indexed from, address indexed to, uint256 amount);
    event Approval(address indexed owner, address indexed spender, uint256 amount);
    event SkipNFT(address indexed account, bool skip);
    event NFTMint(address indexed to, uint256 count);
    event NFTBurn(address indexed from, uint256 count);

    error InsufficientBalance();
    error InsufficientAllowance();
    error SyncLimit();

    constructor(uint256 supply, address recipient) {
        totalSupply = supply;
        balanceOf[recipient] = supply;
        emit Transfer(address(0), recipient, supply);
        // Initial issuance can exceed the 64-NFT sync limit; later transfers still enforce it.
        nftBalance[recipient] = supply / UNIT;
    }

    function setSkipNFT(bool skip) external {
        skipNFT[msg.sender] = skip;
        emit SkipNFT(msg.sender, skip);
        if (!skip) _sync(msg.sender);
        else nftBalance[msg.sender] = 0;
    }

    function getSkipNFT(address account) external view returns (bool) {
        return skipNFT[account];
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        emit Approval(msg.sender, spender, amount);
        return true;
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        _transfer(msg.sender, to, amount);
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        uint256 allowed = allowance[from][msg.sender];
        if (allowed != type(uint256).max) {
            if (allowed < amount) revert InsufficientAllowance();
            allowance[from][msg.sender] = allowed - amount;
        }
        _transfer(from, to, amount);
        return true;
    }

    function _transfer(address from, address to, uint256 amount) internal {
        if (balanceOf[from] < amount) revert InsufficientBalance();
        unchecked {
            balanceOf[from] -= amount;
            balanceOf[to] += amount;
        }
        emit Transfer(from, to, amount);
        _sync(from);
        _sync(to);
    }

    function _sync(address account) internal {
        if (account == address(0) || skipNFT[account]) return;
        uint256 want = balanceOf[account] / UNIT;
        uint256 have = nftBalance[account];
        if (want > have) {
            uint256 minted = want - have;
            if (minted > SYNC_LIMIT) revert SyncLimit();
            nftBalance[account] = want;
            emit NFTMint(account, minted);
        } else if (have > want) {
            uint256 burned = have - want;
            if (burned > SYNC_LIMIT) revert SyncLimit();
            nftBalance[account] = want;
            emit NFTBurn(account, burned);
        }
    }
}
