import {
  fixtureAnnouncementsByCourse,
  fixtureCourses,
  fixturePagesByCourse,
} from "@modulo7/shared/fixtures";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { authenticateWithPat, getLinkOrButton, queryLinkOrButton } from "../../test/helpers.ts";
import { mswServer } from "../../test/msw.ts";

async function openCourseDetail(user: ReturnType<typeof userEvent.setup>) {
  await authenticateWithPat(user);
  await user.click(getLinkOrButton(/Ingeniería de Software II/i));
  await screen.findByText("Unidad 1: Arquitectura y Requisitos");
}

async function openCourseSection(user: ReturnType<typeof userEvent.setup>, sectionPattern: RegExp) {
  const trigger = queryLinkOrButton(sectionPattern);
  if (trigger) {
    await user.click(trigger);
  }
}

async function findExternalAnchorForItem(
  user: ReturnType<typeof userEvent.setup>,
  itemPattern: RegExp,
  expectedHref: string,
): Promise<HTMLAnchorElement> {
  const existing = screen
    .queryAllByRole("link")
    .find((link) => link.getAttribute("href") === expectedHref);
  if (existing) {
    return existing as HTMLAnchorElement;
  }

  const trigger = queryLinkOrButton(itemPattern);
  if (trigger) {
    await user.click(trigger);
  }

  const found = await screen.findAllByRole("link");
  const match = found.find((link) => link.getAttribute("href") === expectedHref);
  if (!match) {
    throw Error(`Expected external redirect link with href "${expectedHref}"`);
  }
  return match as HTMLAnchorElement;
}

describe("course detail view, in-app sanitized content, and external redirects", () => {
  it("lists course modules and module items in order", async () => {
    const user = userEvent.setup();
    await openCourseDetail(user);

    const orderedTitles = [
      "Introducción a la unidad",
      "Guía de Arquitectura Limpia.pdf",
      "Entrega 1: Documento de Requisitos",
      "Parcial 1 (Supervisado)",
      "Foro de Dudas Unidad 1",
    ];

    const nodes = orderedTitles.map((title) => screen.getByText(title));
    for (let index = 0; index < nodes.length - 1; index += 1) {
      const current = nodes[index];
      const next = nodes[index + 1];
      if (!current || !next) {
        throw Error("Expected consecutive module item nodes");
      }
      const positionMask = current.compareDocumentPosition(next);
      expect(positionMask & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING,
      );
    }
  });

  it("renders Canvas Pages in-app with XSS scripts stripped", async () => {
    const user = userEvent.setup();
    mswServer.use(
      http.get("*/canvas/api/v1/courses/101/pages/introduccion-unidad-1", () =>
        HttpResponse.json({
          ...fixturePagesByCourse[101]?.["introduccion-unidad-1"],
          body: '<p>Bienvenidos a la <strong>Unidad 1</strong>.</p><img src="x" onerror="alert(1)" /><script>alert("xss")</script>',
        }),
      ),
    );

    await openCourseDetail(user);
    await user.click(getLinkOrButton(/Introducción a la unidad/i));

    expect(await screen.findByText(/Bienvenidos a la/i)).toBeInTheDocument();
    expect(screen.getByText("Unidad 1")).toBeInTheDocument();
    expect(document.body.querySelectorAll("script")).toHaveLength(0);
    expect(document.body.innerHTML).not.toContain("onerror=");
  });

  it("renders course Syllabus in-app with XSS payloads stripped", async () => {
    const user = userEvent.setup();
    const baseCourse = fixtureCourses.find((course) => course.id === 101);
    mswServer.use(
      http.get("*/canvas/api/v1/courses/101", () =>
        HttpResponse.json({
          ...baseCourse,
          syllabus_body: `${baseCourse?.syllabus_body ?? ""}<script>alert("syllabus-xss")</script><img src="x" onerror="alert(2)" />`,
        }),
      ),
    );

    await openCourseDetail(user);
    await openCourseSection(user, /programa|syllabus/i);

    expect(await screen.findByText("Plan de Evaluación")).toBeInTheDocument();
    expect(screen.getByText(/Proyecto Final: 35%/i)).toBeInTheDocument();
    expect(document.body.querySelectorAll("script")).toHaveLength(0);
    expect(document.body.innerHTML).not.toContain("onerror=");
  });

  it("renders course Announcements in-app with XSS payloads stripped", async () => {
    const user = userEvent.setup();
    const requestedContextCodes: string[][] = [];
    mswServer.use(
      http.get("*/canvas/api/v1/announcements", ({ request }) => {
        const parsed = URL.parse(request.url);
        requestedContextCodes.push(parsed?.searchParams.getAll("context_codes[]") ?? []);
        const base = fixtureAnnouncementsByCourse[101] ?? [];
        return HttpResponse.json(
          base.map((item) => ({
            ...item,
            message: `${item.message}<a href="javascript:alert(1)">Enlace trampa</a><script>alert(3)</script>`,
          })),
        );
      }),
    );

    await openCourseDetail(user);
    await openCourseSection(user, /anuncios/i);

    expect(await screen.findByText("Cambio de horario laboratorio")).toBeInTheDocument();
    expect(screen.getByText(/Prof\. Carlos Méndez/i)).toBeInTheDocument();
    expect(requestedContextCodes.some((codes) => codes.includes("course_101"))).toBe(true);
    expect(document.body.querySelectorAll("script")).toHaveLength(0);
    const jsLinks = screen
      .queryAllByRole("link")
      .filter((link) => (link.getAttribute("href") ?? "").startsWith("javascript:"));
    expect(jsLinks).toHaveLength(0);
  });

  it("shows clear external redirect links to modulo7.ucab.edu.ve for quizzes, discussions, and assignment submissions", async () => {
    const user = userEvent.setup();
    await openCourseDetail(user);

    const quizLink = await findExternalAnchorForItem(
      user,
      /Parcial 1 \(Supervisado\)/i,
      "https://modulo7.ucab.edu.ve/courses/101/quizzes/7001",
    );
    expect(quizLink).toHaveAttribute("target", "_blank");
    expect(quizLink.getAttribute("rel") ?? "").toContain("noopener");

    const discussionLink = await findExternalAnchorForItem(
      user,
      /Foro de Dudas Unidad 1/i,
      "https://modulo7.ucab.edu.ve/courses/101/discussion_topics/6001",
    );
    expect(discussionLink).toHaveAttribute("target", "_blank");
    expect(discussionLink.getAttribute("rel") ?? "").toContain("noopener");

    await user.click(getLinkOrButton(/Entrega 1: Documento de Requisitos/i));
    expect(await screen.findByText(/Subir el documento SRS en formato PDF/i)).toBeInTheDocument();
    expect(screen.getByText(/17\.50\s*\/\s*20/)).toBeInTheDocument();

    const assignmentLink = screen
      .getAllByRole("link")
      .find(
        (link) =>
          link.getAttribute("href") === "https://modulo7.ucab.edu.ve/courses/101/assignments/9001",
      );
    expect(assignmentLink).toBeDefined();
    expect(assignmentLink).toHaveAttribute("target", "_blank");
    expect(assignmentLink?.getAttribute("rel") ?? "").toContain("noopener");
  });
});
