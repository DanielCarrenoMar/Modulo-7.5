import { describe, expect, it } from "vitest";
import { fixtureAssignmentsByCourse } from "./fixtures/canvas.ts";
import { convertScoreStatisticsToBase20, formatBase20, toBase20 } from "./index.ts";

function requireDefined<T>(value: T | undefined, message: string): T {
  if (value === undefined) {
    throw Error(message);
  }
  return value;
}

describe("base-20 grading utilities", () => {
  it("converts valid scores accurately without premature rounding", () => {
    expect(toBase20(87.5, 100)).toBe(17.5);
    expect(toBase20(15, 20)).toBe(15);
    expect(toBase20(100, 100)).toBe(20);
    expect(toBase20(0, 100)).toBe(0);
    expect(toBase20(10, 30)).toBeCloseTo(20 / 3, 6);
  });

  it("returns null for nullish, zero/negative points_possible, negative scores, or non-finite inputs", () => {
    expect(toBase20(null, 100)).toBeNull();
    expect(toBase20(undefined, 100)).toBeNull();
    expect(toBase20(15, null)).toBeNull();
    expect(toBase20(15, undefined)).toBeNull();
    expect(toBase20(15, 0)).toBeNull();
    expect(toBase20(15, -20)).toBeNull();
    expect(toBase20(-5, 20)).toBeNull();
    expect(toBase20(Number.NaN, 20)).toBeNull();
    expect(toBase20(15, Number.POSITIVE_INFINITY)).toBeNull();
  });

  it("formats base-20 scores to two decimal places or renders a safe fallback", () => {
    expect(formatBase20(17.5)).toBe("17.50 / 20");
    expect(formatBase20(0)).toBe("0.00 / 20");
    expect(formatBase20(20 / 3)).toBe("6.67 / 20");
    expect(formatBase20(null)).toBe("Sin calificación");
    expect(formatBase20(undefined)).toBe("Sin calificación");
    expect(formatBase20(Number.NaN)).toBe("Sin calificación");
    expect(formatBase20(null, "Completo/Incompleto")).toBe("Completo/Incompleto");
  });

  it("converts Canvas score_statistics from fixtures to base 20", () => {
    const gradedAssignment = requireDefined(
      fixtureAssignmentsByCourse[101]?.[0],
      "Expected graded fixture assignment",
    );
    const converted = convertScoreStatisticsToBase20(
      gradedAssignment.score_statistics,
      gradedAssignment.points_possible,
    );

    expect(converted).toEqual({
      min: 9,
      max: 19.6,
      mean: 15.2,
      lowerQ: 13,
      median: 15.6,
      upperQ: 17.6,
    });
  });

  it("preserves omitted quartile fields and rejects invalid statistics safely", () => {
    const partial = convertScoreStatisticsToBase20({ min: 10, max: 20, mean: 15 }, 20);
    expect(partial).toEqual({
      min: 10,
      max: 20,
      mean: 15,
    });
    expect(partial?.lowerQ).toBeUndefined();
    expect(partial?.median).toBeUndefined();
    expect(partial?.upperQ).toBeUndefined();

    expect(convertScoreStatisticsToBase20(null, 20)).toBeNull();
    expect(convertScoreStatisticsToBase20(undefined, 20)).toBeNull();
    expect(convertScoreStatisticsToBase20({ min: 10, max: 20, mean: 15 }, 0)).toBeNull();
    expect(convertScoreStatisticsToBase20({ min: 10, max: 20, mean: 15 }, null)).toBeNull();
    expect(convertScoreStatisticsToBase20({ min: -1, max: 20, mean: 15 }, 20)).toBeNull();
    expect(convertScoreStatisticsToBase20({ min: 10, max: Number.NaN, mean: 15 }, 20)).toBeNull();
  });
});
