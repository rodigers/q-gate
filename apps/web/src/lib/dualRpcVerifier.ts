import type { Address, Hex } from "viem";
import {
  PRIMARY_EVM_RPC,
  PRIMARY_REST_API,
  SECONDARY_EVM_RPC,
  SECONDARY_REST_API,
  QORE_CHAIN_ID_NATIVE,
  createQorePublicClient,
  readInvoice,
  type OnChainInvoice,
} from "./contract";

export const MLDSA87_SIG_BYTES = 4627;

export interface NodeChainProbe {
  nodeLabel: string;
  restUrl: string;
  evmRpcUrl: string;
  reachable: boolean;
  height: number | null;
  evmBlockNumber: number | null;
  error?: string;
}

export interface TxVerificationSnapshot {
  kind: "native-cosmos" | "evm-tx";
  hash: string;
  height: string | null;
  timestamp: string | null;
  success: boolean;
  memo?: string;
  messages?: string[];
  pqcHybridPresent: boolean;
  pqcSignatureBytes: number;
  pqcAlgorithmId: string | null;
  pqcHybridVerifiedEvent: boolean;
  pqcVerifiedAddress: string | null;
  evmFrom?: string;
  evmTo?: string | null;
  evmGasUsed?: string;
  rawSummary: Record<string, unknown>;
}

export interface DualRpcVerificationReport {
  query: string;
  queryType: "tx-hash" | "invoice-id";
  checkedAtIso: string;
  chainId: string;
  primaryNode: NodeChainProbe;
  secondaryNode: NodeChainProbe;
  txPrimary: TxVerificationSnapshot | null;
  txSecondary: TxVerificationSnapshot | null;
  invoicePrimary: OnChainInvoice | null;
  invoiceSecondary: OnChainInvoice | null;
  consensusMatched: boolean;
  mismatchReasons: string[];
}

function decodeBase64Len(b64?: string): number {
  if (!b64) return 0;
  try {
    return atob(b64).length;
  } catch {
    return 0;
  }
}

async function fetchJsonWithTimeout(url: string, init?: RequestInit, timeoutMs = 8000): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function probeNode(
  nodeLabel: string,
  restUrl: string,
  evmRpcUrl: string
): Promise<NodeChainProbe> {
  try {
    const [statusJson, evmBlockJson] = await Promise.all([
      fetchJsonWithTimeout(`${restUrl}/cosmos/base/node/v1beta1/status`),
      fetchJsonWithTimeout(evmRpcUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // Plain eth_blockNumber — never pass stateOverride
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_blockNumber", params: [] }),
      }),
    ]);
    return {
      nodeLabel,
      restUrl,
      evmRpcUrl,
      reachable: true,
      height: statusJson?.height ? Number(statusJson.height) : null,
      evmBlockNumber: evmBlockJson?.result ? Number.parseInt(evmBlockJson.result, 16) : null,
    };
  } catch (err) {
    return {
      nodeLabel,
      restUrl,
      evmRpcUrl,
      reachable: false,
      height: null,
      evmBlockNumber: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

async function fetchTxFromNode(
  restUrl: string,
  evmRpcUrl: string,
  hashInput: string
): Promise<TxVerificationSnapshot | null> {
  const cleanNoPrefix = hashInput.trim().replace(/^0x/i, "").toUpperCase();
  const with0x = `0x${cleanNoPrefix.toLowerCase()}` as Hex;

  // 1. Try native Cosmos tx lookup first
  try {
    const data = await fetchJsonWithTimeout(`${restUrl}/cosmos/tx/v1beta1/txs/${cleanNoPrefix}`);
    const r = data?.tx_response;
    const tx = data?.tx;
    if (r && tx) {
      const exts = [
        ...(tx.body?.extension_options ?? []),
        ...(tx.body?.non_critical_extension_options ?? []),
      ];
      const hyb = exts.find((x: any) => String(x?.["@type"] ?? "").includes("PQCHybridSignature"));
      const verifyEvents = (r.events ?? []).filter((e: any) => e.type === "pqc_hybrid_verify");
      const attrs = verifyEvents.flatMap((e: any) => e.attributes ?? []);
      const verifiedAttr = attrs.find((a: any) => a.key === "status" && a.value === "verified");
      const addrAttr = attrs.find((a: any) => a.key === "address");
      const sigBytes = decodeBase64Len(hyb?.pqc_signature);

      return {
        kind: "native-cosmos",
        hash: r.txhash,
        height: String(r.height ?? ""),
        timestamp: r.timestamp ?? null,
        success: Number(r.code) === 0,
        memo: tx.body?.memo ?? "",
        messages: (tx.body?.messages ?? []).map((m: any) => String(m["@type"] ?? "")),
        pqcHybridPresent: Boolean(hyb),
        pqcSignatureBytes: sigBytes,
        pqcAlgorithmId: hyb?.algorithm_id ? String(hyb.algorithm_id) : null,
        pqcHybridVerifiedEvent: Boolean(verifiedAttr),
        pqcVerifiedAddress: addrAttr?.value ?? null,
        rawSummary: {
          code: r.code,
          gasUsed: r.gas_used,
          txhash: r.txhash,
          height: r.height,
        },
      };
    }
  } catch {
    // Fall through to EVM transaction receipt lookup
  }

  // 2. Try EVM JSON-RPC receipt lookup (no stateOverride)
  try {
    const client = createQorePublicClient(evmRpcUrl);
    const [tx, receipt] = await Promise.all([
      client.getTransaction({ hash: with0x }),
      client.getTransactionReceipt({ hash: with0x }),
    ]);
    const block = await client.getBlock({ blockNumber: receipt.blockNumber }).catch(() => null);
    return {
      kind: "evm-tx",
      hash: receipt.transactionHash,
      height: receipt.blockNumber.toString(),
      timestamp: block ? new Date(Number(block.timestamp) * 1000).toISOString() : null,
      success: receipt.status === "success",
      pqcHybridPresent: false,
      pqcSignatureBytes: 0,
      pqcAlgorithmId: null,
      pqcHybridVerifiedEvent: false,
      pqcVerifiedAddress: null,
      evmFrom: tx.from,
      evmTo: tx.to,
      evmGasUsed: receipt.gasUsed.toString(),
      rawSummary: {
        transactionHash: receipt.transactionHash,
        blockNumber: receipt.blockNumber.toString(),
        status: receipt.status,
        from: tx.from,
        to: tx.to,
        gasUsed: receipt.gasUsed.toString(),
      },
    };
  } catch {
    return null;
  }
}

export async function verifyByTxHashDualRpc(
  txHash: string,
  endpoints = {
    primaryRest: PRIMARY_REST_API,
    secondaryRest: SECONDARY_REST_API,
    primaryEvm: PRIMARY_EVM_RPC,
    secondaryEvm: SECONDARY_EVM_RPC,
  }
): Promise<DualRpcVerificationReport> {
  const [primaryNode, secondaryNode, txPrimary, txSecondary] = await Promise.all([
    probeNode("Primary Diana Node", endpoints.primaryRest, endpoints.primaryEvm),
    probeNode("Secondary Diana Node", endpoints.secondaryRest, endpoints.secondaryEvm),
    fetchTxFromNode(endpoints.primaryRest, endpoints.primaryEvm, txHash),
    fetchTxFromNode(endpoints.secondaryRest, endpoints.secondaryEvm, txHash),
  ]);

  const mismatchReasons: string[] = [];
  if (!primaryNode.reachable) mismatchReasons.push("Primary node unreachable");
  if (!secondaryNode.reachable) mismatchReasons.push("Secondary node unreachable");
  if (!txPrimary) mismatchReasons.push("Transaction not found on primary node");
  if (!txSecondary) mismatchReasons.push("Transaction not found on secondary node");

  if (txPrimary && txSecondary) {
    if (txPrimary.hash.toLowerCase() !== txSecondary.hash.toLowerCase()) {
      mismatchReasons.push("Transaction hash mismatch across nodes");
    }
    if (txPrimary.success !== txSecondary.success) {
      mismatchReasons.push("Execution status mismatch across nodes");
    }
    if (txPrimary.height !== txSecondary.height) {
      mismatchReasons.push("Block height mismatch across nodes");
    }
    if (txPrimary.pqcHybridVerifiedEvent !== txSecondary.pqcHybridVerifiedEvent) {
      mismatchReasons.push("pqc_hybrid_verify event mismatch across nodes");
    }
  }

  return {
    query: txHash,
    queryType: "tx-hash",
    checkedAtIso: new Date().toISOString(),
    chainId: QORE_CHAIN_ID_NATIVE,
    primaryNode,
    secondaryNode,
    txPrimary,
    txSecondary,
    invoicePrimary: null,
    invoiceSecondary: null,
    consensusMatched:
      primaryNode.reachable &&
      secondaryNode.reachable &&
      Boolean(txPrimary) &&
      Boolean(txSecondary) &&
      mismatchReasons.length === 0,
    mismatchReasons,
  };
}

export async function verifyByInvoiceIdDualRpc(
  invoiceId: Hex,
  contractAddress: Address,
  endpoints = {
    primaryRest: PRIMARY_REST_API,
    secondaryRest: SECONDARY_REST_API,
    primaryEvm: PRIMARY_EVM_RPC,
    secondaryEvm: SECONDARY_EVM_RPC,
  }
): Promise<DualRpcVerificationReport> {
  const client1 = createQorePublicClient(endpoints.primaryEvm);
  const client2 = createQorePublicClient(endpoints.secondaryEvm);

  const [primaryNode, secondaryNode, invoicePrimary, invoiceSecondary] = await Promise.all([
    probeNode("Primary Diana Node", endpoints.primaryRest, endpoints.primaryEvm),
    probeNode("Secondary Diana Node", endpoints.secondaryRest, endpoints.secondaryEvm),
    readInvoice(client1, contractAddress, invoiceId).catch(() => null),
    readInvoice(client2, contractAddress, invoiceId).catch(() => null),
  ]);

  const mismatchReasons: string[] = [];
  if (!primaryNode.reachable) mismatchReasons.push("Primary node unreachable");
  if (!secondaryNode.reachable) mismatchReasons.push("Secondary node unreachable");
  if (!invoicePrimary || invoicePrimary.status === 0) {
    mismatchReasons.push("Invoice not found on primary node");
  }
  if (!invoiceSecondary || invoiceSecondary.status === 0) {
    mismatchReasons.push("Invoice not found on secondary node");
  }
  if (invoicePrimary && invoiceSecondary && invoicePrimary.status !== 0 && invoiceSecondary.status !== 0) {
    if (invoicePrimary.status !== invoiceSecondary.status) {
      mismatchReasons.push("Invoice status mismatch between nodes");
    }
    if (invoicePrimary.amount !== invoiceSecondary.amount) {
      mismatchReasons.push("Invoice amount mismatch between nodes");
    }
    if (invoicePrimary.merchant.toLowerCase() !== invoiceSecondary.merchant.toLowerCase()) {
      mismatchReasons.push("Invoice merchant mismatch between nodes");
    }
    if (
      invoicePrimary.encryptedEnvelopeHash.toLowerCase() !==
      invoiceSecondary.encryptedEnvelopeHash.toLowerCase()
    ) {
      mismatchReasons.push("Encrypted envelope hash mismatch between nodes");
    }
  }

  return {
    query: invoiceId,
    queryType: "invoice-id",
    checkedAtIso: new Date().toISOString(),
    chainId: QORE_CHAIN_ID_NATIVE,
    primaryNode,
    secondaryNode,
    txPrimary: null,
    txSecondary: null,
    invoicePrimary,
    invoiceSecondary,
    consensusMatched:
      primaryNode.reachable &&
      secondaryNode.reachable &&
      Boolean(invoicePrimary && invoicePrimary.status !== 0) &&
      Boolean(invoiceSecondary && invoiceSecondary.status !== 0) &&
      mismatchReasons.length === 0,
    mismatchReasons,
  };
}
