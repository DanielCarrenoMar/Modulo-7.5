import { describe, expect, it } from "vitest";
import { parseCanvasLinkHeader } from "./index.ts";

describe("Canvas Link header parser", () => {
  it("returns an empty object for null, undefined, or blank headers", () => {
    expect(parseCanvasLinkHeader(null)).toEqual({});
    expect(parseCanvasLinkHeader(undefined)).toEqual({});
    expect(parseCanvasLinkHeader("")).toEqual({});
    expect(parseCanvasLinkHeader("   ")).toEqual({});
  });

  it("extracts pagination relations while preserving query params and bookmark cursors", () => {
    const header = [
      '<https://modulo7.ucab.edu.ve/api/v1/courses?include[]=term&page=2&per_page=50>; rel="current"',
      '<https://modulo7.ucab.edu.ve/api/v1/courses?include[]=term&page=bookmark:WzEwMSwyXQ&per_page=50>; rel="next"',
      '<https://modulo7.ucab.edu.ve/api/v1/courses?include[]=term&page=1&per_page=50>; rel="prev"',
      '<https://modulo7.ucab.edu.ve/api/v1/courses?include[]=term&page=1&per_page=50>; rel="first"',
      '<https://modulo7.ucab.edu.ve/api/v1/courses?include[]=term&page=5&per_page=50>; rel="last"',
    ].join(", ");

    expect(parseCanvasLinkHeader(header)).toEqual({
      current: "https://modulo7.ucab.edu.ve/api/v1/courses?include[]=term&page=2&per_page=50",
      next: "https://modulo7.ucab.edu.ve/api/v1/courses?include[]=term&page=bookmark:WzEwMSwyXQ&per_page=50",
      prev: "https://modulo7.ucab.edu.ve/api/v1/courses?include[]=term&page=1&per_page=50",
      first: "https://modulo7.ucab.edu.ve/api/v1/courses?include[]=term&page=1&per_page=50",
      last: "https://modulo7.ucab.edu.ve/api/v1/courses?include[]=term&page=5&per_page=50",
    });
  });

  it("handles the last page cleanly without a next relation", () => {
    const header = [
      '<https://modulo7.ucab.edu.ve/api/v1/courses?page=3&per_page=50>; rel="current"',
      '<https://modulo7.ucab.edu.ve/api/v1/courses?page=2&per_page=50>; rel="prev"',
      '<https://modulo7.ucab.edu.ve/api/v1/courses?page=1&per_page=50>; rel="first"',
      '<https://modulo7.ucab.edu.ve/api/v1/courses?page=3&per_page=50>; rel="last"',
    ].join(", ");

    const links = parseCanvasLinkHeader(header);
    expect(links.next).toBeUndefined();
    expect(links.current).toBe("https://modulo7.ucab.edu.ve/api/v1/courses?page=3&per_page=50");
    expect(links.prev).toBe("https://modulo7.ucab.edu.ve/api/v1/courses?page=2&per_page=50");
  });

  it("tolerates extra link parameters and malformed segments without throwing", () => {
    const header = [
      "malformed-entry",
      '<https://modulo7.ucab.edu.ve/api/v1/assignments?page=2>; rel="next"; title="Next page"',
      '<>; rel="prev"',
    ].join(", ");

    expect(parseCanvasLinkHeader(header)).toEqual({
      next: "https://modulo7.ucab.edu.ve/api/v1/assignments?page=2",
    });
  });
});
