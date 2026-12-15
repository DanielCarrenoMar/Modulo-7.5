import { useEffect } from "react";
import { getActiveDocument, useActiveDocument } from "../files/activeDocumentStore.ts";
import {
  sendActiveDocumentPageToMcpBridge,
  sendActiveDocumentToMcpBridge,
  useMcpBridgeConfig,
} from "./mcpBridge.ts";

export function useMcpActiveDocumentSync(): void {
  const mcpBridgeConfig = useMcpBridgeConfig();
  const activeDoc = useActiveDocument();

  const activeFileId = activeDoc?.fileId ?? null;
  const activeDisplayName = activeDoc?.displayName ?? null;
  const activeBlob = activeDoc?.blob ?? null;
  const activePdfPage = activeDoc?.pdfPage ?? null;

  useEffect(() => {
    if (
      !mcpBridgeConfig.enabled ||
      !activeBlob ||
      activeDisplayName === null ||
      activeFileId === null ||
      !Number.isFinite(activeFileId)
    ) {
      return;
    }
    const controller = new AbortController();
    void sendActiveDocumentToMcpBridge({
      blob: activeBlob,
      displayName: activeDisplayName,
      fileId: activeFileId,
      baseUrl: mcpBridgeConfig.url,
      signal: controller.signal,
    }).then((sent) => {
      if (!sent) {
        return;
      }
      const currentPdfPage = getActiveDocument()?.pdfPage;
      if (currentPdfPage && currentPdfPage.fileId === activeFileId && currentPdfPage.page > 0) {
        void sendActiveDocumentPageToMcpBridge({
          fileId: activeFileId,
          page: currentPdfPage.page,
          totalPages: currentPdfPage.totalPages,
          baseUrl: mcpBridgeConfig.url,
          signal: controller.signal,
        });
      }
    });
    return () => {
      controller.abort();
    };
  }, [mcpBridgeConfig.enabled, mcpBridgeConfig.url, activeFileId, activeDisplayName, activeBlob]);

  useEffect(() => {
    if (
      !mcpBridgeConfig.enabled ||
      activeFileId === null ||
      !activePdfPage ||
      activePdfPage.fileId !== activeFileId ||
      activePdfPage.page <= 0
    ) {
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void sendActiveDocumentPageToMcpBridge({
        fileId: activeFileId,
        page: activePdfPage.page,
        totalPages: activePdfPage.totalPages,
        baseUrl: mcpBridgeConfig.url,
        signal: controller.signal,
      });
    }, 350);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [mcpBridgeConfig.enabled, mcpBridgeConfig.url, activeFileId, activePdfPage]);
}
