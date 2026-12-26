import type { AiProviderConfig } from "@modulo7/shared";
import { describe, expect, it, vi } from "vitest";
import { detectDateSignals, parseDateSignalToKey, rankEvaluationCandidates } from "./candidates.ts";
import { extractEvaluationsDeterministically } from "./deterministic.ts";
import { enrichWeekOnlyDescriptionsWithAi, extractEvaluationsWithOptionalAi } from "./providers.ts";

const FORMAT_A_SAMPLE = `PLAN DE EVALUACION
EVALUACIONES SUMATIVAS
NRC: 17088
Período: 202715
Semana  %Eval   Calif.    Fecha       Técnicas y Actividades de evaluación
    02         9.00    1.80   24/09/2026   Resolución de problemas.
    04         9.00    1.80   08/10/2026   Resolución de problemas.
Semana  %Eval   Calif.    Fecha       Técnicas y Actividades de evaluación
     10       12.00    2.40   19/11/2026   Resolución de problemas.
     14       20.00    4.00   17/12/2026   Simulaciones y juegos.

SEMANA/COMPETENCIAS
UNIDADES TEMÁTICAS
Semana 1
UT1 FUNDAMENTOS, ÉTICA Y ESTRATEGIAS.-T1 TRÍADA CIA.
Semana 2
T5 ÉTICA HACKER Y CÓDIGO DE CONDUCTA.-T6 CYBER THREAT INTELLIGENCE (CTI).
SESION EVALUADA - 24/09/26
Semana 4
T4 TÉCNICAS DE ENUMERACIÓN.-T5 INGENIERÍA SOCIAL DIGITAL.
SESION EVALUADA - 08/10/26
Semana 10
T3 TÉCNICAS DE POST EXPLOTACIÓN.-T4 PERSISTENCIA.
SESION EVALUADA - 19/11/26
Semana 14
UT7 REPORTE TÉCNICO, PRIORIZACIÓN Y RECOMENDACIONES.
SESION EVALUADA - 17/12/26
OBJETIVOS DE DESARROLLO SOSTENIBLE
`;

const FORMAT_B_SAMPLE = `PLAN DE CLASES
Página 1 de 7
FECHA DE LA ÚLTIMA ACTUALIZACIÓN DEL PLAN DE CLASES:
25-10-2026
SEMANA: 1  Elementos de la sesión
TEMAS:
UNIDAD TEMÁTICA I FUNDAMENTOS DE BI.
ESTRATEGIAS DE EVALUACION
PONDERACION
14-09-2026
Evaluación diagnóstica sobre los conocimientos generales
SEMANA: 6  Elementos de la sesión
TEMAS:
UNIDAD TEMÁTICA V INTEGRACIÓN DE DATOS.
ESTRATEGIAS DE EVALUACION
TÉCNICAS Y ACTIVIDADES
Prueba
INSTRUMENTOS
Prueba escrita
PONDERACION
20-10-2026
5%
Práctica Evaluada de la Unidad Nro 4
<!-- page: 5 -->
PLAN DE CLASES
Página 5 de 7
SEMANA: 14  Semana 14: Elementos de la sesión
TEMAS:
UNIDAD TEMÁTICA VII PRUEBAS DE SISTEMAS INFORMÁTICOS.
ESTRATEGIAS DE EVALUACION
TÉCNICAS Y ACTIVIDADES
Prueba
Portafolios
INSTRUMENTOS
Prueba escrita / Quiz o Test
PONDERACION
16-12-2026
15%
Parcial III. U.T: V,VI.VII

16-12-2026
10%
Cierre de actividades de evaluación continua.
SEMANA: 15  S15: Final Test
TEMAS:
UNIDAD TEMÁTICA V PITCH THE SOLUTION.
ESTRATEGIAS DE EVALUACION
TÉCNICAS Y ACTIVIDADES
Prueba
PONDERACION
15-12-2026
25%
`;

const FORMAT_C_SAMPLE = `Plan de Clase – 202715
Semestre: 202715
Fecha: 14 septiembre 2026
1
14-sept
18-sept
Participación Activa en Clase
14 sept – 08 ene
Part-
5%
• Encuentro cultural:
Tipo de Evaluación Sumativa
Actividad técnica Presentación
21-sept
Pry0
2,5%
3
28-sept
02-oct
• Taller1 – Simplex Grafico
Tipo de Evaluación Sumativa
01-oct
Tall1-
5%
15
07-ene
08-ene
• Taller2 – Pronóstico y Regresión
Tipo de Evaluación Sumativa
07-ene
Tall2-
10%
`;

const FORMAT_D_NO_DATES = `Evaluations
Semana  Tipo Eval        Ponderation
3       Evaluacion I     15%
6       Newscast         15%
9       Reporte/Ensayo   20%
14      Evaluacion II    25%
`;

describe("deterministic evaluation extractor", () => {
  it("extracts Format A rows with week-only descriptions, weekTopics, and ignores SESION EVALUADA duplicates", () => {
    const items = extractEvaluationsDeterministically([
      { id: "a", title: "Plan_Clase_Bolsillo_17088.pdf", content: FORMAT_A_SAMPLE },
    ]);

    expect(items).toHaveLength(4);
    expect(items[0]).toMatchObject({
      date: "2026-09-24",
      weightPercent: 9,
      title: "Resolución de problemas",
      notes: "Semana 2",
      week: 2,
      hasWeekOnlyDescription: true,
    });
    expect(items[0]?.weekTopics).toContain("ÉTICA HACKER");
    expect(items[3]).toMatchObject({
      date: "2026-12-17",
      weightPercent: 20,
      title: "Simulaciones y juegos",
      notes: "Semana 14",
      week: 14,
      hasWeekOnlyDescription: true,
    });
  });

  it("extracts Format B summative pairs, ignores diagnostics/update dates, handles same-day multiples, and flags week-only items", () => {
    const items = extractEvaluationsDeterministically([
      { id: "b", title: "Plan_Clase_PM_DS_16569.pdf", content: FORMAT_B_SAMPLE },
    ]);

    expect(items).toHaveLength(4);
    // 14-09-2026 (diagnostic) and 25-10-2026 (last update) must not appear
    expect(items.some((e) => e.date === "2026-09-14")).toBe(false);
    expect(items.some((e) => e.date === "2026-10-25")).toBe(false);

    const practice = items.find((e) => e.date === "2026-10-20");
    expect(practice).toMatchObject({
      weightPercent: 5,
      week: 6,
      hasWeekOnlyDescription: false,
    });

    const dec16 = items.filter((e) => e.date === "2026-12-16");
    expect(dec16).toHaveLength(2);
    expect(dec16.map((e) => e.weightPercent)).toEqual([15, 10]);

    const dec15 = items.find((e) => e.date === "2026-12-15");
    expect(dec15).toMatchObject({
      weightPercent: 25,
      title: "Prueba",
      notes: "Semana 15",
      week: 15,
      hasWeekOnlyDescription: true,
    });
    expect(dec15?.weekTopics).toContain("PITCH THE SOLUTION");
  });

  it("extracts Format C abbreviated Spanish dates with semester year rollover and decimal comma weights", () => {
    const items = extractEvaluationsDeterministically([
      { id: "c", title: "Plan de ClaseV2.pdf", content: FORMAT_C_SAMPLE },
    ]);

    expect(items.find((e) => e.date === "2026-09-21")?.weightPercent).toBe(2.5);
    expect(items.find((e) => e.date === "2026-10-01")?.weightPercent).toBe(5);
    expect(items.find((e) => e.date === "2027-01-07")?.weightPercent).toBe(10);
  });

  it("returns empty array for Format D (summaries with weeks and % but no calendar dates)", () => {
    const items = extractEvaluationsDeterministically([
      { id: "d", title: "Ingles IT Evals.pdf", content: FORMAT_D_NO_DATES },
    ]);
    expect(items).toEqual([]);
  });

  it("supports optional minDate filtering while extracting all dates when omitted", () => {
    const all = extractEvaluationsDeterministically([
      { id: "a", title: "Plan_Clase_Bolsillo_17088.pdf", content: FORMAT_A_SAMPLE },
    ]);
    const filtered = extractEvaluationsDeterministically(
      [{ id: "a", title: "Plan_Clase_Bolsillo_17088.pdf", content: FORMAT_A_SAMPLE }],
      { minDate: new Date("2026-11-01T12:00:00Z") },
    );

    expect(all).toHaveLength(4);
    expect(filtered.map((e) => e.date)).toEqual(["2026-11-19", "2026-12-17"]);
  });

  it("deduplicates by (date, weightPercent) preferring richer descriptions over week-only ones", () => {
    const items = extractEvaluationsDeterministically([
      {
        id: "week-only",
        title: "Plan_Clase_Bolsillo.pdf",
        content: `PLAN DE EVALUACION
EVALUACIONES SUMATIVAS
Semana  %Eval   Calif.    Fecha       Técnicas y Actividades de evaluación
    14       25.00    5.00   15/12/2026   Prueba`,
      },
      {
        id: "rich",
        title: "Plan_Clase_Extenso.pdf",
        content: `PLAN DE CLASES
SEMANA: 14 Final Test
PONDERACION
15-12-2026
25%
Examen final de las unidades 1 a 5`,
      },
    ]);

    expect(items).toHaveLength(1);
    expect(items[0]?.hasWeekOnlyDescription).toBe(false);
    expect(items[0]?.notes).toContain("Examen final de las unidades 1 a 5");
  });

  it("handles pdfjs-dist spaced dates, multiline Format A cells, and inline Format B rows", () => {
    const spacedFormatA = `PLAN DE EVALUACION
EVALUACIONES SUMATIVAS
02
9.00
1.80
24 / 09 / 2026
Resolución de problemas.
SEMANA/COMPETENCIAS
Semana 2
T5 ÉTICA HACKER.`;
    const fromA = extractEvaluationsDeterministically([
      { id: "sa", title: "Plan_Clase_Bolsillo.pdf", content: spacedFormatA },
    ]);
    expect(fromA).toHaveLength(1);
    expect(fromA[0]).toMatchObject({
      date: "2026-09-24",
      weightPercent: 9,
      title: "Resolución de problemas",
      notes: "Semana 2",
      hasWeekOnlyDescription: true,
    });

    const inlineFormatB = `TI: Presencial SEMANA : 6 Elementos de la sesión
PONDERACION
20 - 10 - 2026 5 % Práctica Evaluada de la Unidad Nro 4`;
    const fromB = extractEvaluationsDeterministically([
      { id: "sb", title: "Plan_Clase_BI.pdf", content: inlineFormatB },
    ]);
    expect(fromB).toHaveLength(1);
    expect(fromB[0]).toMatchObject({
      date: "2026-10-20",
      weightPercent: 5,
      week: 6,
      hasWeekOnlyDescription: false,
    });
  });

  it("ignores table headers in Format B, normalizes split pdfjs accents/hyphens, and captures Format C Pry3/Pry4 with exact dates", () => {
    const headerNoiseFormatB = `PLAN DE CLASES
SEMANA: 14  Final Test
TÉCNICAS Y ACTIVIDADES
Prueba
PONDERACION
15-12-2026
25%
ACTIVIDADES DEL DOCENTE ACTIVIDADES DEL ESTUDIANTE
SEMANA: 3  S3: Lifestyle
PONDERACION
29-09-2026
15%
Prueba de 4 preguntas donde se evalua la capacidad de escribir un e - mail corto`;
    const fromB = extractEvaluationsDeterministically([
      { id: "hb", title: "Plan_Ingles.pdf", content: headerNoiseFormatB },
    ]);
    expect(fromB).toHaveLength(2);
    expect(fromB[0]).toMatchObject({
      date: "2026-09-29",
      weightPercent: 15,
      title: "Prueba de 4 preguntas donde se evalua la capacidad de escribir un e-mail corto".slice(
        0,
        fromB[0]!.title.length,
      ),
    });
    expect(fromB[0]?.title).not.toMatch(/un e$/);
    expect(fromB[1]).toMatchObject({
      date: "2026-12-15",
      weightPercent: 25,
      title: "Prueba",
      notes: "Semana 14",
      hasWeekOnlyDescription: true,
    });

    const accentFormatB = `PLAN DE CLASES
SEMANA: 7  Semana 07
PONDERACION
29-10-2026
10%
Revisi ón proyecto 1 - Estimador Nivel Orinoco`;
    const fromAcc = extractEvaluationsDeterministically([
      { id: "acc", title: "Plan_IA.pdf", content: accentFormatB },
    ]);
    expect(fromAcc[0]?.title).toBe("Revisión proyecto 1");

    const formatCWithPry = `Semestre: 202715
Fecha: 14 septiembre 2026
10
16-nov
20-nov
• Software Validado - Informe
22-nov
Pry3-
5%
12
30-nov
04-dic
• Presentación Conjunta Proyecto
30-nov
Pry4-
10%`;
    const fromC = extractEvaluationsDeterministically([
      { id: "fc", title: "Plan de ClaseV2.pdf", content: formatCWithPry },
    ]);
    expect(fromC.map((e) => [e.date, e.weightPercent])).toEqual([
      ["2026-11-22", 5],
      ["2026-11-30", 10],
    ]);

    const splitDigitsFormatC = `Semestre: 202715
Fecha: 14 septiembre 2026
2 1-sept
Pry 0
2,5%
2 2-nov
Pry 3-
5%
3 0-nov
Pry 4-
1 0%`;
    const fromSplitC = extractEvaluationsDeterministically([
      { id: "fcs", title: "Plan de ClaseV2.pdf", content: splitDigitsFormatC },
    ]);
    expect(fromSplitC.map((e) => [e.date, e.weightPercent])).toEqual([
      ["2026-09-21", 2.5],
      ["2026-11-22", 5],
      ["2026-11-30", 10],
    ]);
    expect(fromSplitC.every((e) => e.hasWeekOnlyDescription)).toBe(true);
  });
});

describe("candidates.ts improvements", () => {
  it("discards non-matching files and pages for a course when a file matches evaluation keywords", async () => {
    const candidates = await rankEvaluationCandidates({
      courseId: 1,
      frontPageHtml: "<p>Parcial 1 el 20/10/2026</p>",
      pages: [{ id: "p1", title: "Bienvenida", html: "<p>22/10/2026</p>" }],
      files: [
        {
          id: "plan",
          filename: "Plan_Clase_16570.pdf",
          textContent: "22-10-2026 15%",
          downloaded: true,
        },
        {
          id: "other",
          filename: "Lectura_01.pdf",
          textContent: "22-10-2026 15%",
          downloaded: true,
        },
      ],
    });

    expect(candidates.map((c) => c.id)).toEqual(["plan"]);
  });

  it("does not discard class plans when only a PROGRAMA file matches a weak keyword", async () => {
    const candidates = await rankEvaluationCandidates({
      courseId: 3087,
      files: [
        {
          id: "programa",
          filename: "PROGRAMA INTELIGENCIA DE NEGOCIOS.pdf",
          textContent: "2026-09-14 2026-09-21",
          downloaded: true,
        },
        {
          id: "plan-docente",
          filename: "Inteligencia de negocios - Magby Salazar - 17152.pdf",
          textContent: "14-09-2026 21-09-2026 5% 29-09-2026 15%",
          downloaded: true,
        },
      ],
    });

    expect(candidates.map((c) => c.id)).toContain("plan-docente");
    expect(candidates.map((c) => c.id)).toContain("programa");
  });

  it("detects and parses abbreviated Spanish dates like 01-oct, 21-sept, and 07-ene", () => {
    const sample = "Taller 01-oct, Encuentro 21-sept, Final 07-ene";
    const signals = detectDateSignals(sample);

    expect(signals).toEqual(expect.arrayContaining(["01-oct", "21-sept", "07-ene"]));
    expect(parseDateSignalToKey("01-oct", 2026)).toBe(20261001);
    expect(parseDateSignalToKey("21-sept", 2026)).toBe(20260921);
    expect(parseDateSignalToKey("07-ene", 2027)).toBe(20270107);
  });
});

describe("optional AI description enrichment", () => {
  const aiConfig: AiProviderConfig = {
    provider: "openai",
    apiKey: "sk-test",
    model: "gpt-4o-mini",
  };

  it("does not call fetch when no evaluations have week-only descriptions", async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    const result = await enrichWeekOnlyDescriptionsWithAi(
      aiConfig,
      [
        {
          title: "Parcial 1",
          date: "2026-10-22",
          weightPercent: 15,
          notes: "Semana 6 — Unidades 1, 2 y 3",
          week: 6,
          hasWeekOnlyDescription: false,
          weekTopics: "Unidades 1, 2 y 3",
        },
      ],
      { fetchImpl },
    );

    expect(fetchImpl).not.toHaveBeenCalled();
    expect(result[0]?.notes).toBe("Semana 6 — Unidades 1, 2 y 3");
  });

  it("replaces only week-only descriptions when AI responds and preserves date/weight/title", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify([
                  { index: 0, description: "Semana 2: Ética hacker y CTI." },
                ]),
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const result = await extractEvaluationsWithOptionalAi(
      aiConfig,
      [{ id: "a", title: "Plan_Clase_Bolsillo_17088.pdf", content: FORMAT_A_SAMPLE }],
      { fetchImpl, referenceDate: new Date("2026-09-01T12:00:00Z") },
    );

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(result.ok).toBe(true);
    expect(result.ok ? result.evaluations[0] : undefined).toMatchObject({
      date: "2026-09-24",
      weightPercent: 9,
      title: "Resolución de problemas",
      notes: "Semana 2: Ética hacker y CTI.",
    });
    // Untouched by AI response -> keeps deterministic fallback
    expect(result.ok ? result.evaluations[1]?.notes : undefined).toBe("Semana 4");
  });

  it("works completely without AI when providerConfig is null", async () => {
    const result = await extractEvaluationsWithOptionalAi(
      null,
      [{ id: "a", title: "Plan_Clase_Bolsillo_17088.pdf", content: FORMAT_A_SAMPLE }],
      { referenceDate: new Date("2026-09-01T12:00:00Z") },
    );

    expect(result.ok).toBe(true);
    expect(result.ok ? result.evaluations : []).toHaveLength(4);
    expect(result.ok ? result.evaluations[0]?.notes : undefined).toBe("Semana 2");
  });

  it("returns an informative error when no pattern matches and AI is null", async () => {
    const result = await extractEvaluationsWithOptionalAi(null, [
      { id: "d", title: "Ingles IT Evals.pdf", content: FORMAT_D_NO_DATES },
    ]);

    expect(result.ok).toBe(false);
    expect(result.ok ? "" : result.error).toMatch(/No se encontraron evaluaciones/i);
  });

  it("enriches both title and description on explicit rescan when enrichTitleAndDescription is true", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify([
                  {
                    index: 0,
                    title: "Laboratorio 1: Ética y CTI - Ciberseguridad Ofensiva",
                    description: "Semana 2: Ética hacker, código de conducta y CTI.",
                  },
                ]),
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const result = await extractEvaluationsWithOptionalAi(
      aiConfig,
      [{ id: "a", title: "Plan_Clase_Bolsillo_17088.pdf", content: FORMAT_A_SAMPLE }],
      {
        fetchImpl,
        courseName: "Ciberseguridad Ofensiva",
        referenceDate: new Date("2026-09-01T12:00:00Z"),
        enrichTitleAndDescription: true,
      },
    );

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(result.ok).toBe(true);
    expect(result.ok ? result.evaluations[0] : undefined).toMatchObject({
      date: "2026-09-24",
      weightPercent: 9,
      title: "Laboratorio 1: Ética y CTI",
      notes: "Semana 2: Ética hacker, código de conducta y CTI.",
    });
    // Untouched index falls back to deterministic values
    expect(result.ok ? result.evaluations[1] : undefined).toMatchObject({
      date: "2026-10-08",
      weightPercent: 9,
      title: "Resolución de problemas",
      notes: "Semana 4",
    });
  });

  it("short-circuits with no-future-evaluations error even when AI is configured if all deterministic evaluations are in the past", async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    const result = await extractEvaluationsWithOptionalAi(
      aiConfig,
      [{ id: "a", title: "Plan_Clase_Bolsillo_17088.pdf", content: FORMAT_A_SAMPLE }],
      {
        fetchImpl,
        referenceDate: new Date("2027-02-01T12:00:00Z"),
        filterPastDates: true,
      },
    );

    expect(fetchImpl).not.toHaveBeenCalled();
    expect(result.ok).toBe(false);
    expect(result.ok ? "" : result.error).toMatch(/ya pasaron/i);
  });
});
