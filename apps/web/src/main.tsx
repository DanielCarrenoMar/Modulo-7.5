import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { tryRecoverFromChunkError } from "./lib/pwa/chunkRecovery.ts";
import "./styles/app.css";

window.addEventListener("vite:preloadError", (event) => {
  event.preventDefault();
  void tryRecoverFromChunkError(event.payload);
});

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw Error("Root element #root not found");
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
