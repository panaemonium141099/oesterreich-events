/**
 * Wahrzeichen der Startseite freistellen: aus den Fotos in
 * public/images/regions/ wird der Himmel entfernt und der Rest in zwei
 * Druckfarben gesetzt (Schwarz der Seite bis helles Papier). Nach unten läuft
 * das Bild in die Hintergrundfarbe der Seite aus, der Himmel bleibt
 * durchsichtig (dort steht die Markenfarbe der Bühne).
 *
 *   node src/scripts/build-landing-silhouettes.mjs
 *
 * Neues Motiv: Zeile in MOTIVE, Lauf, Eintrag in src/lib/landing/landmark.ts.
 * Die Fotos stehen unter CC BY-SA, das Ergebnis ist eine Bearbeitung unter
 * derselben Lizenz; die Bühne nennt Urheber, Lizenz und „bearbeitet".
 */
import sharp from 'sharp';

const IN = 'public/images/regions';
const OUT = 'public/images/landing';
const HEIGHT = 560;

/** minLight: ab dieser Helligkeit gilt ein Pixel als Himmel; until: Anteil der Höhe, bis zu dem gesucht wird. */
const MOTIVE = [
  { slug: 'salzburg', minLight: 90, until: 1 },
  { slug: 'steiermark', minLight: 90, until: 0.62 },
  // Himmel auch zwischen den Säulen, nicht nur vom oberen Rand aus.
  { slug: 'berlin', minLight: 150, until: 0.86, enclosed: true },
];

const LO = [10, 10, 12];
const MID = [122, 44, 30];
const HI = [255, 236, 222];
const lum = (d, i) => 0.3 * d[i * 3] + 0.59 * d[i * 3 + 1] + 0.11 * d[i * 3 + 2];

function fill(W, H, seeds, passable) {
  const seen = new Uint8Array(W * H);
  const queue = [];
  const visit = (i) => { if (!seen[i] && passable(i)) { seen[i] = 1; queue.push(i); } };
  seeds.forEach(visit);
  while (queue.length) {
    const i = queue.pop();
    const x = i % W;
    if (x > 0) visit(i - 1);
    if (x < W - 1) visit(i + 1);
    if (i >= W) visit(i - W);
    if (i < W * (H - 1)) visit(i + W);
  }
  return seen;
}

async function build({ slug, minLight, until, enclosed }) {
  const { data, info } = await sharp(`${IN}/${slug}.jpg`).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: W, height: H } = info;
  const N = W * H;
  const looksLikeSky = (i) => {
    if (i >= W * H * until) return false;
    const r = data[i * 3], g = data[i * 3 + 1], b = data[i * 3 + 2];
    const l = (r + g + b) / 3;
    return l > minLight && b >= r - 6 && b >= g - 8 && (b - r > 18 || l > 175);
  };
  const row = (y) => Array.from({ length: W }, (_, x) => y * W + x);
  const sky = fill(W, H, row(0), looksLikeSky);
  if (enclosed) for (let i = 0; i < N; i++) if (looksLikeSky(i)) sky[i] = 1;
  // Wolkenreste ohne Verbindung zum Boden gehören zum Himmel.
  const land = fill(W, H, row(H - 1), (i) => !sky[i]);

  let top = 0;
  for (let y = 0; y < H; y++) {
    if (row(y).filter((i) => land[i]).length > 2) { top = Math.max(0, y - 2); break; }
  }
  const height = Math.min(HEIGHT, H - top);

  const mask = Buffer.from(land.map((v) => (v ? 255 : 0)));
  const alpha = await sharp(mask, { raw: { width: W, height: H, channels: 1 } })
    .blur(0.9).linear(1.7, -110).extractChannel(0).raw().toBuffer();

  const tones = [];
  for (let i = 0; i < N; i++) if (land[i]) tones.push(lum(data, i));
  tones.sort((a, b) => a - b);
  const p0 = tones[Math.floor(tones.length * 0.03)];
  const p1 = tones[Math.floor(tones.length * 0.985)];

  const px = Buffer.alloc(N * 4);
  for (let i = 0; i < N; i++) {
    const v = Math.pow(Math.max(0, Math.min(1, (lum(data, i) - p0) / (p1 - p0))), 1.15);
    const [from, to, k] = v < 0.5 ? [LO, MID, v * 2] : [MID, HI, v * 2 - 1];
    const y = (Math.floor(i / W) - top) / height;
    const fade = Math.max(0, Math.min(1, (y - 0.5) / 0.46));
    const f = fade * fade * (3 - 2 * fade);
    // Himmel zwischen den Säulen läuft unten mit aus, sonst endet dort die
    // Markenfarbe mit harter Kante.
    const s = enclosed ? Math.max(0, Math.min(1, (y - 0.62) / 0.32)) : 0;
    const a = alpha[i] / 255;
    const ground = s * s * (3 - 2 * s) * (1 - a);
    const out = a + ground;
    for (let c = 0; c < 3; c++) {
      const ink = from[c] + (to[c] - from[c]) * k;
      const faded = ink + (LO[c] - ink) * f;
      px[i * 4 + c] = out > 0 ? (faded * a + LO[c] * ground) / out : LO[c];
    }
    px[i * 4 + 3] = Math.round(out * 255);
  }
  const file = `${OUT}/${slug}.webp`;
  const res = await sharp(px, { raw: { width: W, height: H, channels: 4 } })
    .extract({ left: 0, top, width: W, height }).webp({ quality: 80, alphaQuality: 90 }).toFile(file);
  console.log(`${file} ${res.width}x${res.height} ${Math.round(res.size / 1024)} KB`);
}

for (const m of MOTIVE) await build(m);
