import { QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { createBrowserRouter, createMemoryRouter, RouterProvider } from "react-router";
import { createQueryClient } from "./app/queryClient.ts";
import { createAppRoutes } from "./app/router.tsx";
import { syncLibraryToMcpBridge } from "./lib/mcp/mcpSync.ts";
import { useMcpActiveDocumentSync } from "./lib/mcp/useMcpActiveDocumentSync.ts";
import { ThemeProvider } from "./lib/ui/theme/ThemeProvider.tsx";
import { ToastViewport } from "./component/toast/ToastViewport.tsx";

function createAppRouter() {
  const routes = createAppRoutes();
  if (import.meta.env.MODE === "test") {
    const initialPath = `${window.location.pathname}${window.location.search}`;
    return createMemoryRouter(routes, { initialEntries: [initialPath] });
  }
  return createBrowserRouter(routes);
}

export function App() {
  const [queryClient] = useState(() => createQueryClient());
  const [router] = useState(() => createAppRouter());
  useMcpActiveDocumentSync();

  useEffect(() => {
    if (import.meta.env.MODE === "test") {
      return;
    }
    const timer = window.setTimeout(() => {
      void syncLibraryToMcpBridge();
    }, 1500);
    return () => {
      window.clearTimeout(timer);
    };
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <RouterProvider router={router} />
        <ToastViewport />
      </ThemeProvider>
    </QueryClientProvider>
  );
}
