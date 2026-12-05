// Chrome's built-in AI (Gemini Nano, the Prompt API). It runs on the device, so nothing
// leaves the computer, and it needs no setup beyond a one-time download that Chrome does
// itself. Pip only starts that download after the user says yes.
// Docs: https://developer.chrome.com/docs/ai/prompt-api

type Avail = "unavailable" | "downloadable" | "downloading" | "available";
type LM = {
  availability(o?: object): Promise<Avail>;
  create(o?: object): Promise<{ promptStreaming(m: unknown): AsyncIterable<string>; destroy(): void }>;
};
const lm = () => (globalThis as unknown as { LanguageModel?: LM }).LanguageModel;

const TEXT = [{ type: "text", languages: ["en"] }];
const opts = (images: boolean) => ({
  expectedInputs: images ? [...TEXT, { type: "image" }] : TEXT,
  expectedOutputs: TEXT,
});

export type NanoState = { state: Avail; images: boolean };

/** Is Chrome's built-in model on this device, and can it look at pictures? */
export const nanoStatus = async (): Promise<NanoState> => {
  const L = lm();
  if (!L) return { state: "unavailable", images: false };
  try {
    const withImages = await L.availability(opts(true));
    if (withImages !== "unavailable") return { state: withImages, images: true };
  } catch { /* older Chrome: no image input */ }
  try {
    return { state: await L.availability(opts(false)), images: false };
  } catch {
    return { state: "unavailable", images: false };
  }
};

/** Start (or finish) the one-time download. Must be called from a click. Reports 0..1. */
export const nanoDownload = async (onProgress: (f: number) => void) => {
  const L = lm();
  if (!L) throw "Chrome's built-in AI isn't available on this device.";
  const { images } = await nanoStatus();
  const s = await L.create({
    ...opts(images),
    monitor(m: EventTarget) {
      m.addEventListener("downloadprogress", (e) => onProgress(Number((e as Event & { loaded: number }).loaded) || 0));
    },
  });
  s.destroy();
};

const blobOf = async (dataUrl: string) => (await fetch(dataUrl)).blob();

/** Ask the built-in model. Streams pieces of text to onText and returns the whole reply. */
export const nanoAsk = async (system: string, q: string, pngs: string[], onText: (t: string) => void) => {
  const L = lm()!;
  const { images } = await nanoStatus();
  if (pngs.length && !images) throw "nano-no-images";
  const s = await L.create({ ...opts(pngs.length > 0), initialPrompts: [{ role: "system", content: system }] });
  try {
    const content: { type: string; value: unknown }[] = [{ type: "text", value: q }];
    for (const p of pngs) content.push({ type: "image", value: await blobOf("data:image/png;base64," + p) });
    let full = "";
    for await (const chunk of s.promptStreaming([{ role: "user", content }])) {
      // newer Chrome streams new text only; older versions repeated the whole reply each time
      const piece = chunk.startsWith(full) && full ? chunk.slice(full.length) : chunk;
      full += piece;
      if (piece) onText(piece);
    }
    return full;
  } finally {
    s.destroy();
  }
};
