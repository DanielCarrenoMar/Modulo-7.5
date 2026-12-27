import {
  SCHEDULE_TUTORIAL_YOUTUBE_URL,
  type ScheduleBlock,
  type ScheduleImportMeta,
} from "@modulo7/shared";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { authenticateWithPat } from "../../test/helpers.ts";
import { localScheduleRepository } from "./scheduleRepository.ts";

const TEST_META: ScheduleImportMeta = {
  fileName: "Horario completo 202715.pdf",
  importedAt: "2026-12-22T12:00:00.000Z",
  totalBlocks: 2,
  uniqueNrcs: 2,
  pageCount: 4,
};

const TEST_BLOCKS: ScheduleBlock[] = [
  {
    id: "101-1-480-590",
    nrc: "101",
    courseName: "Ingeniería de Software II",
    professor: "Lárez Mata, Jesús",
    dayOfWeek: 1,
    startTime: "08:00",
    endTime: "09:50",
    startMinutes: 480,
    endMinutes: 590,
    room: "LBDAT",
  },
  {
    id: "102-1-600-710",
    nrc: "102",
    courseName: "Sistemas Distribuidos",
    professor: null,
    dayOfWeek: 1,
    startTime: "10:00",
    endTime: "11:50",
    startMinutes: 600,
    endMinutes: 710,
    room: null,
  },
];

describe("SchedulePage", () => {
  it("shows empty upload state when no schedule is stored locally", async () => {
    const user = userEvent.setup();
    await authenticateWithPat(user);

    await user.click(screen.getByRole("link", { name: /^horario$/i }));
    expect(screen.getByRole("heading", { level: 1, name: "Horario" })).toBeInTheDocument();
    expect(await screen.findByText(/sube tu horario en pdf/i)).toBeInTheDocument();
    const tutorialLink = screen.getByRole("link", { name: /ver tutorial en youtube/i });
    expect(tutorialLink).toHaveAttribute("href", SCHEDULE_TUTORIAL_YOUTUBE_URL);
    expect(tutorialLink).toHaveAttribute("target", "_blank");
    expect(tutorialLink).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("renders weekly schedule grid and highlights the active class based on current device time", async () => {
    await localScheduleRepository.save(TEST_BLOCKS, TEST_META);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    // Monday 2026-12-21 at 08:30 local time
    vi.setSystemTime(new Date(2026, 11, 21, 8, 30, 0));
    try {
      const user = userEvent.setup();
      await authenticateWithPat(user);

      await user.click(screen.getByRole("link", { name: /^horario$/i }));
      expect(await screen.findByTestId("schedule-block-101-1-480-590")).toBeInTheDocument();

      const firstBlock = screen.getByTestId("schedule-block-101-1-480-590");
      expect(firstBlock).toHaveAttribute("data-current-class", "true");
      expect(firstBlock).toHaveTextContent("( LBDAT )");
      expect(firstBlock).toHaveTextContent("Lárez Mata, Jesús");
      expect(firstBlock).toHaveTextContent("En curso");

      const secondBlock = screen.getByTestId("schedule-block-102-1-600-710");
      expect(secondBlock).toHaveAttribute("data-current-class", "false");
      expect(secondBlock).toHaveTextContent("( Por asignar )");
      expect(secondBlock).toHaveTextContent("Por asignar");

      // Advance clock to 10:15 -> highlight should move to the second block
      vi.setSystemTime(new Date(2026, 11, 21, 10, 15, 0));
      vi.advanceTimersByTime(31_000);

      await waitFor(() => {
        expect(screen.getByTestId("schedule-block-101-1-480-590")).toHaveAttribute(
          "data-current-class",
          "false",
        );
        expect(screen.getByTestId("schedule-block-102-1-600-710")).toHaveAttribute(
          "data-current-class",
          "true",
        );
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("creates and deletes a custom free block and applies visual customization and field visibility", async () => {
    await localScheduleRepository.save(TEST_BLOCKS, TEST_META);
    const user = userEvent.setup();
    await authenticateWithPat(user);

    await user.click(screen.getByRole("link", { name: /^horario$/i }));
    expect(await screen.findByTestId("schedule-block-101-1-480-590")).toBeInTheDocument();

    // Enter interactive block creation mode and pick start/end slots on the grid
    await user.click(screen.getByRole("button", { name: /crear bloque/i }));
    expect(screen.getByTestId("schedule-create-block-banner")).toBeInTheDocument();
    await user.click(screen.getByTestId("schedule-slot-2-14"));
    await user.click(screen.getByTestId("schedule-slot-2-15"));

    // Modal opens prefilled with selected day & time range
    expect(screen.getByLabelText(/inicio/i)).toHaveValue("14:00");
    expect(screen.getByLabelText(/fin/i)).toHaveValue("16:00");
    expect(screen.getByRole("button", { name: /color personalizado/i })).toBeInTheDocument();

    await user.type(screen.getByLabelText(/título \*/i), "Tutorías");
    await user.type(screen.getByLabelText(/lugar/i), "A2-301");
    await user.type(screen.getByLabelText(/profesor/i), "Prof. Pérez");
    await user.click(screen.getByRole("button", { name: /agregar bloque/i }));

    expect(await screen.findByText("Tutorías")).toBeInTheDocument();
    expect(screen.getByText("( A2-301 )")).toBeInTheDocument();
    expect(screen.getByText("Prof. Pérez")).toBeInTheDocument();

    // Open customization panel (non-blocking dock/sidebar), switch categories, select visual options, and hide professor + NRC
    await user.click(screen.getByRole("button", { name: /personalizar/i }));
    expect(screen.getByTestId("schedule-customization-panel")).toBeInTheDocument();

    // Default active category is Bloques
    await user.click(screen.getByRole("button", { name: /^sólido$/i }));

    // Switch to Fondo category
    await user.click(screen.getByRole("tab", { name: /^fondo$/i }));
    await user.click(screen.getByRole("button", { name: /^temático$/i }));

    // Switch to Decoración category
    await user.click(screen.getByRole("tab", { name: /^decoración$/i }));
    await user.click(screen.getByRole("button", { name: /^estrellas$/i }));

    // Switch to Datos category and hide professor + NRC
    await user.click(screen.getByRole("tab", { name: /^datos$/i }));
    await user.click(screen.getByRole("checkbox", { name: /^profesor$/i }));
    await user.click(screen.getByRole("checkbox", { name: /^nrc$/i }));

    // Grid updates live while panel is still open
    const grid = screen.getByTestId("weekly-schedule-grid");
    expect(grid).toHaveAttribute("data-canvas-theme", "dark_themed");
    expect(grid).toHaveAttribute("data-block-style", "solid");
    expect(grid).toHaveAttribute("data-decoration-preset", "stars");

    await user.click(screen.getByRole("button", { name: /cerrar personalización/i }));
    expect(screen.queryByTestId("schedule-customization-panel")).not.toBeInTheDocument();

    const firstBlock = screen.getByTestId("schedule-block-101-1-480-590");
    // Title always remains visible
    expect(firstBlock).toHaveTextContent("Ingeniería de Software II");
    expect(firstBlock).not.toHaveTextContent("Lárez Mata, Jesús");
    expect(firstBlock).not.toHaveTextContent("101");

    // Click custom block to edit & delete
    await user.click(screen.getByRole("button", { name: /tutorías/i }));
    await user.click(screen.getByRole("button", { name: /eliminar/i }));

    await waitFor(() => {
      expect(screen.queryByText("Tutorías")).not.toBeInTheDocument();
    });
  });
});
