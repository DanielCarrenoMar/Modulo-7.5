import type { WebPushDispatchMessage, WorkerEnv } from "../env.ts";

const TEXT_ENCODER = new TextEncoder();
const DEFAULT_RECORD_SIZE = 4096;
const WEB_PUSH_FETCH_TIMEOUT_MS = 10_000;
const ALLOWED_WEB_PUSH_HOST_PATTERNS = [
  /^fcm\.googleapis\.com$/i,
  /^android\.googleapis\.com$/i,
  /^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.push\.services\.mozilla\.com$/i,
  /^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.notify\.windows\.com$/i,
  /^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.push\.apple\.com$/i,
] as const;

export type WebPushValidationResult = { ok: true; endpoint: URL } | { ok: false; error: string };

export function validateWebPushSubscription(subscription: unknown): WebPushValidationResult {
  if (!subscription || typeof subscription !== "object" || Array.isArray(subscription)) {
    return { ok: false, error: "Invalid Web Push subscription payload" };
  }

  const candidate = subscription as {
    endpoint?: unknown;
    keys?: { p256dh?: unknown; auth?: unknown } | null;
  };

  if (typeof candidate.endpoint !== "string" || !candidate.endpoint.trim()) {
    return { ok: false, error: "Missing Web Push endpoint" };
  }

  const parsedEndpoint = URL.parse(candidate.endpoint.trim());
  if (!parsedEndpoint) {
    return { ok: false, error: "Malformed Web Push endpoint URL" };
  }

  if (parsedEndpoint.protocol !== "https:") {
    return { ok: false, error: "Web Push endpoint must use HTTPS" };
  }

  if (parsedEndpoint.username || parsedEndpoint.password || parsedEndpoint.port) {
    return { ok: false, error: "Web Push endpoint must not include credentials or explicit port" };
  }

  const hostname = parsedEndpoint.hostname.toLowerCase();
  if (!ALLOWED_WEB_PUSH_HOST_PATTERNS.some((pattern) => pattern.test(hostname))) {
    return { ok: false, error: "Web Push endpoint host is not allowed" };
  }

  if (!candidate.keys || typeof candidate.keys !== "object" || Array.isArray(candidate.keys)) {
    return { ok: false, error: "Missing Web Push encryption keys" };
  }

  if (typeof candidate.keys.p256dh !== "string" || typeof candidate.keys.auth !== "string") {
    return { ok: false, error: "Invalid Web Push encryption key types" };
  }

  try {
    const p256dhBytes = base64UrlDecode(candidate.keys.p256dh);
    if (p256dhBytes.byteLength !== 65 || p256dhBytes[0] !== 0x04) {
      return { ok: false, error: "Invalid Web Push p256dh public key" };
    }
    const authBytes = base64UrlDecode(candidate.keys.auth);
    if (authBytes.byteLength !== 16) {
      return { ok: false, error: "Invalid Web Push auth secret" };
    }
  } catch {
    return { ok: false, error: "Malformed Web Push encryption keys" };
  }

  return { ok: true, endpoint: parsedEndpoint };
}

export class WebPushDeliveryError extends Error {
  readonly status: number;

  constructor(status: number) {
    super(`Web Push delivery failed with status ${status}`);
    this.name = "WebPushDeliveryError";
    this.status = status;
  }
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}

function concatBytes(...arrays: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  const totalLength = arrays.reduce((sum, arr) => sum + arr.byteLength, 0);
  const buffer = new ArrayBuffer(totalLength);
  const result = new Uint8Array(buffer);
  let offset = 0;
  for (const arr of arrays) {
    result.set(arr, offset);
    offset += arr.byteLength;
  }
  return result;
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function base64UrlDecode(input: string): Uint8Array<ArrayBuffer> {
  const normalized = input.trim();
  const padding = "=".repeat((4 - (normalized.length % 4)) % 4);
  const base64 = (normalized + padding).replaceAll("-", "+").replaceAll("_", "/");
  const binary = atob(base64);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function hkdfSha256(
  salt: Uint8Array,
  ikm: Uint8Array,
  info: Uint8Array,
  lengthBytes: number,
): Promise<Uint8Array<ArrayBuffer>> {
  const keyMaterial = await crypto.subtle.importKey("raw", toArrayBuffer(ikm), "HKDF", false, [
    "deriveBits",
  ]);
  const derived = await crypto.subtle.deriveBits(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: toArrayBuffer(salt),
      info: toArrayBuffer(info),
    },
    keyMaterial,
    lengthBytes * 8,
  );
  return new Uint8Array(derived);
}

async function createVapidAuthorizationHeader(
  endpoint: string,
  vapidPublicKey: string,
  vapidPrivateKey: string,
  vapidSubject: string,
  nowSeconds: number,
): Promise<string> {
  const parsedEndpoint = URL.parse(endpoint);
  if (!parsedEndpoint) {
    throw Error("Invalid Web Push subscription endpoint");
  }

  const publicKeyBytes = base64UrlDecode(vapidPublicKey);
  if (publicKeyBytes.byteLength !== 65 || publicKeyBytes[0] !== 0x04) {
    throw Error("Invalid VAPID_PUBLIC_KEY format; expected 65-byte uncompressed P-256 key");
  }

  const x = base64UrlEncode(publicKeyBytes.slice(1, 33));
  const y = base64UrlEncode(publicKeyBytes.slice(33, 65));
  const d = vapidPrivateKey.trim();

  const signingKey = await crypto.subtle.importKey(
    "jwk",
    {
      kty: "EC",
      crv: "P-256",
      x,
      y,
      d,
    },
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );

  const headerSegment = base64UrlEncode(
    TEXT_ENCODER.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })),
  );
  const payloadSegment = base64UrlEncode(
    TEXT_ENCODER.encode(
      JSON.stringify({
        aud: parsedEndpoint.origin,
        exp: nowSeconds + 12 * 60 * 60,
        sub: vapidSubject,
      }),
    ),
  );
  const signingInput = `${headerSegment}.${payloadSegment}`;
  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    signingKey,
    toArrayBuffer(TEXT_ENCODER.encode(signingInput)),
  );

  const jwt = `${signingInput}.${base64UrlEncode(new Uint8Array(signature))}`;
  return `vapid t=${jwt}, k=${vapidPublicKey.trim()}`;
}

async function encryptWebPushPayload(
  payloadText: string,
  p256dhKey: string,
  authSecretKey: string,
): Promise<Uint8Array<ArrayBuffer>> {
  const uaPublicBytes = base64UrlDecode(p256dhKey);
  const authSecret = base64UrlDecode(authSecretKey);

  const ephemeralKeys = (await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"],
  )) as CryptoKeyPair;

  const asPublicBytes = new Uint8Array(
    (await crypto.subtle.exportKey("raw", ephemeralKeys.publicKey)) as ArrayBuffer,
  );
  const uaPublicKey = await crypto.subtle.importKey(
    "raw",
    toArrayBuffer(uaPublicBytes),
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  );

  const sharedSecret = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: "ECDH", public: uaPublicKey } as unknown as SubtleCryptoDeriveKeyAlgorithm,
      ephemeralKeys.privateKey,
      256,
    ),
  );

  const keyInfo = concatBytes(TEXT_ENCODER.encode("WebPush: info\0"), uaPublicBytes, asPublicBytes);
  const ikm = await hkdfSha256(authSecret, sharedSecret, keyInfo, 32);

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdfSha256(salt, ikm, TEXT_ENCODER.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdfSha256(salt, ikm, TEXT_ENCODER.encode("Content-Encoding: nonce\0"), 12);

  const aesKey = await crypto.subtle.importKey("raw", toArrayBuffer(cek), "AES-GCM", false, [
    "encrypt",
  ]);
  const paddedPlaintext = concatBytes(TEXT_ENCODER.encode(payloadText), new Uint8Array([0x02]));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: toArrayBuffer(nonce), tagLength: 128 },
      aesKey,
      toArrayBuffer(paddedPlaintext),
    ),
  );

  const recordHeader = new Uint8Array(5);
  const view = new DataView(recordHeader.buffer);
  view.setUint32(0, DEFAULT_RECORD_SIZE, false);
  recordHeader[4] = asPublicBytes.byteLength;

  return concatBytes(salt, recordHeader, asPublicBytes, ciphertext);
}

/**
 * Dispatches an encrypted Web Push message (RFC 8291 aes128gcm + RFC 8292 VAPID ES256).
 */
export async function dispatchWebPush(
  message: WebPushDispatchMessage,
  env: WorkerEnv,
  fetchImpl: typeof fetch,
): Promise<void> {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) {
    throw Error("VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY must be configured for Web Push delivery");
  }

  const validation = validateWebPushSubscription(message.subscription);
  if (!validation.ok) {
    throw Error(validation.error);
  }

  const vapidSubject = env.VAPID_SUBJECT?.trim() || "mailto:soporte@modulo7.ucab.edu.ve";
  const nowSeconds = Math.floor(Date.now() / 1000);
  const authorization = await createVapidAuthorizationHeader(
    validation.endpoint.toString(),
    env.VAPID_PUBLIC_KEY,
    env.VAPID_PRIVATE_KEY,
    vapidSubject,
    nowSeconds,
  );

  const encryptedBody = await encryptWebPushPayload(
    JSON.stringify(message.payload),
    message.subscription.keys.p256dh,
    message.subscription.keys.auth,
  );

  const response = await fetchImpl(validation.endpoint.toString(), {
    method: "POST",
    headers: {
      Authorization: authorization,
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      TTL: "86400",
    },
    body: toArrayBuffer(encryptedBody),
    redirect: "manual",
    signal: AbortSignal.timeout(WEB_PUSH_FETCH_TIMEOUT_MS),
  });

  if (!response.ok && response.status !== 201 && response.status !== 202) {
    throw new WebPushDeliveryError(response.status);
  }
}
