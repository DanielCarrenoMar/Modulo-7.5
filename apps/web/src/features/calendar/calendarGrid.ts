import {
  formatUtcMinus4DateInput,
  getUtcMinus4DateParts,
  type CalendarDeadlineEvent,
} from "@modulo7/shared";

export const CALENDAR_WEEKDAY_LABELS = [
  "DOM",
  "LUN",
  "MAR",
  "MIÉ",
  "JUE",
  "VIE",
  "SÁB",
] as const;

export const CALENDAR_MONTH_NAMES = [
  "Enero",
  "Febrero",
  "Marzo",
  "Abril",
  "Mayo",
  "Junio",
  "Julio",
  "Agosto",
  "Septiembre",
  "Octubre",
  "Noviembre",
  "Diciembre",
] as const;

const SPANISH_SHORT_WEEKDAYS = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"] as const;
const SPANISH_SHORT_MONTHS = [
  "ene",
  "feb",
  "mar",
  "abr",
  "may",
  "jun",
  "jul",
  "ago",
  "sep",
  "oct",
  "nov",
  "dic",
] as const;

export interface CalendarDayCell {
  dateKey: string;
  year: number;
  month: number;
  day: number;
  dayOfWeek: number;
  isCurrentMonth: boolean;
  isWeekend: boolean;
}

function padTwo(value: number): string {
  return String(value).padStart(2, "0");
}

export function formatDateKey(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${padTwo(month)}-${padTwo(day)}`;
}

export function parseDateKey(dateKey: string): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  return { year, month, day };
}

export function getTodayDateKey(nowMs: number): string {
  const { year, month, day } = getUtcMinus4DateParts(new Date(nowMs));
  return formatDateKey(year, month, day);
}

export function shiftMonth(
  year: number,
  month: number,
  deltaMonths: number,
): { year: number; month: number } {
  const date = new Date(Date.UTC(year, month - 1 + deltaMonths, 1));
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
  };
}

export function shiftDateKey(dateKey: string, deltaDays: number): string {
  const parts = parseDateKey(dateKey);
  if (!parts) {
    return dateKey;
  }
  const date = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + deltaDays));
  return formatDateKey(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

function makeDayCell(
  utcDate: Date,
  displayYear: number,
  displayMonth: number,
): CalendarDayCell {
  const year = utcDate.getUTCFullYear();
  const month = utcDate.getUTCMonth() + 1;
  const day = utcDate.getUTCDate();
  const dayOfWeek = utcDate.getUTCDay();
  return {
    dateKey: formatDateKey(year, month, day),
    year,
    month,
    day,
    dayOfWeek,
    isCurrentMonth: year === displayYear && month === displayMonth,
    isWeekend: dayOfWeek === 0 || dayOfWeek === 6,
  };
}

/**
 * Builds the full Sunday-to-Saturday month grid (5 or 6 week rows) for a 1-based month.
 */
export function buildMonthGrid(year: number, month: number): CalendarDayCell[][] {
  const firstOfMonth = new Date(Date.UTC(year, month - 1, 1));
  const lastOfMonth = new Date(Date.UTC(year, month, 0));
  const startOffset = firstOfMonth.getUTCDay();
  const totalDaysInMonth = lastOfMonth.getUTCDate();
  const totalCells = Math.ceil((startOffset + totalDaysInMonth) / 7) * 7;

  const rows: CalendarDayCell[][] = [];
  for (let cellIndex = 0; cellIndex < totalCells; cellIndex += 7) {
    const week: CalendarDayCell[] = [];
    for (let dayOffset = 0; dayOffset < 7; dayOffset += 1) {
      const utcDate = new Date(Date.UTC(year, month - 1, 1 - startOffset + cellIndex + dayOffset));
      week.push(makeDayCell(utcDate, year, month));
    }
    rows.push(week);
  }
  return rows;
}

/**
 * Builds a single Sunday-to-Saturday week row containing the given dateKey.
 */
export function buildWeekRowForDate(
  dateKey: string,
  displayYear: number,
  displayMonth: number,
): CalendarDayCell[] {
  const parts = parseDateKey(dateKey);
  if (!parts) {
    return buildMonthGrid(displayYear, displayMonth)[0] ?? [];
  }
  const targetUtc = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
  const startOfWeekDay = parts.day - targetUtc.getUTCDay();
  const week: CalendarDayCell[] = [];
  for (let offset = 0; offset < 7; offset += 1) {
    const utcDate = new Date(Date.UTC(parts.year, parts.month - 1, startOfWeekDay + offset));
    week.push(makeDayCell(utcDate, displayYear, displayMonth));
  }
  return week;
}

export function buildEventDateCounts(
  events: readonly CalendarDeadlineEvent[],
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const event of events) {
    const dateKey = formatUtcMinus4DateInput(event.dueAt);
    if (!dateKey) {
      continue;
    }
    counts.set(dateKey, (counts.get(dateKey) ?? 0) + 1);
  }
  return counts;
}

export function buildEventDateColors(
  events: readonly CalendarDeadlineEvent[],
): Map<string, string[]> {
  const colorsByDate = new Map<string, string[]>();
  for (const event of events) {
    const dateKey = formatUtcMinus4DateInput(event.dueAt);
    if (!dateKey) {
      continue;
    }
    const color = event.color ?? "var(--brand-primary)";
    const existing = colorsByDate.get(dateKey);
    if (existing) {
      existing.push(color);
    } else {
      colorsByDate.set(dateKey, [color]);
    }
  }
  return colorsByDate;
}

export function formatDayAriaLabel(cell: CalendarDayCell): string {
  const monthName = CALENDAR_MONTH_NAMES[cell.month - 1]?.toLowerCase() ?? "";
  return `${cell.day} de ${monthName} de ${cell.year}`;
}

export function formatSelectedDayHeading(dateKey: string, todayDateKey: string): string {
  if (dateKey === todayDateKey) {
    return "Hoy";
  }
  if (dateKey === shiftDateKey(todayDateKey, 1)) {
    return "Mañana";
  }
  if (dateKey === shiftDateKey(todayDateKey, -1)) {
    return "Ayer";
  }
  const parts = parseDateKey(dateKey);
  if (!parts) {
    return dateKey;
  }
  const utcDate = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
  const weekday = SPANISH_SHORT_WEEKDAYS[utcDate.getUTCDay()] ?? "";
  const month = SPANISH_SHORT_MONTHS[parts.month - 1] ?? "";
  return `${weekday} ${parts.day} ${month}`;
}

export function formatWeekHeading(
  weekRow: readonly CalendarDayCell[],
  todayDateKey: string,
): string {
  const firstDay = weekRow[0];
  const lastDay = weekRow[weekRow.length - 1];
  if (!firstDay || !lastDay) {
    return "Semana";
  }

  const todayWeek = buildWeekRowForDate(todayDateKey, firstDay.year, firstDay.month);
  const todayWeekStart = todayWeek[0]?.dateKey;
  if (todayWeekStart) {
    if (firstDay.dateKey === todayWeekStart) {
      return "Esta semana";
    }
    if (firstDay.dateKey === shiftDateKey(todayWeekStart, 7)) {
      return "Próxima semana";
    }
    if (firstDay.dateKey === shiftDateKey(todayWeekStart, -7)) {
      return "Semana pasada";
    }
  }

  const firstMonth = SPANISH_SHORT_MONTHS[firstDay.month - 1] ?? "";
  const lastMonth = SPANISH_SHORT_MONTHS[lastDay.month - 1] ?? "";
  if (firstDay.month === lastDay.month) {
    return `Semana ${firstDay.day}–${lastDay.day} ${firstMonth}`;
  }
  return `Semana ${firstDay.day} ${firstMonth}–${lastDay.day} ${lastMonth}`;
}
