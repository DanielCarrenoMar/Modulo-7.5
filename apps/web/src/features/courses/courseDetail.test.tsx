import {
  fixtureAnnouncementsByCourse,
  fixtureFrontPagesByCourse,
  fixtureModulesByCourse,
  fixturePagesByCourse,
} from "@modulo7/shared/fixtures";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { App } from "../../App.tsx";
import { setStoredPat } from "../../lib/auth/canvasSession.ts";
import { toggleExpandedModuleInStore as toggleExpandedModule } from "../../lib/ui/preferences/preferencesStore.ts";
import { authenticateWithPat, getLinkOrButton, queryLinkOrButton } from "../../test/helpers.ts";
import { mswServer } from "../../test/msw.ts";

async function openCourseDetail(user: ReturnType<typeof userEvent.setup>) {
  await authenticateWithPat(user);
  await user.click(getLinkOrButton(/Ingeniería de Software II/i));
  await screen.findByRole("tab", { name: /^inicio$/i });
}

async function openCourseSection(user: ReturnType<typeof userEvent.setup>, sectionPattern: RegExp) {
  const trigger = queryLinkOrButton(sectionPattern);
  if (trigger) {
    await user.click(trigger);
  }
}

async function openCourseModules(
  user: ReturnType<typeof userEvent.setup>,
  options: { expandFirst?: boolean } = {},
) {
  const { expandFirst = true } = options;
  await openCourseDetail(user);
  await screen.findByRole("tab", { name: /módulos/i });
  await openCourseSection(user, /módulos/i);
  await screen.findByText("Unidad 1: Arquitectura y Requisitos");
  if (expandFirst) {
    await user.click(screen.getByRole("button", { name: /Unidad 1: Arquitectura y Requisitos/i }));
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
  it("shows the course front page content first with its photo and sanitized text without an extra header", async () => {
    const user = userEvent.setup();
    mswServer.use(
      http.get("*/canvas/api/v1/courses/101/front_page", () =>
        HttpResponse.json({
          ...fixtureFrontPagesByCourse[101],
          body: `${fixtureFrontPagesByCourse[101]?.body ?? ""}<script>alert("front-page-xss")</script><img src="x" onerror="alert(4)" />`,
        }),
      ),
    );

    await openCourseDetail(user);

    const tabs = screen.getAllByRole("tab");
    expect(tabs[0]).toHaveTextContent(/inicio/i);
    expect(tabs[0]).toHaveAttribute("aria-selected", "true");

    const coverPhoto = await screen.findByRole("img", {
      name: "Portada Ingeniería de Software II",
    });
    expect(coverPhoto).toHaveAttribute(
      "src",
      "https://modulo7.ucab.edu.ve/images/courses/101-cover.jpg",
    );

    const welcomeBody = screen.getByText(/arquitectura limpia, pruebas automatizadas/i);
    expect(coverPhoto.compareDocumentPosition(welcomeBody) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(document.body.querySelectorAll("script")).toHaveLength(0);
    expect(document.body.innerHTML).not.toContain("onerror=");
  });

  it("handles courses without a front page gracefully", async () => {
    const user = userEvent.setup();
    await authenticateWithPat(user);
    await user.click(getLinkOrButton(/Sistemas Distribuidos/i));

    expect(await screen.findByText(/no tiene una página principal publicada/i)).toBeInTheDocument();
  });

  it("lists course modules and module items in order", async () => {
    const user = userEvent.setup();
    await openCourseModules(user);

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

    await openCourseModules(user);
    await user.click(getLinkOrButton(/Introducción a la unidad/i));

    expect(await screen.findByText(/Bienvenidos a la/i)).toBeInTheDocument();
    expect(screen.getByText("Unidad 1")).toBeInTheDocument();
    expect(document.body.querySelectorAll("script")).toHaveLength(0);
    expect(document.body.innerHTML).not.toContain("onerror=");
  });

  it("shows Inicio always and only the allowed sections enabled for the course", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(Date.parse("2026-12-01T12:00:00Z"));
    try {
      const user = userEvent.setup();
      await openCourseDetail(user);

      await screen.findByRole("tab", { name: /^conferencias$/i });
      await screen.findByRole("tab", { name: /^pendientes$/i });
      const fullTabs = screen.getAllByRole("tab").map((tab) => tab.getAttribute("aria-label"));
      expect(fullTabs).toEqual([
        "Inicio",
        "Módulos",
        "Anuncios",
        "Conferencias",
        "Pendientes",
        "Personas",
      ]);
      expect(screen.queryByRole("tab", { name: /programa|syllabus/i })).not.toBeInTheDocument();
      expect(screen.queryByRole("tab", { name: /calificaciones|grades/i })).not.toBeInTheDocument();

      await user.click(within(screen.getByRole("banner")).getByRole("button", { name: /volver/i }));
      await user.click(getLinkOrButton(/Sistemas Distribuidos/i));
      await screen.findByRole("tab", { name: /^módulos$/i });
      await screen.findByRole("tab", { name: /^pendientes$/i });

      const limitedTabs = screen.getAllByRole("tab").map((tab) => tab.getAttribute("aria-label"));
      expect(limitedTabs).toEqual(["Inicio", "Módulos", "Pendientes"]);
      expect(screen.queryByRole("tab", { name: /anuncios/i })).not.toBeInTheDocument();
      expect(screen.queryByRole("tab", { name: /personas/i })).not.toBeInTheDocument();
      expect(screen.queryByRole("tab", { name: /conferencias/i })).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps Inicio visible when no conditional sections are enabled", async () => {
    const user = userEvent.setup();
    mswServer.use(
      http.get("*/canvas/api/v1/courses/101/tabs", () => HttpResponse.json([])),
      http.get("*/canvas/api/v1/courses/101/users", () =>
        HttpResponse.json({ errors: [{ message: "forbidden" }] }, { status: 403 }),
      ),
      http.get("*/canvas/api/v1/courses/101/assignments", () => HttpResponse.json([])),
    );

    await openCourseDetail(user);
    await screen.findByText(/arquitectura limpia, pruebas automatizadas/i);

    const tabs = screen.getAllByRole("tab").map((tab) => tab.textContent?.trim());
    expect(tabs).toEqual(["Inicio"]);
  });

  it("shows Personas tab via /users fallback even when hidden in /tabs and renders 2-line bio on PersonCard", async () => {
    const user = userEvent.setup();
    mswServer.use(
      http.get("*/canvas/api/v1/courses/101/tabs", () =>
        HttpResponse.json([
          { id: "home", label: "Inicio", position: 1, hidden: false, visibility: "public" },
          { id: "people", label: "Personas", position: 2, hidden: true, visibility: "admins" },
        ]),
      ),
      http.get("*/canvas/api/v1/courses/101/users", () =>
        HttpResponse.json([
          {
            id: 501,
            name: "María Rodríguez",
            email: "maria@example.com",
            bio: "Estudiante de ingeniería informática interesada en sistemas distribuidos y desarrollo web.",
            enrollments: [{ type: "StudentEnrollment", role: "StudentEnrollment" }],
          },
        ]),
      ),
      http.get("*/canvas/api/v1/courses/101/assignments", () => HttpResponse.json([])),
    );

    await openCourseDetail(user);

    const peopleTab = await screen.findByRole("tab", { name: /^personas$/i });
    expect(peopleTab).toBeInTheDocument();
    const fallbackTabs = screen.getAllByRole("tab").map((tab) => tab.getAttribute("aria-label"));
    expect(fallbackTabs[fallbackTabs.length - 1]).toBe("Personas");

    await openCourseSection(user, /^personas$/i);
    expect(await screen.findByText("María Rodríguez")).toBeInTheDocument();
    const bioElement = screen.getByText(/Estudiante de ingeniería informática/i);
    expect(bioElement).toBeInTheDocument();
  });

  it("renders course People and Conferences when those sections are enabled", async () => {
    const user = userEvent.setup();
    await openCourseDetail(user);

    await screen.findByRole("tab", { name: /^personas$/i });
    await openCourseSection(user, /^personas$/i);
    expect(await screen.findByText("Prof. Carlos Méndez")).toBeInTheDocument();
    expect(screen.getByText("Docente")).toBeInTheDocument();
    expect(screen.getByText("Andrea Pérez")).toBeInTheDocument();
    expect(screen.getByText("Estudiante")).toBeInTheDocument();

    await openCourseSection(user, /^conferencias$/i);
    expect(await screen.findByText("Clase en vivo: Arquitectura Limpia")).toBeInTheDocument();
    const joinLink = screen
      .getAllByRole("link")
      .find(
        (link) =>
          link.getAttribute("href") ===
          "https://modulo7.ucab.edu.ve/courses/101/conferences/8801/join",
      );
    expect(joinLink).toBeDefined();
    expect(joinLink).toHaveAttribute("target", "_blank");
    expect(joinLink?.getAttribute("rel") ?? "").toContain("noopener");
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
    await screen.findByRole("tab", { name: /anuncios/i });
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

  it("hides Anuncios tab when the course has no announcements", async () => {
    mswServer.use(http.get("*/canvas/api/v1/announcements", () => HttpResponse.json([])));

    const user = userEvent.setup();
    await openCourseDetail(user);
    await screen.findByRole("tab", { name: /^módulos$/i });
    await screen.findByRole("tab", { name: /^conferencias$/i });

    expect(screen.queryByRole("tab", { name: /^anuncios$/i })).not.toBeInTheDocument();
  });

  it("falls back to Inicio when navigating to /courses/:id/announcements with no announcements", async () => {
    mswServer.use(http.get("*/canvas/api/v1/announcements", () => HttpResponse.json([])));

    setStoredPat("pat-ucab-valid-token");
    window.history.replaceState({}, "", "/courses/101/announcements");
    render(<App />);

    expect(
      await screen.findByText(/arquitectura limpia, pruebas automatizadas/i),
    ).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /^inicio$/i })).toHaveAttribute("aria-selected", "true");
    expect(screen.queryByRole("tab", { name: /^anuncios$/i })).not.toBeInTheDocument();
  });

  it("shows clear external redirect links to modulo7.ucab.edu.ve for quizzes, discussions, and assignment submissions", async () => {
    const user = userEvent.setup();
    await openCourseModules(user);

    const quizLink = await findExternalAnchorForItem(
      user,
      /Parcial 1 \(Supervisado\)/i,
      "https://modulo7.ucab.edu.ve/courses/101/quizzes/7001",
    );
    expect(quizLink).toHaveAttribute("target", "_blank");
    expect(quizLink.getAttribute("rel") ?? "").toContain("noopener");
    expect(quizLink).not.toHaveTextContent(/abrir .* en módulo 7/i);
    expect(screen.queryByText(/^Archivo$/)).not.toBeInTheDocument();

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

    expect(screen.getByRole("button", { name: /^Entregar$/i })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Ver en Módulo 7/i })).not.toBeInTheDocument();
  });

  it("starts all module groups collapsed by default and allows expanding and collapsing each independently", async () => {
    const user = userEvent.setup();
    const baseModules = fixtureModulesByCourse[101] ?? [];
    mswServer.use(
      http.get("*/canvas/api/v1/courses/101/modules", () =>
        HttpResponse.json([
          ...baseModules,
          {
            id: 1002,
            name: "Unidad 2: Diseño y Patrones",
            position: 2,
            published: true,
            items: [
              {
                id: 5099,
                module_id: 1002,
                position: 1,
                title: "Patrones de Diseño.pdf",
                type: "File",
                content_id: 8099,
                html_url: "https://modulo7.ucab.edu.ve/courses/101/files/8099",
              },
            ],
          },
        ]),
      ),
    );

    await openCourseModules(user, { expandFirst: false });

    const module1Toggle = screen.getByRole("button", {
      name: /Unidad 1: Arquitectura y Requisitos/i,
    });
    const module2Toggle = screen.getByRole("button", {
      name: /Unidad 2: Diseño y Patrones/i,
    });

    expect(module1Toggle).toHaveAttribute("aria-expanded", "false");
    expect(module2Toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("Introducción a la unidad")).not.toBeInTheDocument();
    expect(screen.queryByText("Patrones de Diseño.pdf")).not.toBeInTheDocument();

    await user.click(module1Toggle);
    expect(module1Toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Introducción a la unidad")).toBeInTheDocument();
    expect(module2Toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("Patrones de Diseño.pdf")).not.toBeInTheDocument();

    await user.click(module1Toggle);
    expect(module1Toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("Introducción a la unidad")).not.toBeInTheDocument();
  });

  it("renders a distinct icon for each module item based on its type", async () => {
    const user = userEvent.setup();
    const baseModules = fixtureModulesByCourse[101] ?? [];
    const firstModule = baseModules[0];
    if (!firstModule) {
      throw Error("Expected fixture module for course 101");
    }

    mswServer.use(
      http.get("*/canvas/api/v1/courses/101/modules", () =>
        HttpResponse.json([
          {
            ...firstModule,
            items: [
              {
                id: 5000,
                module_id: 1001,
                position: 0,
                title: "Recursos principales",
                type: "SubHeader",
              },
              ...(firstModule.items ?? []),
              {
                id: 5006,
                module_id: 1001,
                position: 6,
                title: "Documentación oficial",
                type: "ExternalUrl",
                external_url: "https://example.org/docs",
              },
              {
                id: 5007,
                module_id: 1001,
                position: 7,
                title: "Laboratorio Virtual LTI",
                type: "ExternalTool",
                external_url: "https://example.org/lti",
              },
            ],
          },
        ]),
      ),
    );

    await openCourseModules(user);

    const expectedIcons: Array<{ title: string; iconTestId: string }> = [
      { title: "Introducción a la unidad", iconTestId: "module-item-icon-Page" },
      { title: "Guía de Arquitectura Limpia.pdf", iconTestId: "module-item-icon-File" },
      { title: "Entrega 1: Documento de Requisitos", iconTestId: "module-item-icon-Assignment" },
      { title: "Parcial 1 (Supervisado)", iconTestId: "module-item-icon-Quiz" },
      { title: "Foro de Dudas Unidad 1", iconTestId: "module-item-icon-Discussion" },
      { title: "Documentación oficial", iconTestId: "module-item-icon-ExternalUrl" },
      { title: "Laboratorio Virtual LTI", iconTestId: "module-item-icon-ExternalTool" },
    ];

    for (const { title, iconTestId } of expectedIcons) {
      const row = screen.getByText(title).closest("li");
      expect(row).not.toBeNull();
      expect(within(row as HTMLElement).getByTestId(iconTestId)).toBeInTheDocument();
    }

    const subheaderRow = screen.getByText("Recursos principales").closest("li");
    expect(subheaderRow?.querySelector("svg")).toBeNull();
  });

  it("renders gray icons for non-link items, blue icons for links, and selects file icons by extension", async () => {
    const user = userEvent.setup();
    mswServer.use(
      http.get("*/canvas/api/v1/courses/101/modules", () =>
        HttpResponse.json([
          {
            id: 1001,
            name: "Unidad 1: Arquitectura y Requisitos",
            position: 1,
            published: true,
            items: [
              {
                id: 6001,
                module_id: 1001,
                position: 1,
                title: "Guía.pdf",
                type: "File",
                content_id: 1,
              },
              {
                id: 6002,
                module_id: 1001,
                position: 2,
                title: "Informe.docx",
                type: "File",
                content_id: 2,
              },
              {
                id: 6003,
                module_id: 1001,
                position: 3,
                title: "Notas.xlsx",
                type: "File",
                content_id: 3,
              },
              {
                id: 6004,
                module_id: 1001,
                position: 4,
                title: "Clase1.pptx",
                type: "File",
                content_id: 4,
              },
              {
                id: 6005,
                module_id: 1001,
                position: 5,
                title: "Diagrama.png",
                type: "File",
                content_id: 5,
              },
              {
                id: 6006,
                module_id: 1001,
                position: 6,
                title: "Grabación.mp4",
                type: "File",
                content_id: 6,
              },
              {
                id: 6007,
                module_id: 1001,
                position: 7,
                title: "AudioClase.mp3",
                type: "File",
                content_id: 7,
              },
              {
                id: 6008,
                module_id: 1001,
                position: 8,
                title: "Proyecto.zip",
                type: "File",
                content_id: 8,
              },
              {
                id: 6009,
                module_id: 1001,
                position: 9,
                title: "ejemplo.ts",
                type: "File",
                content_id: 9,
              },
              {
                id: 6010,
                module_id: 1001,
                position: 10,
                title: "Recurso sin extensión",
                type: "File",
                content_id: 10,
              },
              {
                id: 6011,
                module_id: 1001,
                position: 11,
                title: "EnlaceArchivo.pdf",
                type: "File",
                html_url: "https://modulo7.ucab.edu.ve/courses/101/files/external",
              },
            ],
          },
        ]),
      ),
    );

    await openCourseModules(user);

    const expectedFileKinds: Array<{ title: string; kind: string }> = [
      { title: "Guía.pdf", kind: "pdf" },
      { title: "Informe.docx", kind: "document" },
      { title: "Notas.xlsx", kind: "spreadsheet" },
      { title: "Clase1.pptx", kind: "presentation" },
      { title: "Diagrama.png", kind: "image" },
      { title: "Grabación.mp4", kind: "video" },
      { title: "AudioClase.mp3", kind: "audio" },
      { title: "Proyecto.zip", kind: "archive" },
      { title: "ejemplo.ts", kind: "code" },
      { title: "Recurso sin extensión", kind: "generic" },
    ];

    for (const { title, kind } of expectedFileKinds) {
      const row = screen.getByText(title).closest("li");
      expect(row).not.toBeNull();
      const icon = within(row as HTMLElement).getByTestId("module-item-icon-File");
      expect(icon).toHaveAttribute("data-file-kind", kind);
    }

    const externalFileRow = screen.getByText("EnlaceArchivo.pdf").closest("li");
    expect(externalFileRow).not.toBeNull();
    const externalFileIcon = within(externalFileRow as HTMLElement).getByTestId(
      "module-item-icon-File",
    );
    expect(externalFileIcon).toHaveAttribute("data-file-kind", "pdf");
  });

  it("appends the file extension from file metadata when the module item title omits it and resolves its typed icon", async () => {
    const user = userEvent.setup();
    mswServer.use(
      http.get("*/canvas/api/v1/courses/101/modules", () =>
        HttpResponse.json([
          {
            id: 1001,
            name: "Unidad 1: Arquitectura y Requisitos",
            position: 1,
            published: true,
            items: [
              {
                id: 7001,
                module_id: 1001,
                position: 1,
                title: "Guía de estudio",
                type: "File",
                content_id: 901,
              },
              {
                id: 7002,
                module_id: 1001,
                position: 2,
                title: "Resumen.PDF",
                type: "File",
                content_id: 902,
              },
            ],
          },
        ]),
      ),
      http.get("*/canvas/api/v1/courses/101/files", () =>
        HttpResponse.json([
          {
            id: 901,
            display_name: "Guía de estudio",
            filename: "guia-de-estudio.pdf",
            "content-type": "application/pdf",
            url: "https://modulo7.ucab.edu.ve/files/901/download",
            size: 1024,
          },
          {
            id: 902,
            display_name: "Resumen.PDF",
            filename: "resumen.pdf",
            "content-type": "application/pdf",
            url: "https://modulo7.ucab.edu.ve/files/902/download",
            size: 1024,
          },
        ]),
      ),
    );

    await openCourseModules(user);

    const appendedRow = screen.getByText("Guía de estudio.pdf").closest("li");
    expect(appendedRow).not.toBeNull();
    expect(within(appendedRow as HTMLElement).getByTestId("module-item-icon-File")).toHaveAttribute(
      "data-file-kind",
      "pdf",
    );

    expect(screen.getByText("Resumen.PDF")).toBeInTheDocument();
    expect(screen.queryByText("Resumen.PDF.pdf")).not.toBeInTheDocument();
  });

  it("opens directly on the requested course section when navigating to its URL", async () => {
    setStoredPat("pat-ucab-valid-token");
    window.history.replaceState({}, "", "/courses/101/announcements");

    render(<App />);

    expect(await screen.findByText("Cambio de horario laboratorio")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /^anuncios$/i })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "Ingeniería de Software II",
    );
  });

  it("falls back to Inicio when the URL section is disabled or unknown for the course", async () => {
    setStoredPat("pat-ucab-valid-token");
    window.history.replaceState({}, "", "/courses/102/announcements");

    render(<App />);

    expect(await screen.findByText(/no tiene una página principal publicada/i)).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /^inicio$/i })).toHaveAttribute("aria-selected", "true");
    expect(screen.queryByRole("tab", { name: /^anuncios$/i })).not.toBeInTheDocument();
  });

  it("persists expanded modules across unmount and remount, and clears them on logout", async () => {
    const user = userEvent.setup();
    setStoredPat("pat-ucab-valid-token");
    window.history.replaceState({}, "", "/courses/101/modules");

    const { unmount } = render(<App />);

    const module1Toggle = await screen.findByRole("button", {
      name: /Unidad 1: Arquitectura y Requisitos/i,
    });
    expect(module1Toggle).toHaveAttribute("aria-expanded", "false");

    await user.click(module1Toggle);
    expect(module1Toggle).toHaveAttribute("aria-expanded", "true");

    unmount();

    const secondRender = render(<App />);
    const remountedToggle = await screen.findByRole("button", {
      name: /Unidad 1: Arquitectura y Requisitos/i,
    });
    expect(remountedToggle).toHaveAttribute("aria-expanded", "true");

    // Clear session (logout) and re-authenticate: expanded modules should be cleared
    setStoredPat(null);
    secondRender.unmount();
    const reAuthRender = await authenticateWithPat(user, "pat-ucab-valid-token");
    reAuthRender.unmount();
    window.history.replaceState({}, "", "/courses/101/modules");
    render(<App />);
    const postLogoutToggle = await screen.findByRole("button", {
      name: /Unidad 1: Arquitectura y Requisitos/i,
    });
    expect(postLogoutToggle).toHaveAttribute("aria-expanded", "false");
  });

  it("prunes removed modules and keeps new modules collapsed when the course module list changes", async () => {
    const baseModules = fixtureModulesByCourse[101] ?? [];
    const firstModule = baseModules[0];
    if (!firstModule) {
      throw Error("Expected fixture module for course 101");
    }

    // Pre-seed one valid module (firstModule.id) and one removed module (9999)
    toggleExpandedModule(101, firstModule.id);
    toggleExpandedModule(101, 9999);

    mswServer.use(
      http.get("*/canvas/api/v1/courses/101/modules", () =>
        HttpResponse.json([
          firstModule,
          {
            id: 2002,
            name: "Unidad Nueva: Pruebas",
            position: 2,
            published: true,
            items: [],
          },
        ]),
      ),
    );

    setStoredPat("pat-ucab-valid-token");
    window.history.replaceState({}, "", "/courses/101/modules");
    render(<App />);

    const existingToggle = await screen.findByRole("button", {
      name: /Unidad 1: Arquitectura y Requisitos/i,
    });
    const newToggle = await screen.findByRole("button", {
      name: /Unidad Nueva: Pruebas/i,
    });

    expect(existingToggle).toHaveAttribute("aria-expanded", "true");
    expect(newToggle).toHaveAttribute("aria-expanded", "false");
  });

  it("clears expanded modules on 403/404 access loss but preserves them on transient 500 errors", async () => {
    toggleExpandedModule(101, 1001);

    let serverErrorHit = false;
    mswServer.use(
      http.get("*/canvas/api/v1/courses/101/modules", () => {
        serverErrorHit = true;
        return HttpResponse.json({ errors: [{ message: "Server error" }] }, { status: 500 });
      }),
    );

    setStoredPat("pat-ucab-valid-token");
    window.history.replaceState({}, "", "/courses/101/modules");
    const errorRender = render(<App />);
    await waitFor(() => {
      expect(serverErrorHit).toBe(true);
    });
    await screen.findByText(/aún no tiene módulos publicados/i);
    errorRender.unmount();

    // 403 clears expanded modules
    let forbiddenHit = false;
    mswServer.use(
      http.get("*/canvas/api/v1/courses/101/modules", () => {
        forbiddenHit = true;
        return HttpResponse.json({ errors: [{ message: "Forbidden" }] }, { status: 403 });
      }),
    );
    const forbiddenRender = render(<App />);
    await waitFor(() => {
      expect(forbiddenHit).toBe(true);
    });
    await screen.findByText(/aún no tiene módulos publicados/i);
    forbiddenRender.unmount();

    mswServer.use(
      http.get("*/canvas/api/v1/courses/101/modules", () =>
        HttpResponse.json(fixtureModulesByCourse[101] ?? []),
      ),
    );
    render(<App />);
    expect(
      await screen.findByRole("button", { name: /Unidad 1: Arquitectura y Requisitos/i }),
    ).toHaveAttribute("aria-expanded", "false");
  });

  it("shows Pendientes section when the course has active deliverables and links to each assignment", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(Date.parse("2026-12-01T12:00:00Z"));
    try {
      const user = userEvent.setup();
      await openCourseDetail(user);

      await openCourseSection(user, /^pendientes$/i);

      const firstDeliverable = await screen.findByRole("link", {
        name: /Entrega 1: Documento de Requisitos/i,
      });
      expect(firstDeliverable).toHaveAttribute("href", "/courses/101/assignments/9001");
      expect(firstDeliverable).toHaveTextContent("Calificado");
      expect(firstDeliverable).not.toHaveTextContent(/vence/i);
      expect(firstDeliverable).toHaveTextContent(
        /(Lunes|Martes|Miércoles|Jueves|Viernes|Sábado|Domingo)/i,
      );

      const secondDeliverable = screen.getByRole("link", {
        name: /Parcial 1 \(Supervisado\)/i,
      });
      expect(secondDeliverable).toHaveAttribute("href", "/courses/101/assignments/9002");
      expect(secondDeliverable).toHaveTextContent("Pendiente");
    } finally {
      vi.useRealTimers();
    }
  });

  it("hides Pendientes section when assignments are unpublished, locked, past due, or non-submittable", async () => {
    mswServer.use(
      http.get("*/canvas/api/v1/courses/101/assignments", () =>
        HttpResponse.json([
          {
            id: 9901,
            course_id: 101,
            name: "Borrador futuro",
            description: null,
            due_at: "2099-12-10T23:59:00Z",
            points_possible: 20,
            submission_types: ["online_upload"],
            html_url: "https://modulo7.ucab.edu.ve/courses/101/assignments/9901",
            updated_at: "2026-11-15T18:30:00Z",
            published: false,
          },
          {
            id: 9902,
            course_id: 101,
            name: "Entrega vencida",
            description: null,
            due_at: "2020-01-10T23:59:00Z",
            points_possible: 20,
            submission_types: ["online_upload"],
            html_url: "https://modulo7.ucab.edu.ve/courses/101/assignments/9902",
            updated_at: "2020-01-01T18:30:00Z",
            published: true,
          },
          {
            id: 9903,
            course_id: 101,
            name: "Entrega cerrada",
            description: null,
            due_at: "2099-12-10T23:59:00Z",
            lock_at: "2020-01-10T23:59:00Z",
            points_possible: 20,
            submission_types: ["online_upload"],
            html_url: "https://modulo7.ucab.edu.ve/courses/101/assignments/9903",
            updated_at: "2026-11-15T18:30:00Z",
            published: true,
          },
          {
            id: 9904,
            course_id: 101,
            name: "Actividad presencial sin entrega",
            description: null,
            due_at: "2099-12-10T23:59:00Z",
            points_possible: 0,
            submission_types: ["none"],
            html_url: "https://modulo7.ucab.edu.ve/courses/101/assignments/9904",
            updated_at: "2026-11-15T18:30:00Z",
            published: true,
          },
        ]),
      ),
    );

    setStoredPat("pat-ucab-valid-token");
    window.history.replaceState({}, "", "/courses/101/deliverables");

    render(<App />);

    expect(
      await screen.findByText(/arquitectura limpia, pruebas automatizadas/i),
    ).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /^inicio$/i })).toHaveAttribute("aria-selected", "true");
    expect(screen.queryByRole("tab", { name: /^pendientes$/i })).not.toBeInTheDocument();
  });

  it("opens directly on Pendientes when navigating to /courses/:courseId/deliverables", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(Date.parse("2026-12-01T12:00:00Z"));
    try {
      setStoredPat("pat-ucab-valid-token");
      window.history.replaceState({}, "", "/courses/101/deliverables");

      render(<App />);

      expect(await screen.findByText("Entrega 1: Documento de Requisitos")).toBeInTheDocument();
      expect(screen.getByRole("tab", { name: /^pendientes$/i })).toHaveAttribute(
        "aria-selected",
        "true",
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("returns to Pendientes section when clicking Volver from an assignment opened in Pendientes", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(Date.parse("2026-12-01T12:00:00Z"));
    try {
      const user = userEvent.setup();
      await openCourseDetail(user);

      await openCourseSection(user, /^pendientes$/i);

      const firstDeliverable = await screen.findByRole("link", {
        name: /Entrega 1: Documento de Requisitos/i,
      });
      await user.click(firstDeliverable);

      expect(await screen.findByRole("heading", { name: /^tarea$/i })).toBeInTheDocument();

      const backButton = await screen.findByRole("button", { name: /^volver$/i });
      await user.click(backButton);

      expect(await screen.findByRole("tab", { name: /^pendientes$/i })).toHaveAttribute(
        "aria-selected",
        "true",
      );
      expect(screen.getByText("Entrega 1: Documento de Requisitos")).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("returns to Módulos section when clicking Volver from an assignment opened in Módulos", async () => {
    const user = userEvent.setup();
    await openCourseModules(user);

    await user.click(getLinkOrButton(/Entrega 1: Documento de Requisitos/i));
    expect(await screen.findByRole("heading", { name: /^tarea$/i })).toBeInTheDocument();

    const backButton = await screen.findByRole("button", { name: /^volver$/i });
    await user.click(backButton);

    expect(await screen.findByRole("tab", { name: /^módulos$/i })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByText("Unidad 1: Arquitectura y Requisitos")).toBeInTheDocument();
  });

  it("replaces Novedades with a 3-dots menu on course pages and saves course color to Canvas and local preferences", async () => {
    const user = userEvent.setup();
    let putColorBody: { hexcode?: string } | undefined;

    mswServer.use(
      http.put("*/canvas/api/v1/users/self/colors/course_101", async ({ request }) => {
        putColorBody = (await request.json()) as { hexcode?: string };
        return HttpResponse.json({ hexcode: putColorBody.hexcode ?? "#2A7F62" });
      }),
    );

    await openCourseDetail(user);

    // On a submodule with actions configured, 3-dots replaces Novedades
    expect(screen.queryByRole("link", { name: /novedades/i })).not.toBeInTheDocument();
    const moreOptionsButton = await screen.findByRole("button", { name: /más opciones/i });
    await user.click(moreOptionsButton);

    await user.click(await screen.findByRole("menuitem", { name: /cambiar color/i }));

    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /guardar/i }));

    await waitFor(() => {
      expect(putColorBody).toBeDefined();
    });
    const storedColors = JSON.parse(localStorage.getItem("modulo7:course-colors") ?? "{}") as Record<
      string,
      string
    >;
    expect(storedColors.course_101).toBe(putColorBody?.hexcode);

    // Navigating to an assignment (submodule without actions) restores Novedades
    await user.click(screen.getByRole("tab", { name: /^módulos$/i }));
    await user.click(await screen.findByText("Unidad 1: Arquitectura y Requisitos"));
    await user.click(getLinkOrButton(/Entrega 1: Documento de Requisitos/i));
    expect(await screen.findByRole("heading", { name: /^tarea$/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /novedades/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /más opciones/i })).not.toBeInTheDocument();
  });

  it("resets the course color to the initial editing color when clicking Por defecto", async () => {
    const user = userEvent.setup();
    let putColorBody: { hexcode?: string } | undefined;

    localStorage.setItem("modulo7:course-colors", JSON.stringify({ course_101: "#123456" }));
    mswServer.use(
      http.put("*/canvas/api/v1/users/self/colors/course_101", async ({ request }) => {
        putColorBody = (await request.json()) as { hexcode?: string };
        return HttpResponse.json({ hexcode: putColorBody.hexcode ?? "#123456" });
      }),
    );

    await openCourseDetail(user);

    await user.click(await screen.findByRole("button", { name: /más opciones/i }));
    await user.click(await screen.findByRole("menuitem", { name: /cambiar color/i }));

    const dialog = await screen.findByRole("dialog");
    const brightnessSlider = within(dialog).getByLabelText("Brillo");
    const interactive = brightnessSlider.lastElementChild as HTMLElement;
    vi.spyOn(interactive, "getBoundingClientRect").mockReturnValue({
      left: 0,
      top: 0,
      right: 10,
      bottom: 220,
      width: 10,
      height: 220,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    fireEvent.mouseDown(interactive, { clientX: 5, clientY: 165 });
    fireEvent.mouseUp(window);

    await user.click(within(dialog).getByRole("button", { name: /por defecto/i }));

    await user.click(within(dialog).getByRole("button", { name: /guardar/i }));
    await waitFor(() => {
      expect(putColorBody?.hexcode).toBe("#123456");
    });
  });

  it("applies each course's color to the header and folder-tab shell and clears it when leaving", async () => {
    const user = userEvent.setup();
    localStorage.setItem(
      "modulo7:course-colors",
      JSON.stringify({ course_101: "#E0492B", course_102: "#2A7F62" }),
    );

    await openCourseDetail(user);

    const banner = screen.getByRole("banner");
    expect(banner).toHaveAttribute("data-header-accent", "#E0492B");
    expect(screen.getByTestId("course-detail-shell")).toHaveAttribute(
      "data-course-color",
      "#E0492B",
    );

    await user.click(within(banner).getByRole("button", { name: /volver/i }));
    await waitFor(() => {
      expect(screen.getByRole("banner")).not.toHaveAttribute("data-header-accent");
    });

    await user.click(getLinkOrButton(/Sistemas Distribuidos/i));
    await screen.findByRole("tab", { name: /^inicio$/i });

    expect(screen.getByRole("banner")).toHaveAttribute("data-header-accent", "#2A7F62");
    expect(screen.getByTestId("course-detail-shell")).toHaveAttribute(
      "data-course-color",
      "#2A7F62",
    );
  });

  it("navigates directly to My Courses (/) from the course header back button instead of history back", async () => {
    const user = userEvent.setup();

    await openCourseDetail(user);
    await openCourseSection(user, /módulos/i);
    await screen.findByText("Unidad 1: Arquitectura y Requisitos");

    const banner = screen.getByRole("banner");
    await user.click(within(banner).getByRole("button", { name: /^volver$/i }));

    await screen.findByRole("heading", { name: /mis materias/i });
    expect(window.location.pathname).toBe("/");
  });

  it("shows icon and label on the selected course tab and icon only on unselected tabs", async () => {
    const user = userEvent.setup();
    await openCourseDetail(user);

    const homeTab = screen.getByRole("tab", { name: /^inicio$/i });
    const modulesTab = await screen.findByRole("tab", { name: /^módulos$/i });

    expect(homeTab).toHaveAttribute("aria-selected", "true");
    expect(homeTab.querySelector("svg")).not.toBeNull();
    expect(homeTab.textContent?.trim()).toBe("Inicio");

    expect(modulesTab).toHaveAttribute("aria-selected", "false");
    expect(modulesTab.querySelector("svg")).not.toBeNull();
    expect(modulesTab.textContent?.trim()).toBe("");
    expect(modulesTab).toHaveAttribute("title", "Módulos");

    await user.click(modulesTab);

    await waitFor(() => {
      expect(screen.getByRole("tab", { name: /^módulos$/i })).toHaveAttribute(
        "aria-selected",
        "true",
      );
    });

    const selectedModulesTab = screen.getByRole("tab", { name: /^módulos$/i });
    const unselectedHomeTab = screen.getByRole("tab", { name: /^inicio$/i });

    expect(selectedModulesTab.querySelector("svg")).not.toBeNull();
    expect(selectedModulesTab.textContent?.trim()).toBe("Módulos");
    expect(selectedModulesTab).not.toHaveAttribute("title");

    expect(unselectedHomeTab.querySelector("svg")).not.toBeNull();
    expect(unselectedHomeTab.textContent?.trim()).toBe("");
    expect(unselectedHomeTab).toHaveAttribute("title", "Inicio");
  });
});
