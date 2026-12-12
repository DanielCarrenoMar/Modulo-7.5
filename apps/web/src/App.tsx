import { QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { createBrowserRouter, createMemoryRouter, RouterProvider } from "react-router";
import { createQueryClient } from "./app/queryClient.ts";
import { createAppRoutes } from "./app/router.tsx";
import { ThemeProvider } from "./lib/theme/ThemeProvider.tsx";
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

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <RouterProvider router={router} />
        <ToastViewport />
      </ThemeProvider>
    </QueryClientProvider>
  );
}
