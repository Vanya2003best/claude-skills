// «Сырое» видео: высота дерева по тени (подобные треугольники). Одна 3D-сцена (three.js), камера летит без склеек,
// тени — настоящие от солнца; поверх — карточки и ярлыки. Дальше его монтирует montazh.py (субтитры).
import React, {useMemo} from 'react';
import * as THREE from 'three';
import {useThree} from '@react-three/fiber';
import {ThreeCanvas} from '@remotion/three';
import {AbsoluteFill, Audio, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';
import {loadFont} from '@remotion/google-fonts/Montserrat';

const font = loadFont('normal', {weights: ['700', '900'], subsets: ['latin', 'latin-ext', 'cyrillic']}).fontFamily;
const clamp = {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'} as const;
const W = 1080, H = 1920, FOV = 50;
const TREE_H = 8;
const STICK = new THREE.Vector3(3, 0, 3.5);
const BASE_EL = Math.atan(TREE_H / 12.8); // солнце, при котором тень дерева 12,8 м
const deg = Math.PI / 180;
const YEL = '#FFD23F', RED = '#FF4D4D', ORG = '#FF9F1C', GRN = '#3DDC84';

export type TreeProps = {voice: string; lines: {s: number; e: number}[]; duration: number; lang?: 'ru' | 'pl'};

const TXT = {
	ru: {u: 'м', cm: 'см', height: 'ВЫСОТА?', more2: 'ещё 2 м', morning: 'УТРО', noon: 'ПОЛДЕНЬ', now: 'СЕЙЧАС',
		shadowNotH: 'тень ≠ высота', shadow: 'ТЕНЬ', rays: 'ЛУЧИ ПАРАЛЛЕЛЬНЫ', similar: 'ПОДОБНЫЕ ТРЕУГОЛЬНИКИ',
		howMany: 'ВО СКОЛЬКО РАЗ ДЛИННЕЕ ТЕНЬ', treeHouse: 'ДЕРЕВО · ДОМ', catch: 'ПОДВОХ', blurry: 'край тени размыт',
		err20: 'ОШИБЛИСЬ НА 20 СМ', stick2: 'ПАЛКА 2 М · ТА ЖЕ ОШИБКА', sun45: 'СОЛНЦЕ НА 45°', shadowEqH: 'тень = высота',
		time: 'ВРЕМЯ', both: 'МЕРЬ ОБЕ ТЕНИ СРАЗУ', thales: 'ФАЛЕС · ~600 ДО Н. Э.', heightHead: 'ВЫСОТА',
		formula: 'палка × тень дерева : тень палки'},
	pl: {u: 'm', cm: 'cm', height: 'WYSOKOŚĆ?', more2: 'jeszcze 2 m', morning: 'RANO', noon: 'POŁUDNIE', now: 'TERAZ',
		shadowNotH: 'cień ≠ wysokość', shadow: 'CIEŃ', rays: 'PROMIENIE RÓWNOLEGŁE', similar: 'TRÓJKĄTY PODOBNE',
		howMany: 'ILE RAZY DŁUŻSZY CIEŃ', treeHouse: 'DRZEWO · DOM', catch: 'HACZYK', blurry: 'krawędź cienia rozmyta',
		err20: 'BŁĄD O 20 CM', stick2: 'KIJ 2 M · TEN SAM BŁĄD', sun45: 'SŁOŃCE NA 45°', shadowEqH: 'cień = wysokość',
		time: 'GODZINA', both: 'MIERZ OBA CIENIE NARAZ', thales: 'TALES · ~600 P.N.E.', heightHead: 'WYSOKOŚĆ',
		formula: 'kij × cień drzewa : cień kija'},
};

// ── время: какая реплика сейчас и где мы внутри неё ─────────────────────────────────────────────
type Clock = {t: number; i: number; p: (k: number) => number; on: (k: number) => boolean};
const useClock = (lines: TreeProps['lines']): Clock => {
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
	return {t, i, p, on: (k) => i === k};
};
const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const win = (x: number, a: number, b: number) => ease(Math.max(0, Math.min(1, (x - a) / (b - a))));

// ── солнце, палка и что «намерили» ─────────────────────────────────────────────────────────────
const sunAt = (c: Clock) => {
	let el = BASE_EL, az = 0;
	if (c.i === 3) el = interpolate(c.p(3), [0, 0.3, 0.62, 0.92], [BASE_EL, 14 * deg, 62 * deg, BASE_EL], clamp);
	if (c.i === 12) el = interpolate(c.p(12), [0.05, 0.4], [BASE_EL, 45 * deg], clamp);
	if (c.i === 13) {
		el = interpolate(c.p(13), [0.15, 0.55], [45 * deg, 60 * deg], clamp);
		az = interpolate(c.p(13), [0.55, 0.9], [0, -28 * deg], clamp);
	}
	if (c.i === 14) {
		el = interpolate(c.p(14), [0, 0.3], [60 * deg, BASE_EL], clamp);
		az = interpolate(c.p(14), [0, 0.3], [-28 * deg, 0], clamp);
	}
	const dir = new THREE.Vector3(Math.cos(az), 0, Math.sin(az)); // куда ложится тень
	const toSun = new THREE.Vector3(-dir.x * Math.cos(el), Math.sin(el), -dir.z * Math.cos(el)).normalize();
	return {el, az, dir, toSun};
};
const stickH = (c: Clock) => (c.i < 11 ? 1 : c.i === 11 ? interpolate(c.p(11), [0.1, 0.4], [1, 2], clamp) : 2);
const stickShown = (c: Clock) => (c.i < 4 ? 0 : c.i === 4 ? win(c.p(4), 0.05, 0.3) : 1);

// ── камера: точка на каждую реплику, перелёт ~1 с, внутри реплики — медленный наезд ───────────────
type Pose = [number, number, number, number, number, number];
const KEYS: {a: Pose; b: Pose}[] = [
	{a: [17, 10, 23, 1, 3.5, -6], b: [13, 8, 18, 1, 3.5, -6]},
	{a: [12, 15, 12, 0, 0, -5], b: [11, 14, 10, 0, 0, -5]},
	{a: [5.5, 19, 28, 5.3, 1, 0], b: [5.6, 17.5, 26, 5.4, 1, 0]},
	{a: [6.5, 22, 32, 5.8, 1, 0], b: [6.5, 21, 31, 5.8, 1, 0]},
	{a: [6.6, 2.1, 9.2, 3.8, 0.6, 3.5], b: [6.1, 1.8, 8.1, 3.8, 0.5, 3.5]},
	{a: [9, 7, 27, 5, 4, 1], b: [8, 8, 25, 5, 4, 1]},
	{a: [6, 5, 24, 5, 3.5, 1.5], b: [5, 5.5, 22, 5, 3.5, 1.5]},
	{a: [3, 5, 18, 0, 4.2, 0], b: [2.5, 5, 16.5, 0, 4.2, 0]},
	{a: [26, 9, -2, 0, 2.5, -5.5], b: [24, 8, -4, 0, 2.5, -5.5]},
	{a: [7.0, 1.8, 7.2, 4.0, 0.35, 3.5], b: [6.4, 1.5, 6.4, 4.2, 0.25, 3.5]},
	{a: [5, 5.5, 20, -0.3, 5, 1], b: [4.5, 5.5, 18.5, -0.3, 5, 1]},
	{a: [6, 5, 18, 1, 4.5, 1.5], b: [5.5, 5, 17, 1, 4.5, 1.5]},
	{a: [9, 9, 25, 5, 2, 1], b: [8, 9, 23, 5, 2, 1]},
	{a: [4, 18, 19, 4, 0, 1], b: [3, 19, 18, 4, 0, 1]},
	{a: [26, 14, 34, -6, 5, -22], b: [32, 20, 44, -10, 6, -28]},
];
const lerpPose = (x: Pose, y: Pose, k: number) => x.map((v, n) => v + (y[n] - v) * k) as Pose;
const poseAt = (c: Clock, lines: TreeProps['lines']): Pose => {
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

// ── 3D-кирпичики ───────────────────────────────────────────────────────────────────────────────
const useToon = () =>
	useMemo(() => {
		const t = new THREE.DataTexture(new Uint8Array([90, 90, 90, 255, 175, 175, 175, 255, 255, 255, 255, 255]), 3, 1);
		t.minFilter = THREE.NearestFilter;
		t.magFilter = THREE.NearestFilter;
		t.needsUpdate = true;
		return t;
	}, []);
const ToonCtx = React.createContext<THREE.Texture | null>(null);
const Mat: React.FC<{color: string; opacity?: number}> = ({color, opacity = 1}) => {
	const g = React.useContext(ToonCtx);
	return <meshToonMaterial color={color} gradientMap={g} transparent={opacity < 1} opacity={opacity} depthWrite={opacity >= 1} />;
};
// Деталь с чёрной обводкой (вывернутая оболочка).
const Part: React.FC<{geo: React.ReactElement; color: string; pos?: [number, number, number]; rot?: [number, number, number];
	scale?: [number, number, number]; out?: number; opacity?: number; shadow?: boolean}> = ({geo, color, pos = [0, 0, 0], rot = [0, 0, 0],
	scale = [1, 1, 1], out = 0.05, opacity = 1, shadow = true}) => (
	<group position={pos} rotation={rot} scale={scale}>
		<mesh castShadow={shadow && opacity >= 1} receiveShadow>
			{geo}
			<Mat color={color} opacity={opacity} />
		</mesh>
		{out > 0 && opacity > 0.2 ? (
			<mesh scale={[1 + out, 1 + out * 0.6, 1 + out]}>
				{geo}
				<meshBasicMaterial color="#1a1a1a" side={THREE.BackSide} transparent={opacity < 1} opacity={opacity} />
			</mesh>
		) : null}
	</group>
);
// Брусок между двумя точками (луч, рулетка, мерка).
const Beam: React.FC<{a: THREE.Vector3; b: THREE.Vector3; r?: number; color: string; glow?: boolean; opacity?: number}> = ({
	a, b, r = 0.05, color, glow = false, opacity = 1}) => {
	const d = new THREE.Vector3().subVectors(b, a);
	const len = d.length();
	if (len < 1e-3 || opacity <= 0) return null;
	const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
	const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
	return (
		<mesh position={mid} quaternion={q}>
			<boxGeometry args={[r * 2, len, r * 2]} />
			{glow ? <meshBasicMaterial color={color} transparent opacity={opacity} /> : <Mat color={color} opacity={opacity} />}
		</mesh>
	);
};
const Tri: React.FC<{pts: THREE.Vector3[]; color: string; opacity: number}> = ({pts, color, opacity}) => {
	const geo = useMemo(() => new THREE.BufferGeometry(), []);
	geo.setAttribute('position', new THREE.Float32BufferAttribute(pts.flatMap((v) => [v.x, v.y, v.z]), 3));
	geo.computeVertexNormals();
	if (opacity <= 0) return null;
	return (
		<mesh geometry={geo}>
			<meshBasicMaterial color={color} transparent opacity={opacity} side={THREE.DoubleSide} depthWrite={false} />
		</mesh>
	);
};

const Spruce: React.FC<{opacity?: number}> = ({opacity = 1}) => (
	<group>
		<Part geo={<cylinderGeometry args={[0.22, 0.32, 1.6, 10]} />} color="#7a4a2a" pos={[0, 0.8, 0]} opacity={opacity} />
		<Part geo={<coneGeometry args={[2.4, 3.6, 9]} />} color="#2f8f4e" pos={[0, 3.0, 0]} opacity={opacity} />
		<Part geo={<coneGeometry args={[1.9, 3.2, 9]} />} color="#38a35a" pos={[0, 4.8, 0]} opacity={opacity} />
		<Part geo={<coneGeometry args={[1.3, 3.0, 9]} />} color="#43b866" pos={[0, 6.5, 0]} out={0.06} opacity={opacity} />
	</group>
);

const House: React.FC = () => {
	const gable = (x: number) => [new THREE.Vector3(x, 4, -10), new THREE.Vector3(x, 4, -16), new THREE.Vector3(x, 6, -13)];
	return (
		<group>
			<Part geo={<boxGeometry args={[8, 4, 6]} />} color="#e9c98f" pos={[0, 2, -13]} out={0.012} />
			<Part geo={<boxGeometry args={[8.8, 0.25, 3.9]} />} color="#b5473a" pos={[0, 5.0, -11.4]} rot={[32 * deg, 0, 0]} out={0.02} />
			<Part geo={<boxGeometry args={[8.8, 0.25, 3.9]} />} color="#a33f33" pos={[0, 5.0, -14.6]} rot={[-32 * deg, 0, 0]} out={0.02} />
			{[-4, 4].map((x) => (
				<mesh key={x}>
					<bufferGeometry>
						<bufferAttribute attach="attributes-position" args={[new Float32Array(gable(x).flatMap((v) => [v.x, v.y, v.z])), 3]} />
					</bufferGeometry>
					<meshToonMaterial color="#e2bd7d" side={THREE.DoubleSide} />
				</mesh>
			))}
			<Part geo={<boxGeometry args={[1.2, 2.2, 0.1]} />} color="#6b3f22" pos={[-1.6, 1.1, -9.96]} out={0.03} shadow={false} />
			<Part geo={<boxGeometry args={[1.5, 1.2, 0.1]} />} color="#7fc4ec" pos={[1.6, 2.3, -9.96]} out={0.03} shadow={false} />
		</group>
	);
};

const FAR_TREES: [number, number, number][] = [
	[-22, -30, 2.6], [-12, -34, 3.2], [8, -36, 2.8], [18, -30, 3.0], [28, -22, 2.4], [-30, -16, 2.8], [34, -8, 3.2],
	[38, 8, 2.6], [-36, 4, 3.0], [24, -40, 3.4], [-4, -42, 2.6], [-26, -44, 3.2],
];
const CLOUDS: [number, number, number, number][] = [[-30, 34, -70, 1.4], [10, 40, -90, 1.8], [40, 32, -60, 1.2], [-60, 38, -40, 1.6]];

const Scene: React.FC<{c: Clock; lines: TreeProps['lines']}> = ({c, lines}) => {
	const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
	const pose = poseAt(c, lines);
	camera.position.set(pose[0], pose[1], pose[2]);
	camera.lookAt(pose[3], pose[4], pose[5]);
	camera.updateMatrixWorld();

	const sun = sunAt(c);
	const light = sun.toSun.clone().multiplyScalar(60);
	const Ltree = TREE_H / Math.tan(sun.el);
	const hs = stickH(c);
	const Ls = hs / Math.tan(sun.el);
	const shown = stickShown(c);
	const g = useToon();

	// Рулетки: у дерева — по живой тени; у палки — что «намерили» (в 10–11 ошибка на 20 см).
	const treeTape = c.i < 2 ? 0 : c.i === 2 ? win(c.p(2), 0.35, 0.75) * Ltree : Ltree;
	let stickTape = c.i < 4 ? 0 : c.i === 4 ? win(c.p(4), 0.45, 0.75) * Ls : Ls;
	if (c.i === 10) stickTape = interpolate(c.p(10), [0.05, 0.3], [Ls, Ls - 0.2], clamp);
	if (c.i === 11) stickTape = Ls - 0.2;
	const tapeErr = c.i === 10 || c.i === 11;
	const T0 = new THREE.Vector3(0, 0.03, 0);
	const stickBase = STICK.clone().setY(0.035).add(new THREE.Vector3(0, 0, 0.16));

	// Лучи солнца (5–6): из неба через верхушку к концу тени, плюс фоновые параллельные.
	const rays = c.i === 5 ? win(c.p(5), 0.05, 0.45) : c.i === 6 ? 1 : c.i === 7 ? 1 - win(c.p(7), 0, 0.2) : 0;
	const triA = c.i === 5 ? win(c.p(5), 0.5, 0.8) : c.i >= 6 && c.i <= 7 ? 1 : 0;
	const top = new THREE.Vector3(0, TREE_H, 0);
	const tipT = sun.dir.clone().multiplyScalar(Ltree);
	const stopS = STICK.clone().setY(hs);
	const tipS = STICK.clone().add(sun.dir.clone().multiplyScalar(Ls));
	const rayFrom = (p: THREE.Vector3, len: number) => p.clone().add(sun.toSun.clone().multiplyScalar(len));

	// Копия малого треугольника летит и растёт до большого (6).
	const fly = c.i === 6 ? win(c.p(6), 0.15, 0.65) : c.i === 7 ? 1 : 0;
	const flyOp = c.i === 6 ? 0.75 : c.i === 7 ? 0.75 * (1 - win(c.p(7), 0, 0.25)) : 0;
	const flyBase = STICK.clone().lerp(new THREE.Vector3(0, 0, 0.04), fly);
	const flyS = 1 + 7 * fly;
	const smallTri = [new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(1.6, 0, 0)];

	// Мерка из палок у дерева (7–11): 8 отрезков по метру, потом ошибка.
	const rulerOn = c.i >= 7 && c.i <= 11;
	const rulerX = -3.1;
	let extra = 0, extraCol = RED;
	if (c.i === 10) extra = win(c.p(10), 0.3, 0.55) * (12.8 / 1.4 - 8);
	if (c.i === 11) {
		extra = interpolate(c.p(11), [0, 0.55, 0.8], [12.8 / 1.4 - 8, 12.8 / 1.4 - 8, (12.8 * 2) / 3 - 8], clamp);
		extraCol = c.p(11) > 0.6 ? ORG : RED;
	}

	// Падение «призрака» дерева к дому (8).
	const fall = c.i === 8 ? Math.pow(win(c.p(8), 0.08, 0.5), 1.6) * 90 * deg : 0;
	const ghostOp = c.i === 8 ? 0.55 * (1 - win(c.p(8), 0.9, 1)) : 0;
	const dist = c.i === 1 ? win(c.p(1), 0.05, 0.3) : c.i === 8 ? 1 : 0;
	const pyr = c.i === 14 ? win(c.p(14), 0.15, 0.5) : 0;

	return (
		<ToonCtx.Provider value={g}>
			<fog attach="fog" args={['#d6ecf7', 70, 190]} />
			<ambientLight intensity={0.55} />
			<hemisphereLight args={['#dff3ff', '#6c9a4a', 0.35]} />
			<directionalLight position={light} intensity={3.4} castShadow shadow-mapSize={[4096, 4096]} shadow-bias={-0.0004}
				shadow-camera-left={-24} shadow-camera-right={24} shadow-camera-top={24} shadow-camera-bottom={-24}
				shadow-camera-near={1} shadow-camera-far={140} />
			<mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
				<planeGeometry args={[400, 400]} />
				<Mat color="#7cc152" />
			</mesh>
			<Spruce />
			{ghostOp > 0 ? (
				<group rotation={[-fall, 0, 0]}>
					<Spruce opacity={ghostOp} />
				</group>
			) : null}
			<House />
			{FAR_TREES.map(([x, z, r], k) => (
				<group key={k} position={[x, 0, z]}>
					<Part geo={<cylinderGeometry args={[0.25, 0.35, 2, 8]} />} color="#7a4a2a" pos={[0, 1, 0]} shadow={false} />
					<Part geo={<icosahedronGeometry args={[r, 0]} />} color={k % 2 ? '#4fae5c' : '#3f9a52'} pos={[0, 2 + r * 0.8, 0]} shadow={false} />
				</group>
			))}
			{CLOUDS.map(([x, y, z, s], k) => (
				<group key={k} position={[x, y, z]} scale={[s * 3, s, s * 1.6]}>
					{[-1.2, 0, 1.3].map((dx, n) => (
						<mesh key={n} position={[dx, n === 1 ? 0.5 : 0, 0]}>
							<sphereGeometry args={[n === 1 ? 1.6 : 1.2, 14, 10]} />
							<meshBasicMaterial color="#ffffff" />
						</mesh>
					))}
				</group>
			))}
			{/* палка */}
			{shown > 0 ? (
				<group position={STICK} scale={[1, shown, 1]}>
					<Part geo={<boxGeometry args={[0.09, hs, 0.09]} />} color="#c98a4b" pos={[0, hs / 2, 0]} out={0.4} />
				</group>
			) : null}
			{/* рулетки */}
			<Beam a={T0} b={T0.clone().add(sun.dir.clone().multiplyScalar(treeTape))} r={0.09} color={YEL} glow />
			<Beam a={stickBase} b={stickBase.clone().add(sun.dir.clone().multiplyScalar(stickTape))} r={0.045}
				color={tapeErr ? RED : YEL} glow />
			{/* расстояние до дома */}
			{dist > 0
				? Array.from({length: 10}, (_, k) => (
						<Beam key={k} a={new THREE.Vector3(0.6, 0.04, -k)} b={new THREE.Vector3(0.6, 0.04, -k - 0.6 * dist)} r={0.07} color="#ffffff" glow />
					))
				: null}
			{c.i === 8 && c.p(8) > 0.55 ? (
				<Beam a={new THREE.Vector3(-0.6, 0.05, -8)} b={new THREE.Vector3(-0.6, 0.05, -10)} r={0.1} color={GRN} glow />
			) : null}
			{/* лучи и треугольники */}
			{rays > 0 ? (
				<>
					<Beam a={rayFrom(top, 9)} b={rayFrom(top, 9).lerp(tipT, rays)} r={0.06} color="#FFE45C" glow />
					<Beam a={rayFrom(stopS, 9)} b={rayFrom(stopS, 9).lerp(tipS, rays)} r={0.04} color="#FFE45C" glow />
					{[-7, -3, 7, 10].map((z, k) => {
						const g0 = new THREE.Vector3(4 + k * 3, 0, z);
						return <Beam key={k} a={rayFrom(g0, 22)} b={rayFrom(g0, 22).lerp(g0, rays)} r={0.04} color="#FFF3A6" glow opacity={0.55} />;
					})}
				</>
			) : null}
			<Tri pts={[new THREE.Vector3(0, 0.02, 0), top, tipT.clone().setY(0.02)]} color="#4aa3ff" opacity={0.38 * triA} />
			<Tri pts={[STICK.clone().setY(0.02), stopS, tipS.clone().setY(0.02)]} color={ORG} opacity={0.6 * triA} />
			{flyOp > 0 ? (
				<group position={flyBase} scale={[flyS, flyS, flyS]}>
					<Tri pts={smallTri} color={ORG} opacity={flyOp} />
				</group>
			) : null}
			{/* мерка из палок */}
			{rulerOn
				? Array.from({length: 8}, (_, k) => {
						const s = c.i === 7 ? win(c.p(7), 0.5 + k * 0.045, 0.56 + k * 0.045) : 1;
						return s > 0 ? (
							<Beam key={k} a={new THREE.Vector3(rulerX, k, 0)} b={new THREE.Vector3(rulerX, k + 0.96 * s, 0)} r={0.11}
								color={k % 2 ? '#ffffff' : YEL} glow />
						) : null;
					})
				: null}
			{rulerOn && extra > 0.01 ? (
				<Beam a={new THREE.Vector3(rulerX, 8, 0)} b={new THREE.Vector3(rulerX, 8 + extra, 0)} r={0.11} color={extraCol} glow />
			) : null}
			{/* пирамида Фалеса */}
			{pyr > 0 ? (
				<group position={[-28, 0, -80]} scale={[1, pyr, 1]}>
					<Part geo={<coneGeometry args={[20, 18, 4]} />} color="#e8c27a" pos={[0, 9, 0]} rot={[0, Math.PI / 4, 0]} out={0.01} shadow={false} />
				</group>
			) : null}
		</ToonCtx.Provider>
	);
};

// ── 2D поверх: ярлыки у предметов и карточки сверху ─────────────────────────────────────────────
const Tag: React.FC<{cam: THREE.PerspectiveCamera; at: THREE.Vector3; text: string; show: number; color?: string; dy?: number}> = ({
	cam, at, text, show, color = YEL, dy = 0}) => {
	if (show <= 0) return null;
	const v = at.clone().project(cam);
	if (v.z > 1) return null;
	const x = ((v.x + 1) / 2) * W, y = ((1 - v.y) / 2) * H + dy;
	if (x < -200 || x > W + 200 || y < -100 || y > H + 100) return null;
	return (
		<div style={{position: 'absolute', left: x, top: y, transform: `translate(-50%,-50%) scale(${0.6 + 0.4 * show})`, opacity: show,
			fontFamily: font, fontWeight: 900, fontSize: 50, color, background: 'rgba(20,22,26,.86)', padding: '8px 22px',
			borderRadius: 18, border: `4px solid ${color}`, whiteSpace: 'nowrap', boxShadow: '0 6px 18px rgba(0,0,0,.25)'}}>
			{text}
		</div>
	);
};
const Card: React.FC<{show: number; head?: string; children: React.ReactNode; color?: string; top?: number}> = ({
	show, head, children, color = YEL, top = 150}) => {
	if (show <= 0) return null;
	return (
		<div style={{position: 'absolute', top, left: 0, right: 0, display: 'flex', justifyContent: 'center', opacity: show,
			transform: `translateY(${(1 - show) * -30}px) scale(${0.85 + 0.15 * show})`}}>
			<div style={{fontFamily: font, background: 'rgba(24,26,30,.9)', border: `5px solid ${color}`, borderRadius: 30,
				padding: '18px 40px', textAlign: 'center', color: '#fff', boxShadow: '0 10px 30px rgba(0,0,0,.3)', maxWidth: 960}}>
				{head ? <div style={{fontWeight: 900, fontSize: 32, letterSpacing: 2, color, marginBottom: 4}}>{head}</div> : null}
				<div style={{fontWeight: 900, fontSize: 70, lineHeight: 1.1}}>{children}</div>
			</div>
		</div>
	);
};
const Sticker: React.FC<{show: number; text: string; top?: number; rot?: number; bg?: string}> = ({show, text, top = 360, rot = -3, bg = '#fff6dc'}) => {
	if (show <= 0) return null;
	return (
		<div style={{position: 'absolute', top, left: 0, right: 0, display: 'flex', justifyContent: 'center'}}>
			<div style={{fontFamily: font, fontWeight: 900, fontSize: 58, color: '#141414', background: bg, padding: '10px 30px',
				transform: `rotate(${rot}deg) scale(${show})`, boxShadow: '0 6px 0 rgba(0,0,0,.18)', letterSpacing: 1}}>
				{text}
			</div>
		</div>
	);
};



const Overlay: React.FC<{c: Clock; lines: TreeProps['lines']; lang: 'ru' | 'pl'}> = ({c, lines, lang}) => {
	const T = TXT[lang];
	const m = (x: number) => x.toFixed(2).replace('.', ',') + ' ' + T.u;
	const frame = useCurrentFrame();
	const {fps} = useVideoConfig();
	const cam = makeCam(poseAt(c, lines));
	const sun = sunAt(c);
	const Ltree = TREE_H / Math.tan(sun.el);
	const hs = stickH(c);
	const Ls = hs / Math.tan(sun.el);
	// pop: появление по доле реплики k (пружина), гаснет при смене реплики
	const pop = (k: number, at: number, until = k) => {
		if (c.i < k || c.i > until) return 0;
		const l = lines[k];
		const startF = Math.round((l.s + at * (l.e - l.s)) * fps);
		if (c.i === k && frame < startF) return 0;
		return spring({frame: frame - startF, fps, config: {damping: 14, stiffness: 160}});
	};
	const tapeMid = (len: number, from: THREE.Vector3) => from.clone().add(sun.dir.clone().multiplyScalar(len / 2));
	const stickTapeLen = c.i === 10 || c.i === 11 ? Ls - 0.2 : Ls;
	const err = c.i === 10 || c.i === 11;
	return (
		<AbsoluteFill>
			{/* ярлыки у предметов */}
			<Tag cam={cam} at={new THREE.Vector3(0, 9.3, 0)} text={T.height} show={pop(0, 0.35)} />
			<Tag cam={cam} at={new THREE.Vector3(1.4, 0, -5)} text={`10 ${T.u}`} show={pop(1, 0.15) || pop(8, 0)} color="#ffffff" />
			<Tag cam={cam} at={tapeMid(Ltree, new THREE.Vector3(0, 0, 1.2))} text={m(Ltree)} show={pop(2, 0.6, 3) || pop(12, 0.45, 13)} dy={-45} />
			<Tag cam={cam} at={STICK.clone().add(new THREE.Vector3(-0.55, hs * 0.55, 0))} text={`${hs > 1.5 ? 2 : 1} ${T.u}`}
				show={pop(4, 0.3, 4) || pop(11, 0.4, 12)} color="#ffffff" />
			<Tag cam={cam} at={tapeMid(stickTapeLen, STICK).add(new THREE.Vector3(0, 0, 0.9))} text={m(stickTapeLen)}
				show={pop(4, 0.65, 4) || pop(10, 0.2, 11) || pop(12, 0.45, 13)} color={err ? RED : YEL} dy={45} />
			<Tag cam={cam} at={new THREE.Vector3(-3.1, 8.6, 0)} text={`8 ${T.u}`} show={pop(7, 0.85, 7)} color={GRN} />
			<Tag cam={cam} at={new THREE.Vector3(-1.5, 9.4, 0)} text={(c.i === 11 && c.p(11) > 0.6 ? '8,53 ' : '9,14 ') + T.u}
				show={pop(10, 0.5, 11)} color={c.i === 11 && c.p(11) > 0.6 ? ORG : RED} />
			<Tag cam={cam} at={new THREE.Vector3(-0.6, 0, -9)} text={T.more2} show={pop(8, 0.6)} color={GRN} />
			<Tag cam={cam} at={STICK.clone().add(new THREE.Vector3(Ls, 0.25, 0))} text={`± 20 ${T.cm}`} show={pop(9, 0.35)} color={RED} />

			{/* карточки сверху */}
			<Card show={pop(3, 0.3)} head={c.p(3) < 0.45 ? T.morning : c.p(3) < 0.8 ? T.noon : T.now}>{T.shadowNotH}</Card>
			<Sticker show={pop(2, 0.15)} text={T.shadow} top={190} />
			<Sticker show={pop(5, 0.15)} text={T.rays} top={190} rot={2} />
			<Sticker show={pop(6, 0.0)} text={T.similar} top={190} />
			<Card show={pop(7, 0.15)} head={T.howMany}>
				12,8 : 1,6 = <span style={{color: YEL}}>8</span>
				{c.p(7) > 0.6 ? <div style={{fontSize: 56, color: GRN}}>{`1 ${T.u} × 8 = 8 ${T.u}`}</div> : null}
			</Card>
			<Card show={pop(8, 0.1)} color={GRN} head={T.treeHouse}>{`8 ${T.u} < 10 ${T.u} ✓`}</Card>
			<Card show={pop(9, 0.1)} color={RED} head={T.catch}>{T.blurry}</Card>
			<Card show={pop(10, 0.35)} color={RED} head={T.err20}>{`12,8 : 1,4 = 9,14 ${T.u}`}</Card>
			<Card show={pop(11, 0.55)} color={ORG} head={T.stick2}>{`2 × 12,8 : 3,0 = 8,53 ${T.u}`}</Card>
			<Card show={pop(12, 0.45)} color={GRN} head={T.sun45}>{T.shadowEqH}</Card>
			<Card show={pop(13, 0.15)} head={T.time}>{c.p(13) < 0.5 ? '12:00' : '12:30'}</Card>
			<Sticker show={pop(13, 0.35)} text={T.both} top={420} rot={2} />
			<Sticker show={pop(14, 0.1)} text={T.thales} top={170} />
			<Card show={pop(14, 0.5)} top={300} head={T.heightHead}>{T.formula}</Card>
		</AbsoluteFill>
	);
};

export const TreeShadow: React.FC<TreeProps> = ({voice, lines, lang = 'ru'}) => {
	const c = useClock(lines);
	if (!lines.length) return <AbsoluteFill style={{background: '#9fd3f2'}} />;
	return (
		<AbsoluteFill style={{background: 'linear-gradient(180deg,#5fb2ec 0%,#9fd3f2 45%,#d6ecf7 70%)'}}>
			<ThreeCanvas width={W} height={H} shadows camera={{fov: FOV, near: 0.1, far: 600, position: [17, 10, 23]}}
				gl={{antialias: true, alpha: true, preserveDrawingBuffer: true}}>
				<Scene c={c} lines={lines} />
			</ThreeCanvas>
			<Overlay c={c} lines={lines} lang={lang} />
			{voice ? <Audio src={staticFile(voice)} /> : null}
		</AbsoluteFill>
	);
};
