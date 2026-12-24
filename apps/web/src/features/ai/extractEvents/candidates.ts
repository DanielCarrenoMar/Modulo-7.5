import {
  getUtcMinus4DateParts,
  type EvaluationCandidate,
  type EvaluationCandidateSource,
} from "@modulo7/shared";

export interface CandidateFileInput {
  id: string;
  filename: string;
  displayName?: string;
  contentType?: string;
  downloaded?: boolean;
  blob?: Blob;
  textContent?: string;
}

export interface CandidatePageInput {
  id: string;
  title: string;
  html: string;
}

export interface CandidateDetectionInput {
  courseId: number;
  frontPageHtml?: string | null;
  frontPageTitle?: string | null;
  publicDescription?: string | null;
  pages?: CandidatePageInput[];
  files?: CandidateFileInput[];
  scanOnDemandFileIds?: string[];
  extractPdfText?: (blob: Blob, fileId: string) => Promise<string>;
  onProgress?: (documentTitle: string) => void;
}

const ISO_DATE_PATTERN = /(?<!\d)(?:19|20)\d{2}-(?:0?[1-9]|1[0-2])-(?:0?[1-9]|[12]\d|3[01])(?!\d)/g;

// Cubre DD/MM/YYYY, DD/MM/YY, DD-MM-YYYY y DD-MM-YY (incluye espacios opcionales alrededor del separador, ej. "16 - 09 - 2026")
const DMY_DATE_PATTERN =
  /(?<!\d)(?:0?[1-9]|[12]\d|3[01])\s*([/-])\s*(?:0?[1-9]|1[0-2])\s*\1\s*(?:(?:19|20)\d{2}|\d{2})(?!\d)/g;

const SPANISH_TEXTUAL_DATE_PATTERN =
  /\b(?:0?[1-9]|[12]\d|3[01])\s+de\s+(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)(?:\s+(?:de|del)\s+(?:19|20)\d{2})?\b/gi;

const SPANISH_ABBREV_DATE_PATTERN =
  /(?<!\d)(?:0?[1-9]|[12]\d|3[01])\s*[-\s]\s*(?:ene|feb|mar|abr|may|jun|jul|ago|sept|sep|oct|nov|dic)(?:\.?)(?![a-záéíóúñ])/gi;

const STRONG_EVALUATION_KEYWORDS = [
  "plan de evaluacion",
  "plan de clase",
  "plan de clases",
  "plan_clase",
  "planclase",
  "cronograma",
  "silabo",
  "syllabus",
  "calendario",
] as const;

const EVALUATION_KEYWORDS = [
  ...STRONG_EVALUATION_KEYWORDS,
  "evaluacion",
  "evaluaciones",
  "programa",
  "rubrica",
  "parcial",
] as const;

function normalizeForMatch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function hasEvaluationKeyword(value: string): boolean {
  const normalized = normalizeForMatch(value);
  return EVALUATION_KEYWORDS.some((keyword) => normalized.includes(keyword));
}

function hasStrongEvaluationKeyword(value: string): boolean {
  const normalized = normalizeForMatch(value);
  return STRONG_EVALUATION_KEYWORDS.some((keyword) => normalized.includes(keyword));
}

function stripHtmlTags(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isPdfFile(file: CandidateFileInput): boolean {
  if (file.contentType?.toLowerCase().includes("pdf")) {
    return true;
  }
  return file.filename.toLowerCase().endsWith(".pdf");
}

function scoreCandidate(params: {
  source: EvaluationCandidateSource;
  titleOrFilename: string;
  textContent: string;
  detectedDates: readonly string[];
  downloaded?: boolean;
}): number {
  let score = 0;

  switch (params.source) {
    case "pdf":
      score += 25;
      break;
    case "page":
      score += 18;
      break;
    case "file":
      score += 5;
      break;
  }

  if (hasEvaluationKeyword(params.titleOrFilename)) {
    score += 45;
  }
  if (params.textContent.length > 0 && hasEvaluationKeyword(params.textContent)) {
    score += 15;
  }
  if (params.detectedDates.length > 0) {
    score += 35 + Math.min(params.detectedDates.length * 5, 20);
  }
  if (params.downloaded === true) {
    score += 10;
  }

  return score;
}

const DATE_PATTERNS = [
  ISO_DATE_PATTERN,
  DMY_DATE_PATTERN,
  SPANISH_TEXTUAL_DATE_PATTERN,
  SPANISH_ABBREV_DATE_PATTERN,
] as const;

export const DEFAULT_DATE_CONTEXT_RADIUS_CHARS = 240;

export interface DateContextWindowOptions {
  radiusChars?: number;
  minDate?: Date;
}

const SPANISH_MONTHS: Readonly<Record<string, number>> = {
  enero: 1,
  ene: 1,
  febrero: 2,
  feb: 2,
  marzo: 3,
  mar: 3,
  abril: 4,
  abr: 4,
  mayo: 5,
  may: 5,
  junio: 6,
  jun: 6,
  julio: 7,
  jul: 7,
  agosto: 8,
  ago: 8,
  septiembre: 9,
  setiembre: 9,
  sept: 9,
  sep: 9,
  octubre: 10,
  oct: 10,
  noviembre: 11,
  nov: 11,
  diciembre: 12,
  dic: 12,
};

function toDateKey(year: number, month: number, day: number): number {
  return year * 10000 + month * 100 + day;
}

export interface DateSignalMatch {
  raw: string;
  start: number;
  end: number;
  dateKey: number | null;
}

export function parseDateSignalToKey(raw: string, fallbackYear: number): number | null {
  const normalized = raw.replace(/\s+/g, " ").trim();

  const isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(normalized);
  if (isoMatch) {
    return toDateKey(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3]));
  }

  const dmyMatch = /^(\d{1,2})\s*[/-]\s*(\d{1,2})\s*[/-]\s*(\d{2}|\d{4})$/.exec(normalized);
  if (dmyMatch) {
    const rawYear = dmyMatch[3]!;
    const year = rawYear.length === 2 ? 2000 + Number(rawYear) : Number(rawYear);
    return toDateKey(year, Number(dmyMatch[2]), Number(dmyMatch[1]));
  }

  const textualMatch = /^(\d{1,2})\s+de\s+([a-záéíóú]+)(?:\s+(?:de|del)\s+(\d{4}))?$/i.exec(
    normalized,
  );
  if (textualMatch) {
    const month = SPANISH_MONTHS[textualMatch[2]!.toLowerCase()];
    if (!month) {
      return null;
    }
    const year = textualMatch[3] ? Number(textualMatch[3]) : fallbackYear;
    return toDateKey(year, month, Number(textualMatch[1]));
  }

  const abbrevMatch = /^(\d{1,2})\s*[-\s]\s*([a-záéíóú]+)\.?$/i.exec(normalized);
  if (abbrevMatch) {
    const month = SPANISH_MONTHS[abbrevMatch[2]!.toLowerCase()];
    if (!month) {
      return null;
    }
    return toDateKey(fallbackYear, month, Number(abbrevMatch[1]));
  }

  return null;
}

export function findDateSignalMatches(text: string, fallbackYear: number): DateSignalMatch[] {
  if (!text) {
    return [];
  }

  const matches: DateSignalMatch[] = [];

  for (const pattern of DATE_PATTERNS) {
    pattern.lastIndex = 0;
    for (const match of text.matchAll(pattern)) {
      if (typeof match.index !== "number" || !match[0]) {
        continue;
      }
      matches.push({
        raw: match[0],
        start: match.index,
        end: match.index + match[0].length,
        dateKey: parseDateSignalToKey(match[0], fallbackYear),
      });
    }
  }

  matches.sort((left, right) => left.start - right.start || left.end - right.end);
  return matches;
}

export function detectDateSignals(text: string): string[] {
  if (!text) {
    return [];
  }

  const matches = new Set<string>();

  for (const pattern of DATE_PATTERNS) {
    pattern.lastIndex = 0;
    for (const match of text.matchAll(pattern)) {
      const value = match[0]?.replace(/\s+/g, " ").trim();
      if (value) {
        matches.add(value);
      }
    }
  }

  return Array.from(matches);
}

/**
 * Extracts merged text windows around detected dates so long documents
 * are narrowed to the regions near evaluation dates.
 */
export function extractDateContextWindows(
  text: string,
  options?: DateContextWindowOptions,
): string {
  if (!text || text.trim().length === 0) {
    return "";
  }

  const radiusChars = Math.max(0, options?.radiusChars ?? DEFAULT_DATE_CONTEXT_RADIUS_CHARS);
  const minDate = options?.minDate;
  const minParts = minDate ? getUtcMinus4DateParts(minDate) : null;
  const minKey = minParts ? toDateKey(minParts.year, minParts.month, minParts.day) : null;
  const fallbackYear = minParts ? minParts.year : getUtcMinus4DateParts(new Date()).year;
  const intervals: Array<{ start: number; end: number }> = [];
  let hasAnyMatch = false;

  for (const pattern of DATE_PATTERNS) {
    pattern.lastIndex = 0;
    for (const match of text.matchAll(pattern)) {
      if (typeof match.index !== "number" || !match[0]) {
        continue;
      }
      hasAnyMatch = true;
      if (minKey !== null) {
        const parsedKey = parseDateSignalToKey(match[0], fallbackYear);
        if (parsedKey !== null && parsedKey < minKey) {
          continue;
        }
      }
      intervals.push({
        start: Math.max(0, match.index - radiusChars),
        end: Math.min(text.length, match.index + match[0].length + radiusChars),
      });
    }
  }

  if (intervals.length === 0) {
    return hasAnyMatch ? "" : text;
  }

  intervals.sort((left, right) => left.start - right.start || left.end - right.end);

  const merged: Array<{ start: number; end: number }> = [];
  for (const interval of intervals) {
    const previous = merged[merged.length - 1];
    if (previous && interval.start <= previous.end + 32) {
      previous.end = Math.max(previous.end, interval.end);
    } else {
      merged.push({ ...interval });
    }
  }

  return merged
    .map((interval) => text.slice(interval.start, interval.end).trim())
    .filter((chunk) => chunk.length > 0)
    .join("\n...\n");
}

function buildPageCandidate(
  courseId: number,
  id: string,
  title: string,
  textContent: string,
): EvaluationCandidate {
  const detectedDates = detectDateSignals(`${title} ${textContent}`);
  return {
    id,
    courseId,
    title,
    source: "page",
    textContent,
    downloaded: true,
    priorityScore: scoreCandidate({
      source: "page",
      titleOrFilename: title,
      textContent,
      detectedDates,
      downloaded: true,
    }),
    detectedDates,
    hasDateSignals: detectedDates.length > 0,
  };
}

export async function rankEvaluationCandidates(
  input: CandidateDetectionInput,
): Promise<EvaluationCandidate[]> {
  const candidates: EvaluationCandidate[] = [];
  const scanOnDemandSet = new Set(input.scanOnDemandFileIds ?? []);

  const courseFiles = input.files ?? [];
  const hasKeywordMatchingFile = courseFiles.some((file) => {
    const title = file.displayName?.trim() || file.filename;
    return hasStrongEvaluationKeyword(`${title} ${file.filename}`);
  });

  if (!hasKeywordMatchingFile) {
    const frontPageText = input.frontPageHtml ? stripHtmlTags(input.frontPageHtml) : "";
    const homeText =
      frontPageText.length > 0 ? frontPageText : (input.publicDescription?.trim() ?? "");
    if (homeText.length > 0) {
      const homeTitle = input.frontPageTitle?.trim() || "Página de inicio";
      input.onProgress?.(homeTitle);
      candidates.push(buildPageCandidate(input.courseId, "front-page", homeTitle, homeText));
    }

    for (const page of input.pages ?? []) {
      input.onProgress?.(page.title);
      const pageText = stripHtmlTags(page.html);
      candidates.push(buildPageCandidate(input.courseId, page.id, page.title, pageText));
    }
  }

  for (const file of courseFiles) {
    const title = file.displayName?.trim() || file.filename;
    if (hasKeywordMatchingFile && !hasStrongEvaluationKeyword(`${title} ${file.filename}`)) {
      continue;
    }
    input.onProgress?.(title);
    const isPdf = isPdfFile(file);
    const source: EvaluationCandidateSource = isPdf ? "pdf" : "file";
    let textContent = file.textContent ?? "";

    const shouldScanPdf =
      isPdf &&
      !textContent &&
      Boolean(file.blob) &&
      Boolean(input.extractPdfText) &&
      (file.downloaded === true || scanOnDemandSet.has(file.id));

    if (shouldScanPdf && file.blob && input.extractPdfText) {
      try {
        textContent = (await input.extractPdfText(file.blob, file.id)).trim();
      } catch {
        textContent = "";
      }
    }

    const detectedDates = detectDateSignals(`${title} ${textContent}`);

    candidates.push({
      id: file.id,
      courseId: input.courseId,
      title,
      source,
      filename: file.filename,
      ...(textContent ? { textContent } : {}),
      downloaded: file.downloaded === true,
      priorityScore: scoreCandidate({
        source,
        titleOrFilename: `${title} ${file.filename}`,
        textContent,
        detectedDates,
        downloaded: file.downloaded === true,
      }),
      detectedDates,
      hasDateSignals: detectedDates.length > 0,
    });
  }

  candidates.sort((left, right) => {
    if (left.priorityScore !== right.priorityScore) {
      return right.priorityScore - left.priorityScore;
    }
    if (left.hasDateSignals !== right.hasDateSignals) {
      return left.hasDateSignals ? -1 : 1;
    }
    return left.title.localeCompare(right.title);
  });

  return candidates;
}
