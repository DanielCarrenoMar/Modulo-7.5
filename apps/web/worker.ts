interface AssetsEnv {
  ASSETS: {
    fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
  };
}

const STATIC_ASSET_EXTENSION_PATTERN =
  /\.(?:js|mjs|css|map|wasm|png|jpe?g|gif|webp|svg|ico|woff2?|ttf|json|webmanifest)$/i;

function isStaticAssetRequest(pathname: string): boolean {
  return pathname.startsWith("/assets/") || STATIC_ASSET_EXTENSION_PATTERN.test(pathname);
}

export default {
  async fetch(request: Request, env: AssetsEnv): Promise<Response> {
    const url = new URL(request.url);

    if (isStaticAssetRequest(url.pathname)) {
      return new Response("Not Found", {
        status: 404,
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "no-store",
        },
      });
    }

    const indexUrl = new URL("/index.html", url.origin);
    const indexRequest = new Request(indexUrl, {
      method: request.method === "HEAD" ? "HEAD" : "GET",
      headers: request.headers,
    });
    const response = await env.ASSETS.fetch(indexRequest);
    const headers = new Headers(response.headers);
    headers.set("Cache-Control", "no-cache");

    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  },
};
