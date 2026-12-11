// «Сырое» видео: сколько стоит один градус отопления. Одна 3D-сцена: дом в разрезе, тепло уходит стрелками,
// рядом столбик «разница температур» (1 кубик = 1 °C), сверху панель состояния (месяц · двор · дом · zł/сутки),
// в конце — график «площадь = ушедшее тепло». Дальше его монтирует montazh.py (субтитры).
import React, {useMemo} from 'react';
import * as THREE from 'three';
import {useThree} from '@react-three/fiber';
import {ThreeCanvas} from '@remotion/three';
import {AbsoluteFill, Audio, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';
import {loadFont} from '@remotion/google-fonts/Montserrat';

const font = loadFont('normal', {weights: ['700', '900'], subsets: ['latin', 'latin-ext', 'cyrillic']}).fontFamily;
const clamp = {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'} as const;
const W = 1080, H = 1920, FOV = 50;
const deg = Math.PI / 180;
const YEL = '#FFD23F', RED = '#FF4D4D', ORG = '#FF9F1C', GRN = '#3DDC84', BLU = '#5EC8FF';
const ZL_PER_DEG_DAY = 5000 / (18 * 212); // 1,31 zł: сезон 5000 zł, средняя разница 18 °C, 212 дней

export type HeatProps = {voice: string; lines: {s: number; e: number}[]; duration: number; lang?: 'ru' | 'pl'};

const TXT = {
	pl: {
		month: {zima: 'ZIMA', jan: 'STYCZEŃ', oct: 'PAŹDZIERNIK'}, out: 'DWÓR', inside: 'DOM', perDay: 'ZŁ / DOBĘ',
		heating: 'OGRZEWANIE', bill: '5000 zł / zima', q: '−1 °C = ? zł', where: 'DOKĄD UCIEKA CIEPŁO?',
		bucket: 'DOM = WIADRO Z DZIURĄ', faster: 'WIĘKSZA RÓŻNICA = SZYBSZA UCIECZKA', diff: 'RÓŻNICA',
		set21: 'SKRĘCASZ NA 21 °C', season: 'ZA SEZON', experts: 'FACHOWCY: 5–8 % NA STOPIEŃ', janNight: 'STYCZEŃ · NOC',
		oct: 'PAŹDZIERNIK', moreZl: 'KIEDY OSZCZĘDZASZ WIĘCEJ ZŁ?', frost: 'MRÓZ', autumn: 'JESIEŃ',
		frostDay: 'MRÓZ: DZIEŃ OGRZEWANIA', octDay: 'PAŹDZIERNIK: DZIEŃ OGRZEWANIA', eachDeg: 'KAŻDY STOPIEŃ RÓŻNICY',
		perDayVal: '= 1,31 zł na dobę', myth: 'MIT?', away: 'WYCHODZISZ NA 9 h', area: 'POLE = CIEPŁO, ZA KTÓRE PŁACISZ',
		smaller: 'MNIEJSZE POLE = MNIEJSZY RACHUNEK', saved: 'ZAOSZCZĘDZONE', conclusion: 'WNIOSEK',
		final: 'płacisz za różnicę, nie za procenty', deg: '°C', heatDiff: 'RÓŻNICA', hours: 'godz.',
		cooling: 'dom stygnie', reheat: 'dogrzanie',
	},
};
type Lang = keyof typeof TXT;

// ── время ─────────────────────────────────────────────────────────────────────────────────────
type Clock = {t: number; i: number; p: (k: number) => number};
const useClock = (lines: HeatProps['lines']): Clock => {
	const frame = useCurrentFrame();
	const {fps} = useVideoConfig();
	const t = frame / fps;
	let i = 0;
	lines.forEach((l, k) => {
		if (k === 0 || t >= l.s - 0.25) i = k;
	});
	const p = (k: number) => {
		const l = lines[k];
		if (!l) return 0;
		return Math.max(0, Math.min(1, (t - l.s) / Math.max(0.1, l.e - l.s)));
	};
	return {t, i, p};
};
const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const win = (x: number, a: number, b: number) => ease(Math.max(0, Math.min(1, (x - a) / (b - a))));
const fmt = (x: number, d = 1) => x.toFixed(d).replace('.', ',');
const sgn = (x: number) => {
	const r = Math.round(x);
	return (r > 0 ? '+' : r < 0 ? '−' : '') + Math.abs(r);
};

// ── состояние истории: месяц, температуры, сезон, ночь ──────────────────────────────────────────
type MonthKey = 'zima' | 'jan' | 'oct';
const state = (c: Clock) => {
	const {i, p} = c;
	let month: MonthKey = 'zima', out = 4, inn = 22;
	if (i === 3) out = interpolate(p(3), [0.15, 0.5, 0.85], [4, -10, 4], clamp);
	if (i === 5) inn = interpolate(p(5), [0.12, 0.35], [22, 21], clamp);
	if (i === 6) inn = 21;
	if (i === 7 || i === 10) {
		month = 'jan';
		out = interpolate(p(i), [0, 0.2], [i === 7 ? 4 : 10, -10], clamp);
	}
	if (i === 8 || i === 9 || i === 11) {
		month = 'oct';
		out = i === 9 ? 10 : interpolate(p(i), [0, 0.2], [-10, 10], clamp);
	}
	if (i === 12) out = interpolate(p(12), [0, 0.2], [10, 4], clamp);
	if (i === 15) inn = 22 - 6.5 * win(p(15), 0.15, 0.5) * (1 - win(p(15), 0.75, 0.95)); // дом остыл до ~17 °C и снова 22
	const autumn = i === 8 ? win(p(8), 0, 0.2) : i === 9 ? 1 : i === 10 ? 1 - win(p(10), 0, 0.2) : i === 11 ? win(p(11), 0, 0.2)
		: i === 12 ? 1 - win(p(12), 0, 0.2) : 0;
	const night = i === 7 ? win(p(7), 0, 0.25) : i === 8 ? 1 - win(p(8), 0, 0.25) : 0;
	return {month, out, inn, autumn, night};
};

// ── камера ─────────────────────────────────────────────────────────────────────────────────────
type Pose = [number, number, number, number, number, number];
const KEYS: {a: Pose; b: Pose}[] = [
	{a: [16, 9, 22, 1, 2, 0], b: [13, 8, 19, 1, 2, 0]}, // 0 зима, счёт
	{a: [4.5, 3.4, 13, 0.2, 1.5, -0.5], b: [4, 3.2, 12, 0.2, 1.4, -0.5]}, // 1 дом в разрезе
	{a: [9, 4.5, 15, 0.4, 1.9, 0], b: [8.5, 4.5, 14, 0.4, 1.9, 0]}, // 2 тепло уходит
	{a: [10, 4.8, 16, 0.6, 2, 0], b: [9.5, 4.8, 15.5, 0.6, 2, 0]}, // 3 больше разница — толще стрелки
	{a: [13, 6.5, 23, 2.4, 2.4, 0], b: [12.5, 6.5, 22, 2.4, 2.4, 0]}, // 4 столбик 18 °C
	{a: [12, 6, 21, 2.3, 2.4, 0], b: [11.5, 6, 20.5, 2.3, 2.4, 0]}, // 5 кубик улетает
	{a: [13, 6.5, 23, 2.4, 2.4, 0], b: [12.5, 6.5, 22.5, 2.4, 2.4, 0]}, // 6 за сезон
	{a: [14, 5.5, 24, 2.5, 2.4, 0], b: [13.5, 5.5, 23.5, 2.5, 2.4, 0]}, // 7 январь ночь, 32 кубика
	{a: [13, 6.5, 23, 2.4, 2.4, 0], b: [12.5, 6.5, 22.5, 2.4, 2.4, 0]}, // 8 октябрь, 12
	{a: [15, 8, 24, 2.5, 2.4, 0], b: [14, 8, 23, 2.5, 2.4, 0]}, // 9 вопрос
	{a: [14, 5.5, 24, 2.5, 2.4, 0], b: [13.5, 5.5, 23.5, 2.5, 2.4, 0]}, // 10 мороз: 32 × 1,31
	{a: [13, 6.5, 23, 2.4, 2.4, 0], b: [12.5, 6.5, 22.5, 2.4, 2.4, 0]}, // 11 октябрь: 12 × 1,31
	{a: [13, 6.5, 23, 2.4, 2.4, 0], b: [12.5, 6.5, 22.5, 2.4, 2.4, 0]}, // 12 каждый градус одинаково
	{a: [4, 3.5, 13, -1.2, 1.5, 3], b: [3.5, 3.3, 12, -1.2, 1.5, 3]}, // 13 уходишь из дома
	{a: [14, 10, 24, 0, 2, 0], b: [12, 10, 22, 0, 2, 0]}, // 14 график
	{a: [12, 10, 22, 0, 2, 0], b: [10, 10, 20, 0, 2, 0]}, // 15 график: площадь меньше
	{a: [18, 9, 26, 1, 2, 0], b: [26, 14, 37, 1, 2, 0]}, // 16 вывод
];
const lerpPose = (x: Pose, y: Pose, k: number) => x.map((v, n) => v + (y[n] - v) * k) as Pose;
const poseAt = (c: Clock, lines: HeatProps['lines']): Pose => {
	const k = Math.min(c.i, KEYS.length - 1);
	const l = lines[c.i];
	const next = lines[c.i + 1];
	const start = c.i === 0 ? 0 : l.s - 0.25;
	const end = next ? next.s - 0.25 : l.e + 1.2;
	const r = Math.max(0, Math.min(1, (c.t - start) / (end - start)));
	const base = lerpPose(KEYS[k].a, KEYS[k].b, r);
	if (c.i === 0) return base;
	const prev = KEYS[Math.min(c.i - 1, KEYS.length - 1)].b;
	return lerpPose(prev, base, ease(Math.max(0, Math.min(1, (c.t - start) / 1.1))));
};
const makeCam = (pose: Pose) => {
	const cam = new THREE.PerspectiveCamera(FOV, W / H, 0.1, 600);
	cam.position.set(pose[0], pose[1], pose[2]);
	cam.lookAt(pose[3], pose[4], pose[5]);
	cam.updateMatrixWorld();
	cam.updateProjectionMatrix();
	return cam;
};

// ── 3D-кирпичики (как в TreeShadow) ────────────────────────────────────────────────────────────
const useToon = () =>
	useMemo(() => {
		const t = new THREE.DataTexture(new Uint8Array([90, 90, 90, 255, 175, 175, 175, 255, 255, 255, 255, 255]), 3, 1);
		t.minFilter = THREE.NearestFilter;
		t.magFilter = THREE.NearestFilter;
		t.needsUpdate = true;
		return t;
	}, []);
const ToonCtx = React.createContext<THREE.Texture | null>(null);
const Mat: React.FC<{color: string; opacity?: number; emissive?: string; ei?: number}> = ({color, opacity = 1, emissive, ei = 0}) => {
	const g = React.useContext(ToonCtx);
	return <meshToonMaterial color={color} gradientMap={g} transparent={opacity < 1} opacity={opacity} depthWrite={opacity >= 1}
		emissive={emissive ?? '#000000'} emissiveIntensity={ei} />;
};
const Part: React.FC<{geo: React.ReactElement; color: string; pos?: [number, number, number]; rot?: [number, number, number];
	out?: number; opacity?: number; shadow?: boolean; emissive?: string; ei?: number}> = ({geo, color, pos = [0, 0, 0], rot = [0, 0, 0],
	out = 0.05, opacity = 1, shadow = true, emissive, ei}) => {
	if (opacity <= 0.01) return null;
	return (
		<group position={pos} rotation={rot}>
			<mesh castShadow={shadow && opacity >= 1} receiveShadow>
				{geo}
				<Mat color={color} opacity={opacity} emissive={emissive} ei={ei} />
			</mesh>
			{out > 0 && opacity > 0.3 ? (
				<mesh scale={[1 + out, 1 + out * 0.6, 1 + out]}>
					{geo}
					<meshBasicMaterial color="#1a1a1a" side={THREE.BackSide} transparent={opacity < 1} opacity={opacity} />
				</mesh>
			) : null}
		</group>
	);
};
const Beam: React.FC<{a: THREE.Vector3; b: THREE.Vector3; r?: number; color: string; opacity?: number}> = ({a, b, r = 0.05, color, opacity = 1}) => {
	const d = new THREE.Vector3().subVectors(b, a);
	const len = d.length();
	if (len < 1e-3 || opacity <= 0) return null;
	const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
	const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
	return (
		<mesh position={mid} quaternion={q}>
			<boxGeometry args={[r * 2, len, r * 2]} />
			<meshBasicMaterial color={color} transparent opacity={opacity} />
		</mesh>
	);
};

// Стрелка тепла: летит от стены наружу и тает; толщина — от разницы температур.
const HeatArrow: React.FC<{from: THREE.Vector3; dir: THREE.Vector3; k: number; t: number; phase: number; op: number}> = ({from, dir, k, t, phase, op}) => {
	if (op <= 0 || k <= 0.01) return null;
	const f = (t * 0.55 + phase) % 1;
	const pos = from.clone().add(dir.clone().multiplyScalar(0.25 + f * 2.2));
	const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
	const s = 0.9 + 1.1 * k;
	const o = op * Math.sin(Math.PI * f);
	return (
		<group position={pos} quaternion={q} scale={[s, 0.8 + 0.4 * s, s]}>
			<mesh position={[0, 0, 0]}>
				<cylinderGeometry args={[0.09, 0.09, 0.55, 10]} />
				<meshBasicMaterial color={ORG} transparent opacity={o} depthWrite={false} />
			</mesh>
			<mesh position={[0, 0.42, 0]}>
				<coneGeometry args={[0.22, 0.32, 12]} />
				<meshBasicMaterial color="#FF6A1C" transparent opacity={o} depthWrite={false} />
			</mesh>
		</group>
	);
};
const EMIT: {p: [number, number, number]; d: [number, number, number]}[] = [
	...[-1.6, 0, 1.6].flatMap((z) => [1.0, 2.2].map((y) => ({p: [-4.15, y, z] as [number, number, number], d: [-1, 0.05, 0] as [number, number, number]}))),
	...[-1.6, 0, 1.6].flatMap((z) => [1.0, 2.2].map((y) => ({p: [4.15, y, z] as [number, number, number], d: [1, 0.05, 0] as [number, number, number]}))),
	...[-2.6, 0, 2.6].map((x) => ({p: [x, 1.6, -3.15] as [number, number, number], d: [0, 0.05, -1] as [number, number, number]})),
	...[-2.4, 0, 2.4].map((x) => ({p: [x, 4.5, -0.6] as [number, number, number], d: [0, 1, -0.35] as [number, number, number]})),
];

// Коробка с тонкими тёмными рёбрами (линии вместо вывернутой оболочки: оболочки соседних стен мерцали на углах).
const Box: React.FC<{size: [number, number, number]; pos: [number, number, number]; color: string; rot?: [number, number, number];
	opacity?: number; edges?: boolean; shadow?: boolean; emissive?: string; ei?: number}> = ({size, pos, color, rot = [0, 0, 0], opacity = 1,
	edges = true, shadow = true, emissive, ei}) => {
	const geo = useMemo(() => new THREE.BoxGeometry(...size), [size[0], size[1], size[2]]);
	const eg = useMemo(() => new THREE.EdgesGeometry(geo), [geo]);
	if (opacity <= 0.01) return null;
	return (
		<group position={pos} rotation={rot}>
			<mesh geometry={geo} castShadow={shadow && opacity >= 1} receiveShadow>
				<Mat color={color} opacity={opacity} emissive={emissive} ei={ei} />
			</mesh>
			{edges ? (
				<lineSegments geometry={eg}>
					<lineBasicMaterial color="#2a2018" transparent opacity={0.75 * opacity} />
				</lineSegments>
			) : null}
		</group>
	);
};
const Window: React.FC<{pos: [number, number, number]; rotY?: number; w?: number}> = ({pos, rotY = 0, w = 1.4}) => (
	<group position={pos} rotation={[0, rotY, 0]}>
		<Box size={[w + 0.2, 1.3, 0.08]} pos={[0, 0, 0]} color="#ffffff" />
		<Box size={[w, 1.1, 0.06]} pos={[0, 0, 0.02]} color="#9fd8f5" edges={false} shadow={false} />
		<Box size={[0.07, 1.1, 0.08]} pos={[0, 0, 0.04]} color="#ffffff" edges={false} shadow={false} />
		<Box size={[w, 0.07, 0.08]} pos={[0, 0.1, 0.04]} color="#ffffff" edges={false} shadow={false} />
		<Box size={[w + 0.4, 0.1, 0.25]} pos={[0, -0.7, 0.08]} color="#f2f2f2" edges={false} />
	</group>
);

// Дом «кукольный»: целый, с потолком, крышей со свесами и трубой; передняя стена снимается целиком (open),
// остаётся цоколь, а на срезе видна толщина стен с утеплителем.
const House: React.FC<{open: number; heat: number}> = ({open, heat}) => {
	const front = 1 - open;
	const L = 8, D = 6, HW = 3, T = 0.3; // длина, глубина, высота стен, толщина
	const gable = (x: number) => [new THREE.Vector3(x, HW + 0.3, -D / 2 - 0.15), new THREE.Vector3(x, HW + 0.3, D / 2 + 0.15), new THREE.Vector3(x, 5.2, 0)];
	const pitch = Math.atan2(5.2 - (HW + 0.3), D / 2 + 0.15);
	const slope = Math.hypot(5.2 - (HW + 0.3), D / 2 + 0.15) + 0.7;
	return (
		<group>
			{/* фундамент и пол — выше земли, чтобы не мерцали с ней */}
			<Box size={[L + 0.4, 0.3, D + 0.4]} pos={[0, 0.15, 0]} color="#9c9a96" />
			<Box size={[L - 2 * T, 0.06, D - 2 * T]} pos={[0, 0.33, 0]} color="#c8935c" edges={false} />
			{/* стены: снаружи штукатурка, в срезе — жёлтый утеплитель */}
			<Box size={[L, HW, T]} pos={[0, 0.3 + HW / 2, -D / 2 + T / 2]} color="#f1dfbd" />
			<Box size={[T, HW, D]} pos={[-L / 2 + T / 2, 0.3 + HW / 2, 0]} color="#ecd6ad" />
			<Box size={[T, HW, D]} pos={[L / 2 - T / 2, 0.3 + HW / 2, 0]} color="#ecd6ad" />
			{[-1, 1].map((sx) => (
				<Box key={sx} size={[T * 0.5, HW, 0.06]} pos={[sx * (L / 2 - T / 2), 0.3 + HW / 2, D / 2 + 0.02]} color="#ffd36b" edges={false} opacity={open} />
			))}
			<Box size={[L, HW, T]} pos={[0, 0.3 + HW / 2, D / 2 - T / 2]} color="#f1dfbd" opacity={front} />
			<Box size={[L, 0.45, T]} pos={[0, 0.3 + 0.225, D / 2 - T / 2]} color="#e7cfa2" />
			<Box size={[L + 0.02, 0.06, T + 0.02]} pos={[0, 0.78, D / 2 - T / 2]} color="#ffd36b" edges={false} opacity={open} />
			{/* потолок, фронтоны, крыша со свесами, труба */}
			<Box size={[L, 0.2, D]} pos={[0, 0.3 + HW + 0.1, 0]} color="#f6efe2" />
			{[-L / 2, L / 2].map((x) => (
				<mesh key={x}>
					<bufferGeometry>
						<bufferAttribute attach="attributes-position" args={[new Float32Array(gable(x).flatMap((v) => [v.x, v.y, v.z])), 3]} />
						<bufferAttribute attach="attributes-normal" args={[new Float32Array([0, 1, 2].flatMap(() => [Math.sign(x), 0, 0])), 3]} />
					</bufferGeometry>
					<meshToonMaterial color="#e9d2a6" side={THREE.DoubleSide} />
				</mesh>
			))}
			{[-1, 1].map((sz) => (
				<Box key={sz} size={[L + 0.9, 0.24, slope]} pos={[0, (HW + 0.3 + 5.2) / 2 + 0.05, sz * ((D / 2 + 0.15) / 2 + 0.25)]}
					rot={[sz * pitch, 0, 0]} color={sz < 0 ? '#a83e32' : '#b9483a'} />
			))}
			<Box size={[0.7, 1.9, 0.7]} pos={[-2.3, 5.1, -1.2]} color="#9b4a3c" />
			<Box size={[0.9, 0.18, 0.9]} pos={[-2.3, 6.1, -1.2]} color="#7d3a2f" />
			{/* окна и дверь */}
			<Window pos={[0, 2.2, -D / 2 + T + 0.03]} />
			<Window pos={[-L / 2 - 0.05, 2.1, 0.6]} rotY={-Math.PI / 2} />
			<Window pos={[L / 2 + 0.05, 2.1, -1.2]} rotY={Math.PI / 2} />
			<group position={[L / 2 + 0.05, 1.35, 1.6]} rotation={[0, Math.PI / 2, 0]}>
				<Box size={[1.2, 2.1, 0.1]} pos={[0, 0, 0]} color="#7a4526" />
				<Box size={[0.1, 0.1, 0.12]} pos={[0.4, -0.05, 0.06]} color="#e8c547" edges={false} />
			</group>
			{/* внутри: батарея под окном, печь, диван, термостат */}
			<Box size={[1.8, 0.75, 0.16]} pos={[0, 0.85, -D / 2 + T + 0.12]} color="#f4f4f4" emissive="#ff5a1c" ei={0.55 * heat} />
			{[-0.7, -0.35, 0, 0.35, 0.7].map((x) => (
				<Box key={x} size={[0.06, 0.7, 0.2]} pos={[x, 0.85, -D / 2 + T + 0.2]} color="#e6e6e6" edges={false} emissive="#ff5a1c" ei={0.7 * heat} />
			))}
			<Box size={[0.8, 1.5, 0.65]} pos={[-L / 2 + T + 0.5, 1.1, -D / 2 + T + 0.4]} color="#f2f2f2" />
			<Box size={[0.3, 0.22, 0.05]} pos={[-L / 2 + T + 0.5, 0.9, -D / 2 + T + 0.75]} color="#ff8a2a" edges={false} emissive="#ff6a00" ei={1.2 * heat} />
			<Box size={[2.2, 0.45, 0.95]} pos={[1.5, 0.6, 0.6]} color="#d0574a" />
			<Box size={[2.2, 0.6, 0.25]} pos={[1.5, 1.0, 0.15]} color="#c24c40" />
			<Box size={[2.8, 0.03, 1.8]} pos={[0.6, 0.37, 1.2]} color="#7fb0c9" edges={false} />
			<Box size={[0.06, 0.32, 0.24]} pos={[L / 2 - T - 0.03, 1.65, 0.8]} color="#ffffff" />
		</group>
	);
};

const TREES: [number, number, number][] = [
	[-14, -10, 1.6], [-9, -16, 2.0], [8, -18, 1.8], [15, -12, 2.2], [-18, 4, 1.8], [18, 6, 2.0], [-12, 14, 1.6], [22, -4, 1.8],
	[-24, -20, 2.4], [26, -22, 2.4], [2, -26, 2.2],
];
const Snow: React.FC<{t: number; op: number}> = ({t, op}) => {
	const pts = useMemo(() => Array.from({length: 260}, (_, k) => {
		const r = (n: number) => {
			const x = Math.sin(k * 127.1 + n * 311.7) * 43758.5453;
			return x - Math.floor(x);
		};
		return [r(1) * 50 - 25, r(2) * 16, r(3) * 40 - 20, 0.6 + r(4) * 0.6];
	}), []);
	const arr = new Float32Array(pts.flatMap(([x, y, z, v]) => [x + Math.sin(t * 0.7 + y) * 0.3, ((y - t * v) % 16 + 16) % 16, z]));
	if (op <= 0) return null;
	return (
		<points>
			<bufferGeometry>
				<bufferAttribute attach="attributes-position" args={[arr, 3]} />
			</bufferGeometry>
			<pointsMaterial color="#ffffff" size={0.13} transparent opacity={op} depthWrite={false} />
		</points>
	);
};
const mixC = (a: string, b: string, k: number) => '#' + new THREE.Color(a).lerp(new THREE.Color(b), k).getHexString();
const tempColor = (T: number) => mixC('#3f8cff', '#ff4d3a', Math.max(0, Math.min(1, (T + 10) / 32)));

const Scene: React.FC<{c: Clock; lines: HeatProps['lines']}> = ({c, lines}) => {
	const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
	const pose = poseAt(c, lines);
	camera.position.set(pose[0], pose[1], pose[2]);
	camera.lookAt(pose[3], pose[4], pose[5]);
	camera.updateMatrixWorld();
	const g = useToon();
	const s = state(c);
	const cut = c.i === 0 ? 0 : c.i === 1 ? win(c.p(1), 0.05, 0.45) : c.i < 13 ? 1 : c.i === 13 ? 1 - win(c.p(13), 0, 0.3) : 0;
	const k = Math.max(0, s.inn - s.out) / 18;
	const arrowsOp = c.i < 2 ? 0 : c.i === 2 ? win(c.p(2), 0.15, 0.4) : c.i >= 14 && c.i <= 15 ? 0.35 : 1;
	return (
		<ToonCtx.Provider value={g}>
			<fog attach="fog" args={[mixC('#dbe9f2', '#1d2742', s.night), 45, 130]} />
			<ambientLight intensity={0.6 - 0.3 * s.night} />
			<hemisphereLight args={['#e6f3ff', '#9aa7b4', 0.35]} />
			<directionalLight position={[-18, 30, 22]} intensity={3.0 * (1 - 0.7 * s.night)} castShadow shadow-mapSize={[4096, 4096]}
				shadow-bias={-0.0004} shadow-normalBias={0.03} shadow-camera-left={-22} shadow-camera-right={22} shadow-camera-top={22} shadow-camera-bottom={-22}
				shadow-camera-near={1} shadow-camera-far={120} />
			<pointLight position={[0, 2.4, -0.5]} intensity={(cut > 0.3 ? 14 : 0) + 10 * s.night} distance={9} color="#ffb067" />
			<mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 0]} receiveShadow>
				<planeGeometry args={[400, 400]} />
				<Mat color={mixC('#eef4f8', '#b5a25a', s.autumn)} />
			</mesh>
			<House open={cut} heat={c.i >= 14 && c.i <= 15 ? 0.4 : 1} />
			{TREES.map(([x, z, r], q) => (
				<group key={q} position={[x, 0, z]}>
					<Part geo={<cylinderGeometry args={[0.2, 0.3, 1.6, 8]} />} color="#7a4a2a" pos={[0, 0.8, 0]} shadow={false} />
					<Part geo={<coneGeometry args={[r, r * 2.4, 8]} />} color={mixC(q % 2 ? '#3f7f5a' : '#356f50', q % 3 ? '#d9822b' : '#c7a23a', s.autumn)}
						pos={[0, 1.6 + r * 1.2, 0]} shadow={false} />
					<Part geo={<coneGeometry args={[r * 0.55, r * 0.9, 8]} />} color="#ffffff" pos={[0, 1.6 + r * 2.0, 0]} out={0}
						opacity={1 - s.autumn} shadow={false} />
				</group>
			))}
			<Snow t={c.t} op={0.9 * (1 - s.autumn)} />
			{EMIT.map((e, q) => (
				<HeatArrow key={q} from={new THREE.Vector3(...e.p)} dir={new THREE.Vector3(...e.d).normalize()} k={k} t={c.t} phase={(q * 0.37) % 1}
					op={arrowsOp} />
			))}
		</ToonCtx.Provider>
	);
};

// ── 2D поверх ───────────────────────────────────────────────────────────────────────────────────
const Tag: React.FC<{cam: THREE.PerspectiveCamera; at: THREE.Vector3; text: string; show: number; color?: string; dy?: number; size?: number}> = ({
	cam, at, text, show, color = YEL, dy = 0, size = 46}) => {
	if (show <= 0) return null;
	const v = at.clone().project(cam);
	if (v.z > 1) return null;
	const x = ((v.x + 1) / 2) * W, y = ((1 - v.y) / 2) * H + dy;
	if (x < -200 || x > W + 200 || y < -100 || y > H + 100) return null;
	return (
		<div style={{position: 'absolute', left: Math.max(150, Math.min(W - 150, x)), top: y, transform: `translate(-50%,-50%) scale(${0.6 + 0.4 * show})`,
			opacity: show, fontFamily: font, fontWeight: 900, fontSize: size, color, background: 'rgba(20,22,26,.86)', padding: '6px 20px',
			borderRadius: 16, border: `4px solid ${color}`, whiteSpace: 'nowrap', boxShadow: '0 6px 18px rgba(0,0,0,.25)'}}>
			{text}
		</div>
	);
};
const Card: React.FC<{show: number; head?: string; children: React.ReactNode; color?: string; top?: number}> = ({
	show, head, children, color = YEL, top = 240}) => {
	if (show <= 0) return null;
	return (
		<div style={{position: 'absolute', top, left: 0, right: 0, display: 'flex', justifyContent: 'center', opacity: show,
			transform: `translateY(${(1 - show) * -30}px) scale(${0.85 + 0.15 * show})`}}>
			<div style={{fontFamily: font, background: 'rgba(24,26,30,.9)', border: `5px solid ${color}`, borderRadius: 30,
				padding: '16px 36px', textAlign: 'center', color: '#fff', boxShadow: '0 10px 30px rgba(0,0,0,.3)', maxWidth: 980}}>
				{head ? <div style={{fontWeight: 900, fontSize: 30, letterSpacing: 2, color, marginBottom: 4}}>{head}</div> : null}
				<div style={{fontWeight: 900, fontSize: 62, lineHeight: 1.12}}>{children}</div>
			</div>
		</div>
	);
};
const Sticker: React.FC<{show: number; text: string; top?: number; rot?: number; bg?: string; color?: string}> = ({
	show, text, top = 470, rot = -3, bg = '#fff6dc', color = '#141414'}) => {
	if (show <= 0) return null;
	return (
		<div style={{position: 'absolute', top, left: 0, right: 0, display: 'flex', justifyContent: 'center'}}>
			<div style={{fontFamily: font, fontWeight: 900, fontSize: 50, color, background: bg, padding: '10px 28px',
				transform: `rotate(${rot}deg) scale(${show})`, boxShadow: '0 6px 0 rgba(0,0,0,.18)', letterSpacing: 1, maxWidth: 960, textAlign: 'center'}}>
				{text}
			</div>
		</div>
	);
};

// Панель состояния: месяц · двор · дом · zł за сутки. Висит весь ролик.
const Hud: React.FC<{c: Clock; lang: Lang}> = ({c, lang}) => {
	const T = TXT[lang];
	const s = state(c);
	const box: React.CSSProperties = {width: 228, height: 142, borderRadius: 18, background: 'rgba(52,64,72,.88)', boxShadow: '0 6px 16px rgba(0,0,0,.25)',
		display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', fontFamily: font, color: '#fff'};
	const lab: React.CSSProperties = {fontWeight: 900, fontSize: 22, letterSpacing: 2, opacity: 0.85};
	const val: React.CSSProperties = {fontWeight: 900, fontSize: 52, lineHeight: 1.1};
	const therm = (T0: number, col: string) => (
		<div style={{position: 'absolute', left: 16, top: 22, width: 14, height: 98, borderRadius: 8, background: '#e9edf0', overflow: 'hidden'}}>
			<div style={{position: 'absolute', bottom: 0, left: 0, right: 0, height: `${Math.max(8, Math.min(100, ((T0 + 12) / 36) * 100))}%`, background: col}} />
		</div>
	);
	const zl = Math.max(0, s.inn - s.out) * ZL_PER_DEG_DAY;
	return (
		<div style={{position: 'absolute', top: 50, left: 0, right: 0, display: 'flex', justifyContent: 'center', gap: 16}}>
			<div style={{...box, background: '#fffaf0', color: '#1b1b1b', overflow: 'hidden'}}>
				<div style={{position: 'absolute', marginTop: -118, width: 228, height: 26, background: '#e0463a'}} />
				<div style={{fontWeight: 900, fontSize: s.month === 'oct' ? 30 : 40, marginTop: 18}}>{T.month[s.month]}</div>
			</div>
			<div style={{...box, position: 'relative'}}>
				{therm(s.out, BLU)}
				<div style={{...lab, marginLeft: 26}}>{T.out}</div>
				<div style={{...val, marginLeft: 26, color: BLU}}>{sgn(s.out)}°C</div>
			</div>
			<div style={{...box, position: 'relative'}}>
				{therm(s.inn, RED)}
				<div style={{...lab, marginLeft: 26}}>{T.inside}</div>
				<div style={{...val, marginLeft: 26, color: '#ff8a7a'}}>{Math.round(s.inn)}°C</div>
			</div>
			<div style={{...box}}>
				<div style={lab}>{T.perDay}</div>
				<div style={{...val, color: YEL}}>{fmt(zl)}</div>
			</div>
		</div>
	);
};

// График «температура за сутки»: площадь между «дома» и «двора» = ушедшее тепло.
const Graph: React.FC<{c: Clock; lang: Lang; show: number}> = ({c, lang, show}) => {
	const T = TXT[lang];
	if (show <= 0) return null;
	const PW = 960, PH = 720, X0 = 100, X1 = 920, Y0 = 600, Y1 = 70;
	const x = (h: number) => X0 + (h / 24) * (X1 - X0);
	const y = (t: number) => Y0 - (t / 25) * (Y0 - Y1);
	const reveal = c.i === 14 ? win(c.p(14), 0.05, 0.4) : 1;
	const kNew = c.i === 15 ? win(c.p(15), 0.1, 0.5) : c.i > 15 ? 1 : 0;
	const OUT = 4;
	const cool = (h: number) => OUT + 18 * Math.exp(-(h - 8) / 20);
	const newT = (h: number) => (h < 8 ? 22 : h <= 17 ? cool(h) : h <= 18 ? cool(17) + (22 - cool(17)) * (h - 17) : 22);
	const inside = (h: number) => 22 + (newT(h) - 22) * kNew;
	const hs = Array.from({length: 97}, (_, q) => (q / 96) * 24 * reveal);
	const inPts = hs.map((h) => `${x(h)},${y(inside(h))}`).join(' ');
	const areaPts = `${x(0)},${y(OUT)} ${inPts} ${x(24 * reveal)},${y(OUT)}`;
	const savedPts = Array.from({length: 41}, (_, q) => 8 + (q / 40) * 10).map((h) => `${x(h)},${y(inside(h))}`);
	const saved = `${x(8)},${y(22)} ${x(18)},${y(22)} ${savedPts.slice().reverse().join(' ')}`;
	return (
		<div style={{position: 'absolute', top: 470, left: 60, width: PW, height: PH, opacity: show, transform: `scale(${0.9 + 0.1 * show})`,
			background: 'rgba(255,255,255,.95)', borderRadius: 30, boxShadow: '0 12px 34px rgba(0,0,0,.3)', fontFamily: font}}>
			<svg width={PW} height={PH}>
				<polygon points={areaPts} fill={kNew > 0 ? '#3DDC84' : '#FF9F1C'} opacity={0.5} />
				{kNew > 0 ? <polygon points={saved} fill="#FF4D4D" opacity={0.18 * kNew} /> : null}
				{kNew > 0 ? (
					<polyline points={`${x(0)},${y(22)} ${x(24)},${y(22)}`} fill="none" stroke="#FF4D4D" strokeWidth={4} strokeDasharray="14 10" opacity={0.7} />
				) : null}
				<polyline points={`${x(0)},${y(OUT)} ${x(24 * reveal)},${y(OUT)}`} fill="none" stroke={BLU} strokeWidth={8} strokeLinecap="round" />
				<polyline points={inPts} fill="none" stroke="#E5392B" strokeWidth={8} strokeLinejoin="round" strokeLinecap="round" />
				<line x1={X0} y1={Y0} x2={X1} y2={Y0} stroke="#333" strokeWidth={4} />
				<line x1={X0} y1={Y0} x2={X0} y2={Y1 - 10} stroke="#333" strokeWidth={4} />
				{[0, 8, 17, 24].map((h) => (
					<text key={h} x={x(h)} y={Y0 + 52} textAnchor="middle" fontSize={34} fontWeight={900} fill="#333">{h === 0 || h === 24 ? h : `${h}:00`}</text>
				))}
				<text x={X0 - 14} y={y(22) + 12} textAnchor="end" fontSize={34} fontWeight={900} fill="#E5392B">22°</text>
				<text x={X0 - 14} y={y(OUT) + 12} textAnchor="end" fontSize={34} fontWeight={900} fill="#2a9fd8">4°</text>
				<text x={x(20.5)} y={y(22) - 18} textAnchor="middle" fontSize={32} fontWeight={900} fill="#E5392B">{T.inside}</text>
				<text x={x(20.5)} y={y(OUT) + 44} textAnchor="middle" fontSize={32} fontWeight={900} fill="#2a9fd8">{T.out}</text>
				{kNew > 0.6 ? (
					<>
						<text x={x(12.5)} y={y(19.6) + 8} textAnchor="middle" fontSize={34} fontWeight={900} fill="#c22" opacity={(kNew - 0.6) / 0.4}>{T.saved}</text>
						<text x={x(12.5)} y={y(cool(12.5)) + 50} textAnchor="middle" fontSize={30} fontWeight={700} fill="#333"
							opacity={(kNew - 0.6) / 0.4}>{T.cooling}</text>
					</>
				) : null}
			</svg>
		</div>
	);
};

// Шкала «разница температур» поверх кадра (справа): 1 кубик = 1 °C от «двора» до «дома».
const Thermo: React.FC<{c: Clock; lang: Lang; show: number}> = ({c, lang, show}) => {
	const T = TXT[lang];
	if (show <= 0) return null;
	const s = state(c);
	const TOP = 520, PX = 21, BX = 930, BW = 84;
	const yy = (t: number) => TOP + (23 - t) * PX;
	const lo = Math.round(s.out), hi = c.i === 5 || c.i === 6 ? 21 : 22;
	const n = Math.max(0, hi - lo);
	const grow = c.i === 4 ? win(c.p(4), 0.3, 0.65) : 1;
	const fly = c.i === 5 ? win(c.p(5), 0.12, 0.45) : 0;
	const hl = c.i >= 10 && c.i <= 12;
	const lab = (y: number, text: string, color: string, size = 40): React.ReactNode => (
		<div style={{position: 'absolute', right: W - BX + 18, top: y, transform: 'translateY(-50%)', fontFamily: font, fontWeight: 900, fontSize: size,
			color, background: 'rgba(20,22,26,.86)', padding: '4px 16px', borderRadius: 14, border: `4px solid ${color}`, whiteSpace: 'nowrap'}}>{text}</div>
	);
	return (
		<div style={{position: 'absolute', inset: 0, opacity: show}}>
			<div style={{position: 'absolute', left: BX - 14, top: yy(22.6), width: BW + 28, height: yy(-10.6) - yy(22.6), borderRadius: 40,
				background: 'rgba(255,255,255,.55)', border: '4px solid rgba(40,40,40,.35)'}} />
			{[-10, 0, 10, 20].map((t) => (
				<div key={t} style={{position: 'absolute', left: BX + BW + 18, top: yy(t), transform: 'translateY(-50%)', fontFamily: font, fontWeight: 900,
					fontSize: 26, color: '#1d2a33'}}>{t > 0 ? '+' + t : t}°</div>
			))}
			{Array.from({length: n}, (_, q) => {
				if (q >= grow * n + 0.001) return null;
				const t = lo + q;
				const top = q === n - 1 && hl;
				return <div key={t} style={{position: 'absolute', left: BX, top: yy(t + 1) + 1, width: BW, height: PX - 3, borderRadius: 5,
					background: top ? GRN : tempColor(t + 0.5), border: '2px solid rgba(0,0,0,.35)'}} />;
			})}
			{fly > 0 && fly < 0.99 ? (
				<div style={{position: 'absolute', left: BX + 60 * fly, top: yy(22) - 160 * fly, width: BW, height: PX - 3, borderRadius: 5, background: GRN,
					border: '2px solid rgba(0,0,0,.35)', opacity: 1 - fly, transform: `rotate(${fly * 40}deg)`}} />
			) : null}
			{grow > 0.9 ? (
				<>
					{lab(yy(hi - 0.5), `${T.inside} ${hi}°`, '#ff8a7a')}
					{lab(yy(lo + 0.5), `${T.out} ${sgn(s.out)}°`, BLU)}
					{lab((yy(hi) + yy(lo)) / 2, `Δ ${hi - lo}°`, YEL, 56)}
					{hl ? lab(yy(hi - 0.5) - 66, '1° = 1,31 zł', GRN, 36) : null}
				</>
			) : null}
		</div>
	);
};

const Overlay: React.FC<{c: Clock; lines: HeatProps['lines']; lang: Lang}> = ({c, lines, lang}) => {
	const T = TXT[lang];
	const frame = useCurrentFrame();
	const {fps} = useVideoConfig();
	const cam = makeCam(poseAt(c, lines));
	const s = state(c);
	const pop = (k: number, at: number, until = k) => {
		if (c.i < k || c.i > until) return 0;
		const l = lines[k];
		const startF = Math.round((l.s + at * (l.e - l.s)) * fps);
		if (c.i === k && frame < startF) return 0;
		return spring({frame: frame - startF, fps, config: {damping: 14, stiffness: 160}});
	};
	const colOn = c.i >= 4 && c.i <= 12 ? (c.i === 4 ? win(c.p(4), 0.2, 0.4) : 1) : c.i === 13 ? 1 - win(c.p(13), 0, 0.2) : 0;
	const graphShow = c.i === 14 ? win(c.p(14), 0, 0.12) : c.i === 15 ? 1 : 0;
	return (
		<AbsoluteFill>
			{graphShow > 0 ? <AbsoluteFill style={{background: `rgba(10,14,22,${0.35 * graphShow})`}} /> : null}
			<Hud c={c} lang={lang} />
			<Thermo c={c} lang={lang} show={colOn} />
			<Tag cam={cam} at={new THREE.Vector3(3.86, 2.0, 1.2)} text={`${Math.round(s.inn)}°C`} show={pop(1, 0.6, 1)} color="#ff8a7a" />

			<Card show={pop(0, 0.08)} head={T.heating}>{T.bill}</Card>
			<Sticker show={pop(0, 0.6)} text={T.q} top={450} />
			<Sticker show={pop(1, 0.05)} text={T.where} top={260} rot={2} />
			<Sticker show={pop(2, 0.05)} text={T.bucket} top={260} />
			<Sticker show={pop(3, 0.1)} text={T.faster} top={260} rot={2} />
			<Card show={pop(4, 0.55)} head={T.diff}>22 − 4 = <span style={{color: YEL}}>18 °C</span></Card>
			<Card show={pop(5, 0.1)} head={T.set21}>
				18 → 17
				{c.p(5) > 0.45 ? <div style={{fontSize: 54, color: GRN}}>1 : 18 ≈ −5,6 %</div> : null}
			</Card>
			<Card show={pop(6, 0.05)} head={T.season} color={GRN}>5000 : 18 ≈ <span style={{color: GRN}}>278 zł</span></Card>
			<Sticker show={pop(6, 0.5)} text={T.experts} top={1130} bg={GRN} />
			<Card show={pop(7, 0.25)} head={T.janNight} color={BLU}>22 − (−10) = 32<div style={{fontSize: 54}}>1 : 32 ≈ <span style={{color: BLU}}>3 %</span></div></Card>
			<Card show={pop(8, 0.25)} head={T.oct} color={ORG}>22 − 10 = 12<div style={{fontSize: 54}}>1 : 12 ≈ <span style={{color: ORG}}>8 %</span></div></Card>
			<Card show={pop(9, 0.0)} head={T.moreZl}>
				<span style={{color: BLU}}>{T.frost} 3 %</span>{'  ·  '}<span style={{color: ORG}}>{T.autumn} 8 %</span>
			</Card>
			<Card show={pop(10, 0.15)} head={T.frostDay} color={BLU}>
				32 × 1,31 ≈ 42 zł
				{c.p(10) > 0.5 ? <div style={{fontSize: 54}}>3 % × 42 zł = <span style={{color: GRN}}>1,31 zł</span></div> : null}
			</Card>
			<Card show={pop(11, 0.05)} head={T.octDay} color={ORG}>
				12 × 1,31 ≈ 15,7 zł
				{c.p(11) > 0.45 ? <div style={{fontSize: 54}}>8 % × 15,7 zł = <span style={{color: GRN}}>1,31 zł</span></div> : null}
			</Card>
			<Card show={pop(12, 0.05)} head={T.eachDeg} color={GRN}>{T.perDayVal}</Card>
			<Sticker show={pop(13, 0.05)} text={T.myth} top={236} bg={RED} color="#fff" rot={-4} />
			<Card show={pop(13, 0.25)} head={T.away} top={340}>8:00 → 17:00</Card>
			<Graph c={c} lang={lang} show={graphShow} />
			<Sticker show={pop(14, 0.5, 14)} text={T.area} top={260} />
			<Sticker show={pop(15, 0.6, 15)} text={T.smaller} top={260} bg={GRN} />
			<Card show={pop(16, 0.05)} head={T.conclusion} color={GRN}>{T.final}</Card>
		</AbsoluteFill>
	);
};

export const HeatDegree: React.FC<HeatProps> = ({voice, lines, lang = 'pl'}) => {
	const c = useClock(lines);
	const L: Lang = lang in TXT ? (lang as Lang) : 'pl';
	if (!lines.length) return <AbsoluteFill style={{background: '#9fd3f2'}} />;
	const night = state(c).night;
	return (
		<AbsoluteFill style={{background: 'linear-gradient(180deg,#7fb6dc 0%,#c4dced 50%,#e4eef5 75%)'}}>
			<AbsoluteFill style={{background: 'linear-gradient(180deg,#0d1430 0%,#1d2742 60%,#2c3656 80%)', opacity: night}} />
			<ThreeCanvas width={W} height={H} shadows camera={{fov: FOV, near: 0.1, far: 600, position: [16, 9, 22]}}
				gl={{antialias: true, alpha: true, preserveDrawingBuffer: true}}>
				<Scene c={c} lines={lines} />
			</ThreeCanvas>
			<Overlay c={c} lines={lines} lang={L} />
			{voice ? <Audio src={staticFile(voice)} /> : null}
		</AbsoluteFill>
	);
};
