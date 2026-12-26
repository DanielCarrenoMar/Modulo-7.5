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
    expect(authUrl.searchParams.get("scope")).toContain(
      "https://www.googleapis.com/auth/userinfo.email",
    );
    expect(authUrl.searchParams.get("scope")).not.toContain(
      "https://www.googleapis.com/auth/notebook",
    );
    expect(authUrl.searchParams.get("access_type")).toBe("offline");
    expect(authUrl.searchParams.get("prompt")).toBe("consent");
    expect(authUrl.searchParams.get("state")).toBe(okData.state);

    const notebookRes = await handler.fetch(
      new Request(
        "https://worker.example.com/google-drive/auth/url?redirect_uri=https%3A%2F%2Fdev-modulo-7-5-web.danielcm.workers.dev%2Fsettings%2Fgoogle-drive&include_notebook=true",
      ),
      TEST_ENV,
    );
    expect(notebookRes.status).toBe(200);
    const notebookData = (await notebookRes.json()) as { url: string };
    const notebookAuthUrl = new URL(notebookData.url);
    expect(notebookAuthUrl.searchParams.get("scope")).toContain(
      "https://www.googleapis.com/auth/drive.file",
    );
    expect(notebookAuthUrl.searchParams.get("scope")).toContain(
      "https://www.googleapis.com/auth/notebook",
    );

    const badRes = await handler.fetch(
      new Request(
        "https://worker.example.com/google-drive/auth/url?redirect_uri=https%3A%2F%2Fevil.example.com%2Fsettings%2Fgoogle-drive",
      ),
      TEST_ENV,
    );
    expect(badRes.status).toBe(400);
  });

  it("exchanges an authorization code for accessToken, expiresAt, and user email", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({
          access_token: "ya29.test-access-token",
          refresh_token: "1//test-refresh-token",
          expires_in: 3600,
          scope: "https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/userinfo.email",
          token_type: "Bearer",
        }),
      )
      .mockResolvedValueOnce(Response.json({ email: "dacarreno.24@est.ucab.edu.ve" }));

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
      scope: "https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/userinfo.email",
      email: "dacarreno.24@est.ucab.edu.ve",
    });
  });

  it("refreshes an expired accessToken using refreshToken", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      Response.json({
        access_token: "ya29.refreshed-access-token",
        expires_in: 3600,
        token_type: "Bearer",
      }),
    );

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
  });

  it("rejects invalid or revoked refresh tokens with 401", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      Response.json(
        { error: "invalid_grant", error_description: "Token has been expired or revoked." },
        { status: 400 },
      ),
    );

    const handler = createWorkerHandler({
      fetchImpl: fetchMock,
      now: () => 1_700_005_000_000,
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
