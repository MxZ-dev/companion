// Loose types for the ported character renderer (draw.js).
type Look = Record<string, any>;
type Opt = [string, string];
export const DEF: Look;
export const STATES: { id: string; label: string; when: string; fx: string; say: (name: string) => string }[];
export const PRESETS: [string, Look][];
export const ORBC: string[], HAIRC: string[], HOODC: string[], SKINS: string[];
export const OACCS: Opt[], FACES: Opt[], BODIES: Opt[], HAIRS: Opt[], EYES: Opt[], ACCS: Opt[];
export function figSvg(look: Look, state: string): string;
export function orbSvg(look: Look, state: string): string;
export function personSvg(look: Look, state: string): string;
export function mix(a: string, b: string, t: number): string;
