// Draws the logo and writes every icon of the project from it: node scripts/icons.mjs
// Needs the browser of the tests (npx playwright install chromium). Change the logo here, never in a PNG.
//
// The logo is the number 40, printed like a rough woodcut: the 4 is a blade, the 0 is blood that runs down along it.
// Two drawings: "full" from 65 px up, "small" without the cuts up to 64 px.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const at = (...p) => join(root, ...p);

const BRASS = '#cf9a3c';
const BLOOD = '#b92d22';
const GROUND = '#0d1019';
const RAY = '#1d2740';
const NIGHT = '#05060a';

// The blade is hewn: straight edges only. The blood is round.
const BLADE = 'M378 -346.5L380.3 -430.5L369.9 -514.8L456.3 -609.4L542.7 -704L531 -588.7L523.8 -473.5L521.1 -358.6L585.9 -363.3L650.7 -374L644 -224.4L523.8 -226.6L525.1 -91.3L513 44L481.3 143.5L426.6 235.4L390.6 127.6L369.9 22L363.2 -91.8L365.9 -231L8.1 -235.4L326.7 -816.2L553.5 -822.8L440.1 -704.6L342 -585.6L255.6 -467.4L183.6 -349.8Z';
const RUN = 'M533 -540C536 -470 560 -420 604 -386C652 -350 682 -292 722 -236C798 -130 962 0 1000 160C1030 290 908 392 776 392C640 392 534 330 504 236C496 208 480 190 452 172C490 90 506 -60 514 -200C516 -320 524 -440 533 -540Z';
const HOLE = 'M706 -66C628 -64 574 28 584 130C595 246 664 322 752 318C838 314 886 244 870 156C850 44 784 -68 706 -66Z';
const BOX = [8, -823, 1009, 392]; // the box around all three

const n1 = (n) => +n.toFixed(1);
const wave = (from, to) => (t) => from + (to - from) * Math.sin(Math.PI * t);
const line = (a, b) => [a, ...[1 / 3, 2 / 3].map((k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]), b];

// A row of n cuts along a cubic curve, to the right of its direction. Each is wide at the edge and runs out to a
// point; every second one is shorter. length(t): how deep, half: half the width, lean: how far it leans forward.
function cuts(curve, n, length, half, lean, from, to, second = 1) {
  let path = '';
  for (let i = 0; i < n; i++) {
    const t = from + ((to - from) * (i + 0.5)) / n;
    const u = 1 - t;
    const [x, y] = [0, 1].map((k) => u ** 3 * curve[0][k] + 3 * u * u * t * curve[1][k] + 3 * u * t * t * curve[2][k] + t ** 3 * curve[3][k]);
    const d = [0, 1].map((k) => u * u * (curve[1][k] - curve[0][k]) + 2 * u * t * (curve[2][k] - curve[1][k]) + t * t * (curve[3][k] - curve[2][k]));
    const [dx, dy] = d.map((v) => v / Math.hypot(...d));
    const len = length((i + 0.5) / n) * (i % 2 ? second : 1);
    // the point that lies "deep" inside the form and "along" its edge
    const p = (deep, along) => `${n1(x - dy * deep + dx * along)} ${n1(y + dx * deep + dy * along)}`;
    const mid = lean * len * 0.28;
    path += `M${p(-8, -half)}Q${p(len / 2, mid - half * 0.75)} ${p(len, lean * len)}Q${p(len / 2, mid + half * 0.75)} ${p(-8, half)}Z`;
  }
  return path;
}
const BLADE_CUTS = [
  cuts([[561.7, -822.8], [395.6, -671], [268.6, -517], [180.8, -349.8]], 7, wave(38, 74), 10, 0.1, 0.1, 0.95, 0.62),
  cuts([[542.7, -704], [531.8, -583], [523.8, -462], [521.2, -358.6]], 4, wave(36, 54), 9.5, 0.35, 0.24, 1, 0.62),
  cuts(line([523.8, -222.2], [513, 44]), 5, () => 52, 9.5, 0.45, 0.04, 1, 0.62),
  cuts([[513, 44], [496.8, 121], [461.7, 176], [413.2, 235.4]], 2, () => 44, 9, 0.4, 0.02, 0.55, 0.62),
  cuts(line([355.1, -226.6], [21.7, -231]), 5, wave(26, 46), 10, -0.2, 0, 1, 0.62),
].join('');
const RUN_CUTS = [
  cuts([[722, -236], [798, -130], [962, 0], [1000, 160]], 4, (t) => 28 + 30 * t, 10.5, 0.35, 0.62, 1, 0.62),
  cuts([[1000, 160], [1030, 290], [908, 392], [776, 392]], 8, wave(54, 74), 11.5, 0.25, 0.02, 1, 0.62),
  cuts([[776, 392], [640, 392], [534, 330], [504, 236]], 4, (t) => 56 - 18 * t, 11, 0.05, 0.02, 0.6, 0.62),
].join('');

const svg = (inner) => `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">${inner}</svg>\n`;
const scaled = (inner, s) => `<g transform="translate(${n1(512 * (1 - s))} ${n1(512 * (1 - s))}) scale(${s})">${inner}</g>`;
// Puts the drawing into the middle of the field of 1024 x 1024.
const centred = (inner) => {
  const s = 880 / (BOX[3] - BOX[1]);
  return `<g transform="translate(${n1(512 - ((BOX[0] + BOX[2]) / 2) * s)} ${n1(512 - ((BOX[1] + BOX[3]) / 2) * s)}) scale(${s.toFixed(4)})">${inner}</g>`;
};

// The cuts and the gap between blade and blood are holes, so the drawing works on every ground and in one colour.
const drawing = (blade, blood, small) => {
  const field = 'x="-100" y="-900" width="1200" height="1400"';
  const cut = (d) => (small ? '' : `<path d="${d}" fill="#000"/>`);
  return centred(`<mask id="run" maskUnits="userSpaceOnUse" ${field}><rect ${field} fill="#fff"/><path d="${BLADE}" fill="#000" stroke="#000" stroke-width="${small ? 40 : 20}"/>${cut(RUN_CUTS)}</mask>`
    + `<mask id="blade" maskUnits="userSpaceOnUse" ${field}><rect ${field} fill="#fff"/>${cut(BLADE_CUTS)}</mask>`
    + `<path fill-rule="evenodd" d="${RUN}${HOLE}" fill="${blood}" mask="url(#run)"/><path d="${BLADE}" fill="${blade}" mask="url(#blade)"/>`);
};
const MARKS = { full: drawing(BRASS, BLOOD, false), small: drawing(BRASS, BLOOD, true) };
const oneColour = (fill, small) => drawing(fill, fill, small);

// Rough rays, cut from the edge towards the middle. n: how many, half: half the width in radians, end: how far out they go.
function rays(n, half, end = 820) {
  let path = '';
  for (let i = 0; i < n; i++) {
    const a = (2 * Math.PI * (i + 0.35 * Math.sin(i * 2.4))) / n - 0.2;
    const start = [270, 370, 310, 420][i % 4];
    const h = half * (i % 3 ? 1 : 1.3);
    const p = (r, turn) => `${n1(530 + Math.cos(a + turn) * r)} ${n1(500 + Math.sin(a + turn) * r)}`;
    path += `M${p(start, 0)}L${p(start + 170, -h * 0.62)}L${p(end, -h)}L${p(end, h)}L${p(start + 210, h * 0.5)}Z`;
  }
  return `<path d="${path}" fill="${RAY}"/>`;
}
const HOLE_GROUND = centred(`<path d="${HOLE}" fill="${GROUND}"/>`); // no ray inside the 0
const RAYS = { full: rays(30, 0.05), middle: rays(16, 0.085), small: '' };
const parts = (size) => ({ mark: size <= 64 ? MARKS.small : MARKS.full, rays: size <= 32 ? RAYS.small : size <= 64 ? RAYS.middle : RAYS.full });

// tile: rounded, with a margin (desktop, launchers); app: rounded without one; bleed: the system cuts it.
const picture = (size, s) => { const p = parts(size); return `<rect width="1024" height="1024" fill="${GROUND}"/>${p.rays}${scaled(HOLE_GROUND + p.mark, s)}`; };
const round = (shape, inner) => `<clipPath id="shape">${shape}</clipPath><g clip-path="url(#shape)">${inner}</g>`;
const app = (size) => svg(round('<rect width="1024" height="1024" rx="228"/>', picture(size, 1)));
const tile = (size) => svg(scaled(round('<rect width="1024" height="1024" rx="228"/>', picture(size, 1)), 0.863));
const bleed = (size, s) => svg(picture(size, s));

const browser = await chromium.launch();

async function shot(html, width, height, opaque) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  await page.setContent(`<style>html,body{margin:0;${opaque ? `background:${NIGHT}` : ''}}svg{display:block;width:100vw;height:100vh}</style>${html}`);
  await page.evaluate(() => document.fonts.ready);
  const png = await page.screenshot({ omitBackground: !opaque });
  await page.close();
  return png;
}
const save = (file, data) => {
  mkdirSync(dirname(at(file)), { recursive: true });
  writeFileSync(at(file), data);
};
const icon = async (file, size, draw, opaque = false) => save(file, await shot(draw, size, size, opaque));

// The drawings themselves
save('desktop/assets/icon.svg', tile(1024));
save('desktop/assets/tray.svg', svg(oneColour('#000000', true)));

// Desktop app
for (const size of [16, 32, 128, 256, 512]) {
  await icon(`desktop/assets/icon.iconset/icon_${size}x${size}.png`, size, tile(size));
  await icon(`desktop/assets/icon.iconset/icon_${size}x${size}@2x.png`, size * 2, tile(size * 2));
}
await icon('desktop/assets/icon.png', 512, tile(512));
await icon('desktop/assets/icon-256.png', 256, tile(256));
await icon('desktop/assets/tray-color.png', 64, app(64));
await icon('desktop/assets/tray.png', 64, svg(oneColour('#000000', true)));

// The logo on the start screen of the phone app, without a tile, in the colours of each look (--img-logo in the look's
// CSS). Only the woodcut has the cuts. woodcut: brass and blood. fantasy: polished gold and ruby. collective: a blade of
// pale steel, and the fluid glows in the neon of the look. underwater: mother-of-pearl and coral.
const shade = (id, ...stops) => `<linearGradient id="${id}" x1="0" y1="0" x2="0.35" y2="1">${stops.map(([at, c]) => `<stop offset="${at}" stop-color="${c}"/>`).join('')}</linearGradient>`;
const looks = {
  woodcut: MARKS.full,
  fantasy: shade('b', [0, '#fff9e6'], [0.4, '#e0bd62'], [0.62, '#b0832c'], [1, '#ecd48e']) + shade('r', [0, '#6e1410'], [0.5, '#b3261e'], [1, '#e0574a']) + drawing('url(#b)', 'url(#r)', true),
  collective: shade('b', [0, '#f0fbec'], [0.55, '#a9bdb0'], [1, '#5f7268']) + shade('r', [0, '#1f7a17'], [0.45, '#46f02a'], [1, '#8bff74']) + drawing('url(#b)', 'url(#r)', true),
  underwater: shade('b', [0, '#ffffff'], [0.4, '#cfeee6'], [0.62, '#86b9c4'], [1, '#dccff0']) + shade('r', [0, '#a8324e'], [0.5, '#f4746c'], [1, '#ffc3ad']) + drawing('url(#b)', 'url(#r)', true),
};
for (const [look, inner] of Object.entries(looks)) save(`public/img/themes/${look}-logo.svg`, svg(inner));

// Web pages
await icon('public/img/favicon-32.png', 32, app(32));
await icon('public/img/icon-192.png', 192, app(192));
await icon('public/img/icon-512.png', 512, app(512));
await icon('public/img/icon-maskable.png', 512, bleed(512, 0.74), true);
await icon('public/img/apple-touch-icon.png', 180, bleed(180, 0.94), true);
// An .ico file is a list of PNGs: a header, one entry of 16 bytes for each, then the files.
const ico = [];
for (const size of [16, 32, 48]) ico.push([size, await shot(app(size), size, size, false)]);
const head = Buffer.alloc(6 + 16 * ico.length);
head.writeUInt16LE(1, 2);
head.writeUInt16LE(ico.length, 4);
let offset = head.length;
ico.forEach(([size, png], i) => {
  const p = 6 + 16 * i;
  head.writeUInt8(size, p);
  head.writeUInt8(size, p + 1);
  head.writeUInt16LE(1, p + 4);
  head.writeUInt16LE(32, p + 6);
  head.writeUInt32LE(png.length, p + 8);
  head.writeUInt32LE(offset, p + 12);
  offset += png.length;
});
save('public/favicon.ico', Buffer.concat([head, ...ico.map(([, png]) => png)]));

// Android TV
const tv = 'android-tv/app/src/main/res';
for (const [dpi, size] of [['mdpi', 48], ['hdpi', 72], ['xhdpi', 96], ['xxhdpi', 144], ['xxxhdpi', 192]]) {
  await icon(`${tv}/mipmap-${dpi}/ic_launcher.png`, size, tile(size));
}
const font = readFileSync(at('node_modules/@fontsource/new-rocker/files/new-rocker-latin-400-normal.woff2')).toString('base64');
save(`${tv}/drawable-xhdpi/banner.png`, await shot(`<style>
  @font-face{font-family:N;src:url(data:font/woff2;base64,${font})}
  body{height:100vh;background:${GROUND};overflow:hidden}
  body svg{position:absolute;left:4px;top:27px;width:126px;height:126px;overflow:visible}
  b{position:absolute;left:126px;top:0;font:400 45px/180px N;color:${BRASS}}
</style>${svg(rays(30, 0.05, 2700) + HOLE_GROUND + MARKS.full)}<b>Fortyfall</b>`, 320, 180, true));

// Phone app. Android shows at least the inner 66 of 108 dp of the foreground, whatever the shape of the icon.
const res = 'mobile/android/app/src/main/res';
await icon(`${res}/drawable-nodpi/ic_launcher_foreground.png`, 512, svg(scaled(MARKS.full, 0.56)));
await icon(`${res}/drawable-nodpi/ic_launcher_background.png`, 512, svg(`<rect width="1024" height="1024" fill="${GROUND}"/>${scaled(RAYS.full, 0.75)}`), true);
await icon(`${res}/drawable-nodpi/ic_launcher_monochrome.png`, 512, svg(scaled(oneColour('#ffffff', false), 0.54)));
const ios = 'mobile/ios/App/App/Assets.xcassets';
await icon(`${ios}/AppIcon.appiconset/AppIcon-1024.png`, 1024, bleed(1024, 0.94), true);
await icon(`${ios}/Splash.imageset/splash-512.png`, 512, svg(MARKS.full));

await browser.close();
