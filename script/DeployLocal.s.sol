// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Script, console} from "forge-std/Script.sol";
import {InkGridMine} from "../src/InkGridMine.sol";
import {InkGridToken} from "../src/token/InkGridToken.sol";
import {PrizeVault} from "../src/PrizeVault.sol";
import {MockHKT} from "../src/mocks/MockHKT.sol";
import {MockQUOTRON} from "../src/mocks/MockQUOTRON.sol";
import {MockUSDC} from "../src/mocks/MockUSDC.sol";
import {MockSwapAdapter} from "../src/mocks/MockSwapAdapter.sol";
import {InkGridConfig} from "../src/InkGridConfig.sol";

/// @notice Local-only deployment. Uses mocks. Does not touch Ink mainnet.
contract DeployLocal is Script {
    function run() external {
        require(block.chainid == 31337, "Local chain only");
        uint256 pk =
            vm.envOr("PRIVATE_KEY", uint256(0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80));
        address deployer = vm.addr(pk);
        address keeper = vm.envOr("KEEPER", deployer);
        address admin = vm.envOr("ADMIN", deployer);
        address localMiner = 0x70997970C51812dc3A010C7d01b50e0d17dc79C8;

        vm.startBroadcast(pk);

        InkGridToken token = new InkGridToken(InkGridConfig.GEM_TOTAL_SUPPLY, deployer);
        MockHKT hkt = new MockHKT(10_000_000 ether, deployer);
        MockQUOTRON quotron = new MockQUOTRON(1_000 ether, deployer);
        MockUSDC usdc = new MockUSDC(10_000_000 * InkGridConfig.USDC_UNIT, deployer);
        MockSwapAdapter swap = new MockSwapAdapter();
        PrizeVault vault = new PrizeVault(address(quotron));

        InkGridMine mine = new InkGridMine(
            address(token),
            address(hkt),
            address(quotron),
            address(usdc),
            address(vault),
            address(swap),
            admin,
            keeper,
            InkGridConfig.DEFAULT_ROUND_BLOCKS,
            InkGridConfig.DEFAULT_REVEAL_TIMEOUT,
            0
        );
        vault.setMine(address(mine));

        token.transfer(address(mine), InkGridConfig.GAME_MINING_RESERVE);
        mine.syncRewards();
        token.transfer(address(swap), 99_000 ether);
        token.transfer(localMiner, 1_000 ether);
        hkt.transfer(address(swap), 5_000_000 ether);
        quotron.transfer(address(swap), 500 ether);
        usdc.transfer(localMiner, 1_000_000 * InkGridConfig.USDC_UNIT);

        swap.setRate(address(hkt), 1_000 ether);
        swap.setRate(address(quotron), 100 ether);
        swap.setRate(address(token), 2_000 ether);

        vm.stopBroadcast();

        string memory json = string.concat(
            "{\n",
            '  "gameName": "',
            InkGridConfig.GAME_NAME,
            '",\n',
            '  "tokenName": "',
            InkGridConfig.TOKEN_NAME,
            '",\n',
            '  "tokenSymbol": "',
            InkGridConfig.TOKEN_SYMBOL,
            '",\n',
            '  "environment": "local",\n',
            '  "chainName": "Anvil",\n',
            '  "chainId": 31337,\n',
            '  "rpcUrl": "http://127.0.0.1:8545",\n',
            '  "explorer": "",\n',
            '  "blockTimeSeconds": 1,\n',
            '  "allowLocalMiner": true,\n',
            '  "mine": "',
            vm.toString(address(mine)),
            '",\n',
            '  "gameToken": "',
            vm.toString(address(token)),
            '",\n',
            '  "usdc": "',
            vm.toString(address(usdc)),
            '",\n',
            '  "hkt": "',
            vm.toString(address(hkt)),
            '",\n',
            '  "quotron": "',
            vm.toString(address(quotron)),
            '",\n',
            '  "vault": "',
            vm.toString(address(vault)),
            '",\n',
            '  "swap": "',
            vm.toString(address(swap)),
            '",\n',
            '  "admin": "',
            vm.toString(admin),
            '",\n',
            '  "keeper": "',
            vm.toString(keeper),
            '",\n',
            '  "mock": true,\n',
            '  "assets": {\n',
            '    "gameToken": "local Gem (GEM)",\n',
            '    "usdc": "mock USDC, 6 decimals",\n',
            '    "hkt": "mock",\n',
            '    "quotron": "mock",\n',
            '    "swap": "mock"\n',
            "  },\n",
            '  "ready": true\n',
            "}\n"
        );
        vm.writeFile("frontend/deployments/local.json", json);

        console.log("mine", address(mine));
        console.log("token", address(token));
        console.log("usdc", address(usdc));
        console.log("hkt", address(hkt));
        console.log("quotron", address(quotron));
        console.log("vault", address(vault));
        console.log("swap", address(swap));
    }
}
