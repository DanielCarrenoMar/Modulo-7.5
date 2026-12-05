import { QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { BrowserRouter, MemoryRouter } from "react-router";
import { createQueryClient } from "./app/queryClient.ts";
import { AppRoutes } from "./app/router.tsx";
import { ThemeProvider } from "./lib/theme/ThemeProvider.tsx";
import { ToastViewport } from "./ui/toast/ToastViewport.tsx";

interface RouterShellProps {
  children: ReactNode;
}

function RouterShell({ children }: RouterShellProps) {
  if (import.meta.env.MODE === "test") {
    const initialPath = `${window.location.pathname}${window.location.search}`;
    return <MemoryRouter initialEntries={[initialPath]}>{children}</MemoryRouter>;
  }
  return <BrowserRouter>{children}</BrowserRouter>;
}

export function App() {
  const [queryClient] = useState(() => createQueryClient());

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <RouterShell>
          <AppRoutes />
        </RouterShell>
        <ToastViewport />
      </ThemeProvider>
    </QueryClientProvider>
  );
}
