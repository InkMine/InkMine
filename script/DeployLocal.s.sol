// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Script, console} from "forge-std/Script.sol";
import {InkGridMine} from "../src/InkGridMine.sol";
import {InkGridToken} from "../src/token/InkGridToken.sol";
import {PrizeVault} from "../src/PrizeVault.sol";
import {MockHKT} from "../src/mocks/MockHKT.sol";
import {MockWIRED} from "../src/mocks/MockWIRED.sol";
import {MockSwapAdapter} from "../src/mocks/MockSwapAdapter.sol";
import {InkGridConfig} from "../src/InkGridConfig.sol";

/// @notice Local-only deployment. Uses mocks. Does not touch Ink mainnet.
contract DeployLocal is Script {
    function run() external {
        uint256 pk = vm.envOr("PRIVATE_KEY", uint256(0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80));
        address deployer = vm.addr(pk);
        address keeper = vm.envOr("KEEPER", deployer);
        address admin = vm.envOr("ADMIN", deployer);

        vm.startBroadcast(pk);

        InkGridToken token = new InkGridToken(1_000_000 ether, deployer);
        MockHKT hkt = new MockHKT(10_000_000 ether, deployer);
        MockWIRED wired = new MockWIRED(1_000 ether, deployer);
        wired.setSkipNFT(true);
        MockSwapAdapter swap = new MockSwapAdapter();
        PrizeVault vault = new PrizeVault(address(wired));

        InkGridMine mine = new InkGridMine(
            address(token),
            address(hkt),
            address(wired),
            address(vault),
            address(swap),
            admin,
            keeper,
            20,
            InkGridConfig.DEFAULT_REVEAL_TIMEOUT,
            0
        );
        vault.setMine(address(mine));

        token.transfer(address(mine), 600_000 ether);
        mine.syncRewards();
        swap.skipWiredNfts(address(wired));
        token.transfer(address(swap), 200_000 ether);
        hkt.transfer(address(swap), 5_000_000 ether);
        wired.transfer(address(swap), 500 ether);

        swap.setRate(address(hkt), 1_000 ether);
        swap.setRate(address(wired), 100 ether);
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
            '  "hkt": "',
            vm.toString(address(hkt)),
            '",\n',
            '  "wired": "',
            vm.toString(address(wired)),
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
            '    "hkt": "mock",\n',
            '    "wired": "mock",\n',
            '    "swap": "mock"\n',
            "  },\n",
            '  "ready": true\n',
            "}\n"
        );
        vm.writeFile("frontend/deployments/local.json", json);

        console.log("mine", address(mine));
        console.log("token", address(token));
        console.log("hkt", address(hkt));
        console.log("wired", address(wired));
        console.log("vault", address(vault));
        console.log("swap", address(swap));
    }
}
