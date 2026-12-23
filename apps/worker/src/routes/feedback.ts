import { Hono } from "hono";
import type { WorkerHonoEnv } from "../appEnv.ts";
import { methodNotAllowed, requireCanvasAuth } from "../middleware.ts";

export type FeedbackType = "bug" | "mejora" | "idea";

const ALLOWED_TYPES = new Set<FeedbackType>(["bug", "mejora", "idea"]);

const TYPE_LABEL_MAP: Record<FeedbackType, string> = {
  bug: "bug",
  mejora: "enhancement",
  idea: "idea",
};

const TYPE_TITLE_PREFIX: Record<FeedbackType, string> = {
  bug: "Bug",
  mejora: "Mejora",
  idea: "Idea",
};

const MAX_TITLE_LENGTH = 120;
const MAX_DESCRIPTION_LENGTH = 4000;
const MAX_METADATA_VALUE_LENGTH = 300;
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT_MAX_REQUESTS = 3;
const REPO_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

const feedbackRateLimitBuckets = new Map<string, number[]>();

export function resetFeedbackRateLimitForTests(): void {
  feedbackRateLimitBuckets.clear();
}

function checkRateLimit(userId: string, nowMs: number): boolean {
  const cutoff = nowMs - RATE_LIMIT_WINDOW_MS;
  const recent = (feedbackRateLimitBuckets.get(userId) ?? []).filter((ts) => ts > cutoff);
  if (recent.length >= RATE_LIMIT_MAX_REQUESTS) {
    feedbackRateLimitBuckets.set(userId, recent);
    return false;
  }
  recent.push(nowMs);
  feedbackRateLimitBuckets.set(userId, recent);
  return true;
}

function sanitizeMetadataText(raw: unknown): string | null {
  if (typeof raw !== "string") {
    return null;
  }
  const trimmed = raw.trim().replaceAll("\r", " ").replaceAll("\n", " ");
  if (!trimmed) {
    return null;
  }
  return trimmed.slice(0, MAX_METADATA_VALUE_LENGTH);
}

function buildIssueBody(
  type: FeedbackType,
  description: string,
  metadata: { appVersion: string | null; platform: string | null; userAgent: string | null } | null,
): string {
  const sections: string[] = [
    description,
    "",
    "---",
    `**Tipo:** ${TYPE_TITLE_PREFIX[type]}`,
  ];

  if (metadata && (metadata.appVersion || metadata.platform || metadata.userAgent)) {
    const metaLines: string[] = ["", "**Datos técnicos:**"];
    if (metadata.appVersion) {
      metaLines.push(`- Versión: \`${metadata.appVersion}\``);
    }
    if (metadata.platform) {
      metaLines.push(`- Plataforma: \`${metadata.platform}\``);
    }
    if (metadata.userAgent) {
      metaLines.push(`- Navegador: \`${metadata.userAgent}\``);
    }
    sections.push(...metaLines);
  }

  return sections.join("\n");
}

export const feedbackRoutes = new Hono<WorkerHonoEnv>();

feedbackRoutes.post("/", requireCanvasAuth, async (c) => {
  const auth = c.get("canvasAuth");
  const nowMs = c.get("nowMs");
  const fetchImpl = c.get("fetchImpl");

  const githubToken = c.env.GITHUB_FEEDBACK_TOKEN?.trim();
  const githubRepo = c.env.GITHUB_FEEDBACK_REPO?.trim();
  if (!githubToken || !githubRepo || !REPO_PATTERN.test(githubRepo)) {
    return c.json({ error: "El servicio de sugerencias no está configurado." }, 503);
  }

  let body: Record<string, unknown>;
  try {
    body = (await c.req.json()) as Record<string, unknown>;
  } catch {
    return c.json({ error: "JSON inválido." }, 400);
  }

  const rawType = typeof body.type === "string" ? body.type.trim().toLowerCase() : "";
  if (!ALLOWED_TYPES.has(rawType as FeedbackType)) {
    return c.json({ error: "Tipo inválido. Usa: bug, mejora o idea." }, 400);
  }
  const type = rawType as FeedbackType;

  const title = typeof body.title === "string" ? body.title.trim() : "";
  if (!title || title.length > MAX_TITLE_LENGTH) {
    return c.json(
      { error: `El título es obligatorio (máximo ${MAX_TITLE_LENGTH} caracteres).` },
      400,
    );
  }

  const description = typeof body.description === "string" ? body.description.trim() : "";
  if (!description || description.length > MAX_DESCRIPTION_LENGTH) {
    return c.json(
      { error: `La descripción es obligatoria (máximo ${MAX_DESCRIPTION_LENGTH} caracteres).` },
      400,
    );
  }

  if (!checkRateLimit(auth.userId, nowMs)) {
    return c.json(
      { error: "Has enviado demasiadas sugerencias recientemente. Intenta más tarde." },
      429,
    );
  }

  let metadata: {
    appVersion: string | null;
    platform: string | null;
    userAgent: string | null;
  } | null = null;
  if (body.metadata && typeof body.metadata === "object") {
    const rawMeta = body.metadata as Record<string, unknown>;
    metadata = {
      appVersion: sanitizeMetadataText(rawMeta.appVersion),
      platform: sanitizeMetadataText(rawMeta.platform),
      userAgent: sanitizeMetadataText(rawMeta.userAgent),
    };
  }

  const issueTitle = `[${TYPE_TITLE_PREFIX[type]}] ${title}`;
  const issueBody = buildIssueBody(type, description, metadata);
  const label = TYPE_LABEL_MAP[type];

  let upstreamResponse: Response;
  try {
    upstreamResponse = await fetchImpl(`https://api.github.com/repos/${githubRepo}/issues`, {
      method: "POST",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${githubToken}`,
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "modulo7-worker",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        title: issueTitle,
        body: issueBody,
        labels: [label],
      }),
    });
  } catch {
    return c.json({ error: "No se pudo conectar con GitHub." }, 502);
  }

  if (!upstreamResponse.ok) {
    return c.json(
      {
        error: "No se pudo crear el issue en GitHub.",
        upstreamStatus: upstreamResponse.status,
      },
      502,
    );
  }

  let created: { number?: unknown; html_url?: unknown; title?: unknown };
  try {
    created = (await upstreamResponse.json()) as {
      number?: unknown;
      html_url?: unknown;
      title?: unknown;
    };
  } catch {
    return c.json({ error: "Respuesta inválida de GitHub." }, 502);
  }

  if (typeof created.number !== "number" || typeof created.html_url !== "string") {
    return c.json({ error: "Respuesta incompleta de GitHub." }, 502);
  }

  return c.json(
    {
      ok: true,
      issue: {
        number: created.number,
        url: created.html_url,
        title: typeof created.title === "string" ? created.title : issueTitle,
      },
    },
    201,
  );
});

feedbackRoutes.all("/", methodNotAllowed);
