// «Сырое» видео: опłaca się jechać na tańszą stację? Одна 3D-сцена: дорога, две заправки (рядом 6,50 и через 8 км 6,30),
// машина ездит туда-обратно, человечек заправляет. Сверху панель (тут · там · трасса · баланс), в конце схема-итог.
// Звук: фон «воздух» + эффекты (kit/Sfx). Дальше монтирует montazh.py (субтитры).
import React from 'react';
import * as THREE from 'three';
import {useThree} from '@react-three/fiber';
import {ThreeCanvas} from '@remotion/three';
import {AbsoluteFill, Audio, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';
import {loadFont} from '@remotion/google-fonts/Montserrat';
import {Beam, Box, Solid, ToonCtx, useToon} from './kit/toon';
import {Person} from './kit/Person';
import {Cycle} from './kit/Cycle';
import {Cue, SfxTrack} from './kit/Sfx';

const font = loadFont('normal', {weights: ['700', '900'], subsets: ['latin', 'latin-ext', 'cyrillic']}).fontFamily;
const clamp = {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'} as const;
const W = 1080, H = 1920, FOV = 50;
const YEL = '#FFD23F', RED = '#FF4D4D', ORG = '#FF9F1C', GRN = '#3DDC84', BLU = '#5EC8FF';
const KM = 5; // 1 км = 5 единиц сцены
const XB = 8 * KM; // дальняя станция
const COST = 1.12 * 6.3; // 7,06 zł за дорогу

export type FuelProps = {voice: string; lines: {s: number; e: number}[]; duration: number; lang?: 'pl'; sfx?: Record<string, string>};

const TXT = {
	pl: {
		here: 'TU', there: 'TAM', trip: 'TRASA', bal: 'BILANS', q: 'OPŁACA SIĘ JECHAĆ?', diff: 'RÓŻNICA', perL: '20 gr / litr',
		tank: 'PEŁNY BAK', back: 'TAM I Z POWROTEM', burn: 'SPALANIE', cost: 'KOSZT DROGI', result: 'WYNIK', half: 'BAK 20 L',
		limit: 'GRANICA?', oneKm: '1 KM OBJAZDU', limitKm: 'GRANICA', rule: 'PROSTA ZASADA', zero: 'NAJTAŃSZY OBJAZD = 0 KM',
		gain: 'ZYSK', costN: 'KOSZT', go: 'JEDŹ, GDY ZYSK > KOSZT', litres: 'LITRY', priceDiff: 'RÓŻNICA CENY', km2: 'KM × 2',
		cons: 'SPALANIE', l100: '7 l / 100 km', barely: 'LEDWO SIĘ OPŁACA', lose: 'TRACISZ',
	},
};
type Lang = keyof typeof TXT;

// ── время ─────────────────────────────────────────────────────────────────────────────────────
type Clock = {t: number; i: number; p: (k: number) => number};
const useClock = (lines: FuelProps['lines']): Clock => {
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
const fmt = (x: number, d = 2) => x.toFixed(d).replace('.', ',');

// ── состояние истории ───────────────────────────────────────────────────────────────────────────
const state = (c: Clock) => {
	const {i, p} = c;
	let carX = 0, km = 0, tank = 0, bal = 0, burned = 0;
	const go = i === 3 ? win(p(3), 0.15, 0.9) : 0;
	const back = i === 4 ? win(p(4), 0.05, 0.8) : 0;
	if (i === 3) carX = XB * go;
	if (i === 4) carX = XB * (1 - back);
	km = i < 3 ? 0 : i === 3 ? 8 * go : i === 4 ? 8 + 8 * back : 16;
	tank = i < 2 ? 0 : i === 2 ? 40 * win(p(2), 0.05, 0.45) : i === 8 ? interpolate(p(8), [0, 0.15], [40, 20], clamp) : i === 8 ? 20 : 40;
	if (i > 8) tank = 40;
	burned = i < 5 ? 0 : i === 5 ? 1.12 * win(p(5), 0.4, 0.9) : 1.12;
	const gain = i < 2 ? 0 : i === 2 ? 8 * win(p(2), 0.5, 0.75) : i === 8 ? interpolate(p(8), [0.2, 0.45], [8, 4], clamp) : 8;
	const cost = i < 6 ? 0 : i === 6 ? COST * win(p(6), 0.3, 0.7) : COST;
	bal = gain - cost;
	if (i >= 9) bal = 8 - COST;
	const person = i <= 2 || i >= 13 ? 1 : 0;
	return {carX, km, tank, bal, burned, gain, cost, person};
};

// ── камера ─────────────────────────────────────────────────────────────────────────────────────
type Pose = [number, number, number, number, number, number];
const KEYS: {a: Pose; b: Pose}[] = [
	{a: [-18, 19, 2, 22, 0, -1.5], b: [-16, 18, 2, 22, 0, -1.5]}, // 0 обе станции, цены
	{a: [-16, 18, 2, 22, 0, -1.5], b: [-14, 17, 2, 22, 0, -1.5]}, // 1 разница
	{a: [5, 4, 9, 0, 1.2, -1.5], b: [4.5, 3.8, 8, 0, 1.2, -1.5]}, // 2 заправляет у колонки
	{a: [-10, 9, 14, 14, 0, 0], b: [-6, 8, 12, 24, 0, 0]}, // 3 едет туда
	{a: [-6, 8, 12, 24, 0, 0], b: [-10, 9, 14, 14, 0, 0]}, // 4 обратно
	{a: [6, 5, 11, 0, 0.8, 0.5], b: [5.5, 4.8, 10, 0, 0.8, 0.5]}, // 5 спалила
	{a: [6, 5, 11, 0, 0.8, 0.5], b: [5.5, 4.8, 10, 0, 0.8, 0.5]}, // 6 стоимость
	{a: [-16, 18, 2, 22, 0, -1.5], b: [-15, 17.5, 2, 22, 0, -1.5]}, // 7 итог
	{a: [6, 5, 11, 0, 0.8, 0.5], b: [5.5, 4.8, 10, 0, 0.8, 0.5]}, // 8 бак 20 л
	{a: [-9, 12, 2.5, 8, 0, 0], b: [-8, 11.5, 2.5, 8, 0, 0]}, // 9 граница?
	{a: [-7, 9, 3.5, 4, 0, 0.5], b: [-6.5, 8.6, 3.5, 4, 0, 0.5]}, // 10 один км
	{a: [-16, 21, 2, 26, 0, -0.5], b: [-15, 20.5, 2, 26, 0, -0.5]}, // 11 девять км
	{a: [-15, 20.5, 2, 26, 0, -0.5], b: [-14, 20, 2, 26, 0, -0.5]}, // 12 правило
	{a: [5, 3.6, 9, 0, 1.2, -1.5], b: [4.5, 3.4, 8, 0, 1.2, -1.5]}, // 13 тankuj po drodze
	{a: [-16, 18, 2, 22, 0, -1.5], b: [-20, 22, 2, 22, 0, -1.5]}, // 14 схема-итог
];
const lerpPose = (x: Pose, y: Pose, k: number) => x.map((v, n) => v + (y[n] - v) * k) as Pose;
const poseAt = (c: Clock, lines: FuelProps['lines']): Pose => {
	const k = Math.min(c.i, KEYS.length - 1);
	const l = lines[c.i];
	const next = lines[c.i + 1];
	const start = c.i === 0 ? 0 : l.s - 0.25;
	const end = next ? next.s - 0.25 : l.e + 1.2;
	const r = Math.max(0, Math.min(1, (c.t - start) / (end - start)));
	let base = lerpPose(KEYS[k].a, KEYS[k].b, r);
	if (c.i === 3 || c.i === 4) {
		// камера следит за машиной
		const s = state(c);
		base = [s.carX - 14, 9, 3.5, s.carX + 8, 0, 0];
	}
	if (c.i === 0) return base;
	const prevK = Math.min(c.i - 1, KEYS.length - 1);
	const prev = c.i - 1 === 4 ? ([-14, 9, 3.5, 8, 0, 0] as Pose) : KEYS[prevK].b;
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

// ── предметы ───────────────────────────────────────────────────────────────────────────────────
const Station: React.FC<{x: number; color: string}> = ({x, color}) => (
	<group position={[x, 0, -4.6]}>
		<Box size={[9, 0.12, 5]} pos={[0, 0.06, 0]} color="#c9ccd1" />
		{[-3.6, 3.6].flatMap((px) => [-1.6, 1.6].map((pz) => <Box key={`${px}${pz}`} size={[0.3, 4, 0.3]} pos={[px, 2.12, pz]} color="#f2f2f2" />))}
		<Box size={[9.4, 0.5, 4.6]} pos={[0, 4.37, 0]} color="#ffffff" />
		<Box size={[9.42, 0.22, 4.62]} pos={[0, 4.24, 0]} color={color} edges={false} />
		{[-1.8, 1.8].map((px) => (
			<group key={px} position={[px, 0, 1.6]}>
				<Box size={[0.8, 1.6, 0.55]} pos={[0, 0.92, 0]} color="#f4f4f4" />
				<Box size={[0.82, 0.3, 0.57]} pos={[0, 1.55, 0]} color={color} edges={false} />
				<Box size={[0.5, 0.3, 0.05]} pos={[0, 1.15, 0.3]} color="#1e2a33" edges={false} />
			</group>
		))}
		<Box size={[3.2, 0.9, 2.4]} pos={[0, 0.57, -1.2]} color="#e8e8e8" />
		<Box size={[1.4, 5.2, 0.35]} pos={[5.6, 2.72, 2.2]} color={color} />
		<Box size={[1.2, 1.2, 0.37]} pos={[5.6, 4.4, 2.2]} color="#1e2a33" edges={false} />
	</group>
);
const Car: React.FC<{x: number; z?: number}> = ({x, z = 0.9}) => {
	const roll = -x / 0.42;
	return (
		<group position={[x, 0, z]}>
			<Box size={[3.6, 0.75, 1.7]} pos={[0, 0.72, 0]} color="#e04a3c" />
			<Box size={[2.0, 0.65, 1.5]} pos={[-0.2, 1.42, 0]} color="#e04a3c" />
			<Box size={[0.05, 0.5, 1.3]} pos={[0.82, 1.42, 0]} color="#9fd8f5" edges={false} shadow={false} />
			<Box size={[1.8, 0.5, 0.05]} pos={[-0.2, 1.42, 0.76]} color="#9fd8f5" edges={false} shadow={false} />
			{[-1.15, 1.15].flatMap((wx) => [-0.85, 0.85].map((wz) => (
				<group key={`${wx}${wz}`} position={[wx, 0.42, wz]} rotation={[Math.PI / 2, 0, 0]}>
					<group rotation={[0, roll, 0]}>
						<Solid geo={<cylinderGeometry args={[0.42, 0.42, 0.3, 14]} />} color="#222" />
						<Box size={[0.5, 0.31, 0.12]} pos={[0, 0, 0]} color="#bbb" edges={false} shadow={false} />
					</group>
				</group>
			)))}
			<Box size={[0.08, 0.22, 0.4]} pos={[1.82, 0.8, 0.55]} color="#fff6b0" edges={false} emissive="#fff6b0" ei={0.5} />
			<Box size={[0.08, 0.22, 0.4]} pos={[1.82, 0.8, -0.55]} color="#fff6b0" edges={false} emissive="#fff6b0" ei={0.5} />
		</group>
	);
};
const TREES: [number, number, number][] = [[-12, -10, 1.6], [-4, -12, 2], [12, -11, 1.8], [22, -12, 2.2], [30, -10, 1.7], [52, -11, 2],
	[-10, 9, 1.6], [8, 10, 1.8], [18, 9.5, 2], [34, 10, 1.6], [48, 9, 2.2], [60, -9, 2.4], [26, -16, 2.6], [-20, -14, 2.4]];

const Scene: React.FC<{c: Clock; lines: FuelProps['lines']}> = ({c, lines}) => {
	const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
	const pose = poseAt(c, lines);
	camera.position.set(pose[0], pose[1], pose[2]);
	camera.lookAt(pose[3], pose[4], pose[5]);
	camera.updateMatrixWorld();
	const g = useToon();
	const s = state(c);
	// 1 км объезда (реплика 10): туда и обратно; 9 км (реплика 11): отрезки по очереди
	const one = c.i === 10 ? win(c.p(10), 0.15, 0.45) : 0;
	const oneBack = c.i === 10 ? win(c.p(10), 0.45, 0.7) : 0;
	const nine = c.i === 11 ? 9 * win(c.p(11), 0.08, 0.5) : c.i === 12 ? 9 : 0;
	const atPump = c.i === 2 || c.i === 13;
	return (
		<ToonCtx.Provider value={g}>
			<fog attach="fog" args={['#dceaf2', 60, 160]} />
			<ambientLight intensity={0.6} />
			<hemisphereLight args={['#e6f3ff', '#9aa7b4', 0.35]} />
			<directionalLight position={[-20, 32, 24]} intensity={3.0} castShadow shadow-mapSize={[4096, 4096]} shadow-bias={-0.0004}
				shadow-normalBias={0.03} shadow-camera-left={-40} shadow-camera-right={70} shadow-camera-top={30} shadow-camera-bottom={-30}
				shadow-camera-near={1} shadow-camera-far={160} />
			<mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 0]} receiveShadow>
				<planeGeometry args={[400, 400]} />
				<meshToonMaterial color="#bcd99a" gradientMap={g} />
			</mesh>
			{/* дорога и разметка */}
			<Box size={[140, 0.06, 4.2]} pos={[20, 0.03, 1]} color="#5b6168" edges={false} />
			{Array.from({length: 46}, (_, k) => (
				<Box key={k} size={[1.4, 0.012, 0.16]} pos={[-40 + k * 3, 0.066, 1]} color="#f5f5f5" edges={false} shadow={false} />
			))}
			{/* столбики километров */}
			{Array.from({length: 10}, (_, k) => (
				<Box key={k} size={[0.18, 0.9, 0.18]} pos={[k * KM, 0.45, 3.4]} color={k === 8 ? GRN : '#f2f2f2'} />
			))}
			<Station x={0} color="#e0463a" />
			<Station x={XB} color="#2fae5f" />
			{/* дом у первой станции */}
			<group position={[-10, 0, -4]}>
				<Box size={[4, 2.6, 3.4]} pos={[0, 1.32, 0]} color="#f1dfbd" />
				{[-1, 1].map((sz) => (
					<Box key={sz} size={[4.6, 0.2, 2.3]} pos={[0, 3.15, sz * 0.92]} rot={[sz * 0.6, 0, 0]} color="#b9483a" />
				))}
			</group>
			{TREES.map(([x, z, r], q) => (
				<group key={q} position={[x, 0, z]}>
					<Solid geo={<cylinderGeometry args={[0.2, 0.3, 1.6, 8]} />} color="#7a4a2a" pos={[0, 0.8, 0]} shadow={false} />
					<Solid geo={<coneGeometry args={[r, r * 2.4, 8]} />} color={q % 2 ? '#3f7f5a' : '#356f50'} pos={[0, 1.6 + r * 1.2, 0]} />
				</group>
			))}
			<Car x={s.carX} />
			{/* человечек: у колонки заправляет, в начале смотрит в телефон */}
			<Person pos={[atPump ? 1.4 : -1.6, 0.12, atPump ? -0.5 : -0.9]} rotY={atPump ? Math.PI * 0.95 : 0.4} opacity={s.person}
				armR={atPump ? 1.3 : c.i === 0 ? 1.9 : 0.9} armL={c.i === 13 ? 0 : 0.2} wave={c.i === 13 ? c.p(13) : 0} />
			{atPump ? <Beam a={new THREE.Vector3(1.8, 1.2, -3)} b={new THREE.Vector3(1.4, 1.0, 0.1)} r={0.04} color="#222" /> : null}
			{/* объезд 1 км */}
			{one > 0 ? <Beam a={new THREE.Vector3(0, 0.25, 0.4)} b={new THREE.Vector3(KM * one, 0.25, 0.4)} r={0.16} color={ORG} /> : null}
			{oneBack > 0 ? <Beam a={new THREE.Vector3(KM, 0.25, 1.6)} b={new THREE.Vector3(KM * (1 - oneBack), 0.25, 1.6)} r={0.16} color={BLU} /> : null}
			{Array.from({length: Math.ceil(nine)}, (_, k) => (
				<Beam key={k} a={new THREE.Vector3(k * KM + 0.15, 0.25, 1)} b={new THREE.Vector3((k + Math.min(1, nine - k)) * KM - 0.15, 0.25, 1)}
					r={0.22} color={k < 8 ? GRN : YEL} />
			))}
		</ToonCtx.Provider>
	);
};

// ── 2D поверх ───────────────────────────────────────────────────────────────────────────────────
const Tag: React.FC<{cam: THREE.PerspectiveCamera; at: THREE.Vector3; text: string; show: number; color?: string; size?: number}> = ({
	cam, at, text, show, color = YEL, size = 46}) => {
	if (show <= 0) return null;
	const v = at.clone().project(cam);
	if (v.z > 1) return null;
	const x = ((v.x + 1) / 2) * W, y = ((1 - v.y) / 2) * H;
	if (x < -200 || x > W + 200 || y < 250 || y > 1250) return null;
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
				<div style={{fontWeight: 900, fontSize: 60, lineHeight: 1.12}}>{children}</div>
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
// Панель: цена тут · цена там · трасса · баланс. Висит весь ролик.
const Hud: React.FC<{c: Clock; lang: Lang}> = ({c, lang}) => {
	const T = TXT[lang];
	const s = state(c);
	const box: React.CSSProperties = {width: 228, height: 142, borderRadius: 18, background: 'rgba(52,64,72,.88)', boxShadow: '0 6px 16px rgba(0,0,0,.25)',
		display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', fontFamily: font, color: '#fff'};
	const lab: React.CSSProperties = {fontWeight: 900, fontSize: 22, letterSpacing: 2, opacity: 0.85};
	const val: React.CSSProperties = {fontWeight: 900, fontSize: 50, lineHeight: 1.1};
	const balCol = s.bal > 0.05 ? GRN : s.bal < -0.05 ? RED : '#fff';
	return (
		<div style={{position: 'absolute', top: 50, left: 0, right: 0, display: 'flex', justifyContent: 'center', gap: 16}}>
			<div style={{...box, borderTop: '10px solid #e0463a'}}><div style={lab}>{T.here}</div><div style={val}>6,50</div></div>
			<div style={{...box, borderTop: '10px solid #2fae5f'}}><div style={lab}>{T.there}</div><div style={val}>6,30</div></div>
			<div style={box}><div style={lab}>{T.trip}</div><div style={{...val, color: BLU}}>{Math.round(s.km)} km</div></div>
			<div style={box}><div style={lab}>{T.bal}</div><div style={{...val, color: balCol}}>{s.bal > 0.05 ? '+' : s.bal < -0.05 ? '−' : ''}{fmt(Math.abs(s.bal))}</div></div>
		</div>
	);
};

type Lines = FuelProps['lines'];
const popAt = (lines: Lines, k: number, at: number) => lines[k] ? lines[k].s + at * (lines[k].e - lines[k].s) : -1;
// Когда что появляется: те же моменты дают и карточки, и звуки (pop/coin/…).
const SHOW: [number, number, Cue['s']][] = [
	[0, 0.62, 'pop'], [1, 0.05, 'pop'], [2, 0.5, 'coin'], [3, 0.05, 'whoosh'], [4, 0.05, 'whoosh'], [5, 0.4, 'pop'], [6, 0.3, 'pop'],
	[7, 0.08, 'coin'], [8, 0.3, 'buzz'], [9, 0.05, 'pop'], [10, 0.7, 'pop'], [11, 0.55, 'ding'], [12, 0.05, 'ding'], [13, 0.2, 'pop'], [14, 0.02, 'whoosh'],
];
const cuesFor = (lines: Lines): Cue[] => {
	const out: Cue[] = SHOW.map(([k, at, s]) => ({t: popAt(lines, k, at), s})).filter((x) => x.t > 0);
	// щелчки счётчика километров по дороге
	for (const k of [3, 4]) for (let q = 0; q < 8; q++) out.push({t: popAt(lines, k, 0.15 + q * 0.09), s: 'tick', v: 0.7});
	// узлы схемы-итога
	for (let q = 0; q < 5; q++) out.push({t: popAt(lines, 14, 0.06 + q * 0.13), s: 'pop', v: 0.8});
	return out;
};

const Overlay: React.FC<{c: Clock; lines: Lines; lang: Lang}> = ({c, lines, lang}) => {
	const T = TXT[lang];
	const frame = useCurrentFrame();
	const {fps} = useVideoConfig();
	const cam = makeCam(poseAt(c, lines));
	const s = state(c);
	const pop = (k: number, at: number, until = k) => {
		if (c.i < k || c.i > until) return 0;
		const startF = Math.round(popAt(lines, k, at) * fps);
		if (c.i === k && frame < startF) return 0;
		return spring({frame: frame - startF, fps, config: {damping: 14, stiffness: 160}});
	};
	const sum = c.i === 14 ? win(c.p(14), 0.02, 0.75) : 0;
	return (
		<AbsoluteFill>
			{sum > 0 ? <AbsoluteFill style={{background: `rgba(10,14,22,${0.45 * Math.min(1, sum * 3)})`}} /> : null}
			<Hud c={c} lang={lang} />
			<Tag cam={cam} at={new THREE.Vector3(5.6, 6.2, -2.4)} text="6,50 zł" show={pop(0, 0.15, 1)} color={RED} size={54} />
			<Tag cam={cam} at={new THREE.Vector3(XB + 5.6, 6.2, -2.4)} text="6,30 zł" show={pop(0, 0.4, 1)} color={GRN} size={54} />
			<Tag cam={cam} at={new THREE.Vector3(XB / 2, 1.2, 3.4)} text="8 km" show={pop(0, 0.5, 1)} color={BLU} size={50} />
			<Tag cam={cam} at={new THREE.Vector3(s.carX, 3, 0.9)} text={`${fmt(s.km, 1)} km`} show={c.i === 3 || c.i === 4 ? 1 : 0} color={BLU} />

			<Sticker show={pop(0, 0.62)} text={T.q} top={260} />
			<Card show={pop(1, 0.05)} head={T.diff} top={1080}>6,50 − 6,30 = <span style={{color: GRN}}>0,20 zł</span></Card>
			<Card show={pop(2, 0.15)} head={T.tank} color={GRN}>
				{Math.round(s.tank)} l
				{c.p(2) > 0.5 ? <div style={{fontSize: 54}}>40 × 0,20 = <span style={{color: GRN}}>8 zł</span></div> : null}
			</Card>
			<Sticker show={pop(3, 0.05, 3)} text={T.back} top={260} rot={2} />
			<Card show={pop(4, 0.6)} color={BLU}>8 + 8 = <span style={{color: BLU}}>16 km</span></Card>
			<Card show={pop(5, 0.1)} head={T.burn} color={ORG}>
				{T.l100}
				{c.p(5) > 0.4 ? <div style={{fontSize: 54}}>16 × 7 : 100 = <span style={{color: ORG}}>1,12 l</span></div> : null}
			</Card>
			<Card show={pop(6, 0.3)} head={T.cost} color={RED}>1,12 × 6,30 ≈ <span style={{color: RED}}>7,06 zł</span></Card>
			<Card show={pop(7, 0.08)} head={T.result}>
				8 − 7,06 = <span style={{color: GRN}}>0,94 zł</span>
				{c.p(7) > 0.6 ? <div style={{fontSize: 46}}>+ ~30 min</div> : null}
			</Card>
			<Card show={pop(8, 0.05)} head={T.half} color={RED}>
				20 × 0,20 = 4 zł
				{c.p(8) > 0.55 ? <div style={{fontSize: 54}}>4 − 7,06 = <span style={{color: RED}}>−3,06 zł</span></div> : null}
			</Card>
			<Sticker show={pop(9, 0.05)} text={T.limit} top={260} />
			<Card show={pop(10, 0.1)} head={T.oneKm} color={ORG}>
				1 + 1 = 2 km → 0,14 l
				{c.p(10) > 0.65 ? <div style={{fontSize: 54}}>0,14 × 6,30 ≈ <span style={{color: ORG}}>0,88 zł</span></div> : null}
			</Card>
			<Card show={pop(11, 0.05)} head={T.limitKm} color={GRN}>8 : 0,88 ≈ <span style={{color: GRN}}>9 km</span></Card>
			<Sticker show={pop(11, 0.62)} text={T.barely} top={1130} bg={YEL} />
			<Tag cam={cam} at={new THREE.Vector3(9 * KM, 1.6, 1)} text="9 km" show={c.i === 11 && c.p(11) > 0.5 ? 1 : 0} color={YEL} />
			<Card show={pop(12, 0.05)} head={T.rule} color={GRN}>10 gr → ≈ 4,5 km</Card>
			<Sticker show={pop(13, 0.2)} text={T.zero} top={260} bg={GRN} />
			<Cycle font={font} p={sum} mode="radial" top={420} size={940} center={T.go} centerColor={GRN} nodes={[
				{text: T.litres, sub: '40 l', color: GRN},
				{text: T.priceDiff, sub: '0,20 zł', color: GRN},
				{text: T.km2, sub: '8 + 8 km', color: RED},
				{text: T.cons, sub: T.l100, color: RED},
			]} />
		</AbsoluteFill>
	);
};

export const FuelTrip: React.FC<FuelProps> = ({voice, lines, lang = 'pl', sfx}) => {
	const c = useClock(lines);
	const L: Lang = lang in TXT ? (lang as Lang) : 'pl';
	if (!lines.length) return <AbsoluteFill style={{background: '#9fd3f2'}} />;
	return (
		<AbsoluteFill style={{background: 'linear-gradient(180deg,#7fb6dc 0%,#c4dced 50%,#e4eef5 75%)'}}>
			<ThreeCanvas width={W} height={H} dpr={1.5} shadows camera={{fov: FOV, near: 0.1, far: 600, position: [-14, 13, 22]}}
				gl={{antialias: true, alpha: true, preserveDrawingBuffer: true}}>
				<Scene c={c} lines={lines} />
			</ThreeCanvas>
			<Overlay c={c} lines={lines} lang={L} />
			{voice ? <Audio src={staticFile(voice)} /> : null}
			<SfxTrack files={sfx} cues={cuesFor(lines)} />
		</AbsoluteFill>
	);
};
