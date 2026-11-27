import { fixtureAssignmentsByCourse } from "@modulo7/shared/fixtures";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { App } from "../../App.tsx";
import {
  authenticateWithPat,
  blockAllCanvasNetworkRequests,
  getLinkOrButton,
  setNavigatorOnline,
} from "../../test/helpers.ts";
import { mswServer } from "../../test/msw.ts";

function installUpdatedCourse101AssignmentHandler(updatedAt: string) {
  const baseAssignments = fixtureAssignmentsByCourse[101] ?? [];
  const target = baseAssignments[0];
  if (!target) {
    throw Error("Expected fixture assignment 9001 for course 101");
  }

  mswServer.use(
    http.get("*/canvas/api/v1/courses/101/assignments", () =>
      HttpResponse.json([
        {
          ...target,
          due_at: "2026-12-09T03:59:00Z",
          points_possible: 120,
          description: "<p>Subir el documento SRS con anexos actualizados.</p>",
          updated_at: updatedAt,
        },
        ...baseAssignments.slice(1),
      ]),
    ),
  );
}

describe("local assignment diff detection in Activity Feed and Assignment Detail", () => {
  it("shows base-20 grades without emitting false assignment diff notifications on initial sync", async () => {
    const user = userEvent.setup();
    await authenticateWithPat(user);

    await user.click(screen.getByRole("link", { name: /novedades/i }));
    expect(await screen.findByText(/17\.50\s*\/\s*20/)).toBeInTheDocument();
    expect(
      screen.queryByText(/cambio.*tarea|actualización.*entrega|cambió/i),
    ).not.toBeInTheDocument();
  });

  it("detects due_at, points_possible, and description changes across syncs and publishes them in Feed de Novedades", async () => {
    const user = userEvent.setup();
    const firstRender = await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /novedades/i }));
    await screen.findByText(/17\.50\s*\/\s*20/);

    firstRender.unmount();
    installUpdatedCourse101AssignmentHandler("2026-11-27T10:00:00Z");

    render(<App />);
    await user.click(await screen.findByRole("link", { name: /novedades/i }));

    expect(await screen.findByText(/14\.58\s*\/\s*20/)).toBeInTheDocument();
    expect(await screen.findByText(/fecha límite/i)).toBeInTheDocument();
    expect(screen.getByText(/puntaje|puntos/i)).toBeInTheDocument();
    expect(screen.getByText(/instrucciones|descripción/i)).toBeInTheDocument();
    expect(screen.getAllByText("Entrega 1: Documento de Requisitos").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Ingeniería de Software II").length).toBeGreaterThan(0);
  });

  it("deduplicates repeated syncs with the same updated_at and preserves diff entries offline", async () => {
    const user = userEvent.setup();
    const firstRender = await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /novedades/i }));
    await screen.findByText(/17\.50\s*\/\s*20/);

    firstRender.unmount();
    installUpdatedCourse101AssignmentHandler("2026-11-27T10:00:00Z");

    const secondRender = render(<App />);
    await user.click(await screen.findByRole("link", { name: /novedades/i }));
    const initialMatches = await screen.findAllByText(/fecha límite/i);
    expect(initialMatches).toHaveLength(1);

    secondRender.unmount();
    const thirdRender = render(<App />);
    await user.click(await screen.findByRole("link", { name: /novedades/i }));
    expect(await screen.findAllByText(/fecha límite/i)).toHaveLength(1);

    thirdRender.unmount();
    setNavigatorOnline(false);
    blockAllCanvasNetworkRequests();

    render(<App />);
    await user.click(await screen.findByRole("link", { name: /novedades/i }));
    expect(await screen.findAllByText(/fecha límite/i)).toHaveLength(1);
    expect(screen.getByText(/puntaje|puntos/i)).toBeInTheDocument();
  });

  it("displays detected assignment change history on the assignment detail screen", async () => {
    const user = userEvent.setup();
    const firstRender = await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /novedades/i }));
    await screen.findByText(/17\.50\s*\/\s*20/);

    firstRender.unmount();
    installUpdatedCourse101AssignmentHandler("2026-11-27T10:00:00Z");

    render(<App />);
    await screen.findByText("Ingeniería de Software II");

    await user.click(getLinkOrButton(/Ingeniería de Software II/i));
    await user.click(await screen.findByRole("tab", { name: /módulos/i }));
    await user.click(
      await screen.findByRole("button", { name: /Unidad 1: Arquitectura y Requisitos/i }),
    );
    await user.click(getLinkOrButton(/Entrega 1: Documento de Requisitos/i));

    expect(await screen.findByText(/historial de cambios|cambios recientes/i)).toBeInTheDocument();
    expect(screen.getByText(/100\s*(?:->|→|a)\s*120|120/i)).toBeInTheDocument();
  });
});
