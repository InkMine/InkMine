// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Script, console} from "forge-std/Script.sol";
import {VmSafe} from "forge-std/Vm.sol";
import {InkGridMine} from "../src/InkGridMine.sol";
import {InkGridToken} from "../src/token/InkGridToken.sol";
import {PrizeVault} from "../src/PrizeVault.sol";
import {MockHKT} from "../src/mocks/MockHKT.sol";
import {MockWIRED} from "../src/mocks/MockWIRED.sol";
import {MockSwapAdapter} from "../src/mocks/MockSwapAdapter.sol";
import {InkGridConfig} from "../src/InkGridConfig.sol";

/// @notice Ink Sepolia test-launch deployment. Uses mock HKT, mock WIRED, and a mock swap.
/// Does not touch Ink mainnet HKT/WIRED and does not spend mainnet assets.
/// Broadcasting this script requires explicit approval. Dry-run it without --broadcast.
contract DeployInkSepolia is Script {
    error MainnetDisabled();
    error WrongChain(uint256 chainId);
    error MissingPrivateKey();
    error BroadcastNotApproved();

    function run() external {
        if (block.chainid == InkGridConfig.INK_MAINNET_CHAIN_ID) revert MainnetDisabled();
        bool localDryRun = block.chainid == 31337 && vm.envOr("INK_SEPOLIA_DRY_RUN", false);
        if (block.chainid != InkGridConfig.INK_SEPOLIA_CHAIN_ID && !localDryRun) {
            revert WrongChain(block.chainid);
        }

        bool broadcasting = vm.isContext(VmSafe.ForgeContext.ScriptBroadcast)
            || vm.isContext(VmSafe.ForgeContext.ScriptResume);
        if (broadcasting && !vm.envOr("INK_SEPOLIA_BROADCAST_APPROVED", false)) {
            revert BroadcastNotApproved();
        }

        uint256 pk = vm.envOr("PRIVATE_KEY", uint256(0));
        if (pk == 0) revert MissingPrivateKey();
        address deployer = vm.addr(pk);
        address keeper = vm.envOr("KEEPER", deployer);
        address admin = vm.envOr("ADMIN", deployer);
        uint256 roundBlocks = vm.envOr("ROUND_BLOCKS", uint256(30));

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
            roundBlocks,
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

        bool liveSepolia = broadcasting && block.chainid == InkGridConfig.INK_SEPOLIA_CHAIN_ID;
        string memory json = _deploymentJson(
            address(mine),
            address(token),
            address(hkt),
            address(wired),
            address(vault),
            address(swap),
            admin,
            keeper,
            liveSepolia
        );
        if (liveSepolia) {
            vm.writeFile("frontend/deployments/ink-sepolia.json", json);
        } else {
            vm.writeFile("frontend/deployments/ink-sepolia.plan.json", json);
        }

        console.log("network Ink Sepolia");
        console.log("chainId", InkGridConfig.INK_SEPOLIA_CHAIN_ID);
        console.log("mine", address(mine));
        console.log("gem", address(token));
        console.log("mockHkt", address(hkt));
        console.log("mockWired", address(wired));
        console.log("vault", address(vault));
        console.log("mockSwap", address(swap));
        console.log("mainnet HKT left unused", InkGridConfig.HKT_INK);
        console.log("mainnet WIRED left unused", InkGridConfig.WIRED_INK);
    }

    function _deploymentJson(
        address mine,
        address token,
        address hkt,
        address wired,
        address vault,
        address swap,
        address admin,
        address keeper,
        bool ready
    ) internal pure returns (string memory) {
        return string.concat(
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
            '  "environment": "ink-sepolia",\n',
            '  "chainName": "Ink Sepolia",\n',
            '  "chainId": 763373,\n',
            '  "rpcUrl": "https://rpc-gel-sepolia.inkonchain.com",\n',
            '  "explorer": "https://explorer-sepolia.inkonchain.com",\n',
            '  "blockTimeSeconds": 1,\n',
            '  "allowLocalMiner": false,\n',
            '  "mine": "',
            vm.toString(mine),
            '",\n',
            '  "gameToken": "',
            vm.toString(token),
            '",\n',
            '  "hkt": "',
            vm.toString(hkt),
            '",\n',
            '  "wired": "',
            vm.toString(wired),
            '",\n',
            '  "vault": "',
            vm.toString(vault),
            '",\n',
            '  "swap": "',
            vm.toString(swap),
            '",\n',
            '  "admin": "',
            vm.toString(admin),
            '",\n',
            '  "keeper": "',
            vm.toString(keeper),
            '",\n',
            '  "mock": true,\n',
            '  "assets": {\n',
            '    "gameToken": "test Gem (GEM)",\n',
            '    "hkt": "mock",\n',
            '    "wired": "mock",\n',
            '    "swap": "mock"\n',
            "  },\n",
            '  "mainnetHktUnused": "',
            vm.toString(InkGridConfig.HKT_INK),
            '",\n',
            '  "mainnetWiredUnused": "',
            vm.toString(InkGridConfig.WIRED_INK),
            '",\n',
            '  "ready": ',
            ready ? "true" : "false",
            "\n",
            "}\n"
        );
    }
}
