import {
  createPublicClient,
  createWalletClient,
  custom,
  defineChain,
  formatEther,
  formatUnits,
  http,
  parseAbi,
  type Address,
  type Hex,
  type PublicClient,
  type WalletClient,
} from "viem";
import type { QorexEip1193Provider } from "@qorechain/qorex-types";

export const QORE_CHAIN_ID_NATIVE = "qorechain-diana" as const;
export const QORE_EVM_CHAIN_ID = 9800 as const;

export const PRIMARY_EVM_RPC = "https://evm-testnet.qore.host";
export const SECONDARY_EVM_RPC = "https://evm-testnet-2.qore.host";
export const PRIMARY_REST_API = "https://api-testnet.qore.host";
export const SECONDARY_REST_API = "https://api-testnet-2.qore.host";
export const PRIMARY_CONSENSUS_RPC = "https://rpc-testnet.qore.host";
export const SECONDARY_CONSENSUS_RPC = "https://rpc-testnet-2.qore.host";
export const EXPLORER_BASE_URL = "https://explore.qore.network";
export const FAUCET_URL = "https://dashboard.qorechain.io/faucet";

/** Verified testnet fUSD ERC-20 contract (6 decimals on qorechain-diana). */
export const FUSD_ADDRESS: Address = "0x97143B771D34ddb9130b807b135Ae675A5a963CA";
export const FUSD_DECIMALS = 6;
export const QOR_EVM_DECIMALS = 18;
export const NATIVE_QOR_TOKEN: Address = "0x0000000000000000000000000000000000000000";

/** Native QoreChain precompiles (lowercase). */
export const PQC_VERIFY_ADDRESS: Address = "0x0000000000000000000000000000000000000a01";
export const PQC_KEY_STATUS_ADDRESS: Address = "0x0000000000000000000000000000000000000a02";

export const qoreChainDiana = defineChain({
  id: QORE_EVM_CHAIN_ID,
  name: "QoreChain Testnet (qorechain-diana)",
  nativeCurrency: { name: "QOR", symbol: "QOR", decimals: 18 },
  rpcUrls: {
    default: {
      http: [PRIMARY_EVM_RPC],
      webSocket: ["wss://evm-ws-testnet.qore.host"],
    },
  },
  blockExplorers: {
    default: { name: "QoreChain Explorer", url: EXPLORER_BASE_URL },
  },
  testnet: true,
});

export const QOREPAY_GUARD_ABI = parseAbi([
  "function PQC_VERIFY() view returns (address)",
  "function PQC_KEY_STATUS() view returns (address)",
  "function QORE_SIGN_PREFIX() view returns (string)",
  "function fusdToken() view returns (address)",
  "function registerMerchant(address payoutAddress)",
  "function createInvoice(bytes32 invoiceId, address token, uint256 amount, uint64 expiresAt, bytes32 encryptedEnvelopeHash, string envelopeRef)",
  "function cancelInvoice(bytes32 invoiceId)",
  "function payInvoice(bytes32 invoiceId) payable",
  "function withdrawWithPQC(address token, uint256 amount, address to, uint64 deadline, bytes mlDsaSignature)",
  "function rotatePayoutAddressWithPQC(address newPayout, uint64 deadline, bytes mlDsaSignature)",
  "function simulateClassicalWithdrawAttempt(address token, uint256 amount, address attackerAddress)",
  "function getInvoice(bytes32 invoiceId) view returns ((bytes32 id, address merchant, address token, uint256 amount, uint64 createdAt, uint64 expiresAt, bytes32 encryptedEnvelopeHash, string envelopeRef, address payer, uint64 paidAt, uint8 status))",
  "function getMerchant(address merchant) view returns ((bool registered, address payoutAddress, uint256 pqcNonce, uint256 totalInvoices, uint256 totalSettledQOR, uint256 totalSettledFUSD))",
  "function getMerchantInvoices(address merchant) view returns (bytes32[])",
  "function getGuardedBalance(address merchant, address token) view returns (uint256)",
  "function getWithdrawPayload(address merchant, address token, address to, uint256 amount, uint256 nonce, uint64 deadline) view returns (string)",
  "function getWithdrawMessageToSign(address merchant, address token, address to, uint256 amount, uint256 nonce, uint64 deadline) view returns (bytes)",
  "function getRotatePayoutPayload(address merchant, address newPayout, uint256 nonce, uint64 deadline) view returns (string)",
  "function getRotatePayoutMessageToSign(address merchant, address newPayout, uint256 nonce, uint64 deadline) view returns (bytes)",
  "event MerchantRegistered(address indexed merchant, address indexed payoutAddress)",
  "event InvoiceCreated(bytes32 indexed invoiceId, address indexed merchant, address indexed token, uint256 amount, uint64 expiresAt, bytes32 encryptedEnvelopeHash, string envelopeRef)",
  "event InvoiceCancelled(bytes32 indexed invoiceId, address indexed merchant)",
  "event InvoicePaid(bytes32 indexed invoiceId, address indexed merchant, address indexed payer, address token, uint256 amount, uint64 paidAt)",
  "event WithdrawalExecuted(address indexed merchant, address indexed token, address indexed to, uint256 amount, uint256 nonce)",
  "event SettlementAddressRotated(address indexed merchant, address indexed oldPayout, address indexed newPayout, uint256 nonce)",
  "error ZeroAddress()",
  "error ZeroAmount()",
  "error InvalidToken()",
  "error InvalidExpiry()",
  "error MerchantAlreadyRegistered()",
  "error MerchantNotRegistered()",
  "error PQCKeyNotRegistered()",
  "error PQCKeyNotProven()",
  "error InvoiceAlreadyExists()",
  "error InvoiceNotOpen()",
  "error InvoiceExpired()",
  "error NotInvoiceMerchant()",
  "error InvalidPaymentAmount()",
  "error UnexpectedNativeValue()",
  "error AuthorizationExpired()",
  "error InsufficientGuardedBalance()",
  "error InvalidPQCSignature()",
  "error NativeTransferFailed()",
  "error ERC20TransferFailed()",
  "error ReentrancyGuardReentrantCall()",
  "error ClassicalKeyInsufficientForPQCAction(address merchant, address attackerAddress)",
]);

export const ERC20_ABI = parseAbi([
  "function name() view returns (string)",
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
  "function balanceOf(address account) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
  "function transfer(address to, uint256 amount) returns (bool)",
]);

export const PQC_KEY_STATUS_ABI = parseAbi([
  "function pqcKeyStatus(address account) view returns (bool registered, uint8 algorithmId, bytes pubkey, bool possessionProven)",
]);

export type InvoiceStatusCode = 0 | 1 | 2 | 3 | 4;
export const INVOICE_STATUS_LABELS: Record<InvoiceStatusCode, string> = {
  0: "None",
  1: "Open",
  2: "Paid",
  3: "Cancelled",
  4: "Expired",
};

export interface OnChainInvoice {
  id: Hex;
  merchant: Address;
  token: Address;
  amount: bigint;
  createdAt: bigint;
  expiresAt: bigint;
  encryptedEnvelopeHash: Hex;
  envelopeRef: string;
  payer: Address;
  paidAt: bigint;
  status: InvoiceStatusCode;
}

export interface OnChainMerchant {
  registered: boolean;
  payoutAddress: Address;
  pqcNonce: bigint;
  totalInvoices: bigint;
  totalSettledQOR: bigint;
  totalSettledFUSD: bigint;
}

/**
 * Default deployed contract address from Vite env (updated after Phase 4 deployment).
 */
export function getContractAddress(): Address {
  const addr = import.meta.env.VITE_QOREPAY_GUARD_ADDRESS as string | undefined;
  if (addr && /^0x[0-9a-fA-F]{40}$/.test(addr)) {
    return addr as Address;
  }
  return "0x0000000000000000000000000000000000000000";
}

/**
 * Creates a viem PublicClient configured for qorechain-diana.
 * NEVER passes stateOverride to eth_call (hard negative constraint).
 */
export function createQorePublicClient(rpcUrl: string = PRIMARY_EVM_RPC): PublicClient {
  return createPublicClient({
    chain: qoreChainDiana,
    transport: http(rpcUrl),
  });
}

export function createQoreWalletClient(
  provider: QorexEip1193Provider,
  account: Address
): WalletClient {
  return createWalletClient({
    account,
    chain: qoreChainDiana,
    transport: custom(provider),
  });
}

export function formatAssetAmount(token: Address, amount: bigint): string {
  if (token.toLowerCase() === NATIVE_QOR_TOKEN) {
    return `${Number(formatEther(amount)).toLocaleString("en-US", { maximumFractionDigits: 6 })} QOR`;
  }
  return `${Number(formatUnits(amount, FUSD_DECIMALS)).toLocaleString("en-US", { maximumFractionDigits: 6 })} fUSD`;
}

export async function readPqcKeyStatusPrecompile(
  client: PublicClient,
  account: Address
): Promise<{
  registered: boolean;
  algorithmId: number;
  pubkey: Hex;
  possessionProven: boolean;
}> {
  // Plain eth_call with ZERO stateOverride argument
  const [registered, algorithmId, pubkey, possessionProven] = await client.readContract({
    address: PQC_KEY_STATUS_ADDRESS,
    abi: PQC_KEY_STATUS_ABI,
    functionName: "pqcKeyStatus",
    args: [account],
  });
  return { registered, algorithmId: Number(algorithmId), pubkey, possessionProven };
}

export async function readMerchant(
  client: PublicClient,
  contractAddress: Address,
  merchant: Address
): Promise<OnChainMerchant> {
  const res = await client.readContract({
    address: contractAddress,
    abi: QOREPAY_GUARD_ABI,
    functionName: "getMerchant",
    args: [merchant],
  });
  return {
    registered: res.registered,
    payoutAddress: res.payoutAddress,
    pqcNonce: res.pqcNonce,
    totalInvoices: res.totalInvoices,
    totalSettledQOR: res.totalSettledQOR,
    totalSettledFUSD: res.totalSettledFUSD,
  };
}

export async function readInvoice(
  client: PublicClient,
  contractAddress: Address,
  invoiceId: Hex
): Promise<OnChainInvoice> {
  const res = await client.readContract({
    address: contractAddress,
    abi: QOREPAY_GUARD_ABI,
    functionName: "getInvoice",
    args: [invoiceId],
  });
  return {
    id: res.id,
    merchant: res.merchant,
    token: res.token,
    amount: res.amount,
    createdAt: res.createdAt,
    expiresAt: res.expiresAt,
    encryptedEnvelopeHash: res.encryptedEnvelopeHash,
    envelopeRef: res.envelopeRef,
    payer: res.payer,
    paidAt: res.paidAt,
    status: Number(res.status) as InvoiceStatusCode,
  };
}

export async function readGuardedBalance(
  client: PublicClient,
  contractAddress: Address,
  merchant: Address,
  token: Address
): Promise<bigint> {
  return client.readContract({
    address: contractAddress,
    abi: QOREPAY_GUARD_ABI,
    functionName: "getGuardedBalance",
    args: [merchant, token],
  });
}

export async function readTokenBalances(
  client: PublicClient,
  account: Address
): Promise<{ qorWei: bigint; fusdUnits: bigint }> {
  const [qorWei, fusdUnits] = await Promise.all([
    client.getBalance({ address: account }),
    client.readContract({
      address: FUSD_ADDRESS,
      abi: ERC20_ABI,
      functionName: "balanceOf",
      args: [account],
    }),
  ]);
  return { qorWei, fusdUnits };
}

export async function readFusdAllowance(
  client: PublicClient,
  owner: Address,
  spender: Address
): Promise<bigint> {
  return client.readContract({
    address: FUSD_ADDRESS,
    abi: ERC20_ABI,
    functionName: "allowance",
    args: [owner, spender],
  });
}
