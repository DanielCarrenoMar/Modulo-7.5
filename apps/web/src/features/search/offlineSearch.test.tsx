import { fixtureModulesByCourse, fixturePagesByCourse } from "@modulo7/shared/fixtures";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { App } from "../../App.tsx";
import {
  authenticateWithPat,
  blockAllCanvasNetworkRequests,
  createNetworkRequestTracker,
  setNavigatorOnline,
} from "../../test/helpers.ts";
import { mswServer } from "../../test/msw.ts";

describe("offline global search across favorite courses via MiniSearch", () => {
  it("indexes and searches files, evaluations, assignments, people, modules, and pages across favorite courses", async () => {
    const user = userEvent.setup();
    await authenticateWithPat(user);

    await user.click(screen.getByRole("link", { name: /buscar/i }));
    const searchInput = screen.getByRole("searchbox", { name: /búsqueda general/i });

    await user.type(searchInput, "Evaluación");
    expect(await screen.findByText("Plan de Evaluación 2026-25.pdf")).toBeInTheDocument();

    await user.clear(searchInput);
    await user.type(searchInput, "Arquitectura Limpia");
    expect((await screen.findAllByText("Guía de Arquitectura Limpia.pdf")).length).toBeGreaterThan(
      0,
    );

    await user.clear(searchInput);
    await user.type(searchInput, "Parcial 1");
    expect((await screen.findAllByText("Parcial 1 (Supervisado)")).length).toBeGreaterThan(0);

    await user.clear(searchInput);
    await user.type(searchInput, "Laboratorio Raft");
    expect((await screen.findAllByText("Laboratorio Raft")).length).toBeGreaterThan(0);

    await user.clear(searchInput);
    await user.type(searchInput, "Carlos Méndez");
    expect((await screen.findAllByText("Prof. Carlos Méndez")).length).toBeGreaterThan(0);

    await user.clear(searchInput);
    await user.type(searchInput, "Consenso y Raft");
    expect(await screen.findByText("Semana 1: Consenso y Raft")).toBeInTheDocument();

    await user.clear(searchInput);
    await user.type(searchInput, "Introducción a la unidad");
    expect((await screen.findAllByText("Introducción a la unidad")).length).toBeGreaterThan(0);
  }, 10_000);

  it("executes global search 100% offline with zero network calls for files, evaluations, assignments, people, modules, and pages", async () => {
    const user = userEvent.setup();
    const firstRender = await authenticateWithPat(user);

    await user.click(screen.getByRole("link", { name: /buscar/i }));
    const initialSearch = screen.getByRole("searchbox", { name: /búsqueda general/i });
    await user.type(initialSearch, "Plan de Evaluación");
    expect(await screen.findByText("Plan de Evaluación 2026-25.pdf")).toBeInTheDocument();

    firstRender.unmount();
    setNavigatorOnline(false);
    blockAllCanvasNetworkRequests();

    const tracker = createNetworkRequestTracker();
    try {
      render(<App />);
      await screen.findByText("Ingeniería de Software II");

      await user.click(screen.getByRole("link", { name: /buscar/i }));
      const offlineSearch = screen.getByRole("searchbox", { name: /búsqueda general/i });

      tracker.clear();

      await user.type(offlineSearch, "Plan de Evaluación");
      expect(await screen.findByText("Plan de Evaluación 2026-25.pdf")).toBeInTheDocument();

      await user.clear(offlineSearch);
      await user.type(offlineSearch, "Guía de Arquitectura");
      expect(
        (await screen.findAllByText("Guía de Arquitectura Limpia.pdf")).length,
      ).toBeGreaterThan(0);

      await user.clear(offlineSearch);
      await user.type(offlineSearch, "Parcial 1");
      expect((await screen.findAllByText("Parcial 1 (Supervisado)")).length).toBeGreaterThan(0);

      await user.clear(offlineSearch);
      await user.type(offlineSearch, "Laboratorio Raft");
      expect((await screen.findAllByText("Laboratorio Raft")).length).toBeGreaterThan(0);

      await user.clear(offlineSearch);
      await user.type(offlineSearch, "Carlos Méndez");
      expect((await screen.findAllByText("Prof. Carlos Méndez")).length).toBeGreaterThan(0);

      await user.clear(offlineSearch);
      await user.type(offlineSearch, "Andrea");
      expect((await screen.findAllByText("Andrea Pérez")).length).toBeGreaterThan(0);

      await user.clear(offlineSearch);
      await user.type(offlineSearch, "Consenso y Raft");
      expect(await screen.findByText("Semana 1: Consenso y Raft")).toBeInTheDocument();

      await user.clear(offlineSearch);
      await user.type(offlineSearch, "Introducción");
      expect((await screen.findAllByText("Introducción a la unidad")).length).toBeGreaterThan(0);

      expect(tracker.getRequests()).toHaveLength(0);
    } finally {
      tracker.stop();
    }
  }, 10_000);

  it("supports accent-insensitive, prefix, and fuzzy typo-tolerant matching offline", async () => {
    const user = userEvent.setup();
    const firstRender = await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /buscar/i }));
    await user.type(
      screen.getByRole("searchbox", { name: /búsqueda general/i }),
      "Plan de Evaluación",
    );
    await screen.findByText("Plan de Evaluación 2026-25.pdf");

    firstRender.unmount();
    setNavigatorOnline(false);
    blockAllCanvasNetworkRequests();

    render(<App />);
    await screen.findByText("Ingeniería de Software II");
    await user.click(screen.getByRole("link", { name: /buscar/i }));
    const searchInput = screen.getByRole("searchbox", { name: /búsqueda general/i });

    await user.type(searchInput, "evalua");
    expect(await screen.findByText("Plan de Evaluación 2026-25.pdf")).toBeInTheDocument();

    await user.clear(searchInput);
    await user.type(searchInput, "mendez");
    expect((await screen.findAllByText("Prof. Carlos Méndez")).length).toBeGreaterThan(0);

    await user.clear(searchInput);
    await user.type(searchInput, "parcil");
    expect((await screen.findAllByText("Parcial 1 (Supervisado)")).length).toBeGreaterThan(0);

    await user.clear(searchInput);
    await user.type(searchInput, "requistos");
    expect(
      (await screen.findAllByText("Entrega 1: Documento de Requisitos")).length,
    ).toBeGreaterThan(0);
  });

  it("excludes files, evaluations, assignments, and people from non-favorite courses in offline search", async () => {
    const user = userEvent.setup();
    mswServer.use(
      http.get("*/canvas/api/v1/courses/99/files", () =>
        HttpResponse.json([
          {
            id: 8999,
            display_name: "Archivo Secreto Semestre Pasado.pdf",
            filename: "archivo-secreto.pdf",
            "content-type": "application/pdf",
            url: "https://modulo7.ucab.edu.ve/files/8999/download?download_frd=1",
            size: 50_000,
            updated_at: "2026-04-01T10:00:00Z",
          },
        ]),
      ),
      http.get("*/canvas/api/v1/courses/99/assignments", () =>
        HttpResponse.json([
          {
            id: 9991,
            course_id: 99,
            name: "Parcial Antiguo No Favorito",
            description: "<p>Evaluación pasada.</p>",
            due_at: "2026-06-01T12:00:00Z",
            points_possible: 20,
            is_quiz_assignment: true,
            html_url: "https://modulo7.ucab.edu.ve/courses/99/quizzes/9991",
            updated_at: "2026-04-01T10:00:00Z",
            published: true,
          },
        ]),
      ),
      http.get("*/canvas/api/v1/courses/99/users", () =>
        HttpResponse.json([
          {
            id: 59999,
            name: "Prof. Semestre Pasado",
            enrollments: [{ type: "TeacherEnrollment", role: "TeacherEnrollment" }],
          },
        ]),
      ),
      http.get("*/canvas/api/v1/courses/99/modules", () =>
        HttpResponse.json([
          ...(fixtureModulesByCourse[99] ?? []),
          {
            id: 9901,
            name: "Módulo Exclusivo No Favorito",
            position: 1,
            published: true,
            items: [],
          },
        ]),
      ),
      http.get("*/canvas/api/v1/courses/99/pages/:pageUrl", () =>
        HttpResponse.json(
          fixturePagesByCourse[99]?.["no-fav"] ?? {
            url: "no-fav",
            title: "Página No Favorita",
            body: "<p>Contenido pasado.</p>",
          },
        ),
      ),
    );

    const firstRender = await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /buscar/i }));
    await user.type(screen.getByRole("searchbox", { name: /búsqueda general/i }), "Carlos Méndez");
    await screen.findAllByText("Prof. Carlos Méndez");

    firstRender.unmount();
    setNavigatorOnline(false);
    blockAllCanvasNetworkRequests();

    render(<App />);
    await screen.findByText("Ingeniería de Software II");
    await user.click(screen.getByRole("link", { name: /buscar/i }));
    const searchInput = screen.getByRole("searchbox", { name: /búsqueda general/i });

    await user.type(searchInput, "Archivo Secreto");
    expect(await screen.findByText(/sin resultados/i)).toBeInTheDocument();
    expect(screen.queryByText("Archivo Secreto Semestre Pasado.pdf")).not.toBeInTheDocument();

    await user.clear(searchInput);
    await user.type(searchInput, "Parcial Antiguo");
    expect(await screen.findByText(/sin resultados/i)).toBeInTheDocument();
    expect(screen.queryByText("Parcial Antiguo No Favorito")).not.toBeInTheDocument();

    await user.clear(searchInput);
    await user.type(searchInput, "Prof. Semestre Pasado");
    expect(await screen.findByText(/sin resultados/i)).toBeInTheDocument();
    expect(screen.queryByText("Prof. Semestre Pasado")).not.toBeInTheDocument();
  });

  it("continues indexing people and materials from other favorite courses when /users returns 403 for one course", async () => {
    const user = userEvent.setup();
    mswServer.use(
      http.get("*/canvas/api/v1/courses/102/users", () =>
        HttpResponse.json({ errors: [{ message: "unauthorized" }] }, { status: 403 }),
      ),
    );

    const firstRender = await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /buscar/i }));
    await user.type(screen.getByRole("searchbox", { name: /búsqueda general/i }), "Carlos Méndez");
    await screen.findAllByText("Prof. Carlos Méndez");

    firstRender.unmount();
    setNavigatorOnline(false);
    blockAllCanvasNetworkRequests();

    render(<App />);
    await screen.findByText("Ingeniería de Software II");
    await user.click(screen.getByRole("link", { name: /buscar/i }));
    const searchInput = screen.getByRole("searchbox", { name: /búsqueda general/i });

    await user.type(searchInput, "Carlos Méndez");
    expect((await screen.findAllByText("Prof. Carlos Méndez")).length).toBeGreaterThan(0);

    await user.clear(searchInput);
    await user.type(searchInput, "Paper Raft");
    expect((await screen.findAllByText("Paper Raft.pdf")).length).toBeGreaterThan(0);
  });

  it("renders files, evaluations, and people in global search with the same format as the course page", async () => {
    const user = userEvent.setup();
    await authenticateWithPat(user);

    await user.click(screen.getByRole("link", { name: /buscar/i }));
    const searchInput = screen.getByRole("searchbox", { name: /búsqueda general/i });

    await user.type(searchInput, "Plan de Evaluación");
    expect(await screen.findByText("Plan de Evaluación 2026-25.pdf")).toBeInTheDocument();

    await user.clear(searchInput);
    await user.type(searchInput, "Parcial 1");
    expect((await screen.findAllByText("Parcial 1 (Supervisado)")).length).toBeGreaterThan(0);

    await user.clear(searchInput);
    await user.type(searchInput, "Carlos Méndez");
    expect((await screen.findAllByText("Prof. Carlos Méndez")).length).toBeGreaterThan(0);
    expect(screen.getAllByText("Docente").length).toBeGreaterThan(0);
  });

  it("debounces global search so it waits until typing finishes instead of searching on every keystroke", async () => {
    const user = userEvent.setup();
    await authenticateWithPat(user);

    await user.click(screen.getByRole("link", { name: /buscar/i }));
    const searchInput = screen.getByRole("searchbox", { name: /búsqueda general/i });

    vi.useFakeTimers();
    try {
      fireEvent.change(searchInput, { target: { value: "Evaluación" } });
      expect(screen.queryByText("Plan de Evaluación 2026-25.pdf")).not.toBeInTheDocument();

      await vi.advanceTimersByTimeAsync(350);
    } finally {
      vi.useRealTimers();
    }
    expect(await screen.findByText("Plan de Evaluación 2026-25.pdf")).toBeInTheDocument();
  });

  it("applies a removable course filter label when opening search from a course page", async () => {
    const user = userEvent.setup();
    await authenticateWithPat(user);

    await user.click(screen.getByRole("link", { name: /ingeniería de software ii/i }));
    expect(await screen.findByRole("tab", { name: "Inicio" })).toBeInTheDocument();

    await user.click(screen.getByRole("link", { name: /buscar/i }));

    expect(screen.getByText("Filtrar por:")).toBeInTheDocument();
    const filterButton = screen.getByRole("button", {
      name: /quitar filtro de ingeniería de software ii/i,
    });
    expect(filterButton).toHaveTextContent("Ingeniería de Software II");

    const searchInput = screen.getByRole("searchbox", { name: /búsqueda general/i });
    await user.type(searchInput, "Raft");

    expect(await screen.findByText("Sin resultados")).toBeInTheDocument();
    expect(screen.queryByText("Laboratorio Raft")).not.toBeInTheDocument();

    await user.click(filterButton);

    expect(screen.queryByText("Filtrar por:")).not.toBeInTheDocument();
    expect((await screen.findAllByText("Laboratorio Raft")).length).toBeGreaterThan(0);
  });

  it("shows an animated spinner and source text while searching", async () => {
    const user = userEvent.setup();
    await authenticateWithPat(user);

    await user.click(screen.getByRole("link", { name: /buscar/i }));
    const searchInput = screen.getByRole("searchbox", { name: /búsqueda general/i });

    vi.useFakeTimers();
    try {
      fireEvent.change(searchInput, { target: { value: "Evaluación" } });
      const status = screen.getByRole("status");
      expect(status).toHaveTextContent(/buscando en /i);
      expect(status.querySelector(".animate-spin")).toBeInTheDocument();

      await vi.advanceTimersByTimeAsync(350);
    } finally {
      vi.useRealTimers();
    }

    expect(await screen.findByText("Plan de Evaluación 2026-25.pdf")).toBeInTheDocument();
  });

  it("shows empty state without history, saves recent searches, lets you re-run or clear them", async () => {
    const user = userEvent.setup();
    await authenticateWithPat(user);

    await user.click(screen.getByRole("link", { name: /buscar/i }));
    expect(screen.getByText("Sin búsquedas")).toBeInTheDocument();

    const searchInput = screen.getByRole("searchbox", { name: /búsqueda general/i });
    await user.type(searchInput, "Laboratorio Raft");
    expect((await screen.findAllByText("Laboratorio Raft")).length).toBeGreaterThan(0);

    await user.click(screen.getByRole("button", { name: /limpiar búsqueda/i }));
    expect(screen.getByText("Búsquedas recientes")).toBeInTheDocument();
    const chip = screen.getByRole("button", { name: "Laboratorio Raft" });
    expect(chip).toBeInTheDocument();

    await user.click(chip);
    expect(searchInput).toHaveValue("Laboratorio Raft");
    expect((await screen.findAllByText("Laboratorio Raft")).length).toBeGreaterThan(0);

    await user.click(screen.getByRole("button", { name: /limpiar búsqueda/i }));
    await user.click(screen.getByRole("button", { name: /limpiar todo/i }));
    expect(screen.queryByText("Búsquedas recientes")).not.toBeInTheDocument();
    expect(screen.getByText("Sin búsquedas")).toBeInTheDocument();
  });
});
