// The Even Hub bridge. Carried over from Pinpoint, where it was proven in the official simulator: one
// write at a time, the first page is words only, any refused image drops the page back to words, and
// the exit dialog repaints behind itself. What changed: pages come from `hud.ts`, which can place up to
// four images on any screen.

import {
  AudioInputSource,
  CreateStartUpPageContainer,
  ImageContainerProperty,
  ImageRawDataUpdate,
  ImageRawDataUpdateResult,
  OsEventTypeList,
  RebuildPageContainer,
  StartUpPageCreateResult,
  TextContainerProperty,
  TextContainerUpgrade,
  waitForEvenAppBridge,
  type EvenAppBridge,
} from "@evenrealities/even_hub_sdk";
import { decodeInput, type Input } from "./events";
import type { Hud, ImageBox, TextBox } from "./hud";

function toTextContainers(boxes: readonly TextBox[]): TextContainerProperty[] {
  return boxes.map((box) => new TextContainerProperty({
    xPosition: box.x,
    yPosition: box.y,
    width: box.width,
    height: box.height,
    containerID: box.id,
    containerName: box.name,
    content: box.content,
    isEventCapture: box.capture ? 1 : 0,
    borderWidth: box.border ? 1 : 0,
    borderColor: 4,
    paddingLength: box.padding ?? (box.border ? 6 : 0),
    textColor: box.brightness,
  }));
}

function toImages(images: readonly ImageBox[]): ImageContainerProperty[] {
  return images.map((box) => new ImageContainerProperty({
    xPosition: box.x,
    yPosition: box.y,
    width: box.width,
    height: box.height,
    containerID: box.id,
    containerName: box.name,
  }));
}

export function createLayout(hud: Hud): CreateStartUpPageContainer {
  const text = toTextContainers(hud.text);
  const images = toImages(hud.images);
  return new CreateStartUpPageContainer({
    containerTotalNum: text.length + images.length,
    textObject: text,
    ...(images.length > 0 ? { imageObject: images } : {}),
  });
}

export function rebuildLayout(hud: Hud): RebuildPageContainer {
  const text = toTextContainers(hud.text);
  const images = toImages(hud.images);
  return new RebuildPageContainer({
    containerTotalNum: text.length + images.length,
    textObject: text,
    ...(images.length > 0 ? { imageObject: images } : {}),
  });
}

/** Which containers exist and where: any change needs a rebuild, not an in-place update. */
export function shapeOf(hud: Hud): string {
  const text = hud.text.map((box) => `${box.name}@${box.x},${box.y},${box.width}x${box.height}`).join(",");
  const images = hud.images.map((box) => `${box.name}@${box.x},${box.y},${box.width}x${box.height}`).join(",");
  return `${text}|${images}`;
}

export function textSignature(box: TextBox): string {
  return `${box.brightness}\u0000${box.content}`;
}

export function imageSignature(box: ImageBox): string {
  return JSON.stringify(box.cells);
}

/** Strip a page to words only: what the first frame and a refusing host get. */
export function wordsOnly(hud: Hud): Hud {
  return { text: hud.text, images: [] };
}

/**
 * One bridge write at a time. The SDK transport is asynchronous and the page can change while a
 * rebuild is in flight, so overlapping calls could interleave with containers being replaced. A failed
 * write must not stall the writes behind it.
 */
export class SerialWrites {
  private tail: Promise<unknown> = Promise.resolve();

  run<T>(task: () => Promise<T>): Promise<T> {
    const result = this.tail.then(task, task);
    this.tail = result.then(() => undefined, () => undefined);
    return result;
  }
}

export type ExitDialogStep = "ignore" | "repaint" | "close";

/**
 * The exit dialog inverts the foreground pair: ENTER means the dialog just appeared (the host already
 * cleared our page), EXIT means the user answered "No" (the dialog closed and the page is still blank).
 * Either way the page must be repainted; SYSTEM_EXIT/ABNORMAL_EXIT means the app is really going away.
 */
export function exitDialogStep(open: boolean, type: OsEventTypeList | undefined): ExitDialogStep {
  if (!open) return "ignore";
  if (type === OsEventTypeList.FOREGROUND_ENTER_EVENT || type === OsEventTypeList.FOREGROUND_EXIT_EVENT) return "repaint";
  if (type === OsEventTypeList.SYSTEM_EXIT_EVENT || type === OsEventTypeList.ABNORMAL_EXIT_EVENT) return "close";
  return "ignore";
}

export interface ConnectEvenOptions {
  bridge?: EvenAppBridge;
  /** Draws one image box to PNG bytes (base64). */
  rasterize?: (box: ImageBox) => Promise<string>;
  wordsHud?: () => Hud;
}

class ImageRejected extends Error {}

export async function connectEven(
  getHud: () => Hud,
  onInput: (input: Input) => void,
  setHostStatus: (message: string) => void,
  options: ConnectEvenOptions = {},
) {
  const bridge = options.bridge ?? await waitForEvenAppBridge();
  const rasterize = options.rasterize;
  let iconsAllowed = Boolean(rasterize);
  const noImages = (hud: Hud) => options.wordsHud?.() ?? wordsOnly(hud);
  const initial = noImages(getHud());
  const result = await bridge.createStartUpPageContainer(createLayout(initial));
  if (result !== StartUpPageCreateResult.success) throw new Error("Even Hub rejected the initial display");
  let shape = shapeOf(initial);
  let signatures = new Map(initial.text.map((box) => [box.name, textSignature(box)]));
  const imageSigs = new Map<string, string>();
  let exitDialogOpen = false;
  const writes = new SerialWrites();

  const effective = (hud: Hud): Hud => (iconsAllowed ? hud : noImages(hud));

  function repaint() {
    return writes.run(() => apply(effective(getHud()), true)).catch((error) => {
      console.error("[omotenashi] display", error);
      setHostStatus("Display update failed");
    });
  }

  const unsubscribe = bridge.onEvenHubEvent((event) => {
    const step = exitDialogStep(exitDialogOpen, event.sysEvent?.eventType);
    if (step === "repaint") {
      if (event.sysEvent?.eventType === OsEventTypeList.FOREGROUND_EXIT_EVENT) exitDialogOpen = false;
      void repaint();
    } else if (step === "close") {
      exitDialogOpen = false;
    }
    const input = decodeInput(event);
    if (input) onInput(input);
  });
  let lastWorn: boolean | undefined;
  const reportWear = (worn: boolean | undefined) => {
    if (typeof worn !== "boolean" || worn === lastWorn) return;
    lastWorn = worn;
    onInput({ kind: "wear", worn });
  };
  const unsubscribeWear = bridge.onDeviceStatusChanged?.((status) => reportWear(status.isWearing));
  void bridge.getDeviceInfo?.().then((info) => reportWear(info?.status.isWearing)).catch(() => undefined);
  if (typeof window !== "undefined") {
    window.addEventListener("pagehide", (event) => {
      if (event.persisted) return;
      unsubscribe();
      unsubscribeWear?.();
    });
  }
  setHostStatus("Glasses connected");

  async function sendImages(images: readonly ImageBox[]) {
    if (!rasterize) return;
    for (const box of images) {
      const sig = imageSignature(box);
      if (imageSigs.get(box.name) === sig) continue;
      const data = await rasterize(box);
      const outcome = await bridge.updateImageRawData(new ImageRawDataUpdate({ containerID: box.id, containerName: box.name, imageData: data }));
      if (outcome !== ImageRawDataUpdateResult.success) throw new ImageRejected(`Even Hub rejected image ${box.name}: ${String(outcome)}`);
      imageSigs.set(box.name, sig);
    }
  }

  async function rebuild(hud: Hud) {
    const ok = await bridge.rebuildPageContainer(rebuildLayout(hud));
    if (!ok) throw (hud.images.length ? new ImageRejected("Even Hub rejected the image layout") : new Error("Even Hub rejected the page rebuild"));
    shape = shapeOf(hud);
    signatures = new Map(hud.text.map((box) => [box.name, textSignature(box)]));
    imageSigs.clear();
  }

  async function applyOnce(hud: Hud, force: boolean) {
    const nextShape = shapeOf(hud);
    if (force || nextShape !== shape) {
      await rebuild(hud);
      await sendImages(hud.images);
      return;
    }
    for (const box of hud.text) {
      const next = textSignature(box);
      if (signatures.get(box.name) === next) continue;
      const ok = await bridge.textContainerUpgrade(new TextContainerUpgrade({
        containerID: box.id,
        containerName: box.name,
        content: box.content,
        textColor: box.brightness,
      }));
      if (!ok) throw new Error(`Even Hub rejected ${box.name}`);
      signatures.set(box.name, next);
    }
    await sendImages(hud.images);
  }

  async function apply(hud: Hud, force = false) {
    try {
      await applyOnce(hud, force);
    } catch (error) {
      if (!(error instanceof ImageRejected)) throw error;
      console.error("[omotenashi] icons", error);
      setHostStatus("Icons off: the glasses refused an image");
      iconsAllowed = false;
      await rebuild(noImages(hud));
    }
  }

  let latest: Hud | undefined;
  let scheduled = false;
  let lastRender = 0;

  function scheduleRender() {
    if (scheduled) return;
    scheduled = true;
    setTimeout(() => {
      void writes.run(async () => {
        const frame = latest;
        latest = undefined;
        if (frame) {
          lastRender = Date.now();
          await apply(effective(frame));
        }
      }).catch((error) => {
        console.error("[omotenashi] display", error);
        setHostStatus("Display update failed");
      }).finally(() => {
        scheduled = false;
        if (latest) scheduleRender();
      });
    }, Math.max(0, 200 - (Date.now() - lastRender)));
  }

  return {
    render(hud: Hud) {
      latest = hud;
      scheduleRender();
    },
    async exit() {
      exitDialogOpen = true;
      await writes.run(async () => {
        try {
          if (!await bridge.shutDownPageContainer(1)) setHostStatus("Exit could not open");
        } catch {
          setHostStatus("Exit could not open");
        }
      });
    },
    async mic(on: boolean) {
      try {
        return await bridge.audioControl(on, on ? AudioInputSource.Glasses : undefined);
      } catch {
        return false;
      }
    },
  };
}
