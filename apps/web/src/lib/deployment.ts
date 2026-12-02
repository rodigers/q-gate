import type { Address, Hex } from "viem";

export interface DeploymentProofRecord {
  network: string;
  evmChainId: number;
  contractAddress: Address;
  fusdToken: Address;
  deployerEvm: Address;
  deployerQor: string;
  deployTxHash: Hex;
  nativeHybridProofTxHash: string;
  registerMerchantTxHash: Hex;
  createInvoiceTxHash: Hex;
  payInvoiceTxHash: Hex;
  withdrawWithPqcTxHash: Hex;
  sampleInvoiceId: Hex;
  compiler: {
    solc: string;
    optimizerEnabled: boolean;
    optimizerRuns: number;
    viaIR: boolean;
    evmVersion: string;
  };
}

export const DIANA_DEPLOYMENT: DeploymentProofRecord = {
  network: "qorechain-diana",
  evmChainId: 9800,
  contractAddress: "0xd1a8e0b314f827d151a1244670f4109544332623",
  fusdToken: "0x97143B771D34ddb9130b807b135Ae675A5a963CA",
  deployerEvm: "0xC775c87Eac7B2086b476887242e605E1d8609eEA",
  deployerQor: "qor1ca6usl4v0vsgddrk3pey9es9u8vxp8h2nza4zx",
  deployTxHash: "0x710d5335f5ef9771dcb2d239a519dde3e9ef492d5096e2980c624d1c04d348df",
  nativeHybridProofTxHash: "82C9F3F9FD3B68443D0864A8D8B76F4A5405A6BF15D5D23354BEB7A56DC06E2B",
  registerMerchantTxHash: "0x4fea49f379ea5b5e838953ee953de4c98a42a61cdb95ee5380266854eaf7f225",
  createInvoiceTxHash: "0xe2cc720fd508623c62554c87dbc9e2073b60a386cbf2fefc5ba65b77f36ab448",
  payInvoiceTxHash: "0x1fbb7ac0e21b29bb986ab571e69b8922447f38721fcf1573505702d008469694",
  withdrawWithPqcTxHash: "0xed538ec3ffdd93be3c32481637fae85d586bacd677071bcbbfd98797aeb72a90",
  sampleInvoiceId: "0x9edfa654ed9f2ae9b49024a83eef46daf05b5a81e65d20b859c0be67a4215543",
  compiler: {
    solc: "0.8.28",
    optimizerEnabled: true,
    optimizerRuns: 200,
    viaIR: true,
    evmVersion: "paris",
  },
};

export function resolveActiveContractAddress(): Address {
  const fromEnv = import.meta.env.VITE_QOREPAY_GUARD_ADDRESS as string | undefined;
  if (fromEnv && /^0x[0-9a-fA-F]{40}$/.test(fromEnv) && !/^0x0+$/.test(fromEnv)) {
    return fromEnv as Address;
  }
  return DIANA_DEPLOYMENT.contractAddress;
}
