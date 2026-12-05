// Mixkit sound effects bundled in public/sounds. Decoded once, played through one gain node.

const FILES = ["pop", "boing", "blip", "chime", "whoosh", "squish", "sparkle", "correct", "wrong", "kiss", "yawn"] as const;
export type Sfx = (typeof FILES)[number];

let ac: AudioContext | null = null, master: GainNode | null = null, enabled = false;
const buf: Partial<Record<Sfx, AudioBuffer | "loading">> = {};

const ctx = () => {
  if (!ac) {
    ac = new AudioContext();
    master = ac.createGain();
    master.gain.value = 0.55;
    master.connect(ac.destination);
  }
  return ac;
};

const loadAll = () =>
  FILES.forEach((n) => {
    if (buf[n]) return;
    buf[n] = "loading";
    fetch(`/sounds/${n}.mp3`)
      .then((r) => r.arrayBuffer())
      .then((b) => ctx().decodeAudioData(b))
      .then((d) => (buf[n] = d))
      .catch(() => delete buf[n]);
  });

export const setSound = (on: boolean) => {
  enabled = on;
  if (on) loadAll();
};

export const play = (n: Sfx) => {
  if (!enabled) return;
  const b = buf[n];
  if (!b || b === "loading") return;
  try {
    const c = ctx();
    if (c.state === "suspended") void c.resume();
    const s = c.createBufferSource();
    s.buffer = b;
    s.connect(master!);
    s.start();
  } catch {
    /* sound is a nice-to-have */
  }
};
