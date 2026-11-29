const AES_256_KEY_BYTES = 32;
const GCM_IV_BYTES = 12;
const GCM_TAG_BYTES = 16;

function base64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  const normalized = base64.trim();
  if (!normalized) {
    throw Error("Invalid base64 payload");
  }
  const binary = atob(normalized);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i] ?? 0);
  }
  return btoa(binary);
}

async function importAes256GcmKey(
  base64Key: string,
  usage: Array<"encrypt" | "decrypt">,
): Promise<CryptoKey> {
  let keyBytes: Uint8Array<ArrayBuffer>;
  try {
    keyBytes = base64ToBytes(base64Key);
  } catch {
    throw Error("Invalid AES-256-GCM key: must be valid base64 of 32 bytes (256 bits)");
  }
  if (keyBytes.byteLength !== AES_256_KEY_BYTES) {
    throw Error(
      `Invalid AES-256-GCM key length: expected ${AES_256_KEY_BYTES} bytes (256 bits), got ${keyBytes.byteLength}`,
    );
  }
  return crypto.subtle.importKey("raw", keyBytes, { name: "AES-GCM" }, false, usage);
}

export async function encryptPat(plaintext: string, base64Key: string): Promise<string> {
  const key = await importAes256GcmKey(base64Key, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(GCM_IV_BYTES)));
  const encoded = new TextEncoder().encode(plaintext);
  const encryptedBuffer = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoded);
  const encryptedBytes = new Uint8Array(encryptedBuffer);
  const combined = new Uint8Array(GCM_IV_BYTES + encryptedBytes.byteLength);
  combined.set(iv, 0);
  combined.set(encryptedBytes, GCM_IV_BYTES);
  return bytesToBase64(combined);
}

export async function decryptPat(ciphertext: string, base64Key: string): Promise<string> {
  const key = await importAes256GcmKey(base64Key, ["decrypt"]);
  const combined = base64ToBytes(ciphertext);
  if (combined.byteLength < GCM_IV_BYTES + GCM_TAG_BYTES) {
    throw Error("Invalid encrypted payload: too short");
  }
  const iv = combined.slice(0, GCM_IV_BYTES);
  const encryptedBytes = combined.slice(GCM_IV_BYTES);
  const decryptedBuffer = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, encryptedBytes);
  return new TextDecoder().decode(decryptedBuffer);
}
