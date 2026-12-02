// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/// @title IPQCKeyStatus
/// @notice QoreChain post-quantum key registry precompile interface.
///         Active at 0x0000000000000000000000000000000000000a02 on qorechain-diana.
///         Interface verified verbatim from qorechain/build-before-qday workshop-2 (QDayVault.sol)
///         and probed live on qorechain-diana.
interface IPQCKeyStatus {
    /// @notice Query the ML-DSA-87 key registered on-chain for an account.
    /// @param account The 20-byte EVM address (unified with the qor1... native account).
    /// @return registered True if a PQC key is registered for the account.
    /// @return algorithmId Algorithm identifier (1 = ML-DSA-87 / Dilithium5).
    /// @return pubkey The 2592-byte ML-DSA-87 public key.
    /// @return possessionProven True if proof-of-possession was verified at registration.
    function pqcKeyStatus(address account)
        external
        view
        returns (bool registered, uint8 algorithmId, bytes memory pubkey, bool possessionProven);
}
