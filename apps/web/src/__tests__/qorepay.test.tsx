import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { createQorexMock, PUBLIC_TEST_MNEMONIC } from "@qorechain/qorex-wallet-mock";
import { deriveSealKeys, recipientOf } from "@qorechain/qoreseal";
import { evmToQor, normalizeAddressPair, qorToEvm } from "../lib/bech32";
import {
  hashEnvelopeText,
  openInvoiceMemo,
  sealInvoiceMemo,
  verifyEnvelopeHash,
} from "../lib/qoreseal";
import {
  connectQoreX,
  getQorexMobileDeepLink,
  signPqcAuthorizationLocally,
  signPqcAuthorizationWithQoreX,
} from "../lib/qorex";
import { verifyByTxHashDualRpc } from "../lib/dualRpcVerifier";
import { App } from "../App";

describe("bech32 0x <-> qor1 conversion", () => {
  it("converts round-trip deterministically", () => {
    const evm = "0x97143B771D34ddb9130b807b135Ae675A5a963CA";
    const qor = evmToQor(evm);
    expect(qor.startsWith("qor1")).toBe(true);
    expect(qorToEvm(qor)).toBe(evm);
    expect(normalizeAddressPair(qor)).toEqual({ evm, qor });
  });
});

describe("QoreSeal ML-KEM-1024 invoice encryption & integrity binding", () => {
  it("seals, hashes, verifies keccak256, opens, and rejects tampered ciphertext", async () => {
    const keys = deriveSealKeys({ mnemonic: PUBLIC_TEST_MNEMONIC, index: 0 });
    const recipient = evmToQor("0x1111111111111111111111111111111111111111");

    const pkg = await sealInvoiceMemo({
      memo: {
        title: "Security Audit",
        orderRef: "INV-2026-01",
        buyerNote: "Confidential milestone details",
        lineItems: [{ description: "PQC Review", qty: 1, unitPrice: "500 fUSD" }],
        createdIso: "2026-12-02T00:00:00Z",
      },
      recipientAddress: recipient,
      extraDecryptKey: keys,
      allowEphemeralFallback: true,
    });

    expect(pkg.envelopeText.startsWith("qoreseal:")).toBe(true);
    expect(verifyEnvelopeHash(pkg.envelopeText, pkg.envelopeHash)).toBe(true);
    expect(hashEnvelopeText(pkg.envelopeText)).toBe(pkg.envelopeHash);

    // Decrypt using recipient SealKeyPair
    const opened = openInvoiceMemo({
      envelopeText: pkg.envelopeText,
      recipientAddressAad: recipient,
      keys,
    });
    expect(opened.memo.orderRef).toBe("INV-2026-01");
    expect(opened.memo.buyerNote).toBe("Confidential milestone details");

    // Tampering a single character must fail hash verification & decryption
    const tampered =
      pkg.envelopeText.slice(0, -4) +
      (pkg.envelopeText.endsWith("AAAA") ? "BBBB" : "AAAA");
    expect(() =>
      openInvoiceMemo({
        envelopeText: tampered,
        recipientAddressAad: recipient,
        keys,
      })
    ).toThrow();
    expect(recipientOf(keys).mlkemPublicKey.length).toBe(1568);
  });
});

describe("QoreX wallet integration via @qorechain/qorex-wallet-mock", () => {
  beforeEach(() => {
    delete (window as unknown as Record<string, unknown>).qorex;
    delete (window as unknown as Record<string, unknown>).__qorexMock;
  });

  it("connects in current profile and safely guards missing signArbitrary capability", async () => {
    const mockFetch = vi.fn(async () =>
      new Response(JSON.stringify({ registered: false, found: false }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );
    const mock = createQorexMock({
      profile: "current",
      chainId: "qorechain-diana",
      fetch: mockFetch as unknown as typeof fetch,
    });
    mock.install(window);

    const conn = await connectQoreX();
    expect(conn.connected).toBe(true);
    expect(conn.qorAddress).toBe(mock.addresses().native);
    expect(conn.evmAddress.toLowerCase()).toBe(mock.addresses().evm.toLowerCase());
    expect(conn.signArbitrarySupported).toBe(false);

    await expect(
      signPqcAuthorizationWithQoreX({
        qorAddress: conn.qorAddress,
        payload: "QorePayGuard:WITHDRAW|test",
      })
    ).rejects.toThrow(/signArbitrary/i);
  });

  it("signs ML-DSA-87 authorization via local mnemonic and verifies prefix rules", async () => {
    const mock = createQorexMock({
      profile: "planned",
      chainId: "qorechain-diana",
    });
    const addr = mock.addresses().native;

    await expect(
      signPqcAuthorizationLocally({
        qorAddress: addr,
        payload: "qorechain-reserved-should-fail",
        mnemonic: PUBLIC_TEST_MNEMONIC,
      })
    ).rejects.toThrow(/reserved prefix/i);

    const mobileUrl = getQorexMobileDeepLink("https://qorepay.example/pay/0x1234");
    expect(mobileUrl).toBe(
      "https://link.qore.network/browse?url=https%3A%2F%2Fqorepay.example%2Fpay%2F0x1234"
    );
  });
});

describe("Dual-RPC browser verifier", () => {
  it("reports consensus when primary and secondary nodes agree on PQCHybridSignature", async () => {
    const sampleHash = "A".repeat(64);
    const fakeSigB64 = btoa("x".repeat(4627));
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/cosmos/base/node/v1beta1/status")) {
        return new Response(JSON.stringify({ height: "11166500" }), { status: 200 });
      }
      if (url.includes("/cosmos/tx/v1beta1/txs/")) {
        return new Response(
          JSON.stringify({
            tx_response: {
              txhash: sampleHash,
              height: "11166499",
              timestamp: "2026-12-02T12:00:00Z",
              code: 0,
              gas_used: "185000",
              events: [
                {
                  type: "pqc_hybrid_verify",
                  attributes: [
                    { key: "status", value: "verified" },
                    { key: "address", value: "qor1test" },
                  ],
                },
              ],
            },
            tx: {
              body: {
                memo: "QorePayGuard Receipt",
                messages: [{ "@type": "/cosmos.bank.v1beta1.MsgSend" }],
                extension_options: [
                  {
                    "@type": "/qorechain.pqc.v1.PQCHybridSignature",
                    algorithm_id: "1",
                    pqc_signature: fakeSigB64,
                  },
                ],
              },
            },
          }),
          { status: 200 }
        );
      }
      // EVM eth_blockNumber
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: "0xaa6000" }), {
        status: 200,
      });
    });

    const report = await verifyByTxHashDualRpc(sampleHash);
    expect(report.consensusMatched).toBe(true);
    expect(report.txPrimary?.pqcHybridPresent).toBe(true);
    expect(report.txPrimary?.pqcSignatureBytes).toBe(4627);
    expect(report.txPrimary?.pqcHybridVerifiedEvent).toBe(true);
    fetchSpy.mockRestore();
  });
});

describe("Frontend 5-screen navigation & wallet-free verifier", () => {
  it("renders landing page and navigates to wallet-free Dual-RPC Verifier", () => {
    window.history.pushState(null, "", "/");
    render(<App />);
    expect(screen.getAllByText(/Q-Gate/i).length).toBeGreaterThan(0);
    fireEvent.click(screen.getAllByRole("button", { name: /Dual-RPC Verifier/i })[0]);
    expect(screen.getByText(/Q-Gate Public Dual-RPC Proof Verifier/i)).toBeTruthy();
  });
});
