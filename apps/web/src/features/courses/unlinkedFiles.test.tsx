import { fixtureFilesByCourse } from "@modulo7/shared/fixtures";
import { render, screen, within } from "@testing-library/react";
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

async function openCourse101ModulesTab(user: ReturnType<typeof userEvent.setup>) {
  await user.click(getLinkOrButton(/Ingeniería de Software II/i));
  await user.click(await screen.findByRole("tab", { name: /módulos/i }));
  await screen.findByText("Unidad 1: Arquitectura y Requisitos");
}

describe("unlinked course files ('Otros archivos del curso') and 403 graceful degradation", () => {
  it("groups files not referenced in modules under 'Otros archivos del curso' without duplicating linked module files", async () => {
    const user = userEvent.setup();
    await authenticateWithPat(user);
    await openCourse101ModulesTab(user);

    const sectionHeading = await screen.findByRole("heading", {
      name: /Otros archivos del curso/i,
    });
    let sectionContainer: HTMLElement | null = sectionHeading;
    while (
      sectionContainer &&
      sectionContainer !== document.body &&
      sectionContainer.tagName !== "SECTION" &&
      sectionContainer.tagName !== "ARTICLE" &&
      !sectionContainer.className.includes("rounded-2xl")
    ) {
      sectionContainer = sectionContainer.parentElement;
    }
    const targetContainer = sectionContainer ?? document.body;

    expect(
      await within(targetContainer).findByText("Plan de Evaluación 2026-25.pdf"),
    ).toBeInTheDocument();
    expect(
      within(targetContainer).queryByText("Guía de Arquitectura Limpia.pdf"),
    ).not.toBeInTheDocument();
  });

  it("omits 'Otros archivos del curso' when every course file is already referenced in modules", async () => {
    const user = userEvent.setup();
    const linkedOnly = (fixtureFilesByCourse[101] ?? []).filter((file) => file.id === 8001);
    mswServer.use(
      http.get("*/canvas/api/v1/courses/101/files", () => HttpResponse.json(linkedOnly)),
    );

    await authenticateWithPat(user);
    await openCourse101ModulesTab(user);

    expect(
      screen.queryByRole("heading", { name: /Otros archivos del curso/i }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("Unidad 1: Arquitectura y Requisitos")).toBeInTheDocument();
  });

  it("degrades gracefully on 403 Forbidden by showing a discreet notice and keeping module navigation intact", async () => {
    const user = userEvent.setup();
    mswServer.use(
      http.get("*/canvas/api/v1/courses/101/files", () =>
        HttpResponse.json({ errors: [{ message: "unauthorized" }] }, { status: 403 }),
      ),
    );

    await authenticateWithPat(user);
    await openCourse101ModulesTab(user);

    expect(
      await screen.findByText(/archivos.*restringid|no disponibles|permisos|ocult/i),
    ).toBeInTheDocument();
    expect(screen.queryByText("Plan de Evaluación 2026-25.pdf")).not.toBeInTheDocument();

    const moduleToggle = screen.getByRole("button", {
      name: /Unidad 1: Arquitectura y Requisitos/i,
    });
    await user.click(moduleToggle);
    expect(await screen.findByText("Introducción a la unidad")).toBeInTheDocument();

    const linkedFileTitle = await screen.findByText("Guía de Arquitectura Limpia.pdf");
    const linkedFileLink = linkedFileTitle.closest("a");
    expect(linkedFileLink).not.toBeNull();
    expect(linkedFileLink?.querySelector('[data-testid="module-item-icon-File"]')).toHaveAttribute(
      "data-file-kind",
      "pdf",
    );
  });

  it("continues showing cached 'Otros archivos del curso' when offline", async () => {
    const user = userEvent.setup();
    const firstRender = await authenticateWithPat(user);
    await openCourse101ModulesTab(user);
    await screen.findByText("Plan de Evaluación 2026-25.pdf");

    firstRender.unmount();
    setNavigatorOnline(false);
    blockAllCanvasNetworkRequests();

    render(<App />);
    await screen.findByText("Ingeniería de Software II");
    await openCourse101ModulesTab(user);

    expect(
      await screen.findByRole("heading", { name: /Otros archivos del curso/i }),
    ).toBeInTheDocument();
    expect(await screen.findByText("Plan de Evaluación 2026-25.pdf")).toBeInTheDocument();
  });
});
