import { FrameStats } from "./frameStats";
import { readKeyboard } from "./keyboardCamera";
import { levelChangeFor, LevelSelector } from "./levelSelector";
import { AutoQuality, HIGHEST_QUALITY, readQualityMode } from "./quality";
import { RegionView } from "./regionView";
import type { WorkerMessage, WorkerRequest } from "./workerMessages";

const STATS_PERIOD_MS = 500;
const MAX_FRAME_SECONDS = 0.1;

function findElement<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (element === null) {
    throw new Error(`Missing element #${id}`);
  }
  return element as T;
}

const statusElement = findElement("status");
const statsElement = findElement("stats");

function setState(state: "loading" | "ready" | "error", message: string): void {
  // Keep showing the first error, since later ones are usually caused by it.
  if (document.body.dataset.state === "error") {
    return;
  }
  document.body.dataset.state = state;
  statusElement.textContent = message;
}

function trackHeldKeys(): ReadonlySet<string> {
  const heldCodes = new Set<string>();
  window.addEventListener("keydown", (event) => {
    if (!event.ctrlKey && !event.metaKey && !event.altKey) {
      heldCodes.add(event.code);
    }
  });
  window.addEventListener("keyup", (event) => heldCodes.delete(event.code));
  // Key releases are not reported while another window has focus.
  window.addEventListener("blur", () => heldCodes.clear());
  return heldCodes;
}

function loadRegion(view: RegionView): void {
  const worker = new Worker(new URL("./regionWorker.ts", import.meta.url), { type: "module" });
  const scheme = location.protocol === "https:" ? "wss" : "ws";
  const socket = new WebSocket(`${scheme}://${location.host}/ws`);
  socket.binaryType = "arraybuffer";

  const post = (request: WorkerRequest) =>
    worker.postMessage(request, request instanceof ArrayBuffer ? [request] : []);
  let startingLevel = 0;
  let levelCount = 0;
  let levelSelector: LevelSelector | undefined;
  window.addEventListener("keydown", (event) => {
    const change = levelChangeFor(event.code);
    // Leave browser shortcuts such as Ctrl+R and Ctrl+F alone.
    if (change !== 0 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      levelSelector?.move(change);
    }
  });

  const fail = (message: string) => {
    setState("error", message);
    socket.close();
  };

  socket.onmessage = (event: MessageEvent<ArrayBuffer>) => post(event.data);
  socket.onclose = () => setState("error", "Connection to the host was lost. Reload the page to reconnect.");

  worker.onerror = (event) => fail(`Could not load the region: ${event.message}`);
  worker.onmessage = (event: MessageEvent<WorkerMessage>) => {
    const message = event.data;
    switch (message.kind) {
      case "regionInfo":
        startingLevel = message.info.startingLevel;
        levelCount = message.info.size[2];
        view.showRegion(message.info);
        break;
      case "progress":
        setState("loading", `Loading region… ${Math.floor((100 * message.received) / message.total)}%`);
        break;
      case "blockMeshes":
        view.addBlock(message.meshes);
        break;
      case "complete":
        levelSelector = new LevelSelector(levelCount, startingLevel, (level) => post({ kind: "cut", level }));
        break;
      case "cutMeshes":
        view.showLevel(message.meshes);
        levelSelector?.onShown();
        setState("ready", "");
        break;
      case "error":
        fail(`Could not load the region: ${message.message}`);
        break;
    }
  };
}

async function start(): Promise<void> {
  // Add ?renderer=webgl to the address to compare against WebGPU.
  const forceWebGL = new URLSearchParams(location.search).get("renderer") === "webgl";
  const view = new RegionView(findElement<HTMLCanvasElement>("view"), forceWebGL, () =>
    setState("error", "The browser stopped the 3D view. Reload the page, or add ?renderer=webgl to the address."),
  );
  await view.initialize();

  // Add ?quality=high to the address to always use the highest quality.
  const autoQuality = readQualityMode(location.search) === "auto" ? new AutoQuality() : null;
  window.addEventListener("resize", () => {
    autoQuality?.reset();
    view.setQuality(autoQuality?.level ?? HIGHEST_QUALITY);
  });

  const heldCodes = trackHeldKeys();
  const frameStats = new FrameStats(STATS_PERIOD_MS);
  let previousTime: number | undefined;
  await view.renderer.setAnimationLoop((time: number) => {
    const frameMs = previousTime === undefined ? 0 : time - previousTime;
    previousTime = time;
    view.render(readKeyboard(heldCodes), Math.min(frameMs / 1000, MAX_FRAME_SECONDS));

    // Loading causes slow frames that say nothing about drawing speed.
    if (autoQuality !== null && document.body.dataset.state === "ready" && autoQuality.addFrame(frameMs)) {
      view.setQuality(autoQuality.level);
    }

    const summary = frameStats.add(frameMs);
    if (summary !== null) {
      const { drawCalls, triangles } = view.sceneStats;
      const { smoothEdges, resolutionScale } = autoQuality?.level ?? HIGHEST_QUALITY;
      statsElement.textContent = [
        `${summary.framesPerSecond.toFixed(0)} fps (worst frame ${summary.worstFrameMs.toFixed(1)} ms)`,
        `${triangles.toLocaleString("en")} triangles, ${drawCalls} draws`,
        `${view.backendName}, ${view.renderer.domElement.width} x ${view.renderer.domElement.height}`,
        `Quality ${autoQuality === null ? "high" : "auto"}: edge smoothing ${smoothEdges ? "on" : "off"}, ${resolutionScale * 100}% resolution`,
        `Level ${view.shownLevel + 1}`,
        `Looking at ${view.target.x.toFixed(0)}, ${view.target.y.toFixed(0)} ft`,
      ].join("\n");
    }
  });
  loadRegion(view);
}

start().catch((error: unknown) => {
  console.error(error);
  setState("error", `Could not start the 3D view: ${error instanceof Error ? error.message : String(error)}`);
});
