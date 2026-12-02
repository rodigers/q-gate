import { bech32 } from "@scure/base";
import { getAddress, hexToBytes, bytesToHex, isAddress } from "viem";

export const QOR_BECH32_PREFIX = "qor";

/**
 * Convert a 20-byte EVM hex address (`0x...`) to a QoreChain Bech32 address (`qor1...`).
 */
export function evmToQor(evmAddress: string): string {
  const clean = evmAddress.trim();
  if (!isAddress(clean, { strict: false })) {
    throw new Error(`Invalid EVM address: ${evmAddress}`);
  }
  const bytes = hexToBytes(getAddress(clean));
  if (bytes.length !== 20) {
    throw new Error(`Expected 20 address bytes, got ${bytes.length}`);
  }
  const words = bech32.toWords(bytes);
  return bech32.encode(QOR_BECH32_PREFIX, words);
}

/**
 * Convert a QoreChain Bech32 address (`qor1...`) to a checksummed 20-byte EVM address (`0x...`).
 */
export function qorToEvm(qorAddress: string): `0x${string}` {
  const clean = qorAddress.trim().toLowerCase();
  const decoded = bech32.decode(clean as `${string}1${string}`);
  if (decoded.prefix !== QOR_BECH32_PREFIX) {
    throw new Error(`Invalid prefix "${decoded.prefix}": expected "${QOR_BECH32_PREFIX}"`);
  }
  const bytes = Uint8Array.from(bech32.fromWords(decoded.words));
  if (bytes.length !== 20) {
    throw new Error(`Expected 20 address bytes, got ${bytes.length}`);
  }
  return getAddress(bytesToHex(bytes));
}

export function isValidQorAddress(addr: string): boolean {
  try {
    qorToEvm(addr);
    return true;
  } catch {
    return false;
  }
}

export function isValidEvmAddress(addr: string): boolean {
  return isAddress(addr.trim(), { strict: false });
}

/**
 * Accepts either `0x...` or `qor1...` and returns both canonical representations.
 */
export function normalizeAddressPair(input: string): {
  evm: `0x${string}`;
  qor: string;
} {
  const trimmed = input.trim();
  if (trimmed.toLowerCase().startsWith(`${QOR_BECH32_PREFIX}1`)) {
    const evm = qorToEvm(trimmed);
    return { evm, qor: trimmed.toLowerCase() };
  }
  const evm = getAddress(trimmed);
  return { evm, qor: evmToQor(evm) };
}

export function shortAddress(addr: string, head = 8, tail = 6): string {
  if (addr.length <= head + tail + 3) return addr;
  return `${addr.slice(0, head)}...${addr.slice(-tail)}`;
}
