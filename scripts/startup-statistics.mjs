import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";

const DEFAULT_PORT = 4173;
const DEFAULT_COLD_RUNS = 5;
const DEFAULT_WARM_RUNS = 3;

function parseArgs(argv) {
  let port = DEFAULT_PORT;
  let coldRuns = DEFAULT_COLD_RUNS;
  let warmRuns = DEFAULT_WARM_RUNS;
  let skipBuild = false;

  for (const arg of argv) {
    if (arg === "--no-build") {
      skipBuild = true;
    } else if (arg.startsWith("--port=")) {
      port = Number(arg.slice("--port=".length)) || DEFAULT_PORT;
    } else if (arg.startsWith("--cold=")) {
      coldRuns = Math.max(1, Number(arg.slice("--cold=".length)) || DEFAULT_COLD_RUNS);
    } else if (arg.startsWith("--warm=")) {
      warmRuns = Math.max(1, Number(arg.slice("--warm=".length)) || DEFAULT_WARM_RUNS);
    }
  }

  return { port, coldRuns, warmRuns, skipBuild };
}

function findBrowserPath() {
  if (process.env.CHROME_PATH && existsSync(process.env.CHROME_PATH)) {
    return process.env.CHROME_PATH;
  }

  const localAppData = process.env.LOCALAPPDATA;
  const candidates =
    process.platform === "win32"
      ? [
          "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
          "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
          localAppData && join(localAppData, "Google", "Chrome", "Application", "chrome.exe"),
          "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
          "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
          localAppData && join(localAppData, "imput", "Helium", "Application", "chrome.exe"),
          "C:\\Program Files\\imput\\Helium\\Application\\chrome.exe",
        ].filter(Boolean)
      : process.platform === "darwin"
        ? [
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
            "/Applications/Helium.app/Contents/MacOS/Helium",
          ]
        : [
            "/usr/bin/google-chrome",
            "/usr/bin/chromium",
            "/usr/bin/chromium-browser",
            "/usr/bin/microsoft-edge",
          ];

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }

  throw new Error("No se encontro Chrome ni Edge. Define CHROME_PATH con la ruta del ejecutable.");
}

function spawnPnpm(args, stdio) {
  if (process.platform === "win32") {
    return spawn("cmd.exe", ["/d", "/s", "/c", "pnpm", ...args], { stdio });
  }
  return spawn("pnpm", args, { stdio });
}

function runPnpm(args) {
  return new Promise((resolve, reject) => {
    const child = spawnPnpm(args, "inherit");
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`El comando "pnpm ${args.join(" ")}" fallo con codigo ${code}`));
      }
    });
  });
}

async function startPreviewServer(port) {
  const proc = spawnPnpm(
    [
      "--filter",
      "@modulo7/web",
      "preview",
      "--host",
      "127.0.0.1",
      "--port",
      String(port),
      "--strictPort",
    ],
    ["ignore", "pipe", "pipe"],
  );

  const targetUrl = `http://127.0.0.1:${port}/`;
  for (let i = 0; i < 40; i++) {
    if (proc.exitCode !== null) {
      throw new Error(`vite preview termino inesperadamente con codigo ${proc.exitCode}`);
    }
    try {
      const res = await fetch(targetUrl);
      if (res.ok) {
        return { proc, targetUrl };
      }
    } catch {
      // Server still starting
    }
    await new Promise((r) => setTimeout(r, 300));
  }

  stopProcessTree(proc);
  throw new Error(`Timeout esperando a vite preview en ${targetUrl}`);
}

function stopProcessTree(proc) {
  if (!proc || proc.pid === undefined) {
    return Promise.resolve();
  }
  if (process.platform === "win32") {
    return new Promise((resolve) => {
      const killer = spawn("taskkill", ["/pid", String(proc.pid), "/t", "/f"], {
        stdio: "ignore",
      });
      killer.on("error", () => resolve());
      killer.on("exit", () => resolve());
    });
  }
  proc.kill("SIGKILL");
  return Promise.resolve();
}

function cleanupTempDir(dir) {
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
  } catch {
    // On Windows, browser helper processes may briefly hold locks on temp profile files.
  }
}

function launchChrome(browserPath, userDataDir) {
  return new Promise((resolve, reject) => {
    const args = [
      "--headless=new",
      "--remote-debugging-port=0",
      `--user-data-dir=${userDataDir}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-background-networking",
      "--disable-extensions",
      "--disable-sync",
      "about:blank",
    ];
    const proc = spawn(browserPath, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stderr = "";
    const timeout = setTimeout(() => {
      proc.kill("SIGKILL");
      reject(new Error(`Timeout iniciando navegador. stderr: ${stderr}`));
    }, 15000);

    proc.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
      const match = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (match) {
        clearTimeout(timeout);
        resolve({ proc, browserWsUrl: match[1] });
      }
    });

    proc.on("error", (err) => {
      clearTimeout(timeout);
      reject(err);
    });
  });
}

class CDPClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.events = new Map();
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener("open", resolve);
      this.ws.addEventListener("error", reject);
    });
    this.ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id !== undefined) {
        const entry = this.pending.get(msg.id);
        if (entry) {
          this.pending.delete(msg.id);
          if (msg.error) {
            entry.reject(new Error(msg.error.message));
          } else {
            entry.resolve(msg.result);
          }
        }
      } else if (msg.method) {
        const handlers = this.events.get(msg.method) || [];
        for (const handler of handlers) {
          handler(msg.params);
        }
      }
    });
  }

  async send(method, params = {}) {
    await this.ready;
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  waitFor(method, timeoutMs = 20000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`Timeout esperando evento CDP ${method}`)),
        timeoutMs,
      );
      const list = this.events.get(method) || [];
      const handler = (params) => {
        clearTimeout(timer);
        const idx = list.indexOf(handler);
        if (idx >= 0) {
          list.splice(idx, 1);
        }
        resolve(params);
      };
      list.push(handler);
      this.events.set(method, list);
    });
  }

  close() {
    this.ws.close();
  }
}

async function getPageWsUrl(browserWsUrl) {
  const parsed = new URL(browserWsUrl);
  const res = await fetch(`http://127.0.0.1:${parsed.port}/json/list`);
  const targets = await res.json();
  const page = targets.find((t) => t.type === "page") || targets[0];
  if (!page) {
    throw new Error("No se encontro target de pagina en Chrome");
  }
  return page.webSocketDebuggerUrl;
}

async function runSingleNavigation(browserPath, userDataDir, targetUrl, waitAfterLoadMs = 500) {
  const { proc, browserWsUrl } = await launchChrome(browserPath, userDataDir);
  try {
    const pageWsUrl = await getPageWsUrl(browserWsUrl);
    const cdp = new CDPClient(pageWsUrl);
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");

    const loadPromise = cdp.waitFor("Page.loadEventFired");
    const wallStart = performance.now();
    await cdp.send("Page.navigate", { url: targetUrl });
    await loadPromise;
    await new Promise((r) => setTimeout(r, waitAfterLoadMs));
    const wallMs = performance.now() - wallStart - waitAfterLoadMs;

    const evalRes = await cdp.send("Runtime.evaluate", {
      returnByValue: true,
      awaitPromise: true,
      expression: `(async () => {
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const nav = performance.getEntriesByType("navigation")[0];
        const paints = performance.getEntriesByType("paint");
        const fcp = paints.find((p) => p.name === "first-contentful-paint")?.startTime ?? null;
        const fp = paints.find((p) => p.name === "first-paint")?.startTime ?? null;
        const resources = performance.getEntriesByType("resource");
        const totalTransfer =
          (nav?.transferSize ?? 0) + resources.reduce((sum, r) => sum + (r.transferSize || 0), 0);
        const totalDecoded =
          (nav?.decodedBodySize ?? 0) +
          resources.reduce((sum, r) => sum + (r.decodedBodySize || 0), 0);
        const swActive = Boolean(navigator.serviceWorker && navigator.serviceWorker.controller);
        return {
          ttfb: nav ? nav.responseStart - nav.requestStart : null,
          dcl: nav ? nav.domContentLoadedEventEnd : null,
          load: nav ? nav.loadEventEnd : null,
          fp,
          fcp,
          resourceCount: resources.length + 1,
          totalTransferBytes: totalTransfer,
          totalDecodedBytes: totalDecoded,
          swActive,
        };
      })()`,
    });

    cdp.close();
    const metrics = evalRes.result.value;
    metrics.wallMs = wallMs;
    return metrics;
  } finally {
    await stopProcessTree(proc);
    await new Promise((r) => setTimeout(r, 250));
  }
}

function summarizeMetric(runs, key) {
  const vals = runs
    .map((item) => item[key])
    .filter((val) => typeof val === "number" && Number.isFinite(val))
    .sort((a, b) => a - b);
  if (vals.length === 0) {
    return { min: "-", p50: "-", mean: "-", max: "-" };
  }
  const sum = vals.reduce((acc, v) => acc + v, 0);
  return {
    min: Number(vals[0].toFixed(1)),
    p50: Number(vals[Math.floor(vals.length * 0.5)].toFixed(1)),
    mean: Number((sum / vals.length).toFixed(1)),
    max: Number(vals[vals.length - 1].toFixed(1)),
  };
}

function buildRows(label, runs) {
  const metrics = [
    ["TTFB (ms)", "ttfb"],
    ["FP (ms)", "fp"],
    ["FCP (ms)", "fcp"],
    ["DCL (ms)", "dcl"],
    ["Load (ms)", "load"],
    ["Wall (ms)", "wallMs"],
  ];

  return metrics.map(([metricLabel, key]) => {
    const stats = summarizeMetric(runs, key);
    return {
      Escenario: label,
      Metrica: metricLabel,
      Min: stats.min,
      "p50 (Mediana)": stats.p50,
      Media: stats.mean,
      Max: stats.max,
    };
  });
}

async function main() {
  const { port, coldRuns, warmRuns, skipBuild } = parseArgs(process.argv.slice(2));
  const browserPath = findBrowserPath();

  if (!skipBuild) {
    console.log("Construyendo @modulo7/web...");
    await runPnpm(["--filter", "@modulo7/web", "build"]);
  }

  console.log(`Iniciando vite preview en puerto ${port}...`);
  const { proc: previewProc, targetUrl } = await startPreviewServer(port);

  try {
    console.log(`Ejecutando ${coldRuns} corridas en frio (cold start)...`);
    const coldResults = [];
    for (let i = 0; i < coldRuns; i++) {
      const dir = mkdtempSync(join(tmpdir(), "modulo7-cold-"));
      try {
        coldResults.push(await runSingleNavigation(browserPath, dir, targetUrl));
      } finally {
        cleanupTempDir(dir);
      }
    }

    console.log(`Ejecutando ${warmRuns} corridas en caliente (warm start)...`);
    const warmDir = mkdtempSync(join(tmpdir(), "modulo7-warm-"));
    const warmResults = [];
    try {
      // Primera navegacion para poblar cache y activar Service Worker
      await runSingleNavigation(browserPath, warmDir, targetUrl, 1200);
      for (let i = 0; i < warmRuns; i++) {
        warmResults.push(await runSingleNavigation(browserPath, warmDir, targetUrl, 500));
      }
    } finally {
      cleanupTempDir(warmDir);
    }

    console.log("\n=== Estadisticas de Arranque (@modulo7/web) ===");
    console.table([
      ...buildRows(`Cold (${coldRuns}x)`, coldResults),
      ...buildRows(`Warm (${warmRuns}x)`, warmResults),
    ]);

    const lastCold = coldResults[coldResults.length - 1];
    const lastWarm = warmResults[warmResults.length - 1];
    console.table([
      {
        Escenario: "Cold",
        Recursos: lastCold?.resourceCount ?? 0,
        "Transferido (KB)": Number(((lastCold?.totalTransferBytes ?? 0) / 1024).toFixed(1)),
        "Decodificado (KB)": Number(((lastCold?.totalDecodedBytes ?? 0) / 1024).toFixed(1)),
        "SW Activo": lastCold?.swActive ?? false,
      },
      {
        Escenario: "Warm",
        Recursos: lastWarm?.resourceCount ?? 0,
        "Transferido (KB)": Number(((lastWarm?.totalTransferBytes ?? 0) / 1024).toFixed(1)),
        "Decodificado (KB)": Number(((lastWarm?.totalDecodedBytes ?? 0) / 1024).toFixed(1)),
        "SW Activo": lastWarm?.swActive ?? false,
      },
    ]);
  } finally {
    stopProcessTree(previewProc);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
