import { describe, expect, it } from "vitest";
import {
  normalizeSafeUrl,
  parseInlineMarkdown,
  parseTelegramMarkdown,
} from "./telegramMarkdown.ts";

describe("telegramMarkdown", () => {
  it("parses Telegram inline formatting (bold, italic, underline, strike, spoiler, inline code)", () => {
    const nodes = parseInlineMarkdown(
      "**negrita** *cursiva* _otra_ __subrayado__ ~~tachado~~ ||oculto|| `codigo`",
    );

    expect(nodes.map((n) => n.type)).toEqual([
      "bold",
      "text",
      "italic",
      "text",
      "italic",
      "text",
      "underline",
      "text",
      "strike",
      "text",
      "spoiler",
      "text",
      "code",
    ]);
  });

  it("does not italicize snake_case identifiers", () => {
    const nodes = parseInlineMarkdown("Usa la variable mi_variable_local en el código.");
    expect(nodes).toEqual([
      { type: "text", text: "Usa la variable mi_variable_local en el código." },
    ]);
  });

  it("auto-detects explicit URLs, bare domains, and emails with clean punctuation handling", () => {
    const nodes = parseInlineMarkdown(
      "Revisa (https://example.com/a_b_c), también github.com/org/repo. Escribe a soporte@modulo7.app!",
    );

    const links = nodes.filter((n) => n.type === "link");
    expect(links).toEqual([
      {
        type: "link",
        href: "https://example.com/a_b_c",
        children: [{ type: "text", text: "https://example.com/a_b_c" }],
      },
      {
        type: "link",
        href: "https://github.com/org/repo",
        children: [{ type: "text", text: "github.com/org/repo" }],
      },
      {
        type: "link",
        href: "mailto:soporte@modulo7.app",
        children: [{ type: "text", text: "soporte@modulo7.app" }],
      },
    ]);
  });

  it("keeps balanced parentheses in URLs and avoids false positives on versions/filenames", () => {
    const wiki = parseInlineMarkdown("https://en.wikipedia.org/wiki/Foo_(bar)");
    expect(wiki).toEqual([
      {
        type: "link",
        href: "https://en.wikipedia.org/wiki/Foo_(bar)",
        children: [{ type: "text", text: "https://en.wikipedia.org/wiki/Foo_(bar)" }],
      },
    ]);

    const nonUrls = parseInlineMarkdown("Versión v1.2.3 y archivo guia.pdf listos.");
    expect(nonUrls.some((n) => n.type === "link")).toBe(false);
  });

  it("supports markdown links and rejects unsafe URL schemes", () => {
    expect(normalizeSafeUrl("javascript:alert(1)")).toBeNull();
    expect(normalizeSafeUrl("data:text/html,hi")).toBeNull();
    expect(normalizeSafeUrl("https://modulo7.app")).toBe("https://modulo7.app/");

    const nodes = parseInlineMarkdown(
      "Abre [la guía](https://modulo7.app/guia) y ignora [esto](javascript:alert(1))",
    );
    const links = nodes.filter((n) => n.type === "link");
    expect(links).toHaveLength(1);
    expect(links[0]).toEqual({
      type: "link",
      href: "https://modulo7.app/guia",
      children: [{ type: "text", text: "la guía" }],
    });
  });

  it("parses fenced code blocks, blockquotes, lists, and headings", () => {
    const blocks = parseTelegramMarkdown(
      [
        "# Resumen",
        "",
        "> Recuerda entregar **hoy**",
        "",
        "- Punto uno",
        "- Punto dos",
        "",
        "1. Primero",
        "2. Segundo",
        "",
        "```ts",
        "const link = 'https://no-parse.com';",
        "```",
      ].join("\n"),
    );

    expect(blocks.map((b) => b.type)).toEqual([
      "heading",
      "blockquote",
      "list",
      "list",
      "codeblock",
    ]);
    expect(blocks[4]).toEqual({
      type: "codeblock",
      language: "ts",
      code: "const link = 'https://no-parse.com';",
    });
  });
});
