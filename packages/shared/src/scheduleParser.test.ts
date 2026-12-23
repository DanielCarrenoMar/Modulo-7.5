import { describe, expect, it } from "vitest";
import { parseScheduleFromPdfPages } from "./scheduleParser.ts";
import type { SchedulePdfPageInput } from "./types/domain.ts";

function bannerHeader(y: number) {
  return [
    { str: "Título", x: 29.2, y, width: 20.4 },
    { str: "Detalles de curso", x: 191.3, y, width: 62.1 },
    { str: "Horas crédito", x: 258.6, y, width: 48.3 },
    { str: "NRC", x: 311.2, y, width: 16.2 },
    { str: "Horas de reunión", x: 334.4, y, width: 61.7 },
  ];
}

describe("parseScheduleFromPdfPages (Banner PDF)", () => {
  it("returns no_text error when PDF has no selectable text items", () => {
    const result = parseScheduleFromPdfPages([{ pageNumber: 1, items: [] }]);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("no_text");
    }
  });

  it("returns no_headers error when PDF lacks Banner column headers", () => {
    const result = parseScheduleFromPdfPages([
      {
        pageNumber: 1,
        items: [{ str: "Documento cualquiera sin horario", x: 10, y: 100, width: 100 }],
      },
    ]);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("no_headers");
    }
  });

  it("extracts NRC, course title, credits, room, professor, split time tokens, and cross-page continuations", () => {
    const pages: SchedulePdfPageInput[] = [
      {
        pageNumber: 1,
        items: [
          ...bannerHeader(595.5),

          // Course 1: 2 blocks, 5.0 credits
          { str: "Investigación de Operaciones.", x: 29.2, y: 583.5, width: 100.9 },
          { str: "INFO 02022 401", x: 191.3, y: 583.5, width: 55.5 },
          { str: "5.0", x: 258.6, y: 583.5, width: 10.4 },
          { str: "15600", x: 311.2, y: 583.5, width: 20.9 },
          { str: "13/09/2026 - 08/01/2027", x: 334.4, y: 583.5, width: 81.7 },
          { str: "Jueves", x: 334.4, y: 575.3, width: 23.8 },
          { str: "14", x: 334.4, y: 567.0, width: 8.3 },
          { str: ":", x: 342.7, y: 567.0, width: 2.1 },
          { str: "00", x: 344.8, y: 567.0, width: 8.3 },
          { str: "-", x: 355.2, y: 567.0, width: 2.5 },
          { str: "15", x: 359.8, y: 567.0, width: 8.3 },
          { str: ":", x: 368.1, y: 567.0, width: 2.1 },
          { str: "50", x: 370.2, y: 567.0, width: 8.3 },
          {
            str: "UCAB Guayana - Puerto Ordaz, Edif. Aulas - Guayana, AR-13",
            x: 334.4,
            y: 558.8,
            width: 206.4,
          },
          { str: "Medina Cuida, Luz", x: 334.4, y: 550.5, width: 62.5 },

          // Course 2: split across page 1 and page 2 (professor + 2nd block on page 2)
          { str: "Inteligencia de Negocios.", x: 29.2, y: 60.0, width: 83.8 },
          { str: "INFO 02024 401", x: 191.3, y: 60.0, width: 55.5 },
          { str: "3.0", x: 258.6, y: 60.0, width: 10.4 },
          { str: "17152", x: 311.2, y: 60.0, width: 20.9 },
          { str: "13/09/2026 - 08/01/2027", x: 334.4, y: 60.0, width: 81.7 },
          { str: "Martes", x: 334.4, y: 51.8, width: 22.9 },
          { str: "18", x: 334.4, y: 43.5, width: 8.3 },
          { str: ":", x: 342.7, y: 43.5, width: 2.1 },
          { str: "00", x: 344.8, y: 43.5, width: 8.3 },
          { str: "-", x: 355.2, y: 43.5, width: 2.5 },
          { str: "18", x: 359.8, y: 43.5, width: 8.3 },
          { str: ":", x: 368.1, y: 43.5, width: 2.1 },
          { str: "50", x: 370.2, y: 43.5, width: 8.3 },
          {
            str: "UCAB Guayana - Puerto Ordaz, Edif. Laboratorios - Guayana, LBDAT",
            x: 334.4,
            y: 35.3,
            width: 232.5,
          },
        ],
      },
      {
        pageNumber: 2,
        items: [
          ...bannerHeader(756.0),
          // Continuation of Martes block's professor
          { str: "Salazar Sánchez, Magby", x: 334.4, y: 745.5, width: 83.4 },
          // Second meeting block for 17152
          { str: "13/09/2026 - 08/01/2027", x: 334.4, y: 720.8, width: 81.7 },
          { str: "Lunes", x: 334.4, y: 712.5, width: 20.4 },
          { str: "18", x: 334.4, y: 704.3, width: 8.3 },
          { str: ":", x: 342.7, y: 704.3, width: 2.1 },
          { str: "00", x: 344.8, y: 704.3, width: 8.3 },
          { str: "-", x: 355.2, y: 704.3, width: 2.5 },
          { str: "19", x: 359.8, y: 704.3, width: 8.3 },
          { str: ":", x: 368.1, y: 704.3, width: 2.1 },
          { str: "50", x: 370.2, y: 704.3, width: 8.3 },
          {
            str: "UCAB Guayana - Puerto Ordaz, Edif. Laboratorios - Guayana, LBDAT",
            x: 334.4,
            y: 696.0,
            width: 232.5,
          },
          { str: "Salazar Sánchez, Magby", x: 334.4, y: 687.8, width: 83.4 },
          { str: "Total de horas", x: 31.5, y: 654.8, width: 56.5 },
        ],
      },
    ];

    const result = parseScheduleFromPdfPages(pages);
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }

    expect(result.stats).toEqual({
      pageCount: 2,
      totalBlocks: 3,
      uniqueNrcs: 2,
      totalCredits: 8,
    });

    expect(result.blocks[0]).toMatchObject({
      nrc: "17152",
      courseName: "Inteligencia de Negocios",
      professor: "Salazar Sánchez, Magby",
      dayOfWeek: 1,
      startTime: "18:00",
      endTime: "19:50",
      room: "LBDAT",
      credits: 3,
    });
    expect(result.blocks[1]).toMatchObject({
      nrc: "17152",
      courseName: "Inteligencia de Negocios",
      professor: "Salazar Sánchez, Magby",
      dayOfWeek: 2,
      startTime: "18:00",
      endTime: "18:50",
      room: "LBDAT",
      credits: 3,
    });
    expect(result.blocks[2]).toMatchObject({
      nrc: "15600",
      courseName: "Investigación de Operaciones",
      professor: "Medina Cuida, Luz",
      dayOfWeek: 4,
      startTime: "14:00",
      endTime: "15:50",
      room: "AR-13",
      credits: 5,
    });
  });

  it("normalizes placeholder professor and room values to null", () => {
    const result = parseScheduleFromPdfPages([
      {
        pageNumber: 1,
        items: [
          ...bannerHeader(600),
          { str: "Inglés.", x: 29.2, y: 580, width: 22 },
          { str: "INFO 02030 402", x: 191.3, y: 580, width: 55.5 },
          { str: "3.0", x: 258.6, y: 580, width: 10.4 },
          { str: "17076", x: 311.2, y: 580, width: 20.9 },
          { str: "13/09/2026 - 08/01/2027", x: 334.4, y: 580, width: 81.7 },
          { str: "Miércoles", x: 334.4, y: 571, width: 32.1 },
          { str: "13:00 - 15:50", x: 334.4, y: 562, width: 50 },
          {
            str: "UCAB Guayana - Puerto Ordaz, Edif. Aulas - Guayana, P/A",
            x: 334.4,
            y: 553,
            width: 180,
          },
          { str: "Por Asignar", x: 334.4, y: 544, width: 45 },
        ],
      },
    ]);

    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.blocks[0]).toMatchObject({
      nrc: "17076",
      courseName: "Inglés",
      credits: 3,
      room: null,
      professor: null,
    });
  });
});
