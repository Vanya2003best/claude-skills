// Пробные кадры композиции без полного рендера (локально, GPU через angle):
//   node tools/stills.mjs <Composition> <props.json> <папка> auto        — по кадру на реплику (75 % её длины)
//   node tools/stills.mjs <Composition> <props.json> <папка> 120 480 …   — свои номера кадров (30 к/с)
// Пишет кадры в половину размера и лист <папка>/sheet.jpg (по 8 в ряд).
import {bundle} from '@remotion/bundler';
import {renderStill, selectComposition} from '@remotion/renderer';
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
const [id, propsFile, out, ...rest] = process.argv.slice(2);
const props = JSON.parse(fs.readFileSync(propsFile, 'utf8'));
const frames = rest[0] === 'auto' ? props.lines.map((l) => Math.round((l.s + 0.75 * (l.e - l.s)) * 30)) : rest.map(Number);
fs.mkdirSync(out, {recursive: true});
const serveUrl = await bundle({entryPoint: 'src/index.ts', publicDir: 'public'});
const composition = await selectComposition({serveUrl, id, inputProps: props, chromiumOptions: {gl: 'angle'}});
const files = [];
for (const f of frames) {
	const file = `${out}/f${String(f).padStart(5, '0')}.jpg`;
	await renderStill({serveUrl, composition, frame: f, inputProps: props, output: file, imageFormat: 'jpeg', scale: 0.5,
		chromiumOptions: {gl: 'angle'}});
	files.push(file);
	console.log('ok', f);
}
const n = files.length, cols = Math.min(8, n);
const ins = files.flatMap((f) => ['-i', f]);
const sc = files.map((_, k) => `[${k}:v]scale=270:-1[v${k}]`).join(';');
const lay = files.map((_, k) => `${(k % cols) * 270}_${Math.floor(k / cols) * 480}`).join('|');
const st = files.map((_, k) => `[v${k}]`).join('');
execFileSync('ffmpeg', ['-v', 'error', '-y', ...ins, '-filter_complex', n > 1 ? `${sc};${st}xstack=inputs=${n}:layout=${lay}:fill=black[o]` : `${sc};[v0]null[o]`,
	'-map', '[o]', `${out}/sheet.jpg`]);
console.log('sheet', `${out}/sheet.jpg`);
