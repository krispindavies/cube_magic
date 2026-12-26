import { CharacterLayer } from "./characterLayer";
import { Connection } from "./connection";
import { FrameStats } from "./frameStats";
import { CHARACTER_SIZES, currentUser, knownCharacters, type GameState, type KnownCharacter } from "./gameState";
import { shrinkImage } from "./imageScaling";
import { readKeyboard } from "./keyboardCamera";
import { levelChangeFor, LevelSelector } from "./levelSelector";
import type { RegionInfo, Vector3Tuple } from "./protocol";
import { AutoQuality, HIGHEST_QUALITY, loadQualityMode, saveQualityMode, type QualityMode } from "./quality";
import { RegionView } from "./regionView";
import { pickTile, VoxelGrid } from "./tilePicking";
import { CharacterSheets } from "./ui/characterSheets";
import { ContextMenu, type MenuItem } from "./ui/contextMenu";
import { createElement, findElement, isTyping } from "./ui/dom";
import { BOOK, GEAR, PERSON } from "./ui/icons";
import { JoinScreen } from "./ui/joinScreen";
import { SettingsPanel } from "./ui/settingsPanel";
import { SidePanel, type PanelTab } from "./ui/sidePanel";
import { TurnOrderBar } from "./ui/turnOrderBar";
import { canUseWebGpu, type AdapterSource } from "./webGpuSupport";
import type { WorkerMessage, WorkerRequest } from "./workerMessages";

const STATS_PERIOD_MS = 500;
const MAX_FRAME_SECONDS = 0.1;
const NOTICE_MS = 5000;
/** Pointer movement beyond this is a drag of the view, not a click. */
const CLICK_DISTANCE_PX = 5;

const statusElement = findElement("status");
const statsElement = findElement("stats");
const noticeElement = findElement("notice");

function setState(state: "loading" | "ready" | "error", message: string): void {
  // Keep showing the first error, since later ones are usually caused by it.
  if (document.body.dataset.state === "error") {
    return;
  }
  document.body.dataset.state = state;
  statusElement.textContent = message;
}

let noticeTimer: ReturnType<typeof setTimeout> | undefined;

/** Shows a short message that goes away by itself. */
function showNotice(message: string): void {
  noticeElement.textContent = message;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => {
    noticeElement.textContent = "";
  }, NOTICE_MS);
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function trackHeldKeys(): ReadonlySet<string> {
  const heldCodes = new Set<string>();
  window.addEventListener("keydown", (event) => {
    if (!event.ctrlKey && !event.metaKey && !event.altKey && !isTyping(event)) {
      heldCodes.add(event.code);
    }
  });
  window.addEventListener("keyup", (event) => heldCodes.delete(event.code));
  // Key releases are not reported while another window has focus.
  window.addEventListener("blur", () => heldCodes.clear());
  return heldCodes;
}

/** Connects the region, the game's state, and the user interface. */
class App {
  private readonly worker = new Worker(new URL("./regionWorker.ts", import.meta.url), { type: "module" });
  private readonly connection: Connection;
  private readonly joinScreen: JoinScreen;
  private readonly turnOrderBar: TurnOrderBar;
  private readonly settings: SettingsPanel;
  private readonly sheets: CharacterSheets;
  private readonly sheetsTab: PanelTab;
  private readonly sidePanel: SidePanel;
  private readonly contextMenu = new ContextMenu();
  private region: RegionInfo | null = null;
  private grid: VoxelGrid | null = null;
  private levelSelector: LevelSelector | null = null;
  private characterLayer: CharacterLayer | null = null;
  private state: GameState | null = null;
  /** The character that the next click on the map will place. */
  private placing: KnownCharacter | null = null;

  constructor(
    private readonly view: RegionView,
    canvas: HTMLCanvasElement,
    qualityMode: QualityMode,
    onQualityChange: (mode: QualityMode) => void,
  ) {
    this.connection = new Connection({
      onRegionMessage: (message) => this.postToWorker(message),
      onGameMessage: (message) => {
        switch (message.type) {
          case "lobby":
            this.joinScreen.setLobby(message);
            break;
          case "state":
            this.setGameState(message);
            break;
          case "error":
            if (this.joinScreen.isOpen) {
              this.joinScreen.showError(message.message);
            } else {
              showNotice(message.message);
            }
            break;
        }
      },
      onClose: () => setState("error", "Connection to the host was lost. Reload the page to reconnect."),
    });
    const send = this.connection.send.bind(this.connection);
    this.joinScreen = new JoinScreen(send);
    this.turnOrderBar = new TurnOrderBar(send, (id) => this.focusOnCharacter(id));
    this.settings = new SettingsPanel(send, qualityMode, onQualityChange);
    this.sheets = new CharacterSheets({
      send,
      chooseImage: (id, file) => void this.uploadImage(id, file),
      startPlacing: (character) => this.setPlacing(character),
    });
    this.sheetsTab = { title: "Characters", icon: PERSON, content: this.sheets.element };
    const rules = createElement("p", {}, "The searchable rules library will be added in a later version.");
    this.sidePanel = new SidePanel([
      { title: "Settings", icon: GEAR, content: this.settings.element },
      this.sheetsTab,
      { title: "Rules", icon: BOOK, content: rules },
    ]);

    this.worker.onerror = (event) => this.fail(`Could not load the region: ${event.message}`);
    this.worker.onmessage = (event: MessageEvent<WorkerMessage>) => this.handleWorkerMessage(event.data);
    view.onBeforeDraw = (camera) =>
      this.characterLayer?.update(camera, view.shownLevel, canvas.clientWidth, canvas.clientHeight);
    this.listenForKeys();
    this.listenForClicks(canvas);
  }

  private fail(message: string): void {
    setState("error", message);
    this.connection.close();
  }

  private postToWorker(request: WorkerRequest): void {
    this.worker.postMessage(request, request instanceof ArrayBuffer ? [request] : []);
  }

  private handleWorkerMessage(message: WorkerMessage): void {
    switch (message.kind) {
      case "regionInfo":
        this.region = message.info;
        this.view.showRegion(message.info);
        this.characterLayer = new CharacterLayer(this.view.scene, findElement("names"), message.info.voxelSize);
        if (this.state !== null) {
          this.characterLayer.setState(this.state);
        }
        break;
      case "progress":
        setState("loading", `Loading region… ${Math.floor((100 * message.received) / message.total)}%`);
        break;
      case "blockMeshes":
        this.view.addBlock(message.meshes);
        break;
      case "complete":
        if (this.region !== null) {
          this.grid = new VoxelGrid(this.region.size, message.voxelTypes);
          this.levelSelector = new LevelSelector(this.region.size[2], this.region.startingLevel, (level) =>
            this.postToWorker({ kind: "cut", level }),
          );
        }
        break;
      case "cutMeshes":
        this.view.showLevel(message.meshes);
        this.levelSelector?.onShown();
        setState("ready", "");
        break;
      case "error":
        this.fail(`Could not load the region: ${message.message}`);
        break;
    }
  }

  private setGameState(state: GameState): void {
    this.state = state;
    this.joinScreen.close();
    document.body.classList.add("joined");
    this.turnOrderBar.setState(state);
    this.settings.setState(state);
    this.sheets.setState(state);
    this.characterLayer?.setState(state);
  }

  private async uploadImage(characterId: number, file: File): Promise<void> {
    try {
      this.connection.uploadImage(characterId, await shrinkImage(file));
    } catch (error) {
      showNotice(describeError(error));
    }
  }

  private focusOnCharacter(id: number): void {
    const character = this.state === null ? undefined : knownCharacters(this.state).find((other) => other.id === id);
    if (character === undefined || character.position === null || this.region === null) {
      return;
    }
    const { position, size } = character;
    const { voxelSize } = this.region;
    const halfBase = CHARACTER_SIZES[size].baseFeet / 2;
    const level = this.view.shownLevel;
    const isShown = position[2] <= level + 1 && this.grid?.isOpenUpTo(position, level) === true;
    if (!isShown) {
      // One level above the floor shows the outlines of walls around the character.
      this.levelSelector?.show(position[2] + 1);
    }
    this.view.lookAt(
      position[0] * voxelSize[0] + halfBase,
      position[1] * voxelSize[1] + halfBase,
      position[2] * voxelSize[2],
    );
  }

  private setPlacing(character: KnownCharacter | null): void {
    this.placing = character;
    document.body.classList.toggle("placing", character !== null);
    findElement("hint").textContent =
      character === null ? "" : `Click the map to place ${character.name}, or press Esc to cancel`;
  }

  private placeCharacter(character: KnownCharacter, position: Vector3Tuple): void {
    this.connection.send({ type: "placeCharacter", character: character.id, position });
    this.setPlacing(null);
  }

  private listenForKeys(): void {
    window.addEventListener("keydown", (event) => {
      // Leave typing alone, and browser shortcuts such as Ctrl+R and Ctrl+F.
      if (isTyping(event) || event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }
      if (event.code === "Escape") {
        this.setPlacing(null);
      }
      const change = levelChangeFor(event.code);
      if (change !== 0) {
        event.preventDefault();
        this.levelSelector?.move(change);
      }
    });
  }

  /** Tells clicks apart from drags, which move the view. */
  private listenForClicks(canvas: HTMLCanvasElement): void {
    let down: PointerEvent | null = null;
    canvas.addEventListener("pointerdown", (event) => {
      // Clicking the map should take keyboard focus away from any form field.
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      down = event;
    });
    canvas.addEventListener("pointermove", (event) => {
      if (down !== null && Math.hypot(event.clientX - down.clientX, event.clientY - down.clientY) > CLICK_DISTANCE_PX) {
        down = null;
      }
    });
    canvas.addEventListener("pointerup", (event) => {
      const isClick = down !== null && down.button === event.button;
      down = null;
      if (!isClick || this.state === null) {
        return;
      }
      if (event.button === 0 && this.placing !== null) {
        const tile = this.pick(event).tile;
        if (tile === null) {
          showNotice("Characters must stand on open ground");
        } else {
          this.placeCharacter(this.placing, tile);
        }
      } else if (event.button === 2) {
        this.openContextMenu(event);
      }
    });
  }

  /** Finds the character or, if none is in front of it, the tile under the pointer. */
  private pick(event: PointerEvent): { character: KnownCharacter | null; tile: Vector3Tuple | null } {
    if (this.grid === null || this.region === null) {
      return { character: null, tile: null };
    }
    const raycaster = this.view.rayThrough(event.clientX, event.clientY);
    const { origin, direction } = raycaster.ray;
    const [sizeX, sizeY, sizeZ] = this.region.voxelSize;
    const hit = pickTile(
      this.grid,
      [origin.x / sizeX, origin.y / sizeY, origin.z / sizeZ],
      [direction.x / sizeX, direction.y / sizeY, direction.z / sizeZ],
      this.view.shownLevel,
    );
    const figure = this.characterLayer?.pick(raycaster) ?? null;
    const isInFront = figure !== null && (hit === null || figure.distance <= hit.distance);
    return { character: isInFront ? figure.character : null, tile: hit?.tile ?? null };
  }

  private openContextMenu(event: PointerEvent): void {
    const { character, tile } = this.pick(event);
    if (character !== null) {
      this.contextMenu.open(event.clientX, event.clientY, character.name, this.characterMenu(character));
    } else if (tile !== null) {
      this.contextMenu.open(event.clientX, event.clientY, "Empty tile", this.tileMenu(tile));
    }
  }

  private characterMenu(character: KnownCharacter): MenuItem[] {
    if (!character.canControl || this.state === null) {
      return [];
    }
    const items: MenuItem[] = [
      {
        label: "Open character sheet",
        run: () => {
          this.sidePanel.show(this.sheetsTab);
          this.sheets.reveal(character.id);
        },
      },
    ];
    const owner = this.state.users.find((user) => user.id === character.owner);
    if (currentUser(this.state).role === "gameMaster" && owner?.role === "gameMaster") {
      items.push({
        label: character.visible ? "Hide from players" : "Reveal to players",
        run: () => this.connection.send({ type: "setVisible", character: character.id, visible: !character.visible }),
      });
    }
    items.push({
      label: "Remove",
      run: () => this.connection.send({ type: "removeCharacter", character: character.id }),
    });
    return items;
  }

  private tileMenu(tile: Vector3Tuple): MenuItem[] {
    const available = this.state === null ? [] : knownCharacters(this.state);
    return [
      ...available
        .filter((character) => character.canControl && character.position === null)
        .map((character) => ({
          label: `Place ${character.name}`,
          run: () => this.placeCharacter(character, tile),
        })),
      { label: "New character…", run: () => this.sidePanel.show(this.sheetsTab) },
    ];
  }
}

async function start(): Promise<void> {
  // Add ?renderer=webgl to the address to compare against WebGPU.
  const wantsWebGL = new URLSearchParams(location.search).get("renderer") === "webgl";
  const { gpu } = navigator as { gpu?: AdapterSource };
  const forceWebGL = wantsWebGL || !(await canUseWebGpu(gpu));
  const canvas = findElement<HTMLCanvasElement>("view");
  const view = new RegionView(canvas, forceWebGL, () =>
    setState("error", "The browser stopped the 3D view. Reload the page, or add ?renderer=webgl to the address."),
  );
  await view.initialize();

  const createAutoQuality = (mode: QualityMode) => (mode === "auto" ? new AutoQuality() : null);
  let qualityMode = loadQualityMode(localStorage);
  let autoQuality = createAutoQuality(qualityMode);
  const applyQuality = () => view.setQuality(autoQuality?.level ?? HIGHEST_QUALITY);
  window.addEventListener("resize", () => {
    autoQuality?.reset();
    applyQuality();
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
      applyQuality();
    }

    const summary = frameStats.add(frameMs);
    if (summary !== null) {
      const { drawCalls, triangles } = view.sceneStats;
      const { smoothEdges, resolutionScale } = autoQuality?.level ?? HIGHEST_QUALITY;
      statsElement.textContent = [
        `${summary.framesPerSecond.toFixed(0)} fps (worst frame ${summary.worstFrameMs.toFixed(1)} ms)`,
        `${triangles.toLocaleString("en")} triangles, ${drawCalls} draws`,
        `${view.backendName}, ${view.renderer.domElement.width} x ${view.renderer.domElement.height}`,
        `Quality ${qualityMode}: edge smoothing ${smoothEdges ? "on" : "off"}, ${resolutionScale * 100}% resolution`,
        `Level ${view.shownLevel + 1}`,
        `Looking at ${view.target.x.toFixed(0)}, ${view.target.y.toFixed(0)} ft`,
      ].join("\n");
    }
  });

  new App(view, canvas, qualityMode, (mode) => {
    qualityMode = mode;
    saveQualityMode(localStorage, mode);
    autoQuality = createAutoQuality(mode);
    applyQuality();
  });
}

start().catch((error: unknown) => {
  console.error(error);
  setState("error", `Could not start the 3D view: ${describeError(error)}`);
});
