const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder();
const AES_GCM_IV_BYTES = 12;
const KEY_BYTES = 32;
const TOKEN_PREFIX = "v1:";

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

function base64ToBytes(encoded: string): Uint8Array<ArrayBuffer> {
  const binary = atob(encoded.trim());
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function importAesKey(
  base64Key: string,
  usages: ("encrypt" | "decrypt")[],
): Promise<CryptoKey> {
  const rawKey = base64ToBytes(base64Key);
  if (rawKey.byteLength !== KEY_BYTES) {
    throw new Error(`TOKEN_ENCRYPTION_KEY must decode to ${KEY_BYTES} bytes`);
  }
  return crypto.subtle.importKey("raw", toArrayBuffer(rawKey), { name: "AES-GCM" }, false, usages);
}

/**
 * Encrypts a Canvas PAT using AES-256-GCM and a random 12-byte IV.
 */
export async function encryptCanvasToken(plaintext: string, base64Key: string): Promise<string> {
  const key = await importAesKey(base64Key, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(AES_GCM_IV_BYTES));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: toArrayBuffer(iv) },
      key,
      toArrayBuffer(TEXT_ENCODER.encode(plaintext)),
    ),
  );
  return `${TOKEN_PREFIX}${bytesToBase64(iv)}.${bytesToBase64(ciphertext)}`;
}

/**
 * Decrypts a Canvas PAT encrypted with `encryptCanvasToken`, returning null on error.
 */
export async function decryptCanvasToken(
  encoded: string,
  base64Key: string,
): Promise<string | null> {
  if (!encoded.startsWith(TOKEN_PREFIX)) {
    return null;
  }
  const body = encoded.slice(TOKEN_PREFIX.length);
  const dotIndex = body.indexOf(".");
  if (dotIndex <= 0 || dotIndex === body.length - 1) {
    return null;
  }
  try {
    const iv = base64ToBytes(body.slice(0, dotIndex));
    const ciphertext = base64ToBytes(body.slice(dotIndex + 1));
    if (iv.byteLength !== AES_GCM_IV_BYTES || ciphertext.byteLength === 0) {
      return null;
    }
    const key = await importAesKey(base64Key, ["decrypt"]);
    const decrypted = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: toArrayBuffer(iv) },
      key,
      toArrayBuffer(ciphertext),
    );
    return TEXT_DECODER.decode(decrypted);
  } catch {
    return null;
  }
}
