// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {SelfGated} from "./SelfGated.sol";

/// @title OneSeatPoll
/// @notice One real person, one vote. Public on-chain tallies where each human — proven by Self
///         Agent ID — counts exactly once, no matter how many wallets they hold.
///
/// @dev Mirrors the giveaway's identity model without funds:
///      - On-chain voting (`vote`): a verified, human-backed agent votes directly; one vote per
///        human nullifier.
///      - Off-chain-tap voting (`commitVotes`): the OneSeat `operator` submits taps collected in
///        the app, each still checked for a fresh human proof and deduplicated by nullifier
///        on-chain. The operator can only add votes before close and can never change a cast vote.
///      Option labels and the question live off-chain (published for audit); the contract counts
///      votes per option index. Tallies are readable by anyone at any time.
contract OneSeatPoll is SelfGated {
    address public immutable operator;

    enum Mode {
        OnChainVote,
        OffChainTap
    }

    struct PollInfo {
        address host;
        uint8 numOptions;
        uint64 closeBlock;
        Mode mode;
    }

    uint256 public nextId = 1;
    mapping(uint256 => PollInfo) private _polls;
    /// @notice pollId => human nullifier => already voted.
    mapping(uint256 => mapping(uint256 => bool)) public usedNullifier;
    mapping(uint256 => mapping(uint8 => uint256)) private _tally;
    mapping(uint256 => uint256) public totalVotes;

    event PollCreated(uint256 indexed id, address indexed host, uint8 numOptions, uint64 closeBlock, Mode mode);
    event Voted(uint256 indexed id, uint256 indexed nullifier, uint8 option);

    error BadParams();
    error NotOperator();
    error WrongMode();
    error Closed();
    error NotHuman();
    error AlreadyVoted();
    error BadOption();

    constructor(address registry_, address operator_) SelfGated(registry_) {
        if (operator_ == address(0)) revert BadParams();
        operator = operator_;
    }

    function createPoll(uint8 numOptions, uint64 closeBlock, Mode mode) external returns (uint256 id) {
        if (numOptions < 2 || numOptions > 32) revert BadParams();
        if (closeBlock <= block.number) revert BadParams();
        id = nextId++;
        _polls[id] = PollInfo({host: msg.sender, numOptions: numOptions, closeBlock: closeBlock, mode: mode});
        emit PollCreated(id, msg.sender, numOptions, closeBlock, mode);
    }

    /// @notice Cast your own vote (on-chain mode). One per verified human.
    function vote(uint256 id, uint8 option) external {
        PollInfo storage p = _polls[id];
        if (p.numOptions == 0) revert BadParams();
        if (p.mode != Mode.OnChainVote) revert WrongMode();
        if (block.number >= p.closeBlock) revert Closed();
        if (option >= p.numOptions) revert BadOption();

        (uint256 nullifier, bool ok) = humanOf(msg.sender);
        if (!ok) revert NotHuman();
        if (usedNullifier[id][nullifier]) revert AlreadyVoted();

        usedNullifier[id][nullifier] = true;
        _tally[id][option]++;
        totalVotes[id]++;
        emit Voted(id, nullifier, option);
    }

    /// @notice Operator submits tap votes (off-chain mode). Each is gated + deduplicated on-chain.
    function commitVotes(uint256 id, address[] calldata voters, uint8[] calldata options) external {
        if (msg.sender != operator) revert NotOperator();
        PollInfo storage p = _polls[id];
        if (p.numOptions == 0) revert BadParams();
        if (p.mode != Mode.OffChainTap) revert WrongMode();
        if (voters.length != options.length) revert BadParams();

        for (uint256 i = 0; i < voters.length; i++) {
            address v = voters[i];
            if (v == address(0) || options[i] >= p.numOptions || block.number >= p.closeBlock) continue;
            (uint256 nullifier, bool ok) = humanOf(v);
            if (!ok || usedNullifier[id][nullifier]) continue;
            usedNullifier[id][nullifier] = true;
            _tally[id][options[i]]++;
            totalVotes[id]++;
            emit Voted(id, nullifier, options[i]);
        }
    }

    // ---- views ----
    function getPoll(uint256 id)
        external
        view
        returns (address host, uint8 numOptions, uint64 closeBlock, Mode mode, uint256 votes, bool closed)
    {
        PollInfo storage p = _polls[id];
        return (p.host, p.numOptions, p.closeBlock, p.mode, totalVotes[id], block.number >= p.closeBlock);
    }

    function getTally(uint256 id) external view returns (uint256[] memory counts) {
        PollInfo storage p = _polls[id];
        counts = new uint256[](p.numOptions);
        for (uint8 i = 0; i < p.numOptions; i++) counts[i] = _tally[id][i];
    }
}
