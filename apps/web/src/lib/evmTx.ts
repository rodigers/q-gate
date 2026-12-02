import {
  createWalletClient,
  encodeFunctionData,
  getAddress,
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

export function isQorexCoin118Error(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return /coin 118|add an ethereum account \(coin 60\)|cannot send on qorechain's evm lane/i.test(
    msg
  );
}

/**
 * Executes a contract write transaction against qorechain-diana (9800).
 * Prefers QoreX EVM provider when eth_sendTransaction is supported, and gracefully
 * supports an in-memory EVM key/mnemonic fallback when QoreX returns unsupported method
 * or when the active QoreX account is a Cosmos coin-118 key.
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

  // 2. Try QoreX EIP-1193 provider (synchronizes live active eth_accounts first)
  if (params.signer.evmProvider && params.signer.accountAddress) {
    let activeFrom = params.signer.accountAddress;
    try {
      const liveAccounts = (await params.signer.evmProvider.request({
        method: "eth_accounts",
      })) as string[];
      if (liveAccounts?.[0]) {
        activeFrom = getAddress(liveAccounts[0]);
      }
    } catch {
      // Keep previously resolved accountAddress
    }

    try {
      const hash = (await params.signer.evmProvider.request({
        method: "eth_sendTransaction",
        params: [
          {
            from: activeFrom,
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
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("qgate:open-session-signer"));
        }
        throw new Error(
          "This QoreX build does not support eth_sendTransaction yet. Use 'Session EVM / ML-DSA-87 Signer' above to sign with your testnet key."
        );
      }
      if (isQorexCoin118Error(err)) {
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("qgate:open-session-signer"));
        }
        throw new Error(
          "Your active account in QoreX uses a Cosmos (coin 118) key, so QoreX blocks EVM transactions on it. Either switch to your Ethereum (coin 60) account inside QoreX (e.g. qor1ca6u…a4zx) and click Refresh, OR enter your testnet key in 'Session EVM / ML-DSA-87 Signer' above."
        );
      }
      const decoded = decodeEvmError(err, params.abi);
      throw new Error(decoded.errorName ? `${decoded.errorName}: ${decoded.message}` : decoded.message);
    }
  }

  throw new Error("Connect QoreX or provide an in-memory session EVM signer key.");
}
