// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {SelfGated} from "./SelfGated.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title OneSeatGiveaway
/// @notice Locks a host's stablecoin reward and pays it to winners under a rule the host picks,
///         where **each real person counts once** - enforced by the Self Agent ID human nullifier,
///         not by wallet. Nobody, not even the host or OneSeat, can withdraw the funds early or
///         re-roll the draw.
///
/// @dev Trust model (guaranteed on-chain):
///      - Funds are locked at creation and leave only via `resolve` (winners + leftover to host)
///        or `cancel` (only before anyone entered, back to host). There is NO admin withdraw path.
///      - The `operator` (the OneSeat backend) can ONLY submit entrants for off-chain-tap
///        giveaways; it can never move funds.
///      - One seat per human: entry is deduplicated by `registry.getHumanNullifier`, so fifty
///        wallets owned by one person get a single entry.
///      - Every paid winner is re-checked as a verified, human-backed agent at payout.
///      - Random draws seed from a FUTURE block hash (`drawBlock`); the entrant set is fixed
///        before that block exists, so the result is recomputable by anyone and cannot be
///        re-rolled. (Honest caveat: a block producer can influence a single block hash - standard
///        for on-chain draws at this scale, not a VRF.)
contract OneSeatGiveaway is SelfGated, ReentrancyGuard {
    using SafeERC20 for IERC20;

    /// @notice Address allowed to commit entrants for off-chain-tap giveaways (the OneSeat
    ///         backend). It can NEVER move funds. Set once at deployment.
    address public immutable operator;

    enum Rule {
        FirstN, // first `winnerCount` entrants (by entry/commit order)
        Random, // `winnerCount` entrants chosen by future-block-hash seed
        SplitEqually // every entrant shares the prize equally
    }

    enum EntryMode {
        OffChainTap, // entrants submitted by `operator` via `commitEntrants` (bot taps)
        OnChainEnter // entrants call `enter` themselves
    }

    enum State {
        Open,
        Resolved,
        Cancelled
    }

    struct Giveaway {
        address host;
        address token; // ERC-20 prize token (e.g. USDC/USD₮ on Celo)
        uint256 prize; // total locked reward
        uint32 winnerCount; // number of winners (ignored for SplitEqually)
        Rule rule;
        EntryMode entryMode;
        uint64 drawBlock; // resolve allowed after this block; blockhash(drawBlock) is the seed
        State state;
        address[] entrants; // winning addresses are paid here
    }

    uint256 public nextId = 1;
    mapping(uint256 => Giveaway) private _giveaways;
    /// @notice giveawayId => human nullifier => already entered. The real one-seat-per-person gate.
    mapping(uint256 => mapping(uint256 => bool)) public usedNullifier;

    event GiveawayCreated(
        uint256 indexed id,
        address indexed host,
        address token,
        uint256 prize,
        uint32 winnerCount,
        Rule rule,
        EntryMode entryMode,
        uint64 drawBlock
    );
    event Entered(uint256 indexed id, address indexed account, uint256 indexed nullifier);
    event EntrantsCommitted(uint256 indexed id, uint256 count);
    event Resolved(uint256 indexed id, bytes32 seed, address[] winners, uint256 perWinner, uint256 leftoverToHost);
    event Cancelled(uint256 indexed id);

    error BadParams();
    error NotOpen();
    error NotOperator();
    error WrongEntryMode();
    error NotHuman();
    error AlreadyEntered();
    error TooLate();
    error TooEarly();
    error NotHost();
    error HasEntrants();

    constructor(address registry_, address operator_) SelfGated(registry_) {
        if (operator_ == address(0)) revert BadParams();
        operator = operator_;
    }

    // ------------------------------------------------------------------------------------------
    // Create + fund (host locks the reward here)
    // ------------------------------------------------------------------------------------------

    /// @param token ERC-20 prize token. Native CELO is not supported; use a stablecoin.
    /// @param prize total reward to lock, pulled from the host (approve first).
    /// @param winnerCount number of winners (>= 1; ignored for SplitEqually).
    /// @param rule selection rule.
    /// @param entryMode how entrants are collected.
    /// @param drawBlock block after which `resolve` is allowed and whose hash seeds Random.
    function createGiveaway(
        address token,
        uint256 prize,
        uint32 winnerCount,
        Rule rule,
        EntryMode entryMode,
        uint64 drawBlock
    ) external nonReentrant returns (uint256 id) {
        if (token == address(0) || prize == 0) revert BadParams();
        if (rule != Rule.SplitEqually && winnerCount == 0) revert BadParams();
        if (drawBlock <= block.number) revert BadParams();

        IERC20(token).safeTransferFrom(msg.sender, address(this), prize);

        id = nextId++;
        Giveaway storage g = _giveaways[id];
        g.host = msg.sender;
        g.token = token;
        g.prize = prize;
        g.winnerCount = winnerCount;
        g.rule = rule;
        g.entryMode = entryMode;
        g.drawBlock = drawBlock;
        g.state = State.Open;

        emit GiveawayCreated(id, msg.sender, token, prize, winnerCount, rule, entryMode, drawBlock);
    }

    // ------------------------------------------------------------------------------------------
    // Enter (on-chain mode) / commit entrants (off-chain-tap mode)
    // ------------------------------------------------------------------------------------------

    /// @notice Enter an on-chain giveaway. Only a verified, human-backed agent can enter, once
    ///         per person.
    function enter(uint256 id) external {
        Giveaway storage g = _giveaways[id];
        if (g.state != State.Open) revert NotOpen();
        if (g.entryMode != EntryMode.OnChainEnter) revert WrongEntryMode();
        if (block.number >= g.drawBlock) revert TooLate();

        (uint256 nullifier, bool ok) = humanOf(msg.sender);
        if (!ok) revert NotHuman();
        if (usedNullifier[id][nullifier]) revert AlreadyEntered();

        usedNullifier[id][nullifier] = true;
        g.entrants.push(msg.sender);
        emit Entered(id, msg.sender, nullifier);
    }

    /// @notice Commit entrants for an off-chain-tap giveaway. Only the OneSeat `operator`, only
    ///         before `drawBlock` (so the set is fixed before the seed exists). May be called
    ///         repeatedly to append; non-humans and repeat people are skipped on-chain.
    function commitEntrants(uint256 id, address[] calldata entrants) external {
        if (msg.sender != operator) revert NotOperator();
        Giveaway storage g = _giveaways[id];
        if (g.state != State.Open) revert NotOpen();
        if (g.entryMode != EntryMode.OffChainTap) revert WrongEntryMode();
        if (block.number >= g.drawBlock) revert TooLate();

        uint256 added;
        for (uint256 i = 0; i < entrants.length; i++) {
            address a = entrants[i];
            if (a == address(0)) continue;
            (uint256 nullifier, bool ok) = humanOf(a);
            if (!ok || usedNullifier[id][nullifier]) continue;
            usedNullifier[id][nullifier] = true;
            g.entrants.push(a);
            emit Entered(id, a, nullifier);
            added++;
        }
        emit EntrantsCommitted(id, added);
    }

    // ------------------------------------------------------------------------------------------
    // Resolve (permissionless) - pick winners from the fixed entrant set and pay them
    // ------------------------------------------------------------------------------------------

    /// @notice Resolve a giveaway after its draw block. Anyone may call it (no trusted party).
    function resolve(uint256 id) external nonReentrant {
        Giveaway storage g = _giveaways[id];
        if (g.state != State.Open) revert NotOpen();
        if (block.number <= g.drawBlock) revert TooEarly();

        // Seed from the draw block's hash. `blockhash` only covers the most recent 256 blocks, so
        // a very late resolution (draw block older than that) falls back to a recent block hash -
        // funds can never get stuck. Entrants were fixed before the draw block either way.
        bytes32 seed = blockhash(g.drawBlock);
        if (seed == bytes32(0)) {
            seed = blockhash(block.number - 1);
        }

        g.state = State.Resolved;

        address[] memory entrants = g.entrants;
        uint256 prize = g.prize;

        if (entrants.length == 0) {
            IERC20(g.token).safeTransfer(g.host, prize);
            emit Resolved(id, seed, new address[](0), 0, prize);
            return;
        }

        address[] memory winners = _selectWinners(entrants, g.rule, g.winnerCount, uint256(seed));
        uint256 perWinner = prize / winners.length;

        uint256 totalPaid;
        for (uint256 i = 0; i < winners.length; i++) {
            // Only pay winners who are still verified, human-backed agents. A transfer that fails
            // is skipped (never reverted), so one bad winner cannot lock the giveaway. Skipped
            // shares stay in `leftover` and return to the host.
            if (!isHuman(winners[i])) continue;
            if (_tryPay(g.token, winners[i], perWinner)) totalPaid += perWinner;
        }

        uint256 leftover = prize - totalPaid;
        if (leftover > 0) _tryPay(g.token, g.host, leftover);

        emit Resolved(id, seed, winners, perWinner, leftover);
    }

    /// @notice Host may cancel and reclaim the prize ONLY before anyone has entered.
    function cancel(uint256 id) external nonReentrant {
        Giveaway storage g = _giveaways[id];
        if (msg.sender != g.host) revert NotHost();
        if (g.state != State.Open) revert NotOpen();
        if (g.entrants.length != 0) revert HasEntrants();

        g.state = State.Cancelled;
        IERC20(g.token).safeTransfer(g.host, g.prize);
        emit Cancelled(id);
    }

    // ------------------------------------------------------------------------------------------
    // Winner selection (pure & deterministic → recomputable off-chain)
    // ------------------------------------------------------------------------------------------

    function _selectWinners(
        address[] memory entrants,
        Rule rule,
        uint32 winnerCount,
        uint256 seed
    ) internal pure returns (address[] memory winners) {
        uint256 len = entrants.length;

        if (rule == Rule.SplitEqually) {
            return entrants; // everyone wins an equal share
        }

        uint256 count = winnerCount < len ? winnerCount : len;

        if (rule == Rule.FirstN) {
            winners = new address[](count);
            for (uint256 i = 0; i < count; i++) winners[i] = entrants[i];
            return winners;
        }

        // Rule.Random - partial Fisher-Yates shuffle seeded by the block hash.
        winners = new address[](count);
        for (uint256 i = 0; i < count; i++) {
            uint256 j = i + (uint256(keccak256(abi.encode(seed, i))) % (len - i));
            (entrants[i], entrants[j]) = (entrants[j], entrants[i]);
            winners[i] = entrants[i];
        }
    }

    // ------------------------------------------------------------------------------------------
    // Internal payout (best-effort ERC-20)
    // ------------------------------------------------------------------------------------------

    /// @dev Best-effort transfer: returns false instead of reverting, so one recipient that
    ///      rejects funds can never block the whole payout.
    function _tryPay(address token, address to, uint256 amount) internal returns (bool) {
        if (amount == 0) return true;
        (bool ok, bytes memory data) = token.call(abi.encodeWithSelector(IERC20.transfer.selector, to, amount));
        return ok && (data.length == 0 || abi.decode(data, (bool)));
    }

    // ------------------------------------------------------------------------------------------
    // Views
    // ------------------------------------------------------------------------------------------

    function getGiveaway(uint256 id)
        external
        view
        returns (
            address host,
            address token,
            uint256 prize,
            uint32 winnerCount,
            Rule rule,
            EntryMode entryMode,
            uint64 drawBlock,
            State state,
            uint256 entrantCount
        )
    {
        Giveaway storage g = _giveaways[id];
        return (g.host, g.token, g.prize, g.winnerCount, g.rule, g.entryMode, g.drawBlock, g.state, g.entrants.length);
    }

    function getEntrants(uint256 id) external view returns (address[] memory) {
        return _giveaways[id].entrants;
    }
}
