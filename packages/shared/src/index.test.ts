import { describe, expect, it } from "vitest";
import { ALLOWED_DOWNLOAD_HOST_PATTERNS } from "./index.ts";

describe("@modulo7/shared foundations", () => {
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
});
