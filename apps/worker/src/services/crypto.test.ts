import { describe, expect, it } from "vitest";
import { decryptPat, encryptPat } from "./crypto.ts";

// 32-byte (256-bit) base64 keys for deterministic tests
const VALID_KEY_A = "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=";
const VALID_KEY_B = "ZmVkY2JhOTg3NjU0MzIxMGZlZGNiYTk4NzY1NDMyMTA=";
const SHORT_KEY = "c2hvcnQta2V5";

describe("AES-256-GCM PAT encryption and decryption", () => {
  it("encrypts and decrypts a Canvas PAT round-trip without leaking plaintext", async () => {
    const plaintextPat = "7042~ucabSecretPatTokenValue1234567890";

    const ciphertext = await encryptPat(plaintextPat, VALID_KEY_A);

    expect(typeof ciphertext).toBe("string");
    expect(ciphertext.length).toBeGreaterThan(24);
    expect(ciphertext).not.toContain(plaintextPat);
    expect(ciphertext).not.toContain("ucabSecretPatToken");

    const decrypted = await decryptPat(ciphertext, VALID_KEY_A);
    expect(decrypted).toBe(plaintextPat);
  });

  it("uses a unique random IV per encryption so identical plaintexts produce distinct ciphertexts", async () => {
    const plaintextPat = "7042~sameTokenEncryptedTwice";

    const first = await encryptPat(plaintextPat, VALID_KEY_A);
    const second = await encryptPat(plaintextPat, VALID_KEY_A);

    expect(first).not.toBe(second);
    await expect(decryptPat(first, VALID_KEY_A)).resolves.toBe(plaintextPat);
    await expect(decryptPat(second, VALID_KEY_A)).resolves.toBe(plaintextPat);
  });

  it("fails authentication when decrypting with a different key", async () => {
    const ciphertext = await encryptPat("7042~wrongKeyCheck", VALID_KEY_A);

    await expect(decryptPat(ciphertext, VALID_KEY_B)).rejects.toThrow(/.+/);
  });

  it("fails integrity verification when the ciphertext or auth tag is tampered with", async () => {
    const ciphertext = await encryptPat("7042~tamperCheck", VALID_KEY_A);
    const lastChar = ciphertext.at(-1) ?? "A";
    const replacement = lastChar === "A" ? "B" : "A";
    const tampered = `${ciphertext.slice(0, -1)}${replacement}`;

    await expect(decryptPat(tampered, VALID_KEY_A)).rejects.toThrow(/.+/);
  });

  it("rejects keys that are not 256 bits (32 bytes)", async () => {
    await expect(encryptPat("7042~shortKeyCheck", SHORT_KEY)).rejects.toThrow(
      /key|bit|byte|256|invalid/i,
    );
    await expect(decryptPat("invalid-payload", SHORT_KEY)).rejects.toThrow(
      /key|bit|byte|256|invalid/i,
    );
  });
});
