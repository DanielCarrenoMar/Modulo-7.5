import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useEffect, useRef } from "react";
import { describe, expect, it, vi } from "vitest";
import { DocumentFileViewer } from "./DocumentFileViewer.tsx";

const mockCommitPage = vi.fn<(page: string) => void>();
const mockSearchChange = vi.fn<(query: string) => void>();
const mockDocViewerMount = vi.fn<() => void>();

function MockDocViewer({ documents }: { documents: Array<{ fileType?: string }> }) {
  useEffect(() => {
    mockDocViewerMount();
  }, []);
  // Track committed React state separately from direct DOM `.value` assignments.
  const committedInputRef = useRef("1");
  const fileType = documents[0]?.fileType ?? "pdf";
  if (fileType !== "pdf") {
    return <div data-testid="mock-other-viewer" />;
  }

  return (
    <div className="rdv-pdf-container">
      <div className="rdv-pdf-controls">
        <input
          id="pdf-pagination-input"
          className="rdv-toolbar-page-input"
          defaultValue="1"
          onChange={(event) => {
            committedInputRef.current = event.target.value;
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              mockCommitPage(committedInputRef.current);
            }
          }}
          aria-label="Go to page"
        />
        <button
          id="pdf-toggle-pagination"
          className="rdv-toolbar-btn"
          title="Page mode"
          aria-label="Page mode"
          type="button"
        />
        <button
          id="pdf-search"
          className="rdv-toolbar-btn"
          title="Search"
          aria-label="Search"
          type="button"
        />
      </div>
      <div className="rdv-pdf-main-content" data-testid="pdf-scroll-container">
        <div className="rdv-search-bar">
          <input
            type="text"
            className="rdv-search-input"
            defaultValue=""
            onChange={(event) => mockSearchChange(event.target.value)}
            aria-label="Search in document"
          />
          <button
            type="button"
            className="rdv-toolbar-btn"
            title="Close search"
            aria-label="Close search"
          />
        </div>
        <div className="rdv-pdf-document">
          <div className="react-pdf__Page" data-page-number="1">
            Page 1
          </div>
          <div className="react-pdf__Page" data-page-number="2">
            Page 2
          </div>
          <div className="react-pdf__Page" data-page-number="3">
            Page 3
          </div>
        </div>
      </div>
    </div>
  );
}

vi.mock("@iamjariwala/react-doc-viewer", () => ({
  __esModule: true,
  DocViewerRenderers: [],
  default: MockDocViewer,
}));

function mockRect(top: number, height: number): DOMRect {
  return {
    x: 0,
    y: top,
    top,
    left: 0,
    right: 400,
    bottom: top + height,
    width: 400,
    height,
    toJSON: () => ({}),
  } as DOMRect;
}

describe("DocumentFileViewer visible page tracking", () => {
  it("updates the visible page indicator and toolbar page input when scrolling PDF pages", async () => {
    render(
      <DocumentFileViewer
        uri="blob:test-pdf"
        fileType="pdf"
        displayName="Apuntes.pdf"
        fileKind="pdf"
      />,
    );

    const scroller = screen.getByTestId("pdf-scroll-container");
    const page1 = scroller.querySelector<HTMLElement>('[data-page-number="1"]');
    const page2 = scroller.querySelector<HTMLElement>('[data-page-number="2"]');
    const page3 = scroller.querySelector<HTMLElement>('[data-page-number="3"]');
    const input = document.querySelector<HTMLInputElement>("#pdf-pagination-input");

    expect(page1).not.toBeNull();
    expect(page2).not.toBeNull();
    expect(page3).not.toBeNull();
    expect(input).not.toBeNull();

    let scrollOffset = 0;
    scroller.getBoundingClientRect = () => mockRect(0, 600);
    page1!.getBoundingClientRect = () => mockRect(0 - scrollOffset, 600);
    page2!.getBoundingClientRect = () => mockRect(600 - scrollOffset, 600);
    page3!.getBoundingClientRect = () => mockRect(1200 - scrollOffset, 600);

    fireEvent.scroll(scroller);

    await waitFor(() => {
      expect(screen.getByTestId("pdf-page-indicator")).toHaveTextContent("Pág. 1 / 3");
    });
    expect(input!.value).toBe("1");

    scrollOffset = 620;
    fireEvent.scroll(scroller);

    await waitFor(() => {
      expect(screen.getByTestId("pdf-page-indicator")).toHaveTextContent("Pág. 2 / 3");
    });
    expect(input!.value).toBe("2");

    scrollOffset = 1210;
    fireEvent.scroll(scroller);

    await waitFor(() => {
      expect(screen.getByTestId("pdf-page-indicator")).toHaveTextContent("Pág. 3 / 3");
    });
    expect(input!.value).toBe("3");
  });

  it("does not render the PDF page indicator for non-PDF files", () => {
    render(
      <DocumentFileViewer
        uri="blob:test-img"
        fileType="image/png"
        displayName="Foto.png"
        fileKind="image"
      />,
    );

    expect(screen.queryByTestId("pdf-page-indicator")).not.toBeInTheDocument();
  });

  it("syncs the current visible page to react-doc-viewer when switching to single-page mode", async () => {
    render(
      <DocumentFileViewer
        uri="blob:test-pdf"
        fileType="pdf"
        displayName="Apuntes.pdf"
        fileKind="pdf"
      />,
    );

    const scroller = screen.getByTestId("pdf-scroll-container");
    const page1 = scroller.querySelector<HTMLElement>('[data-page-number="1"]');
    const page2 = scroller.querySelector<HTMLElement>('[data-page-number="2"]');
    const page3 = scroller.querySelector<HTMLElement>('[data-page-number="3"]');
    const input = document.querySelector<HTMLInputElement>("#pdf-pagination-input");
    const toggleButton = document.querySelector<HTMLButtonElement>("#pdf-toggle-pagination");

    expect(page1).not.toBeNull();
    expect(page2).not.toBeNull();
    expect(page3).not.toBeNull();
    expect(input).not.toBeNull();
    expect(toggleButton).not.toBeNull();

    let scrollOffset = 620;
    scroller.getBoundingClientRect = () => mockRect(0, 600);
    page1!.getBoundingClientRect = () => mockRect(0 - scrollOffset, 600);
    page2!.getBoundingClientRect = () => mockRect(600 - scrollOffset, 600);
    page3!.getBoundingClientRect = () => mockRect(1200 - scrollOffset, 600);

    fireEvent.scroll(scroller);

    await waitFor(() => {
      expect(screen.getByTestId("pdf-page-indicator")).toHaveTextContent("Pág. 2 / 3");
    });

    mockCommitPage.mockClear();

    fireEvent.mouseDown(toggleButton!);

    await waitFor(() => {
      expect(mockCommitPage).toHaveBeenCalledWith("2");
    });
    expect(input!.value).toBe("2");
  });

  it("clears the PDF search query when closing search via button, toggle, or Escape", () => {
    render(
      <DocumentFileViewer
        uri="blob:test-pdf"
        fileType="pdf"
        displayName="Apuntes.pdf"
        fileKind="pdf"
      />,
    );

    const searchInput = document.querySelector<HTMLInputElement>(".rdv-search-input");
    const closeButton = document.querySelector<HTMLButtonElement>('button[title="Close search"]');
    const searchToggleButton = document.querySelector<HTMLButtonElement>("#pdf-search");

    expect(searchInput).not.toBeNull();
    expect(closeButton).not.toBeNull();
    expect(searchToggleButton).not.toBeNull();

    mockSearchChange.mockClear();
    fireEvent.change(searchInput!, { target: { value: "examen" } });
    expect(searchInput!.value).toBe("examen");

    fireEvent.mouseDown(closeButton!);
    expect(searchInput!.value).toBe("");
    expect(mockSearchChange).toHaveBeenLastCalledWith("");

    fireEvent.change(searchInput!, { target: { value: "parcial" } });
    fireEvent.mouseDown(searchToggleButton!);
    expect(searchInput!.value).toBe("");
    expect(mockSearchChange).toHaveBeenLastCalledWith("");

    fireEvent.change(searchInput!, { target: { value: "tema" } });
    fireEvent.keyDown(searchInput!, { key: "Escape" });
    expect(searchInput!.value).toBe("");
    expect(mockSearchChange).toHaveBeenLastCalledWith("");
  });

  it("focuses the PDF search input when clicking the search toolbar button", () => {
    render(
      <DocumentFileViewer
        uri="blob:test-pdf"
        fileType="pdf"
        displayName="Apuntes.pdf"
        fileKind="pdf"
      />,
    );

    const searchInput = document.querySelector<HTMLInputElement>(".rdv-search-input");
    const searchToggleButton = document.querySelector<HTMLButtonElement>("#pdf-search");

    expect(searchInput).not.toBeNull();
    expect(searchToggleButton).not.toBeNull();

    searchToggleButton!.focus();
    expect(document.activeElement).toBe(searchToggleButton);

    fireEvent.click(searchToggleButton!);
    expect(document.activeElement).toBe(searchInput);
  });

  it("remounts DocViewer when uri changes so PDF state reloads cleanly", () => {
    mockDocViewerMount.mockClear();
    const { rerender } = render(
      <DocumentFileViewer
        uri="blob:test-pdf-1"
        fileType="pdf"
        displayName="Apuntes.pdf"
        fileKind="pdf"
      />,
    );

    expect(mockDocViewerMount).toHaveBeenCalledTimes(1);

    rerender(
      <DocumentFileViewer
        uri="blob:test-pdf-2"
        fileType="pdf"
        displayName="Apuntes.pdf"
        fileKind="pdf"
      />,
    );

    expect(mockDocViewerMount).toHaveBeenCalledTimes(2);
  });
});
