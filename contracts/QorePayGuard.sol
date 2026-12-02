// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {IPQCVerify} from "./interfaces/IPQCVerify.sol";
import {IPQCKeyStatus} from "./interfaces/IPQCKeyStatus.sol";

/// @title QorePayGuard
/// @notice Non-custodial post-quantum payment gateway, QoreSeal-anchored invoice registry,
///         and ML-DSA-87 guarded merchant settlement vault on QoreChain (qorechain-diana).
/// @dev Even if an attacker compromises a merchant's classical secp256k1 private key,
///      settled balances and payout routing remain locked unless authorized by an ML-DSA-87
///      signature verified on-chain via QoreChain's native precompiles (0x...0a01 / 0x...0a02).
contract QorePayGuard {
    // -------------------------------------------------------------------------
    // Verified QoreChain Precompiles (MUST remain all-lowercase per Solidity EIP-55)
    // -------------------------------------------------------------------------
    address public constant PQC_VERIFY = 0x0000000000000000000000000000000000000a01;
    address public constant PQC_KEY_STATUS = 0x0000000000000000000000000000000000000a02;

    /// @notice QoreSign arbitrary message domain prefix for qorechain-diana.
    string public constant QORE_SIGN_PREFIX = "qorechain-msg-v1|qorechain-diana|";

    /// @notice Testnet fUSD ERC-20 token address (configurable in constructor for unit tests).
    address public immutable fusdToken;

    // -------------------------------------------------------------------------
    // Data Structures
    // -------------------------------------------------------------------------
    struct Merchant {
        bool registered;
        address payoutAddress;
        uint256 pqcNonce;
        uint256 totalInvoices;
        uint256 totalSettledQOR;
        uint256 totalSettledFUSD;
    }

    enum InvoiceStatus {
        None,
        Open,
        Paid,
        Cancelled,
        Expired
    }

    struct Invoice {
        bytes32 id;
        address merchant;
        address token;
        uint256 amount;
        uint64 createdAt;
        uint64 expiresAt;
        bytes32 encryptedEnvelopeHash;
        string envelopeRef;
        address payer;
        uint64 paidAt;
        InvoiceStatus status;
    }

    mapping(address => Merchant) public merchants;
    mapping(address => mapping(address => uint256)) public guardedBalances;
    mapping(bytes32 => Invoice) public invoices;
    mapping(address => bytes32[]) public merchantInvoiceIds;

    uint256 private _reentrancyLock = 1;

    // -------------------------------------------------------------------------
    // Events
    // -------------------------------------------------------------------------
    event MerchantRegistered(address indexed merchant, address indexed payoutAddress);
    event InvoiceCreated(
        bytes32 indexed invoiceId,
        address indexed merchant,
        address indexed token,
        uint256 amount,
        uint64 expiresAt,
        bytes32 encryptedEnvelopeHash,
        string envelopeRef
    );
    event InvoiceCancelled(bytes32 indexed invoiceId, address indexed merchant);
    event InvoicePaid(
        bytes32 indexed invoiceId,
        address indexed merchant,
        address indexed payer,
        address token,
        uint256 amount,
        uint64 paidAt
    );
    event WithdrawalExecuted(
        address indexed merchant,
        address indexed token,
        address indexed to,
        uint256 amount,
        uint256 nonce
    );
    event SettlementAddressRotated(
        address indexed merchant,
        address indexed oldPayout,
        address indexed newPayout,
        uint256 nonce
    );
    event ClassicalAttackBlocked(address indexed merchant, address indexed attackerAddress);

    // -------------------------------------------------------------------------
    // Custom Errors
    // -------------------------------------------------------------------------
    error ZeroAddress();
    error ZeroAmount();
    error InvalidToken();
    error InvalidExpiry();
    error MerchantAlreadyRegistered();
    error MerchantNotRegistered();
    error PQCKeyNotRegistered();
    error PQCKeyNotProven();
    error InvoiceAlreadyExists();
    error InvoiceNotOpen();
    error InvoiceExpired();
    error NotInvoiceMerchant();
    error InvalidPaymentAmount();
    error UnexpectedNativeValue();
    error AuthorizationExpired();
    error InsufficientGuardedBalance();
    error InvalidPQCSignature();
    error NativeTransferFailed();
    error ERC20TransferFailed();
    error ReentrancyGuardReentrantCall();
    error ClassicalKeyInsufficientForPQCAction(address merchant, address attackerAddress);

    // -------------------------------------------------------------------------
    // Modifiers
    // -------------------------------------------------------------------------
    modifier nonReentrant() {
        if (_reentrancyLock != 1) revert ReentrancyGuardReentrantCall();
        _reentrancyLock = 2;
        _;
        _reentrancyLock = 1;
    }

    // -------------------------------------------------------------------------
    // Constructor
    // -------------------------------------------------------------------------
    /// @param fusdToken_ Address of fUSD ERC-20 token (0x97143B771D34ddb9130b807b135Ae675A5a963CA on diana).
    constructor(address fusdToken_) {
        fusdToken = fusdToken_;
    }

    // -------------------------------------------------------------------------
    // Merchant & Invoice Lifecycle
    // -------------------------------------------------------------------------

    /// @notice Register the caller as a QorePay Guard merchant.
    /// @dev Requires an active, possession-proven ML-DSA-87 key in PQC_KEY_STATUS.
    ///      Once registered, payoutAddress can only be rotated via rotatePayoutAddressWithPQC.
    function registerMerchant(address payoutAddress) external {
        if (payoutAddress == address(0)) revert ZeroAddress();
        if (merchants[msg.sender].registered) revert MerchantAlreadyRegistered();

        _requireActivePQCKey(msg.sender);

        merchants[msg.sender] = Merchant({
            registered: true,
            payoutAddress: payoutAddress,
            pqcNonce: 0,
            totalInvoices: 0,
            totalSettledQOR: 0,
            totalSettledFUSD: 0
        });

        emit MerchantRegistered(msg.sender, payoutAddress);
    }

    /// @notice Create a new payment link / invoice anchored with an optional QoreSeal envelope hash.
    function createInvoice(
        bytes32 invoiceId,
        address token,
        uint256 amount,
        uint64 expiresAt,
        bytes32 encryptedEnvelopeHash,
        string calldata envelopeRef
    ) external {
        if (!merchants[msg.sender].registered) revert MerchantNotRegistered();
        if (invoiceId == bytes32(0)) revert ZeroAmount();
        if (invoices[invoiceId].status != InvoiceStatus.None) revert InvoiceAlreadyExists();
        if (amount == 0) revert ZeroAmount();
        if (expiresAt <= block.timestamp) revert InvalidExpiry();
        if (token != address(0) && token.code.length == 0) revert InvalidToken();

        invoices[invoiceId] = Invoice({
            id: invoiceId,
            merchant: msg.sender,
            token: token,
            amount: amount,
            createdAt: uint64(block.timestamp),
            expiresAt: expiresAt,
            encryptedEnvelopeHash: encryptedEnvelopeHash,
            envelopeRef: envelopeRef,
            payer: address(0),
            paidAt: 0,
            status: InvoiceStatus.Open
        });

        merchantInvoiceIds[msg.sender].push(invoiceId);
        merchants[msg.sender].totalInvoices += 1;

        emit InvoiceCreated(
            invoiceId, msg.sender, token, amount, expiresAt, encryptedEnvelopeHash, envelopeRef
        );
    }

    /// @notice Cancel an open invoice created by the calling merchant.
    function cancelInvoice(bytes32 invoiceId) external {
        Invoice storage inv = invoices[invoiceId];
        if (inv.status != InvoiceStatus.Open) revert InvoiceNotOpen();
        if (inv.merchant != msg.sender) revert NotInvoiceMerchant();

        inv.status = InvoiceStatus.Cancelled;
        emit InvoiceCancelled(invoiceId, msg.sender);
    }

    /// @notice Pay an open invoice in native QOR (`address(0)`) or ERC-20 (`fUSD`).
    /// @dev Funds are credited to the merchant's quantum-guarded escrow balance inside this contract.
    function payInvoice(bytes32 invoiceId) external payable nonReentrant {
        Invoice storage inv = invoices[invoiceId];
        if (inv.status != InvoiceStatus.Open) revert InvoiceNotOpen();
        if (block.timestamp > inv.expiresAt) revert InvoiceExpired();

        uint256 amount = inv.amount;
        address token = inv.token;
        address merchant = inv.merchant;

        // Effects before interactions (CEI)
        inv.status = InvoiceStatus.Paid;
        inv.payer = msg.sender;
        uint64 paidAt = uint64(block.timestamp);
        inv.paidAt = paidAt;
        guardedBalances[merchant][token] += amount;

        // Interactions
        if (token == address(0)) {
            if (msg.value != amount) revert InvalidPaymentAmount();
        } else {
            if (msg.value != 0) revert UnexpectedNativeValue();
            _safeTransferFrom(token, msg.sender, address(this), amount);
        }

        emit InvoicePaid(invoiceId, merchant, msg.sender, token, amount, paidAt);
    }

    // -------------------------------------------------------------------------
    // Post-Quantum Guarded Merchant Settlement
    // -------------------------------------------------------------------------

    /// @notice Withdraw settled funds from the merchant's guarded balance.
    /// @dev Requires a valid ML-DSA-87 signature over the domain-separated QoreSign payload.
    function withdrawWithPQC(
        address token,
        uint256 amount,
        address to,
        uint64 deadline,
        bytes calldata mlDsaSignature
    ) external nonReentrant {
        Merchant storage m = merchants[msg.sender];
        if (!m.registered) revert MerchantNotRegistered();
        if (block.timestamp > deadline) revert AuthorizationExpired();
        if (to == address(0)) revert ZeroAddress();
        if (amount == 0) revert ZeroAmount();
        if (guardedBalances[msg.sender][token] < amount) revert InsufficientGuardedBalance();

        bytes memory pubkey = _requireActivePQCKey(msg.sender);

        // Checks-Effects-Interactions: advance nonce and deduct balance before external transfer
        uint256 currentNonce = m.pqcNonce;
        m.pqcNonce = currentNonce + 1;

        bytes memory messageToVerify =
            getWithdrawMessageToSign(msg.sender, token, to, amount, currentNonce, deadline);

        bool valid = IPQCVerify(PQC_VERIFY).pqcVerify(pubkey, mlDsaSignature, messageToVerify);
        if (!valid) revert InvalidPQCSignature();

        guardedBalances[msg.sender][token] -= amount;
        if (token == address(0)) {
            m.totalSettledQOR += amount;
        } else if (token == fusdToken) {
            m.totalSettledFUSD += amount;
        }

        emit WithdrawalExecuted(msg.sender, token, to, amount, currentNonce);

        if (token == address(0)) {
            (bool ok,) = payable(to).call{value: amount}("");
            if (!ok) revert NativeTransferFailed();
        } else {
            _safeTransfer(token, to, amount);
        }
    }

    /// @notice Rotate the merchant's default payout address, protected by ML-DSA-87 verification.
    function rotatePayoutAddressWithPQC(
        address newPayout,
        uint64 deadline,
        bytes calldata mlDsaSignature
    ) external nonReentrant {
        Merchant storage m = merchants[msg.sender];
        if (!m.registered) revert MerchantNotRegistered();
        if (block.timestamp > deadline) revert AuthorizationExpired();
        if (newPayout == address(0)) revert ZeroAddress();

        bytes memory pubkey = _requireActivePQCKey(msg.sender);

        uint256 currentNonce = m.pqcNonce;
        m.pqcNonce = currentNonce + 1;

        bytes memory messageToVerify =
            getRotatePayoutMessageToSign(msg.sender, newPayout, currentNonce, deadline);

        bool valid = IPQCVerify(PQC_VERIFY).pqcVerify(pubkey, mlDsaSignature, messageToVerify);
        if (!valid) revert InvalidPQCSignature();

        address oldPayout = m.payoutAddress;
        m.payoutAddress = newPayout;

        emit SettlementAddressRotated(msg.sender, oldPayout, newPayout, currentNonce);
    }

    /// @notice Live on-chain Q-Day attack simulation entrypoint.
    /// @dev Demonstrates that even when a caller has the merchant's classical EVM address/key,
    ///      invoking PQC_VERIFY without a valid ML-DSA-87 signature rejects on-chain.
    function simulateClassicalWithdrawAttempt(
        address token,
        uint256 amount,
        address attackerAddress
    ) external {
        (bool registered,, bytes memory pubkey,) =
            IPQCKeyStatus(PQC_KEY_STATUS).pqcKeyStatus(msg.sender);
        if (registered && pubkey.length > 0) {
            bytes memory msgToVerify = getWithdrawMessageToSign(
                msg.sender,
                token,
                attackerAddress,
                amount,
                merchants[msg.sender].pqcNonce,
                uint64(block.timestamp + 60)
            );
            // Intentionally query the PQC precompile with an empty classical-only signature.
            bool valid = IPQCVerify(PQC_VERIFY).pqcVerify(pubkey, hex"", msgToVerify);
            if (valid) revert InvalidPQCSignature();
        }
        emit ClassicalAttackBlocked(msg.sender, attackerAddress);
        revert ClassicalKeyInsufficientForPQCAction(msg.sender, attackerAddress);
    }

    // -------------------------------------------------------------------------
    // View Helpers & Deterministic QoreSign Payload Builders
    // -------------------------------------------------------------------------

    /// @notice Returns the invoice details, dynamically resolving Expired status if past expiresAt.
    function getInvoice(bytes32 invoiceId) external view returns (Invoice memory inv) {
        inv = invoices[invoiceId];
        if (inv.status == InvoiceStatus.Open && block.timestamp > inv.expiresAt) {
            inv.status = InvoiceStatus.Expired;
        }
    }

    function getMerchant(address merchant) external view returns (Merchant memory) {
        return merchants[merchant];
    }

    function getMerchantInvoices(address merchant) external view returns (bytes32[] memory) {
        return merchantInvoiceIds[merchant];
    }

    function getGuardedBalance(address merchant, address token) external view returns (uint256) {
        return guardedBalances[merchant][token];
    }

    /// @notice Exact unprefixed human-readable payload passed to QoreX `signArbitrary("qorechain-diana", qorAddr, payload)`.
    /// @dev Does NOT begin with `qorechain-`, per QoreX arbitrary signing rules.
    function getWithdrawPayload(
        address merchant,
        address token,
        address to,
        uint256 amount,
        uint256 nonce,
        uint64 deadline
    ) public view returns (string memory) {
        return string(
            abi.encodePacked(
                "QorePayGuard:WITHDRAW|chainId=",
                _toString(block.chainid),
                "|contract=",
                _toHexString(address(this)),
                "|merchant=",
                _toHexString(merchant),
                "|token=",
                _toHexString(token),
                "|to=",
                _toHexString(to),
                "|amount=",
                _toString(amount),
                "|nonce=",
                _toString(nonce),
                "|deadline=",
                _toString(deadline)
            )
        );
    }

    /// @notice Exact prefixed bytes ("qorechain-msg-v1|qorechain-diana|" + payload) verified by PQC_VERIFY.
    function getWithdrawMessageToSign(
        address merchant,
        address token,
        address to,
        uint256 amount,
        uint256 nonce,
        uint64 deadline
    ) public view returns (bytes memory) {
        return abi.encodePacked(
            QORE_SIGN_PREFIX, getWithdrawPayload(merchant, token, to, amount, nonce, deadline)
        );
    }

    /// @notice Exact unprefixed human-readable payload for rotating a merchant's payout address.
    function getRotatePayoutPayload(
        address merchant,
        address newPayout,
        uint256 nonce,
        uint64 deadline
    ) public view returns (string memory) {
        return string(
            abi.encodePacked(
                "QorePayGuard:ROTATE_PAYOUT|chainId=",
                _toString(block.chainid),
                "|contract=",
                _toHexString(address(this)),
                "|merchant=",
                _toHexString(merchant),
                "|newPayout=",
                _toHexString(newPayout),
                "|nonce=",
                _toString(nonce),
                "|deadline=",
                _toString(deadline)
            )
        );
    }

    /// @notice Exact prefixed bytes ("qorechain-msg-v1|qorechain-diana|" + payload) verified by PQC_VERIFY.
    function getRotatePayoutMessageToSign(
        address merchant,
        address newPayout,
        uint256 nonce,
        uint64 deadline
    ) public view returns (bytes memory) {
        return abi.encodePacked(
            QORE_SIGN_PREFIX, getRotatePayoutPayload(merchant, newPayout, nonce, deadline)
        );
    }

    // -------------------------------------------------------------------------
    // Internal Helpers
    // -------------------------------------------------------------------------

    function _requireActivePQCKey(address account) internal view returns (bytes memory pubkey) {
        bool registered;
        bool proven;
        (registered,, pubkey, proven) = IPQCKeyStatus(PQC_KEY_STATUS).pqcKeyStatus(account);
        if (!registered || pubkey.length == 0) revert PQCKeyNotRegistered();
        if (!proven) revert PQCKeyNotProven();
    }

    function _safeTransfer(address token, address to, uint256 amount) internal {
        (bool ok, bytes memory data) =
            token.call(abi.encodeWithSelector(0xa9059cbb, to, amount)); // transfer(address,uint256)
        if (!ok || (data.length != 0 && !abi.decode(data, (bool)))) {
            revert ERC20TransferFailed();
        }
    }

    function _safeTransferFrom(address token, address from, address to, uint256 amount) internal {
        (bool ok, bytes memory data) =
            token.call(abi.encodeWithSelector(0x23b872dd, from, to, amount)); // transferFrom(address,address,uint256)
        if (!ok || (data.length != 0 && !abi.decode(data, (bool)))) {
            revert ERC20TransferFailed();
        }
    }

    function _toString(uint256 value) internal pure returns (string memory) {
        if (value == 0) return "0";
        uint256 temp = value;
        uint256 digits;
        while (temp != 0) {
            digits++;
            temp /= 10;
        }
        bytes memory buffer = new bytes(digits);
        while (value != 0) {
            digits -= 1;
            buffer[digits] = bytes1(uint8(48 + uint256(value % 10)));
            value /= 10;
        }
        return string(buffer);
    }

    function _toHexString(address addr) internal pure returns (string memory) {
        bytes20 data = bytes20(addr);
        bytes memory hexChars = "0123456789abcdef";
        bytes memory str = new bytes(42);
        str[0] = "0";
        str[1] = "x";
        for (uint256 i = 0; i < 20; i++) {
            uint8 b = uint8(data[i]);
            str[2 + i * 2] = hexChars[b >> 4];
            str[3 + i * 2] = hexChars[b & 0x0f];
        }
        return string(str);
    }
}
