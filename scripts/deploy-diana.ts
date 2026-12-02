import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { StargateClient } from "@cosmjs/stargate";
import { evmWindowCost, evmWindowStatus } from "@qorechain/evm";
import { deriveClassicalKey } from "@qorechain/qoresign";
import {
  EthNativeSigner,
  buildRegisterPqcKeyMsg,
  deriveUnifiedAccount,
  fetchPqcStatus,
  getNetwork,
  isValidRecoveryCode,
  openEvmWindowMsg,
  signProofOfPossession,
  unifiedAccountFromSeed,
  type UnifiedAccount,
} from "@qorechain/sdk";
import {
  createPublicClient,
  createWalletClient,
  defineChain,
  formatEther,
  http,
  type Abi,
  type Address,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";

export const FUSD_DIANA: Address = "0x97143B771D34ddb9130b807b135Ae675A5a963CA";
export const PRIMARY_REST = process.env.QORE_REST_URL?.trim() || "https://api-testnet.qore.host";
export const PRIMARY_RPC = process.env.QORE_RPC_URL?.trim() || "https://rpc-testnet.qore.host";
export const PRIMARY_EVM_RPC = process.env.QORE_EVM_RPC_URL?.trim() || "https://evm-testnet.qore.host";

export const dianaChain = defineChain({
  id: 9800,
  name: "QoreChain Testnet",
  nativeCurrency: { name: "QOR", symbol: "QOR", decimals: 18 },
  rpcUrls: { default: { http: [PRIMARY_EVM_RPC] } },
});

export async function resolveDeployerAccount(): Promise<{
  unified: UnifiedAccount;
  evmAccount: ReturnType<typeof privateKeyToAccount>;
}> {
  const mnemonic = process.env.QORE_MNEMONIC?.trim();
  if (mnemonic) {
    const unified = await deriveUnifiedAccount(mnemonic, 0);
    const classical = deriveClassicalKey({ mnemonic, type: "eth_secp256k1" });
    const evmAccount = privateKeyToAccount(`0x${Buffer.from(classical.privateKey).toString("hex")}` as Hex);
    return { unified, evmAccount };
  }
  const pk = process.env.PRIVATE_KEY?.trim() as Hex | undefined;
  const recoveryCode = process.env.QORE_PQC_RECOVERY_CODE?.trim();
  if (!pk || !/^0x[0-9a-fA-F]{64}$/.test(pk)) {
    throw new Error("Set QORE_MNEMONIC or PRIVATE_KEY + QORE_PQC_RECOVERY_CODE in .env");
  }
  if (!recoveryCode || !isValidRecoveryCode(recoveryCode)) {
    throw new Error("Set valid QORE_PQC_RECOVERY_CODE (QRC1-...) alongside PRIVATE_KEY");
  }
  const unified = await unifiedAccountFromSeed(Uint8Array.from(Buffer.from(pk.slice(2), "hex")), {
    recoveryCode,
  });
  return { unified, evmAccount: privateKeyToAccount(pk) };
}

async function fetchAccountSeq(rest: string, address: string): Promise<{ accountNumber: bigint; sequence: bigint }> {
  const res = await fetch(`${rest}/cosmos/auth/v1beta1/accounts/${address}`);
  if (!res.ok) {
    throw new Error(`Account ${address} not found on ${rest} (HTTP ${res.status}). Fund it from faucet first.`);
  }
  const body = (await res.json()) as { account?: Record<string, unknown> };
  const base = (body.account?.base_account ?? body.account ?? {}) as Record<string, string>;
  return {
    accountNumber: BigInt(base.account_number ?? "0"),
    sequence: BigInt(base.sequence ?? "0"),
  };
}

async function broadcastNative(
  unified: UnifiedAccount,
  mode: "classical" | "hybrid",
  messages: Parameters<EthNativeSigner["sign"]>[0]["messages"],
  memo = ""
): Promise<string> {
  const net = getNetwork("testnet");
  const { accountNumber, sequence } = await fetchAccountSeq(PRIMARY_REST, unified.cosmos);
  const signer = new EthNativeSigner(unified, { signMode: mode, rest: PRIMARY_REST });
  const client = await StargateClient.connect(PRIMARY_RPC);
  try {
    const res = await signer.signAndBroadcast(client, {
      chainId: net.chainId,
      accountNumber,
      sequence,
      fee: { amount: [{ denom: "uqor", amount: "120000" }], gas: "900000" },
      messages,
      memo,
    });
    if (res.code !== 0) {
      throw new Error(`Native tx failed with code ${res.code}: ${res.rawLog ?? ""}`);
    }
    for (let i = 0; i < 30; i++) {
      const txRes = await fetch(`${PRIMARY_REST}/cosmos/tx/v1beta1/txs/${res.transactionHash}`);
      if (txRes.ok) {
        const txBody = (await txRes.json()) as { tx_response?: { code?: number; raw_log?: string } };
        if (txBody.tx_response) {
          if (txBody.tx_response.code !== 0) {
            throw new Error(`Native tx reverted in block: ${txBody.tx_response.raw_log ?? ""}`);
          }
          return res.transactionHash;
        }
      }
      await new Promise((r) => setTimeout(r, 1500));
    }
    return res.transactionHash;
  } finally {
    client.disconnect();
  }
}

async function main() {
  const { unified, evmAccount } = await resolveDeployerAccount();
  const publicClient = createPublicClient({ chain: dianaChain, transport: http(PRIMARY_EVM_RPC) });
  const walletClient = createWalletClient({
    account: evmAccount,
    chain: dianaChain,
    transport: http(PRIMARY_EVM_RPC),
  });

  const balance = await publicClient.getBalance({ address: evmAccount.address });
  console.log(`Deployer EVM: ${evmAccount.address}`);
  console.log(`Deployer QOR: ${unified.cosmos}`);
  console.log(`Balance:      ${formatEther(balance)} QOR`);
  if (balance === 0n) {
    throw new Error(`Zero QOR balance for ${unified.cosmos}. Fund via https://dashboard.qorechain.io/faucet`);
  }

  // 1. Ensure ML-DSA-87 key is registered on-chain
  const pqc = await fetchPqcStatus({ rest: PRIMARY_REST, address: unified.cosmos });
  if (!pqc.registered) {
    console.log("Registering ML-DSA-87 key on-chain...");
    const pop = signProofOfPossession({
      chainId: "qorechain-diana",
      account: unified.cosmos,
      keypair: unified.pqc,
    });
    const regTx = await broadcastNative(unified, "classical", [
      buildRegisterPqcKeyMsg(unified.cosmos, { pqcKeypair: unified.pqc, proofOfPossession: pop }),
    ]);
    console.log(`ML-DSA-87 key registered: ${regTx}`);
    await new Promise((r) => setTimeout(r, 4000));
  } else {
    console.log("ML-DSA-87 key: already registered");
  }

  // 2. Ensure an UNSCOPED EVM authorization window is open BEFORE deploying
  // (Per Negative Constraint: scoped allowedTargets rejects contract creation)
  const win = await evmWindowStatus({ rest: PRIMARY_REST, address: unified.cosmos });
  if (!win.live || win.remainingTxs < 3n || win.allowedTargets.length > 0) {
    console.log("Opening unscoped EVM authorization window for deployment...");
    const maxTxs = 12n;
    const perTx = evmWindowCost({ gas: 5_000_000n, maxFeePerGas: 250_000_000_000n, value: 100_000_000_000_000_000n });
    const msg = openEvmWindowMsg({
      sender: unified.cosmos,
      blocks: 1200n,
      maxTxs,
      maxValue: perTx * maxTxs,
    });
    const winTx = await broadcastNative(unified, "hybrid", [msg], "QorePayGuard Deploy Window");
    console.log(`EVM window opened: ${winTx}`);
    await new Promise((r) => setTimeout(r, 2000));
  } else {
    console.log(`EVM window live: ${win.remainingTxs} txs, ${win.remainingBlocks} blocks remaining`);
  }

  // 3. Load compiled QorePayGuard artifact
  const artifactPath = path.resolve("artifacts/contracts/QorePayGuard.sol/QorePayGuard.json");
  if (!existsSync(artifactPath)) {
    throw new Error("Run `pnpm build` first to compile QorePayGuard.sol.");
  }
  const artifact = JSON.parse(readFileSync(artifactPath, "utf8")) as {
    abi: Abi;
    bytecode: Hex;
  };

  console.log("Deploying QorePayGuard.sol to qorechain-diana (9800)...");
  const deployTxHash = await walletClient.deployContract({
    abi: artifact.abi,
    bytecode: artifact.bytecode,
    args: [FUSD_DIANA],
    gas: 4_800_000n,
  });
  console.log(`Deploy tx sent: ${deployTxHash}`);
  const receipt = await publicClient.waitForTransactionReceipt({ hash: deployTxHash });
  if (receipt.status !== "success" || !receipt.contractAddress) {
    throw new Error(`Deployment reverted in tx ${deployTxHash}`);
  }
  console.log(`QorePayGuard deployed at: ${receipt.contractAddress}`);

  mkdirSync("deployments", { recursive: true });
  const outPath = path.resolve("deployments/qorechain-diana.json");
  const existing = existsSync(outPath) ? JSON.parse(readFileSync(outPath, "utf8")) : {};
  const payload = {
    ...existing,
    network: "qorechain-diana",
    evmChainId: 9800,
    contractAddress: receipt.contractAddress,
    fusdToken: FUSD_DIANA,
    deployerEvm: evmAccount.address,
    deployerQor: unified.cosmos,
    deployTxHash,
    deployBlockNumber: receipt.blockNumber.toString(),
    deployedAtIso: new Date().toISOString(),
    compiler: {
      solc: "0.8.28",
      optimizerEnabled: true,
      optimizerRuns: 200,
      evmVersion: "paris",
    },
  };
  writeFileSync(outPath, JSON.stringify(payload, null, 2));
  console.log(`Saved deployment artifact to ${outPath}`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}
