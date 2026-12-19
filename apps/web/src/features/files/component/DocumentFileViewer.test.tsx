import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useRef, useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { DocumentFileViewer } from "./DocumentFileViewer.tsx";

const mockCommitPage = vi.fn<(page: string) => void>();
const mockSearchChange = vi.fn<(query: string) => void>();
let mockStartSearchClosed = false;

function MockDocViewer({ documents }: { documents: Array<{ fileType?: string }> }) {
  // Track committed React state separately from direct DOM `.value` assignments.
  const committedInputRef = useRef("1");
  const [searchOpen, setSearchOpen] = useState(!mockStartSearchClosed);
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
          onMouseDown={() => {
            if (mockStartSearchClosed) {
              setSearchOpen((prev) => !prev);
            }
          }}
        />
      </div>
      <div className="rdv-pdf-main-content" data-testid="pdf-scroll-container">
        {searchOpen ? (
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
        ) : null}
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

    const scroller = await screen.findByTestId("pdf-scroll-container");
    const page1 = scroller.querySelector<HTMLElement>('[data-page-number="1"]');
    const page2 = scroller.querySelector<HTMLElement>('[data-page-number="2"]');
    const page3 = scroller.querySelector<HTMLElement>('[data-page-number="3"]');
    const input = screen.getByLabelText<HTMLInputElement>("Go to page");

    expect(page1).not.toBeNull();
    expect(page2).not.toBeNull();
    expect(page3).not.toBeNull();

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

    const scroller = await screen.findByTestId("pdf-scroll-container");
    const page1 = scroller.querySelector<HTMLElement>('[data-page-number="1"]');
    const page2 = scroller.querySelector<HTMLElement>('[data-page-number="2"]');
    const page3 = scroller.querySelector<HTMLElement>('[data-page-number="3"]');
    const input = screen.getByLabelText<HTMLInputElement>("Go to page");
    const toggleButton = screen.getByRole<HTMLButtonElement>("button", { name: "Page mode" });

    expect(page1).not.toBeNull();
    expect(page2).not.toBeNull();
    expect(page3).not.toBeNull();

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

  it("clears the PDF search query when closing search via button, toggle, or Escape", async () => {
    render(
      <DocumentFileViewer
        uri="blob:test-pdf"
        fileType="pdf"
        displayName="Apuntes.pdf"
        fileKind="pdf"
      />,
    );

    const searchInput = await screen.findByLabelText<HTMLInputElement>("Search in document");
    const closeButton = screen.getByRole<HTMLButtonElement>("button", { name: "Close search" });
    const searchToggleButton = screen.getByRole<HTMLButtonElement>("button", { name: "Search" });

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

  it("focuses the PDF search input when clicking the search toolbar button", async () => {
    render(
      <DocumentFileViewer
        uri="blob:test-pdf"
        fileType="pdf"
        displayName="Apuntes.pdf"
        fileKind="pdf"
      />,
    );

    const searchInput = await screen.findByLabelText<HTMLInputElement>("Search in document");
    const searchToggleButton = screen.getByRole<HTMLButtonElement>("button", { name: "Search" });

    searchToggleButton.focus();
    expect(document.activeElement).toBe(searchToggleButton);

    fireEvent.click(searchToggleButton);
    expect(document.activeElement).toBe(searchInput);
  });

  it("populates and focuses the PDF search input with selected text on Ctrl+F", async () => {
    render(
      <DocumentFileViewer
        uri="blob:test-pdf"
        fileType="pdf"
        displayName="Apuntes.pdf"
        fileKind="pdf"
      />,
    );

    const searchInput = await screen.findByLabelText<HTMLInputElement>("Search in document");
    const page1 = screen.getByText("Page 1");
    const textNode = page1.firstChild!;
    const selection = window.getSelection();
    const range = document.createRange();
    range.setStart(textNode, 0);
    range.setEnd(textNode, 4);
    selection?.removeAllRanges();
    selection?.addRange(range);

    mockSearchChange.mockClear();
    fireEvent.keyDown(document, { key: "f", ctrlKey: true });

    expect(searchInput.value).toBe("Page");
    expect(mockSearchChange).toHaveBeenLastCalledWith("Page");
    expect(document.activeElement).toBe(searchInput);

    selection?.removeAllRanges();
  });

  it("opens, populates, and focuses the PDF search input with selected text on Cmd+F (macOS)", async () => {
    mockStartSearchClosed = true;
    try {
      render(
        <DocumentFileViewer
          uri="blob:test-pdf"
          fileType="pdf"
          displayName="Apuntes.pdf"
          fileKind="pdf"
        />,
      );

      expect(screen.queryByLabelText("Search in document")).not.toBeInTheDocument();

      const page2 = await screen.findByText("Page 2");
      const textNode = page2.firstChild!;
      const selection = window.getSelection();
      const range = document.createRange();
      range.setStart(textNode, 0);
      range.setEnd(textNode, 6);
      selection?.removeAllRanges();
      selection?.addRange(range);

      mockSearchChange.mockClear();
      const event = new KeyboardEvent("keydown", {
        key: "f",
        metaKey: true,
        bubbles: true,
        cancelable: true,
      });
      document.dispatchEvent(event);

      expect(event.defaultPrevented).toBe(true);

      const searchInput = await screen.findByLabelText<HTMLInputElement>("Search in document");
      await waitFor(() => {
        expect(searchInput.value).toBe("Page 2");
      });
      expect(mockSearchChange).toHaveBeenLastCalledWith("Page 2");
      expect(document.activeElement).toBe(searchInput);

      selection?.removeAllRanges();
    } finally {
      mockStartSearchClosed = false;
    }
  });

  it("does not overwrite the search query when there is no selection inside the viewer", async () => {
    render(
      <div>
        <p data-testid="outside-text">Texto externo</p>
        <DocumentFileViewer
          uri="blob:test-pdf"
          fileType="pdf"
          displayName="Apuntes.pdf"
          fileKind="pdf"
        />
      </div>,
    );

    const searchInput = await screen.findByLabelText<HTMLInputElement>("Search in document");
    fireEvent.change(searchInput, { target: { value: "existente" } });

    const outsideText = screen.getByTestId("outside-text").firstChild!;
    const selection = window.getSelection();
    const range = document.createRange();
    range.setStart(outsideText, 0);
    range.setEnd(outsideText, 5);
    selection?.removeAllRanges();
    selection?.addRange(range);

    mockSearchChange.mockClear();
    fireEvent.keyDown(document, { key: "f", ctrlKey: true });

    expect(searchInput.value).toBe("existente");
    expect(mockSearchChange).not.toHaveBeenCalled();

    selection?.removeAllRanges();
  });

  it("focuses the existing search input on Cmd+F when no text is selected", async () => {
    render(
      <DocumentFileViewer
        uri="blob:test-pdf"
        fileType="pdf"
        displayName="Apuntes.pdf"
        fileKind="pdf"
      />,
    );

    const searchInput = await screen.findByLabelText<HTMLInputElement>("Search in document");
    fireEvent.change(searchInput, { target: { value: "previo" } });
    window.getSelection()?.removeAllRanges();

    const event = new KeyboardEvent("keydown", {
      key: "f",
      metaKey: true,
      bubbles: true,
      cancelable: true,
    });
    document.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    expect(searchInput.value).toBe("previo");
    expect(document.activeElement).toBe(searchInput);
  });
});
