// <define:INK_PUBLIC_ABI>
var define_INK_PUBLIC_ABI_default = [{ type: "constructor", inputs: [{ name: "gem", type: "address", internalType: "address" }, { name: "vault", type: "address", internalType: "address" }, { name: "adapter", type: "address", internalType: "address" }, { name: "governance", type: "address", internalType: "address" }, { name: "treasury", type: "address", internalType: "address" }, { name: "relayer", type: "address", internalType: "address" }, { name: "minimumPerTile", type: "uint256", internalType: "uint256" }], stateMutability: "nonpayable" }, { type: "receive", stateMutability: "payable" }, { type: "function", name: "BURN_SINK", inputs: [], outputs: [{ name: "", type: "address", internalType: "address" }], stateMutability: "view" }, { type: "function", name: "MOTHERLODE_DOMAIN", inputs: [], outputs: [{ name: "", type: "bytes32", internalType: "bytes32" }], stateMutability: "view" }, { type: "function", name: "TILE_DOMAIN", inputs: [], outputs: [{ name: "", type: "bytes32", internalType: "bytes32" }], stateMutability: "view" }, { type: "function", name: "acceptOwnership", inputs: [], outputs: [], stateMutability: "nonpayable" }, { type: "function", name: "activateSwapAdapter", inputs: [], outputs: [], stateMutability: "nonpayable" }, { type: "function", name: "adapterReadyAt", inputs: [], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "autoMiner", inputs: [], outputs: [{ name: "", type: "address", internalType: "contract AutoMiner" }], stateMutability: "view" }, { type: "function", name: "availablePower", inputs: [{ name: "player", type: "address", internalType: "address" }], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "burnPool", inputs: [], outputs: [{ name: "", type: "address", internalType: "contract BurnPool" }], stateMutability: "view" }, { type: "function", name: "cancelSwapAdapter", inputs: [], outputs: [], stateMutability: "nonpayable" }, { type: "function", name: "carriedHktUsdc", inputs: [], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "checkedSwap", inputs: [{ name: "amount", type: "uint256", internalType: "uint256" }, { name: "token", type: "address", internalType: "address" }, { name: "recipient", type: "address", internalType: "address" }], outputs: [{ name: "received", type: "uint256", internalType: "uint256" }], stateMutability: "nonpayable" }, { type: "function", name: "claimHkt", inputs: [], outputs: [], stateMutability: "nonpayable" }, { type: "function", name: "claimProtocolFees", inputs: [], outputs: [], stateMutability: "nonpayable" }, { type: "function", name: "claimStakingRewards", inputs: [], outputs: [], stateMutability: "nonpayable" }, { type: "function", name: "claimTokens", inputs: [], outputs: [], stateMutability: "nonpayable" }, { type: "function", name: "claimUsdc", inputs: [], outputs: [], stateMutability: "nonpayable" }, { type: "function", name: "closesAt", inputs: [], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "currentEmissionRate", inputs: [], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "currentRoundEmission", inputs: [], outputs: [{ name: "total", type: "uint256", internalType: "uint256" }, { name: "minerShare", type: "uint256", internalType: "uint256" }, { name: "motherlodeShare", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "currentWindow", inputs: [], outputs: [{ name: "id", type: "uint256", internalType: "uint256" }, { name: "deadline", type: "uint256", internalType: "uint256" }, { name: "played", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "deployForRound", inputs: [{ name: "expected", type: "uint256", internalType: "uint256" }, { name: "tiles", type: "uint8[]", internalType: "uint8[]" }, { name: "amount", type: "uint256", internalType: "uint256" }], outputs: [], stateMutability: "nonpayable" }, { type: "function", name: "donate", inputs: [{ name: "kind", type: "uint8", internalType: "uint8" }, { name: "amount", type: "uint256", internalType: "uint256" }], outputs: [], stateMutability: "nonpayable" }, { type: "function", name: "drawBeacon", inputs: [{ name: "", type: "uint256", internalType: "uint256" }], outputs: [{ name: "", type: "uint64", internalType: "uint64" }], stateMutability: "view" }, { type: "function", name: "drawClosesAt", inputs: [], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "drawVoided", inputs: [{ name: "", type: "uint256", internalType: "uint256" }], outputs: [{ name: "", type: "bool", internalType: "bool" }], stateMutability: "view" }, { type: "function", name: "emissionRateAt", inputs: [{ name: "released", type: "uint256", internalType: "uint256" }], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "pure" }, { type: "function", name: "endBlock", inputs: [], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "enterDraw", inputs: [{ name: "epoch", type: "uint256", internalType: "uint256" }, { name: "amount", type: "uint256", internalType: "uint256" }], outputs: [], stateMutability: "nonpayable" }, { type: "function", name: "epochTotalWeight", inputs: [{ name: "", type: "uint256", internalType: "uint256" }], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "executeBuys", inputs: [], outputs: [], stateMutability: "nonpayable" }, { type: "function", name: "firstBuybackRound", inputs: [], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "firstQuotronRound", inputs: [], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "gameToken", inputs: [], outputs: [{ name: "", type: "address", internalType: "contract IERC20Mine" }], stateMutability: "view" }, { type: "function", name: "gemReleased", inputs: [], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "getMinerTileDeploys", inputs: [{ name: "id", type: "uint256", internalType: "uint256" }, { name: "miner", type: "address", internalType: "address" }], outputs: [{ name: "amounts", type: "uint256[25]", internalType: "uint256[25]" }], stateMutability: "view" }, { type: "function", name: "getTileMinerCounts", inputs: [{ name: "id", type: "uint256", internalType: "uint256" }], outputs: [{ name: "counts", type: "uint256[25]", internalType: "uint256[25]" }], stateMutability: "view" }, { type: "function", name: "getTileTotals", inputs: [{ name: "id", type: "uint256", internalType: "uint256" }], outputs: [{ name: "totals", type: "uint256[25]", internalType: "uint256[25]" }], stateMutability: "view" }, { type: "function", name: "hkt", inputs: [], outputs: [{ name: "", type: "address", internalType: "contract IERC20Mine" }], stateMutability: "view" }, { type: "function", name: "hktAllocationPending", inputs: [], outputs: [{ name: "", type: "bool", internalType: "bool" }], stateMutability: "view" }, { type: "function", name: "hktClaimable", inputs: [{ name: "", type: "address", internalType: "address" }], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "hktRoundCursor", inputs: [], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "jackpotDrawOpen", inputs: [], outputs: [{ name: "", type: "bool", internalType: "bool" }], stateMutability: "view" }, { type: "function", name: "jackpotFillEpoch", inputs: [], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "joinedRound", inputs: [{ name: "id", type: "uint256", internalType: "uint256" }, { name: "miner", type: "address", internalType: "address" }], outputs: [{ name: "", type: "bool", internalType: "bool" }], stateMutability: "view" }, { type: "function", name: "keeper", inputs: [], outputs: [{ name: "", type: "address", internalType: "address" }], stateMutability: "view" }, { type: "function", name: "lastEntry", inputs: [{ name: "", type: "address", internalType: "address" }], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "lastJackpotPaid", inputs: [], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "lastJackpotWinner", inputs: [], outputs: [{ name: "", type: "address", internalType: "address" }], stateMutability: "view" }, { type: "function", name: "lastPlayedRound", inputs: [{ name: "", type: "address", internalType: "address" }], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "lastStakingUpdate", inputs: [], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "minDeployPerTile", inputs: [], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "minOutputPerUsdc", inputs: [{ name: "", type: "address", internalType: "address" }], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "minerRoundDeploy", inputs: [{ name: "", type: "uint256", internalType: "uint256" }, { name: "", type: "address", internalType: "address" }], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "minerTileDeploy", inputs: [{ name: "", type: "uint256", internalType: "uint256" }, { name: "", type: "address", internalType: "address" }, { name: "", type: "uint8", internalType: "uint8" }], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "minerTilesCovered", inputs: [{ name: "", type: "uint256", internalType: "uint256" }, { name: "", type: "address", internalType: "address" }], outputs: [{ name: "", type: "uint8", internalType: "uint8" }], stateMutability: "view" }, { type: "function", name: "motherlodeHitOf", inputs: [{ name: "", type: "uint256", internalType: "uint256" }], outputs: [{ name: "", type: "bool", internalType: "bool" }], stateMutability: "view" }, { type: "function", name: "motherlodeHktPot", inputs: [], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "motherlodePot", inputs: [], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "opening", inputs: [], outputs: [{ name: "", type: "address", internalType: "contract InkOpeningCheck" }], stateMutability: "view" }, { type: "function", name: "owner", inputs: [], outputs: [{ name: "", type: "address", internalType: "address" }], stateMutability: "view" }, { type: "function", name: "paused", inputs: [], outputs: [{ name: "", type: "bool", internalType: "bool" }], stateMutability: "view" }, { type: "function", name: "pendingBuybackUsdc", inputs: [], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "pendingHktUsdc", inputs: [], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "pendingMotherlodeHktUsdc", inputs: [], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "pendingQuotronUsdc", inputs: [], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "pendingSettlementGem", inputs: [], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "playedRounds", inputs: [{ name: "", type: "uint256", internalType: "uint256" }], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "powerBoostRemaining", inputs: [], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "powerOf", inputs: [{ name: "", type: "address", internalType: "address" }], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "prizeVault", inputs: [], outputs: [{ name: "", type: "address", internalType: "contract PrizeVault" }], stateMutability: "view" }, { type: "function", name: "processSettlement", inputs: [], outputs: [], stateMutability: "nonpayable" }, { type: "function", name: "proposedAdapter", inputs: [], outputs: [{ name: "", type: "address", internalType: "address" }], stateMutability: "view" }, { type: "function", name: "protocolFeeRecipient", inputs: [], outputs: [{ name: "", type: "address", internalType: "address" }], stateMutability: "view" }, { type: "function", name: "protocolFeesAccrued", inputs: [], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "purchasesPaused", inputs: [], outputs: [{ name: "", type: "bool", internalType: "bool" }], stateMutability: "view" }, { type: "function", name: "quoteValidUntil", inputs: [{ name: "", type: "address", internalType: "address" }], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "quotron", inputs: [], outputs: [{ name: "", type: "address", internalType: "contract IERC20Mine" }], stateMutability: "view" }, { type: "function", name: "quotronJackpotBalance", inputs: [], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "refunding", inputs: [], outputs: [{ name: "", type: "bool", internalType: "bool" }], stateMutability: "view" }, { type: "function", name: "resolve", inputs: [{ name: "proof", type: "bytes", internalType: "bytes" }], outputs: [], stateMutability: "nonpayable" }, { type: "function", name: "resolveJackpot", inputs: [{ name: "proof", type: "bytes", internalType: "bytes" }], outputs: [], stateMutability: "nonpayable" }, { type: "function", name: "retire", inputs: [], outputs: [], stateMutability: "nonpayable" }, { type: "function", name: "retired", inputs: [], outputs: [{ name: "", type: "bool", internalType: "bool" }], stateMutability: "view" }, { type: "function", name: "revealTimeout", inputs: [], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "rewardPerTokenStored", inputs: [], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "rewardPool", inputs: [], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "roundBeacon", inputs: [{ name: "", type: "uint256", internalType: "uint256" }], outputs: [{ name: "", type: "uint64", internalType: "uint64" }], stateMutability: "view" }, { type: "function", name: "roundBlocks", inputs: [], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "roundDeployed", inputs: [{ name: "", type: "uint256", internalType: "uint256" }], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "roundHktAllocated", inputs: [{ name: "", type: "uint256", internalType: "uint256" }], outputs: [{ name: "", type: "bool", internalType: "bool" }], stateMutability: "view" }, { type: "function", name: "roundHktUsdc", inputs: [{ name: "", type: "uint256", internalType: "uint256" }], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "roundId", inputs: [], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "roundMinerCount", inputs: [{ name: "id", type: "uint256", internalType: "uint256" }], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "roundOpen", inputs: [], outputs: [{ name: "", type: "bool", internalType: "bool" }], stateMutability: "view" }, { type: "function", name: "roundSettled", inputs: [{ name: "", type: "uint256", internalType: "uint256" }], outputs: [{ name: "", type: "bool", internalType: "bool" }], stateMutability: "view" }, { type: "function", name: "roundVoided", inputs: [{ name: "", type: "uint256", internalType: "uint256" }], outputs: [{ name: "", type: "bool", internalType: "bool" }], stateMutability: "view" }, { type: "function", name: "setKeeper", inputs: [{ name: "keeper_", type: "address", internalType: "address" }], outputs: [], stateMutability: "nonpayable" }, { type: "function", name: "setPaused", inputs: [{ name: "value", type: "bool", internalType: "bool" }], outputs: [], stateMutability: "nonpayable" }, { type: "function", name: "setProtocolFeeRecipient", inputs: [{ name: "recipient_", type: "address", internalType: "address" }], outputs: [], stateMutability: "nonpayable" }, { type: "function", name: "setPurchasesPaused", inputs: [{ name: "value", type: "bool", internalType: "bool" }], outputs: [], stateMutability: "nonpayable" }, { type: "function", name: "setSwapAdapter", inputs: [{ name: "adapter_", type: "address", internalType: "address" }], outputs: [], stateMutability: "nonpayable" }, { type: "function", name: "setSwapBounds", inputs: [{ name: "token", type: "address", internalType: "address" }, { name: "minimumPerUsdc", type: "uint256", internalType: "uint256" }, { name: "validUntil", type: "uint256", internalType: "uint256" }], outputs: [], stateMutability: "nonpayable" }, { type: "function", name: "settlementCursor", inputs: [], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "settling", inputs: [], outputs: [{ name: "", type: "bool", internalType: "bool" }], stateMutability: "view" }, { type: "function", name: "stake", inputs: [{ name: "amount", type: "uint256", internalType: "uint256" }], outputs: [], stateMutability: "nonpayable" }, { type: "function", name: "stakeStreamCount", inputs: [], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "stakedOf", inputs: [{ name: "", type: "address", internalType: "address" }], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "stakingHoldUsdc", inputs: [], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "stakingRewardOf", inputs: [{ name: "account", type: "address", internalType: "address" }], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "stakingRewardsOutstanding", inputs: [], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "startBlock", inputs: [], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "streakOf", inputs: [{ name: "", type: "address", internalType: "address" }], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "swapAdapter", inputs: [], outputs: [{ name: "", type: "address", internalType: "contract ISwapAdapter" }], stateMutability: "view" }, { type: "function", name: "syncRewards", inputs: [], outputs: [], stateMutability: "nonpayable" }, { type: "function", name: "syncStaking", inputs: [], outputs: [], stateMutability: "nonpayable" }, { type: "function", name: "ticketWeight", inputs: [{ name: "", type: "uint256", internalType: "uint256" }, { name: "", type: "address", internalType: "address" }], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "tileDeployed", inputs: [{ name: "", type: "uint256", internalType: "uint256" }, { name: "", type: "uint8", internalType: "uint8" }], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "tileMinerCount", inputs: [{ name: "id", type: "uint256", internalType: "uint256" }, { name: "tile", type: "uint8", internalType: "uint8" }], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "totalRefineFeesGem", inputs: [], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "totalStaked", inputs: [], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "totalStakingFundedUsdc", inputs: [], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "totalUnrefined", inputs: [], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "totalUnrefinedShares", inputs: [], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "totalUsdcLiabilities", inputs: [], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "unrefinedIndex", inputs: [], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "unrefinedOf", inputs: [{ name: "miner", type: "address", internalType: "address" }], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "unrefinedPrincipal", inputs: [{ name: "", type: "address", internalType: "address" }], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "unrefinedShares", inputs: [{ name: "", type: "address", internalType: "address" }], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "unstake", inputs: [{ name: "amount", type: "uint256", internalType: "uint256" }], outputs: [], stateMutability: "nonpayable" }, { type: "function", name: "unstreamedStakingUsdc", inputs: [], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "upkeep", inputs: [], outputs: [{ name: "nowAt", type: "uint256", internalType: "uint256" }, { name: "mineBeacon", type: "uint64", internalType: "uint64" }, { name: "prizeBeacon", type: "uint64", internalType: "uint64" }, { name: "processing", type: "bool", internalType: "bool" }, { name: "buys", type: "bool", internalType: "bool" }, { name: "allocating", type: "bool", internalType: "bool" }], stateMutability: "view" }, { type: "function", name: "usdc", inputs: [], outputs: [{ name: "", type: "address", internalType: "contract IERC20Mine" }], stateMutability: "view" }, { type: "function", name: "usdcClaimable", inputs: [{ name: "", type: "address", internalType: "address" }], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "verifier", inputs: [], outputs: [{ name: "", type: "address", internalType: "contract QuicknetVerifier" }], stateMutability: "view" }, { type: "function", name: "voidJackpotDraw", inputs: [], outputs: [], stateMutability: "nonpayable" }, { type: "function", name: "voidRound", inputs: [], outputs: [], stateMutability: "nonpayable" }, { type: "function", name: "voidedRounds", inputs: [], outputs: [{ name: "", type: "uint256", internalType: "uint256" }], stateMutability: "view" }, { type: "function", name: "winningTileOf", inputs: [{ name: "", type: "uint256", internalType: "uint256" }], outputs: [{ name: "", type: "uint8", internalType: "uint8" }], stateMutability: "view" }, { type: "event", name: "AdapterCancelled", inputs: [{ name: "adapter", type: "address", indexed: !0, internalType: "address" }], anonymous: !1 }, { type: "event", name: "AdapterProposed", inputs: [{ name: "adapter", type: "address", indexed: !0, internalType: "address" }, { name: "readyAt", type: "uint256", indexed: !1, internalType: "uint256" }], anonymous: !1 }, { type: "event", name: "BuyDeferred", inputs: [{ name: "kind", type: "bytes32", indexed: !0, internalType: "bytes32" }, { name: "usdcAmount", type: "uint256", indexed: !1, internalType: "uint256" }], anonymous: !1 }, { type: "event", name: "BuybackExecuted", inputs: [{ name: "usdcSpent", type: "uint256", indexed: !1, internalType: "uint256" }, { name: "tokensBought", type: "uint256", indexed: !1, internalType: "uint256" }], anonymous: !1 }, { type: "event", name: "Deployed", inputs: [{ name: "roundId", type: "uint256", indexed: !0, internalType: "uint256" }, { name: "miner", type: "address", indexed: !0, internalType: "address" }, { name: "amountPerTile", type: "uint256", indexed: !1, internalType: "uint256" }, { name: "tiles", type: "uint8[]", indexed: !1, internalType: "uint8[]" }], anonymous: !1 }, { type: "event", name: "HktBought", inputs: [{ name: "usdcSpent", type: "uint256", indexed: !1, internalType: "uint256" }, { name: "hktBought", type: "uint256", indexed: !1, internalType: "uint256" }], anonymous: !1 }, { type: "event", name: "HktClaimed", inputs: [{ name: "miner", type: "address", indexed: !0, internalType: "address" }, { name: "amount", type: "uint256", indexed: !1, internalType: "uint256" }], anonymous: !1 }, { type: "event", name: "JackpotDrawOpened", inputs: [{ name: "epoch", type: "uint256", indexed: !0, internalType: "uint256" }, { name: "closes", type: "uint256", indexed: !1, internalType: "uint256" }, { name: "totalWeight", type: "uint256", indexed: !1, internalType: "uint256" }], anonymous: !1 }, { type: "event", name: "JackpotDrawVoided", inputs: [{ name: "epoch", type: "uint256", indexed: !0, internalType: "uint256" }], anonymous: !1 }, { type: "event", name: "JackpotPaid", inputs: [{ name: "epoch", type: "uint256", indexed: !0, internalType: "uint256" }, { name: "winner", type: "address", indexed: !0, internalType: "address" }, { name: "amount", type: "uint256", indexed: !1, internalType: "uint256" }], anonymous: !1 }, { type: "event", name: "KeeperUpdated", inputs: [{ name: "keeper", type: "address", indexed: !0, internalType: "address" }], anonymous: !1 }, { type: "event", name: "MaintenanceChanged", inputs: [{ name: "paused", type: "bool", indexed: !1, internalType: "bool" }], anonymous: !1 }, { type: "event", name: "MinerHkt", inputs: [{ name: "roundId", type: "uint256", indexed: !0, internalType: "uint256" }, { name: "miner", type: "address", indexed: !0, internalType: "address" }, { name: "amount", type: "uint256", indexed: !1, internalType: "uint256" }], anonymous: !1 }, { type: "event", name: "MinerReward", inputs: [{ name: "roundId", type: "uint256", indexed: !0, internalType: "uint256" }, { name: "miner", type: "address", indexed: !0, internalType: "address" }, { name: "gem", type: "uint256", indexed: !1, internalType: "uint256" }, { name: "motherGem", type: "uint256", indexed: !1, internalType: "uint256" }, { name: "motherHkt", type: "uint256", indexed: !1, internalType: "uint256" }], anonymous: !1 }, { type: "event", name: "MinerSettled", inputs: [{ name: "roundId", type: "uint256", indexed: !0, internalType: "uint256" }, { name: "miner", type: "address", indexed: !0, internalType: "address" }, { name: "refund", type: "uint256", indexed: !1, internalType: "uint256" }, { name: "power", type: "uint256", indexed: !1, internalType: "uint256" }], anonymous: !1 }, { type: "event", name: "MotherlodeHktBought", inputs: [{ name: "usdcSpent", type: "uint256", indexed: !1, internalType: "uint256" }, { name: "hktBought", type: "uint256", indexed: !1, internalType: "uint256" }], anonymous: !1 }, { type: "event", name: "OwnershipTransferred", inputs: [{ name: "oldOwner", type: "address", indexed: !0, internalType: "address" }, { name: "newOwner", type: "address", indexed: !0, internalType: "address" }], anonymous: !1 }, { type: "event", name: "PowerEntered", inputs: [{ name: "epoch", type: "uint256", indexed: !0, internalType: "uint256" }, { name: "player", type: "address", indexed: !0, internalType: "address" }, { name: "power", type: "uint256", indexed: !1, internalType: "uint256" }], anonymous: !1 }, { type: "event", name: "ProtocolFeeRecipientUpdated", inputs: [{ name: "recipient", type: "address", indexed: !0, internalType: "address" }], anonymous: !1 }, { type: "event", name: "ProtocolFeesClaimed", inputs: [{ name: "recipient", type: "address", indexed: !0, internalType: "address" }, { name: "amount", type: "uint256", indexed: !1, internalType: "uint256" }], anonymous: !1 }, { type: "event", name: "PurchasesPaused", inputs: [{ name: "paused", type: "bool", indexed: !1, internalType: "bool" }], anonymous: !1 }, { type: "event", name: "QuicknetProof", inputs: [{ name: "domain", type: "bytes32", indexed: !0, internalType: "bytes32" }, { name: "id", type: "uint256", indexed: !0, internalType: "uint256" }, { name: "beacon", type: "uint64", indexed: !1, internalType: "uint64" }, { name: "signature", type: "bytes", indexed: !1, internalType: "bytes" }], anonymous: !1 }, { type: "event", name: "QuotronBought", inputs: [{ name: "usdcSpent", type: "uint256", indexed: !1, internalType: "uint256" }, { name: "quotronBought", type: "uint256", indexed: !1, internalType: "uint256" }], anonymous: !1 }, { type: "event", name: "RefineFeePaid", inputs: [{ name: "recipient", type: "address", indexed: !0, internalType: "address" }, { name: "amount", type: "uint256", indexed: !1, internalType: "uint256" }], anonymous: !1 }, { type: "event", name: "Retired", inputs: [], anonymous: !1 }, { type: "event", name: "RewardsSynced", inputs: [{ name: "added", type: "uint256", indexed: !1, internalType: "uint256" }, { name: "rewardPool", type: "uint256", indexed: !1, internalType: "uint256" }], anonymous: !1 }, { type: "event", name: "RoundOpened", inputs: [{ name: "roundId", type: "uint256", indexed: !0, internalType: "uint256" }, { name: "startBlock", type: "uint256", indexed: !1, internalType: "uint256" }, { name: "endBlock", type: "uint256", indexed: !1, internalType: "uint256" }], anonymous: !1 }, { type: "event", name: "RoundSettled", inputs: [{ name: "roundId", type: "uint256", indexed: !0, internalType: "uint256" }, { name: "winningTile", type: "uint8", indexed: !1, internalType: "uint8" }, { name: "motherlodeHit", type: "bool", indexed: !1, internalType: "bool" }, { name: "roundReward", type: "uint256", indexed: !1, internalType: "uint256" }, { name: "motherlodePaid", type: "uint256", indexed: !1, internalType: "uint256" }, { name: "motherlodeHktPaid", type: "uint256", indexed: !1, internalType: "uint256" }, { name: "protocolFee", type: "uint256", indexed: !1, internalType: "uint256" }], anonymous: !1 }, { type: "event", name: "RoundVoided", inputs: [{ name: "roundId", type: "uint256", indexed: !0, internalType: "uint256" }], anonymous: !1 }, { type: "event", name: "StakeStreamStarted", inputs: [{ name: "amount", type: "uint256", indexed: !1, internalType: "uint256" }, { name: "start", type: "uint256", indexed: !1, internalType: "uint256" }], anonymous: !1 }, { type: "event", name: "Staked", inputs: [{ name: "account", type: "address", indexed: !0, internalType: "address" }, { name: "amount", type: "uint256", indexed: !1, internalType: "uint256" }], anonymous: !1 }, { type: "event", name: "StakingFunded", inputs: [{ name: "roundId", type: "uint256", indexed: !0, internalType: "uint256" }, { name: "amount", type: "uint256", indexed: !1, internalType: "uint256" }], anonymous: !1 }, { type: "event", name: "StakingHoldAccrued", inputs: [{ name: "amount", type: "uint256", indexed: !1, internalType: "uint256" }, { name: "totalHeld", type: "uint256", indexed: !1, internalType: "uint256" }], anonymous: !1 }, { type: "event", name: "StakingRewardClaimed", inputs: [{ name: "account", type: "address", indexed: !0, internalType: "address" }, { name: "amount", type: "uint256", indexed: !1, internalType: "uint256" }], anonymous: !1 }, { type: "event", name: "SwapAdapterUpdated", inputs: [{ name: "adapter", type: "address", indexed: !0, internalType: "address" }], anonymous: !1 }, { type: "event", name: "SwapBoundsUpdated", inputs: [{ name: "token", type: "address", indexed: !0, internalType: "address" }, { name: "minimumPerUsdc", type: "uint256", indexed: !1, internalType: "uint256" }, { name: "validUntil", type: "uint256", indexed: !1, internalType: "uint256" }], anonymous: !1 }, { type: "event", name: "TokensClaimed", inputs: [{ name: "miner", type: "address", indexed: !0, internalType: "address" }, { name: "payout", type: "uint256", indexed: !1, internalType: "uint256" }, { name: "refineFee", type: "uint256", indexed: !1, internalType: "uint256" }], anonymous: !1 }, { type: "event", name: "Unstaked", inputs: [{ name: "account", type: "address", indexed: !0, internalType: "address" }, { name: "amount", type: "uint256", indexed: !1, internalType: "uint256" }], anonymous: !1 }, { type: "event", name: "UsdcClaimed", inputs: [{ name: "miner", type: "address", indexed: !0, internalType: "address" }, { name: "amount", type: "uint256", indexed: !1, internalType: "uint256" }], anonymous: !1 }, { type: "error", name: "AdapterNotReady", inputs: [] }, { type: "error", name: "BadTiles", inputs: [] }, { type: "error", name: "BadValue", inputs: [] }, { type: "error", name: "DrawNotOpen", inputs: [] }, { type: "error", name: "InvalidSwap", inputs: [] }, { type: "error", name: "NotKeeper", inputs: [] }, { type: "error", name: "NotOwner", inputs: [] }, { type: "error", name: "NotProtocol", inputs: [] }, { type: "error", name: "NothingToClaim", inputs: [] }, { type: "error", name: "Reentrant", inputs: [] }, { type: "error", name: "RevealTooEarly", inputs: [] }, { type: "error", name: "RevealTooLate", inputs: [] }, { type: "error", name: "RoundClosed", inputs: [] }, { type: "error", name: "RoundStillOpen", inputs: [] }, { type: "error", name: "SettlementInProgress", inputs: [] }, { type: "error", name: "TransferFailed", inputs: [] }, { type: "error", name: "VoidTooEarly", inputs: [] }, { type: "error", name: "ZeroAddress", inputs: [] }];

// <define:INK_PUBLIC_DEPLOYMENT>
var define_INK_PUBLIC_DEPLOYMENT_default = { environment: "ink-mainnet", chainName: "Ink", chainId: 57073, ready: !0, version: 5, rpcUrl: "https://rpc-gel.inkonchain.com", secondary: "https://ink-rpc.publicnode.com", explorer: "https://explorer.inkonchain.com", blockTimeSeconds: 1, allowLocalMiner: !1, mock: !1, useBurnSink: !1, randomness: "drand-quicknet", mine: "0xeE4A11d5006e9Dd7F20dB89CA470c141275caA38", mineHash: "0x931ddd8dcd94981b0fe797d1bc3a738db694f5b7fafde0f880b8f2fbcd202786", admin: "0xc91c538cbB71C6E1C63361F816F9Ccdb4fD5dD9c", keeper: "0xD7F59904C285779A272C10d4557ED3ed74F8599b", autoMiner: "0x448b4B7E286Df04b20088b57083458cE1610385f", vault: "0xd9A4A99ABa6664d71405F893764F678ec297064E", swap: "0x683848727b6CF60adEbF4cf61A4C1E2d4593B569", gameToken: "0x950001ef0f9CaCD550BE41016f6cD65b26b7C8C8", hkt: "0xcf010BA185Fd6ee6027b141e2C32614D673f8258", usdc: "0x2D270e6886d130D724215A266106e6832161EAEd", quotron: "0xfe858a0Dd13DB45Cc11E89902B44e139865e2012", burnPool: "0x3F13837912ba3cd885aD099C3919ad286fe3Dc49", verifier: "0x4AE1eF407956C928f21484FCC29E4867130BD194", poolId: "0xd083fabc5374a84d4cbb7f9711c160e4e7f3a6d7e6416111944ef97d8d30bc10", minimum: "10000", verifiedAt: 65330708, pausedAtVerification: !1, purchasesPausedAtVerification: !1 };

// ledger.mjs
var HKT_POOL = "0xf0b0751f8b4cc7778bd8238a1eeb50537137a82b0c78161b4a812c6a2216dbed", STATE_VIEW = "0x76Fd297e2D437cd7f76d50F01AfE6160f86e9990";
function hktPrice(sqrtPrice) {
  if (sqrtPrice <= 0n) throw Error("No active market");
  return 1e12 * (2 ** 96 / Number(sqrtPrice)) ** 2;
}
function quotron(value, cap = !1) {
  let unit = 10n ** 18n;
  return cap && value > unit && (value = unit), value / unit + "." + String(value % unit / 10n ** 12n).padStart(6, "0");
}
function rewardQuote(gem, hkt, gemRate, hktRate) {
  if (!gemRate || !hktRate) return null;
  let payout = (balance) => balance * 8000n / 10000n;
  return Number(payout(gem)) / Number(gemRate) + Number(payout(hkt)) / Number(hktRate);
}
function phase(clock3, now) {
  let left = clock3.processing ? 0 : Math.max(0, clock3.end - now);
  return { left, seconds: Math.ceil(left / 1e3), status: clock3.processing ? "Settling" : left > 0 ? "Open" : "Confirming" };
}
function roundSettlement(s, due) {
  if (!s?.active || s.archive || s.stale) return null;
  let button = (name) => s.account ? name : "Connect to settle";
  if (s.processing) return {
    status: s.refunding ? "Refunding" : "Settling",
    label: s.refunding ? "Refunds in progress" : "Settlement in progress",
    guide: s.refunding ? "Finish refunds, then claim rewards." : "Process the next batch.",
    button: button("Continue settlement")
  };
  if (!s.awaiting || !s.mineBeacon || !Number.isSafeInteger(due) || !Number.isSafeInteger(s.now) || !Number.isSafeInteger(s.timeout) || s.timeout < 0) return null;
  if (s.now < due) return {
    status: "Quicknet",
    label: "Quicknet due in " + (due - s.now) + "s",
    guide: "Entries closed \xB7 Waiting for beacon #" + s.mineBeacon
  };
  let left = due + s.timeout - s.now;
  return left >= 0 ? {
    status: "Proof due",
    label: "Awaiting proof submission",
    guide: left ? "Anyone can submit the proof \xB7 " + left + "s left" : "Proof window closing",
    button: button("Submit Quicknet proof #" + s.mineBeacon)
  } : {
    status: "Refund due",
    label: "Proof expired \xB7 Refund available",
    guide: "Void the round, then use Claim rewards.",
    button: button("Void & refund round")
  };
}
function earnings(row, settled, swap) {
  if (row.voided) return { gem: 0n, hkt: 0n };
  if (!settled) return {};
  let gem = settled.roundReward + settled.motherlodePaid;
  return row.budget ? !row.allocated || !swap || swap.usdcSpent < row.budget ? { gem } : { gem, hkt: settled.motherlodeHktPaid + swap.hktBought * row.budget / swap.usdcSpent } : { gem, hkt: settled.motherlodeHktPaid };
}
async function enrichRows(rpc, mine, rows, beaconTime2) {
  let pending = rows.filter((r) => !r.time || r.hkt == null);
  if (!pending.length) return;
  let tip = await rpc.getBlock("latest"), types = ["RoundSettled", "RoundVoided", "HktBought"].map((n) => mine.interface.getEvent(n).topicHash), groups = [];
  for (let row of pending.slice().sort((a, b) => Number(a.beacon) - Number(b.beacon))) {
    let block = Math.max(0, tip.number - (tip.timestamp - beaconTime2(row.beacon))), from = Math.max(0, block - 12), to = Math.min(tip.number, block + 520), group = groups.at(-1);
    group && to - group.from < 950 ? (group.to = to, group.rows.push(row)) : groups.push({ from, to, rows: [row] });
  }
  async function load(group) {
    let events2 = (await rpc.getLogs({ address: mine.target, topics: [types], fromBlock: group.from, toBlock: group.to })).map((log) => ({ log, ...mine.interface.parseLog(log) }));
    await Promise.all(group.rows.map(async (row) => {
      let index = events2.findIndex((e) => e.name === (row.voided ? "RoundVoided" : "RoundSettled") && Number(e.args.roundId) === row.id);
      if (index < 0) return;
      let result = events2[index], swap = events2.slice(index + 1).find((e) => e.name === "HktBought");
      Object.assign(row, earnings(row, result.args, swap?.args)), row.tx = result.log.transactionHash, row.time = (await rpc.getBlock(result.log.blockNumber)).timestamp;
    }));
  }
  for (let i = 0; i < groups.length; i += 3) await Promise.all(groups.slice(i, i + 3).map(load));
}

// quicknet.mjs
var beaconTime = (n) => 1692803367 + 3 * (Number(n) - 1), mirrors = ["api.drand.sh", "api2.drand.sh", "api3.drand.sh"], beaconURL = (n, host = mirrors[0]) => "https://" + host + "/v2/beacons/quicknet/rounds/" + n;
async function fetchProof(n, request = fetch) {
  if (!Number.isSafeInteger(Number(n)) || Number(n) < 1) throw Error("Invalid Quicknet round");
  for (let host of mirrors)
    try {
      let response = await request(beaconURL(n, host), { signal: AbortSignal.timeout(3500) });
      if (!response.ok) continue;
      let data = await response.json();
      if (String(data.round) === String(n) && /^[a-f0-9]{96}$/i.test(data.signature))
        return "0x" + data.signature;
    } catch {
    }
  throw Error("Waiting for Quicknet #" + n + ". Try again shortly.");
}

// diagnostics.mjs
function reserve(balance, accounted) {
  return {
    balance,
    accounted,
    surplus: balance > accounted ? balance - accounted : 0n,
    shortfall: balance < accounted ? accounted - balance : 0n
  };
}
async function snapshot(E2, rpc, d, mineInterface, beaconTime2) {
  let [chain2, block] = await Promise.all([rpc.send("eth_chainId", []), rpc.getBlock("latest")]);
  if (Number(chain2) !== Number(d.chainId) || !block) throw Error("Network unavailable");
  let at = { blockTag: block.number }, mine = new E2.Contract(d.mine, mineInterface, rpc), funds = (token, holder) => new E2.Contract(token, [
    "function balanceOf(address) view returns (uint256)"
  ], rpc).balanceOf(holder, at), burn = d.burnPool && new E2.Contract(d.burnPool, [
    "function totalFundedUsdc() view returns(uint256)",
    "function totalClaimedUsdc() view returns(uint256)"
  ], rpc), [
    upkeep,
    window2,
    endBlock,
    timeout,
    cursor,
    refunding,
    due,
    pool,
    pot,
    unrefined,
    staked,
    pending,
    usdBal,
    gemBal,
    autoFunds,
    prepaid,
    burnFunds,
    funded,
    claimed,
    paused
  ] = await Promise.all([
    mine.upkeep(at),
    d.legacy ? mine.roundId(at).then((id2) => [id2, 0n]) : mine.currentWindow(at),
    mine.endBlock(at),
    mine.revealTimeout(at),
    mine.settlementCursor(at),
    mine.refunding(at),
    mine.totalUsdcLiabilities(at),
    mine.rewardPool(at),
    mine.motherlodePot(at),
    mine.totalUnrefined(at),
    mine.totalStaked(at),
    mine.pendingSettlementGem(at),
    funds(d.usdc, d.mine),
    funds(d.gameToken, d.mine),
    d.autoMiner ? funds(d.usdc, d.autoMiner) : null,
    d.autoMiner ? new E2.Contract(d.autoMiner, ["function reserved() view returns(uint256)"], rpc).reserved(at) : null,
    burn ? funds(d.usdc, d.burnPool) : null,
    burn ? burn.totalFundedUsdc(at) : null,
    burn ? burn.totalClaimedUsdc(at) : null,
    d.version === 5 ? mine.paused(at) : !1
  ]), [now, beacon, draw, processing, swaps, allocating] = upkeep, [id, close] = window2, dueAt = beacon ? beaconTime2(beacon) : null, phase2 = d.archive ? "Archived" : processing ? refunding ? "Refunding" : "Settling" : beacon ? block.number < endBlock && (!close || now < close) ? "Open" : Number(now) < dueAt ? "Waiting for proof" : Number(now) <= dueAt + Number(timeout) ? "Proof ready" : "Proof expired" : paused ? "Paused" : "Idle";
  return {
    chainId: Number(chain2),
    block: block.number,
    timestamp: block.timestamp,
    mine: d.mine,
    round: id,
    phase: phase2,
    paused,
    closesAt: close || null,
    cursor: processing ? cursor : null,
    roundBeacon: beacon || null,
    proofDue: dueAt,
    proofDeadline: beacon ? dueAt + Number(timeout) : null,
    drawBeacon: draw || null,
    swaps,
    allocating,
    reserves: {
      USDC: reserve(usdBal, due),
      GEM: reserve(gemBal, pool + pot + unrefined + staked + pending),
      ...burn ? { burnUSDC: reserve(burnFunds, funded - claimed) } : {},
      ...d.autoMiner ? { autoUSDC: reserve(autoFunds, prepaid) } : {}
    }
  };
}
function installDiagnostics({ E: E2, publicRead: publicRead2, session, beaconTime: beaconTime2 }) {
  let el2 = (id) => document.getElementById(id), dialog = el2("healthDialog"), details = el2("healthDetails"), status = el2("healthState"), copy = el2("healthCopy"), refresh = el2("healthRefresh"), raw = el2("healthText"), request = 0;
  function row(name, value, warning = !1) {
    let dt = document.createElement("dt"), dd = document.createElement("dd");
    dt.textContent = name, dd.textContent = String(value), warning && (dd.className = "shortfall"), details.append(dt, dd);
  }
  async function load() {
    let key = ++request, current = session();
    if (details.replaceChildren(), copy.disabled = !0, raw.hidden = !0, raw.value = "", copy.textContent = "Copy report", !current) {
      status.textContent = "Waiting for a network connection. Retry after the mine connects.";
      return;
    }
    let d = current.deployment;
    refresh.disabled = !0, status.textContent = "Reading public balances and round state\u2026";
    try {
      let r = await publicRead2(d, (rpc) => snapshot(E2, rpc, d, current.mine.interface, beaconTime2));
      if (key !== request || !dialog.open) return;
      if (current !== session()) throw Error("Session changed");
      let deficit = Object.values(r.reserves).some((x) => x.shortfall > 0n);
      status.textContent = (deficit ? "Reserve shortfall" : "Snapshot") + " \xB7 " + new Date(r.timestamp * 1e3).toISOString().slice(11, 19) + " UTC", row("Network", d.chainName + " \xB7 " + r.chainId), row("Block", r.block), row("Mine", r.mine.slice(0, 8) + "\u2026" + r.mine.slice(-6)), row("Round", "#" + r.round + " \xB7 " + r.phase), r.cursor != null && row("Settlement cursor", r.cursor), row("Quicknet", r.roundBeacon ? "#" + r.roundBeacon : "No pending proof"), r.proofDeadline && row("Proof deadline", new Date(r.proofDeadline * 1e3).toISOString().slice(11, 19) + " UTC"), row("Swaps / HKT", [r.swaps, r.allocating].map((b) => b ? "Pending" : "Clear").join(" / "));
      for (let [name, res] of Object.entries(r.reserves)) {
        let format = (n) => E2.formatUnits(n, name === "GEM" ? 18 : 6).replace(/\.0$/, ""), remaining = res.shortfall ? "Short " + format(res.shortfall) : res.surplus ? "Extra " + format(res.surplus) : "Balanced";
        row(name === "autoUSDC" ? "AutoMiner USDC" : name === "burnUSDC" ? "Burn USDC" : "Mine " + name, remaining, !!res.shortfall);
      }
      raw.value = JSON.stringify(r, (_, v) => typeof v == "bigint" ? String(v) : v, 2), copy.disabled = !1;
    } catch {
      if (key !== request) return;
      status.textContent = "Snapshot unavailable. Check the network or retry. Older seasons may lack these views.";
    } finally {
      key === request && (refresh.disabled = !1);
    }
  }
  el2("healthBtn").onclick = () => {
    dialog.showModal(), load();
  }, el2("healthClose").onclick = () => dialog.close(), dialog.onclose = () => {
    request++, refresh.disabled = !1, raw.value = "";
  }, refresh.onclick = load, copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(raw.value), copy.textContent = "Copied";
    } catch {
      raw.hidden = !1, raw.focus(), raw.select();
    }
  };
}

// wallet.mjs
function walletPicker(dialog, loadEmail = () => import("./ink-privy.js")) {
  let providers = /* @__PURE__ */ new Map();
  function announce(event) {
    let { provider, info } = event.detail || {};
    typeof provider?.request != "function" || !info || typeof info.name != "string" || providers.set(provider, info.name.slice(0, 48));
  }
  window.addEventListener("eip6963:announceProvider", announce), window.dispatchEvent(new Event("eip6963:requestProvider"));
  let active = null;
  return {
    async pick(current, deployment3) {
      let email = !deployment3?.allowLocalMiner && deployment3?.environment === "ink-mainnet" && deployment3.chainId === 57073 && deployment3.ready === !0, choices = new Map(providers);
      if (!choices.size && window.ethereum && choices.set(window.ethereum, "Browser wallet"), !current && choices.size === 1 && !email) return { provider: choices.keys().next().value };
      let list = dialog.querySelector(".wallets");
      list.replaceChildren();
      let options = [];
      function add(name, choice2) {
        let btn = document.createElement("button");
        btn.value = String(options.length), btn.textContent = name, choice2.email && (btn.className = "emailLogin"), options.push(choice2), list.append(btn);
      }
      email && !active?.choice.bridge && add("Continue with email \xB7 Privy", { email: !0 });
      for (let [provider, name] of choices) add(name, { provider });
      current && add("Disconnect", { disconnect: !0 }), dialog.querySelector("p").textContent = current ? "Connected \xB7 " + current : email ? "Use an email wallet on " + deployment3.chainName + " or choose your browser wallet." : choices.size ? "Choose a wallet." : "Open InkMine in a wallet browser or install an Ethereum wallet.";
      let choice = await new Promise((resolve) => {
        dialog.returnValue = "cancel", dialog.onclose = () => resolve(options[dialog.returnValue] || null), dialog.showModal();
      });
      if (choice?.email) {
        try {
          choice.bridge = await loadEmail();
        } catch {
          throw Error("Email sign-in unavailable. Retry or use a browser wallet.");
        }
        let wallet = await choice.bridge.connect();
        if (!wallet) return null;
        choice.address = wallet.address, choice.provider = wallet.provider;
      }
      if (choice && !choice.disconnect && !choice.provider?.request) throw Error("Wallet unavailable");
      return choice;
    },
    watch(choice, changed) {
      this.clear();
      let events2 = ["accountsChanged", "chainChanged", "disconnect"];
      for (let event of events2) choice.provider.on?.(event, changed);
      let stop = choice.bridge?.onSessionLost(() => {
        this.clear(), changed();
      });
      active = { choice, detach: () => {
        stop?.();
        for (let event of events2) choice.provider.removeListener?.(event, changed);
      } };
    },
    hasEmail() {
      return !!active?.choice.bridge;
    },
    clear() {
      active?.detach(), active = null;
    },
    async disconnect() {
      let bridge = active?.choice.bridge;
      this.clear(), await bridge?.disconnect?.();
    }
  };
}

// claim.mjs
function gemQuote(gross, principal, version, history = null) {
  if (typeof gross != "bigint" || gross < 0n) throw Error("Invalid GEM balance");
  let split2 = null, fee = null, note = "";
  if (typeof principal == "bigint" && principal >= 0n) {
    let unrefined = principal < gross ? principal : gross;
    split2 = { unrefined, refined: gross - unrefined }, fee = unrefined / 10n, note = "10% on Unrefined GEM only. Refined GEM pays no fee.";
  } else version === 5 ? (history && history.unrefined >= 0n && history.refined >= 0n && history.unrefined + history.refined === gross && (split2 = history), fee = gross / 10n, note = "Live V5 charges 10% on both amounts.") : note = "Legacy mine \xB7 10% unless you are the last holder. Check the fee before claiming.";
  return gross === 0n && (split2 = { unrefined: 0n, refined: 0n }, fee = 0n), { gross, split: split2, fee, net: fee === null ? null : gross - fee, note };
}

// refine.mjs
var ABI = [
  "event MinerReward(uint256 indexed roundId, address indexed miner, uint256 gem, uint256 motherGem, uint256 motherHkt)",
  "event TokensClaimed(address indexed miner, uint256 payout, uint256 refineFee)",
  "function unrefinedOf(address) view returns (uint256)"
];
var caches = /* @__PURE__ */ new WeakMap();
async function page(provider, mine, iface, account, fromBlock, toBlock) {
  let seen = /* @__PURE__ */ new Set();
  async function read(name, values) {
    let topics = iface.encodeFilterTopics(name, values);
    return (await provider.getLogs({ address: mine, topics, fromBlock, toBlock })).map((log) => {
      let block = log.blockNumber, index = log.index ?? log.logIndex, id = block + ":" + index;
      if (log.removed || log.address.toLowerCase() !== mine.toLowerCase() || !Number.isSafeInteger(block) || block < fromBlock || block > toBlock || !Number.isSafeInteger(index) || index < 0 || seen.has(id)) throw Error("Invalid reward history");
      seen.add(id);
      let args = iface.decodeEventLog(name, log.data, log.topics);
      if (args.miner !== account) throw Error("Unexpected miner");
      return { block, index, amount: name === "TokensClaimed" ? null : args.gem + args.motherGem };
    });
  }
  let [claims, rewards] = await Promise.all([
    read("TokensClaimed", [account]),
    read("MinerReward", [null, account])
  ]), events2 = claims.concat(rewards).sort((a, b) => b.block - a.block || b.index - a.index), principal = 0n;
  for (let event of events2) {
    if (event.amount === null) return { principal, complete: !0 };
    principal += event.amount;
  }
  return { principal, complete: !1 };
}
function split({ principal, complete, gross }) {
  if (!complete || !principal) return null;
  let unrefined = principal < gross ? principal : gross;
  return { unrefined, refined: gross - unrefined };
}
async function recover(entry, { ethers, provider, mine, account, gross, fromBlock }) {
  let head = await provider.getBlock("latest");
  if (!Number.isSafeInteger(head?.number) || head.number < (fromBlock ?? 0) || !ethers.isHexString(head.hash, 32)) return null;
  let high = head.number, floor = Math.max(fromBlock ?? 0, high - 604800 + 1), iface = new ethers.Interface(ABI), gap = high - entry.history?.high, previous = gap >= 0 && gap <= 950 ? entry.history : null, low, principal, complete, pages = 4;
  if (previous?.high === high) {
    if (previous.hash !== head.hash)
      return delete entry.history, null;
    if (previous.gross !== gross) return null;
    if (previous.complete || previous.low <= floor) return split(previous);
    ({ low, principal, complete } = previous);
  } else {
    low = previous ? previous.high + 1 : Math.max(floor, high - 950 + 1);
    let data = iface.encodeFunctionData("unrefinedOf", [account]), [raw, anchor, latest] = await Promise.all([
      provider.call({ to: mine, data, blockTag: high }),
      previous && provider.getBlock(previous.high),
      page(provider, mine, iface, account, low, high)
    ]);
    if (pages--, previous && anchor?.hash !== previous.hash)
      return delete entry.history, null;
    let [observed] = iface.decodeFunctionResult("unrefinedOf", raw);
    if (observed !== gross) return null;
    principal = latest.principal, complete = latest.complete || low === fromBlock, previous && !complete && (low = previous.low, principal += previous.principal, complete = previous.complete);
  }
  if (!complete) {
    let older = [];
    for (let end = low - 1; end >= floor && pages-- > 0; end -= 950) {
      let start = Math.max(floor, end - 950 + 1);
      older.push(page(provider, mine, iface, account, start, end).then((result) => ({ ...result, start })));
    }
    for (let result of await Promise.all(older))
      if (principal += result.principal, low = result.start, complete = result.complete || low === fromBlock, complete) break;
  }
  return (await provider.getBlock(high))?.hash !== head.hash ? null : (entry.history = { low, high, hash: head.hash, principal, complete, gross }, split(entry.history));
}
async function legacyRefineSplit({ ethers, provider, mine, account, gross, fromBlock = null }) {
  try {
    if (typeof gross != "bigint" || gross < 0n) return null;
    if (!gross) return { unrefined: 0n, refined: 0n };
    if (fromBlock != null && (!Number.isSafeInteger(fromBlock) || fromBlock < 0)) return null;
    mine = ethers.getAddress(mine), account = ethers.getAddress(account), caches.has(provider) || caches.set(provider, /* @__PURE__ */ new Map());
    let cache = caches.get(provider), key = [mine, account, fromBlock].join("/"), entry = cache.get(key) ?? {};
    if (entry.pending) return entry.gross === gross ? await entry.pending : null;
    cache.size >= 32 && !cache.has(key) && cache.delete(cache.keys().next().value), cache.set(key, entry), entry.gross = gross, entry.pending = recover(entry, { ethers, provider, mine, account, gross, fromBlock });
    try {
      return await entry.pending;
    } finally {
      delete entry.pending;
    }
  } catch {
    return null;
  }
}

// fairness.mjs
function proofRoll(E2, random, chainId, address, roundId, tileDomain, motherDomain) {
  let hash = (types, data) => E2.keccak256(E2.AbiCoder.defaultAbiCoder().encode(types, data)), seed = hash(["bytes32", "uint256", "address", "uint256"], [random, chainId, address, roundId]), draw = (domain) => hash(["bytes32", "bytes32"], [seed, domain]), digest = draw(motherDomain);
  return { digest, tile: Number(BigInt(draw(tileDomain)) % 25n), roll: Number(BigInt(digest) % 625n) };
}
function describeHistory(s) {
  if (!s) return "Reading round history\u2026";
  if (s.archive) return "Archived season \xB7 Played rounds only";
  let last = s.lastPlayed, gap = Math.max(0, Number(s.roundId) - last - 1), skipped = gap === 1 ? " \xB7 #" + (last + 1) + " empty" : gap > 1 ? " \xB7 #" + (last + 1) + "\u2013" + (Number(s.roundId) - 1) + " empty" : "";
  return s.active ? "Round #" + last + (s.processing ? " settling" : s.awaiting ? " awaiting proof" : " in progress") : (last ? "Last played #" + last + (s.lastVoid ? " refunded" : " settled") : "No played rounds yet") + (s.paused ? " \xB7 Maintenance" : skipped + " \xB7 #" + s.roundId + " open");
}
function animateRoll(root, proof, motion) {
  let digits = root.querySelectorAll(".rollDigit"), final = String(proof.roll).padStart(3, "0");
  digits.forEach((box, i) => {
    box.getAnimations().forEach((a) => a.cancel());
    let strip = document.createElement("span"), values = motion ? [...proof.digest.slice(2 + 8 * i, 10 + 8 * i)].map((h) => parseInt(h, 16) % 10) : [];
    for (let value of [...values, final[i]]) {
      let digit = document.createElement("i");
      digit.textContent = value, strip.append(digit);
    }
    box.replaceChildren(strip), strip.style.transform = "translateY(-" + values.length + "em)", motion && strip.animate(
      [{ transform: "translateY(0)" }, { transform: strip.style.transform }],
      { duration: 870 + i * 235, easing: "cubic-bezier(.17,.67,.15,1)" }
    );
  }), root.classList.toggle("motherHit", proof.roll === 0), root.setAttribute("aria-label", "Motherlode roll " + final + " of 000 to 624");
}

// explore.mjs
var checked = /* @__PURE__ */ new WeakMap(), keyOf = (address) => address.toLowerCase();
function ageText(timestamp, now = Date.now() / 1e3) {
  if (!Number.isSafeInteger(timestamp) || timestamp <= 0) return "\u2014";
  let seconds = Math.max(0, Math.floor(now - timestamp));
  return seconds < 60 ? "Just now" : seconds < 3600 ? Math.floor(seconds / 60) + " min ago" : seconds < 86400 ? Math.floor(seconds / 3600) + "h ago" : Math.floor(seconds / 86400) + "d ago";
}
function relativeTime(timestamp) {
  let text = ageText(timestamp);
  if (text === "\u2014") return text;
  let date = new Date(timestamp * 1e3);
  if (Number.isNaN(date.valueOf())) return "\u2014";
  let local2 = date.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "long" });
  return '<time data-round-time="' + timestamp + '" datetime="' + date.toISOString() + '" title="' + local2 + '" aria-label="' + local2 + '">' + text + "</time>";
}
function installRelativeTimes() {
  let update = () => {
    if (!document.hidden)
      for (let node of document.querySelectorAll("time[data-round-time]")) {
        let text = ageText(Number(node.dataset.roundTime));
        text !== node.textContent && (node.textContent = text);
      }
  }, timer = setInterval(update, 15e3);
  return document.addEventListener("visibilitychange", update), () => {
    clearInterval(timer), document.removeEventListener("visibilitychange", update);
  };
}
function historyFilter(arg2) {
  let hits = /^hits-\d+$/.test(arg2), active = ' aria-current="page"';
  return '<div class="history-filter" role="group" aria-label="Round filter"><a href="#explore"' + (hits ? "" : active) + '>All rounds</a><a href="#explore/hits-1"' + (hits ? active : "") + '><span aria-hidden="true">\u2605</span> Motherlode hits</a></div>';
}
function historyNav(page2, total, hits) {
  let pages = Math.ceil(total / 10), url = hits ? "#explore/hits-" : "#explore/page-";
  return '<div class="pagination">' + (page2 > 1 ? '<a href="' + url + (page2 - 1) + '">\u2190 Newer</a>' : "<span></span>") + "<small>" + (hits ? total + (total === 1 ? " hit \xB7 " : " hits \xB7 ") : "") + "Page " + page2 + " of " + pages + "</small>" + (page2 < pages ? '<a href="' + url + (page2 + 1) + '">Older \u2192</a>' : "<span></span>") + "</div>";
}
async function hitPage({ session, batch: batch2, end, page: page2, current = () => !0 }) {
  let index = checked.get(session);
  (!index || index.end > end) && (index = { end: 0, hits: [] }, checked.set(session, index));
  let guard = () => {
    if (!current() || checked.get(session) !== index) throw Error("History changed");
  };
  for (; index.end < end; ) {
    guard();
    let start = index.end, positions = Array.from({ length: Math.min(96, end - start) }, (_, i) => start + i + 1), ids = session.deployment.legacy ? positions : (await batch2(session, positions.map((n) => [session.mine, "playedRounds", n - 1]))).map(Number);
    guard();
    let flags = await batch2(session, ids.map((id) => [session.mine, "motherlodeHitOf", id]));
    if (guard(), index.end === start) {
      if (flags.length !== positions.length) throw Error("Incomplete Motherlode flags");
      for (let i = 0; i < ids.length; i++) flags[i] && index.hits.push([ids[i], positions[i]]);
      index.end += positions.length;
    }
  }
  let total = index.hits.length, stop = total - (page2 - 1) * 10, matches = stop > 0 ? index.hits.slice(Math.max(0, stop - 10), stop).reverse() : [];
  session.positions ??= /* @__PURE__ */ new Map();
  for (let [id, position] of matches) session.positions.set(id, position);
  return { total, ids: matches.map(([id]) => id) };
}
var events = [
  "event Deployed(uint256 indexed roundId,address indexed miner,uint256 amountPerTile,uint8[] tiles)",
  "event Played(address indexed player,uint256 indexed id,uint256 remaining)",
  "event RoundSettled(uint256 indexed roundId,uint8 winningTile,bool motherlodeHit,uint256 roundReward,uint256 motherlodePaid,uint256 motherlodeHktPaid,uint256 protocolFee)",
  "event RoundVoided(uint256 indexed roundId)",
  "event MinerSettled(uint256 indexed roundId,address indexed miner,uint256 refund,uint256 power)",
  "event MinerReward(uint256 indexed roundId,address indexed miner,uint256 gem,uint256 motherGem,uint256 motherHkt)",
  "event MinerHkt(uint256 indexed roundId,address indexed miner,uint256 amount)"
];
function distribute(winners, tile, total, amount) {
  let remaining = amount;
  return winners.map((miner, i) => {
    if (amount == null) return null;
    let share2 = i === winners.length - 1 ? remaining : amount * miner.amounts[tile] / total;
    return remaining -= share2, share2;
  });
}
function minerResults({ row, totals, logs, streaks = /* @__PURE__ */ new Map(), version }) {
  let accounts = /* @__PURE__ */ new Map(), winners = [], sums = Array(25).fill(0n), byEvent = { MinerSettled: /* @__PURE__ */ new Map(), MinerReward: /* @__PURE__ */ new Map(), MinerHkt: /* @__PURE__ */ new Map() }, deployed = /* @__PURE__ */ new Map(), settlement;
  for (let event of [...logs].sort((a, b) => a.blockNumber - b.blockNumber || a.index - b.index)) {
    let { name, args, transactionHash } = event;
    if (Number(args.roundId ?? args.id) !== row.id) continue;
    if (name === "RoundSettled") {
      settlement = args;
      continue;
    }
    if (name === "RoundVoided") continue;
    let user = args.miner ?? args.player, key = keyOf(user), txKey = transactionHash + ":" + key;
    if (byEvent[name]) {
      byEvent[name].set(key, args);
      continue;
    }
    if (name === "Played") {
      if (!deployed.get(txKey)) throw Error("Unmatched automatic entry");
      accounts.get(key).auto++, deployed.set(txKey, deployed.get(txKey) - 1);
      continue;
    }
    if (name !== "Deployed") continue;
    deployed.set(txKey, (deployed.get(txKey) || 0) + 1), accounts.has(key) || accounts.set(key, { user, amounts: Array(25).fill(0n), entries: 0, auto: 0, deployed: 0n });
    let miner = accounts.get(key);
    miner.entries++;
    for (let n of args.tiles) {
      let tile = Number(n);
      tile === row.tile && !miner.amounts[tile] && winners.push(miner), miner.amounts[tile] += args.amountPerTile, miner.deployed += args.amountPerTile, sums[tile] += args.amountPerTile;
    }
  }
  if (accounts.size !== Number(row.players) || sums.some((value, i) => value !== totals[i]))
    throw Error("Incomplete round entries");
  if (settlement && Number(settlement.winningTile) !== row.tile) throw Error("Winning tile changed");
  let rewards = byEvent.MinerReward, archive = [1, 2, 3, 4].includes(version) && !Object.values(byEvent).some((map) => map.size), share2 = (amount) => distribute(winners, row.tile, sums[row.tile], amount), mined = share2(settlement?.roundReward), motherGem = share2(settlement?.motherlodePaid), motherHkt = share2(settlement?.motherlodeHktPaid), boughtHkt = share2(row.budget ? !row.allocated || row.hkt == null || !settlement ? null : row.hkt - settlement.motherlodeHktPaid : 0n), winnerIndex = new Map(winners.map((m, i) => [m, i]));
  return Array.from(accounts, ([key, m]) => {
    let tiles = m.amounts.filter((amount) => amount > 0n).length, i = winnerIndex.get(m), won = i != null && !row.voided, result = byEvent.MinerSettled.get(key), credit = rewards.get(key), hkt = byEvent.MinerHkt.get(key), refund = m.amounts.reduce((sum, amount, tile) => sum + amount * (tile === row.tile ? 99n : 88n) / 100n, 0n), streak = streaks.get(key), power = row.voided ? 0n : result?.power ?? (archive && streak ? m.deployed * streak + m.deployed * 25n / BigInt(tiles) : null), gem = won ? credit ? credit.gem + credit.motherGem : archive && mined[i] != null ? mined[i] + motherGem[i] : null : 0n, extra = credit?.motherHkt ?? (archive ? motherHkt[i] : null), bought = row.budget ? hkt?.amount ?? (archive ? boughtHkt[i] : null) : 0n, pending = won && !!row.budget && !row.allocated && !hkt, status = row.voided ? "Refunded" : won ? "Won" : "Miss", mode = m.auto === m.entries ? "Auto" : m.auto ? "Mixed" : "Manual";
    return {
      ...m,
      tiles,
      power,
      gem,
      won,
      pending,
      status,
      mode,
      payout: row.voided ? m.deployed : result?.refund ?? (archive ? refund : null),
      hkt: won ? extra == null || bought == null ? null : extra + bought : 0n
    };
  });
}
async function pastStreaks(session, rpc, block, users, current) {
  let { ethers: E2, mine, deployment: d } = session, result = /* @__PURE__ */ new Map(), abi = new E2.Interface(["function lastPlayedRound(address) view returns(uint256)", "function streakOf(address) view returns(uint256)"]), mc = Number(d.chainId) !== 31337 && new E2.Contract(
    "0xcA11bde05977b3631167028862bE2a173976CA11",
    ["function aggregate3((address,bool,bytes)[]) payable returns ((bool,bytes)[])"],
    rpc
  );
  for (let start = 0; start < users.length && current(); start += 40) {
    let group = users.slice(start, start + 40), calls = group.flatMap((address) => ["lastPlayedRound", "streakOf"].map((method) => abi.encodeFunctionData(method, [address]))), values;
    try {
      mc ? values = (await mc.aggregate3.staticCall(calls.map((data) => [mine.target, !1, data]), { blockTag: block })).map(([, data]) => BigInt(data)) : values = await Promise.all(calls.map((data) => rpc.call({ to: mine.target, data, blockTag: block }).then(BigInt)));
    } catch {
      continue;
    }
    group.forEach((user, i) => result.set(keyOf(user), [values[2 * i], values[2 * i + 1]]));
  }
  return result;
}
async function readMinerRows({ session, row, totals, beaconTime: beaconTime2, current }, rpc) {
  let { ethers: E2, mine, deployment: d } = session, abi = new E2.Interface(events), topic = (name) => abi.getEvent(name).topicHash, wanted = ["Deployed", "RoundSettled", "RoundVoided", "MinerSettled", "MinerReward", "MinerHkt"].map(topic), [tip, receipt] = await Promise.all([rpc.getBlock("latest"), row.tx ? rpc.getTransactionReceipt(row.tx) : null]);
  if (!current()) return [];
  let local2 = Number(d.chainId) === 31337, predicted = Math.max(0, tip.number - (tip.timestamp - beaconTime2(row.beacon))), center = receipt?.blockNumber ?? (local2 ? tip.number : predicted), ranges = [[Math.max(0, center - 510), Math.min(tip.number, center + 400)]];
  !local2 && predicted - 100 < ranges[0][0] && ranges.unshift([Math.max(0, predicted - 150), Math.min(predicted + 20, ranges[0][0] - 1)]);
  let id = E2.toBeHex(row.id, 32), logs = (await Promise.all(ranges.flatMap(([fromBlock, toBlock]) => {
    let range = { fromBlock, toBlock };
    return [
      rpc.getLogs({ ...range, address: mine.target, topics: [wanted, id] }),
      ...d.autoMiner ? [rpc.getLogs({ ...range, address: d.autoMiner, topics: [topic("Played"), null, id] })] : []
    ];
  }))).flat().map((log) => {
    let { name, args } = abi.parseLog(log);
    return { name, args, transactionHash: log.transactionHash, blockNumber: log.blockNumber, index: log.index };
  });
  if (!current()) return [];
  let settled = logs.find((log) => log.name === "RoundSettled"), streaks = /* @__PURE__ */ new Map(), version = d.legacy ? 1 : d.version;
  if (!row.voided && [1, 2, 3, 4].includes(version) && !logs.some((log) => log.name === "MinerSettled")) {
    let users = [...new Set(logs.filter((log) => log.name === "Deployed").map((log) => log.args.miner))], values = await pastStreaks(session, rpc, settled?.blockNumber ?? center, users, current);
    for (let [key, [last, streak]] of values) last === BigInt(row.id) && streaks.set(key, streak);
  }
  return minerResults({ row, totals, logs, streaks, version });
}
var columns = [
  ["user", "User"],
  ["tiles", "Tiles"],
  ["deployed", "Deployed", "usdc.svg"],
  ["hkt", "HKT", "hkt-icon.png"],
  ["gem", "GEM", "gem-icon.png"],
  ["power", "Power", "power.svg"],
  ["status", "Status"],
  ["payout", "Payout", "usdc.svg"]
];
function sortMiners(rows, field, descending) {
  let value = (m) => field === "status" ? m.status + m.mode : field === "user" ? keyOf(m.user) : m[field];
  return rows.slice().sort((a, b) => {
    let x = value(a), y = value(b);
    return x == null || y == null ? +(x == null) - +(y == null) : x === y ? 0 : (x > y ? 1 : -1) * (descending ? -1 : 1);
  });
}
function el(tag, classes, text) {
  let node = document.createElement(tag);
  return classes && (node.className = classes), text != null && (node.textContent = text), node;
}
function displayUnits(amount, decimals, places = 6) {
  if (amount == null) return "\u2014";
  let scale = 10n ** BigInt(decimals), integer = (amount / scale).toLocaleString("en-US"), fraction = String(amount % scale).padStart(decimals, "0").slice(0, places).replace(/0+$/, "");
  return integer === "0" && !fraction && amount > 0n ? "<0." + "0".repeat(places - 1) + "1" : fraction ? integer + "." + fraction : integer;
}
function quantity(field, miner) {
  let token = field === "gem" || field === "hkt", decimals = token ? 18 : 6, amount = miner[field], node = el("td", "xp-" + field, field === "hkt" && miner.pending ? "Pending" : displayUnits(amount, decimals));
  if (amount == null) node.classList.add("xp-muted");
  else {
    let unit = token ? field.toUpperCase() : field === "power" ? "Power" : "USDC";
    node.title = displayUnits(amount, decimals, decimals) + " " + unit;
  }
  return node;
}
function showMiner(miner, { session, row, account }) {
  let tr = el("tr", "xp-miner"), detail = el("tr", "xp-breakdown"), me = account && keyOf(account) === keyOf(miner.user), address = el("td", "xp-user"), short = miner.user.slice(0, 6) + "\u2026" + miner.user.slice(-4), explorer = session.deployment.explorer, link = el(explorer ? "a" : "span", "xp-address", short);
  link.title = miner.user, explorer && explorer.startsWith("https://") && (link.href = explorer + "/address/" + miner.user, link.target = "_blank", link.rel = "noopener noreferrer"), address.append(link), me && address.append(el("small", "xp-you", "You"));
  let tiles = el("td"), toggle = el("button", "xp-tiles", miner.tiles + "");
  toggle.type = "button", toggle.setAttribute("aria-label", "Show " + miner.tiles + " tiles for " + short), toggle.setAttribute("aria-expanded", "false"), toggle.onclick = () => {
    detail.hidden = !detail.hidden, toggle.setAttribute("aria-expanded", String(!detail.hidden)), toggle.setAttribute("aria-label", (detail.hidden ? "Show " : "Hide ") + miner.tiles + " tiles for " + short);
  }, tiles.append(toggle);
  let status = el("td", "xp-status");
  if (status.append(el("span", miner.won ? "xp-won" : "xp-muted", miner.status)), miner.mode !== "Manual") {
    let badge = el("span", "xp-auto", miner.mode);
    badge.title = miner.auto + " of " + miner.entries + " entries from AutoMiner", status.append(badge);
  }
  tr.append(address, tiles, ...["deployed", "hkt", "gem", "power"].map((k) => quantity(k, miner)), status, quantity("payout", miner)), detail.hidden = !0;
  let cell2 = el("td"), list = el("div", "xp-choices");
  return cell2.colSpan = columns.length, list.append(el("span", null, "USDC per tile")), miner.amounts.forEach((value, i) => {
    if (!value) return;
    let chip = el("span", i === row.tile ? "xp-winning" : "xp-tile");
    chip.append(el("b", null, "#" + String(i + 1).padStart(2, "0")), document.createTextNode(displayUnits(value, 6))), list.append(chip);
  }), cell2.append(list), detail.append(cell2), [tr, detail];
}
function renderMiners(options, miners) {
  let { root } = options, panel = el("section", "box xp-panel"), heading = el("div", "xp-heading"), title = el("h2", null, "Miners");
  title.append(el("small", "xp-count", String(miners.length))), heading.append(
    title,
    el("span", "xp-hint", "Select a tile count for the breakdown"),
    el("span", "xp-hint xp-compact", "Tap tiles \xB7 Swipe for payouts \u2192")
  );
  let scroll = el("div", "xp-scroll"), table = el("table", "xp-table");
  scroll.tabIndex = 0, scroll.setAttribute("role", "region"), scroll.setAttribute("aria-label", "Sortable miner results"), table.setAttribute("aria-label", "Round " + options.row.id + " miners");
  let head = table.createTHead().insertRow(), body = table.createTBody(), controls = el("div", "xp-nav"), prev = el("button", null, "\u2190 Previous"), next = el("button", null, "Next \u2192"), counter = el("small");
  prev.type = next.type = "button", controls.append(prev, counter, next);
  let pageSize = 20;
  controls.hidden = miners.length <= pageSize;
  let field = "deployed", descending = !0, page2 = 0, paint = () => {
    for (let th of head.cells) th.setAttribute("aria-sort", th.dataset.field !== field ? "none" : descending ? "descending" : "ascending");
    let rows = sortMiners(miners, field, descending).slice(page2 * pageSize, (page2 + 1) * pageSize);
    body.replaceChildren(...rows.flatMap((miner) => showMiner(miner, options))), prev.disabled = page2 === 0, next.disabled = (page2 + 1) * pageSize >= miners.length, counter.textContent = "Page " + (page2 + 1) + " of " + Math.ceil(miners.length / pageSize);
  };
  for (let [name, label2, asset] of columns) {
    let th = el("th"), button = el("button", "xp-sort");
    if (th.scope = "col", th.dataset.field = name, asset) {
      let icon = el("img");
      icon.src = "./assets/" + asset, icon.alt = "", button.append(icon);
    }
    button.append(document.createTextNode(label2)), button.type = "button", button.onclick = () => {
      descending = name === field ? !descending : !["status", "user"].includes(name), field = name, page2 = 0, paint();
    }, th.append(button), head.append(th);
  }
  prev.onclick = () => {
    page2--, paint();
  }, next.onclick = () => {
    page2++, paint();
  }, paint(), scroll.append(table);
  let missing = miners.some((m) => m.power == null || m.payout == null || m.gem == null || !m.pending && m.hkt == null), note = el("p", "xp-note", "Payout is the USDC refund for this round. GEM is shown before refining." + (options.session.deployment.version >= 5 ? " A 10% fee applies at claim. The last holder\u2019s fee goes to the developer." : "") + (miners.some((m) => m.mode === "Mixed") ? " Mixed means both manual and AutoMiner entries." : "") + (missing ? " A dash means historical data could not be verified." : ""));
  panel.append(heading, scroll, controls, note), root.replaceChildren(panel);
}
async function mountMiners(options) {
  let { root, session, publicRead: publicRead2, current } = options, active = () => root?.isConnected && current();
  if (!active()) return;
  let message = el("div", "box empty", "Loading miner results\u2026");
  message.setAttribute("role", "status"), root.replaceChildren(message);
  try {
    let read = (rpc) => readMinerRows({ ...options, current: active }, rpc), miners = await publicRead2(session.deployment, read);
    active() && renderMiners(options, miners);
  } catch {
    if (!active()) return;
    let retry = el("button", null, "Retry");
    retry.type = "button", retry.onclick = () => mountMiners(options), message.replaceChildren(document.createTextNode("Couldn\u2019t verify the full miner list."), retry);
  }
}

// apr.mjs
var MULTICALL = "0xcA11bde05977b3631167028862bE2a173976CA11";
function snapshotReader({ ethers, rpc, mine, pool, chainId }) {
  let calls = [];
  function add(target, names2) {
    let abi = names2.map((name) => "function " + name + "() view returns(uint256)"), contract = new ethers.Contract(target, abi, rpc);
    for (let name of names2) calls.push([contract, name]);
  }
  add(mine.target, [
    "totalStaked",
    "totalStakingFundedUsdc",
    "stakingHoldUsdc",
    "unstreamedStakingUsdc",
    "totalUnrefined",
    "totalRefineFeesGem"
  ]), add(pool.target, ["totalBurned", "totalFundedUsdc", "heldUsdc", "unstreamedUsdc", "startedAt"]);
  let local2 = Number(chainId) === 31337;
  local2 || add(MULTICALL, ["getCurrentBlockTimestamp"]);
  let batch2 = !local2 && new ethers.Contract(MULTICALL, [
    "function aggregate3((address,bool,bytes)[]) payable returns ((bool,bytes)[])"
  ], rpc), encoded = !local2 && calls.map(([c, name]) => [c.target, !1, c.interface.encodeFunctionData(name)]);
  return async function(blockTag, time) {
    let values;
    if (local2) {
      if ((await rpc.getBlock(blockTag))?.timestamp !== time) throw Error("Missing block at sample time");
      values = await Promise.all(calls.map(([c, name]) => c[name]({ blockTag })));
    } else {
      let results = await batch2.aggregate3.staticCall(encoded, { blockTag });
      if (values = calls.map(([c, name], i) => c.interface.decodeFunctionResult(name, results[i][1])[0]), Number(values.pop()) !== time) throw Error("Unexpected sample timestamp");
    }
    let [
      staked,
      stakeFunds,
      stakeHeld,
      stakePending,
      unrefined,
      fees,
      burned,
      burnFunds,
      burnHeld,
      burnPending,
      startedAt
    ] = values;
    return {
      startedAt: Number(startedAt),
      stake: { principal: staked, vested: stakeFunds - stakeHeld - stakePending },
      burn: { principal: burned, vested: burnFunds - burnHeld - burnPending },
      refine: { principal: unrefined, vested: fees }
    };
  };
}
function period(kind, before, after, seconds, gemRate) {
  let principal = after?.[kind].principal ?? null, start = before?.[kind].vested, end = after?.[kind].vested, rewards = start != null && start >= 0n && end >= start ? end - start : null, result = { principal, rewards, apr: null };
  if (rewards == null) return { ...result, status: "unavailable" };
  if (principal === 0n) return { ...result, status: "empty" };
  if (!seconds) return { ...result, status: "new" };
  let inGem = kind === "refine";
  if (!inGem && !(gemRate > 0n)) return { ...result, status: "no-quote" };
  let numerator = rewards * (inGem ? 1n : gemRate) * BigInt(365 * 86400 * 100), denominator = principal * (inGem ? 1n : 1000000n) * BigInt(seconds);
  return { ...result, status: "ready", apr: Number(numerator) / Number(denominator) };
}
async function loadApr(options) {
  let { rpc, chainId, gemRate } = options, [network, head] = await Promise.all([rpc.send("eth_chainId", []), rpc.getBlock("latest")]);
  if (Number(network) !== Number(chainId) || !head) throw Error("APR network unavailable");
  let read = snapshotReader(options), asOf = head.timestamp, now = await read(head.number, asOf), age = asOf - now.startedAt;
  if (!Number.isSafeInteger(age) || age < 0) throw Error("Invalid APR start time");
  let seconds = Math.min(age, 86400), launch = { stake: { vested: 0n }, burn: { vested: 0n }, refine: { vested: 0n } }, buckets = seconds < 2 * 14400 ? 0 : Math.floor(seconds / 14400), history = await Promise.all(Array.from({ length: buckets }, async (_, i) => {
    let offset = (i + 1) * 14400;
    if (offset === age) return launch;
    if (offset > head.number) return null;
    try {
      let sample = await read(head.number - offset, asOf - offset);
      return sample.startedAt === now.startedAt ? sample : null;
    } catch {
      return null;
    }
  })), baseline = age <= 86400 ? launch : history.at(-1), samples = [now, ...history], report = { asOf, seconds };
  for (let kind of ["stake", "burn", "refine"]) {
    let points = history.map((before, i) => ({
      time: asOf - i * 14400,
      apr: period(kind, before, samples[i], 14400, gemRate).apr
    })).reverse();
    report[kind] = { ...period(kind, baseline, now, seconds, gemRate), points };
  }
  return report;
}

// rates.mjs
var names = { stake: "Stake", burn: "Burn", refine: "Refine" }, empty = { stake: "No staked GEM", burn: "No burned GEM", refine: "No unrefined GEM" }, day = 86400, clock = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" }), decimal = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }), compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumSignificantDigits: 3 }), rendered = /* @__PURE__ */ new WeakMap();
function percent(value) {
  return Number.isFinite(value) ? value > 0 && value < 0.01 ? "<0.01%" : value >= 1e12 ? value.toExponential(1).replace("+", "") + "%" : (value >= 1e3 ? compact : decimal).format(value) + "%" : "\u2014";
}
function element(tag, className, text) {
  let el2 = document.createElement(tag);
  return el2.className = className, text != null && (el2.textContent = text), el2;
}
function duration(seconds) {
  return seconds < 60 ? seconds + "s" : seconds < 3600 ? Math.floor(seconds / 60) + "m" : Math.floor(seconds / 360) / 10 + "h";
}
function intervalChart(area, name, points) {
  let plot = element("div", "apr-plot");
  plot.setAttribute("role", "toolbar"), plot.setAttribute("aria-label", name + " APR. Use arrow keys to inspect each four-hour interval.");
  let label2 = "4h samples \xB7 UTC", caption = element("span", "apr-caption", label2), max = Math.max(...points.map((p) => p.apr ?? 0)), bars = points.map((point, i) => {
    let bar = element("button", "apr-bucket");
    bar.type = "button", bar.tabIndex = i === points.length - 1 ? 0 : -1;
    let when = clock.format(point.time * 1e3), value = Number.isFinite(point.apr) ? percent(point.apr) : "No data";
    return bar.setAttribute("aria-label", name + " APR, 4 hours ending " + new Date(point.time * 1e3).toISOString().slice(0, 16).replace("T", " ") + " UTC, " + value), point.apr == null ? bar.classList.add("apr-missing") : bar.style.setProperty("--height", (max ? 100 * point.apr / max : 0) + "%"), bar.dataset.caption = when + " \xB7 " + value, bar.onpointerenter = () => {
      caption.textContent = bar.dataset.caption;
    }, bar.onfocus = () => {
      for (let button of bars) button.tabIndex = button === bar ? 0 : -1;
      caption.textContent = bar.dataset.caption;
    }, bar.onclick = () => bar.focus({ preventScroll: !0 }), bar.onblur = () => {
      caption.textContent = label2;
    }, bar.onkeydown = (event) => {
      let next = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: bars.length - 1 }[event.key];
      next != null && (event.preventDefault(), bars[next]?.focus({ preventScroll: !0 }));
    }, bar;
  });
  plot.onpointerleave = () => {
    caption.textContent = plot.contains(document.activeElement) ? document.activeElement.dataset.caption : label2;
  }, plot.append(...bars), area.append(plot, caption);
}
function renderApr(node, kind, result) {
  let previous = rendered.get(node);
  if (previous?.kind === kind && previous.result === result) return;
  let item = result?.[kind], name = names[kind], seconds = result?.seconds, observed = item?.points?.filter((point) => Number.isFinite(point.apr)) ?? [], chart = observed.length >= 2 && observed.some((point) => point.apr > 0), message = result == null ? "Loading\u2026" : {
    empty: empty[kind],
    "no-quote": "No price available",
    new: "Just launched",
    unavailable: "History missing",
    ready: seconds < day ? "Since launch" : "Past 24h"
  }[item?.status] || "Unavailable", content = element("div", "apr-content"), summary = element("div", "apr-summary"), heading = element("div", "apr-heading", name + " APR"), area = element("div", "apr-detail");
  item?.status === "ready" && (heading.append(element("span", "apr-period", duration(seconds))), summary.title = (seconds < day ? "Since launch" : "Trailing 24 hours") + " \xB7 Updated " + clock.format(result.asOf * 1e3) + " UTC");
  let value = chart && item.apr == null ? element("span", "apr-reason", message) : element("strong", "apr-number", percent(item?.apr));
  summary.append(heading, value), chart ? intervalChart(area, name, item.points) : (area.append(element("span", "apr-caption", message)), item?.status === "ready" && area.append(element("span", "apr-caption", "As of " + clock.format(result.asOf * 1e3) + " UTC"))), content.append(summary, area), node.dataset.kind = kind, node.dataset.status = item?.status || (result == null ? "loading" : "unavailable"), node.replaceChildren(content), rendered.set(node, { kind, result });
}

// mainnet.mjs
var deployment = Object.freeze(define_INK_PUBLIC_DEPLOYMENT_default), mineABI = define_INK_PUBLIC_ABI_default;
function loadDeployment() {
  return deployment;
}
function chooseSeason(d) {
  return assertPlayableDeployment(d), d;
}
function assertPlayableDeployment(d) {
  if (d !== deployment || d.chainId !== 57073 || d.environment !== "ink-mainnet" || d.mock !== !1 || !d.ready || d.allowLocalMiner !== !1 || d.useBurnSink !== !1)
    throw Error("Expected the verified Ink mainnet deployment");
}
async function checkRuntime(provider) {
  assertPlayableDeployment(deployment);
  let [id, code] = await Promise.all([provider.send("eth_chainId", []), provider.getCode(deployment.mine)]);
  if (BigInt(id) !== 57073n || window.ethers.keccak256(code) !== deployment.mineHash)
    throw Error("Wrong network or mine contract");
}
function guardedWallet(injected) {
  let E2 = window.ethers, d = deployment, approval = new E2.Interface(["function approve(address,uint256) returns(bool)"]), mine = new E2.Interface(mineABI), targets = /* @__PURE__ */ new Set([d.mine, d.burnPool, d.autoMiner]);
  return { async request(payload) {
    if (payload.method === "eth_sendTransaction") {
      let tx = payload.params[0], to = E2.getAddress(tx.to);
      if (BigInt(tx.value || 0) !== 0n || tx.chainId != null && BigInt(tx.chainId) !== 57073n)
        throw Error("Unexpected transfer");
      if (to === d.usdc || to === d.gameToken) {
        let [spender, amount] = approval.decodeFunctionData("approve", tx.data);
        if (!(spender === d.mine || spender === (to === d.usdc ? d.autoMiner : d.burnPool)) || !amount || amount === E2.MaxUint256) throw Error("Unexpected approval");
      } else if (!targets.has(to)) throw Error("Unexpected contract");
      let [chain2, accounts, code] = await Promise.all([
        injected.request({ method: "eth_chainId" }),
        injected.request({ method: "eth_accounts" }),
        injected.request({ method: "eth_getCode", params: [d.mine, "latest"] })
      ]);
      if (BigInt(chain2) !== 57073n || E2.getAddress(accounts[0]) !== E2.getAddress(tx.from) || E2.keccak256(code) !== d.mineHash) throw Error("Wallet changed. Reconnect to Ink.");
      if (to === d.mine && mine.getFunction(tx.data.slice(0, 10))?.name === "setPaused" && E2.getAddress(tx.from) !== d.admin) throw Error("Owner required");
      return injected.request({ ...payload, params: [{ ...tx, chainId: "0xdef1" }] });
    }
    return injected.request(payload);
  } };
}

// app.js
var LOCAL_CHAIN_ID = 31337n, loopback = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
var USDC_DECIMALS = 6, USDC_ABI = [
  "function approve(address spender, uint256 amount) returns (bool)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function balanceOf(address account) view returns (uint256)",
  "function decimals() view returns (uint8)"
], GEM_ABI = USDC_ABI, stakeAmtInput = document.getElementById("stakeAmt"), selected = /* @__PURE__ */ new Set(), burnMode = !1, honey = document.getElementById("honey"), amtInput = document.getElementById("amt"), selection = document.getElementById("selection"), countEl = document.getElementById("count"), toastEl = document.getElementById("toast"), dock = document.querySelector("footer"), navigation = document.querySelector("header nav");
function measureDock() {
  let barHeight = getComputedStyle(navigation).position === "fixed" ? navigation.offsetHeight : 0;
  document.documentElement.style.setProperty("--nav-h", barHeight + "px"), document.documentElement.style.setProperty("--dock-h", dock.offsetHeight + "px");
}
var dockObserver = new ResizeObserver(measureDock);
dockObserver.observe(dock);
dockObserver.observe(navigation);
window.addEventListener("resize", measureDock);
measureDock();
var chain = null, state = null, busy = !1, toastTimer = 0, refreshInFlight = !1, connectionVersion = 0;
function $(id) {
  return document.getElementById(id);
}
function toast(msg) {
  toastEl.hidden = !1, toastEl.textContent = msg, clearTimeout(toastTimer), toastTimer = setTimeout(() => {
    toastEl.hidden = !0;
  }, 4e3);
}
function fmt(n, digits = 4) {
  let x = Number(n);
  return !Number.isFinite(x) || x === 0 ? "0" : x.toLocaleString(void 0, { maximumFractionDigits: digits });
}
function shortAddr(addr) {
  return addr ? `${addr.slice(0, 6)}\u2026${addr.slice(-4)}` : "Connect";
}
var E = window.ethers, usdc = (n) => E.formatUnits(n, 6), number = (n) => String(n).padStart(2, "0"), set = (id, value) => {
  let node = $(id), next = String(value ?? "\u2014");
  node.textContent !== next && (node.textContent = next, ["volume", "total", "count", "jackpotBal", "motherlode", "hktPrice", "gemPrice", "addedWeight"].includes(id) && (node.classList.remove("roll"), node.offsetWidth, node.classList.add("roll")));
}, compact2 = (n) => Number(n) >= 1e4 ? Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n) : Number(n) > 0 && Number(n) < 0.01 ? "<.01" : Number(n).toFixed(2), label = (n, digits = 6) => n == null ? "\u2014" : Number(n) > 0 && Number(n) < 10 ** -digits ? "<" + 10 ** -digits : fmt(n, digits);
function perTile() {
  let input = amtInput.value.trim();
  if (input.length > 36 || !/^(?:\d+\.?\d*|\.\d+)$/.test(input)) return 0n;
  try {
    return E.parseUnits(input, 6);
  } catch {
    return 0n;
  }
}
var lastResult, cards = Array.from({ length: 25 }, (_, i) => {
  let el2 = document.createElement("button");
  return el2.className = "hex", el2.style.setProperty("--x", i % 5 + Math.floor(i / 5) % 2 / 2), el2.style.setProperty("--y", Math.floor(i / 5)), el2.style.setProperty("--seq", i), el2.innerHTML = '<span class="id">#' + number(i + 1) + '</span><strong class="value"><img src="./assets/usdc.svg" alt=""><span></span></strong><span class="miners"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8" cy="6" r="3.5"/><path d="M1 17v-2c0-6 14-6 14 0v2zM14 4a3 3 0 0 1 0 6 5 5 0 0 0 0-6M15 11q5 0 4 6h-2q0-4-2-6"/></svg><span></span></span>', el2.onclick = () => {
    busy || (selected.has(i) ? selected.delete(i) : (selected.add(i), chipOre(el2)), render());
  }, honey.append(el2), el2;
});
function chipOre(el2) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  let layer = document.createElement("i");
  layer.className = "oreDust", layer.setAttribute("aria-hidden", "true"), layer.style.left = el2.offsetLeft + el2.offsetWidth / 2 + "px", layer.style.top = el2.offsetTop + el2.offsetHeight * 0.46 + "px";
  for (let i = 0; i < 8; i++) {
    let particle = document.createElement("i"), angle = i * Math.PI / 4, distance = el2.offsetWidth * (0.4 + Math.random() * 0.28);
    particle.style.setProperty("--x", Math.cos(angle) * distance + "px"), particle.style.setProperty("--y", Math.sin(angle) * distance - 10 + "px"), layer.append(particle);
  }
  honey.append(layer), setTimeout(() => layer.remove(), 700);
}
function renderBoard() {
  let winner = state?.winningIndex ?? -1, result = winner >= 0 ? state.roundId : null, reveal = result && lastResult !== result && lastResult !== void 0 && !document.hidden && !$("honey").closest("[data-page]").hidden;
  state && (lastResult = result), cards.forEach((el2, i) => {
    let value = state?.tiles[i] || 0, miners = state?.miners[i] || 0, mine = state?.mine[i] || 0, chosen = selected.has(i), picked = chosen && !el2.classList.contains("sel");
    el2.classList.toggle("sel", chosen), el2.classList.toggle("mine", mine > 0), el2.classList.toggle("win", i === winner), (picked || !chosen) && el2.classList.toggle("picked", picked), (reveal || !result) && (el2.classList.toggle("flash", !!reveal && i !== winner), el2.classList.toggle("hit", !!reveal && i === winner));
    let valueSpan = el2.querySelector(".value span");
    valueSpan.textContent !== compact2(value) && (valueSpan.textContent = compact2(value), valueSpan.classList.toggle("long", compact2(value).length > 5), matchMedia("(prefers-reduced-motion: reduce)").matches || valueSpan.animate(
      [
        { transform: "translateY(-4px)", opacity: 0.3 },
        { transform: "none", opacity: 1 }
      ],
      { duration: 230 }
    )), el2.classList.toggle("vacant", !miners && !value), el2.querySelector(".miners span").textContent = miners, el2.title = "Tile " + number(i + 1) + " \xB7 " + label(value) + " USDC \xB7 " + miners + " miners \xB7 Yours " + label(mine) + " USDC" + (i === winner ? " \xB7 Winner" : ""), el2.setAttribute("aria-label", el2.title), el2.setAttribute("aria-pressed", chosen);
  });
}
function share(a, b) {
  return !b || !a ? "0%" : label(Number(a * 1000000n / b) / 1e4, 4) + "%";
}
var AUTO_ABI = [
  "function plan(address) view returns(uint8[] tiles,uint256 cost,uint256 last,uint256 remaining,uint256 total)",
  "function start(uint256,uint8[],uint256,uint256)",
  "function stop()",
  "function topUp(uint256)"
], autoMode = !1, roundsInput = $("autoRounds");
function planRounds() {
  if (!autoMode) return 1;
  let n = Number(roundsInput.value);
  return /^\d+$/.test(roundsInput.value) && n >= 2 && n <= 100 ? n : 0;
}
var money = (value) => usdc(value).replace(/\.0$/, ""), tileNames = (values) => values.map((i) => "#" + number(Number(i) + 1)).join(" \xB7 ");
function renderPlan(s, cost, pending) {
  let plan = s?.plan, running = !!plan?.remaining;
  (running || s?.archive) && (autoMode = !1);
  let rounds2 = planRounds();
  $("mineMode").hidden = !!s?.archive, $("manualMode").disabled = pending, $("autoMode").disabled = pending || running, $("autoMode").setAttribute("aria-pressed", String(autoMode)), $("manualMode").setAttribute("aria-pressed", String(!autoMode)), $("autoSetup").hidden = !autoMode, roundsInput.disabled = pending, $("autoError").hidden = !autoMode || !!rounds2, roundsInput.setAttribute("aria-invalid", String(!rounds2));
  for (let b of document.querySelectorAll("[data-rounds]"))
    b.disabled = pending, b.setAttribute("aria-pressed", String(Number(b.dataset.rounds) === rounds2));
  if (set("autoCost", money(cost) + " USDC"), set("totalName", autoMode ? "Plan budget" : "Total"), set("total", rounds2 ? money(cost * BigInt(rounds2)) : "\u2014"), $("autoRunning").hidden = !running, $("planDone").hidden = running || !plan?.total, $("planDone").hidden || set("planDone", "AutoMiner ended \xB7 Last entry #" + plan.last + " \xB7 No prepaid rounds left"), running) {
    let played = plan.total - plan.remaining;
    set("autoStatus", s.archive ? "AutoMiner \xB7 Archived" : s.paused ? "AutoMiner \xB7 Paused" : "AutoMiner \xB7 Running"), set("autoProgress", played + " / " + plan.total + " rounds"), $("autoMeter").max = Number(plan.total), $("autoMeter").value = Number(played), set("autoPosition", money(plan.cost) + " USDC per round \xB7 Last #" + plan.last), set("autoTileList", tileNames(plan.tiles)), set("autoRemaining", money(plan.cost * plan.remaining) + " USDC left"), $("stopAuto").disabled = pending, $("topUpAuto").hidden = !s.v5 || !!s.archive, $("topUpAuto").disabled = pending || s.paused || plan.remaining >= 100n, $("topDialog").open && topPreview();
  }
  return rounds2;
}
$("autoMode").onclick = () => {
  autoMode = !0, render();
};
$("manualMode").onclick = () => {
  autoMode = !1, render();
};
roundsInput.oninput = render;
roundsInput.onfocus = () => roundsInput.select();
for (let b of document.querySelectorAll("[data-rounds]"))
  b.onclick = () => {
    roundsInput.value = b.dataset.rounds, render();
  };
$("stopAuto").onclick = () => {
  !state?.plan?.remaining || stale || busy || transact((session) => session.auto.stop(), "Stopped \xB7 Unspent USDC returned to your wallet");
};
function topPreview() {
  let plan = state?.plan, input = $("topRounds"), rounds2 = /^\d{1,2}$/.test(input.value) ? BigInt(input.value) : 0n, cost = (plan?.cost || 0n) * rounds2, valid = !!(rounds2 && plan?.remaining && plan.remaining + rounds2 <= 100n);
  return set("topPreview", valid ? cost > state.balance ? "Insufficient USDC" : money(cost) + " USDC \xB7 " + (plan.remaining + rounds2) + " rounds remaining" : "Choose up to " + (plan ? 100n - plan.remaining : 0) + " extra rounds."), $("topConfirm").disabled = !valid || cost > state.balance || state.paused || state.archive || stale || busy, { cost, rounds: rounds2 };
}
$("topRounds").oninput = topPreview;
$("topUpAuto").onclick = () => {
  if (!state?.plan?.remaining || !state.v5 || state.archive || state.paused || busy || stale) return;
  let session = chain, plan = state.plan, dialog = $("topDialog"), limit = 100n - plan.remaining;
  $("topRounds").max = String(limit), $("topRounds").value = String(limit < 5n ? limit : 5n), set("topCost", money(plan.cost) + " USDC per round \xB7 Same tiles. Unspent USDC is refundable."), topPreview(), dialog.returnValue = "", dialog.onclose = () => {
    if (dialog.returnValue !== "top" || session !== chain || busy || stale) return;
    let { cost, rounds: rounds2 } = topPreview();
    $("topConfirm").disabled || transact(async (active) => {
      let { auto, usdc: usdc2, account } = active, samePlan = async () => {
        let p = await auto.plan(account);
        if (active !== chain || stale || state.paused || !p.remaining || p.remaining + rounds2 > 100n || p.cost !== plan.cost || String(p.tiles) !== String(plan.tiles)) throw Error("Plan changed. Review remaining rounds.");
      };
      if (await samePlan(), await usdc2.allowance(account, auto.target) !== cost) {
        if (active !== chain) throw Error("Wallet changed");
        await (await usdc2.approve(auto.target, cost)).wait(), await samePlan();
      }
      return auto.topUp(rounds2);
    }, "AutoMiner funded");
  }, dialog.showModal();
};
$("maintenance").onclick = () => {
  if (!state?.operator || !state.v5 || busy || stale) return;
  let next = !state.paused, dialog = $("maintDialog"), session = chain;
  set("maintTitle", next ? "Pause new entries?" : "Resume mining?"), set("maintDetail", next ? "Current rounds and draws settle on schedule. Claims, withdrawals and AutoMiner refunds stay open." : "New entries will reopen. Existing AutoMiner plans can spend their remaining prepaid rounds."), dialog.returnValue = "", dialog.onclose = () => {
    dialog.returnValue !== "confirm" || session !== chain || !state?.operator || state.paused === next || busy || stale || transact(
      ({ deployment: d, wallet, mine }) => mine.setPaused(next),
      next ? "Maintenance enabled" : "Mining resumed"
    );
  }, dialog.showModal();
};
function reviewAuto() {
  if (!autoMode || !state?.account || !state.canDeploy || !planRounds() || !selected.size || busy || stale) return;
  let session = chain, id = state.roundId, periods = planRounds(), cost = perTile() * BigInt(selected.size), dialog = $("autoDialog");
  set("autoSummary", money(cost * BigInt(periods)) + " USDC \xB7 " + periods + " rounds starting at #" + id), set("autoDetail", money(perTile()) + " USDC per tile \xB7 " + tileNames([...selected].sort((a, b) => a - b))), dialog.returnValue = "", dialog.onclose = () => {
    if (!(dialog.returnValue !== "start" || session !== chain || !autoMode || busy || stale)) {
      if (state.roundId !== id || !clock2 || clock2.end <= performance.now())
        return toast("Round changed. Review the plan again.");
      deploy();
    }
  }, dialog.showModal();
}
var reducedMotion = matchMedia("(prefers-reduced-motion: reduce)"), mainReaders = /* @__PURE__ */ new Map(), marketBusy = !1, marketAt = 0, spotRates = [0n, 0n];
async function marketTick() {
  if (!(document.hidden || marketBusy)) {
    marketBusy = !0;
    try {
      for (let host of ["rpc-gel.inkonchain.com", "ink-rpc.publicnode.com"])
        try {
          if (!mainReaders.has(host)) {
            let request = new E.FetchRequest("https://" + host);
            request.timeout = 5e3, mainReaders.set(host, new E.JsonRpcProvider(request, 57073, { staticNetwork: !0 }));
          }
          let reader = mainReaders.get(host), view = new E.Contract(
            STATE_VIEW,
            ["function getSlot0(bytes32) view returns(uint160,int24,uint24,uint24)"],
            reader
          ), [network, slot] = await Promise.all([reader.send("eth_chainId", []), view.getSlot0(HKT_POOL)]);
          if (BigInt(network) !== 57073n) continue;
          let price = hktPrice(slot[0]);
          {
            let [sqrt] = await view.getSlot0("0xd083fabc5374a84d4cbb7f9711c160e4e7f3a6d7e6416111944ef97d8d30bc10"), hkt = slot[0] * slot[0] * 1000000n / (1n << 192n);
            if (!hkt || !sqrt) continue;
            spotRates = [hkt * (1n << 192n) / (sqrt * sqrt), hkt];
          }
          marketAt = Date.now(), set("hktPrice", price.toFixed(6)), set("hktSource", "USDC \xB7 Ink"), $("hktQuote").title = "HKT / USDC \xB7 Uniswap v4 on Ink \xB7 " + (/* @__PURE__ */ new Date()).toLocaleTimeString();
          return;
        } catch {
        }
      Date.now() - marketAt > 9e4 && set("hktPrice", "\u2014"), set("hktSource", $("hktPrice").textContent === "\u2014" ? "Offline" : "Stale");
    } finally {
      marketBusy = !1;
    }
  }
}
function paintPrices(s) {
  let quote = !s || stale ? null : rewardQuote(s.rawGem, s.rawHkt, s.gemRate, s.hktRate), display = quote == null ? "\u2014" : quote > 0 && quote < 1e-6 ? "<0.000001" : quote.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 6 });
  set("rewardValue", display), set("prizeValue", display), set("gemPrice", s?.gemRate && !stale ? (1e18 / Number(s.gemRate)).toFixed(6) : "\u2014"), $("gemQuote").title = "GEM/HKT \xD7 HKT/USDC \xB7 Indicative spot before fees and price impact", $("prizeFill").parentElement.title = s ? quotron(s.rawDraw) + " QUOTRON in vault" : "";
}
var revealTimeout, revealVersion = 0;
function dismissReveal() {
  clearTimeout(revealTimeout), $("reveal").hidden = !0, $("reveal").classList.remove("celebrate"), document.body.classList.remove("revealing"), cards.forEach((el2) => el2.classList.remove("landed", "sweep"));
}
$("dismissResult").onclick = $("resultLink").onclick = dismissReveal;
function celebrate(type, value, target, tile = null) {
  dismissReveal();
  let el2 = $("reveal");
  if (set("resultType", type), set("resultValue", value), $("resultLink").href = target, set("resultLink", target.startsWith("#explore") ? "Round details \u2197" : "View prize \u2197"), el2.hidden = !1, el2.offsetWidth, el2.classList.add("celebrate"), document.body.classList.add("revealing"), tile !== null && route === "mine" && cards.forEach((card, i) => {
    let distance = Math.hypot(i % 5 - tile % 5, Math.floor(i / 5) - Math.floor(tile / 5));
    card.style.setProperty("--delay", Math.round(85 * (6 - distance)) + "ms"), card.classList.add(i === tile ? "landed" : "sweep");
  }), !reducedMotion.matches) {
    let burst = el2.querySelector(".burst");
    burst.replaceChildren();
    for (let i = 0; i < 18; i++) {
      let shard = document.createElement("i"), angle = i * 2.4, radius = 40 + i % 6 * 12;
      shard.style.setProperty("--dx", Math.cos(angle) * radius + "px"), shard.style.setProperty("--dy", Math.sin(angle) * radius + "px"), shard.style.animationDelay = 160 + i % 4 * 60 + "ms", burst.append(shard);
    }
  }
  revealTimeout = setTimeout(dismissReveal, 4800);
}
function revealDraw(s) {
  if (!s?.jackpotWinner || s.drawRefunded) return;
  let mine = s.account?.toLowerCase() === s.jackpotWinner.toLowerCase();
  celebrate("QUOTRON \xB7 Draw #" + (s.epoch - 1n), mine ? "You won 1 QUOTRON" : shortAddr(s.jackpotWinner) + " won 1 QUOTRON", "#prize/quotron"), $("drawStage").classList.remove("paid"), $("drawStage").offsetWidth, $("drawStage").classList.add("paid");
}
$("replayDraw").onclick = () => revealDraw(state);
function revealRound(r) {
  if (r.voided) return celebrate("Round #" + r.id, "USDC refunded", "#explore/" + r.id);
  celebrate("Round #" + r.id + " \xB7 Settled", "Tile #" + number(r.tile + 1) + (r.hit ? r.occupied ? " \xB7 Motherlode!" : " \xB7 Rolled over" : r.occupied ? " won" : " \xB7 Empty"), "#explore/" + r.id, r.tile);
}
async function settlementChange(previous, current, session) {
  if (!previous || current.archive || document.hidden) return;
  let version = revealVersion;
  if (current.epoch > previous.epoch) {
    current.drawRefunded ? celebrate("QUOTRON \xB7 Draw #" + (current.epoch - 1n), "Draw voided \xB7 Power restored", "#prize/quotron") : revealDraw(current);
    return;
  }
  if (previous.latest >= current.latest || route !== "mine") return;
  let [row] = await rounds(session, current.latest, 1);
  row && session === chain && version === revealVersion && state.latest === current.latest && route === "mine" && revealRound(row);
}
function paintDraw() {
  if (route !== "prize") return;
  let s = state, remaining = s?.jackpotOpen ? Math.max(0, Math.ceil((s.drawEnd - performance.now()) / 1e3)) : 0, locked = !!s?.jackpotOpen && !remaining;
  $("drawStage").classList.toggle("drawing", locked && !stale), $("drawStage").classList.toggle("counting", remaining > 0), $("replayDraw").hidden = !s?.jackpotWinner || s.drawRefunded || !!s.jackpotOpen, set("drawPhase", !s || stale ? "QUOTRON" : locked ? "Entries locked" : remaining ? "Draw closes in" : s.drawRefunded ? "Last draw voided" : s.jackpotWinner ? "Last draw \xB7 Winner" : "Next draw"), set("drawCounter", !s || stale ? "\u2014" : locked ? "Verifying draw\u2026" : remaining ? number(Math.floor(remaining / 60)) + ":" + number(remaining % 60) : s.drawRefunded ? "Power restored" : s.jackpotWinner ? shortAddr(s.jackpotWinner) : s.jackpotBal >= 1 ? "Waiting for entry" : "Filling vault"), s?.jackpotOpen && set("drawStatus", locked ? "Awaiting Quicknet" : "Closes in " + remaining + "s"), locked && s.account && ($("enterDraw").disabled = !0);
}
var settlementLink = document.createElement("a");
settlementLink.href = "#mine";
settlementLink.onclick = (event) => {
  event.preventDefault();
  let target = $("resolveRound");
  target.hidden || target.disabled || (target.scrollIntoView({ block: "center" }), target.focus({ preventScroll: !0 }));
};
function renderSettlement(s, pending, queued) {
  let stage = !stale && s?.settlement, button = $("resolveRound");
  button.hidden = !stage?.button, button.disabled = pending || button.hidden, set("resolveRound", stage?.button);
  let history = stale ? "Reconnecting \xB7 Checking round status" : stage ? "Round #" + s.roundId + " \xB7 " + stage.label : describeHistory(s) + queued;
  if (set("exploreTimeline", history), !stage?.button || pending) {
    set("mineTimeline", stage?.guide || history);
    return;
  }
  let timeline = $("mineTimeline");
  settlementLink.parentNode !== timeline && timeline.replaceChildren(document.createTextNode(""), settlementLink), timeline.firstChild.data = stage.guide + " ", settlementLink.textContent = stage.button + " \u2193";
}
function render() {
  let s = state;
  renderBoard();
  let total = perTile() * BigInt(selected.size), logged = !!s?.account;
  $("amt").setAttribute("aria-invalid", amtInput.value && !perTile() ? "true" : "false"), $("amountError").hidden = !amtInput.value || !!perTile();
  let status = s?.status || "Offline", draw = s?.jackpotBal;
  $("selection").title = "Total cost: " + usdc(total) + " USDC", set("roundLabel", "Round " + (s?.roundId || "\u2014")), set("roundStatus", status), document.body.classList.toggle("live", !!s && !stale && !s.archive), drawClock(), set("volume", s ? label(s.volume) : "\u2014"), set("myTotal", logged ? label(s.personal) : "\u2014"), set("players", s?.players), set("minerWord", s?.players === 1n ? "miner" : "miners"), set("selection", selected.size + " / 25 tiles"), set("count", selected.size), $("all").setAttribute("aria-pressed", String(selected.size === 25)), set("all", selected.size === 25 ? "Deselect all" : "Select all"), set("usdcBalance", logged ? label(usdc(s.balance)) : "\u2014"), set("modeBadge", s?.mode || "Offline"), set("accountLine", connecting ? "Connecting\u2026" : logged ? shortAddr(s.account) : "Connect wallet");
  for (let id of ["gemBal", "stakedBal", "usdcClaim", "hktClaim"])
    set(id, logged ? label(s[id]) : "\u2014");
  set("burnedBal", logged && s.hasBurn ? label(E.formatEther(s.burned)) : "\u2014");
  for (let id of ["potGem", "motherlode"]) set(id, label(s?.motherlode, 4));
  for (let id of ["potHkt", "motherlodeHkt"]) set(id, label(s?.motherlodeHkt, 4));
  paintPrices(s), set("drawBal", s ? quotron(s.rawDraw) : "\u2014"), set("jackpotBal", s ? quotron(s.rawDraw, !0) : "\u2014");
  for (let id of ["prizeFill", "jackpotFill"])
    $(id).style.width = Math.min(100, Number(draw || 0) * 100) + "%";
  set("emission", label(s?.emission, 6));
  let stage = [1.2, 0.6, 0.3, 0.15, 0.075, 0.0375].findIndex((x) => x === Number(s?.rate));
  document.querySelectorAll(".histogram i").forEach((el2, i) => el2.classList.toggle("lit", i === stage)), chain?.rollRow || set("motherResult", s?.motherlodeHit), set("odds", "1 / 625"), set("drawStatus", s ? s.jackpotOpen ? s.locked ? "Entries closed" : "Closes in " + (s.drawClose - s.now) + "s" : draw >= 1 ? "Waiting for first entry" : "Filling \xB7 entries open" : "\u2014"), set("lastWinner", s?.jackpotWinner ? shortAddr(s.jackpotWinner) : "\u2014"), $("lastWinner").title = s?.jackpotWinner || "", set("ticketShare", logged ? share(s.weight, s.totalWeight) : "\u2014");
  let pending = busy || connecting || stale, queued = s?.allocating ? " \xB7 HKT allocation pending" : s?.buys ? s.purchasesPaused ? " \xB7 Purchases paused" : " \xB7 Token swaps pending" : "";
  renderSettlement(s, pending, queued);
  {
    let known = s && !stale;
    $("purchaseNote").hidden = !!(known && !s.purchasesPaused), set("purchaseStatus", known ? "Purchases paused" : "Checking purchase status"), set("purchaseDetail", known ? "The mine holds USDC budgets for HKT rewards, GEM buybacks and QUOTRON until valid onchain quotes are available." : "HKT rewards, GEM buybacks and QUOTRON purchases may be paused.");
  }
  $("maintenance").hidden = !(s?.operator && s.v5), $("maintenance").disabled = pending, set("maintenance", s?.paused ? "Resume" : "Pause"), $("maintNote").hidden = !s?.paused, set("maintNote", s?.paused ? "Maintenance \xB7 New entries paused. Settlement, claims, unstaking and AutoMiner refunds remain available." : ""), set("boostStatus", s?.v5 ? s.boost > 0n ? "2\xD7 Power \xB7 " + s.boost + " settled rounds left" : "A Motherlode payout starts 240 rounds of 2\xD7 Power." : ""), renderGemClaim(logged ? s.gemQuote : null), $("connectBtn").disabled = busy || connecting;
  let amount = powerAmount(), valid = logged && !s.paused && !s.archive && amount > 0n && amount <= s.power && !s.locked;
  set("epoch", s ? "#" + s.epoch : "\u2014"), set("entered", logged ? label(usdc(s.weight)) + " / " + label(usdc(s.totalWeight)) : "\u2014"), set("powerStreak", logged ? s.streak + " / 100" : "\u2014"), set("powerLedger", logged ? label(usdc(s.power)) : "\u2014"), set("availablePower", logged ? label(usdc(s.power)) : "\u2014"), set("powerPreview", valid ? share(s.weight + amount, s.totalWeight + amount) : "\u2014"), set("enterDraw", logged ? s.locked ? "Draw locked" : busy ? "Please wait\u2026" : "Enter draw #" + s.epoch : "Connect wallet"), $("enterDraw").disabled = pending || logged && !valid, $("powerAmt").disabled = pending || !!s?.locked, document.querySelectorAll("#maxPower, [data-power]").forEach((b) => b.disabled = pending || !logged || !s.power || s.locked), set("entryNote", logged ? s.locked ? "Waiting for settlement. Your unused Power carries forward." : s.power ? amount > s.power ? "Amount exceeds available Power." : $("powerAmt").value && !amount ? "Enter a positive amount with up to six decimals." : "Power is spent on this draw. Your share can change before close." : "Play a round on Mine to earn Power." : "Mine to earn Power. Entries are final.");
  let drawDue = s?.drawBeacon ? beaconTime(s.drawBeacon) : 1 / 0;
  $("resolveDraw").hidden = stale || !s || s.now < drawDue, $("resolveDraw").disabled = pending, set("resolveDraw", logged ? s.now > drawDue + s.timeout ? "Void & restore Power" : "Submit Quicknet proof #" + s.drawBeacon : "Connect to settle"), $("amt").disabled = busy, $("stakeAmt").disabled = busy, $("minus").disabled = busy || !selected.size, $("plus").disabled = busy || selected.size === 25, $("clear").disabled = busy || !selected.size, $("random").disabled = $("all").disabled = busy, document.querySelectorAll("[data-amount]").forEach((b) => {
    b.classList.toggle("on", Number(b.dataset.amount) === Number(amtInput.value)), b.disabled = busy;
  }), $("amtMax").disabled = !logged || pending, $("stakeAmtMax").disabled = !logged || pending;
  let periods = renderPlan(s, total, pending), belowMinimum = perTile() < BigInt("10000"), insufficient = logged && total * BigInt(periods) > s.balance, alreadyRan = autoMode && logged && s.plan?.last > 0n && s.plan.last === BigInt(s.roundId);
  set(
    "deploy",
    pending ? "Please wait\u2026" : logged ? !s.canDeploy || alreadyRan ? "Waiting for next round" : belowMinimum ? "Minimum 0.01 USDC per tile" : insufficient ? "Insufficient USDC" : autoMode ? "Start AutoMiner" : "Deploy USDC" : "Connect wallet"
  ), $("deploy").disabled = pending || logged && (!s.canDeploy || !total || !periods || alreadyRan || insufficient || belowMinimum), paintClaim(s, logged, pending), s?.paused && (set("deploy", "Mining paused"), $("deploy").disabled = !0, $("enterDraw").disabled = !0, set("enterDraw", "Draw entries paused")), set("stakeBtn", s?.paused ? "Paused" : logged ? "Stake" : "Connect wallet"), $("stakeBtn").disabled = pending || !!s?.paused || !!s?.archive, s?.archive && (set("deploy", "Archived \xB7 Claims only"), $("deploy").disabled = !0, $("enterDraw").disabled = !0, set("enterDraw", "Archived")), s?.account && clock2 && clock2.end <= performance.now() && ($("deploy").disabled = !0), $("unstakeAll").disabled = $("unstakeBtn").disabled = pending || !logged || !s.stakedRaw, paintStake(), paintDraw();
}
var connecting = !1, publicRPC, stale = !1, lastGood = 0, failures = 0, clock2, boundary = "", readRPC = (d) => {
  if (!publicRPC) {
    let req = new E.FetchRequest(d.rpcUrl);
    req.timeout = 5e3, publicRPC = new E.JsonRpcProvider(req, Number(d.chainId), { staticNetwork: !0 });
  }
  return publicRPC;
};
async function publicRead(d, read) {
  let current = readRPC(d);
  try {
    return await read(current);
  } catch (error) {
    if (Number(d.chainId) !== 57073 || error.code === "CALL_EXCEPTION") throw error;
    if (current !== publicRPC) return read(publicRPC);
    let secondary = d.secondary, url = current._getConnection().url.startsWith(secondary) ? d.rpcUrl : secondary, req = new E.FetchRequest(url);
    req.timeout = 5e3;
    let other = new E.JsonRpcProvider(req, d.chainId, { staticNetwork: !0 });
    if (BigInt(await other.send("eth_chainId", [])) !== BigInt(d.chainId)) throw Error("Wrong network");
    let value = await read(other);
    return publicRPC = other, value;
  }
}
var MULTICALL2 = "0xcA11bde05977b3631167028862bE2a173976CA11";
async function batch(session, calls) {
  if (!calls.length) return [];
  if (Number(session.deployment.chainId) === 31337)
    return Promise.all(calls.map(([c, method, ...args]) => method === "unrefinedPrincipal" ? c[method](...args).catch(() => null) : c[method](...args)));
  let mc = new E.Contract(
    MULTICALL2,
    ["function aggregate3((address target,bool allowFailure,bytes callData)[] calls) payable returns ((bool success,bytes returnData)[])"],
    readRPC(session.deployment)
  ), data = calls.map(([c, method, ...args]) => [c.target, method === "unrefinedPrincipal", c.interface.encodeFunctionData(method, args)]);
  return (await publicRead(session.deployment, (rpc) => mc.connect(rpc).aggregate3.staticCall(data))).map((r, i) => {
    let [c, method] = calls[i];
    if (method === "unrefinedPrincipal" && (!r.success || r.returnData === "0x")) return null;
    let decoded = c.interface.decodeFunctionResult(method, r.returnData);
    return decoded.length === 1 ? decoded[0] : decoded;
  });
}
function calibrate(session, id, deadline, now, received, duration2, active, processing) {
  if (session.deployment.archive || !deadline) {
    clock2 = null;
    return;
  }
  let sample = received + (deadline - now) * 1e3, end = clock2?.session === session && clock2.deadline === deadline && Math.abs(clock2.end - sample) < 1800 ? clock2.end + Math.min(0, Math.max(-80, (sample - clock2.end) * 0.15)) : sample;
  clock2 = { session, id: Number(id), deadline, end, duration: duration2 * 1e3, active, processing };
}
function drawClock() {
  if (!clock2 || !state || stale || clock2.session !== chain) {
    $("lockLine").hidden = !0, document.body.classList.remove("settling"), stale && set("roundStatus", "Reconnecting"), document.body.classList.remove("closing"), set("timer", "--:--"), $("timeArc").style.strokeDashoffset = 100;
    return;
  }
  let { left, seconds, status } = phase(clock2, performance.now());
  set("timer", number(Math.floor(seconds / 60)) + ":" + number(seconds % 60)), set("roundLabel", "Round " + clock2.id), set("roundStatus", state.settlement?.status || status);
  let waiting = left === 0;
  if ($("lockLine").hidden === waiting && ($("lockLine").hidden = !waiting, document.body.classList.toggle("settling", waiting)), waiting && set("lockText", state.settlement?.label || (clock2.active ? "Checking round status" : "Checking next window")), document.body.classList.toggle("closing", seconds > 0 && seconds <= 5), $("timeArc").style.strokeDashoffset = 100 - 100 * Math.min(1, left / clock2.duration), waiting) {
    state.account && ($("deploy").disabled = !0);
    let key = clock2.session.deployment.mine + "/" + clock2.id;
    boundary !== key && (boundary = key, queueMicrotask(poll));
  }
}
function animateClock() {
  !document.hidden && route === "mine" && clock2 && !stale && $("lockLine").hidden && drawClock(), !document.hidden && route === "prize" && paintDraw(), requestAnimationFrame(animateClock);
}
function markFailure() {
  failures++, (failures >= 3 || lastGood && performance.now() - lastGood > 12e3) && (stale = !0, banner("Reconnecting to Ink \xB7 Transactions paused until synced"), render());
}
async function poll() {
  if (!(document.hidden || busy || connecting)) {
    if (!chain) return boot();
    try {
      await refreshChain();
    } catch {
      markFailure();
    }
  }
}
function chainIdHex(chainId) {
  return `0x${BigInt(chainId).toString(16)}`;
}
async function connectInjected(deployment3, injected, expectedAddress) {
  if (assertPlayableDeployment(deployment3), !injected) throw new Error("No injected wallet");
  let ethers = window.ethers, abi = mineABI, provider = new ethers.BrowserProvider(injected);
  expectedAddress || await provider.send("eth_requestAccounts", []);
  let expected = BigInt(deployment3.chainId);
  if ((await provider.getNetwork()).chainId !== expected) {
    let hexId = chainIdHex(expected);
    try {
      await injected.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: hexId }]
      });
    } catch (err) {
      if (expected === 57073n && Number(err.code) === 4902)
        await injected.request({
          method: "wallet_addEthereumChain",
          params: [
            {
              chainId: hexId,
              chainName: deployment3.chainName,
              nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
              rpcUrls: [deployment3.rpcUrl],
              blockExplorerUrls: deployment3.explorer ? [deployment3.explorer] : []
            }
          ]
        });
      else
        throw new Error(`Switch the wallet to chain ${deployment3.chainId}`);
    }
  }
  if (provider = new ethers.BrowserProvider(guardedWallet(injected)), (await provider.getNetwork()).chainId !== expected)
    throw new Error("Wallet network does not match deployment");
  await checkRuntime(provider);
  let signer = await provider.getSigner(expectedAddress);
  if (expectedAddress && (await signer.getAddress()).toLowerCase() !== expectedAddress.toLowerCase())
    throw Error("Email wallet address changed");
  let mine = new ethers.Contract(deployment3.mine, abi, signer);
  expected === LOCAL_CHAIN_ID && (deployment3.autoMiner = await mine.autoMiner());
  let vault = new ethers.Contract(
    deployment3.vault,
    ["function quotronBalance() view returns (uint256)"],
    provider
  ), usdc2 = new ethers.Contract(deployment3.usdc, USDC_ABI, signer), gem = new ethers.Contract(deployment3.gameToken, GEM_ABI, signer);
  return {
    ethers,
    provider,
    wallet: signer,
    mine,
    vault,
    usdc: usdc2,
    gem,
    deployment: deployment3,
    kind: "wallet",
    account: await signer.getAddress()
  };
}
var BURN_ABI = [
  "function mine() view returns(address)",
  "function gameToken() view returns(address)",
  "function usdc() view returns(address)",
  "function useBurnSink() view returns(bool)",
  "function burnedOf(address) view returns(uint256)",
  "function earned(address) view returns(uint256)",
  "function totalBurned() view returns(uint256)",
  "function totalFundedUsdc() view returns(uint256)",
  "function burn(uint256)",
  "function claim()"
];
async function attachBurnPool(session) {
  if (session.hasBurn != null) return;
  let { deployment: d, mine, wallet, provider } = session;
  if (d.version !== 4 && d.version !== 5 && BigInt(d.chainId) !== LOCAL_CHAIN_ID) {
    session.hasBurn = !1;
    return;
  }
  let [address] = await batch(session, [[mine, "burnPool"]]), pool = new E.Contract(address, BURN_ABI, wallet || provider), [owner, gem, usd, sink] = await batch(
    session,
    ["mine", "gameToken", "usdc", "useBurnSink"].map((method) => [pool, method])
  );
  if (owner !== E.getAddress(d.mine) || gem !== E.getAddress(d.gameToken) || usd !== E.getAddress(d.usdc) || d.burnPool && E.getAddress(d.burnPool) !== address || d.useBurnSink != null && d.useBurnSink !== sink)
    throw Error("Wrong Burn pool for this season");
  session.burnPool = pool, session.hasBurn = !0;
}
function refreshRates(session, s) {
  if ($("poolRates").hidden = $("refineApr").hidden = !session.hasBurn, !session.hasBurn || session.readingRates || Date.now() < (session.rateNext ?? 0)) return;
  let paint = (result) => {
    if (session === chain)
      for (let kind of ["stake", "burn", "refine"]) renderApr($(kind + "Apr"), kind, result);
  };
  session.rateNext || paint(null), session.readingRates = !0;
  let d = session.deployment;
  publicRead(d, (rpc) => loadApr({
    ethers: E,
    rpc,
    mine: session.mine,
    pool: session.burnPool,
    chainId: d.chainId,
    gemRate: s.gemRate
  })).then((result) => {
    session.rateNext = Date.now() + (s.gemRate ? 18e5 : 3e4), paint(result);
  }).catch(() => {
    session.rateNext = Date.now() + 3e4, paint(!1);
  }).finally(() => {
    session.readingRates = !1;
  });
}
function renderGemClaim(quote) {
  let combined = !!(quote && !quote.split);
  $("refinedRow").hidden = combined, set("unrefinedLabel", combined ? "Pending GEM" : "Unrefined GEM");
  for (let [id, amount] of [
    ["unrefined", quote?.split?.unrefined ?? quote?.gross],
    ["refined", quote?.split?.refined],
    ["gemClaimFee", quote?.fee],
    ["gemClaimNet", quote?.net]
  ]) {
    let exact = amount == null ? "" : E.formatEther(amount);
    set(id, exact ? label(exact, 6) : "\u2014"), $(id).title = exact;
  }
  set("gemClaimNote", quote?.note || "Connect a wallet to preview your GEM claim.");
}
function loadLegacyBreakdown(session, account, gross) {
  if (session.readingSplit || gross === 0n) return;
  session.readingSplit = !0;
  let d = session.deployment;
  legacyRefineSplit({ ethers: E, provider: readRPC(d), mine: d.mine, account, gross, fromBlock: d.deployedAtBlock ?? null }).then((split2) => {
    !split2 || chain !== session || state?.account !== account || state.gemQuote?.gross !== gross || (session.split = { account, gross, value: split2 }, state.gemQuote = gemQuote(gross, null, 5, split2), renderGemClaim(state.gemQuote));
  }).catch(() => {
  }).finally(() => {
    session.readingSplit = !1;
  });
}
async function refreshChain() {
  if (!chain || busy || refreshInFlight) return;
  refreshInFlight = !0;
  let session = chain, version = connectionVersion;
  try {
    let { ethers, wallet, mine, vault, deployment: d } = session, account = session.account || wallet?.address || E.ZeroAddress;
    session.account = account;
    let hasWallet = session.kind !== "reader", registry = !1;
    BigInt(d.chainId) === LOCAL_CHAIN_ID && (d.version = 5);
    let v5 = d.version === 5;
    session.height ??= new E.Contract(MULTICALL2, ["function getBlockNumber() view returns(uint256)"]);
    let started = performance.now(), [
      roundId,
      roundOpen,
      rewardPool,
      motherlode,
      motherlodeHkt,
      jackpotOpen,
      lastWinner,
      roundBlocks,
      upkeep,
      vaultBal,
      poolRaw,
      emission,
      rate,
      epoch,
      drawCloseRaw,
      timeout,
      ...remainingCalls
    ] = await batch(session, [
      ...[
        "roundId",
        "roundOpen",
        "rewardPool",
        "motherlodePot",
        "motherlodeHktPot",
        "jackpotDrawOpen",
        "lastJackpotWinner",
        "roundBlocks",
        "upkeep"
      ].map((method) => [mine, method]),
      [vault, "quotronBalance"],
      ...[
        "totalStaked",
        "currentRoundEmission",
        "currentEmissionRate",
        "jackpotFillEpoch",
        "drawClosesAt",
        "revealTimeout"
      ].map((method) => [mine, method]),
      ...v5 ? [[mine, "paused"], [mine, "powerBoostRemaining"]] : [],
      ...d.legacy ? [] : [[mine, "currentWindow"]],
      [mine, "purchasesPaused"],
      [mine, "endBlock"],
      [session.height, "getBlockNumber"],
      ...v5 ? [[mine, "refunding"]] : [],
      ...registry ? [[registry, "season"]] : []
    ]), [paused, boost] = v5 ? remainingCalls.splice(0, 2) : [!1, 0n], windowData = d.legacy ? null : remainingCalls.shift(), [purchasesPaused, endBlock, block] = remainingCalls.splice(0, 3), refunding = v5 && remainingCalls.shift(), [season] = remainingCalls, received = (started + performance.now()) / 2;
    if (chain !== session || version !== connectionVersion || busy) return;
    if (registry && !d.archive && Number(season) !== d.season) {
      location.replace("./");
      return;
    }
    let [nowRaw, mineBeacon, drawBeacon, processing, buys, allocating] = upkeep, now = Number(nowRaw);
    if (session.lastTimestamp != null && (now < session.lastTimestamp || now === session.lastTimestamp && performance.now() - lastGood > 12e3))
      throw Error("Stale Ink block");
    let [displayId, closesAt, played] = windowData || [roundId, 0n, roundId], latest = Number(played) - (roundOpen ? 1 : 0), showBoard = roundOpen || d.archive && roundId > 0n, showResult = !roundOpen && roundId > 0n;
    await attachBurnPool(session);
    let calls = [[mine, "epochTotalWeight", epoch], [mine, "drawVoided", epoch - 1n]];
    if (showBoard && calls.push(...["getTileTotals", "getTileMinerCounts", "roundMinerCount", "roundDeployed"].map((method) => [mine, method, roundId])), showResult && calls.push(...["roundSettled", "winningTileOf", "motherlodeHitOf"].map((method) => [mine, method, roundId])), hasWallet && (calls.push(
      ...[
        "usdcClaimable",
        "unrefinedOf",
        "hktClaimable",
        "stakedOf",
        "stakingRewardOf",
        "availablePower",
        "streakOf"
      ].map((method) => [mine, method, account]),
      [mine, "ticketWeight", epoch, account],
      [session.gem, "balanceOf", account],
      [session.usdc, "balanceOf", account]
    ), showBoard && calls.push([mine, "getMinerTileDeploys", roundId, account], [mine, "minerRoundDeploy", roundId, account])), hasWallet && d.autoMiner && (session.auto ??= new E.Contract(d.autoMiner, AUTO_ABI, wallet), calls.push([session.auto, "plan", account])), session.hasBurn) {
      let pool = session.burnPool;
      calls.push([mine, "totalStakingFundedUsdc"], [pool, "totalFundedUsdc"], [pool, "totalBurned"]), hasWallet && calls.push([pool, "burnedOf", account], [pool, "earned", account]);
    }
    hasWallet && (session.basis ??= new E.Contract(d.mine, ["function unrefinedPrincipal(address) view returns(uint256)"], session.provider), calls.push([session.basis, "unrefinedPrincipal", account]));
    let values = await batch(session, calls), principal = hasWallet ? values.pop() : null;
    if (hasWallet && principal == null) throw Error("Unable to verify Unrefined GEM");
    let burnYield = session.hasBurn && hasWallet ? usdc(values.pop()) : "0", burned = session.hasBurn && hasWallet ? values.pop() : 0n, poolBurned = session.hasBurn ? values.pop() : 0n, burnFunds = session.hasBurn ? values.pop() : 0n, stakeFunds = session.hasBurn ? values.pop() : 0n, plan = session.auto ? values.pop() : null, [totalWeight, drawRefunded] = values.splice(0, 2), [gemRate, hktRate] = Date.now() - marketAt < 9e4 ? spotRates : [0n, 0n], [totals, counts, players = 0n, volume = 0n] = showBoard ? values.splice(0, 4) : [], [settled, winning, motherHit] = showResult ? values.splice(0, 3) : [], [
      usdcClaim = 0n,
      unrefined = 0n,
      hktClaim = 0n,
      stakedBal = 0n,
      stakeYield = 0n,
      power = 0n,
      streak = 0n,
      weight = 0n,
      gemBal = 0n,
      balance = 0n
    ] = values.splice(0, 10), used = !hasWallet || !d.mock || values.shift(), [own, personal = 0n] = values, amounts = (vs) => vs ? vs.map((v) => Number(usdc(v))) : Array(25).fill(0), tiles = amounts(totals), miners = counts ? counts.map(Number) : Array(25).fill(0), mineAmt = amounts(own), jackpotBal = Number(ethers.formatEther(vaultBal)), awaiting = roundOpen && (now >= Number(closesAt) || block >= endBlock);
    if (chain !== session || version !== connectionVersion || busy) return;
    now !== session.lastTimestamp && (lastGood = performance.now()), session.lastTimestamp = now, failures = 0, stale = !1, calibrate(session, displayId, Number(closesAt), now, received, Number(roundBlocks), roundOpen, processing), clock2 && awaiting && (clock2.end = received);
    let status = d.archive ? "Archive" : paused && !roundOpen ? "Paused" : awaiting ? "Confirming" : "Open", previous = state;
    (session.split?.gross !== unrefined || session.split?.account !== account) && (session.split = null);
    let liveV5 = !1;
    state = {
      paused,
      purchasesPaused,
      boost,
      v5,
      awaiting,
      buys,
      allocating,
      lastVoid: showResult && !settled,
      rawGem: motherlode,
      rawHkt: motherlodeHkt,
      rawDraw: vaultBal,
      gemRate,
      hktRate,
      drawRefunded,
      drawEnd: previous?.drawClose === Number(drawCloseRaw) && Math.abs(previous.drawEnd - received - (Number(drawCloseRaw) - now) * 1e3) < 1800 ? previous.drawEnd : received + (Number(drawCloseRaw) - now) * 1e3,
      mode: "Ink mainnet",
      roundId: displayId ? displayId.toString() : "\u2014",
      plan,
      status,
      active: roundOpen,
      archive: d.archive,
      lastPlayed: Number(roundId),
      operator: hasWallet && account.toLowerCase() === d.admin.toLowerCase(),
      resetReady: !roundOpen && !jackpotOpen && !processing && !buys && !allocating,
      winningIndex: d.archive && settled ? Number(winning) : -1,
      tiles,
      miners,
      mine: mineAmt,
      usdcClaim: ethers.formatUnits(usdcClaim, USDC_DECIMALS),
      gemQuote: gemQuote(unrefined, principal, liveV5 ? 5 : 0, session.split?.value),
      hktClaim: ethers.formatEther(hktClaim),
      gemBal: ethers.formatEther(gemBal),
      stakedBal: ethers.formatEther(stakedBal),
      stakeYield: ethers.formatUnits(stakeYield, USDC_DECIMALS),
      rewardPool: ethers.formatEther(rewardPool),
      motherlode: ethers.formatEther(motherlode),
      motherlodeHkt: ethers.formatEther(motherlodeHkt),
      motherlodeHit: settled ? motherHit ? "Hit" : "Miss" : showResult ? "Refunded" : state?.motherlodeHit || "\u2014",
      jackpotBal,
      jackpotOpen,
      jackpotWinner: lastWinner === ethers.ZeroAddress ? "" : lastWinner,
      account: session.kind === "reader" ? null : account,
      weight,
      totalWeight,
      balance,
      poolRaw,
      poolBurned,
      burned,
      burnYield,
      burnFunds,
      stakeFunds,
      hasBurn: session.hasBurn,
      players,
      stakedRaw: stakedBal,
      processing,
      refunding,
      emission: E.formatEther(emission[0]),
      rate: E.formatEther(rate),
      volume: usdc(volume),
      personal: usdc(personal),
      latest,
      canDeploy: !paused && !d.archive && !awaiting && !processing,
      power,
      streak,
      epoch,
      mineBeacon,
      drawBeacon,
      now,
      timeout: Number(timeout),
      drawClose: Number(drawCloseRaw),
      locked: jackpotOpen && now >= Number(drawCloseRaw)
    }, state.settlement = roundSettlement(state, mineBeacon ? beaconTime(mineBeacon) : null), state.settlement && (state.status = state.settlement.status), entryEpoch !== epoch && ($("powerAmt").value = "", entryEpoch = epoch), $("chainBanner").hidden = !0, render(), hasWallet && liveV5 && !session.split && loadLegacyBreakdown(session, account, unrefined), refreshRates(session, state), (route === "mine" || route === "prize") && loadRoll(session, latest), updateHistory(), updateRecent(), settlementChange(previous, state, session).catch(() => {
    });
  } finally {
    refreshInFlight = !1;
  }
}
var entryEpoch;
function powerAmount() {
  let value = $("powerAmt").value.trim();
  return /^(?:\d+(?:\.\d{0,6})?|\.\d{1,6})$/.test(value) ? E.parseUnits(value, 6) : 0n;
}
$("powerAmt").oninput = render;
document.querySelectorAll("#maxPower, [data-power]").forEach((b) => {
  b.onclick = () => {
    $("powerAmt").value = usdc(state.power * BigInt(b.dataset.power || 100) / 100n), render();
  };
});
async function transact(make, message) {
  if (busy) return;
  if (!state?.account) return connect();
  let session = chain;
  busy = !0, render();
  try {
    await (await make(session, state)).wait(), session === chain && (route === "prize" && ($("powerAmt").value = ""), toast(message));
  } catch (err) {
    toast(err.shortMessage || err.message);
  } finally {
    busy = !1, render(), await refreshChain().catch(markFailure);
  }
}
$("enterDraw").onclick = () => transact(({ mine }, s) => mine.enterDraw(s.epoch, powerAmount()), "Power entered");
function submitProof(prize) {
  return transact(async (session, s) => {
    let m = session.mine;
    if (!prize && s.processing) return m.processSettlement();
    let beacon = prize ? s.drawBeacon : s.mineBeacon;
    if (s.now > beaconTime(beacon) + s.timeout) return prize ? m.voidJackpotDraw() : m.voidRound();
    let proof = await fetchProof(beacon);
    if (session !== chain) throw Error("Wallet changed");
    return prize ? m.resolveJackpot(proof) : m.resolve(proof);
  }, "Settlement transaction confirmed");
}
$("resolveRound").onclick = () => submitProof(!1);
$("resolveDraw").onclick = () => submitProof(!0);
async function deploy() {
  if (!chain) return toast("Connect a wallet first");
  let per = amtInput.value.trim();
  if (selected.size === 0) return toast("Pick at least one tile");
  if (!perTile()) return toast("Enter USDC per tile");
  if (perTile() < BigInt("10000")) return toast("Minimum 0.01 USDC per tile");
  busy = !0, render();
  try {
    let session = chain, expected = BigInt(state.roundId);
    if (!state.canDeploy || stale || !clock2 || clock2.end <= performance.now()) throw Error("Wait for the new round");
    let tiles = [...selected].sort((a, b) => a - b), periods = planRounds(), automatic = autoMode, unit = chain.ethers.parseUnits(per, USDC_DECIMALS), value = unit * BigInt(tiles.length) * BigInt(periods);
    if (!periods || value > state.balance || automatic && (!session.auto || state.plan?.remaining))
      throw Error("Review your budget and active plan");
    let spender = automatic ? session.auto.target : session.deployment.mine, account = chain.account || chain.wallet.address || await chain.wallet.getAddress(), allowance = await session.usdc.allowance(account, spender);
    if (chain !== session) throw Error("Wallet changed");
    if (allowance !== value && await (await session.usdc.approve(spender, value)).wait(), session !== chain || !clock2 || clock2.end <= performance.now() || expected !== BigInt(state.roundId))
      throw Error("Round changed. Check the board before deploying again.");
    await (automatic ? await session.auto.start(expected, tiles, unit, periods) : await session.mine.deployForRound(expected, tiles, value)).wait(), session === chain && (selected.clear(), autoMode = !1, toast(automatic ? "AutoMiner started \xB7 First round entered" : "Deployed"));
  } catch (err) {
    toast(err.shortMessage || err.message);
  } finally {
    busy = !1, render(), await refreshChain().catch(markFailure);
  }
}
let claimKind = "all";
const CLAIM_ORDER = ["usdc", "gem", "hkt"];
const CLAIM_METHOD = {usdc: "claimUsdc", gem: "claimTokens", hkt: "claimHkt"};
const CLAIM_NAME = {usdc: "USDC", gem: "GEM", hkt: "HKT"};
function claimKinds(kind = "all") {
  if (kind === "all") return CLAIM_ORDER.slice();
  if (CLAIM_METHOD[kind]) return [kind];
  throw Error("Unknown reward");
}
function claimMethods(kind, amounts) {
  return claimKinds(kind)
    .filter((name) => (amounts?.[name] ?? 0n) > 0n)
    .map((name) => CLAIM_METHOD[name]);
}
function claimButtonLabel(kind = "all") {
  if (kind === "all") return "Claim rewards";
  if (CLAIM_NAME[kind]) return "Claim " + CLAIM_NAME[kind];
  throw Error("Unknown reward");
}
function claimHasBalance(kind, s) {
  if (!s) return false;
  if (kind === "usdc") return Number(s.usdcClaim) > 0;
  if (kind === "hkt") return Number(s.hktClaim) > 0;
  if (kind === "gem") return Number(s.gemQuote?.gross) > 0;
  return ["usdc", "gem", "hkt"].some((name) => claimHasBalance(name, s));
}
function claimReady(kind, s, logged, pending) {
  if (pending || !logged || !s) return false;
  if ((kind === "all" || kind === "gem") && s.processing) return false;
  return claimHasBalance(kind, s);
}
function paintClaim(s, logged, pending) {
  for (const button of document.querySelectorAll("#claimKind [data-claim]")) {
    button.setAttribute("aria-pressed", String(button.dataset.claim === claimKind));
    button.disabled = pending;
  }
  set("claim", pending ? "Please wait…" : claimButtonLabel(claimKind));
  $("claim").disabled = !claimReady(claimKind, s, logged, pending);
}
async function claimRewards() {
  if (!chain) return toast("Connect a wallet first");
  const kind = claimKind;
  busy = true;
  render();
  try {
    const account = chain.account;
    const reads = {
      usdc: () => chain.mine.usdcClaimable(account),
      gem: () => chain.mine.unrefinedOf(account),
      hkt: () => chain.mine.hktClaimable(account),
    };
    const amounts = {usdc: 0n, gem: 0n, hkt: 0n};
    await Promise.all(claimKinds(kind).map(async (name) => {
      amounts[name] = await reads[name]();
    }));
    const methods = claimMethods(kind, amounts);
    let claimed = 0;
    for (const method of methods) {
      await (await chain.mine[method]()).wait();
      claimed += 1;
    }
    toast(claimed ? (kind === "all" ? "Claimed" : claimButtonLabel(kind).replace("Claim ", "") + " claimed") : "Nothing to claim");
  } catch (err) {
    toast(err.shortMessage || err.message);
  } finally {
    busy = false;
    render();
    await refreshChain().catch(markFailure);
  }
}
$("plus").onclick = () => {
  for (let i = 0; i < 25; i++)
    if (!selected.has(i)) {
      selected.add(i);
      break;
    }
  render();
};
$("minus").onclick = () => {
  let ids = [...selected].sort((a, b) => b - a);
  ids.length && selected.delete(ids[0]), render();
};
async function ensureGemApproval(session, amount, spender = session.deployment.mine) {
  if (await session.gem.allowance(session.account, spender) !== amount) {
    if (chain !== session) throw Error("Wallet changed");
    await (await session.gem.approve(spender, amount)).wait();
  }
  if (session !== chain || stale) throw Error("Reconnect and review your position");
}
function stakeAmount() {
  let value = stakeAmtInput.value.trim();
  if (!/^(?:\d+\.?\d*|\.\d+)$/.test(value) || value.length > 42) return 0n;
  try {
    return E.parseEther(value);
  } catch {
    return 0n;
  }
}
function paintStake() {
  let s = state, amount = stakeAmount(), pending = busy || connecting || stale, insufficient = s?.account && amount > E.parseEther(s.gemBal);
  $("flexMode").disabled = $("burnMode").disabled = busy, $("flexMode").setAttribute("aria-pressed", String(!burnMode)), $("burnMode").setAttribute("aria-pressed", String(burnMode)), $("flexActions").hidden = $("unstakeAll").hidden = burnMode, $("reviewBurn").hidden = !burnMode, $("stakeAmt").setAttribute("aria-invalid", String(!!stakeAmtInput.value && !amount)), $("stakeBtn").disabled = pending || !!s?.paused || !!s?.archive || !!(s?.account && (!amount || insufficient)), $("unstakeBtn").disabled = pending || !s?.account || !amount || amount > s.stakedRaw, $("reviewBurn").disabled = pending || !!s?.paused || !s?.hasBurn || !!s.archive || !!(s.account && (!amount || insufficient)), set("reviewBurn", s?.paused ? "Paused" : !s?.hasBurn || s.archive ? "Burn unavailable" : s.account ? "Review burn" : "Connect wallet");
  let position = burnMode ? s?.burned : s?.stakedRaw, pool = burnMode ? s?.poolBurned : s?.poolRaw, earned = burnMode ? s?.burnYield : s?.stakeYield, funded = burnMode ? s?.burnFunds : s?.stakeFunds, name = burnMode ? "Burn" : "Stake", available = !!s && (!burnMode || s.hasBurn), logged = available && !!s.account;
  set("stakeTerms", burnMode ? "Burn GEM permanently to share 4% of losing tile deposits. Burned GEM cannot be recovered." : "Withdraw GEM anytime. Stakers share 0.5% of losing tile deposits."), set("positionLabel", burnMode ? "Your burn total after" : "Your stake after"), set("nextPosition", logged && amount && !insufficient ? label(E.formatEther(position + amount), 6) + " GEM" : "\u2014"), set("yieldHeading", name + " rewards"), set("stakeYield", (logged ? label(earned, 6) : "\u2014") + " USDC"), set("claimYield", "Claim " + name + " USDC"), $("claimYield").disabled = pending || !logged || Number(earned) <= 0, set("poolCut", burnMode ? "4%" : "0.5%"), $("poolCutRow").hidden = !available, set("poolLabel", burnMode ? "Total burned by players" : "Total staked"), set("poolStake", available ? label(E.formatEther(pool)) + " GEM" : "\u2014"), $("poolFundsRow").hidden = !s?.hasBurn, set("poolFunds", s?.hasBurn ? label(usdc(funded), 6) : "\u2014"), set("stakeShare", logged ? share(position, pool) : "\u2014"), $("poolShareFill").style.width = (logged && pool ? Number(position * 10000n / pool) / 100 : 0) + "%", set("yieldNote", s?.hasBurn === !1 ? "This archive supports ordinary staking only." : "Pool fees come from losing tiles. USDC streams over 24 hours. APR uses the past 24 hours or available history, updated every 30 min."), $("afterStake").hidden = !s?.account || !amount || insufficient || !!s.archive || burnMode && !s.hasBurn, $("afterStake").hidden || ($("afterStake").firstElementChild.textContent = burnMode ? "Share after burn" : "Share after stake", set("postShare", share(position + amount, pool + amount)));
  let hint = burnMode && s?.archive ? "This season is archived. You can still claim rewards." : burnMode && !s?.hasBurn ? "Waiting for the Burn pool." : !amount && stakeAmtInput.value ? "Enter a positive GEM amount with up to 18 decimals." : insufficient && (burnMode || amount > s.stakedRaw) ? "Not enough GEM in your wallet." : "";
  $("stakeHint").hidden = !hint, set("stakeHint", hint);
}
function pickStakeMode(burn) {
  busy || burnMode === burn || (burnMode = burn, document.querySelector('[data-page="stake"]').classList.toggle("burning", burn), burn && (stakeAmtInput.value = ""), !burn && !stakeAmtInput.value && (stakeAmtInput.value = "1"), paintStake());
}
$("burnMode").onclick = () => pickStakeMode(!0);
$("flexMode").onclick = () => pickStakeMode(!1);
stakeAmtInput.addEventListener("input", paintStake);
$("burnAck").onchange = () => {
  $("burnConfirm").disabled = !$("burnAck").checked;
};
$("reviewBurn").onclick = () => {
  if (state?.paused || !state?.hasBurn || !burnMode || stale || busy || state.archive) return;
  if (!state.account) return connect();
  let session = chain, amount = stakeAmount(), account = state.account;
  if (!amount || amount > E.parseEther(state.gemBal)) return;
  let dialog = $("burnDialog");
  dialog.returnValue = "", $("burnAck").checked = !1, $("burnConfirm").disabled = !0;
  let action = session.deployment.useBurnSink ? "Send to 0x000000000000000000000000000000000000dEaD" : "Burn";
  set("burnSummary", action + " \xB7 " + E.formatEther(amount) + " GEM on " + state.mode + " \xB7 " + shortAddr(account) + "?"), dialog.onclose = () => {
    dialog.returnValue !== "burn" || !$("burnAck").checked || session !== chain || !burnMode || !state?.hasBurn || state.paused || state.account !== account || stakeAmount() !== amount || route !== "stake" || stale || busy || state.archive || transact(async (active) => {
      if (await ensureGemApproval(active, amount, active.burnPool.target), active !== session || state?.paused || state?.account !== account || route !== "stake") throw Error("Review your position again");
      let tx = await active.burnPool.burn(amount);
      return stakeAmtInput.value = "", tx;
    }, "GEM burned \xB7 Burn share updated");
  }, dialog.showModal();
};
async function stakeGem() {
  if (!chain) return toast("Connect a wallet first");
  if (!busy) {
    busy = !0, render();
    try {
      let raw = stakeAmtInput.value.trim(), amount = chain.ethers.parseEther(raw || "0");
      if (amount <= 0n) throw new Error("Enter GEM to stake");
      let session = chain;
      await ensureGemApproval(session, amount), await (await session.mine.stake(amount)).wait(), toast("Staked");
    } catch (err) {
      toast(err.shortMessage || err.message);
    } finally {
      busy = !1, render(), await refreshChain().catch(markFailure);
    }
  }
}
async function unstakeGem() {
  if (!chain) return toast("Connect a wallet first");
  if (!busy) {
    busy = !0, render();
    try {
      let raw = stakeAmtInput.value.trim(), amount = chain.ethers.parseEther(raw || "0");
      if (amount <= 0n) throw new Error("Enter GEM to unstake");
      await (await chain.mine.unstake(amount)).wait(), toast("Unstaked");
    } catch (err) {
      toast(err.shortMessage || err.message);
    } finally {
      busy = !1, render(), await refreshChain().catch(markFailure);
    }
  }
}
function claimYield() {
  let burn = burnMode;
  if (!($("claimYield").disabled || burn && !chain?.burnPool))
    return transact(
      (session) => burn ? session.burnPool.claim() : session.mine.claimStakingRewards(),
      (burn ? "Burn" : "Stake") + " USDC claimed"
    );
}
$("all").onclick = () => {
  if (selected.size === 25) selected.clear();
  else for (let i = 0; i < 25; i++) selected.add(i);
  render();
};
$("clear").onclick = () => {
  selected.clear(), render();
};
$("random").onclick = () => {
  let count = selected.size && selected.size < 25 ? selected.size : 5, pool = Array.from({ length: 25 }, (_, i) => i);
  for (selected.clear(); selected.size < count; ) selected.add(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
  render();
};
$("random").title = "Shuffle your selection, or pick five tiles";
$("amtMax").onclick = () => {
  amtInput.value = usdc(state.balance / BigInt(selected.size || 1) / BigInt(planRounds() || 1)), render();
};
$("stakeAmtMax").onclick = () => {
  stakeAmtInput.value = state.gemBal, paintStake();
};
$("unstakeAll").onclick = () => {
  stakeAmtInput.value = state.stakedBal, unstakeGem();
};
for (let b of document.querySelectorAll("[data-amount]"))
  b.onclick = () => {
    amtInput.value = b.dataset.amount, render();
  };
$("deploy").onclick = () => state?.account ? autoMode ? reviewAuto() : deploy() : connect();
$("claim").onclick = claimRewards;
for (const button of document.querySelectorAll("#claimKind [data-claim]"))
  button.onclick = () => {
    claimKind = button.dataset.claim;
    render();
  };
$("stakeBtn").onclick = () => state?.account ? stakeGem() : connect();
$("unstakeBtn").onclick = unstakeGem;
$("claimYield").onclick = claimYield;
amtInput.addEventListener("input", render);
$("connectBtn").onclick = connect;
function banner(message) {
  set("chainBanner", message), $("chainBanner").hidden = !message;
}
var picker = walletPicker($("walletDialog"));
function resetSession() {
  picker.clear();
  for (let id of ["maintDialog", "topDialog", "autoDialog"]) $(id)?.open && $(id).close("cancel");
  reelVersion++, clearRoll(), set("rollRound", ""), set("rollSource", "Quicknet \xB7 000 wins"), $("playRoll").disabled = !0, $("burnDialog").open && $("burnDialog").close("cancel"), revealVersion++, dismissReveal(), connectionVersion++, chain = null, state = null, selected.clear(), $("powerAmt").value = "", lastResult = void 0, historyKey = "", recentKey = "", roundCache.clear(), set("wins", "\u2014"), render(), updateHistory();
}
async function connect() {
  if (connecting || busy) return;
  connecting = !0, render();
  let pendingEmail;
  try {
    {
      let choice = await picker.pick(chain?.kind === "wallet" ? chain.account : state?.account, deployment2);
      if (!choice) return;
      if (choice.disconnect) {
        try {
          await picker.disconnect();
        } finally {
          resetSession();
        }
        return;
      }
      pendingEmail = choice.bridge;
      let config = await chooseSeason(await loadDeployment());
      if (!config?.mine || config.ready === !1) throw new Error("No deployment is available yet.");
      if (choice.email && config.chainId !== 57073) throw Error("Email wallet network mismatch");
      let next = await connectInjected(config, choice.provider, choice.address);
      if (picker.hasEmail())
        try {
          await picker.disconnect();
        } finally {
          resetSession();
        }
      chain = next, picker.watch(choice, walletChanged), pendingEmail = null;
    }
    connectionVersion++, state = null, roundCache.clear(), historyKey = recentKey = "", await refreshChain();
  } catch (e) {
    pendingEmail && await pendingEmail.disconnect().catch(() => {
    }), toast(e.shortMessage || e.message);
  } finally {
    connecting = !1, render(), chain || boot();
  }
}
function walletChanged() {
  chain?.kind === "wallet" && (picker.hasEmail() && picker.disconnect().catch(() => toast("Check your email session before reconnecting.")), resetSession(), banner("Wallet changed. Reconnect to see your balances."), boot());
}
var historyKey = "", recentKey = "", route = "mine", arg = "", roundCache = /* @__PURE__ */ new Map(), historyColumns = ["Round", "Winner", "Deployed", "HKT Earned", "GEM Mined", "Miners", "Time"], ledgerNumber = (value) => value == null ? "\u2014" : label(E.formatEther(value), 6), ledgerTime = (row) => relativeTime(row.time);
installRelativeTimes();
function historyTable(rows) {
  return '<div class="box ledger"><div class="history-row headings">' + historyColumns.map((title, i) => "<span>" + ([2, 3, 4].includes(i) ? '<img src="./assets/' + ["usdc.svg", "hkt-icon.png", "gem-icon.png"][i - 2] + '" alt=""/>' : "") + title + "</span>").join("") + "</div>" + rows.map((r) => {
    let data = [
      "#" + r.id,
      r.voided ? "Refunded" : "#" + number(r.tile + 1) + (r.hit ? " \u2605" : ""),
      label(r.volume),
      r.budget && !r.allocated ? "Pending" : ledgerNumber(r.hkt),
      ledgerNumber(r.gem),
      r.players,
      ledgerTime(r)
    ];
    return '<a class="history-row" href="#explore/' + r.id + '">' + data.map((value, i) => '<span data-key="' + historyColumns[i] + '"><b>' + value + "</b></span>").join("") + "</a>";
  }).join("") + "</div>";
}
async function fillLedger(session, rows) {
  if (!rows.length) return;
  let read = (rpc) => enrichRows(rpc, session.mine, rows, beaconTime);
  try {
    Number(session.deployment.chainId) === 31337 ? await read(session.provider) : await publicRead(session.deployment, read);
  } catch {
  }
}
var ledgerRetry;
function retryLedger(rows, key) {
  clearTimeout(ledgerRetry), rows.some((row) => row.hkt == null || !row.time) && (ledgerRetry = setTimeout(() => {
    route !== "explore" || historyKey !== key || document.hidden || (historyKey = "", updateHistory());
  }, 15e3));
}
async function readRows(session, ids) {
  let missing = ids.filter((id) => !roundCache.has(id) || roundCache.get(id).budget && !roundCache.get(id).allocated), methods = ["roundSettled", "roundVoided", "roundMinerCount", "roundDeployed", "winningTileOf", "motherlodeHitOf", "roundBeacon", "roundHktUsdc", "roundHktAllocated"], data = await batch(session, missing.flatMap((id) => methods.map((method) => [session.mine, method, id])));
  if (session !== chain) return [];
  for (let id of missing) {
    let [settled, voided, players, amount, tile, hit, beacon, budget, allocated] = data.splice(0, methods.length);
    if (!settled && !voided) throw Error("Round not final");
    roundCache.size >= 100 && roundCache.delete(roundCache.keys().next().value), roundCache.set(id, {
      id,
      voided,
      players,
      volume: usdc(amount),
      tile: voided ? null : Number(tile),
      hit,
      beacon,
      budget,
      allocated,
      occupied: allocated || budget > 0n,
      ...voided ? { hkt: 0n, gem: 0n } : {}
    });
  }
  return ids.map((id) => roundCache.get(id));
}
async function readRound(session, id) {
  return (await readRows(session, [id]))[0];
}
async function rounds(session, end, limit) {
  let positions = Array.from({ length: Math.min(end, limit) }, (_, i) => end - i), ids = session.deployment.legacy ? positions : (await batch(session, positions.map((pos) => [session.mine, "playedRounds", pos - 1]))).map(Number);
  return session.positions ??= /* @__PURE__ */ new Map(), ids.forEach((id, i) => session.positions.set(id, positions[i])), readRows(session, ids);
}
function updateRecent() {
  if (route !== "mine" || !state) return;
  let key = connectionVersion + "-" + state.latest;
  if (key === recentKey) return;
  recentKey = key;
  let recent = $("wins");
  if (!state.latest) {
    recent.textContent = "\u2014";
    return;
  }
  rounds(chain, state.latest, 7).then((rows) => {
    recentKey === key && (recent.innerHTML = rows.map(
      (r) => '<a href="#explore/' + r.id + '" title="Round ' + r.id + (r.voided ? " \xB7 Refunded" : "") + '">' + (r.voided ? "\u2014" : number(r.tile + 1)) + "</a>"
    ).join(""));
  }).catch(() => {
    recentKey === key && (recent.textContent = "Unavailable", recentKey = "");
  });
}
var cell = (name, v) => '<div class="row"><span>' + name + "</span><b>" + v + "</b></div>";
async function verifyRoll(session, r) {
  if (r.voided) throw Error("Refunded round");
  let m = session.mine, [address, tileDomain, motherDomain] = await batch(session, ["verifier", "TILE_DOMAIN", "MOTHERLODE_DOMAIN"].map((name) => [m, name])), proof = await fetchProof(r.beacon), verifier = new E.Contract(address, ["function verify(bytes,uint64) view returns(bytes32)"], session.provider), random = await publicRead(session.deployment, (rpc) => verifier.connect(rpc).verify(proof, r.beacon)), result = proofRoll(E, random, session.deployment.chainId, m.target, r.id, tileDomain, motherDomain);
  if (result.tile !== r.tile || result.roll === 0 !== r.hit) throw Error("Result mismatch");
  return result;
}
async function verifyResult(session, id, button) {
  button.disabled = !0, button.textContent = "Checking proof\u2026";
  try {
    let result = await verifyRoll(session, await readRound(session, id));
    if (session !== chain || !button.isConnected) return;
    let digits = $("proofDigits");
    digits.hidden = !1, animateRoll(digits, result, !reducedMotion.matches), button.textContent = "Verified \xB7 tile #" + number(result.tile + 1) + " \xB7 Roll " + String(result.roll).padStart(3, "0"), button.disabled = !1;
  } catch (e) {
    button.textContent = e.message === "Result mismatch" ? e.message : "Couldn\u2019t verify \xB7 Retry", button.disabled = !1;
  }
}
var reelVersion = 0;
function clearRoll() {
  for (let digit of $("rollDigits").children) digit.textContent = "\u2013";
  $("rollDigits").classList.remove("motherHit"), $("rollDigits").setAttribute("aria-label", "No proof yet");
}
async function loadRoll(session, end, play = !1) {
  if (!session || !end || session !== chain || session.reelAt === end && !play) return;
  let serial = ++reelVersion;
  session.reelAt = end;
  let current = () => session === chain && serial === reelVersion && end === state?.latest;
  clearRoll(), set("rollRound", ""), set("rollSource", "Verifying Quicknet\u2026"), $("playRoll").disabled = !0;
  try {
    let row = session.rollRow?.position === end ? session.rollRow.r : (await rounds(session, end, 1))[0];
    if (!current()) return;
    if (session.rollRow = { position: end, r: row }, set("rollRound", "#" + row.id), $("rollLink").href = "#explore/" + row.id, row.voided) {
      set("rollSource", "Refunded \xB7 no draw"), set("motherResult", "Refunded");
      return;
    }
    set("motherResult", row.hit ? "Hit" : "Miss");
    let result = await verifyRoll(session, row);
    if (!current()) return;
    animateRoll($("rollDigits"), result, !reducedMotion.matches && route === "mine"), set("playRoll", "Replay"), set("rollSource", result.roll === 0 ? "Verified \xB7 000 hit" : "Verified \xB7 000 wins"), $("rollDigits").title = "Quicknet #" + row.beacon + " \xB7 " + result.digest + " mod 625 = " + result.roll;
  } catch (e) {
    if (!current()) return;
    set("rollSource", e.message === "Result mismatch" ? "Result mismatch" : "Proof unavailable"), set("playRoll", "Retry");
  }
  current() && ($("playRoll").disabled = !1);
}
$("playRoll").onclick = () => loadRoll(chain, state?.latest, !0);
async function updateHistory() {
  if (route !== "explore") return;
  let list = $("history"), session = chain, end = state?.latest || 0, key = [connectionVersion, end, arg].join("-");
  if (historyKey === key) return;
  historyKey = key;
  let current = () => key === historyKey && session === chain && route === "explore", hits = /^hits-\d+$/.test(arg);
  if ($("historyFilters").innerHTML = /^\d+$/.test(arg) ? "" : historyFilter(arg), !state || !end && !/^\d+$/.test(arg)) {
    list.innerHTML = '<div class="box empty">' + (state ? "No completed rounds yet. Empty windows are skipped." : "Retrieving round history\u2026") + "</div>";
    return;
  }
  list.innerHTML = '<div class="empty" role="status">Loading rounds\u2026</div>';
  let detail = /^\d+$/.test(arg), id = Number(arg), page2 = /^(?:page|hits)-\d+$/.test(arg) ? Number(arg.split("-")[1]) : 1, last = end - (page2 - 1) * 10;
  if (detail && Number.isSafeInteger(id) && id > 0 && id <= Number(state.roundId) && (id > state.lastPlayed || state.active && id === state.lastPlayed)) {
    let msg = stale ? "Checking round status" : id !== Number(state.roundId) ? "No entries \xB7 no settlement required" : state.paused && !state.active ? "Paused before opening" : state.settlement?.label || (state.awaiting ? "Checking round status" : "Still open");
    list.innerHTML = '<div class="box empty">#' + id + " \xB7 " + msg + ' <a href="#explore">Played rounds \u2197</a></div>', historyKey = "";
    return;
  }
  if (detail && (!Number.isSafeInteger(id) || !id || id > state.lastPlayed) || !detail && last < 1 || !Number.isSafeInteger(page2) || page2 < 1) {
    list.innerHTML = '<div class="box empty">No completed round found. <a href="#explore">Latest rounds</a></div>';
    return;
  }
  try {
    let html, minerContext;
    if (detail) {
      let m = session.mine;
      if (!session.deployment.legacy && !roundCache.has(id) && !(await batch(session, [[m, "roundDeployed", id]]))[0]) {
        key === historyKey && (list.innerHTML = '<div class="box empty">No entries in this window. <a href="#explore">View played rounds</a></div>');
        return;
      }
      let player = state.account, [r, [totals, counts, beacon, mine = null, personal = null]] = await Promise.all([
        readRound(session, id),
        batch(session, [
          [m, "getTileTotals", id],
          [m, "getTileMinerCounts", id],
          [m, "roundBeacon", id],
          ...player ? [[m, "getMinerTileDeploys", id, player], [m, "minerRoundDeploy", id, player]] : []
        ])
      ]);
      if (await fillLedger(session, [r]), key !== historyKey || session !== chain) return;
      retryLedger([r], key), minerContext = { session, row: r, totals, publicRead, beaconTime, current, account: state.account };
      let position = session.deployment.legacy ? id : session.positions?.get(id), neighbors = position ? [
        position > 1 ? position - 1 : 0,
        position < end ? position + 1 : 0
      ] : [0, 0], [prev, next] = session.deployment.legacy ? neighbors : await Promise.all(
        neighbors.map(async (pos) => pos ? (await batch(session, [[m, "playedRounds", pos - 1]]))[0] : 0)
      ), grid = totals.map(
        (amount, i) => '<div class="' + (r.tile === i ? "victor" : "") + '"><small>#' + number(i + 1) + "</small><b>" + usdc(amount) + "</b><small>" + counts[i] + (counts[i] === 1n ? " miner" : " miners") + "</small>" + (mine?.[i] ? "<small>You " + usdc(mine[i]) + "</small>" : "") + "</div>"
      ).join(""), win = r.voided ? "Refunded" : "#" + number(r.tile + 1) + (totals[r.tile] === 0n ? " \xB7 Empty" : "");
      html = '<a href="#explore/page-' + (position ? 1 + Math.floor((end - position) / 10) : 1) + '">\u2190 All rounds</a><section class="box panel detail"><h2>Round #' + id + '</h2><div class="statGrid">' + cell(r.voided ? "Status" : "Winning tile", win) + cell("Total deployed", label(r.volume) + " USDC") + cell("HKT earned", r.budget && !r.allocated ? "Pending" : ledgerNumber(r.hkt)) + cell("GEM mined", ledgerNumber(r.gem)) + cell("Miners", r.players) + cell("Settlement time", ledgerTime(r)) + (r.tx && session.deployment.explorer ? cell("Settlement", '<a href="' + session.deployment.explorer + "/tx/" + r.tx + '" target="_blank" rel="noopener">Transaction \u2197</a>') : "") + cell("Quicknet", '<a href="' + beaconURL(beacon) + '" target="_blank" rel="noopener">#' + beacon + " \u2197</a>") + cell("Motherlode", r.voided ? "\u2014" : r.hit ? totals[r.tile] ? "Hit" : "Hit \xB7 Rolled over" : "Miss") + (personal !== null ? cell("Your deployment", label(usdc(personal)) + " USDC") : "") + "</div>" + (r.voided ? "" : '<div class="proofTools"><button class="relay" id="replayRound">Replay result</button><button class="relay" id="verifyRound">Verify tile &amp; Motherlode</button><div id="proofDigits" class="rollDigits" role="img" hidden><span class="rollDigit"></span><span class="rollDigit"></span><span class="rollDigit"></span></div></div>') + '<details><summary>USDC &amp; miners by tile</summary><div class="mini">' + grid + '</div></details></section><div id="roundMiners"></div><div class="pagination">' + (prev ? '<a href="#explore/' + prev + '">\u2190 Previous round</a>' : "<span></span>") + (next ? '<a href="#explore/' + next + '">Next round \u2192</a>' : "") + "</div>";
    } else {
      let filtered = hits ? await hitPage({ session, batch, end, page: page2, current }) : null;
      if (!current()) return;
      if (hits && !filtered.ids.length) {
        list.innerHTML = '<div class="box empty">' + (filtered.total ? "No results on this page." : "No Motherlode hits in completed rounds yet.") + ' <a href="#explore">All rounds</a></div>';
        return;
      }
      let rows = hits ? await readRows(session, filtered.ids) : await rounds(session, last, 10);
      if (!current() || (list.innerHTML = historyTable(rows), await fillLedger(session, rows), !current())) return;
      retryLedger(rows, key), html = historyTable(rows) + historyNav(page2, hits ? filtered.total : end, hits);
    }
    if (key === historyKey && session === chain) {
      list.innerHTML = html, minerContext && mountMiners({ root: $("roundMiners"), ...minerContext });
      let verify = $("verifyRound");
      verify && (verify.onclick = () => verifyResult(session, id, verify)), $("replayRound") && ($("replayRound").onclick = () => {
        revealRound(minerContext.row), verify && !verify.disabled && verifyResult(session, id, verify);
      });
    }
  } catch {
    if (key !== historyKey) return;
    list.innerHTML = '<div class="box empty">Couldn\u2019t load rounds.<button>Retry</button></div>', list.querySelector("button").onclick = () => {
      historyKey = "", updateHistory();
    };
  }
}
$("lookup").onsubmit = (e) => {
  e.preventDefault();
  let value = e.target.querySelector("input").value.trim().replace(/^#/, "");
  if (!/^\d+$/.test(value)) return toast("Enter a round number.");
  location.hash = "explore/" + value;
};
function navigate() {
  [route, arg = ""] = location.hash.slice(1).split("/"), ["mine", "stake", "explore", "prize", "about"].includes(route) || (route = "mine");
  for (let section of document.querySelectorAll("[data-page]"))
    section.hidden = section.dataset.page !== route;
  for (let link of document.querySelectorAll("nav a"))
    link.hash === "#" + route ? (link.setAttribute("aria-current", "page"), document.title = link.textContent + " \xB7 InkMine") : link.removeAttribute("aria-current");
  $("motherPrize").classList.toggle("highlight", arg === "motherlode"), $("drawPrize").classList.toggle("highlight", arg === "quotron"), historyKey = "", window.scrollTo(0, 0);
  for (let link of document.querySelectorAll(".chapters a"))
    link.hash === "#about/" + (arg || "start") ? link.setAttribute("aria-current", "location") : link.removeAttribute("aria-current");
  route === "about" && $("help-" + arg) && $("help-" + arg).scrollIntoView({ block: "start" }), route === "prize" && arg === "quotron" && $("drawPrize").scrollIntoView({ block: "center" }), updateHistory(), updateRecent(), paintDraw(), (route === "mine" || route === "prize") && loadRoll(chain, state?.latest);
}
window.addEventListener("hashchange", navigate);
navigate();
render();
var deployment2 = await loadDeployment(), local = deployment2.environment === "local";
set("footerNote", "Real assets");
var booting = !1;
async function boot() {
  if (!booting) {
    booting = !0;
    try {
      deployment2 = await chooseSeason(deployment2);
      {
        assertPlayableDeployment(deployment2), await publicRead(deployment2, checkRuntime);
        let provider = readRPC(deployment2);
        if ((await provider.getNetwork()).chainId !== BigInt(deployment2.chainId))
          throw Error("Network mismatch");
        let abi = mineABI;
        if (chain || connecting) return;
        chain = {
          ethers: E,
          provider,
          mine: new E.Contract(deployment2.mine, abi, provider),
          vault: new E.Contract(
            deployment2.vault,
            ["function quotronBalance() view returns(uint256)"],
            provider
          ),
          deployment: deployment2,
          kind: "reader"
        };
      }
      await refreshChain();
    } catch {
      markFailure();
    } finally {
      booting = !1;
    }
  }
}
installDiagnostics({ E, publicRead, session: () => chain, beaconTime });
boot();
requestAnimationFrame(animateClock);
setInterval(poll, 4e3);
setInterval(() => {
  !stale && (clock2 && performance.now() >= clock2.end || state?.jackpotOpen && performance.now() >= state.drawEnd) && poll();
}, 1200);
$("hktQuote").href = "https://dexscreener.com/ink/" + HKT_POOL;
marketTick();
setInterval(marketTick, 3e4);
document.addEventListener("visibilitychange", () => {
  Date.now() - marketAt > 3e4 && marketTick();
});
setInterval(() => {
  state && !busy && !document.hidden && !stale && performance.now() - lastGood > 14e3 && markFailure();
}, 1e3);
document.addEventListener("visibilitychange", poll);
window.addEventListener("online", poll);
