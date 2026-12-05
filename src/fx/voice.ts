// Pip's spoken voice. Uses the system's speech voices, pitched up into a few cute presets.
// Voices marked "online" are spoken by Google's servers, so the UI says so and Pip
// prefers voices that run on this device.

export type VoicePreset = { id: string; label: string; pitch: number; rate: number };
export const PRESETS: VoicePreset[] = [
  { id: "squeaky", label: "Squeaky", pitch: 1.9, rate: 1.12 },
  { id: "bubbly", label: "Bubbly", pitch: 1.55, rate: 1.08 },
  { id: "soft", label: "Soft", pitch: 1.3, rate: 0.92 },
  { id: "calm", label: "Calm", pitch: 1.0, rate: 0.95 },
];

export type VoiceSettings = { voiceName?: string; voicePitch?: number; voiceRate?: number };

const canSpeak = () => typeof speechSynthesis !== "undefined";

/** Voices load late in Chrome, so wait for them once. */
export const voices = (): Promise<SpeechSynthesisVoice[]> =>
  new Promise((res) => {
    if (!canSpeak()) return res([]);
    const now = speechSynthesis.getVoices();
    if (now.length) return res(now);
    const done = () => res(speechSynthesis.getVoices());
    speechSynthesis.addEventListener("voiceschanged", done, { once: true });
    setTimeout(done, 1500);
  });

// A lighter, younger-sounding voice pitches up better, so try these first.
const NICE = [/samantha/i, /zira/i, /aria/i, /jenny/i, /karen/i, /moira/i, /tessa/i, /female/i, /google us english/i, /english/i];

/** Pick the voice the user chose, or a nice on-device English one. */
export const pickVoice = (list: SpeechSynthesisVoice[], name?: string) => {
  if (name) { const v = list.find((v) => v.name === name); if (v) return v; }
  const en = list.filter((v) => /^en/i.test(v.lang));
  const local = en.filter((v) => v.localService);
  for (const pool of [local, en]) for (const re of NICE) { const v = pool.find((v) => re.test(v.name)); if (v) return v; }
  return local[0] ?? en[0] ?? list[0];
};

/** Make speech sound more like a little buddy: short sentences, no long lists of symbols. */
export const speakable = (t: string) => t.replace(/https?:\/\/\S+/g, "a link").replace(/[*_#`~>]/g, "").slice(0, 600);

export const speak = async (text: string, s: VoiceSettings) => {
  if (!canSpeak()) return;
  try {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(speakable(text));
    const v = pickVoice(await voices(), s.voiceName);
    if (v) { u.voice = v; u.lang = v.lang; }
    u.pitch = Math.min(2, Math.max(0, s.voicePitch ?? 1.55));
    u.rate = Math.min(1.6, Math.max(0.6, s.voiceRate ?? 1.08));
    speechSynthesis.speak(u);
  } catch {
    /* no voice on this system */
  }
};

export const hush = () => { if (canSpeak()) speechSynthesis.cancel(); };
