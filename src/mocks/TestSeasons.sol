// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {InkGridMine} from "../InkGridMine.sol";
import {InkGridToken} from "../token/InkGridToken.sol";
import {PrizeVault} from "../PrizeVault.sol";
import {MockHKT} from "./MockHKT.sol";
import {MockQUOTRON} from "./MockQUOTRON.sol";
import {MockUSDC} from "./MockUSDC.sol";
import {MockSwapAdapter} from "./MockSwapAdapter.sol";
import {InkGridConfig} from "../InkGridConfig.sol";

// The mine creation code exceeds EIP-170. Keep two immutable, STOP-prefixed
// data contracts so a reset never accepts executable bytes from a caller.
contract MineCodePart {
    constructor(bytes memory code, uint256 offset, uint256 size) {
        assembly ("memory-safe") {
            let p := add(add(code, 31), offset)
            mstore8(p, 0)
            return(p, add(size, 1))
        }
    }
}

/// @notice Ink Sepolia only. Each season has independent tokens, vault, balances and history.
contract TestSeasons {
    address public immutable operator;
    address public immutable admin;
    address public immutable keeper;
    address private immutable first;
    address private immutable second;
    uint256 private immutable duration;
    uint256 public season;
    mapping(uint256 => InkGridMine) public mines;
    event Started(uint256 indexed season, address indexed mine);

    constructor(address first_, address second_, address admin_, address keeper_) {
        require(block.chainid == InkGridConfig.INK_SEPOLIA_CHAIN_ID || block.chainid == 31337, "Test only");
        operator = msg.sender;
        admin = admin_;
        keeper = keeper_;
        duration = InkGridConfig.DEFAULT_ROUND_BLOCKS;
        require(first_.code.length > 1 && second_.code.length > 1, "Missing mine code");
        first = first_;
        second = second_;
    }

    function _part(address source) private view returns (bytes memory data) {
        data = new bytes(source.code.length - 1);
        assembly ("memory-safe") {
            extcodecopy(source, add(data, 32), 1, mload(data))
        }
    }

    /// @notice A delayed request for an earlier season cannot affect its replacement.
    function setPaused(uint256 expectedSeason, bool value) external {
        require(msg.sender == operator && expectedSeason == season && season != 0, "Operator or season");
        mines[season].setPaused(value);
    }

    function reset(uint256 expected) external returns (InkGridMine mine) {
        require(msg.sender == operator && season == expected, "Operator or season");
        if (expected != 0) {
            InkGridMine old = mines[expected];
            (,,,, bool buys, bool allocating) = old.upkeep();
            require(!buys && !allocating, "Finish buys first");
            old.retire(); // rejects active rounds and open draws
        }
        InkGridToken token = new InkGridToken(InkGridConfig.GEM_TOTAL_SUPPLY, address(this));
        // Extra mock liquidity is separate from the operator's unchanged test balances.
        MockHKT hkt = new MockHKT(105_000_000 ether, address(this));
        MockQUOTRON quotron = new MockQUOTRON(10_000_500 ether, address(this));
        MockUSDC usdc = new MockUSDC(10_000_000 * InkGridConfig.USDC_UNIT, operator);
        MockSwapAdapter swap = new MockSwapAdapter();
        PrizeVault vault = new PrizeVault(address(quotron));
        bytes memory init = bytes.concat(_part(first), _part(second), abi.encode(
            token, hkt, quotron, usdc, vault, swap, admin, keeper, duration, InkGridConfig.DEFAULT_REVEAL_TIMEOUT, uint256(0)
        ));
        assembly ("memory-safe") {
            mine := create(0, add(init, 32), mload(init))
        }
        require(address(mine) != address(0), "Mine creation failed");
        vault.setMine(address(mine));
        swap.bindMine(address(mine));
        token.transfer(address(mine), InkGridConfig.GAME_MINING_RESERVE);
        mine.syncRewards();
        token.transfer(address(swap), 100_000 ether);
        hkt.transfer(address(swap), 100_000_000 ether);
        quotron.transfer(address(swap), 10_000_000 ether);
        hkt.transfer(operator, 5_000_000 ether);
        quotron.transfer(operator, 500 ether);
        swap.setRate(address(hkt), 1_000 ether);
        swap.setRate(address(quotron), 100 ether);
        swap.setRate(address(token), 1 ether); // 1 test GEM per mock USDC
        mines[++season] = mine;
        emit Started(season, address(mine));
    }
}

// Split the mine template before constructing the registry to stay below
// EIP-3860's initcode limit, including constructor arguments.
library SeasonSetup {
    function deploy(address admin, address keeper) internal returns (TestSeasons) {
        bytes memory code = type(InkGridMine).creationCode;
        uint256 half = code.length / 2;
        address first = address(new MineCodePart(code, 0, half));
        address second = address(new MineCodePart(code, half, code.length - half));
        return new TestSeasons(first, second, admin, keeper);
    }
}
