interface AssetsEnv {
  ASSETS: {
    fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
  };
}

const STATIC_ASSET_EXTENSION_PATTERN =
  /\.(?:js|mjs|css|map|wasm|png|jpe?g|gif|webp|svg|ico|woff2?|ttf|json|webmanifest)$/i;

const SECURITY_HEADERS: Record<string, string> = {
  "Content-Security-Policy":
    "default-src 'self'; script-src 'self' https://static.cloudflareinsights.com https://apis.google.com https://www.gstatic.com; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data: https:; media-src 'self' blob:; connect-src 'self' https: http://127.0.0.1:* http://localhost:*; frame-src 'self' https://docs.google.com https://drive.google.com https://accounts.google.com; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
};

function applySecurityHeaders(headers: Headers): void {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    headers.set(name, value);
  }
}

function isStaticAssetRequest(pathname: string): boolean {
  return pathname.startsWith("/assets/") || STATIC_ASSET_EXTENSION_PATTERN.test(pathname);
}

export default {
  async fetch(request: Request, env: AssetsEnv): Promise<Response> {
    const method = request.method.toUpperCase();
    if (method !== "GET" && method !== "HEAD") {
      const headers = new Headers({
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
        Allow: "GET, HEAD",
      });
      applySecurityHeaders(headers);
      return new Response("Method Not Allowed", { status: 405, headers });
    }

    const url = new URL(request.url);

    if (isStaticAssetRequest(url.pathname)) {
      const headers = new Headers({
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
      });
      applySecurityHeaders(headers);
      return new Response("Not Found", {
        status: 404,
        headers,
      });
    }

    const indexUrl = new URL("/index.html", url.origin);
    const indexRequest = new Request(indexUrl, {
      method: method === "HEAD" ? "HEAD" : "GET",
      headers: request.headers,
    });
    const response = await env.ASSETS.fetch(indexRequest);
    const headers = new Headers(response.headers);
    headers.set("Cache-Control", "no-cache");
    applySecurityHeaders(headers);

    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  },
};
