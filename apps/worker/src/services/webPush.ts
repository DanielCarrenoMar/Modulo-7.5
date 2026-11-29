import type { WebPushDispatchMessage, WorkerEnv } from "../env.ts";

/**
 * Dispatches a Web Push message to the subscription endpoint.
 * Note: In production Cloudflare Workers, full RFC 8291 payload encryption + VAPID JWT
 * can be layered here; tests inject `deps.sendWebPush` to verify dispatch payloads.
 */
export async function dispatchWebPush(
  message: WebPushDispatchMessage,
  env: WorkerEnv,
  fetchImpl: typeof fetch,
): Promise<void> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    TTL: "86400",
  };
  if (env.VAPID_PUBLIC_KEY && env.VAPID_SUBJECT) {
    headers["X-Vapid-Subject"] = env.VAPID_SUBJECT;
  }

  const response = await fetchImpl(message.subscription.endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify(message.payload),
  });

  if (!response.ok && response.status !== 201 && response.status !== 202) {
    throw Error(`Web Push delivery failed with status ${response.status}`);
  }
}
