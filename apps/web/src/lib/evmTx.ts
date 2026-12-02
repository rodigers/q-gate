import {
  createWalletClient,
  encodeFunctionData,
  http,
  type Abi,
  type Address,
  type Hex,
  type PublicClient,
} from "viem";
import { mnemonicToAccount, privateKeyToAccount } from "viem/accounts";
import { isQorexUnsupportedMethodError, type QorexEip1193Provider } from "@qorechain/qorex-types";
import { decodeEvmError } from "@qorechain/evm";
import { PRIMARY_EVM_RPC, qoreChainDiana } from "./contract";

export interface EvmExecutionSignerOptions {
  evmProvider: QorexEip1193Provider | null;
  accountAddress?: Address;
  localPrivateKey?: Hex;
  localMnemonic?: string;
}

/**
 * Executes a contract write transaction against qorechain-diana (9800).
 * Prefers QoreX EVM provider when eth_sendTransaction is supported, and gracefully
 * supports an in-memory EVM key/mnemonic fallback when QoreX 0.3.x returns unsupported method.
 */
export async function executeContractWrite(params: {
  publicClient: PublicClient;
  contractAddress: Address;
  abi: Abi;
  functionName: string;
  args: readonly unknown[];
  value?: bigint;
  signer: EvmExecutionSignerOptions;
}): Promise<{ hash: Hex; signerUsed: string }> {
  const data = encodeFunctionData({
    abi: params.abi,
    functionName: params.functionName,
    args: params.args,
  });

  // 1. In-memory local key override if explicitly provided by user
  if (params.signer.localPrivateKey || params.signer.localMnemonic) {
    const account = params.signer.localPrivateKey
      ? privateKeyToAccount(params.signer.localPrivateKey)
      : mnemonicToAccount(params.signer.localMnemonic!.trim());
    const wallet = createWalletClient({
      account,
      chain: qoreChainDiana,
      transport: http(PRIMARY_EVM_RPC),
    });
    try {
      const hash = await wallet.sendTransaction({
        to: params.contractAddress,
        data,
        value: params.value ?? 0n,
        gas: 1_500_000n,
      });
      await params.publicClient.waitForTransactionReceipt({ hash });
      return { hash, signerUsed: "in-memory-evm-key" };
    } catch (err) {
      const decoded = decodeEvmError(err, params.abi);
      throw new Error(decoded.errorName ? `${decoded.errorName}: ${decoded.message}` : decoded.message);
    }
  }

  // 2. Try QoreX EIP-1193 provider (works in QoreX planned profile / future releases)
  if (params.signer.evmProvider && params.signer.accountAddress) {
    try {
      const hash = (await params.signer.evmProvider.request({
        method: "eth_sendTransaction",
        params: [
          {
            from: params.signer.accountAddress,
            to: params.contractAddress,
            data,
            value: params.value ? `0x${params.value.toString(16)}` : "0x0",
          },
        ],
      })) as Hex;
      await params.publicClient.waitForTransactionReceipt({ hash });
      return { hash, signerUsed: "qorex-evm" };
    } catch (err) {
      if (isQorexUnsupportedMethodError(err)) {
        throw new Error(
          "QoreX 0.3.x does not support eth_sendTransaction yet. Expand 'Session EVM Signer' to sign this EVM transaction with your testnet key (requires an open EVM authorization window)."
        );
      }
      const decoded = decodeEvmError(err, params.abi);
      throw new Error(decoded.errorName ? `${decoded.errorName}: ${decoded.message}` : decoded.message);
    }
  }

  throw new Error("Connect QoreX or provide an in-memory session EVM signer key.");
}
