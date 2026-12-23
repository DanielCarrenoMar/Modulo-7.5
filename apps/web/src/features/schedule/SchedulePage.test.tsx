import type { ScheduleBlock, ScheduleImportMeta } from "@modulo7/shared";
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
});
