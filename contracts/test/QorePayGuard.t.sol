// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {QorePayGuard} from "../QorePayGuard.sol";
import {MockPqcPrecompile, MockFUSD, ReentrancyAttacker} from "../mocks/TestMocks.sol";

interface Vm {
    function etch(address target, bytes calldata newRuntimeBytecode) external;
    function prank(address msgSender) external;
    function startPrank(address msgSender) external;
    function stopPrank() external;
    function deal(address account, uint256 newBalance) external;
    function warp(uint256 newTimestamp) external;
    function expectRevert(bytes4 revertData) external;
    function expectRevert(bytes calldata revertData) external;
    function expectRevert() external;
}

/// @title QorePayGuardTest
/// @notice Unit, fuzz, and adversarial security test suite for QorePayGuard.sol.
///         Runs natively via Hardhat 3 Solidity test runner (`pnpm test`) and Foundry (`forge test`).
contract QorePayGuardTest {
    Vm constant vm = Vm(0x7109709ECfa91a80626fF3989D68f67F5b1DD12D);

    address constant PQC_VERIFY = 0x0000000000000000000000000000000000000a01;
    address constant PQC_KEY_STATUS = 0x0000000000000000000000000000000000000a02;

    QorePayGuard guard;
    MockFUSD fusd;
    MockPqcPrecompile pqc;

    address merchant = address(0x1111);
    address merchantPayout = address(0x2222);
    address customer = address(0x3333);
    address attacker = address(0x4444);
    address unregMerchant = address(0x5555);

    bytes constant MERCHANT_PUBKEY = hex"deadbeefcafebabe01020304";
    bytes constant UNPROVEN_PUBKEY = hex"01020304deadbeef";

    function setUp() public {
        MockPqcPrecompile impl = new MockPqcPrecompile();
        vm.etch(PQC_VERIFY, address(impl).code);
        vm.etch(PQC_KEY_STATUS, address(impl).code);
        pqc = MockPqcPrecompile(PQC_KEY_STATUS);

        pqc.setAccount(merchant, true, true, MERCHANT_PUBKEY);
        pqc.setAccount(unregMerchant, true, false, UNPROVEN_PUBKEY);

        fusd = new MockFUSD();
        guard = new QorePayGuard(address(fusd));

        vm.deal(customer, 100 ether);
        vm.deal(attacker, 10 ether);
        fusd.mint(customer, 100_000 * 1e6);
    }

    function _sign(bytes memory pubkey, bytes memory message) internal pure returns (bytes memory) {
        return abi.encodePacked(keccak256(abi.encodePacked("ok", pubkey, message)));
    }

    function _registerAndCreateQorInvoice(bytes32 invId, uint256 amount, uint64 ttl) internal {
        vm.prank(merchant);
        guard.registerMerchant(merchantPayout);

        vm.prank(merchant);
        guard.createInvoice(
            invId,
            address(0),
            amount,
            uint64(block.timestamp) + ttl,
            keccak256("encrypted-envelope"),
            "qoreseal:v1:demo"
        );
    }

    function test_RegisterCreatePayAndWithdrawQOR() public {
        bytes32 invId = keccak256("inv-qor-1");
        uint256 amount = 2 ether;

        _registerAndCreateQorInvoice(invId, amount, 3600);

        QorePayGuard.Merchant memory m = guard.getMerchant(merchant);
        require(m.registered, "merchant should be registered");
        require(m.payoutAddress == merchantPayout, "payout mismatch");
        require(m.totalInvoices == 1, "totalInvoices mismatch");

        vm.prank(customer);
        guard.payInvoice{value: amount}(invId);

        QorePayGuard.Invoice memory inv = guard.getInvoice(invId);
        require(inv.status == QorePayGuard.InvoiceStatus.Paid, "invoice not paid");
        require(inv.payer == customer, "payer mismatch");
        require(guard.getGuardedBalance(merchant, address(0)) == amount, "guarded balance mismatch");

        uint64 deadline = uint64(block.timestamp + 600);
        bytes memory msgToSign =
            guard.getWithdrawMessageToSign(merchant, address(0), merchantPayout, amount, 0, deadline);
        bytes memory sig = _sign(MERCHANT_PUBKEY, msgToSign);

        uint256 beforeBal = merchantPayout.balance;
        vm.prank(merchant);
        guard.withdrawWithPQC(address(0), amount, merchantPayout, deadline, sig);

        require(merchantPayout.balance == beforeBal + amount, "payout did not receive QOR");
        require(guard.getGuardedBalance(merchant, address(0)) == 0, "balance not zeroed");
        require(guard.getMerchant(merchant).pqcNonce == 1, "nonce not incremented");
        require(guard.getMerchant(merchant).totalSettledQOR == amount, "settled QOR mismatch");
    }

    function test_CreatePayAndWithdrawFUSD() public {
        vm.prank(merchant);
        guard.registerMerchant(merchantPayout);

        bytes32 invId = keccak256("inv-fusd-1");
        uint256 amount = 250 * 1e6;

        vm.prank(merchant);
        guard.createInvoice(
            invId,
            address(fusd),
            amount,
            uint64(block.timestamp) + 3600,
            keccak256("fusd-envelope"),
            "qoreseal:v1:fusd"
        );

        vm.startPrank(customer);
        fusd.approve(address(guard), amount);
        guard.payInvoice(invId);
        vm.stopPrank();

        require(guard.getGuardedBalance(merchant, address(fusd)) == amount, "fUSD balance mismatch");

        uint64 deadline = uint64(block.timestamp + 600);
        bytes memory msgToSign =
            guard.getWithdrawMessageToSign(merchant, address(fusd), merchantPayout, amount, 0, deadline);
        bytes memory sig = _sign(MERCHANT_PUBKEY, msgToSign);

        vm.prank(merchant);
        guard.withdrawWithPQC(address(fusd), amount, merchantPayout, deadline, sig);

        require(fusd.balanceOf(merchantPayout) == amount, "payout did not receive fUSD");
        require(guard.getMerchant(merchant).totalSettledFUSD == amount, "settled fUSD mismatch");
    }

    function test_RotatePayoutAddressWithPQC() public {
        vm.prank(merchant);
        guard.registerMerchant(merchantPayout);

        address newPayout = address(0x9999);
        uint64 deadline = uint64(block.timestamp + 600);
        bytes memory msgToSign = guard.getRotatePayoutMessageToSign(merchant, newPayout, 0, deadline);
        bytes memory sig = _sign(MERCHANT_PUBKEY, msgToSign);

        vm.prank(merchant);
        guard.rotatePayoutAddressWithPQC(newPayout, deadline, sig);

        require(guard.getMerchant(merchant).payoutAddress == newPayout, "payout not rotated");
        require(guard.getMerchant(merchant).pqcNonce == 1, "nonce not incremented");
    }

    function test_Revert_ClassicalOnlyOrInvalidSignatureBlocked() public {
        bytes32 invId = keccak256("inv-attack-1");
        _registerAndCreateQorInvoice(invId, 1 ether, 3600);

        vm.prank(customer);
        guard.payInvoice{value: 1 ether}(invId);

        uint64 deadline = uint64(block.timestamp + 600);
        vm.prank(merchant);
        vm.expectRevert(QorePayGuard.InvalidPQCSignature.selector);
        guard.withdrawWithPQC(address(0), 1 ether, attacker, deadline, hex"deadbeef");
    }

    function test_Revert_SimulateClassicalWithdrawAttempt() public {
        vm.prank(merchant);
        guard.registerMerchant(merchantPayout);

        vm.prank(merchant);
        vm.expectRevert(
            abi.encodeWithSelector(
                QorePayGuard.ClassicalKeyInsufficientForPQCAction.selector, merchant, attacker
            )
        );
        guard.simulateClassicalWithdrawAttempt(address(0), 1 ether, attacker);
    }

    function test_Revert_NonceReplayRejected() public {
        bytes32 invId1 = keccak256("inv-replay-1");
        bytes32 invId2 = keccak256("inv-replay-2");
        vm.prank(merchant);
        guard.registerMerchant(merchantPayout);
        vm.startPrank(merchant);
        guard.createInvoice(invId1, address(0), 1 ether, uint64(block.timestamp + 3600), bytes32(0), "");
        guard.createInvoice(invId2, address(0), 1 ether, uint64(block.timestamp + 3600), bytes32(0), "");
        vm.stopPrank();

        vm.startPrank(customer);
        guard.payInvoice{value: 1 ether}(invId1);
        guard.payInvoice{value: 1 ether}(invId2);
        vm.stopPrank();

        uint64 deadline = uint64(block.timestamp + 600);
        bytes memory sig = _sign(
            MERCHANT_PUBKEY,
            guard.getWithdrawMessageToSign(merchant, address(0), merchantPayout, 1 ether, 0, deadline)
        );

        vm.prank(merchant);
        guard.withdrawWithPQC(address(0), 1 ether, merchantPayout, deadline, sig);

        // Replaying the exact same signature fails because pqcNonce incremented to 1
        vm.prank(merchant);
        vm.expectRevert(QorePayGuard.InvalidPQCSignature.selector);
        guard.withdrawWithPQC(address(0), 1 ether, merchantPayout, deadline, sig);
    }

    function test_Revert_ExpiredAuthorizationDeadline() public {
        bytes32 invId = keccak256("inv-deadline-1");
        _registerAndCreateQorInvoice(invId, 1 ether, 3600);

        vm.prank(customer);
        guard.payInvoice{value: 1 ether}(invId);

        uint64 deadline = uint64(block.timestamp + 10);
        bytes memory sig = _sign(
            MERCHANT_PUBKEY,
            guard.getWithdrawMessageToSign(merchant, address(0), merchantPayout, 1 ether, 0, deadline)
        );

        vm.warp(block.timestamp + 20);
        vm.prank(merchant);
        vm.expectRevert(QorePayGuard.AuthorizationExpired.selector);
        guard.withdrawWithPQC(address(0), 1 ether, merchantPayout, deadline, sig);
    }

    function test_Revert_UnregisteredOrUnprovenPqcKey() public {
        vm.prank(attacker);
        vm.expectRevert(QorePayGuard.PQCKeyNotRegistered.selector);
        guard.registerMerchant(attacker);

        vm.prank(unregMerchant);
        vm.expectRevert(QorePayGuard.PQCKeyNotProven.selector);
        guard.registerMerchant(unregMerchant);
    }

    function test_Revert_ReRegisterBlocked() public {
        vm.prank(merchant);
        guard.registerMerchant(merchantPayout);

        vm.prank(merchant);
        vm.expectRevert(QorePayGuard.MerchantAlreadyRegistered.selector);
        guard.registerMerchant(attacker);
    }

    function test_Revert_WrongPaymentAmount() public {
        bytes32 invId = keccak256("inv-amt-1");
        _registerAndCreateQorInvoice(invId, 2 ether, 3600);

        vm.prank(customer);
        vm.expectRevert(QorePayGuard.InvalidPaymentAmount.selector);
        guard.payInvoice{value: 1 ether}(invId);
    }

    function test_Revert_PayCancelledExpiredOrAlreadyPaidInvoice() public {
        vm.prank(merchant);
        guard.registerMerchant(merchantPayout);

        bytes32 invCancel = keccak256("inv-cancel");
        bytes32 invExpired = keccak256("inv-exp");
        bytes32 invPaid = keccak256("inv-paid");

        vm.startPrank(merchant);
        guard.createInvoice(invCancel, address(0), 1 ether, uint64(block.timestamp + 3600), bytes32(0), "");
        guard.createInvoice(invExpired, address(0), 1 ether, uint64(block.timestamp + 50), bytes32(0), "");
        guard.createInvoice(invPaid, address(0), 1 ether, uint64(block.timestamp + 3600), bytes32(0), "");
        guard.cancelInvoice(invCancel);
        vm.stopPrank();

        vm.prank(customer);
        vm.expectRevert(QorePayGuard.InvoiceNotOpen.selector);
        guard.payInvoice{value: 1 ether}(invCancel);

        vm.prank(customer);
        guard.payInvoice{value: 1 ether}(invPaid);

        vm.prank(customer);
        vm.expectRevert(QorePayGuard.InvoiceNotOpen.selector);
        guard.payInvoice{value: 1 ether}(invPaid);

        vm.warp(block.timestamp + 100);
        require(
            guard.getInvoice(invExpired).status == QorePayGuard.InvoiceStatus.Expired,
            "view should report Expired"
        );
        vm.prank(customer);
        vm.expectRevert(QorePayGuard.InvoiceExpired.selector);
        guard.payInvoice{value: 1 ether}(invExpired);
    }

    function test_Revert_ZeroAddressAndZeroAmount() public {
        vm.prank(merchant);
        vm.expectRevert(QorePayGuard.ZeroAddress.selector);
        guard.registerMerchant(address(0));

        vm.prank(merchant);
        guard.registerMerchant(merchantPayout);

        vm.prank(merchant);
        vm.expectRevert(QorePayGuard.ZeroAmount.selector);
        guard.createInvoice(keccak256("inv-zero"), address(0), 0, uint64(block.timestamp + 100), bytes32(0), "");
    }

    function test_ReentrancyBlocked() public {
        ReentrancyAttacker reentrantMerchant = new ReentrancyAttacker(address(guard));
        pqc.setAccount(address(reentrantMerchant), true, true, MERCHANT_PUBKEY);

        vm.prank(address(reentrantMerchant));
        guard.registerMerchant(address(reentrantMerchant));

        bytes32 invId = keccak256("inv-reenter");
        vm.prank(address(reentrantMerchant));
        guard.createInvoice(invId, address(0), 1 ether, uint64(block.timestamp + 3600), bytes32(0), "");

        vm.prank(customer);
        guard.payInvoice{value: 1 ether}(invId);

        // Give extra balance by paying a second invoice so balance check wouldn't stop reentry first
        bytes32 invId2 = keccak256("inv-reenter-2");
        vm.prank(address(reentrantMerchant));
        guard.createInvoice(invId2, address(0), 1 ether, uint64(block.timestamp + 3600), bytes32(0), "");
        vm.prank(customer);
        guard.payInvoice{value: 1 ether}(invId2);

        uint64 deadline = uint64(block.timestamp + 600);
        bytes memory sig0 = _sign(
            MERCHANT_PUBKEY,
            guard.getWithdrawMessageToSign(
                address(reentrantMerchant), address(0), address(reentrantMerchant), 1 ether, 0, deadline
            )
        );
        bytes memory sig1 = _sign(
            MERCHANT_PUBKEY,
            guard.getWithdrawMessageToSign(
                address(reentrantMerchant), address(0), address(reentrantMerchant), 1 ether, 1, deadline
            )
        );

        reentrantMerchant.arm(1 ether, deadline, sig1);
        vm.prank(address(reentrantMerchant));
        guard.withdrawWithPQC(address(0), 1 ether, address(reentrantMerchant), deadline, sig0);

        require(reentrantMerchant.reentryAttempted(), "reentry should have been attempted");
        require(!reentrantMerchant.reentrySucceeded(), "reentry must fail due to nonReentrant");
        require(
            guard.getGuardedBalance(address(reentrantMerchant), address(0)) == 1 ether,
            "second 1 ether must remain untouched"
        );
    }

    function test_QoreSignPrefixCorrectness() public view {
        string memory payload =
            guard.getWithdrawPayload(merchant, address(0), merchantPayout, 123456, 7, 9999999);
        bytes memory fullMsg =
            guard.getWithdrawMessageToSign(merchant, address(0), merchantPayout, 123456, 7, 9999999);

        bytes memory expectedPrefix = bytes("qorechain-msg-v1|qorechain-diana|");
        require(fullMsg.length == expectedPrefix.length + bytes(payload).length, "length mismatch");
        for (uint256 i = 0; i < expectedPrefix.length; i++) {
            require(fullMsg[i] == expectedPrefix[i], "prefix byte mismatch");
        }
        // Payload must NOT start with "qorechain-" per QoreX rules
        bytes memory pBytes = bytes(payload);
        require(pBytes[0] == "Q" && pBytes[1] == "o", "payload must start with QorePayGuard");
    }

    function testFuzz_AmountAndDeadline(uint96 rawAmount, uint32 ttl) public {
        uint256 amount = uint256(rawAmount) + 1;
        uint64 safeTtl = uint64(ttl) + 1;
        vm.deal(customer, amount + 1 ether);

        vm.prank(merchant);
        guard.registerMerchant(merchantPayout);

        bytes32 invId = keccak256(abi.encodePacked("fuzz", amount, safeTtl));
        vm.prank(merchant);
        guard.createInvoice(invId, address(0), amount, uint64(block.timestamp) + safeTtl, bytes32(0), "");

        vm.prank(customer);
        guard.payInvoice{value: amount}(invId);

        require(guard.getGuardedBalance(merchant, address(0)) == amount, "fuzz balance mismatch");
    }
}
