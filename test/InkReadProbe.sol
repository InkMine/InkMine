// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {QuicknetVerifier} from "../src/drand/QuicknetVerifier.sol";
import {PrizeVault} from "../src/PrizeVault.sol";

/// @dev Creation eth_call only. This code has no broadcast entry point.
/// Check Ink's precompiles and the real token's optional NFT opt-out in ephemeral EVM state.
contract InkReadProbe {
    constructor(address quotron) {
        bytes memory proof =
            hex"8d2c8bbc37170dbacc5e280a21d4e195cff5f32a19fd6a58633fa4e4670478b5fb39bc13dd8f8c4372c5a76191198ac5";
        bytes32 result = new QuicknetVerifier().verify(proof, 20791007);
        require(result == sha256(proof), "Quicknet mismatch");
        PrizeVault vault = new PrizeVault(quotron);
        vault.setMine(address(this));
        (bool ok, bytes memory data) =
            quotron.staticcall(abi.encodeWithSignature("getSkipNFT(address)", address(vault)));
        bool skips = ok && data.length == 32 && abi.decode(data, (bool));
        bytes memory report = abi.encode(result, skips, vault.quotronBalance());
        assembly ("memory-safe") {
            return(add(report, 32), mload(report))
        }
    }
}
