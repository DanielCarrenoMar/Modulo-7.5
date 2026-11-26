const FORBIDDEN_TAGS = [
  "SCRIPT",
  "STYLE",
  "IFRAME",
  "OBJECT",
  "EMBED",
  "FORM",
  "INPUT",
  "BUTTON",
  "TEXTAREA",
  "SELECT",
  "META",
  "LINK",
  "BASE",
  "SVG",
  "MATH",
];

const URL_ATTRIBUTES = ["href", "src", "xlink:href"];
const FORBIDDEN_ATTRIBUTES = ["srcdoc", "formaction", "style"];
const NON_MEDIA_WIDTH_TAGS = [
  "TABLE",
  "THEAD",
  "TBODY",
  "TFOOT",
  "TR",
  "TD",
  "TH",
  "COL",
  "COLGROUP",
  "DIV",
  "P",
];

function isSafeAttributeUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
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
    if (FORBIDDEN_TAGS.includes(tagName)) {
      element.remove();
      continue;
    }

    const attributes = Array.from(element.attributes);
    for (const attribute of attributes) {
      const lowerName = attribute.name.toLowerCase();
      if (lowerName.startsWith("on") || FORBIDDEN_ATTRIBUTES.includes(lowerName)) {
        element.removeAttribute(attribute.name);
        continue;
      }

      if (lowerName === "width" && NON_MEDIA_WIDTH_TAGS.includes(tagName)) {
        element.removeAttribute(attribute.name);
        continue;
      }

      if (URL_ATTRIBUTES.includes(lowerName) && !isSafeAttributeUrl(attribute.value)) {
        element.removeAttribute(attribute.name);
      }
    }

    if (tagName === "A") {
      const href = element.getAttribute("href");
      if (href && (href.startsWith("http://") || href.startsWith("https://"))) {
        element.setAttribute("target", "_blank");
        element.setAttribute("rel", "noopener noreferrer");
      }
    }

    if (tagName === "IMG") {
      if (element.parentElement?.getAttribute("data-media-scroll") !== "true") {
        const wrapper = document.createElement("span");
        wrapper.setAttribute("data-media-scroll", "true");
        wrapper.setAttribute("class", "block w-full max-w-full overflow-x-auto");
        element.replaceWith(wrapper);
        wrapper.appendChild(element);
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
