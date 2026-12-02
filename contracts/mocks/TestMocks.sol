// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/// @notice Mock QoreChain PQC precompile for local Hardhat/Foundry EVM testing.
///         Matches workshop-2 QDayVault.t.sol mock pattern: a signature is valid
///         when keccak256(signature) == keccak256(abi.encodePacked(keccak256("ok", pubkey, message))).
contract MockPqcPrecompile {
    mapping(address => bool) public registered;
    mapping(address => bool) public proven;
    mapping(address => bytes) public keys;

    function setAccount(address account, bool registered_, bool proven_, bytes calldata key_) external {
        registered[account] = registered_;
        proven[account] = proven_;
        keys[account] = key_;
    }

    function pqcVerify(bytes calldata pubkey, bytes calldata signature, bytes calldata message)
        external
        pure
        returns (bool)
    {
        if (signature.length == 0) return false;
        bytes32 expected = keccak256(abi.encodePacked("ok", pubkey, message));
        return keccak256(signature) == keccak256(abi.encodePacked(expected));
    }

    function pqcKeyStatus(address account)
        external
        view
        returns (bool, uint8, bytes memory, bool)
    {
        bool reg = registered[account];
        return (reg, 1, reg ? keys[account] : bytes(""), proven[account]);
    }
}

/// @notice Minimal 6-decimal ERC-20 mock matching testnet fUSD.
contract MockFUSD {
    string public constant name = "Fest USD";
    string public constant symbol = "fUSD";
    uint8 public constant decimals = 6;

    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    function mint(address to, uint256 amount) external {
        balanceOf[to] += amount;
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        return true;
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        require(balanceOf[msg.sender] >= amount, "INSUFFICIENT_BALANCE");
        balanceOf[msg.sender] -= amount;
        balanceOf[to] += amount;
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        require(balanceOf[from] >= amount, "INSUFFICIENT_BALANCE");
        require(allowance[from][msg.sender] >= amount, "INSUFFICIENT_ALLOWANCE");
        allowance[from][msg.sender] -= amount;
        balanceOf[from] -= amount;
        balanceOf[to] += amount;
        return true;
    }
}

interface IQorePayGuardTarget {
    function withdrawWithPQC(
        address token,
        uint256 amount,
        address to,
        uint64 deadline,
        bytes calldata mlDsaSignature
    ) external;
}

/// @notice Reentrancy attacker contract targeting withdrawWithPQC native QOR callback.
contract ReentrancyAttacker {
    IQorePayGuardTarget public target;
    bool public attacking;
    bool public reentryAttempted;
    bool public reentrySucceeded;

    bytes public cachedSig;
    uint256 public cachedAmount;
    uint64 public cachedDeadline;

    constructor(address target_) {
        target = IQorePayGuardTarget(target_);
    }

    function arm(uint256 amount, uint64 deadline, bytes calldata sig) external {
        cachedAmount = amount;
        cachedDeadline = deadline;
        cachedSig = sig;
        attacking = true;
    }

    receive() external payable {
        if (attacking) {
            attacking = false;
            reentryAttempted = true;
            (bool ok,) = address(target).call(
                abi.encodeWithSelector(
                    IQorePayGuardTarget.withdrawWithPQC.selector,
                    address(0),
                    cachedAmount,
                    address(this),
                    cachedDeadline,
                    cachedSig
                )
            );
            reentrySucceeded = ok;
        }
    }
}
