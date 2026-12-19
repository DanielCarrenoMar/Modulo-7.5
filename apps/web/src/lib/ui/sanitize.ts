const ALLOWED_TAGS = new Set([
  "A",
  "ABBR",
  "B",
  "BLOCKQUOTE",
  "BR",
  "CAPTION",
  "CODE",
  "COL",
  "COLGROUP",
  "DD",
  "DEL",
  "DIV",
  "DL",
  "DT",
  "EM",
  "FIGCAPTION",
  "FIGURE",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "HR",
  "I",
  "IMG",
  "INS",
  "KBD",
  "LI",
  "MARK",
  "OL",
  "P",
  "PRE",
  "Q",
  "S",
  "SMALL",
  "SPAN",
  "STRONG",
  "SUB",
  "SUP",
  "TABLE",
  "TBODY",
  "TD",
  "TFOOT",
  "TH",
  "THEAD",
  "TR",
  "U",
  "UL",
]);

const ALLOWED_ATTRIBUTES_BY_TAG: Readonly<Record<string, ReadonlySet<string>>> = {
  A: new Set(["href", "title"]),
  IMG: new Set(["src", "alt", "title", "width", "height"]),
  TD: new Set(["colspan", "rowspan"]),
  TH: new Set(["colspan", "rowspan", "scope"]),
  OL: new Set(["start"]),
  COL: new Set(["span"]),
  COLGROUP: new Set(["span"]),
};

const GLOBAL_ALLOWED_ATTRIBUTES = new Set(["title"]);
const URL_ATTRIBUTES = new Set(["href", "src"]);

function isSafeAttributeUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return false;
  }
  // Reject protocol-relative URLs (e.g. //attacker.com)
  if (trimmed.startsWith("//")) {
    return false;
  }
  if (trimmed.startsWith("/") || trimmed.startsWith("#") || trimmed.startsWith("?")) {
    return true;
  }
  const parsed = URL.parse(trimmed);
  if (!parsed) {
    return false;
  }
  return (
    parsed.protocol === "https:" || parsed.protocol === "http:" || parsed.protocol === "mailto:"
  );
}

function sanitizeNodeTree(root: ParentNode): void {
  const elements = Array.from(root.querySelectorAll("*"));
  for (const element of elements) {
    const tagName = element.tagName.toUpperCase();
    if (!ALLOWED_TAGS.has(tagName)) {
      element.remove();
      continue;
    }

    const allowedForTag = ALLOWED_ATTRIBUTES_BY_TAG[tagName];
    const attributes = Array.from(element.attributes);
    for (const attribute of attributes) {
      const lowerName = attribute.name.toLowerCase();
      const isAllowed =
        GLOBAL_ALLOWED_ATTRIBUTES.has(lowerName) || Boolean(allowedForTag?.has(lowerName));
      if (!isAllowed) {
        element.removeAttribute(attribute.name);
        continue;
      }

      if (URL_ATTRIBUTES.has(lowerName) && !isSafeAttributeUrl(attribute.value)) {
        element.removeAttribute(attribute.name);
      }
    }

    if (tagName === "A") {
      const href = element.getAttribute("href")?.trim();
      if (href && /^https?:\/\//i.test(href)) {
        element.setAttribute("target", "_blank");
        element.setAttribute("rel", "noopener noreferrer");
      }
    }
  }
}

export function sanitizeHtml(rawHtml: string | null | undefined): string {
  if (!rawHtml) {
    return "";
  }
  const template = document.createElement("template");
  template.innerHTML = rawHtml;
  sanitizeNodeTree(template.content);
  return template.innerHTML;
}
