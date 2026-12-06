import { describe, expect, it, vi } from "vitest";
import { createWorkerHandler, type WorkerEnv } from "../index.ts";

const TEST_ENV: WorkerEnv = {
  ALLOWED_ORIGINS:
    "https://modulo-7-5-web.danielcm.workers.dev,https://dev-modulo-7-5-web.danielcm.workers.dev",
  GOOGLE_CLIENT_ID: "client-id-123",
  GOOGLE_CLIENT_SECRET: "client-secret-456",
  GOOGLE_REDIRECT_URI: "https://modulo-7-5-web.danielcm.workers.dev/settings/google-drive",
};

describe("Google Drive OAuth worker routes", () => {
  it("builds an OAuth URL for allowed redirect URIs and rejects disallowed ones", async () => {
    const handler = createWorkerHandler();

    const okRes = await handler.fetch(
      new Request(
        "https://worker.example.com/google-drive/auth/url?redirect_uri=https%3A%2F%2Fdev-modulo-7-5-web.danielcm.workers.dev%2Fsettings%2Fgoogle-drive",
      ),
      TEST_ENV,
    );
    expect(okRes.status).toBe(200);
    const okData = (await okRes.json()) as { url: string; state: string };
    const authUrl = new URL(okData.url);
    expect(authUrl.origin).toBe("https://accounts.google.com");
    expect(authUrl.searchParams.get("client_id")).toBe("client-id-123");
    expect(authUrl.searchParams.get("redirect_uri")).toBe(
      "https://dev-modulo-7-5-web.danielcm.workers.dev/settings/google-drive",
    );
    expect(authUrl.searchParams.get("scope")).toContain(
      "https://www.googleapis.com/auth/drive.file",
    );
    expect(authUrl.searchParams.get("scope")).toContain("https://www.googleapis.com/auth/notebook");
    expect(authUrl.searchParams.get("access_type")).toBe("offline");
    expect(authUrl.searchParams.get("prompt")).toBe("consent");
    expect(authUrl.searchParams.get("state")).toBe(okData.state);

    const badRes = await handler.fetch(
      new Request(
        "https://worker.example.com/google-drive/auth/url?redirect_uri=https%3A%2F%2Fevil.example.com%2Fsettings%2Fgoogle-drive",
      ),
      TEST_ENV,
    );
    expect(badRes.status).toBe(400);
  });

  it("exchanges an authorization code for accessToken, expiresAt, and user email", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const targetUrl =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (targetUrl === "https://oauth2.googleapis.com/token") {
        return Response.json({
          access_token: "ya29.test-access-token",
          refresh_token: "1//test-refresh-token",
          expires_in: 3600,
          token_type: "Bearer",
        });
      }
      if (targetUrl === "https://www.googleapis.com/oauth2/v2/userinfo") {
        return Response.json({ email: "dacarreno.24@est.ucab.edu.ve" });
      }
      return Response.json({ error: "Unexpected URL" }, { status: 500 });
    });

    const handler = createWorkerHandler({
      fetchImpl: fetchMock,
      now: () => 1_700_000_000_000,
    });

    const res = await handler.fetch(
      new Request("https://worker.example.com/google-drive/auth/exchange", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code: "4/0AdTestCode",
          redirectUri: "https://modulo-7-5-web.danielcm.workers.dev/settings/google-drive",
        }),
      }),
      TEST_ENV,
    );

    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      accessToken: string;
      expiresAt: number;
      email?: string;
    };
    expect(data).toEqual({
      accessToken: "ya29.test-access-token",
      refreshToken: "1//test-refresh-token",
      expiresAt: 1_700_003_600_000,
      email: "dacarreno.24@est.ucab.edu.ve",
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("refreshes an expired accessToken using refreshToken and rejects invalid tokens", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (_input, init) => {
      const bodyText = typeof init?.body === "string" ? init.body : "";
      const params = new URLSearchParams(bodyText);
      if (params.get("refresh_token") === "1//revoked-token") {
        return Response.json(
          { error: "invalid_grant", error_description: "Token has been expired or revoked." },
          { status: 400 },
        );
      }
      return Response.json({
        access_token: "ya29.refreshed-access-token",
        expires_in: 3600,
        token_type: "Bearer",
      });
    });

    const handler = createWorkerHandler({
      fetchImpl: fetchMock,
      now: () => 1_700_005_000_000,
    });

    const okRes = await handler.fetch(
      new Request("https://worker.example.com/google-drive/auth/refresh", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshToken: "1//valid-refresh-token" }),
      }),
      TEST_ENV,
    );
    expect(okRes.status).toBe(200);
    expect(await okRes.json()).toEqual({
      accessToken: "ya29.refreshed-access-token",
      expiresAt: 1_700_008_600_000,
    });

    const revokedRes = await handler.fetch(
      new Request("https://worker.example.com/google-drive/auth/refresh", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshToken: "1//revoked-token" }),
      }),
      TEST_ENV,
    );
    expect(revokedRes.status).toBe(401);
  });
});
