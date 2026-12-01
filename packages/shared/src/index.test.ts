import { describe, expect, it } from "vitest";
import { ALLOWED_DOWNLOAD_HOST_PATTERNS, MODULO7_ORIGIN, MODULO7_SETTINGS_URL } from "./index.ts";
import {
  fixtureAssignmentsByCourse,
  fixtureCourses,
  fixtureFilesByCourse,
  fixtureModulesByCourse,
} from "./fixtures/canvas.ts";

describe("@modulo7/shared foundations", () => {
  it("points exclusively to modulo7.ucab.edu.ve", () => {
    expect(MODULO7_ORIGIN).toBe("https://modulo7.ucab.edu.ve");
    expect(MODULO7_SETTINGS_URL).toBe(
      "https://modulo7.ucab.edu.ve/profile/settings#register_service_mount_point",
    );
  });

  it("includes strict download host patterns for Canvas and Instructure", () => {
    const matches = (host: string) =>
      ALLOWED_DOWNLOAD_HOST_PATTERNS.some((pattern) => pattern.test(host));

    expect(matches("modulo7.ucab.edu.ve")).toBe(true);
    expect(matches("ucab.instructure.com")).toBe(true);
    expect(matches("cluster99.canvas-user-content.com")).toBe(true);
    expect(matches("instructure-uploads.s3.amazonaws.com")).toBe(true);
    expect(matches("evil.example.com")).toBe(false);
    expect(matches("127.0.0.1")).toBe(false);
  });

  it("provides consistent Canvas fixtures for TDD suites", () => {
    const favorites = fixtureCourses.filter((course) => course.is_favorite);
    expect(favorites.length).toBeGreaterThanOrEqual(2);
    expect(fixtureModulesByCourse[101]?.[0]?.items?.length).toBeGreaterThan(0);
    expect(fixtureFilesByCourse[101]?.length).toBeGreaterThan(1);
    expect(fixtureAssignmentsByCourse[101]?.length).toBeGreaterThan(0);
  });
});
