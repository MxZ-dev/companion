// Mixkit sound effects bundled in public/sounds, decoded once and played through one gain node.
// To keep them cute, each one plays slightly sped up (higher and quicker), with a little random
// wobble so repeats don't sound copy-pasted. babble() makes soft little "words" while a
// speech bubble types out.

const FILES = ["pop", "boing", "blip", "chime", "whoosh", "squish", "sparkle", "correct", "wrong", "kiss", "yawn"] as const;
export type Sfx = (typeof FILES)[number];

// how much higher each sound plays (1 = original). Soft ones stay close to the original.
const CUTE: Partial<Record<Sfx, number>> = { pop: 1.35, boing: 1.3, blip: 1.4, squish: 1.35, kiss: 1.25, yawn: 1.25, whoosh: 1.15, chime: 1.12, sparkle: 1.12, correct: 1.15, wrong: 1.2 };

let ac: AudioContext | null = null, master: GainNode | null = null, enabled = false;
const buf: Partial<Record<Sfx, AudioBuffer | "loading">> = {};

const ctx = () => {
  if (!ac) {
    ac = new AudioContext();
    master = ac.createGain();
    master.gain.value = 0.5;
    master.connect(ac.destination);
  }
  if (ac.state === "suspended") void ac.resume();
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
    const s = c.createBufferSource();
    s.buffer = b;
    s.playbackRate.value = (CUTE[n] ?? 1.2) * (0.96 + Math.random() * 0.08);
    s.connect(master!);
    s.start();
  } catch {
    /* sound is a nice-to-have */
  }
};

/** One tiny round "boop": a sine that slides up a little, like a soft chirp. */
const boop = (c: AudioContext, at: number, freq: number, len: number) => {
  const o = c.createOscillator(), g = c.createGain();
  o.type = "sine";
  o.frequency.setValueAtTime(freq, at);
  o.frequency.exponentialRampToValueAtTime(freq * 1.25, at + len);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(0.16, at + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, at + len);
  o.connect(g).connect(master!);
  o.start(at);
  o.stop(at + len + 0.02);
};

let babbleUntil = 0;
/**
 * Soft babble for a speech bubble: one boop per word or two, on a cheerful scale,
 * rising at the end of a question. Capped so long answers don't chatter for ages.
 */
export const babble = (text: string, base = 620) => {
  if (!enabled) return;
  try {
    const c = ctx();
    const words = text.split(/\s+/).filter(Boolean).slice(0, 18);
    const SCALE = [1, 9 / 8, 5 / 4, 3 / 2, 5 / 3];
    let t = Math.max(c.currentTime + 0.02, babbleUntil);
    words.forEach((w, i) => {
      if (i % 2 && w.length < 4) return;
      const last = i === words.length - 1;
      const lift = last && /\?$/.test(text.trim()) ? 1.3 : 1;
      boop(c, t, base * SCALE[(i * 3 + w.length) % SCALE.length] * lift, 0.07 + Math.min(w.length, 8) * 0.004);
      t += 0.085 + Math.random() * 0.03;
    });
    babbleUntil = t;
  } catch {
    /* sound is a nice-to-have */
  }
};
