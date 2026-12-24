import type { CanvasCourse } from "@modulo7/shared";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { CourseTabCard } from "./CourseTabCard.tsx";

const sampleCourse: CanvasCourse = {
  id: 42,
  name: "Cálculo Diferencial.",
  course_code: "202715-15462",
  is_favorite: true,
};

describe("CourseTabCard contrast on light and dark colors", () => {
  it("uses dark readable text and higher-contrast favorite star when the folder color is light", () => {
    render(
      <MemoryRouter>
        <CourseTabCard course={sampleCourse} color="#E6F5E0" isFavorite />
      </MemoryRouter>,
    );

    const title = screen.getByText("Cálculo Diferencial.");
    const subtitle = screen.getByText("202715-15462");
    const favoriteIndicator = screen.getByTestId("favorite-course-indicator-42");

    expect(title).toHaveClass("text-slate-900");
    expect(title).not.toHaveClass("text-white");
    expect(subtitle).toHaveClass("text-slate-900/75");
    expect(subtitle).not.toHaveClass("text-white/85");
    expect(favoriteIndicator).toHaveClass("text-amber-500");
  });

  it("keeps white text when the folder color is dark", () => {
    render(
      <MemoryRouter>
        <CourseTabCard course={sampleCourse} color="#3463A7" isFavorite />
      </MemoryRouter>,
    );

    const title = screen.getByText("Cálculo Diferencial.");
    const subtitle = screen.getByText("202715-15462");
    const favoriteIndicator = screen.getByTestId("favorite-course-indicator-42");

    expect(title).toHaveClass("text-white");
    expect(title).not.toHaveClass("text-slate-900");
    expect(subtitle).toHaveClass("text-white/85");
    expect(favoriteIndicator).toHaveClass("text-amber-300");
  });
});
