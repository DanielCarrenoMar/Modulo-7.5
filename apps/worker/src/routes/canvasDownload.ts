import { resolveCanvasOrigin, type WorkerEnv } from "../env.ts";
import { createHeaders, createResponse } from "../httpUtils.ts";
import { shouldForwardAuthorization, validateDownloadUrl } from "../security/ssrf.ts";

const CANVAS_USER_AGENT = "Modulo7-PWA/1.0";
const BROWSER_FALLBACK_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const DEFAULT_DOWNLOAD_ACCEPT =
  "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8";
const DEFAULT_ACCEPT_LANGUAGE = "es-ES,es;q=0.9,en;q=0.8";
const MAX_REDIRECT_HOPS = 5;
const REDIRECT_STATUSES = [301, 302, 303, 307, 308];
const SAFE_DOWNLOAD_HEADERS = [
  "content-type",
  "content-disposition",
  "content-length",
  "cache-control",
] as const;

export async function handleCanvasDownload(
  request: Request,
  url: URL,
  env: WorkerEnv,
  fetchImpl: typeof fetch,
): Promise<Response> {
  if (request.method.toUpperCase() !== "GET") {
    return Response.json({ error: "Method Not Allowed" }, { status: 405 });
  }

  const rawTarget = url.searchParams.get("url");
  if (!rawTarget || !rawTarget.trim()) {
    return Response.json({ error: "Missing url query parameter" }, { status: 400 });
  }

  const initialValidation = validateDownloadUrl(rawTarget);
  if (!initialValidation.ok) {
    const status = initialValidation.reason === "malformed" ? 400 : 403;
    return Response.json({ error: "Download target rejected" }, { status });
  }

  const canvasOrigin = resolveCanvasOrigin(env);
  const incomingAuth = request.headers.get("Authorization");
  const incomingUserAgent = request.headers.get("User-Agent")?.trim() || BROWSER_FALLBACK_USER_AGENT;
  const incomingAcceptLanguage =
    request.headers.get("Accept-Language")?.trim() || DEFAULT_ACCEPT_LANGUAGE;
  const rawAccept = request.headers.get("Accept")?.trim();
  const explicitAccept = rawAccept && rawAccept !== "*/*" ? rawAccept : null;
  let currentUrl = initialValidation.url;

  try {
    for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop += 1) {
      const isCanvasOrigin = shouldForwardAuthorization(currentUrl, canvasOrigin);
      const buildHopHeaders = (options: {
        acceptValue: string | null;
        useBrowserHeaders: boolean;
      }): Headers => {
        const upstreamHeaders = createHeaders();
        upstreamHeaders.set(
          "User-Agent",
          options.useBrowserHeaders ? incomingUserAgent : CANVAS_USER_AGENT,
        );
        if (options.acceptValue) {
          upstreamHeaders.set("Accept", options.acceptValue);
        }
        if (options.useBrowserHeaders) {
          upstreamHeaders.set("Accept-Language", incomingAcceptLanguage);
        }
        if (incomingAuth && isCanvasOrigin) {
          upstreamHeaders.set("Authorization", incomingAuth);
        }
        return upstreamHeaders;
      };

      const attempts: Array<{ acceptValue: string | null; useBrowserHeaders: boolean }> =
        isCanvasOrigin
          ? [
              { acceptValue: explicitAccept, useBrowserHeaders: false },
              { acceptValue: DEFAULT_DOWNLOAD_ACCEPT, useBrowserHeaders: true },
            ]
          : [
              { acceptValue: explicitAccept ?? DEFAULT_DOWNLOAD_ACCEPT, useBrowserHeaders: true },
              { acceptValue: "*/*", useBrowserHeaders: true },
              { acceptValue: null, useBrowserHeaders: true },
            ];

      let upstreamResponse: Response | null = null;
      for (let attempt = 0; attempt < attempts.length; attempt += 1) {
        const candidate = attempts[attempt]!;
        const hopHeaders = buildHopHeaders(candidate);
        upstreamResponse = await fetchImpl(currentUrl.toString(), {
          method: "GET",
          headers: hopHeaders,
          redirect: "manual",
        });

        if (upstreamResponse.status !== 406) {
          break;
        }

        let bodyPreview = "";
        try {
          bodyPreview = (await upstreamResponse.clone().text()).slice(0, 300);
        } catch {
          // Ignore body read failures when logging diagnostics.
        }

        console.warn("canvasDownload upstream 406", {
          hop,
          host: currentUrl.hostname,
          pathname: currentUrl.pathname,
          attempt,
          sentAccept: candidate.acceptValue,
          sentUserAgent: hopHeaders.get("User-Agent"),
          contentType: upstreamResponse.headers.get("content-type"),
          server: upstreamResponse.headers.get("server"),
          bodyPreview,
        });
      }

      if (!upstreamResponse) {
        return Response.json({ error: "Upstream download request failed" }, { status: 502 });
      }

      if (REDIRECT_STATUSES.includes(upstreamResponse.status)) {
        const location = upstreamResponse.headers.get("Location");
        if (!location) {
          return Response.json({ error: "Redirect without Location header" }, { status: 502 });
        }

        const nextValidation = validateDownloadUrl(location, currentUrl.toString());
        if (!nextValidation.ok) {
          return Response.json({ error: "Redirect target rejected" }, { status: 403 });
        }

        if (hop === MAX_REDIRECT_HOPS) {
          return Response.json({ error: "Too many redirects" }, { status: 502 });
        }

        currentUrl = nextValidation.url;
        continue;
      }

      const responseHeaders = createHeaders();
      for (const headerName of SAFE_DOWNLOAD_HEADERS) {
        const value = upstreamResponse.headers.get(headerName);
        if (value !== null) {
          responseHeaders.set(headerName, value);
        }
      }

      return createResponse(upstreamResponse.body, {
        status: upstreamResponse.status,
        headers: responseHeaders,
      });
    }

    return Response.json({ error: "Too many redirects" }, { status: 502 });
  } catch {
    return Response.json({ error: "Upstream download request failed" }, { status: 502 });
  }
}
