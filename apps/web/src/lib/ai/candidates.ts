import type { EvaluationCandidate, EvaluationCandidateSource } from "@modulo7/shared";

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
}

const ISO_DATE_PATTERN =
  /(?<!\d)(?:19|20)\d{2}-(?:0?[1-9]|1[0-2])-(?:0?[1-9]|[12]\d|3[01])(?!\d)/g;

// Cubre DD/MM/YYYY, DD/MM/YY, DD-MM-YYYY y DD-MM-YY (incluye espacios opcionales alrededor del separador, ej. "16 - 09 - 2026")
const DMY_DATE_PATTERN =
  /(?<!\d)(?:0?[1-9]|[12]\d|3[01])\s*([/-])\s*(?:0?[1-9]|1[0-2])\s*\1\s*(?:(?:19|20)\d{2}|\d{2})(?!\d)/g;

const SPANISH_TEXTUAL_DATE_PATTERN =
  /\b(?:0?[1-9]|[12]\d|3[01])\s+de\s+(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)(?:\s+(?:de|del)\s+(?:19|20)\d{2})?\b/gi;

const EVALUATION_KEYWORDS = [
  "plan de evaluacion",
  "evaluacion",
  "evaluaciones",
  "cronograma",
  "silabo",
  "syllabus",
  "programa",
  "rubrica",
  "calendario",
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

export function detectDateSignals(text: string): string[] {
  if (!text) {
    return [];
  }

  const matches = new Set<string>();
  const patterns = [ISO_DATE_PATTERN, DMY_DATE_PATTERN, SPANISH_TEXTUAL_DATE_PATTERN];

  for (const pattern of patterns) {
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

  const frontPageText = input.frontPageHtml ? stripHtmlTags(input.frontPageHtml) : "";
  const homeText =
    frontPageText.length > 0 ? frontPageText : (input.publicDescription?.trim() ?? "");
  if (homeText.length > 0) {
    const homeTitle = input.frontPageTitle?.trim() || "Página de inicio";
    candidates.push(buildPageCandidate(input.courseId, "front-page", homeTitle, homeText));
  }

  for (const page of input.pages ?? []) {
    const pageText = stripHtmlTags(page.html);
    candidates.push(buildPageCandidate(input.courseId, page.id, page.title, pageText));
  }

  for (const file of input.files ?? []) {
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

    const title = file.displayName?.trim() || file.filename;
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
