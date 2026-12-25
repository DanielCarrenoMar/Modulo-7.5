import {
  cloneDefaultScheduleCustomization,
  type CustomScheduleBlock,
  type MatchedScheduleBlock,
} from "@modulo7/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  exportScheduleToPngBlob,
  shareOrDownloadSchedulePng,
  supportsHtmlInCanvas,
} from "./scheduleImageExporter.ts";

const SAMPLE_BLOCK: MatchedScheduleBlock = {
  id: "101-1-480-590",
  nrc: "101",
  courseName: "Ingeniería de Software II",
  professor: "Lárez Mata, Jesús",
  dayOfWeek: 1,
  startTime: "08:00",
  endTime: "09:50",
  startMinutes: 480,
  endMinutes: 590,
  room: "LBDAT",
  courseId: 101,
  canvasCourseName: "Ingeniería de Software II",
  matchSource: "nrc",
};

const SAMPLE_CUSTOM_BLOCK: CustomScheduleBlock = {
  id: "custom-1",
  title: "Tutorías",
  dayOfWeek: 3,
  startTime: "14:00",
  endTime: "15:30",
  startMinutes: 840,
  endMinutes: 930,
  room: "A2-301",
  secondaryText: "Prof. Pérez",
  color: "#10B981",
};

function createFake2DContext() {
  return {
    scale: vi.fn<(...args: unknown[]) => void>(),
    setTransform: vi.fn<(...args: unknown[]) => void>(),
    clearRect: vi.fn<(...args: unknown[]) => void>(),
    save: vi.fn<() => void>(),
    restore: vi.fn<() => void>(),
    beginPath: vi.fn<() => void>(),
    closePath: vi.fn<() => void>(),
    rect: vi.fn<(...args: unknown[]) => void>(),
    moveTo: vi.fn<(...args: unknown[]) => void>(),
    lineTo: vi.fn<(...args: unknown[]) => void>(),
    arc: vi.fn<(...args: unknown[]) => void>(),
    arcTo: vi.fn<(...args: unknown[]) => void>(),
    clip: vi.fn<() => void>(),
    fill: vi.fn<() => void>(),
    stroke: vi.fn<() => void>(),
    fillRect: vi.fn<(...args: unknown[]) => void>(),
    fillText: vi.fn<(...args: unknown[]) => void>(),
    setLineDash: vi.fn<(...args: unknown[]) => void>(),
    measureText: (text: string) => ({ width: text.length * 6 }),
    createRadialGradient: () => ({ addColorStop: vi.fn<(...args: unknown[]) => void>() }),
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    globalAlpha: 1,
    font: "",
    textAlign: "left",
    textBaseline: "top",
  };
}

describe("scheduleImageExporter", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    Reflect.deleteProperty(globalThis, "CanvasRenderingContext2D");
  });

  it("detects HTML-in-Canvas support accurately", () => {
    expect(supportsHtmlInCanvas()).toBe(false);
    class FakeContext2D {}
    Object.defineProperty(FakeContext2D.prototype, "drawElementImage", {
      value: vi.fn<(...args: unknown[]) => void>(),
      configurable: true,
    });
    Object.defineProperty(globalThis, "CanvasRenderingContext2D", {
      value: FakeContext2D,
      configurable: true,
    });
    expect(supportsHtmlInCanvas()).toBe(true);
  });

  it("falls back to Canvas 2D renderer when HTML-in-Canvas is not supported", async () => {
    const fakeCtx = createFake2DContext();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      fakeCtx as unknown as CanvasRenderingContext2D,
    );
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((cb) => {
      cb(new Blob(["png-bytes"], { type: "image/png" }));
    });

    const result = await exportScheduleToPngBlob({
      blocks: [SAMPLE_BLOCK],
      customBlocks: [SAMPLE_CUSTOM_BLOCK],
      customization: {
        ...cloneDefaultScheduleCustomization(),
        canvasTheme: "dark_themed",
        blockStyle: "solid",
        decorationPreset: "stars",
      },
      getCourseColor: () => "#3B82F6",
      pixelRatio: 2,
    });

    expect(result.method).toBe("canvas-2d");
    expect(result.blob.type).toBe("image/png");
    expect(fakeCtx.fillText).toHaveBeenCalledWith("HORA", expect.any(Number), expect.any(Number));
    expect(fakeCtx.fillText).toHaveBeenCalledWith(
      "Tutorías",
      expect.any(Number),
      expect.any(Number),
    );
  });

  it("uses native HTML-in-Canvas when drawElementImage is supported", async () => {
    const drawElementImage = vi.fn<(...args: unknown[]) => void>();
    class FakeContext2D {}
    Object.defineProperty(FakeContext2D.prototype, "drawElementImage", {
      value: drawElementImage,
      configurable: true,
    });
    Object.defineProperty(globalThis, "CanvasRenderingContext2D", {
      value: FakeContext2D,
      configurable: true,
    });

    const fakeCtx = {
      ...createFake2DContext(),
      drawElementImage,
    };
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      fakeCtx as unknown as CanvasRenderingContext2D,
    );
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((cb) => {
      cb(new Blob(["native-png"], { type: "image/png" }));
    });

    const source = document.createElement("div");
    source.innerHTML = `<div data-current-class="true"><span>En curso</span></div>`;

    const result = await exportScheduleToPngBlob({
      blocks: [SAMPLE_BLOCK],
      customBlocks: [],
      customization: cloneDefaultScheduleCustomization(),
      getCourseColor: () => "#3B82F6",
      sourceElement: source,
      pixelRatio: 2,
    });

    expect(result.method).toBe("html-in-canvas");
    expect(drawElementImage).toHaveBeenCalledTimes(1);
  });

  it("falls back to Canvas 2D when HTML-in-Canvas outputs only transparent pixels", async () => {
    const drawElementImage = vi.fn<(...args: unknown[]) => void>();
    class FakeContext2D {}
    Object.defineProperty(FakeContext2D.prototype, "drawElementImage", {
      value: drawElementImage,
      configurable: true,
    });
    Object.defineProperty(globalThis, "CanvasRenderingContext2D", {
      value: FakeContext2D,
      configurable: true,
    });

    const fakeCtx = {
      ...createFake2DContext(),
      drawElementImage,
      getImageData: vi.fn<(_x: number, _y: number, w: number) => { data: Uint8ClampedArray }>((_x: number, _y: number, w: number) => ({
        data: new Uint8ClampedArray(w * 4), // all alpha = 0 (transparent)
      })),
    };
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      fakeCtx as unknown as CanvasRenderingContext2D,
    );
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((cb) => {
      cb(new Blob(["fallback-png"], { type: "image/png" }));
    });

    const source = document.createElement("div");
    const result = await exportScheduleToPngBlob({
      blocks: [SAMPLE_BLOCK],
      customBlocks: [],
      customization: cloneDefaultScheduleCustomization(),
      getCourseColor: () => "#3B82F6",
      sourceElement: source,
      pixelRatio: 2,
    });

    expect(drawElementImage).toHaveBeenCalledTimes(1);
    expect(result.method).toBe("canvas-2d");
  });

  it("uses Web Share API when available and falls back to download otherwise", async () => {
    const blob = new Blob(["png"], { type: "image/png" });
    const shareMock = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
    const canShareMock = vi.fn<() => boolean>().mockReturnValue(true);

    Object.defineProperty(navigator, "share", { value: shareMock, configurable: true });
    Object.defineProperty(navigator, "canShare", { value: canShareMock, configurable: true });

    const shared = await shareOrDownloadSchedulePng(blob, "mi-horario.png");
    expect(shared).toBe("shared");
    expect(shareMock).toHaveBeenCalledTimes(1);

    canShareMock.mockReturnValue(false);
    const createObjectUrl = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:fake-url");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    const downloaded = await shareOrDownloadSchedulePng(blob, "mi-horario.png");
    expect(downloaded).toBe("downloaded");
    expect(createObjectUrl).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});
