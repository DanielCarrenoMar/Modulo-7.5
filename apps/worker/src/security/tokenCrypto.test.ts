import { describe, expect, it } from "vitest";
import { decryptCanvasToken, encryptCanvasToken } from "./tokenCrypto.ts";

const VALID_KEY_BASE64 = btoa("0123456789abcdef0123456789abcdef");
const OTHER_KEY_BASE64 = btoa("fedcba9876543210fedcba9876543210");

describe("tokenCrypto", () => {
  it("encrypts and decrypts a Canvas PAT with unique IVs", async () => {
    const pat = "10293~super-secret-canvas-token";
    const first = await encryptCanvasToken(pat, VALID_KEY_BASE64);
    const second = await encryptCanvasToken(pat, VALID_KEY_BASE64);

    expect(first).toMatch(/^v1:[A-Za-z0-9+/=]+\.[A-Za-z0-9+/=]+$/);
    expect(first).not.toBe(second);
    expect(first).not.toContain(pat);

    await expect(decryptCanvasToken(first, VALID_KEY_BASE64)).resolves.toBe(pat);
    await expect(decryptCanvasToken(second, VALID_KEY_BASE64)).resolves.toBe(pat);
  });

  it("returns null for tampered ciphertext, wrong key, or malformed input", async () => {
    const encrypted = await encryptCanvasToken("secret-pat", VALID_KEY_BASE64);
    const tampered = `${encrypted.slice(0, -2)}AA`;

    await expect(decryptCanvasToken(tampered, VALID_KEY_BASE64)).resolves.toBeNull();
    await expect(decryptCanvasToken(encrypted, OTHER_KEY_BASE64)).resolves.toBeNull();
    await expect(decryptCanvasToken("not-valid", VALID_KEY_BASE64)).resolves.toBeNull();
    await expect(decryptCanvasToken(encrypted, "short-key")).resolves.toBeNull();
  });

  it("throws when encrypting with an invalid key length", async () => {
    await expect(encryptCanvasToken("secret-pat", btoa("too-short"))).rejects.toThrow(
      /TOKEN_ENCRYPTION_KEY/,
    );
  });

  it("binds v2 ciphertext to AAD (userId) and rejects wrong or missing AAD", async () => {
    const pat = "10293~aad-bound-token";
    const encrypted = await encryptCanvasToken(pat, VALID_KEY_BASE64, "user-42");

    expect(encrypted).toMatch(/^v2:[A-Za-z0-9+/=]+\.[A-Za-z0-9+/=]+$/);
    await expect(decryptCanvasToken(encrypted, VALID_KEY_BASE64, "user-42")).resolves.toBe(pat);
    await expect(decryptCanvasToken(encrypted, VALID_KEY_BASE64, "user-99")).resolves.toBeNull();
    await expect(decryptCanvasToken(encrypted, VALID_KEY_BASE64)).resolves.toBeNull();
  });
});
