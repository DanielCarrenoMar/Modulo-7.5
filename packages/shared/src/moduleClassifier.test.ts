import { describe, expect, it } from "vitest";
import { fixtureModulesByCourse } from "./fixtures/canvas.ts";
import { classifyModuleItem, sanitizeExternalUrl, type CanvasModuleItem } from "./index.ts";

function requireDefined<T>(value: T | undefined, message: string): T {
  if (value === undefined) {
    throw Error(message);
  }
  return value;
}

describe("module item classifier and external URL sanitizer", () => {
  it("classifies fixture module items into in-app views and external Módulo 7 redirects", () => {
    const items = requireDefined(
      fixtureModulesByCourse[101]?.[0]?.items,
      "Expected fixture module items for course 101",
    );

    const pageItem = requireDefined(items[0], "Expected Page item");
    const fileItem = requireDefined(items[1], "Expected File item");
    const assignmentItem = requireDefined(items[2], "Expected Assignment item");
    const quizItem = requireDefined(items[3], "Expected Quiz item");
    const discussionItem = requireDefined(items[4], "Expected Discussion item");

    expect(classifyModuleItem(pageItem, 101)).toEqual({
      kind: "in_app_page",
      pageUrl: "introduccion-unidad-1",
    });

    expect(classifyModuleItem(fileItem, 101)).toEqual({
      kind: "in_app_file",
      fileId: 8001,
    });

    expect(classifyModuleItem(assignmentItem, 101)).toEqual({
      kind: "in_app_assignment",
      assignmentId: 9001,
    });

    const quizAction = classifyModuleItem(quizItem, 101);
    expect(quizAction.kind).toBe("external_quiz");
    if (quizAction.kind !== "external_quiz") {
      throw Error("Expected external_quiz action");
    }
    expect(quizAction.url).toBe("https://modulo7.ucab.edu.ve/courses/101/quizzes/7001");
    expect(quizAction.label.trim().length).toBeGreaterThan(0);

    const discussionAction = classifyModuleItem(discussionItem, 101);
    expect(discussionAction.kind).toBe("external_discussion");
    if (discussionAction.kind !== "external_discussion") {
      throw Error("Expected external_discussion action");
    }
    expect(discussionAction.url).toBe(
      "https://modulo7.ucab.edu.ve/courses/101/discussion_topics/6001",
    );
    expect(discussionAction.label.trim().length).toBeGreaterThan(0);
  });

  it("classifies SubHeader, ExternalUrl, and ExternalTool items properly", () => {
    const subheader: CanvasModuleItem = {
      id: 6001,
      module_id: 1001,
      position: 1,
      title: "Material complementario",
      type: "SubHeader",
    };
    const externalUrl: CanvasModuleItem = {
      id: 6002,
      module_id: 1001,
      position: 2,
      title: "Documentación oficial",
      type: "ExternalUrl",
      external_url: "https://react.dev/reference",
    };
    const externalTool: CanvasModuleItem = {
      id: 6003,
      module_id: 1001,
      position: 3,
      title: "Laboratorio LTI",
      type: "ExternalTool",
      external_url: "https://modulo7.ucab.edu.ve/courses/101/external_tools/12",
    };

    expect(classifyModuleItem(subheader, 101)).toEqual({ kind: "subheader" });

    const externalAction = classifyModuleItem(externalUrl, 101);
    expect(externalAction.kind).toBe("external_link");
    if (externalAction.kind !== "external_link") {
      throw Error("Expected external_link action");
    }
    expect(externalAction.url).toBe("https://react.dev/reference");

    const toolAction = classifyModuleItem(externalTool, 101);
    expect(toolAction.kind).toBe("external_link");
    if (toolAction.kind !== "external_link") {
      throw Error("Expected external_link action for ExternalTool");
    }
    expect(toolAction.url).toBe("https://modulo7.ucab.edu.ve/courses/101/external_tools/12");
  });

  it("sanitizes unsafe URL schemes and falls back to modulo7.ucab.edu.ve", () => {
    expect(sanitizeExternalUrl("https://modulo7.ucab.edu.ve/courses/101")).toBe(
      "https://modulo7.ucab.edu.ve/courses/101",
    );
    expect(sanitizeExternalUrl("javascript:alert(1)")).toBe("https://modulo7.ucab.edu.ve");
    expect(sanitizeExternalUrl("data:text/html,<script>alert(1)</script>")).toBe(
      "https://modulo7.ucab.edu.ve",
    );
    expect(sanitizeExternalUrl("vbscript:msgbox(1)")).toBe("https://modulo7.ucab.edu.ve");
    expect(
      sanitizeExternalUrl("file:///etc/passwd", "https://modulo7.ucab.edu.ve/courses/101"),
    ).toBe("https://modulo7.ucab.edu.ve/courses/101");
    expect(sanitizeExternalUrl("")).toBe("https://modulo7.ucab.edu.ve");
    expect(sanitizeExternalUrl(null)).toBe("https://modulo7.ucab.edu.ve");

    const maliciousExternalItem: CanvasModuleItem = {
      id: 6999,
      module_id: 1001,
      position: 9,
      title: "Enlace malicioso",
      type: "ExternalUrl",
      external_url: "javascript:alert('xss')",
    };
    const sanitizedAction = classifyModuleItem(maliciousExternalItem, 101);
    expect(sanitizedAction.kind).toBe("external_link");
    if (sanitizedAction.kind !== "external_link") {
      throw Error("Expected external_link action");
    }
    expect(sanitizedAction.url).toBe("https://modulo7.ucab.edu.ve");
  });

  it("builds safe modulo7.ucab.edu.ve fallback URLs for Quiz and Discussion when html_url is omitted", () => {
    const quizWithoutHtmlUrl: CanvasModuleItem = {
      id: 7101,
      module_id: 1001,
      position: 10,
      title: "Quiz sin html_url",
      type: "Quiz",
      content_id: 7009,
    };
    const discussionWithoutHtmlUrl: CanvasModuleItem = {
      id: 7102,
      module_id: 1001,
      position: 11,
      title: "Foro sin html_url",
      type: "Discussion",
      content_id: 6009,
    };

    const quizAction = classifyModuleItem(quizWithoutHtmlUrl, 101);
    expect(quizAction.kind).toBe("external_quiz");
    if (quizAction.kind !== "external_quiz") {
      throw Error("Expected external_quiz action");
    }
    expect(quizAction.url).toBe("https://modulo7.ucab.edu.ve/courses/101/quizzes/7009");

    const discussionAction = classifyModuleItem(discussionWithoutHtmlUrl, 101);
    expect(discussionAction.kind).toBe("external_discussion");
    if (discussionAction.kind !== "external_discussion") {
      throw Error("Expected external_discussion action");
    }
    expect(discussionAction.url).toBe(
      "https://modulo7.ucab.edu.ve/courses/101/discussion_topics/6009",
    );
  });
});
