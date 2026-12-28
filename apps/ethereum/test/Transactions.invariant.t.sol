// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.38;

import {Test} from "forge-std/Test.sol";
import {Transactions} from "../src/Transactions.sol";

contract TransactionsHandler is Test {
    Transactions public transactions;
    address public oracle;

    address[] public actors;
    uint256 public totalDeposited;
    uint256 public totalWithdrawn;
    mapping(address => uint256) public lastNonce;

    constructor(Transactions _transactions, address _oracle) {
        transactions = _transactions;
        oracle = _oracle;
        actors.push(address(0x1001));
        actors.push(address(0x1002));
        actors.push(address(0x1003));
        for (uint256 i = 0; i < actors.length; i++) {
            vm.deal(actors[i], 100 ether);
        }
    }

    function deposit(uint256 actorSeed, uint96 rawAmount) external {
        address actor = actors[actorSeed % actors.length];
        uint256 amount = bound(rawAmount, 1, 1 ether);
        vm.prank(actor);
        transactions.deposit{value: amount}();
        totalDeposited += amount;
    }

    function withdraw(uint256 actorSeed, uint96 rawAmount) external {
        address actor = actors[actorSeed % actors.length];
        uint256 bal = transactions.balances(actor);
        if (bal == 0) return;
        uint256 amount = bound(rawAmount, 1, bal);
        vm.prank(actor);
        transactions.withdraw(amount);
        totalWithdrawn += amount;
    }

    function sendPqcTx(uint256 senderSeed, uint256 receiverSeed, uint96 rawAmount, uint8 nonceStep) external {
        address sender = actors[senderSeed % actors.length];
        address receiver = actors[receiverSeed % actors.length];
        if (sender == receiver) {
            receiver = actors[(receiverSeed + 1) % actors.length];
        }
        uint256 bal = transactions.balances(sender);
        if (bal == 0) return;

        uint256 amount = bound(rawAmount, 1, bal);
        uint256 nextNonce = transactions.getUserNonce(sender) + bound(nonceStep, 1, 5);

        Transactions.TxParams memory params = Transactions.TxParams({
            nonce: nextNonce,
            sender: sender,
            receiver: receiver,
            signingAlgorithm: "ML-DSA-65",
            signingMode: "single",
            message: "invariant",
            amount: amount,
            ecdsaSignature: new bytes(0),
            pqSignature: hex"01"
        });

        vm.prank(oracle);
        transactions.sendTransaction(params);
        lastNonce[sender] = nextNonce;
    }

    function actorCount() external view returns (uint256) {
        return actors.length;
    }

    function sumTrackedBalances() external view returns (uint256 total) {
        for (uint256 i = 0; i < actors.length; i++) {
            total += transactions.balances(actors[i]);
        }
    }
}

contract TransactionsInvariantTest is Test {
    Transactions public transactions;
    TransactionsHandler public handler;
    address oracle = makeAddr("ORACLE");

    function setUp() public {
        transactions = new Transactions(oracle);
        handler = new TransactionsHandler(transactions, oracle);
        targetContract(address(handler));
    }

    function invariant_Solvency() public view {
        assertGe(address(transactions).balance, handler.sumTrackedBalances());
    }

    function invariant_BalanceConservation() public view {
        assertEq(
            handler.sumTrackedBalances(),
            handler.totalDeposited() - handler.totalWithdrawn()
        );
    }

    function invariant_MonotonicNonce() public view {
        for (uint256 i = 0; i < handler.actorCount(); i++) {
            address actor = handler.actors(i);
            uint256 onChainNonce = transactions.getUserNonce(actor);
            assertGe(onChainNonce, handler.lastNonce(actor));
            assertLe(transactions.getUserTransactions(actor).length, onChainNonce);
        }
    }
}
