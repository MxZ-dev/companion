// Canvas particle effects, ported from the character sheet: sparkles, hearts,
// confetti, dust, z's, music notes and rings. Particles spawn from the edge of Pip's body.

export type Origin = { x: number; y: number; R: number };
type Kind = "sparkle" | "dot" | "heart" | "confetti" | "dust" | "z" | "note" | "ring";
type Opts = { delay?: number; stagger?: number; life?: number; r?: number; col?: string };
type P = {
  kind: Kind; x: number; y: number; vx: number; vy: number; g: number; drag: number; age: number; life: number;
  size: number; rot: number; vr: number; col: string; ph: number; sway: number; flip: number; r0?: number; ch?: string;
};

const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T>(a: T[]) => a[Math.floor(Math.random() * a.length)];
const CONF = ["#ff8fa3", "#ffd166", "#7fd4a8", "#a9d8f5", "#cdb8f2", "#ffffff"];
const INK = "#3b2f45";
const back = (t: number) => { const c = 1.70158; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };

export function particles(cv: HTMLCanvasElement, origin: (low: boolean) => Origin) {
  const g = cv.getContext("2d")!;
  let ps: P[] = [], raf = 0, last = 0, dpr = 1;

  const size = () => {
    dpr = Math.min(devicePixelRatio || 1, 2);
    cv.width = Math.round(cv.clientWidth * dpr);
    cv.height = Math.round(cv.clientHeight * dpr);
  };
  new ResizeObserver(size).observe(cv);
  size();

  const make = (kind: Kind, c: Origin, i: number, n: number, o: Opts): P => {
    const R = c.R;
    const p: P = { kind, x: c.x, y: c.y, vx: 0, vy: 0, g: 0, drag: 1, age: -(o.delay || 0) - (o.stagger || 0) * i, life: 1, size: 10, rot: 0, vr: 0, col: "#fff", ph: Math.random() * 6.28, sway: 0, flip: 0 };
    if (kind === "sparkle" || kind === "dot") {
      const a = (i / n) * 6.28 + rnd(-0.3, 0.3), sp = rnd(70, 170);
      p.x += Math.cos(a) * R; p.y += Math.sin(a) * R; p.vx = Math.cos(a) * sp; p.vy = Math.sin(a) * sp - 40;
      p.drag = 0.9; p.g = -20; p.life = rnd(0.8, 1.3); p.size = kind === "dot" ? rnd(2, 3.5) : rnd(6, 11);
      p.col = pick(["#ffd166", "#fff4c2", "#ffffff"]); p.vr = rnd(-3, 3);
    }
    if (kind === "heart") { p.x += rnd(-R * 0.8, R * 0.8); p.y -= R * 0.8; p.vx = rnd(-20, 20); p.vy = rnd(-100, -60); p.drag = 0.99; p.life = rnd(1.3, 1.8); p.size = rnd(8, 14); p.col = pick(["#ff6f91", "#ff8fab", "#ffb3c6"]); p.sway = rnd(10, 20); }
    if (kind === "confetti") { const a = rnd(-Math.PI * 0.88, -Math.PI * 0.12), sp = rnd(220, 420); p.x += rnd(-R * 0.6, R * 0.6); p.y -= R * 0.75; p.vx = Math.cos(a) * sp; p.vy = Math.sin(a) * sp; p.g = 720; p.drag = 0.975; p.life = rnd(1.5, 2.2); p.size = rnd(5, 8); p.col = pick(CONF); p.rot = rnd(0, 6.28); p.vr = rnd(-9, 9); p.flip = rnd(8, 16); }
    if (kind === "dust") { p.x += R * 0.5; p.vx = rnd(-110, 60); p.vy = rnd(-40, -5); p.drag = 0.9; p.life = rnd(0.6, 0.95); p.size = rnd(6, 11); }
    if (kind === "z") { p.x += R * 0.6; p.y -= R * 0.8; p.vx = rnd(-20, -8); p.vy = rnd(-46, -30); p.life = 2.6; p.size = 13; p.sway = 8; p.col = INK; }
    if (kind === "note") { p.x += rnd(-R, R); p.y -= R * 0.85; p.vx = rnd(-14, 14); p.vy = rnd(-75, -50); p.life = 1.7; p.size = rnd(16, 21); p.sway = 12; p.ch = pick(["♪", "♫"]); p.col = INK; }
    if (kind === "ring") { p.r0 = R * 0.95; p.life = o.life || 0.75; p.size = o.r || 110; p.col = o.col || "#ffffff"; }
    return p;
  };

  const star = (r: number) => { g.beginPath(); g.moveTo(0, -r); g.quadraticCurveTo(r * 0.14, -r * 0.14, r, 0); g.quadraticCurveTo(r * 0.14, r * 0.14, 0, r); g.quadraticCurveTo(-r * 0.14, r * 0.14, -r, 0); g.quadraticCurveTo(-r * 0.14, -r * 0.14, 0, -r); g.fill(); };
  const heart = (r: number) => { g.beginPath(); g.moveTo(0, r); g.bezierCurveTo(-r * 1.3, r * 0.1, -r * 0.9, -r * 1.1, 0, -r * 0.35); g.bezierCurveTo(r * 0.9, -r * 1.1, r * 1.3, r * 0.1, 0, r); g.fill(); };

  const loop = (now: number) => {
    const dt = Math.min((now - last) / 1000, 0.05); last = now;
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, cv.width, cv.height);
    ps = ps.filter((p) => {
      p.age += dt; if (p.age < 0) return true;
      const k = p.age / p.life; if (k >= 1) return false;
      const dr = Math.pow(p.drag, dt * 60); p.vx *= dr; p.vy *= dr; p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
      const a = Math.min(1, k / 0.08) * Math.min(1, (1 - k) / 0.35), pop = k < 0.18 ? back(k / 0.18) : 1 - (k - 0.18) * 0.35;
      g.save(); g.translate(p.x + (p.sway ? Math.sin(p.age * 3 + p.ph) * p.sway : 0), p.y); g.globalAlpha = Math.max(0, a); g.fillStyle = p.col;
      switch (p.kind) {
        case "sparkle": g.rotate(p.rot); g.globalAlpha = a * 0.28; g.beginPath(); g.arc(0, 0, p.size * 1.3 * pop, 0, 6.28); g.fill(); g.globalAlpha = a; star(p.size * pop * (0.7 + 0.3 * Math.sin(p.age * 18 + p.ph))); break;
        case "dot": g.beginPath(); g.arc(0, 0, p.size * pop, 0, 6.28); g.fill(); break;
        case "heart": { const r = p.size * pop; g.rotate(Math.sin(p.age * 3 + p.ph) * 0.25); heart(r); g.fillStyle = "#fff"; g.globalAlpha = a * 0.6; g.beginPath(); g.ellipse(-r * 0.42, -r * 0.3, r * 0.18, r * 0.12, -0.6, 0, 6.28); g.fill(); break; }
        case "confetti": g.rotate(p.rot); g.scale(1, Math.cos(p.age * p.flip)); g.fillRect(-p.size / 2, -p.size * 0.8, p.size, p.size * 1.6); break;
        case "dust": g.globalAlpha = a * 0.8; g.fillStyle = "#ffffffd9"; g.beginPath(); g.arc(0, 0, p.size * (1 + k * 1.6), 0, 6.28); g.fill(); break;
        case "z": g.font = `600 ${p.size * (1 + k)}px Fredoka,sans-serif`; g.globalAlpha = a * 0.75; g.fillText("z", 0, 0); break;
        case "note": g.font = `700 ${p.size * pop}px Nunito,sans-serif`; g.globalAlpha = a * 0.7; g.rotate(Math.sin(p.age * 4 + p.ph) * 0.3); g.fillText(p.ch!, 0, 0); break;
        case "ring": { const e = 1 - Math.pow(1 - k, 3); g.strokeStyle = p.col; g.globalAlpha = (1 - k) * 0.85; g.lineWidth = 6 * (1 - k) + 0.5; g.beginPath(); g.arc(0, 0, p.r0! + (p.size - p.r0!) * e, 0, 6.28); g.stroke(); break; }
      }
      g.restore(); return true;
    });
    if (ps.length) raf = requestAnimationFrame(loop);
    else { raf = 0; g.clearRect(0, 0, cv.width, cv.height); }
  };

  const emit = (kind: Kind, n: number, o: Opts = {}) => {
    if (reduce) return;
    const c = origin(kind === "dust");
    for (let i = 0; i < n; i++) ps.push(make(kind, c, i, n, o));
    if (!raf) { last = performance.now(); raf = requestAnimationFrame(loop); }
  };
  const clear = (kind?: Kind) => { ps = kind ? ps.filter((p) => p.kind !== kind) : []; };
  return { emit, clear };
}
