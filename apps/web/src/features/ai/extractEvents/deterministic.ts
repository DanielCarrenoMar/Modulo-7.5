import { getUtcMinus4DateParts, type ExtractedEvaluation } from "@modulo7/shared";
import { sanitizeEvaluationTitle } from "./parser.ts";

export interface DeterministicSourceDocument {
  id: string;
  title: string;
  content: string;
}

export interface DeterministicEvaluation extends ExtractedEvaluation {
  week?: number;
  hasWeekOnlyDescription: boolean;
  weekTopics?: string;
}

export interface DeterministicExtractionOptions {
  courseName?: string;
  referenceDate?: Date;
  minDate?: Date;
}

const SPANISH_ABBREV_MONTHS: Readonly<Record<string, number>> = {
  ene: 1,
  enero: 1,
  feb: 2,
  febrero: 2,
  mar: 3,
  marzo: 3,
  abr: 4,
  abril: 4,
  may: 5,
  mayo: 5,
  jun: 6,
  junio: 6,
  jul: 7,
  julio: 7,
  ago: 8,
  agosto: 8,
  sep: 9,
  sept: 9,
  septiembre: 9,
  setiembre: 9,
  oct: 10,
  octubre: 10,
  nov: 11,
  noviembre: 11,
  dic: 12,
  diciembre: 12,
};

const CUMULATIVE_TITLE_PATTERN = /\b(?:examen|parcial|prueba|evaluaci[oó]n\s+escrita)\b/i;

const GENERIC_WEEK_LABELS = new Set([
  "elementos de la sesion",
  "elementos de la semana",
  "semana",
  "sin actividad",
  "sin evaluacion",
]);

function normalizeForMatch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function isValidIsoDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31 || year < 2000 || year > 2100) {
    return false;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function toIsoDate(year: number, month: number, day: number): string | null {
  if (!isValidIsoDate(year, month, day)) {
    return null;
  }
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function parseDmyToIso(raw: string): string | null {
  const match = /^(\d{1,2})\s*[/-]\s*(\d{1,2})\s*[/-]\s*(\d{2}|\d{4})$/.exec(raw.trim());
  if (!match) {
    return null;
  }
  const day = Number(match[1]);
  const month = Number(match[2]);
  const rawYear = match[3]!;
  const year = rawYear.length === 2 ? 2000 + Number(rawYear) : Number(rawYear);
  return toIsoDate(year, month, day);
}

function parseWeight(raw: string): number | null {
  const value = Number(raw.replace(",", ".").trim());
  if (!Number.isFinite(value) || value <= 0 || value > 100) {
    return null;
  }
  return value;
}

function toDateKeyFromIso(iso: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!match) {
    return 0;
  }
  return Number(match[1]) * 10000 + Number(match[2]) * 100 + Number(match[3]);
}

function normalizePdfArtifacts(value: string): string {
  return value
    .replace(/\b([A-Za-zÁÉÍÓÚáéíóúÑñ]{2,})\s+(ón|ía|ías|ís|ística|ísticas|ístico|ísticos|áctica|ácticas|áctico|ácticos|álisis)\b/g, "$1$2")
    .replace(/\b([Ee])\s*-\s*(mail)\b/g, "$1-$2")
    .replace(/\b(\d+)\s*-\s*(Part)\b/g, "$1-$2");
}

function collapseWhitespace(value: string): string {
  return normalizePdfArtifacts(value.replace(/\s+/g, " ").trim());
}

function isTableHeaderNoise(value: string): boolean {
  const normalized = normalizeForMatch(value)
    .replace(/[^a-z\s:]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!normalized) {
    return true;
  }
  if (/^(?:sin evaluacion|sin actividad|no registra|otras)$/.test(normalized)) {
    return true;
  }
  const withoutHeaders = normalized
    .replace(/\b(?:actividades del docente|actividades del estudiante|estrategias de formacion|estrategias de evaluacion|ponderacion|instrumentos|tecnicas y actividades|ti:? presencial|plan de clases)\b/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return withoutHeaders.length === 0;
}

function normalizePlanText(raw: string): string {
  return raw
    .replace(/\r\n/g, "\n")
    .replace(/<!--\s*page:\s*\d+\s*-->/gi, "")
    .replace(/^[ \t]*P[aá]gina\s+\d+\s+de\s+\d+[ \t]*$/gim, "")
    .replace(/^[ \t]*PLAN DE CLASES[ \t]*$/gim, "")
    .replace(
      /FECHA DE LA [UÚ]LTIMA ACTUALIZACI[OÓ]N[^\n]*\n?(?:[ \t]*\d{2}[/-]\d{2}[/-]\d{4}[ \t]*)?/gi,
      "",
    );
}

function buildWeekTopicsContext(
  weekTopicsByWeek: ReadonlyMap<number, string>,
  currentWeek: number,
  previousEvaluatedWeek: number | undefined,
  title: string,
): string | undefined {
  const shouldAccumulate = CUMULATIVE_TITLE_PATTERN.test(title);
  if (!shouldAccumulate) {
    return weekTopicsByWeek.get(currentWeek);
  }

  const startWeek = previousEvaluatedWeek !== undefined ? previousEvaluatedWeek + 1 : 1;
  const parts: string[] = [];
  for (let week = startWeek; week <= currentWeek; week += 1) {
    const topic = weekTopicsByWeek.get(week);
    if (topic) {
      parts.push(`Semana ${week}: ${topic}`);
    }
  }

  if (parts.length > 0) {
    return parts.join(" | ");
  }
  return weekTopicsByWeek.get(currentWeek);
}

function extractFormatAWeekTopics(text: string): Map<number, string> {
  const map = new Map<number, string>();
  const lowerIdx = text.search(/SEMANA\s*\/\s*COMPETENCIAS/i);
  if (lowerIdx === -1) {
    return map;
  }

  let section = text.slice(lowerIdx);
  const endIdx = section.search(/OBJETIVOS DE DESARROLLO SOSTENIBLE|REFERENCIAS Y MATERIAL/i);
  if (endIdx !== -1) {
    section = section.slice(0, endIdx);
  }

  // Case 1: Inline week headers followed by their own UT/T topics before the next Semana N
  const weekRegex = /\bSemana\s+(\d{1,2})\b/gi;
  const weekMatches = Array.from(section.matchAll(weekRegex));
  const seenWeeks = new Map<number, { start: number; end: number }>();

  for (const match of weekMatches) {
    const weekNum = Number(match[1]);
    if (!Number.isInteger(weekNum) || weekNum < 1 || weekNum > 20 || seenWeeks.has(weekNum)) {
      continue;
    }
    if (typeof match.index === "number") {
      seenWeeks.set(weekNum, { start: match.index, end: match.index + match[0].length });
    }
  }

  const sortedWeeks = Array.from(seenWeeks.entries()).sort((a, b) => a[1].start - b[1].start);
  let inlineTopicsFound = 0;

  for (let i = 0; i < sortedWeeks.length; i += 1) {
    const [weekNum, span] = sortedWeeks[i]!;
    const nextStart = sortedWeeks[i + 1]?.[1].start ?? section.length;
    const chunk = section.slice(span.end, nextStart);
    const topicLines = chunk
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => /^(?:UT[A-Z0-9IVX]+|T\d+)\b/i.test(line));
    if (topicLines.length > 0) {
      map.set(weekNum, collapseWhitespace(topicLines.join(" ")));
      inlineTopicsFound += 1;
    }
  }

  if (inlineTopicsFound >= 2) {
    return map;
  }

  // Case 2: Column-separated PDF text where all "Semana N" appear before the list of UT/T chunks
  const rawTopicBlocks: string[] = [];
  const blockRegex = /(?:^|\n)[ \t]*((?:UT[A-Z0-9IVX]+\b|T\d+\s+[A-ZÁÉÍÓÚÑ])[\s\S]*?)(?=\n[ \t]*(?:UT[A-Z0-9IVX]+\b|T\d+\s+[A-ZÁÉÍÓÚÑ]|Semana\s+\d{1,2}\b|ACTIVIDADES DEL ESTUDIANTE|SESION EVALUADA|Compara y contrasta|Plantea y resuelve|$))/gi;
  for (const match of section.matchAll(blockRegex)) {
    const cleaned = collapseWhitespace(match[1] ?? "");
    if (cleaned.length > 5 && !/^T\d+\s*$/.test(cleaned)) {
      rawTopicBlocks.push(cleaned);
    }
  }

  const weekNumbers = sortedWeeks.map(([num]) => num);
  if (rawTopicBlocks.length > 0 && weekNumbers.length > 0) {
    for (let i = 0; i < weekNumbers.length && i < rawTopicBlocks.length; i += 1) {
      if (!map.has(weekNumbers[i]!)) {
        map.set(weekNumbers[i]!, rawTopicBlocks[i]!);
      }
    }
  }

  return map;
}

/**
 * Formato A: Plan de Clase Automatizado / "de Bolsillo" (UCAB).
 */
function parseFormatA(
  rawText: string,
  courseName?: string,
): DeterministicEvaluation[] {
  const text = normalizePlanText(rawText);
  if (
    !/PLAN\s+DE\s+EVALUACI[OÓ]N/i.test(text) ||
    !/EVALUACIONES\s+SUMATIVAS/i.test(text)
  ) {
    return [];
  }

  const tableEndIdx = text.search(/SEMANA\s*\/\s*COMPETENCIAS/i);
  const tableSection = tableEndIdx !== -1 ? text.slice(0, tableEndIdx) : text;
  const weekTopics = extractFormatAWeekTopics(text);

  // Tolerates both single-line rows and pdfjs-dist multiline/spaced cells (e.g. "24 / 09 / 2026")
  const rowRegex =
    /(?:^|\n)[ \t]*(\d{1,2})\s+(\d{1,3}(?:[.,]\d{1,2})?)\s+\d{1,2}(?:[.,]\d{1,2})?\s+(\d{2}\s*[/-]\s*\d{2}\s*[/-]\s*\d{4})\s+([^\n]+?)(?=\n|$)/g;

  const rawRows: Array<{ week: number; weight: number; date: string; rawTitle: string }> = [];
  for (const match of tableSection.matchAll(rowRegex)) {
    const week = Number(match[1]);
    const weight = parseWeight(match[2]!);
    const date = parseDmyToIso(match[3]!);
    const rawTitle = collapseWhitespace(match[4] ?? "").replace(/\.+$/, "").trim();
    if (!Number.isInteger(week) || week < 1 || week > 20 || weight === null || !date || !rawTitle) {
      continue;
    }
    rawRows.push({ week, weight, date, rawTitle });
  }

  if (rawRows.length === 0) {
    return [];
  }

  const results: DeterministicEvaluation[] = [];
  let previousEvaluatedWeek: number | undefined;

  for (const row of rawRows) {
    const title = sanitizeEvaluationTitle(row.rawTitle, courseName);
    const topics = buildWeekTopicsContext(weekTopics, row.week, previousEvaluatedWeek, title);
    results.push({
      title,
      date: row.date,
      weightPercent: row.weight,
      notes: `Semana ${row.week}`,
      week: row.week,
      hasWeekOnlyDescription: true,
      ...(topics ? { weekTopics: topics } : {}),
    });
    previousEvaluatedWeek = row.week;
  }

  return results;
}

function cleanWeekSubtitle(rawSubtitle: string | undefined): string {
  if (!rawSubtitle) {
    return "";
  }
  const cleaned = rawSubtitle
    .replace(/^S\d{1,2}\s*[:.-]\s*/i, "")
    .replace(/^Semana\s+\d{1,2}\s*[:.-]?\s*/i, "")
    .replace(/^Unidad\s+\d+\s*[:.-]\s*/i, "")
    .replace(/^U\d+\s*[:.-]\s*/i, "")
    .trim();
  if (!cleaned || GENERIC_WEEK_LABELS.has(normalizeForMatch(cleaned))) {
    return "";
  }
  return cleaned;
}

function extractFormatBWeekTopics(block: string): string | undefined {
  const match =
    /TEMAS:\s*([\s\S]*?)(?=\n[ \t]*(?:ESTRATEGIAS DE FORMACI[OÓ]N|UNIDADES DE COMPETENCIA|CRITERIOS DE DESEMPE[NÑ]O|ACTIVIDADES DEL DOCENTE|ESTRATEGIAS DE\s*EVALUACI[OÓ]N|PONDERACI[OÓ]N|REFERENCIAS DE LA SESI[OÓ]N|COMENTARIOS DE LA SESI[OÓ]N|SEMANA:|$))/i.exec(
      block,
    );
  if (!match?.[1]) {
    return undefined;
  }
  const cleaned = collapseWhitespace(match[1]);
  return cleaned.length > 0 ? cleaned : undefined;
}

function extractFormatBTechniqueFallback(block: string): string {
  const match =
    /T[EÉ]CNICAS\s+Y\s+ACTIVIDADES\s*\n([\s\S]*?)(?=\n[ \t]*(?:INSTRUMENTOS|PONDERACI[OÓ]N|REFERENCIAS|COMENTARIOS|\d{2}[/-]\d{2}[/-]\d{4}|$))/i.exec(
      block,
    );
  if (!match?.[1]) {
    return "";
  }
  const firstLine = match[1]
    .split("\n")
    .map((line) => line.trim())
    .find((line) => line.length > 0 && !/^(?:otras|no registra)$/i.test(line));
  return firstLine ?? "";
}

function splitTitleAndNotes(rawDescription: string): { title: string; notes: string } {
  const cleaned = collapseWhitespace(rawDescription).replace(/\.+$/, "").trim();
  if (!cleaned) {
    return { title: "", notes: "" };
  }

  // Prefer splitting on explicit sentence/dash separators (requiring spaces around dashes so "e-mail" / "5-Part" stay intact)
  const splitMatch = /^([^.:;\n]{4,70}?)(?:\s+[-–—]\s+|\.\s+)/.exec(cleaned);
  if (splitMatch?.[1] && splitMatch[1].trim().length >= 4) {
    return { title: splitMatch[1].trim(), notes: cleaned };
  }

  if (cleaned.length <= 70) {
    return { title: cleaned, notes: cleaned };
  }

  const truncated = cleaned.slice(0, 67).replace(/\s+\S*$/, "").trim();
  return { title: truncated || cleaned.slice(0, 67), notes: cleaned };
}

/**
 * Formato B: Plan de Clases Extenso (UCAB).
 */
function parseFormatB(
  rawText: string,
  courseName?: string,
): DeterministicEvaluation[] {
  const text = normalizePlanText(rawText);
  if (!/\bSEMANA\s*:\s*\d{1,2}\b/i.test(text) || !/PONDERACI[OÓ]N/i.test(text)) {
    return [];
  }

  const headerRegex = /\bSEMANA\s*:\s*(\d{1,2})(?:[ \t]+([^\n]*))?/gi;
  const headers = Array.from(text.matchAll(headerRegex));
  if (headers.length === 0) {
    return [];
  }

  const weekBlocks: Array<{ week: number; subtitle: string; body: string }> = [];
  const weekTopicsByWeek = new Map<number, string>();

  for (let i = 0; i < headers.length; i += 1) {
    const match = headers[i]!;
    const week = Number(match[1]);
    if (!Number.isInteger(week) || week < 1 || week > 20 || typeof match.index !== "number") {
      continue;
    }
    const bodyStart = match.index + match[0].length;
    const bodyEnd = headers[i + 1]?.index ?? text.length;
    const body = text.slice(bodyStart, bodyEnd);
    const subtitle = cleanWeekSubtitle(match[2]);

    weekBlocks.push({ week, subtitle, body });
    const topics = extractFormatBWeekTopics(body);
    if (topics && !weekTopicsByWeek.has(week)) {
      weekTopicsByWeek.set(week, topics);
    }
  }

  // Tolerates spaces around "/" / "-" inside dates (e.g. "20 - 10 - 2026"), multiline cells, and same-line descriptions
  const pairRegex =
    /(\d{2}\s*[/-]\s*\d{2}\s*[/-]\s*\d{4})\s+(\d{1,3}(?:[.,]\d{1,2})?)\s*%(?:[ \t]*(?:[-–—:][ \t]*|\n|[ \t]+)([\s\S]*?))?(?=\n[ \t]*(?:\d{2}\s*[/-]\s*\d{2}\s*[/-]\s*\d{4}\b|ESTRATEGIAS DE|EVALUACIONES|ACTIVIDADES DEL|REFERENCIAS|COMENTARIOS|SEMANA\s*:|TEMAS:|COMPETENCIAS|UNIDADES DE COMPETENCIA|CRITERIOS DE|TI:|$)|$)/gi;

  const results: DeterministicEvaluation[] = [];
  let previousEvaluatedWeek: number | undefined;

  for (const block of weekBlocks) {
    const techniqueFallback = extractFormatBTechniqueFallback(block.body);
    const evalsInBlock: DeterministicEvaluation[] = [];

    for (const match of block.body.matchAll(pairRegex)) {
      const date = parseDmyToIso(match[1]!);
      const weight = parseWeight(match[2]!);
      if (!date || weight === null) {
        continue;
      }

      const rawDesc = collapseWhitespace(match[3] ?? "");
      const hasDesc = rawDesc.length > 0 && !isTableHeaderNoise(rawDesc);

      if (hasDesc) {
        const { title: rawTitle, notes } = splitTitleAndNotes(rawDesc);
        const title = sanitizeEvaluationTitle(rawTitle || techniqueFallback || `Evaluación Semana ${block.week}`, courseName);
        const formattedNotes = /\bsemana\s+\d{1,2}\b/i.test(notes)
          ? notes
          : `Semana ${block.week} — ${notes}`;
        evalsInBlock.push({
          title,
          date,
          weightPercent: weight,
          notes: formattedNotes,
          week: block.week,
          hasWeekOnlyDescription: false,
          ...(weekTopicsByWeek.get(block.week)
            ? { weekTopics: weekTopicsByWeek.get(block.week) }
            : {}),
        });
      } else {
        const fallbackRawTitle = techniqueFallback || block.subtitle || `Evaluación Semana ${block.week}`;
        const title = sanitizeEvaluationTitle(fallbackRawTitle, courseName);
        const topics = buildWeekTopicsContext(
          weekTopicsByWeek,
          block.week,
          previousEvaluatedWeek,
          title,
        );
        evalsInBlock.push({
          title,
          date,
          weightPercent: weight,
          notes: `Semana ${block.week}`,
          week: block.week,
          hasWeekOnlyDescription: true,
          ...(topics ? { weekTopics: topics } : {}),
        });
      }
    }

    if (evalsInBlock.length > 0) {
      results.push(...evalsInBlock);
      previousEvaluatedWeek = block.week;
    }
  }

  return results;
}

function inferSemesterBaseYear(text: string, referenceDate: Date): number {
  const headerDateMatch = /Fecha:\s*\d{1,2}\s+(?:de\s+)?[a-záéíóú]+\s+(?:de\s+)?(20\d{2})/i.exec(
    text,
  );
  if (headerDateMatch?.[1]) {
    return Number(headerDateMatch[1]);
  }

  const periodMatch = /(?:Semestre|Per[ií]odo)\s*[:.]?\s*(20\d{2})(15|25|30)/i.exec(text);
  if (periodMatch?.[1] && periodMatch[2]) {
    const periodYear = Number(periodMatch[1]);
    return periodMatch[2] === "15" ? periodYear - 1 : periodYear;
  }

  const anyYearMatch = /\b(20\d{2})\b/.exec(text.slice(0, 600));
  if (anyYearMatch?.[1]) {
    return Number(anyYearMatch[1]);
  }

  return getUtcMinus4DateParts(referenceDate).year;
}

function parseSpanishAbbrevDateToIso(
  dayStr: string,
  monthStr: string,
  baseYear: number,
): string | null {
  const day = Number(dayStr);
  const monthKey = normalizeForMatch(monthStr).replace(/\.$/, "");
  const month = SPANISH_ABBREV_MONTHS[monthKey];
  if (!month) {
    return null;
  }
  const year = month <= 3 ? baseYear + 1 : baseYear;
  return toIsoDate(year, month, day);
}

/**
 * Formato C: Tablas personalizadas de docente con fechas abreviadas (ej. 01-oct, 21-sept, 07-ene).
 */
function parseFormatC(
  rawText: string,
  courseName?: string,
  referenceDate: Date = new Date(),
): DeterministicEvaluation[] {
  // Normalize Word->PDF split 2-digit day/percentage tokens on the same line (e.g. "2 1-sept" -> "21-sept", "1 0%" -> "10%")
  const text = normalizePlanText(rawText)
    .replace(
      /(?<!\d)([0-3])[ \t]+(\d)[ \t]*([-–][ \t]*(?:ene|feb|mar|abr|may|jun|jul|ago|sept|sep|oct|nov|dic)\b)/gi,
      "$1$2$3",
    )
    .replace(/(?<!\d)(\d)[ \t]+(\d)[ \t]*(%)/g, "$1$2$3")
    .replace(/\b(Pry|Tall|Exm|Ex)[ \t]+(\d)\b/gi, "$1$2");
  const baseYear = inferSemesterBaseYear(text, referenceDate);

  // Pass 1: Strict date + abbreviation code (e.g. "21-sept\nPry0\n2,5%", "22-nov\nPry3-\n5%", "30-nov\nPry4-\n10%")
  // Prevents matching week range headers like "02-nov\n06-nov" or stray week numbers like "1\n14-sept".
  const codedBlockRegex =
    /(?<!\d)(\d{1,2})\s*[-–]\s*(ene|feb|mar|abr|may|jun|jul|ago|sept|sep|oct|nov|dic)\.?[ \t]*(?:\n[ \t]*|[ \t]+)([A-Za-z]{2,6}\d?)[ \t]*[-–]?[ \t]*(?:\n[ \t]*|[ \t]+)(\d{1,3}(?:\s*[.,]\s*\d{1,2})?)[ \t]*%/gi;

  const results: DeterministicEvaluation[] = [];
  const seenKeys = new Set<string>();

  for (const match of text.matchAll(codedBlockRegex)) {
    const date = parseSpanishAbbrevDateToIso(match[1]!, match[2]!, baseYear);
    const weight = parseWeight(match[4]!.replace(/\s+/g, ""));
    const codeLabel = match[3]!.trim();
    if (!date || weight === null || !codeLabel) {
      continue;
    }

    const beforeSnippet = text.slice(Math.max(0, (match.index ?? 0) - 20), match.index ?? 0);
    if (/[–-]\s*$/.test(beforeSnippet)) {
      continue;
    }

    const dedupeKey = `${date}|${weight}`;
    if (seenKeys.has(dedupeKey)) {
      continue;
    }
    seenKeys.add(dedupeKey);

    const lookback = text.slice(Math.max(0, (match.index ?? 0) - 420), match.index ?? 0);
    const bulletMatches = Array.from(lookback.matchAll(/•\s*([^\n•]{3,80})/g));
    const lastBullet = bulletMatches[bulletMatches.length - 1]?.[1];
    const rawBulletTitle = lastBullet ? collapseWhitespace(lastBullet).replace(/:$/, "").trim() : "";
    const title = sanitizeEvaluationTitle(rawBulletTitle || codeLabel, courseName);

    const weekMatches = Array.from(
      lookback.matchAll(/(?:^|\n)[ \t]*(?:Semana\s+)?(\d{1,2})[ \t]*\n[ \t]*\d{1,2}\s*[-–]\s*(?:ene|feb|mar|abr|may|jun|jul|ago|sept|sep|oct|nov|dic)/gi),
    );
    const lastWeekMatch = weekMatches[weekMatches.length - 1];
    const week = lastWeekMatch?.[1] ? Number(lastWeekMatch[1]) : undefined;

    const notes =
      week !== undefined
        ? rawBulletTitle
          ? `Semana ${week} — ${rawBulletTitle}`
          : `Semana ${week}`
        : rawBulletTitle || codeLabel;

    // Extract nearby topic context (preceding non-empty lines) so optional AI enrichment can describe Pry/Tall/Exm
    const topicContext = !rawBulletTitle
      ? collapseWhitespace(
          lookback
            .split("\n")
            .map((line) => line.trim())
            .filter((line) => line.length > 4 && !/^(?:Tipo de Evaluaci|Actividad|Instrumento|\d{1,2}[-–])/i.test(line))
            .slice(-6)
            .join(" "),
        )
      : undefined;

    results.push({
      title,
      date,
      weightPercent: weight,
      notes,
      ...(week !== undefined ? { week } : {}),
      hasWeekOnlyDescription: !rawBulletTitle,
      ...(topicContext ? { weekTopics: topicContext } : {}),
    });
  }

  if (results.length > 0) {
    return results;
  }

  // Pass 2: Generic abbreviated date + weight without code label
  const compactBlockRegex =
    /(?:•\s*([^\n•]{3,80})\n[\s\S]{0,220}?)?(?<!\d)(\d{1,2})\s*[-–]\s*(ene|feb|mar|abr|may|jun|jul|ago|sept|sep|oct|nov|dic)\.?[ \t]*(?:\n[ \t]*|[ \t]+)(\d{1,3}(?:\s*[.,]\s*\d{1,2})?)[ \t]*%/gi;

  for (const match of text.matchAll(compactBlockRegex)) {
    const date = parseSpanishAbbrevDateToIso(match[2]!, match[3]!, baseYear);
    const weight = parseWeight(match[4]!.replace(/\s+/g, ""));
    if (!date || weight === null) {
      continue;
    }

    const beforeSnippet = text.slice(Math.max(0, (match.index ?? 0) - 20), match.index ?? 0);
    if (/[–-]\s*$/.test(beforeSnippet)) {
      continue;
    }

    const dedupeKey = `${date}|${weight}`;
    if (seenKeys.has(dedupeKey)) {
      continue;
    }
    seenKeys.add(dedupeKey);

    const rawBulletTitle = collapseWhitespace(match[1] ?? "").replace(/:$/, "").trim();
    const title = sanitizeEvaluationTitle(rawBulletTitle || "Evaluación", courseName);

    const lookback = text.slice(Math.max(0, (match.index ?? 0) - 500), match.index ?? 0);
    const weekMatches = Array.from(
      lookback.matchAll(/(?:^|\n)[ \t]*(?:Semana\s+)?(\d{1,2})[ \t]*\n[ \t]*\d{1,2}[-–](?:ene|feb|mar|abr|may|jun|jul|ago|sept|sep|oct|nov|dic)/gi),
    );
    const lastWeekMatch = weekMatches[weekMatches.length - 1];
    const week = lastWeekMatch?.[1] ? Number(lastWeekMatch[1]) : undefined;

    const notes = week !== undefined
      ? rawBulletTitle
        ? `Semana ${week} — ${rawBulletTitle}`
        : `Semana ${week}`
      : rawBulletTitle || "Evaluación";

    results.push({
      title,
      date,
      weightPercent: weight,
      notes,
      ...(week !== undefined ? { week } : {}),
      hasWeekOnlyDescription: !rawBulletTitle,
    });
  }

  return results;
}

function deduplicateEvaluations(
  items: readonly DeterministicEvaluation[],
): DeterministicEvaluation[] {
  const byKey = new Map<string, DeterministicEvaluation>();

  for (const item of items) {
    const key = `${item.date}|${item.weightPercent ?? ""}`;
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, item);
      continue;
    }
    // Prefer richer description over week-only description
    if (existing.hasWeekOnlyDescription && !item.hasWeekOnlyDescription) {
      byKey.set(key, item);
    }
  }

  return Array.from(byKey.values()).sort((left, right) => left.date.localeCompare(right.date));
}

/**
 * Extracts evaluations strictly without AI from known UCAB class/evaluation plan formats.
 * Enforces the invariant: every emitted date has a valid weightPercent (0..100], title, and notes.
 */
export function extractEvaluationsDeterministically(
  documents: readonly DeterministicSourceDocument[],
  options?: DeterministicExtractionOptions,
): DeterministicEvaluation[] {
  const referenceDate = options?.referenceDate ?? new Date();
  const minDateParts = options?.minDate ? getUtcMinus4DateParts(options.minDate) : null;
  const minDateKey = minDateParts
    ? minDateParts.year * 10000 + minDateParts.month * 100 + minDateParts.day
    : null;

  const collected: DeterministicEvaluation[] = [];

  for (const doc of documents) {
    if (!doc.content || doc.content.trim().length === 0) {
      continue;
    }

    const docFileOrigin = doc.id.trim() || doc.title.trim() || null;
    const withOrigin = (items: DeterministicEvaluation[]): DeterministicEvaluation[] =>
      items.map((item) => ({
        ...item,
        fileOrigin: docFileOrigin,
      }));

    const formatA = parseFormatA(doc.content, options?.courseName);
    if (formatA.length > 0) {
      collected.push(...withOrigin(formatA));
      continue;
    }

    const formatB = parseFormatB(doc.content, options?.courseName);
    if (formatB.length > 0) {
      collected.push(...withOrigin(formatB));
      continue;
    }

    const formatC = parseFormatC(doc.content, options?.courseName, referenceDate);
    if (formatC.length > 0) {
      collected.push(...withOrigin(formatC));
    }
  }

  const deduped = deduplicateEvaluations(collected).filter((item) => {
    if (!item.title.trim() || !item.date.trim()) {
      return false;
    }
    if (item.weightPercent === null || item.weightPercent <= 0 || item.weightPercent > 100) {
      return false;
    }
    if (minDateKey !== null && toDateKeyFromIso(item.date) < minDateKey) {
      return false;
    }
    return true;
  });

  return deduped;
}
