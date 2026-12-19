import { describe, expect, it, vi } from "vitest";
import { dispatchWebPush } from "./webPush.ts";

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

describe("dispatchWebPush", () => {
  it("encrypts payload with aes128gcm and signs VAPID ES256 Authorization header", async () => {
    const vapidKeyPair = (await crypto.subtle.generateKey(
      { name: "ECDSA", namedCurve: "P-256" },
      true,
      ["sign", "verify"],
    )) as CryptoKeyPair;
    const vapidPublicRaw = new Uint8Array(
      (await crypto.subtle.exportKey("raw", vapidKeyPair.publicKey)) as ArrayBuffer,
    );
    const vapidPrivateJwk = (await crypto.subtle.exportKey(
      "jwk",
      vapidKeyPair.privateKey,
    )) as JsonWebKey;

    const uaKeyPair = (await crypto.subtle.generateKey(
      { name: "ECDH", namedCurve: "P-256" },
      true,
      ["deriveBits"],
    )) as CryptoKeyPair;
    const uaPublicRaw = new Uint8Array(
      (await crypto.subtle.exportKey("raw", uaKeyPair.publicKey)) as ArrayBuffer,
    );
    const authSecret = crypto.getRandomValues(new Uint8Array(16));

    const fetchMock = vi.fn<typeof fetch>(async () => new Response(null, { status: 201 }));

    await dispatchWebPush(
      {
        subscription: {
          endpoint: "https://fcm.googleapis.com/fcm/send/test-sub",
          keys: {
            p256dh: toBase64Url(uaPublicRaw),
            auth: toBase64Url(authSecret),
          },
        },
        payload: {
          kind: "grade_update",
          title: "Nueva calificación",
          body: "Parcial 1: 18 / 20",
          tag: "grade-1",
          url: "/courses/101",
        },
      },
      {
        VAPID_PUBLIC_KEY: toBase64Url(vapidPublicRaw),
        VAPID_PRIVATE_KEY: vapidPrivateJwk.d,
        VAPID_SUBJECT: "mailto:soporte@modulo7.ucab.edu.ve",
      },
      fetchMock,
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe("https://fcm.googleapis.com/fcm/send/test-sub");
    expect(init?.method).toBe("POST");

    const headers = init?.headers as Record<string, string>;
    expect(headers["Content-Encoding"]).toBe("aes128gcm");
    expect(headers["Content-Type"]).toBe("application/octet-stream");
    expect(headers.TTL).toBe("86400");
    expect(headers.Authorization).toMatch(/^vapid t=[^.]+\.[^.]+\.[^,]+, k=/);
    expect(init?.redirect).toBe("manual");

    const bodyBytes = new Uint8Array(init?.body as ArrayBuffer);
    // 16-byte salt + 4-byte rs + 1-byte idlen (65) + 65-byte ephemeral key + ciphertext
    expect(bodyBytes.byteLength).toBeGreaterThan(86);
    expect(bodyBytes[20]).toBe(65);
  });

  it("rejects disallowed, insecure, or malformed Web Push endpoints before calling fetch", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => new Response(null, { status: 201 }));
    const env = {
      VAPID_PUBLIC_KEY: "test-pub",
      VAPID_PRIVATE_KEY: "test-priv",
    };

    const invalidEndpoints = [
      "http://fcm.googleapis.com/fcm/send/sub",
      "https://fcm.googleapis.com:8443/fcm/send/sub",
      "https://evil.example.com/hook",
      "https://169.254.169.254/latest/meta-data",
      "https://modulo7.ucab.edu.ve/api/v1/users/self",
    ];

    for (const endpoint of invalidEndpoints) {
      await expect(
        dispatchWebPush(
          {
            subscription: {
              endpoint,
              keys: {
                p256dh:
                  "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM",
                auth: "tBHItJI5svbpez7KI4CCXg",
              },
            },
            payload: {
              kind: "due_reminder",
              title: "Entrega",
              body: "Test",
              tag: "rem-1",
            },
          },
          env,
          fetchMock,
        ),
      ).rejects.toThrow(/Web Push endpoint/);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("throws when VAPID keys are missing", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => new Response(null, { status: 201 }));

    await expect(
      dispatchWebPush(
        {
          subscription: {
            endpoint: "https://fcm.googleapis.com/fcm/send/test-sub",
            keys: { p256dh: "abc", auth: "def" },
          },
          payload: {
            kind: "due_reminder",
            title: "Entrega",
            body: "Faltan 2 horas",
            tag: "rem-1",
          },
        },
        {},
        fetchMock,
      ),
    ).rejects.toThrow(/VAPID_PUBLIC_KEY/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
