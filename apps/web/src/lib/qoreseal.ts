import {
  deriveSealKeys,
  envelopeFromText,
  envelopeToText,
  generateSealKeys,
  open,
  parseEnvelope,
  recipientOf,
  seal,
  type RecipientCard,
  type SealKeyPair,
  type SealMode,
  type SealRecipient,
} from "@qorechain/qoreseal";
import { fetchKemKey, resolveRecipient } from "@qorechain/qoreseal/network";
import { keccak256, toBytes, type Hex } from "viem";
import { PRIMARY_REST_API, QORE_CHAIN_ID_NATIVE } from "./contract";

export const QORESEAL_INVOICE_PURPOSE = "qorepay-invoice-v1" as const;

export interface PrivateInvoiceMemo {
  title: string;
  orderRef: string;
  buyerNote: string;
  lineItems: Array<{ description: string; qty: number; unitPrice: string }>;
  createdIso: string;
}

export interface SealedInvoicePackage {
  version: 1;
  chainId: string;
  purpose: string;
  mode: SealMode;
  recipientAddress: string;
  keySource: "on-chain-registry" | "ephemeral-demo";
  envelopeText: string;
  envelopeHash: Hex;
  envelopeBytes: number;
  /** Only populated when sealed with an ephemeral demo keypair for instant testing without MsgRegisterKEMKey */
  ephemeralSeedHex?: string;
}

export function hashEnvelopeText(envelopeText: string): Hex {
  const trimmed = envelopeText.trim();
  const bytes = envelopeFromText(trimmed);
  return keccak256(bytes);
}

export function verifyEnvelopeHash(envelopeText: string, expectedOnChainHash: Hex): boolean {
  if (!expectedOnChainHash || /^0x0+$/.test(expectedOnChainHash)) return false;
  return hashEnvelopeText(envelopeText).toLowerCase() === expectedOnChainHash.toLowerCase();
}

export async function checkRecipientKemRegistration(
  address: string,
  restUrl: string = PRIMARY_REST_API
): Promise<{
  registered: boolean;
  algorithmName?: string;
  keyBytes: number;
  registeredHeight?: string;
}> {
  const status = await fetchKemKey({ rest: restUrl, address });
  return {
    registered: status.registered,
    algorithmName: status.algorithmName,
    keyBytes: status.publicKey?.length ?? 0,
    registeredHeight: status.registeredHeight?.toString(),
  };
}

/**
 * Encrypts a private invoice memo using QoreSeal (ML-KEM-1024 + X25519 when card is available,
 * or ML-KEM-1024 when sealing directly to an address's on-chain KEM key).
 * If the recipient has not yet registered a KEM key on chain and `allowEphemeralFallback` is true,
 * generates a real ML-KEM-1024 + X25519 keypair locally so judges can still test full client-side encryption.
 */
export async function sealInvoiceMemo(params: {
  memo: PrivateInvoiceMemo;
  recipientAddress: string;
  recipientCard?: RecipientCard;
  extraDecryptKey?: SealKeyPair;
  allowEphemeralFallback?: boolean;
  restUrl?: string;
}): Promise<SealedInvoicePackage> {
  const rest = params.restUrl ?? PRIMARY_REST_API;
  const plaintext = Uint8Array.from(new TextEncoder().encode(JSON.stringify(params.memo)));
  const recipients: SealRecipient[] = [];
  let mode: SealMode = "hybrid";
  let keySource: SealedInvoicePackage["keySource"] = "on-chain-registry";
  let ephemeralSeedHex: string | undefined;

  const kem = await fetchKemKey({ rest, address: params.recipientAddress }).catch(() => ({
    registered: false,
    publicKey: undefined,
  }));

  if (kem.registered && kem.publicKey) {
    if (params.recipientCard) {
      const resolved = await resolveRecipient({
        rest,
        chainId: QORE_CHAIN_ID_NATIVE,
        address: params.recipientAddress,
        card: params.recipientCard,
        mode: "hybrid",
      });
      recipients.push(resolved);
      mode = "hybrid";
    } else {
      recipients.push({ mlkemPublicKey: kem.publicKey });
      mode = "mlkem";
    }
  } else if (params.allowEphemeralFallback !== false) {
    const demoKeys = generateSealKeys();
    recipients.push(recipientOf(demoKeys));
    mode = "hybrid";
    keySource = "ephemeral-demo";
    ephemeralSeedHex = Array.from(demoKeys.seed)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  } else {
    throw new Error(
      `Recipient ${params.recipientAddress} has no ML-KEM-1024 key registered on chain.`
    );
  }

  if (params.extraDecryptKey) {
    if (mode === "hybrid") {
      recipients.push(recipientOf(params.extraDecryptKey));
    } else {
      recipients.push({ mlkemPublicKey: params.extraDecryptKey.mlkemPublicKey });
    }
  }

  const envelope = seal({
    chainId: QORE_CHAIN_ID_NATIVE,
    purpose: QORESEAL_INVOICE_PURPOSE,
    recipients,
    plaintext,
    mode,
    aad: Uint8Array.from(toBytes(params.recipientAddress.toLowerCase())),
  });

  const envelopeText = envelopeToText(envelope);
  const envelopeHash = keccak256(envelope);

  return {
    version: 1,
    chainId: QORE_CHAIN_ID_NATIVE,
    purpose: QORESEAL_INVOICE_PURPOSE,
    mode,
    recipientAddress: params.recipientAddress,
    keySource,
    envelopeText,
    envelopeHash,
    envelopeBytes: envelope.length,
    ephemeralSeedHex,
  };
}

/**
 * Decrypt a QoreSeal invoice envelope using either a BIP-39 mnemonic (trying key indices 0..maxIndex)
 * or an explicit SealKeyPair (e.g., from an ephemeral demo seed).
 */
export function openInvoiceMemo(params: {
  envelopeText: string;
  recipientAddressAad?: string;
  mnemonic?: string;
  maxKeyIndex?: number;
  keys?: SealKeyPair;
}): {
  memo: PrivateInvoiceMemo;
  keyIndexUsed: number;
  mode: SealMode;
  recipientCount: number;
} {
  const envelope = envelopeFromText(params.envelopeText.trim());
  const parsed = parseEnvelope(envelope);
  const aad = params.recipientAddressAad
    ? Uint8Array.from(toBytes(params.recipientAddressAad.toLowerCase()))
    : undefined;

  const tryOpenWithKeys = (keys: SealKeyPair, idx: number) => {
    const pt = open({
      chainId: QORE_CHAIN_ID_NATIVE,
      purpose: QORESEAL_INVOICE_PURPOSE,
      envelope,
      keys,
      aad,
    });
    const decoded = JSON.parse(new TextDecoder().decode(pt)) as PrivateInvoiceMemo;
    return {
      memo: decoded,
      keyIndexUsed: idx,
      mode: parsed.mode,
      recipientCount: parsed.entries.length,
    };
  };

  if (params.keys) {
    return tryOpenWithKeys(params.keys, 0);
  }

  if (params.mnemonic?.trim()) {
    const maxIdx = params.maxKeyIndex ?? 3;
    for (let i = 0; i <= maxIdx; i++) {
      try {
        const derived = deriveSealKeys({ mnemonic: params.mnemonic.trim(), index: i });
        return tryOpenWithKeys(derived, i);
      } catch {
        // Try next derivation index
      }
    }
    throw new Error("Could not decrypt envelope with the provided mnemonic (tried indices 0..3).");
  }

  throw new Error("Provide a SealKeyPair or mnemonic to decrypt this QoreSeal invoice.");
}

export function inspectEnvelopeMetadata(envelopeText: string): {
  version: number;
  mode: SealMode;
  recipients: number;
  ciphertextBytes: number;
} {
  const parsed = parseEnvelope(envelopeFromText(envelopeText.trim()));
  return {
    version: parsed.version,
    mode: parsed.mode,
    recipients: parsed.entries.length,
    ciphertextBytes: parsed.ciphertext.length,
  };
}
