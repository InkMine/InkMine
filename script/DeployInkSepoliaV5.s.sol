// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Script, console} from "forge-std/Script.sol";
import {VmSafe} from "forge-std/Vm.sol";
import {InkGridMine} from "../src/InkGridMine.sol";
import {BurnPool} from "../src/BurnPool.sol";
import {InkGridConfig} from "../src/InkGridConfig.sol";
import {TestSeasons, SeasonSetup} from "../src/mocks/TestSeasons.sol";

/// @notice Fresh V5 test registry with operator maintenance and refillable mining plans.
/// No transaction targets an earlier season or any mainnet asset.
contract DeployInkSepoliaV5 is Script {
    string private constant BASE = "frontend/deployments/ink-sepolia-v5";

    error MainnetDisabled();
    error WrongChain(uint256 chainId);
    error MissingPrivateKey();
    error BroadcastNotApproved();
    error AlreadyDeployed();

    function run() external {
        if (block.chainid == InkGridConfig.INK_MAINNET_CHAIN_ID) revert MainnetDisabled();
        bool dryRun = vm.envOr("INK_SEPOLIA_DRY_RUN", false);
        if (block.chainid != InkGridConfig.INK_SEPOLIA_CHAIN_ID && !(block.chainid == 31337 && dryRun)) {
            revert WrongChain(block.chainid);
        }
        bool broadcasting =
            vm.isContext(VmSafe.ForgeContext.ScriptBroadcast) || vm.isContext(VmSafe.ForgeContext.ScriptResume);
        if (broadcasting) {
            if (dryRun || !vm.envOr("INK_SEPOLIA_BROADCAST_APPROVED", false)) revert BroadcastNotApproved();
            if (vm.exists(string.concat(BASE, ".json"))) revert AlreadyDeployed();
        }

        uint256 pk = vm.envOr("PRIVATE_KEY", uint256(0));
        if (pk == 0) revert MissingPrivateKey();
        address deployer = vm.addr(pk);
        address keeper = vm.envOr("KEEPER", deployer);
        address admin = vm.envOr("ADMIN", deployer);

        vm.startBroadcast(pk);
        // The template stays in two immutable data contracts. Never embed the
        // full template in the registry's creation transaction (EIP-3860).
        TestSeasons registry = SeasonSetup.deploy(admin, keeper);
        InkGridMine mine = registry.reset(0);
        vm.stopBroadcast();

        require(registry.operator() == deployer && registry.mines(1) == mine, "Season setup");
        _preflight(mine);
        // Simulation block numbers and timestamps can differ from the mined receipt.
        // Only the Node verifier records those fields and marks a deployment ready.
        string memory suffix = broadcasting ? ".plan.json" : ".simulation.json";
        vm.writeFile(string.concat(BASE, suffix), _plan(registry, mine));
        console.log("Ink Sepolia V5 registry", address(registry));
        console.log("mine", address(mine));
        console.log("burnPool", address(mine.burnPool()));
        console.log("test GEM", address(mine.gameToken()));
        console.log("mock USDC", address(mine.usdc()));
    }

    function _preflight(InkGridMine mine) private view {
        bytes memory proof =
            hex"8d2c8bbc37170dbacc5e280a21d4e195cff5f32a19fd6a58633fa4e4670478b5fb39bc13dd8f8c4372c5a76191198ac5";
        require(mine.verifier().verify(proof, 20791007) == sha256(proof), "Quicknet preflight failed");
        require(
            mine.prizeVault().mine() == address(mine) && mine.rewardPool() == InkGridConfig.GAME_MINING_RESERVE,
            "Reserve"
        );
        require(mine.roundBlocks() == 60 && address(mine.autoMiner().mine()) == address(mine), "AutoMiner setup");
        BurnPool pool = mine.burnPool();
        require(
            address(pool.mine()) == address(mine) && address(pool.usdc()) == address(mine.usdc())
                && address(pool.gameToken()) == address(mine.gameToken()) && !pool.useBurnSink(),
            "BurnPool wiring"
        );
        require(
            pool.totalBurned() == 0 && pool.totalFundedUsdc() == 0 && pool.totalClaimedUsdc() == 0
                && pool.heldUsdc() == 0 && pool.usdc().balanceOf(address(pool)) == 0
                && pool.gameToken().totalSupply() == InkGridConfig.GEM_TOTAL_SUPPLY && mine.totalStaked() == 0
                && mine.totalStakingFundedUsdc() == 0 && mine.totalRefineFeesGem() == 0,
            "Unexpected launch rewards"
        );
    }

    function _plan(TestSeasons registry, InkGridMine mine) private returns (string memory) {
        string memory key = "ink-sepolia-v5";
        vm.serializeUint(key, "version", 5);
        vm.serializeString(key, "gameName", InkGridConfig.GAME_NAME);
        vm.serializeString(key, "tokenName", InkGridConfig.TOKEN_NAME);
        vm.serializeString(key, "tokenSymbol", InkGridConfig.TOKEN_SYMBOL);
        vm.serializeString(key, "environment", "ink-sepolia");
        vm.serializeString(key, "chainName", "Ink Sepolia");
        vm.serializeUint(key, "chainId", InkGridConfig.INK_SEPOLIA_CHAIN_ID);
        vm.serializeString(key, "rpcUrl", "https://rpc-gel-sepolia.inkonchain.com");
        vm.serializeString(key, "explorer", "https://explorer-sepolia.inkonchain.com");
        vm.serializeUint(key, "blockTimeSeconds", 1);
        vm.serializeBool(key, "allowLocalMiner", false);
        vm.serializeAddress(key, "registry", address(registry));
        vm.serializeAddress(key, "mine", address(mine));
        vm.serializeAddress(key, "burnPool", address(mine.burnPool()));
        vm.serializeBool(key, "useBurnSink", mine.burnPool().useBurnSink());
        vm.serializeAddress(key, "gameToken", address(mine.gameToken()));
        vm.serializeAddress(key, "usdc", address(mine.usdc()));
        vm.serializeAddress(key, "hkt", address(mine.hkt()));
        vm.serializeAddress(key, "quotron", address(mine.quotron()));
        vm.serializeAddress(key, "vault", address(mine.prizeVault()));
        vm.serializeAddress(key, "swap", address(mine.swapAdapter()));
        vm.serializeAddress(key, "admin", registry.admin());
        vm.serializeAddress(key, "keeper", registry.keeper());
        vm.serializeBool(key, "mock", true);
        vm.serializeString("mock-assets", "gameToken", "burnable test Gem (GEM)");
        vm.serializeString("mock-assets", "usdc", "mock USDC, 6 decimals");
        vm.serializeString("mock-assets", "hkt", "mock");
        vm.serializeString("mock-assets", "quotron", "mock");
        vm.serializeString(key, "assets", vm.serializeString("mock-assets", "swap", "mock"));
        vm.serializeAddress(key, "mainnetHktUnused", InkGridConfig.HKT_INK);
        vm.serializeAddress(key, "mainnetQuotronUnused", InkGridConfig.QUOTRON_INK);
        return vm.serializeBool(key, "ready", false);
    }
}
