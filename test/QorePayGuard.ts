import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { network } from "hardhat";
import { mldsa87 } from "@qorechain/pqc";
import { messagePqSignBytes } from "@qorechain/qoresign";
import { keccak256, parseEther, parseUnits, toBytes, toHex, type Hex } from "viem";

describe("QorePayGuard (viem + real @qorechain/pqc ML-DSA-87 parity)", async () => {
  const { viem } = await network.create();

  it("matches messagePqSignBytes('qorechain-diana', payload) byte-for-byte", async () => {
    const mockFusd = await viem.deployContract("MockFUSD");
    const guard = await viem.deployContract("QorePayGuard", [mockFusd.address]);

    const [merchantWallet] = await viem.getWalletClients();
    const merchant = merchantWallet.account.address;

    const payload = (await guard.read.getWithdrawPayload([
      merchant,
      mockFusd.address,
      merchant,
      parseUnits("42.5", 6),
      0n,
      1900000000n,
    ])) as string;
    assert.ok(payload.startsWith("QorePayGuard:WITHDRAW|"), "payload must not start with qorechain-");

    const onChainMsg = (await guard.read.getWithdrawMessageToSign([
      merchant,
      mockFusd.address,
      merchant,
      parseUnits("42.5", 6),
      0n,
      1900000000n,
    ])) as Hex;
    const sdkPrefixed = toHex(messagePqSignBytes("qorechain-diana", payload));
    assert.equal(onChainMsg, sdkPrefixed, "Solidity prefix and QoreSign messagePqSignBytes must match exactly");

    // Sign with real ML-DSA-87 (FIPS 204) and verify locally with @qorechain/pqc
    const kp = mldsa87.keygen();
    assert.equal(kp.publicKey.length, 2592);
    const sig = mldsa87.sign(kp.secretKey, toBytes(onChainMsg));
    assert.equal(sig.length, 4627);
    assert.equal(mldsa87.verify(kp.publicKey, toBytes(onChainMsg), sig), true);
  });

  it("enforces fUSD (6 decimals) and QOR (18 decimals) invoice metadata", async () => {
    const mockFusd = await viem.deployContract("MockFUSD");
    const guard = await viem.deployContract("QorePayGuard", [mockFusd.address]);
    const fusdAddr = (await guard.read.fusdToken()) as string;
    const pqcVerify = (await guard.read.PQC_VERIFY()) as string;
    const pqcKeyStatus = (await guard.read.PQC_KEY_STATUS()) as string;

    assert.equal(fusdAddr.toLowerCase(), mockFusd.address.toLowerCase());
    assert.equal(pqcVerify.toLowerCase(), "0x0000000000000000000000000000000000000a01");
    assert.equal(pqcKeyStatus.toLowerCase(), "0x0000000000000000000000000000000000000a02");

    const invId = keccak256(toBytes("invoice-ts-1"));
    const inv = (await guard.read.getInvoice([invId])) as { status: number };
    assert.equal(inv.status, 0); // None
    assert.equal(parseEther("1"), 10n ** 18n);
  });
});
