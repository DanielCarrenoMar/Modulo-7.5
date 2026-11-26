import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { BrowserRouter, Route, Routes } from "react-router";
import { Modulo7Logo } from "./components/Modulo7Logo.tsx";

function HomePlaceholder() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 px-6 text-center">
      <Modulo7Logo className="h-14 w-14" />
      <h1 className="text-2xl font-semibold tracking-tight">Módulo 7</h1>
      <p className="text-sm text-[var(--text-secondary)]">
        Base del proyecto lista para desarrollo guiado por pruebas (TDD).
      </p>
    </main>
  );
}

export function App() {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            retry: false,
          },
        },
      }),
  );

  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          <Route path="*" element={<HomePlaceholder />} />
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
