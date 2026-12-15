import { useSyncExternalStore } from "react";

export interface ActiveDocumentPage {
  fileId: number;
  page: number;
  totalPages: number;
}

export interface ActiveDocumentState {
  fileId: number;
  displayName: string;
  blob: Blob;
  pdfPage: ActiveDocumentPage | null;
}

let currentActiveDocument: ActiveDocumentState | null = null;
const listeners = new Set<() => void>();

function notifyListeners(): void {
  for (const listener of listeners) {
    listener();
  }
}

export function getActiveDocument(): ActiveDocumentState | null {
  return currentActiveDocument;
}

export function subscribeActiveDocument(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useActiveDocument(): ActiveDocumentState | null {
  return useSyncExternalStore(subscribeActiveDocument, getActiveDocument, getActiveDocument);
}

export function setActiveDocument(doc: { fileId: number; displayName: string; blob: Blob }): void {
  if (
    currentActiveDocument &&
    currentActiveDocument.fileId === doc.fileId &&
    currentActiveDocument.displayName === doc.displayName &&
    currentActiveDocument.blob === doc.blob
  ) {
    return;
  }

  const preservedPage =
    currentActiveDocument?.pdfPage && currentActiveDocument.pdfPage.fileId === doc.fileId
      ? currentActiveDocument.pdfPage
      : null;

  currentActiveDocument = {
    fileId: doc.fileId,
    displayName: doc.displayName,
    blob: doc.blob,
    pdfPage: preservedPage,
  };
  notifyListeners();
}

export function setActiveDocumentPdfPage(pdfPage: ActiveDocumentPage): void {
  if (!currentActiveDocument || currentActiveDocument.fileId !== pdfPage.fileId) {
    return;
  }
  const prev = currentActiveDocument.pdfPage;
  if (
    prev &&
    prev.fileId === pdfPage.fileId &&
    prev.page === pdfPage.page &&
    prev.totalPages === pdfPage.totalPages
  ) {
    return;
  }

  currentActiveDocument = {
    ...currentActiveDocument,
    pdfPage,
  };
  notifyListeners();
}

export function clearActiveDocument(fileId?: number): void {
  if (!currentActiveDocument) {
    return;
  }
  if (fileId !== undefined && currentActiveDocument.fileId !== fileId) {
    return;
  }
  currentActiveDocument = null;
  notifyListeners();
}
