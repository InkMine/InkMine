// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Script, console} from "forge-std/Script.sol";
import {VmSafe} from "forge-std/Vm.sol";
import {InkGridMine} from "../src/InkGridMine.sol";
import {TestSeasons, SeasonSetup} from "../src/mocks/TestSeasons.sol";
import {InkGridConfig} from "../src/InkGridConfig.sol";

/// @notice Ink Sepolia test-launch deployment. Uses mock USDC, mock HKT, mock QUOTRON, and a mock swap.
/// Does not touch Ink mainnet HKT/QUOTRON and does not spend mainnet assets.
/// Broadcasting this script requires explicit approval. Dry-run it without --broadcast.
contract DeployInkSepoliaV3 is Script {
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
        if (broadcasting && (localDryRun || !vm.envOr("INK_SEPOLIA_BROADCAST_APPROVED", false))) {
            revert BroadcastNotApproved();
        }

        uint256 pk = vm.envOr("PRIVATE_KEY", uint256(0));
        if (pk == 0) revert MissingPrivateKey();
        address deployer = vm.addr(pk);
        address keeper = vm.envOr("KEEPER", deployer);
        address admin = vm.envOr("ADMIN", deployer);

        vm.startBroadcast(pk);

        TestSeasons registry = SeasonSetup.deploy(admin, keeper);
        InkGridMine mine = registry.reset(0);
        vm.stopBroadcast();

        address token = address(mine.gameToken());
        address hkt = address(mine.hkt());
        address usdc = address(mine.usdc());
        address quotron = address(mine.quotron());
        address swap = address(mine.swapAdapter());
        address vault = address(mine.prizeVault());

        // Require a real compressed Quicknet signature to work during simulation.
        bytes memory proof = hex"8d2c8bbc37170dbacc5e280a21d4e195cff5f32a19fd6a58633fa4e4670478b5fb39bc13dd8f8c4372c5a76191198ac5";
        require(mine.verifier().verify(proof, 20791007) == sha256(proof), "Quicknet preflight failed");
        require(mine.prizeVault().mine() == address(mine) && mine.rewardPool() == InkGridConfig.GAME_MINING_RESERVE, "setup");
        require(mine.roundBlocks() == 60 && address(mine.autoMiner().mine()) == address(mine), "AutoMiner setup");
        string memory json = _deploymentJson(
            address(mine),
            address(token),
            address(usdc),
            address(hkt),
            address(quotron),
            address(vault),
            address(swap),
            admin,
            keeper,
            address(registry)
        );
        // Foundry executes this before receipts arrive. Only a post-deployment RPC check
        // may mark addresses ready in the public frontend.
        vm.writeFile("frontend/deployments/ink-sepolia-v3.plan.json", json);

        console.log("network Ink Sepolia");
        console.log("chainId", InkGridConfig.INK_SEPOLIA_CHAIN_ID);
        console.log("mine", address(mine));
        console.log("gem", address(token));
        console.log("mockUsdc", address(usdc));
        console.log("mockHkt", address(hkt));
        console.log("mockQuotron", address(quotron));
        console.log("vault", address(vault));
        console.log("mockSwap", address(swap));
        console.log("mainnet HKT left unused", InkGridConfig.HKT_INK);
        console.log("mainnet QUOTRON left unused", InkGridConfig.QUOTRON_INK);
    }

    function _deploymentJson(
        address mine,
        address token,
        address usdc,
        address hkt,
        address quotron,
        address vault,
        address swap,
        address admin,
        address keeper,
        address registry
    ) internal pure returns (string memory) {
        string memory head = string.concat(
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
            '  "allowLocalMiner": false,\n'
        );
        string memory addrs = string.concat(
            '  "mine": "',
            vm.toString(mine),
            '",\n',
            '  "gameToken": "',
            vm.toString(token),
            '",\n',
            '  "usdc": "',
            vm.toString(usdc),
            '",\n',
            '  "hkt": "',
            vm.toString(hkt),
            '",\n',
            '  "quotron": "',
            vm.toString(quotron),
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
            '",\n'
        );
        string memory tail = string.concat(
            '  "mock": true,\n',
            '  "assets": {\n',
            '    "gameToken": "test Gem (GEM)",\n',
            '    "usdc": "mock USDC, 6 decimals",\n',
            '    "hkt": "mock",\n',
            '    "quotron": "mock",\n',
            '    "swap": "mock"\n',
            "  },\n",
            '  "mainnetHktUnused": "',
            vm.toString(InkGridConfig.HKT_INK),
            '",\n',
            '  "mainnetQuotronUnused": "',
            vm.toString(InkGridConfig.QUOTRON_INK),
            '",\n',
            '  "ready": ',
            'false,\n  "registry": "',
            vm.toString(registry),
            '"',
            "\n",
            "}\n"
        );
        return string.concat(head, addrs, tail);
    }
}
