// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {ISwapAdapter} from "../interfaces/ISwapAdapter.sol";
import {InkGridConfig as C} from "../InkGridConfig.sol";

interface IUSDCIn {
    function balanceOf(address account) external view returns (uint256);
    function transfer(address to, uint256 value) external returns (bool);
    function transferFrom(address payer, address to, uint256 value) external returns (bool);
}

interface IStableSlipstream {
    function token0() external view returns (address);
    function token1() external view returns (address);
    function swap(address recipient, bool zeroForOne, int256 amount, uint160 limit, bytes calldata data)
        external
        returns (int256, int256);
}

interface IV4Manager {
    struct Key {
        address currency0;
        address currency1;
        uint24 fee;
        int24 tickSpacing;
        address hooks;
    }

    struct Params {
        bool zeroForOne;
        int256 amountSpecified;
        uint160 sqrtPriceLimitX96;
    }
    function unlock(bytes calldata data) external returns (bytes memory);
    function swap(Key calldata key, Params calldata params, bytes calldata hookData) external returns (int256);
    function sync(address currency) external;
    function settle() external payable returns (uint256);
    function take(address currency, address to, uint256 amount) external;
}

/// @notice Review candidate for Ink. Only exercised on a local fork. No production deployment script.
/// @dev Fixed exact-input paths, no external route data or arbitrary calls. Bind the mine once.
/// The mine separately checks exact input spent and the recipient's balance delta.
/// Quotes, their freshness and the keeper's minimums remain independent release requirements.
contract InkV4Adapter is ISwapAdapter {
    address constant USDC = C.USDC_INK;
    address public constant USDT0 = 0x0200C29006150606B650577BBE7B6248F58470c1;
    IStableSlipstream public constant STABLE = IStableSlipstream(0xa7b947ffE3b14E71bE2c60E316Ea315a24ccc73C);
    uint160 private constant MAX_LIMIT = 1461446703485210103287273052203988822378723970341;
    IV4Manager constant UNI = IV4Manager(0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32);
    IV4Manager constant CAL = IV4Manager(0x6E4723A612831AfB9f5B2a5aE22723c37aAB9560);
    address constant OPEN = 0x8C7bcD647CC0A0fC98bee8574D602Be5BC9b7fFf;

    address public immutable gem;
    address public immutable quote;
    address private immutable creator;
    uint24 private immutable gemFee;
    int24 private immutable gemSpacing;
    address public mine;
    address private active;
    uint256 private stableDue;

    error Invalid();
    error PartialFill();
    error BelowMinimum();

    constructor(address gem_, address quote_, uint24 fee_, int24 spacing_, bytes32 poolId_) {
        if (
            block.chainid != C.INK_MAINNET_CHAIN_ID || gem_.code.length == 0 || gem_ == C.HKT_INK || gem_ == USDC
                || gem_ == C.QUOTRON_INK || gem_ == USDT0
                || (quote_ != address(0) && quote_ != C.HKT_INK && quote_ != USDT0)
        ) revert Invalid();
        if (quote_ == USDT0 && (STABLE.token0() != USDT0 || STABLE.token1() != USDC)) revert Invalid();
        gem = gem_;
        quote = quote_;
        gemFee = fee_;
        gemSpacing = spacing_;
        creator = msg.sender;
        if (keccak256(abi.encode(_gemKey())) != poolId_) revert Invalid();
    }

    function bind(address mine_) external {
        if (msg.sender != creator || mine != address(0) || mine_.code.length == 0) revert Invalid();
        mine = mine_;
    }

    receive() external payable {
        if (msg.sender != address(UNI) || active != msg.sender) revert Invalid();
    }

    function swapExactTokensForTokens(address input, uint256 amount, address output, uint256 minimum, address recipient)
        external
        returns (uint256 received)
    {
        if (
            msg.sender != mine || active != address(0) || amount == 0 || minimum == 0 || recipient == address(0)
                || input != USDC || (output != gem && output != C.HKT_INK && output != C.QUOTRON_INK)
        ) revert Invalid();
        bool stableBuy = output == gem && quote == USDT0;
        uint256 beforeGem;
        if (stableBuy) {
            beforeGem = IUSDCIn(gem).balanceOf(recipient);
            amount = _convertUsdc(amount);
        }
        active = address(UNI);
        received = abi.decode(UNI.unlock(abi.encode(amount, output, recipient)), (uint256));
        if (stableBuy && IUSDCIn(gem).balanceOf(recipient) != beforeGem + received) revert PartialFill();
        if (output == C.QUOTRON_INK) {
            active = address(CAL);
            received = abi.decode(CAL.unlock(abi.encode(received, output, recipient)), (uint256));
        }
        if (received < minimum) revert BelowMinimum();
        active = address(0);
    }

    // Pay only the exact USDC debt of this one swap. No allowance to the stable pool.
    function uniswapV3SwapCallback(int256 delta0, int256 delta1, bytes calldata) external {
        uint256 due = stableDue;
        if (msg.sender != address(STABLE) || active != msg.sender || due == 0) revert Invalid();
        if (delta0 >= 0 || delta1 != int256(due)) revert PartialFill();
        stableDue = 0;
        if (!IUSDCIn(USDC).transferFrom(mine, msg.sender, due)) revert PartialFill();
    }

    function _convertUsdc(uint256 amount) private returns (uint256 converted) {
        if (amount > uint256(uint128(type(int128).max))) revert Invalid();
        uint256 beforeQuote = IUSDCIn(USDT0).balanceOf(address(this));
        active = address(STABLE);
        stableDue = amount;
        (int256 out, int256 spent) = STABLE.swap(address(this), false, int256(amount), MAX_LIMIT, "");
        if (stableDue != 0 || spent != int256(amount) || out >= 0) revert PartialFill();
        converted = uint256(-out);
        if (IUSDCIn(USDT0).balanceOf(address(this)) != beforeQuote + converted) revert PartialFill();
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        if (msg.sender != active || (msg.sender != address(UNI) && msg.sender != address(CAL))) revert Invalid();
        (uint256 amount, address output, address recipient) = abi.decode(data, (uint256, address, address));
        if (msg.sender == address(CAL)) {
            if (output != C.QUOTRON_INK) revert Invalid();
            IV4Manager.Key memory prize =
                IV4Manager.Key(address(0), C.QUOTRON_INK, 8388608, 60, 0x4430996A106caF74658c4D6F62b4336fb263e5DC);
            uint256 result = _swap(CAL, prize, true, amount);
            if (CAL.settle{value: amount}() != amount) revert PartialFill();
            CAL.take(output, recipient, result);
            return abi.encode(result);
        }
        if (output == gem && quote == USDT0) {
            uint256 result = _swap(UNI, _gemKey(), USDT0 < gem, amount);
            UNI.sync(USDT0);
            if (!IUSDCIn(USDT0).transfer(address(UNI), amount) || UNI.settle() != amount) revert PartialFill();
            UNI.take(gem, recipient, result);
            return abi.encode(result);
        }
        uint256 out;
        if (output == C.QUOTRON_INK) {
            // Prize funding only. Native ETH is currency0, so USDC input is one-for-zero.
            IV4Manager.Key memory direct = IV4Manager.Key(address(0), USDC, 3000, 60, address(0));
            out = _swap(UNI, direct, false, amount);
        } else {
            IV4Manager.Key memory hkt = IV4Manager.Key(USDC, C.HKT_INK, 21000, 210, address(0));
            out = _swap(UNI, hkt, true, amount);
            if (output == gem && quote == address(0)) {
                IV4Manager.Key memory native =
                    IV4Manager.Key(address(0), C.HKT_INK, 0, 60, 0xBD7E7815C640a67cAbD9a93A15D1f250AAeeaAc8);
                out = _swap(UNI, native, false, out);
            }
            if (output == gem) out = _swap(UNI, _gemKey(), quote < gem, out);
        }
        UNI.sync(USDC);
        if (!IUSDCIn(USDC).transferFrom(mine, address(UNI), amount) || UNI.settle() != amount) revert PartialFill();
        if (output == C.QUOTRON_INK) UNI.take(address(0), address(this), out);
        else UNI.take(output, recipient, out);
        return abi.encode(out);
    }

    function _gemKey() private view returns (IV4Manager.Key memory) {
        return IV4Manager.Key(quote < gem ? quote : gem, quote < gem ? gem : quote, gemFee, gemSpacing, OPEN);
    }

    function _swap(IV4Manager manager, IV4Manager.Key memory key, bool forward, uint256 amount)
        private
        returns (uint256)
    {
        if (amount == 0 || amount > uint256(uint128(type(int128).max))) revert Invalid();
        uint160 limit = forward ? 4295128740 : MAX_LIMIT;
        int256 delta = manager.swap(key, IV4Manager.Params(forward, -int256(amount), limit), "");
        int128 first = int128(delta >> 128);
        int128 second = int128(delta);
        (int128 spent, int128 received) = forward ? (first, second) : (second, first);
        if (int256(spent) != -int256(amount) || received <= 0) revert PartialFill();
        return uint256(uint128(received));
    }
}
