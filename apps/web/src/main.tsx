import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { initCalendarSyncSubscribers } from "./app/calendarSyncSubscribers.ts";
import { tryRecoverFromChunkError } from "./lib/platform/chunkRecovery.ts";
import "./styles/app.css";

initCalendarSyncSubscribers();

window.addEventListener("vite:preloadError", (event) => {
  event.preventDefault();
  void tryRecoverFromChunkError(event.payload);
});

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw Error("Root element #root not found");
}

createRoot(rootElement).render(<App />);
