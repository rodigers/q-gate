// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/// @title IPQCVerify
/// @notice QoreChain post-quantum signature verification precompile interface.
///         Active at 0x0000000000000000000000000000000000000a01 on qorechain-diana.
///         Interface verified verbatim from qorechain/build-before-qday workshop-2 (QDayVault.sol).
interface IPQCVerify {
    /// @notice Verify an ML-DSA-87 (NIST FIPS 204) signature: 2592-byte pubkey, 4627-byte signature.
    /// @param pubkey The registered ML-DSA-87 public key bytes.
    /// @param signature The ML-DSA-87 signature bytes.
    /// @param message The exact message bytes that were signed.
    /// @return valid True if the ML-DSA-87 signature is valid for the pubkey and message.
    function pqcVerify(bytes calldata pubkey, bytes calldata signature, bytes calldata message)
        external
        view
        returns (bool valid);
}
