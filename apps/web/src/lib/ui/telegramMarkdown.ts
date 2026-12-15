export type InlineNode =
  | { type: "text"; text: string }
  | { type: "code"; text: string }
  | { type: "link"; href: string; children: InlineNode[] }
  | { type: "bold"; children: InlineNode[] }
  | { type: "italic"; children: InlineNode[] }
  | { type: "underline"; children: InlineNode[] }
  | { type: "strike"; children: InlineNode[] }
  | { type: "spoiler"; children: InlineNode[] };

export type BlockNode =
  | { type: "paragraph"; children: InlineNode[] }
  | { type: "heading"; level: 1 | 2 | 3; children: InlineNode[] }
  | { type: "codeblock"; language: string; code: string }
  | { type: "blockquote"; children: InlineNode[] }
  | { type: "list"; ordered: boolean; items: InlineNode[][] };

const COMMON_TLDS =
  "com|org|net|edu|gov|io|dev|app|ai|co|me|info|biz|xyz|es|ve|mx|ar|cl|pe|uk|de|fr|br|ly|gg|tv|so|to|cc|sh|fm|cloud|site|online|tech|store|blog|wiki|page|link|live|pro|club|space|fun|top|icu";

const EXPLICIT_URL_RE = /^https?:\/\/[^\s<>"'`]+/i;
const WWW_URL_RE = /^www\.[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+(?:[/:?#][^\s<>"'`]*)?/i;
const BARE_DOMAIN_URL_RE = new RegExp(
  `^[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?(?:\\.[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?)*\\.(?:${COMMON_TLDS})(?=$|[\\s/:?#.,;!?)}\\]"'])(?:[/:?#][^\\s<>"'\`]*)?`,
  "i",
);
const EMAIL_RE = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;

const ESCAPABLE_CHARS = new Set(["\\", "*", "_", "`", "~", "[", "]", "|", ">"]);

export function normalizeSafeUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return null;
  }

  if (/^mailto:/i.test(trimmed)) {
    const parsed = URL.parse(trimmed);
    return parsed?.protocol === "mailto:" ? parsed.href : null;
  }

  const hasScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed);
  if (hasScheme) {
    const parsed = URL.parse(trimmed);
    if (!parsed || (parsed.protocol !== "http:" && parsed.protocol !== "https:")) {
      return null;
    }
    return parsed.href;
  }

  if (trimmed.startsWith("//") || trimmed.startsWith("/") || trimmed.startsWith("#")) {
    return null;
  }

  const candidate = `https://${trimmed}`;
  const parsed = URL.parse(candidate);
  if (!parsed || parsed.protocol !== "https:" || !parsed.hostname.includes(".")) {
    return null;
  }
  return parsed.href;
}

function trimTrailingUrlPunctuation(raw: string): string {
  let result = raw;
  while (result.length > 0) {
    const last = result[result.length - 1]!;
    if (
      last === "." ||
      last === "," ||
      last === "!" ||
      last === "?" ||
      last === ";" ||
      last === ":" ||
      last === "'" ||
      last === '"'
    ) {
      result = result.slice(0, -1);
      continue;
    }
    if (last === ")" || last === "]" || last === "}") {
      const openChar = last === ")" ? "(" : last === "]" ? "[" : "{";
      const openCount = result.split(openChar).length - 1;
      const closeCount = result.split(last).length - 1;
      if (closeCount > openCount) {
        result = result.slice(0, -1);
        continue;
      }
    }
    break;
  }
  return result;
}

function isWordBoundaryBefore(text: string, index: number): boolean {
  if (index === 0) {
    return true;
  }
  const prev = text[index - 1]!;
  return !/[a-zA-Z0-9_/@]/.test(prev);
}

function isWordBoundaryAfter(text: string, index: number): boolean {
  if (index >= text.length) {
    return true;
  }
  const next = text[index]!;
  return !/[a-zA-Z0-9_]/.test(next);
}

function isValidUrlBoundaryBefore(text: string, index: number): boolean {
  if (index === 0) {
    return true;
  }
  const prev = text[index - 1]!;
  return /[\s([<"'`:*_~|]/.test(prev);
}

function findClosingDelimiter(
  text: string,
  start: number,
  delimiter: string,
  requireWordBoundary = false,
): number {
  let i = start;
  while (i <= text.length - delimiter.length) {
    if (text[i] === "\\" && i + 1 < text.length) {
      i += 2;
      continue;
    }
    if (text[i] === "`") {
      const nextTick = text.indexOf("`", i + 1);
      if (nextTick !== -1) {
        i = nextTick + 1;
        continue;
      }
    }
    if (text.startsWith(delimiter, i)) {
      // Avoid matching "**" when looking for "*"
      if (delimiter === "*" && text.startsWith("**", i)) {
        i += 2;
        continue;
      }
      if (delimiter === "_" && text.startsWith("__", i)) {
        i += 2;
        continue;
      }
      if (i > start) {
        if (!requireWordBoundary || isWordBoundaryAfter(text, i + delimiter.length)) {
          return i;
        }
      }
    }
    i += 1;
  }
  return -1;
}

function parseMarkdownLinkAt(
  text: string,
  start: number,
): { label: string; href: string; endIndex: number } | null {
  if (text[start] !== "[") {
    return null;
  }

  let depth = 1;
  let i = start + 1;
  while (i < text.length && depth > 0) {
    if (text[i] === "\\" && i + 1 < text.length) {
      i += 2;
      continue;
    }
    if (text[i] === "[") {
      depth += 1;
    } else if (text[i] === "]") {
      depth -= 1;
      if (depth === 0) {
        break;
      }
    }
    i += 1;
  }

  if (depth !== 0 || i <= start + 1 || text[i + 1] !== "(") {
    return null;
  }

  const label = text.slice(start + 1, i);
  let urlDepth = 1;
  let j = i + 2;
  while (j < text.length && urlDepth > 0) {
    const ch = text[j]!;
    if (ch === "\n" || ch === "\r") {
      return null;
    }
    if (ch === "(") {
      urlDepth += 1;
    } else if (ch === ")") {
      urlDepth -= 1;
      if (urlDepth === 0) {
        break;
      }
    }
    j += 1;
  }

  if (urlDepth !== 0) {
    return null;
  }

  const rawUrl = text.slice(i + 2, j).trim();
  const safeHref = normalizeSafeUrl(rawUrl);
  if (!safeHref) {
    return null;
  }

  return { label, href: safeHref, endIndex: j + 1 };
}

function pushText(nodes: InlineNode[], text: string): void {
  if (!text) {
    return;
  }
  const prev = nodes[nodes.length - 1];
  if (prev && prev.type === "text") {
    prev.text += text;
  } else {
    nodes.push({ type: "text", text });
  }
}

export function parseInlineMarkdown(text: string, allowLinks = true): InlineNode[] {
  const nodes: InlineNode[] = [];
  let i = 0;

  while (i < text.length) {
    const ch = text[i]!;

    // Escaped markdown punctuation
    if (ch === "\\" && i + 1 < text.length && ESCAPABLE_CHARS.has(text[i + 1]!)) {
      pushText(nodes, text[i + 1]!);
      i += 2;
      continue;
    }

    // Inline code `...`
    if (ch === "`") {
      const closeIdx = text.indexOf("`", i + 1);
      if (closeIdx !== -1 && closeIdx > i + 1) {
        nodes.push({ type: "code", text: text.slice(i + 1, closeIdx) });
        i = closeIdx + 1;
        continue;
      }
    }

    // Markdown link [label](url)
    if (allowLinks && ch === "[") {
      const parsedLink = parseMarkdownLinkAt(text, i);
      if (parsedLink) {
        nodes.push({
          type: "link",
          href: parsedLink.href,
          children: parseInlineMarkdown(parsedLink.label, false),
        });
        i = parsedLink.endIndex;
        continue;
      }
    }

    // Auto-detected URLs and emails
    if (allowLinks && isValidUrlBoundaryBefore(text, i)) {
      const slice = text.slice(i);
      const urlMatch =
        EXPLICIT_URL_RE.exec(slice) ?? WWW_URL_RE.exec(slice) ?? BARE_DOMAIN_URL_RE.exec(slice);

      if (urlMatch) {
        const cleanUrl = trimTrailingUrlPunctuation(urlMatch[0]);
        const safeHref = normalizeSafeUrl(cleanUrl);
        if (cleanUrl && safeHref) {
          nodes.push({
            type: "link",
            href: safeHref,
            children: [{ type: "text", text: cleanUrl }],
          });
          i += cleanUrl.length;
          continue;
        }
      }

      if (isWordBoundaryBefore(text, i)) {
        const emailMatch = EMAIL_RE.exec(slice);
        if (emailMatch) {
          const email = emailMatch[0];
          nodes.push({
            type: "link",
            href: `mailto:${email}`,
            children: [{ type: "text", text: email }],
          });
          i += email.length;
          continue;
        }
      }
    }

    // Two-character delimiters: **bold**, __underline__, ~~strike~~, ||spoiler||
    const twoChar = text.slice(i, i + 2);
    if (twoChar === "**" || twoChar === "__" || twoChar === "~~" || twoChar === "||") {
      const closeIdx = findClosingDelimiter(text, i + 2, twoChar);
      if (closeIdx !== -1) {
        const inner = text.slice(i + 2, closeIdx);
        const type =
          twoChar === "**"
            ? "bold"
            : twoChar === "__"
              ? "underline"
              : twoChar === "~~"
                ? "strike"
                : "spoiler";
        nodes.push({
          type,
          children: parseInlineMarkdown(inner, allowLinks),
        });
        i = closeIdx + 2;
        continue;
      }
    }

    // Single-character *italic*
    if (ch === "*" && !text.startsWith("**", i)) {
      const closeIdx = findClosingDelimiter(text, i + 1, "*");
      if (closeIdx !== -1) {
        const inner = text.slice(i + 1, closeIdx);
        if (inner.trim().length > 0) {
          nodes.push({
            type: "italic",
            children: parseInlineMarkdown(inner, allowLinks),
          });
          i = closeIdx + 1;
          continue;
        }
      }
    }

    // Single-character _italic_ (respecting word boundaries for snake_case)
    if (ch === "_" && !text.startsWith("__", i) && isWordBoundaryBefore(text, i)) {
      const closeIdx = findClosingDelimiter(text, i + 1, "_", true);
      if (closeIdx !== -1) {
        const inner = text.slice(i + 1, closeIdx);
        if (inner.trim().length > 0) {
          nodes.push({
            type: "italic",
            children: parseInlineMarkdown(inner, allowLinks),
          });
          i = closeIdx + 1;
          continue;
        }
      }
    }

    pushText(nodes, ch);
    i += 1;
  }

  return nodes;
}

const HEADING_RE = /^(#{1,3})\s+(.+)$/;
const UNORDERED_LIST_RE = /^[-*]\s+(.+)$/;
const ORDERED_LIST_RE = /^\d+\.\s+(.+)$/;
const BLOCKQUOTE_RE = /^>\s?(.*)$/;
const FENCE_OPEN_RE = /^```([a-zA-Z0-9_+-]*)\s*$/;
const SINGLE_LINE_FENCE_RE = /^```([^\n`]+)```\s*$/;

export function parseTelegramMarkdown(input: string): BlockNode[] {
  const normalized = input.replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  const blocks: BlockNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i]!;

    // Skip blank lines between blocks
    if (line.trim() === "") {
      i += 1;
      continue;
    }

    // Single-line fenced code: ```code```
    const singleFenceMatch = SINGLE_LINE_FENCE_RE.exec(line.trim());
    if (singleFenceMatch) {
      blocks.push({
        type: "codeblock",
        language: "",
        code: singleFenceMatch[1]!.trim(),
      });
      i += 1;
      continue;
    }

    // Multi-line fenced code block
    const fenceMatch = FENCE_OPEN_RE.exec(line.trim());
    if (fenceMatch) {
      const language = fenceMatch[1] ?? "";
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && lines[i]!.trim() !== "```") {
        codeLines.push(lines[i]!);
        i += 1;
      }
      if (i < lines.length && lines[i]!.trim() === "```") {
        i += 1;
      }
      blocks.push({
        type: "codeblock",
        language,
        code: codeLines.join("\n"),
      });
      continue;
    }

    // Blockquote
    if (BLOCKQUOTE_RE.test(line)) {
      const quoteLines: string[] = [];
      while (i < lines.length) {
        const quoteMatch = BLOCKQUOTE_RE.exec(lines[i]!);
        if (!quoteMatch) {
          break;
        }
        quoteLines.push(quoteMatch[1]!);
        i += 1;
      }
      blocks.push({
        type: "blockquote",
        children: parseInlineMarkdown(quoteLines.join("\n")),
      });
      continue;
    }

    // Heading
    const headingMatch = HEADING_RE.exec(line);
    if (headingMatch) {
      const level = headingMatch[1]!.length as 1 | 2 | 3;
      blocks.push({
        type: "heading",
        level,
        children: parseInlineMarkdown(headingMatch[2]!),
      });
      i += 1;
      continue;
    }

    // Unordered list
    if (UNORDERED_LIST_RE.test(line)) {
      const items: InlineNode[][] = [];
      while (i < lines.length) {
        const itemMatch = UNORDERED_LIST_RE.exec(lines[i]!);
        if (!itemMatch) {
          break;
        }
        items.push(parseInlineMarkdown(itemMatch[1]!));
        i += 1;
      }
      blocks.push({ type: "list", ordered: false, items });
      continue;
    }

    // Ordered list
    if (ORDERED_LIST_RE.test(line)) {
      const items: InlineNode[][] = [];
      while (i < lines.length) {
        const itemMatch = ORDERED_LIST_RE.exec(lines[i]!);
        if (!itemMatch) {
          break;
        }
        items.push(parseInlineMarkdown(itemMatch[1]!));
        i += 1;
      }
      blocks.push({ type: "list", ordered: true, items });
      continue;
    }

    // Paragraph (preserve single line breaks inside a paragraph, like Telegram)
    const paraLines: string[] = [];
    while (i < lines.length) {
      const current = lines[i]!;
      if (
        current.trim() === "" ||
        SINGLE_LINE_FENCE_RE.test(current.trim()) ||
        FENCE_OPEN_RE.test(current.trim()) ||
        BLOCKQUOTE_RE.test(current) ||
        HEADING_RE.test(current) ||
        UNORDERED_LIST_RE.test(current) ||
        ORDERED_LIST_RE.test(current)
      ) {
        break;
      }
      paraLines.push(current);
      i += 1;
    }
    blocks.push({
      type: "paragraph",
      children: parseInlineMarkdown(paraLines.join("\n")),
    });
  }

  return blocks;
}
