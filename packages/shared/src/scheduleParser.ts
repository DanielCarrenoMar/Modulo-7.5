import type {
  ScheduleBlock,
  ScheduleDayOfWeek,
  SchedulePdfPageInput,
  SchedulePdfTextItem,
} from "./types/domain.ts";

export interface ScheduleParseStats {
  pageCount: number;
  totalBlocks: number;
  uniqueNrcs: number;
  totalCredits: number;
}

export type ScheduleParseResult =
  | {
      ok: true;
      blocks: ScheduleBlock[];
      warnings: string[];
      stats: ScheduleParseStats;
    }
  | {
      ok: false;
      code: "no_text" | "no_headers" | "no_blocks";
      error: string;
    };

const DAY_NAME_TO_DOW: Readonly<Record<string, ScheduleDayOfWeek>> = {
  LUNES: 1,
  MARTES: 2,
  MIERCOLES: 3,
  JUEVES: 4,
  VIERNES: 5,
  SABADO: 6,
  DOMINGO: 7,
};

export const SCHEDULE_DAY_LABELS: Readonly<Record<ScheduleDayOfWeek, string>> = {
  1: "LUNES",
  2: "MARTES",
  3: "MIÉRCOLES",
  4: "JUEVES",
  5: "VIERNES",
  6: "SÁBADO",
  7: "DOMINGO",
};

const DATE_RANGE_REGEX = /^\d{1,2}\/\d{1,2}\/\d{4}\s*-\s*\d{1,2}\/\d{1,2}\/\d{4}$/;
const TIME_RANGE_REGEX = /^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})$/;
const NRC_REGEX = /^\d{4,6}$/;
const CREDITS_REGEX = /^\d+(?:[.,]\d+)?$/;
const PLACEHOLDER_REGEX =
  /^(?:por\s+asignar|p\s*\/\s*a|s\s*\/\s*a|n\s*\/\s*a|sin\s+asignar|tbd|---|\?+|-+)$/i;

function normalizeText(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, " ");
}

function normalizeOptionalText(raw: string | null | undefined): string | null {
  if (!raw) {
    return null;
  }
  const cleaned = raw.replace(/\s+/g, " ").trim();
  if (!cleaned || PLACEHOLDER_REGEX.test(cleaned)) {
    return null;
  }
  return cleaned;
}

function cleanCourseTitle(raw: string): string {
  return raw
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\.+$/, "")
    .trim();
}

function parseCredits(raw: string): number | null {
  const cleaned = raw.trim().replace(",", ".");
  if (!CREDITS_REGEX.test(cleaned)) {
    return null;
  }
  const value = Number.parseFloat(cleaned);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

function extractRoomFromLocation(raw: string): string | null {
  const cleaned = raw.replace(/\s+/g, " ").trim();
  if (!cleaned) {
    return null;
  }
  const parts = cleaned
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  const candidate = parts.length > 0 ? parts[parts.length - 1]! : cleaned;
  return normalizeOptionalText(candidate);
}

function formatMinutesAsHHMM(totalMinutes: number): string {
  const hh = Math.floor(totalMinutes / 60)
    .toString()
    .padStart(2, "0");
  const mm = (totalMinutes % 60).toString().padStart(2, "0");
  return `${hh}:${mm}`;
}

interface ParsedBannerColumns {
  headerY: number;
  titleMinX: number;
  detailsMinX: number;
  creditsMinX: number;
  nrcMinX: number;
  meetingMinX: number;
}

function groupItemsByRow(
  items: readonly SchedulePdfTextItem[],
  tolerance = 2.5,
): Array<{ y: number; items: SchedulePdfTextItem[] }> {
  const sorted = [...items]
    .filter((item) => item.str.trim().length > 0)
    .sort((a, b) => b.y - a.y || a.x - b.x);

  const rows: Array<{ y: number; items: SchedulePdfTextItem[] }> = [];
  for (const item of sorted) {
    const last = rows[rows.length - 1];
    if (last && Math.abs(last.y - item.y) <= tolerance) {
      last.items.push(item);
      last.y = last.items.reduce((acc, entry) => acc + entry.y, 0) / last.items.length;
    } else {
      rows.push({ y: item.y, items: [item] });
    }
  }
  for (const row of rows) {
    row.items.sort((a, b) => a.x - b.x);
  }
  return rows;
}

function joinRowText(items: readonly SchedulePdfTextItem[]): string {
  if (items.length === 0) {
    return "";
  }
  let result = items[0]!.str;
  for (let i = 1; i < items.length; i += 1) {
    const prev = items[i - 1]!;
    const curr = items[i]!;
    const gap = curr.x - (prev.x + Math.max(0, prev.width));
    result += gap > 1.2 ? ` ${curr.str}` : curr.str;
  }
  return result.replace(/\s+/g, " ").trim();
}

function detectBannerHeader(
  rows: readonly { y: number; items: SchedulePdfTextItem[] }[],
): ParsedBannerColumns | null {
  for (const row of rows) {
    let titleX: number | null = null;
    let detailsX: number | null = null;
    let creditsX: number | null = null;
    let nrcX: number | null = null;
    let meetingX: number | null = null;

    for (const item of row.items) {
      const token = normalizeText(item.str);
      if (token === "TITULO") {
        titleX = item.x;
      } else if (token.includes("DETALLES")) {
        detailsX = item.x;
      } else if (token.includes("CREDITO")) {
        creditsX = item.x;
      } else if (token === "NRC") {
        nrcX = item.x;
      } else if (token.includes("REUNION") || token.includes("HORAS DE")) {
        meetingX = item.x;
      }
    }

    if (nrcX !== null && meetingX !== null && creditsX !== null && titleX !== null) {
      return {
        headerY: row.y,
        titleMinX: titleX - 4,
        detailsMinX: detailsX !== null ? detailsX - 4 : creditsX - 60,
        creditsMinX: creditsX - 4,
        nrcMinX: nrcX - 4,
        meetingMinX: meetingX - 4,
      };
    }
  }
  return null;
}

function isPrintChromeLine(text: string): boolean {
  const lower = text.toLowerCase();
  if (lower.startsWith("http://") || lower.startsWith("https://")) {
    return true;
  }
  if (/^\d{1,2}\/\d{1,2}\/\d{2,4},\s*\d{1,2}:\d{2}$/.test(text.trim())) {
    return true;
  }
  if (/^\d+\/\d+$/.test(text.trim())) {
    return true;
  }
  return lower === "banner";
}

interface ActiveBannerCourse {
  nrc: string;
  courseName: string;
  credits: number | null;
}

interface PendingMeetingBlock {
  course: ActiveBannerCourse;
  dayOfWeek: ScheduleDayOfWeek | null;
  startMinutes: number | null;
  endMinutes: number | null;
  room: string | null;
  professor: string | null;
  hasDateRange: boolean;
}

/**
 * Pure positional parser for Banner University schedule PDFs
 * (https://secretariaweb.ucab.edu.ve/StudentRegistrationSsb/ssb/classRegistration/print).
 *
 * Extracts: NRC, course title, credit hours (`credits`), weekday, start/end time,
 * room (trailing segment of the campus location line), and professor.
 * Handles multi-page table continuations and missing/placeholder room or professor fields.
 */
export function parseScheduleFromPdfPages(
  pages: readonly SchedulePdfPageInput[],
): ScheduleParseResult {
  let totalTextItems = 0;
  let detectedAnyHeader = false;
  let stoppedAtSummary = false;

  const warnings: string[] = [];
  const completedMeetings: PendingMeetingBlock[] = [];
  let activeCourse: ActiveBannerCourse | null = null;
  let activeMeeting: PendingMeetingBlock | null = null;
  let lastCompletedMeeting: PendingMeetingBlock | null = null;

  const flushActiveMeeting = () => {
    if (!activeMeeting) {
      return;
    }
    if (
      activeMeeting.dayOfWeek !== null &&
      activeMeeting.startMinutes !== null &&
      activeMeeting.endMinutes !== null &&
      activeMeeting.endMinutes > activeMeeting.startMinutes
    ) {
      completedMeetings.push(activeMeeting);
      lastCompletedMeeting = activeMeeting;
    }
    activeMeeting = null;
  };

  for (const page of pages) {
    if (stoppedAtSummary) {
      break;
    }
    const cleanItems = page.items.filter((item) => item.str.trim().length > 0);
    totalTextItems += cleanItems.length;
    if (cleanItems.length === 0) {
      continue;
    }

    const rows = groupItemsByRow(cleanItems, 2.5);
    const cols = detectBannerHeader(rows);
    if (!cols) {
      continue;
    }
    detectedAnyHeader = true;

    for (const row of rows) {
      // Only inspect rows strictly below the table header.
      if (row.y >= cols.headerY - 1) {
        continue;
      }

      const fullRowText = joinRowText(row.items);
      if (!fullRowText || isPrintChromeLine(fullRowText)) {
        continue;
      }

      const normalizedRow = normalizeText(fullRowText);
      if (
        normalizedRow.startsWith("TOTAL DE HORAS") ||
        normalizedRow.includes("VISTA GENERAL DE SU HORARIO")
      ) {
        flushActiveMeeting();
        stoppedAtSummary = true;
        break;
      }

      const titleItems: SchedulePdfTextItem[] = [];
      const creditsItems: SchedulePdfTextItem[] = [];
      const nrcItems: SchedulePdfTextItem[] = [];
      const meetingItems: SchedulePdfTextItem[] = [];

      for (const item of row.items) {
        if (item.x >= cols.meetingMinX) {
          meetingItems.push(item);
        } else if (item.x >= cols.nrcMinX) {
          nrcItems.push(item);
        } else if (item.x >= cols.creditsMinX) {
          creditsItems.push(item);
        } else if (item.x >= cols.titleMinX && item.x < cols.detailsMinX) {
          titleItems.push(item);
        }
      }

      const nrcText = joinRowText(nrcItems);
      const titleText = cleanCourseTitle(joinRowText(titleItems));
      const creditsText = joinRowText(creditsItems);
      const meetingText = joinRowText(meetingItems);

      // New course row when NRC column contains a valid NRC.
      if (NRC_REGEX.test(nrcText)) {
        flushActiveMeeting();
        activeCourse = {
          nrc: nrcText,
          courseName: titleText || `Curso ${nrcText}`,
          credits: parseCredits(creditsText),
        };
        lastCompletedMeeting = null;
      } else if (activeCourse && titleText && !meetingText && !creditsText) {
        // Continuation line for a wrapped course title.
        activeCourse.courseName = cleanCourseTitle(`${activeCourse.courseName} ${titleText}`);
      }

      if (!activeCourse || !meetingText) {
        continue;
      }

      // 1. Date range line marks the start of a new meeting block.
      if (DATE_RANGE_REGEX.test(meetingText)) {
        flushActiveMeeting();
        activeMeeting = {
          course: activeCourse,
          dayOfWeek: null,
          startMinutes: null,
          endMinutes: null,
          room: null,
          professor: null,
          hasDateRange: true,
        };
        continue;
      }

      // 2. Weekday line.
      const normalizedMeeting = normalizeText(meetingText);
      const dow = DAY_NAME_TO_DOW[normalizedMeeting];
      if (dow) {
        if (!activeMeeting || activeMeeting.dayOfWeek !== null) {
          flushActiveMeeting();
          activeMeeting = {
            course: activeCourse,
            dayOfWeek: dow,
            startMinutes: null,
            endMinutes: null,
            room: null,
            professor: null,
            hasDateRange: false,
          };
        } else {
          activeMeeting.dayOfWeek = dow;
        }
        continue;
      }

      // 3. Time range line (e.g. "14:00 - 15:50").
      const timeMatch = meetingText.match(TIME_RANGE_REGEX);
      if (timeMatch) {
        const startH = Number.parseInt(timeMatch[1]!, 10);
        const startM = Number.parseInt(timeMatch[2]!, 10);
        const endH = Number.parseInt(timeMatch[3]!, 10);
        const endM = Number.parseInt(timeMatch[4]!, 10);
        if (
          startH >= 0 &&
          startH <= 23 &&
          endH >= 0 &&
          endH <= 23 &&
          startM >= 0 &&
          startM <= 59 &&
          endM >= 0 &&
          endM <= 59
        ) {
          if (!activeMeeting) {
            activeMeeting = {
              course: activeCourse,
              dayOfWeek: null,
              startMinutes: startH * 60 + startM,
              endMinutes: endH * 60 + endM,
              room: null,
              professor: null,
              hasDateRange: false,
            };
          } else {
            activeMeeting.startMinutes = startH * 60 + startM;
            activeMeeting.endMinutes = endH * 60 + endM;
          }
        }
        continue;
      }

      // 4. Location line (contains comma or campus/building cues) -> room is after last comma.
      const targetMeeting = activeMeeting ?? lastCompletedMeeting;
      if (
        targetMeeting &&
        targetMeeting.startMinutes !== null &&
        targetMeeting.room === null &&
        (meetingText.includes(",") && /\b(?:edif|ucab|sede|campus|aula|lab)/i.test(meetingText))
      ) {
        targetMeeting.room = extractRoomFromLocation(meetingText);
        continue;
      }

      // 5. Professor line (may appear after the location line, including wrapped onto next page).
      if (targetMeeting && targetMeeting.startMinutes !== null && targetMeeting.professor === null) {
        const normalizedProfessor = normalizeOptionalText(meetingText);
        targetMeeting.professor = normalizedProfessor;
        if (activeMeeting) {
          flushActiveMeeting();
        }
      }
    }
  }

  flushActiveMeeting();

  if (totalTextItems === 0) {
    return {
      ok: false,
      code: "no_text",
      error:
        "El PDF no contiene texto seleccionable. Asegúrate de subir el PDF descargado directamente desde Banner.",
    };
  }

  if (!detectedAnyHeader) {
    return {
      ok: false,
      code: "no_headers",
      error:
        "No se encontraron las columnas de Banner esperadas (Título, Horas crédito, NRC, Horas de reunión). Verifica que el archivo sea el horario exportado desde Banner.",
    };
  }

  const blockMap = new Map<string, ScheduleBlock>();
  const creditsByNrc = new Map<string, number>();

  for (const meeting of completedMeetings) {
    if (
      meeting.dayOfWeek === null ||
      meeting.startMinutes === null ||
      meeting.endMinutes === null
    ) {
      continue;
    }
    const id = `${meeting.course.nrc}-${meeting.dayOfWeek}-${meeting.startMinutes}-${meeting.endMinutes}`;
    if (!blockMap.has(id)) {
      if (typeof meeting.course.credits === "number") {
        creditsByNrc.set(meeting.course.nrc, meeting.course.credits);
      }
      blockMap.set(id, {
        id,
        nrc: meeting.course.nrc,
        courseName: meeting.course.courseName,
        professor: meeting.professor,
        dayOfWeek: meeting.dayOfWeek,
        startTime: formatMinutesAsHHMM(meeting.startMinutes),
        endTime: formatMinutesAsHHMM(meeting.endMinutes),
        startMinutes: meeting.startMinutes,
        endMinutes: meeting.endMinutes,
        room: meeting.room,
        credits: meeting.course.credits,
      });
    }
  }

  const blocks = Array.from(blockMap.values()).sort(
    (a, b) =>
      a.dayOfWeek - b.dayOfWeek ||
      a.startMinutes - b.startMinutes ||
      a.courseName.localeCompare(b.courseName, "es"),
  );

  if (blocks.length === 0) {
    return {
      ok: false,
      code: "no_blocks",
      error:
        "No se encontraron bloques de clase válidos en el PDF de Banner. Verifica que incluya materias inscritas con día y hora.",
    };
  }

  let totalCredits = 0;
  for (const credits of creditsByNrc.values()) {
    totalCredits += credits;
  }

  return {
    ok: true,
    blocks,
    warnings,
    stats: {
      pageCount: pages.length,
      totalBlocks: blocks.length,
      uniqueNrcs: new Set(blocks.map((block) => block.nrc)).size,
      totalCredits,
    },
  };
}
