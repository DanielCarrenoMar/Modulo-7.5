import type { CanvasAssignment } from "@modulo7/shared";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { App } from "../../App.tsx";
import { createCanvasRepository } from "../../lib/canvas/canvasRepository.ts";
import { setStoredPat } from "../../lib/auth/canvasSession.ts";
import { mswServer } from "../../test/msw.ts";
import { validateAssignmentUploadFiles } from "./assignmentUploadValidation.ts";

function createTestFile(name: string, content: string, type: string): File {
  return Reflect.construct(File, [[content], name, { type }]) as File;
}

describe("multi-file assignment upload: allowed_extensions validation, client orchestration, and AssignmentDetailView UI", () => {
  describe("allowed_extensions validation", () => {
    it("accepts matching extensions case-insensitively and rejects disallowed files", () => {
      const files = [
        createTestFile("Informe.PDF", "%PDF-1.4", "application/pdf"),
        createTestFile("codigo.zip", "PK\x03\x04", "application/zip"),
        createTestFile("malware.exe", "MZ", "application/octet-stream"),
      ];

      const result = validateAssignmentUploadFiles(files, ["pdf", ".zip"]);

      expect(result.validFiles.map((f) => f.name)).toEqual(["Informe.PDF", "codigo.zip"]);
      expect(result.rejectedFiles).toHaveLength(1);
      expect(result.rejectedFiles[0]?.file.name).toBe("malware.exe");
    });

    it("accepts all files when allowed_extensions is omitted or empty", () => {
      const files = [
        createTestFile("notas.txt", "hola", "text/plain"),
        createTestFile("captura.png", "png", "image/png"),
      ];

      expect(validateAssignmentUploadFiles(files, undefined).validFiles).toHaveLength(2);
      expect(validateAssignmentUploadFiles(files, []).validFiles).toHaveLength(2);
    });
  });

  describe("Canvas client multi-file upload and consolidated submission", () => {
    it("pre-registers each file, uploads via POST /canvas/upload, and submits consolidated file_ids[]", async () => {
      const preRegisterCalls: string[] = [];
      const uploadCalls: string[] = [];
      let submissionPayload: unknown = null;

      const appendSpy = vi.spyOn(FormData.prototype, "append");

      mswServer.use(
        http.post(
          "*/canvas/api/v1/courses/101/assignments/5001/submissions/self/files",
          async ({ request }) => {
            const body = (await request.json()) as { name?: string };
            const idx = preRegisterCalls.length + 1;
            preRegisterCalls.push(body.name ?? `file-${idx}`);
            return HttpResponse.json({
              upload_url: `https://instructure-uploads.s3.amazonaws.com/slot-${idx}`,
              upload_params: { key: `slot-${idx}` },
              file_param: "file",
            });
          },
        ),
        http.post("*/canvas/upload", async () => {
          // Vitest 5.1 + jsdom 31 throws on request.formData() for jsdom Blobs; read appended upload_url via spy.
          const uploadUrlCall = appendSpy.mock.calls.findLast(([name]) => name === "upload_url");
          uploadCalls.push(String(uploadUrlCall?.[1] ?? ""));
          const id = uploadCalls.length === 1 ? 8001 : 8002;
          return HttpResponse.json({ id, display_name: `archivo-${uploadCalls.length}.pdf` });
        }),
        http.post(
          "*/canvas/api/v1/courses/101/assignments/5001/submissions",
          async ({ request }) => {
            submissionPayload = await request.json();
            return HttpResponse.json({
              id: 9901,
              assignment_id: 5001,
              score: null,
              grade: null,
              graded_at: null,
              submitted_at: "2026-05-10T15:00:00Z",
              workflow_state: "submitted",
            });
          },
        ),
      );

      const client = createCanvasRepository("pat-ucab-valid-token-123");
      const file1 = createTestFile("parte1.pdf", "%PDF-1", "application/pdf");
      const file2 = createTestFile("parte2.pdf", "%PDF-2", "application/pdf");

      const confirmedIds: number[] = [];
      for (const file of [file1, file2]) {
        const pre = await client.preRegisterAssignmentFileUpload(101, 5001, {
          name: file.name,
          size: file.size,
          contentType: file.type,
        });
        const confirmed = await client.uploadFileToStorage(
          pre.upload_url,
          pre.upload_params,
          file,
          pre.file_param,
        );
        confirmedIds.push(confirmed.id);
      }

      const submission = await client.submitAssignmentFiles(101, 5001, confirmedIds);

      expect(preRegisterCalls).toEqual(["parte1.pdf", "parte2.pdf"]);
      expect(uploadCalls).toEqual([
        "https://instructure-uploads.s3.amazonaws.com/slot-1",
        "https://instructure-uploads.s3.amazonaws.com/slot-2",
      ]);
      appendSpy.mockRestore();
      expect(submission.workflow_state).toBe("submitted");
      expect(submissionPayload).toEqual({
        submission: {
          submission_type: "online_upload",
          file_ids: [8001, 8002],
        },
      });
    });
  });

  describe("AssignmentDetailView multi-file UI", () => {
    it("allows simultaneous multi-file selection, queue management, extension validation, and consolidated submission", async () => {
      const user = userEvent.setup();
      setStoredPat("pat-ucab-valid-token-123");

      const uploadableAssignment: CanvasAssignment = {
        id: 5001,
        course_id: 101,
        name: "Entrega Multiarchivo: Arquitectura",
        description: "<p>Sube el informe y los diagramas.</p>",
        due_at: "2026-12-20T23:59:00Z",
        lock_at: null,
        points_possible: 20,
        submission_types: ["online_upload"],
        allowed_extensions: ["pdf", "zip"],
        html_url: "https://modulo7.ucab.edu.ve/courses/101/assignments/5001",
        updated_at: "2026-05-01T10:00:00Z",
        published: true,
      };

      let submittedFileIds: number[] = [];
      let uploadCounter = 0;

      mswServer.use(
        http.get("*/canvas/api/v1/courses/101/assignments", () =>
          HttpResponse.json([uploadableAssignment]),
        ),
        http.post(
          "*/canvas/api/v1/courses/101/assignments/5001/submissions/self/files",
          async () => {
            uploadCounter += 1;
            return HttpResponse.json({
              upload_url: `https://instructure-uploads.s3.amazonaws.com/u-${uploadCounter}`,
              upload_params: { key: `k-${uploadCounter}` },
              file_param: "file",
            });
          },
        ),
        http.post("*/canvas/upload", async () =>
          HttpResponse.json({
            id: 7000 + uploadCounter,
            display_name: `doc-${uploadCounter}.pdf`,
          }),
        ),
        http.post(
          "*/canvas/api/v1/courses/101/assignments/5001/submissions",
          async ({ request }) => {
            const payload = (await request.json()) as {
              submission?: { file_ids?: number[] };
            };
            submittedFileIds = payload.submission?.file_ids ?? [];
            return HttpResponse.json({
              id: 888,
              assignment_id: 5001,
              score: null,
              grade: null,
              graded_at: null,
              submitted_at: "2026-05-10T18:00:00Z",
              workflow_state: "submitted",
            });
          },
        ),
      );

      window.history.replaceState({}, "", "/courses/101/assignments/5001");
      render(<App />);

      await screen.findByText("Entrega Multiarchivo: Arquitectura");
      expect(screen.getByText("Intentos: 0 (ilimitados)")).toBeInTheDocument();

      const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement | null;
      expect(fileInput).not.toBeNull();
      expect(fileInput?.multiple).toBe(true);

      const file1 = createTestFile("informe.pdf", "%PDF-1", "application/pdf");
      const file2 = createTestFile("anexos.zip", "PK\x03\x04", "application/zip");
      const file3 = createTestFile("extra.pdf", "%PDF-3", "application/pdf");

      await user.upload(fileInput!, [file1, file2]);
      expect(await screen.findByText("informe.pdf")).toBeInTheDocument();
      expect(await screen.findByText("anexos.zip")).toBeInTheDocument();

      // Add another file to queue and remove one before submitting
      await user.upload(fileInput!, [file3]);
      expect(await screen.findByText("extra.pdf")).toBeInTheDocument();

      const removeButtons = screen.getAllByRole("button", { name: /eliminar|quitar/i });
      expect(removeButtons.length).toBeGreaterThanOrEqual(3);
      await user.click(removeButtons[1]!);
      expect(screen.queryByText("anexos.zip")).toBeNull();

      await user.click(screen.getByRole("button", { name: /enviar entrega|entregar/i }));

      await waitFor(() => {
        expect(submittedFileIds).toHaveLength(2);
      });
    });

    it("keeps ExternalRedirectCard and hides multi-file upload UI when assignment is locked or not online_upload", async () => {
      setStoredPat("pat-ucab-valid-token-123");

      const lockedAssignment: CanvasAssignment = {
        id: 5002,
        course_id: 101,
        name: "Tarea Bloqueada",
        description: "<p>Plazo cerrado.</p>",
        due_at: "2025-01-10T23:59:00Z",
        lock_at: "2025-01-11T00:00:00Z",
        points_possible: 20,
        submission_types: ["online_upload"],
        html_url: "https://modulo7.ucab.edu.ve/courses/101/assignments/5002",
        updated_at: "2025-01-01T10:00:00Z",
        published: true,
      };

      mswServer.use(
        http.get("*/canvas/api/v1/courses/101/assignments", () =>
          HttpResponse.json([lockedAssignment]),
        ),
      );

      window.history.replaceState({}, "", "/courses/101/assignments/5002");
      render(<App />);

      await screen.findByText("Tarea Bloqueada");
      expect(document.querySelector('input[type="file"]')).toBeNull();
      expect(screen.getByRole("link", { name: /módulo 7/i })).toHaveAttribute(
        "href",
        "https://modulo7.ucab.edu.ve/courses/101/assignments/5002",
      );
    });

    it("accepts files dropped anywhere on the window and displays the latest submission with date and attachments", async () => {
      setStoredPat("valid-pat-token");

      const assignmentWithSubmission: CanvasAssignment = {
        id: 5003,
        course_id: 101,
        name: "Proyecto con Entrega Previa",
        description: "<p>Sube la versión final.</p>",
        due_at: "2099-05-10T23:59:00Z",
        points_possible: 20,
        submission_types: ["online_upload"],
        allowed_extensions: ["pdf"],
        allowed_attempts: 3,
        html_url: "https://modulo7.ucab.edu.ve/courses/101/assignments/5003",
        updated_at: "2026-04-01T10:00:00Z",
        published: true,
        submission: {
          id: 88001,
          assignment_id: 5003,
          attempt: 1,
          score: null,
          grade: null,
          graded_at: null,
          submitted_at: "2026-12-16T15:30:00Z",
          workflow_state: "submitted",
          attachments: [
            {
              id: 301,
              display_name: "borrador-v1.pdf",
              filename: "borrador-v1.pdf",
              "content-type": "application/pdf",
              url: "https://modulo7.ucab.edu.ve/files/301/download",
              size: 2048,
            },
          ],
        },
      };

      mswServer.use(
        http.get("*/canvas/api/v1/courses/101/assignments", () =>
          HttpResponse.json([assignmentWithSubmission]),
        ),
      );

      window.history.replaceState({}, "", "/courses/101/assignments/5003");
      render(<App />);

      await screen.findByText("Proyecto con Entrega Previa");

      expect(screen.getByText("Intentos: 1 de 3")).toBeInTheDocument();
      expect(screen.getByText("Última entrega")).toBeInTheDocument();
      expect(screen.getByText(/Fecha de entrega:/i)).toBeInTheDocument();
      const attachmentLink = screen.getByRole("link", { name: "borrador-v1.pdf" });
      expect(attachmentLink).toHaveAttribute(
        "href",
        "https://modulo7.ucab.edu.ve/files/301/download",
      );

      const droppedFile = createTestFile("entrega-final.pdf", "%PDF-1.7", "application/pdf");
      const dataTransfer = {
        types: ["Files"],
        files: [droppedFile],
      };

      fireEvent.dragEnter(window, { dataTransfer });
      expect(screen.getByText("Suelta los archivos aquí")).toBeInTheDocument();

      fireEvent.drop(window, { dataTransfer });
      expect(screen.queryByText("Suelta los archivos aquí")).not.toBeInTheDocument();
      expect(await screen.findByText("entrega-final.pdf")).toBeInTheDocument();
    });
  });
});
