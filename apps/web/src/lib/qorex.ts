import {
  findQorexEip1193,
  discoverQorexEip1193,
  getQorexNative,
  hasCapability,
  isQorexInstalled,
  qorexSignAndBroadcast,
  QOREX_DOWNLOAD_URLS,
  type QorexEip1193Provider,
  type QorexNativeProvider,
  type QorexShieldState,
} from "@qorechain/qorex-types";
import { evmWindowStatus, type EvmWindow } from "@qorechain/evm";
import {
  deriveCanonicalPqKey,
  deriveClassicalKey,
  fromBase64,
  messagePqSignBytes,
  pqSign,
  pqVerify,
  signMessage,
  toHex as qoresignToHex,
  type MessageSignature,
} from "@qorechain/qoresign";
import { fetchPqKeyStatus, verifyMessageWithChain } from "@qorechain/qoresign/network";
import { pqcKeyFromRecoveryCode } from "@qorechain/sdk";
import { getAddress, toHex, type Address, type Hex } from "viem";
import { evmToQor, qorToEvm } from "./bech32";
import { PRIMARY_REST_API, QORE_CHAIN_ID_NATIVE, QORE_EVM_CHAIN_ID } from "./contract";

export { QOREX_DOWNLOAD_URLS };

export interface QoreXConnectionState {
  installed: boolean;
  connected: boolean;
  qorAddress: string;
  evmAddress: Address;
  chainId: string;
  evmChainId: number | null;
  hasPqcKey: boolean;
  pqcAlgorithmId?: number;
  pqcPubkeyBytes: number;
  pqcPossessionProven: boolean;
  evmWindow: EvmWindow | null;
  capabilities: readonly string[];
  signArbitrarySupported: boolean;
  evmProvider: QorexEip1193Provider | null;
  nativeProvider: QorexNativeProvider | null;
  isMockWallet: boolean;
  laneMismatch?: boolean;
}

export interface HybridProofResult {
  txHash: string;
  code: number;
  height?: number;
  shield: QorexShieldState | string;
}

export interface PqcAuthorizationResult {
  payload: string;
  prefixedBytesHex: Hex;
  mlDsaSignatureHex: Hex;
  signatureLength: number;
  signerSource: "qorex-signArbitrary" | "local-recovery-code" | "local-mnemonic";
  chainPreverified: boolean;
  possessionProven: boolean;
}

export function getQorexMobileDeepLink(targetUrl: string): string {
  return `https://link.qore.network/browse?url=${encodeURIComponent(targetUrl)}`;
}

// Minimal protobuf encoder for Cosmos MsgSend (from_address, to_address, amount[{denom, amount}])
function encodeVarint(n: number): number[] {
  const out: number[] = [];
  let v = n >>> 0;
  while (v > 0x7f) {
    out.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  out.push(v);
  return out;
}
function encodeBytesField(fieldNo: number, bytes: number[]): number[] {
  return [(fieldNo << 3) | 2, ...encodeVarint(bytes.length), ...bytes];
}
function encodeUtf8(s: string): number[] {
  return Array.from(new TextEncoder().encode(s));
}
export function encodeMsgSendBytes(from: string, to: string, uqor: string): Uint8Array {
  return Uint8Array.from([
    ...encodeBytesField(1, encodeUtf8(from)),
    ...encodeBytesField(2, encodeUtf8(to)),
    ...encodeBytesField(3, [
      ...encodeBytesField(1, encodeUtf8("uqor")),
      ...encodeBytesField(2, encodeUtf8(uqor)),
    ]),
  ]);
}

export function detectQoreXProviders(): {
  installed: boolean;
  native: QorexNativeProvider | undefined;
  evm: QorexEip1193Provider | undefined;
  isMock: boolean;
} {
  const native = getQorexNative();
  const evm = findQorexEip1193() ?? (typeof window !== "undefined" ? window.qorex?.evm : undefined);
  const isMock =
    typeof window !== "undefined" &&
    Boolean((window as unknown as { __qorexMock?: unknown }).__qorexMock);
  return {
    installed: isQorexInstalled() || Boolean(native) || Boolean(evm),
    native,
    evm,
    isMock,
  };
}

export async function refreshQoreXAccountPosture(
  qorAddress: string,
  restUrl: string = PRIMARY_REST_API
): Promise<{
  hasPqcKey: boolean;
  pqcAlgorithmId?: number;
  pqcPubkeyBytes: number;
  pqcPossessionProven: boolean;
  evmWindow: EvmWindow | null;
}> {
  const [pq, win] = await Promise.all([
    fetchPqKeyStatus({ rest: restUrl, address: qorAddress }).catch(() => ({
      registered: false,
      algorithmId: undefined,
      publicKey: undefined,
      possessionProven: false,
    })),
    evmWindowStatus({ rest: restUrl, address: qorAddress }).catch(() => null),
  ]);

  return {
    hasPqcKey: Boolean(pq.registered),
    pqcAlgorithmId: pq.algorithmId,
    pqcPubkeyBytes: pq.publicKey?.length ?? 0,
    pqcPossessionProven: Boolean(pq.possessionProven),
    evmWindow: win,
  };
}

/**
 * Connect to QoreX (native + EVM providers), derive matching qor1 / 0x addresses,
 * and fetch live ML-DSA-87 + EVM authorization window status from qorechain-diana.
 */
export async function connectQoreX(
  restUrl: string = PRIMARY_REST_API
): Promise<QoreXConnectionState> {
  const native = getQorexNative();
  let evm = findQorexEip1193();
  if (!evm) {
    evm = (await discoverQorexEip1193({ timeoutMs: 300 })) ?? window.qorex?.evm;
  }

  if (!native && !evm) {
    throw new Error(
      "QoreX wallet was not detected. Install the QoreX extension or open this page inside QoreX Mobile."
    );
  }

  let qorAddress = "";
  let evmAddress: Address | null = null;
  let evmChainId: number | null = null;
  let capabilities: readonly string[] = [];
  let nativeDerivedEvm: Address | null = null;

  if (native) {
    await native.enable(QORE_CHAIN_ID_NATIVE);
    const key = await native.getKey(QORE_CHAIN_ID_NATIVE);
    qorAddress = key.bech32Address;
    nativeDerivedEvm = qorToEvm(qorAddress);
    evmAddress = nativeDerivedEvm;
    capabilities = native.capabilities ?? [];
  }

  if (evm) {
    try {
      const chainHex = (await evm.request({ method: "eth_chainId" })) as string;
      evmChainId = Number.parseInt(chainHex, 16);
      const accounts = (await evm.request({ method: "eth_requestAccounts" })) as string[];
      if (accounts?.[0]) {
        evmAddress = getAddress(accounts[0]);
        if (!qorAddress) qorAddress = evmToQor(evmAddress);
      }
      if (evmChainId !== QORE_EVM_CHAIN_ID) {
        await evm
          .request({
            method: "wallet_switchEthereumChain",
            params: [{ chainId: `0x${QORE_EVM_CHAIN_ID.toString(16)}` }],
          })
          .catch(() => undefined);
      }
    } catch {
      // Native connection still succeeds even if EVM prompt was skipped or restricted.
    }
  }

  if (!evmAddress || !qorAddress) {
    throw new Error("Could not resolve QoreChain unified address from QoreX.");
  }

  const laneMismatch = Boolean(
    nativeDerivedEvm && nativeDerivedEvm.toLowerCase() !== evmAddress.toLowerCase()
  );

  const posture = await refreshQoreXAccountPosture(qorAddress, restUrl);
  const signArbitrarySupported = hasCapability(native, "signArbitrary");

  return {
    installed: true,
    connected: true,
    qorAddress,
    evmAddress,
    chainId: QORE_CHAIN_ID_NATIVE,
    evmChainId,
    ...posture,
    capabilities,
    signArbitrarySupported,
    evmProvider: evm ?? null,
    nativeProvider: native ?? null,
    isMockWallet: Boolean(
      typeof window !== "undefined" &&
        (window as unknown as { __qorexMock?: unknown }).__qorexMock
    ),
    laneMismatch,
  };
}

/**
 * Send a real native-lane hybrid-signed proof transaction (secp256k1 + ML-DSA-87)
 * using window.qorex.native.signAndBroadcast.
 */
export async function sendHybridProofTx(params: {
  fromQorAddress: string;
  toQorAddress?: string;
  amountUqor?: string;
  memo: string;
}): Promise<HybridProofResult> {
  const native = getQorexNative();
  if (!native) {
    throw new Error("QoreX native provider is unavailable.");
  }
  const to = (params.toQorAddress ?? params.fromQorAddress).trim();
  const uqor = params.amountUqor ?? "1";
  const msgBytes = encodeMsgSendBytes(params.fromQorAddress, to, uqor);

  const res = await qorexSignAndBroadcast(
    {
      chainId: QORE_CHAIN_ID_NATIVE,
      messages: [
        {
          typeUrl: "/cosmos.bank.v1beta1.MsgSend",
          value: msgBytes,
        },
      ],
      memo: params.memo.slice(0, 250),
    },
    { native }
  );

  return {
    txHash: res.txHash,
    code: res.code,
    height: res.height,
    shield: res.shield,
  };
}

/**
 * Sign an arbitrary authorization payload with QoreX `signArbitrary` when supported,
 * and pre-verify against the account's on-chain ML-DSA-87 key via `@qorechain/qoresign/network`.
 */
export async function signPqcAuthorizationWithQoreX(params: {
  qorAddress: string;
  payload: string;
  restUrl?: string;
}): Promise<PqcAuthorizationResult> {
  if (params.payload.startsWith("qorechain-")) {
    throw new Error("Authorization payload must not start with reserved prefix 'qorechain-'.");
  }
  const native = getQorexNative();
  if (!native) {
    throw new Error("QoreX native provider is not installed.");
  }
  if (!hasCapability(native, "signArbitrary")) {
    throw new Error(
      "Installed QoreX build does not declare 'signArbitrary' capability yet. Use the Local PQC Signer (QRC1 Recovery Code or Mnemonic) below."
    );
  }

  const sigObj = (await (
    native as unknown as {
      signArbitrary: (chainId: string, signer: string, data: string) => Promise<MessageSignature>;
    }
  ).signArbitrary(QORE_CHAIN_ID_NATIVE, params.qorAddress, params.payload)) as MessageSignature;

  if (!sigObj?.pq?.signature) {
    throw new Error("QoreX returned a classical-only signature without ML-DSA-87.");
  }

  const verification = await verifyMessageWithChain({
    rest: params.restUrl ?? PRIMARY_REST_API,
    chainId: QORE_CHAIN_ID_NATIVE,
    signer: params.qorAddress,
    data: params.payload,
    signature: sigObj,
    requirePq: true,
  });

  const sigBytes = fromBase64(sigObj.pq.signature);
  const prefixedBytes = messagePqSignBytes(QORE_CHAIN_ID_NATIVE, params.payload);

  return {
    payload: params.payload,
    prefixedBytesHex: toHex(prefixedBytes),
    mlDsaSignatureHex: `0x${qoresignToHex(sigBytes)}` as Hex,
    signatureLength: sigBytes.length,
    signerSource: "qorex-signArbitrary",
    chainPreverified: true,
    possessionProven: verification.possessionProven,
  };
}

/**
 * In-memory (never persisted) fallback PQC authorization signer using either a QRC1 recovery code
 * or a BIP-39 mnemonic, signing the exact `"qorechain-msg-v1|qorechain-diana|" + payload` bytes
 * with ML-DSA-87 and verifying against the account's on-chain registered ML-DSA-87 key.
 */
export async function signPqcAuthorizationLocally(params: {
  qorAddress: string;
  payload: string;
  recoveryCode?: string;
  mnemonic?: string;
  restUrl?: string;
}): Promise<PqcAuthorizationResult> {
  if (params.payload.startsWith("qorechain-")) {
    throw new Error("Authorization payload must not start with reserved prefix 'qorechain-'.");
  }
  const restUrl = params.restUrl ?? PRIMARY_REST_API;
  const prefixedBytes = messagePqSignBytes(QORE_CHAIN_ID_NATIVE, params.payload);

  if (params.mnemonic?.trim()) {
    const mnemonic = params.mnemonic.trim();
    const classicalKey = deriveClassicalKey({ mnemonic, type: "eth_secp256k1" });
    const pqKey = deriveCanonicalPqKey({ mnemonic, address: params.qorAddress });
    const msgSig = signMessage({
      chainId: QORE_CHAIN_ID_NATIVE,
      signer: params.qorAddress,
      data: params.payload,
      classicalKey,
      pqKey,
    });
    const verification = await verifyMessageWithChain({
      rest: restUrl,
      chainId: QORE_CHAIN_ID_NATIVE,
      signer: params.qorAddress,
      data: params.payload,
      signature: msgSig,
      requirePq: true,
    });
    const sigBytes = fromBase64(msgSig.pq!.signature);
    return {
      payload: params.payload,
      prefixedBytesHex: toHex(prefixedBytes),
      mlDsaSignatureHex: `0x${qoresignToHex(sigBytes)}` as Hex,
      signatureLength: sigBytes.length,
      signerSource: "local-mnemonic",
      chainPreverified: true,
      possessionProven: verification.possessionProven,
    };
  }

  if (params.recoveryCode?.trim()) {
    const pqKey = pqcKeyFromRecoveryCode(params.recoveryCode.trim(), params.qorAddress);
    const status = await fetchPqKeyStatus({ rest: restUrl, address: params.qorAddress });
    if (!status.registered || !status.publicKey) {
      throw new Error(`No ML-DSA-87 key registered on chain for ${params.qorAddress}.`);
    }
    const sigBytes = pqSign(pqKey.secretKey, prefixedBytes);
    // Verify locally against the on-chain registered pubkey before submitting tx
    const valid = pqVerify(status.publicKey, prefixedBytes, sigBytes);
    if (!valid) {
      throw new Error(
        "Recovery code ML-DSA-87 key does not match the ML-DSA-87 key registered on-chain for this address."
      );
    }
    return {
      payload: params.payload,
      prefixedBytesHex: toHex(prefixedBytes),
      mlDsaSignatureHex: `0x${qoresignToHex(sigBytes)}` as Hex,
      signatureLength: sigBytes.length,
      signerSource: "local-recovery-code",
      chainPreverified: true,
      possessionProven: Boolean(status.possessionProven),
    };
  }

  throw new Error("Provide either a QRC1 recovery code or mnemonic to sign locally.");
}
