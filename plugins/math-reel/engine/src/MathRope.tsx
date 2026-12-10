// «Сырое» видео для ролика по математике: задача о верёвке вокруг Земли. Озвучка + анимация по репликам;
// дальше его, как любую запись, монтирует montazh.py (субтитры, заголовки, удары, вставки).
import React from 'react';
import {AbsoluteFill, Audio, interpolate, Sequence, spring, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';
import {loadFont as loadCaveat} from '@remotion/google-fonts/Caveat';

const chalk = loadCaveat('normal', {weights: ['600', '700'], subsets: ['latin', 'latin-ext', 'cyrillic']}).fontFamily;
const clamp = {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'} as const;
const INK = '#F4F1E8';
const ACC = '#FFCF4A';

export type MathProps = {voice: string; lines: {s: number; e: number}[]; duration: number; lang?: 'ru' | 'pl'};

const Board: React.FC = () => (
	<AbsoluteFill
		style={{
			background: 'radial-gradient(ellipse at 50% 35%, #2f3d37 0%, #1d2723 55%, #121815 100%)',
		}}
	>
		<AbsoluteFill
			style={{
				opacity: 0.07,
				backgroundImage:
					"url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='220' height='220'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.8' numOctaves='3'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>\")",
			}}
		/>
	</AbsoluteFill>
);

const Chalk: React.FC<{children: React.ReactNode; size: number; color?: string; delay?: number; style?: React.CSSProperties}> = ({
	children, size, color = INK, delay = 0, style,
}) => {
	const frame = useCurrentFrame();
	// Проявление целиком (без «шторки»: при ней надпись выглядела наполовину закрытой фоном).
	const p = interpolate(frame - delay, [0, 8], [0, 1], clamp);
	return (
		<div style={{fontFamily: chalk, fontWeight: 700, fontSize: size, color, lineHeight: 1.05, textAlign: 'center',
			opacity: p, transform: `translateY(${(1 - p) * 18}px)`, textShadow: '0 0 2px rgba(255,255,255,.35)', ...style}}>
			{children}
		</div>
	);
};

const Earth: React.FC<{r: number; cx: number; cy: number; rope?: number; ropeDraw?: number; gap?: number; color?: string}> = ({
	r, cx, cy, rope = 0, ropeDraw = 1, gap = 0, color,
}) => {
	const rr = r + gap;
	const len = 2 * Math.PI * rr;
	return (
		<svg width={1080} height={1920} style={{position: 'absolute', inset: 0}}>
			<defs>
				<radialGradient id={`g${r}`} cx="38%" cy="32%">
					<stop offset="0%" stopColor={color ? '#ffe08a' : '#6cc3ff'} />
					<stop offset="70%" stopColor={color ?? '#1f6fb5'} />
					<stop offset="100%" stopColor={color ? '#b8430c' : '#0d3d6e'} />
				</radialGradient>
			</defs>
			<circle cx={cx} cy={cy} r={r} fill={`url(#g${r})`} />
			{!color ? (
				<g fill="#4caf6a" opacity={0.85}>
					<ellipse cx={cx - r * 0.3} cy={cy - r * 0.15} rx={r * 0.28} ry={r * 0.2} />
					<ellipse cx={cx + r * 0.35} cy={cy + r * 0.25} rx={r * 0.2} ry={r * 0.28} />
					<ellipse cx={cx + r * 0.1} cy={cy - r * 0.55} rx={r * 0.15} ry={r * 0.08} />
				</g>
			) : null}
			{rope ? (
				<circle cx={cx} cy={cy} r={rr} fill="none" stroke={ACC} strokeWidth={rope}
					strokeDasharray={len} strokeDashoffset={len * (1 - ropeDraw)} transform={`rotate(-90 ${cx} ${cy})`} strokeLinecap="round" />
			) : null}
		</svg>
	);
};

// Кадр крупно: кусок поверхности, верёвка над ней и кошка.
const Closeup: React.FC<{gapPx: number; catX: number; showCat: boolean}> = ({gapPx, catX, showCat}) => {
	const R = 2600, cx = 540, cy = 1000 + R;
	return (
		<>
			<svg width={1080} height={1920} style={{position: 'absolute', inset: 0}}>
				<defs><linearGradient id="fade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#121815" stopOpacity="0" /><stop offset="1" stopColor="#121815" stopOpacity="0.9" /></linearGradient></defs>
				<circle cx={cx} cy={cy} r={R} fill="#2f6a39" />
				<rect x={0} y={1080} width={1080} height={840} fill="url(#fade)" />
				<circle cx={cx} cy={cy} r={R} fill="none" stroke="#2a5c32" strokeWidth={14} />
				<circle cx={cx} cy={cy} r={R + gapPx} fill="none" stroke={ACC} strokeWidth={12} strokeLinecap="round" />
			</svg>
			{showCat ? (
				<div style={{position: 'absolute', left: catX, top: 1000 - 150, fontSize: 150, lineHeight: 1}}>🐈</div>
			) : null}
		</>
	);
};

type Lang = 'ru' | 'pl';
const TXT = {
	ru: {
		hook: 'Задачка', hookSub: 'на которой ошибаются почти все', equator: 'экватор', km: '40 000 км',
		plus1: '+ 1 метр', lift: 'поднимаем равномерно', cat: 'пролезет ли кошка?', intu: 'интуиция:',
		hair: 'зазор тоньше волоса', ratio: '1 м  на  40 000 км ?', circ: 'длина окружности', was: 'было:',
		now: 'стало: радиус R + h', gap: 'h — зазор', longer: 'новая длиннее на 1 м', cross: 'с обеих сторон — вычёркиваем',
		left: 'остаётся', why: 'почему?', up: 'высота', len: 'длина', perCm: '+1 см вверх  →  +6,28 см верёвки',
		yes: 'пролезет!', cancel: 'R сократился  →  размер шара не важен', everywhere: 'везде + 16 см',
		ball: 'мяч', earth: 'Земля', sun: 'Солнце', cta: 'Угадал?', ctaSub: 'пиши в комментариях', m: 'м', cm: 'см',
	},
	pl: {
		hook: 'Zagadka', hookSub: 'na której myli się prawie każdy', equator: 'równik', km: '40 000 km',
		plus1: '+ 1 metr', lift: 'podnosimy równo', cat: 'czy kot się przeciśnie?', intu: 'intuicja:',
		hair: 'szpara cieńsza niż włos', ratio: '1 m  na  40 000 km ?', circ: 'obwód okręgu', was: 'było:',
		now: 'jest: promień R + h', gap: 'h — szpara', longer: 'nowa dłuższa o 1 m', cross: 'po obu stronach — skreślamy',
		left: 'zostaje', why: 'dlaczego?', up: 'wysokość', len: 'długość', perCm: '+1 cm w górę  →  +6,28 cm liny',
		yes: 'przejdzie!', cancel: 'R się skróciło  →  rozmiar kuli bez znaczenia', everywhere: 'wszędzie + 16 cm',
		ball: 'piłka', earth: 'Ziemia', sun: 'Słońce', cta: 'Zgadłeś?', ctaSub: 'napisz w komentarzu', m: 'm', cm: 'cm',
	},
} as const;

// Часть формулы, которую можно зачеркнуть (красная черта прорисовывается слева направо).
const Term: React.FC<{children: React.ReactNode; strike?: number; color?: string}> = ({children, strike = 0, color}) => (
	<span style={{position: 'relative', display: 'inline-block', margin: '0 10px', color}}>
		{children}
		{strike > 0 ? (
			<span style={{position: 'absolute', left: -8, top: '52%', height: 9, width: `calc(${strike * 100}% + 16px)`,
				background: '#ff5a4a', borderRadius: 5, transform: 'rotate(-8deg)', boxShadow: '0 0 6px rgba(255,90,74,.6)'}} />
		) : null}
	</span>
);

// Земля с верёвкой и подписанным зазором h сверху (для наглядности зазор увеличен).
const EarthGap: React.FC<{r: number; cy: number; gap: number; showR?: boolean; label?: string}> = ({r, cy, gap, showR, label}) => (
	<>
		<Earth r={r} cx={540} cy={cy} rope={10} gap={gap} />
		<svg width={1080} height={1920} style={{position: 'absolute', inset: 0}}>
			{showR ? (
				<>
					<line x1={540} y1={cy} x2={540 + r * 0.92} y2={cy - r * 0.39} stroke={INK} strokeWidth={6} strokeDasharray="14 10" />
					<circle cx={540} cy={cy} r={8} fill={INK} />
				</>
			) : null}
			{gap > 14 ? (
				<g stroke={ACC} strokeWidth={5}>
					<line x1={540} y1={cy - r} x2={540} y2={cy - r - gap} />
					<line x1={520} y1={cy - r} x2={560} y2={cy - r} />
					<line x1={520} y1={cy - r - gap} x2={560} y2={cy - r - gap} />
				</g>
			) : null}
		</svg>
		{showR ? <div style={{position: 'absolute', left: 540 + r * 0.42, top: cy - r * 0.42 - 90, fontFamily: chalk, fontSize: 80, color: INK, fontWeight: 700}}>R</div> : null}
		{gap > 14 && label ? <div style={{position: 'absolute', left: 340, width: 400, textAlign: 'center', top: cy - r - gap - 105, fontFamily: chalk, fontSize: 80, color: ACC, fontWeight: 700}}>{label}</div> : null}
	</>
);

const Scene: React.FC<{i: number; dur: number; lang: Lang}> = ({i, dur, lang}) => {
	const frame = useCurrentFrame();
	const {fps} = useVideoConfig();
	const L = TXT[lang];
	const sp = (d = 0) => spring({frame: frame - d, fps, config: {damping: 200}, durationInFrames: 24});
	const top: React.CSSProperties = {position: 'absolute', top: 170, left: 60, right: 60};
	const at = (y: number): React.CSSProperties => ({position: 'absolute', top: y, left: 30, right: 30});
	switch (i) {
		case 0: // крючок
			return (
				<>
					<Earth r={210 * sp()} cx={540} cy={860} />
					<div style={top}><Chalk size={120}>{L.hook}</Chalk><Chalk size={92} delay={10} color={ACC}>{L.hookSub}</Chalk></div>
				</>
			);
		case 1: // Земля и верёвка
			return (
				<>
					<Earth r={300} cx={540} cy={760} rope={10} ropeDraw={interpolate(frame, [6, dur * 0.8], [0, 1], clamp)} gap={4} />
					<div style={top}><Chalk size={110}>{L.equator}</Chalk></div>
					<div style={at(1110)}><Chalk size={120} color={ACC} delay={dur * 0.5}>{L.km}</Chalk></div>
				</>
			);
		case 2: { // +1 метр, верёвка поднимается
			const g = interpolate(frame, [dur * 0.45, dur * 0.85], [4, 40], clamp);
			return (
				<>
					<Earth r={300} cx={540} cy={760} rope={10} gap={g} />
					<div style={top}><Chalk size={130} color={ACC}>{L.plus1}</Chalk></div>
					<div style={at(1110)}><Chalk size={80} delay={dur * 0.45}>{L.lift}</Chalk></div>
				</>
			);
		}
		case 3: // пролезет ли кошка
			return (
				<>
					<Closeup gapPx={60} catX={interpolate(frame, [0, dur], [-200, 120], clamp)} showCat />
					<div style={top}><Chalk size={110}>{L.cat}</Chalk></div>
				</>
			);
		case 4: { // интуиция
			const g = interpolate(frame, [0, 12], [60, 3], clamp);
			return (
				<>
					<Closeup gapPx={g} catX={120} showCat />
					<div style={top}><Chalk size={96}>{L.intu}</Chalk><Chalk size={104} color={ACC} delay={8}>{L.hair}</Chalk></div>
					<div style={at(560)}><Chalk size={90} delay={dur * 0.4}>{L.ratio}</Chalk></div>
				</>
			);
		}
		case 5: { // длина окружности: круг и радиус
			const d = interpolate(frame, [4, 30], [0, 1], clamp);
			const R = 250, cy = 860, len = 2 * Math.PI * R;
			return (
				<>
					<svg width={1080} height={1920} style={{position: 'absolute', inset: 0}}>
						<circle cx={540} cy={cy} r={R} fill="none" stroke={ACC} strokeWidth={10} strokeDasharray={len}
							strokeDashoffset={len * (1 - d)} transform={`rotate(-90 540 ${cy})`} strokeLinecap="round" />
						<line x1={540} y1={cy} x2={540 + R} y2={cy} stroke={INK} strokeWidth={6} strokeDasharray="14 10" opacity={sp(8)} />
						<circle cx={540} cy={cy} r={8} fill={INK} />
					</svg>
					<div style={{position: 'absolute', left: 540 + R / 2 - 25, top: cy - 100, fontFamily: chalk, fontSize: 84, color: INK, fontWeight: 700, opacity: sp(8)}}>R</div>
					<div style={top}><Chalk size={100}>{L.circ}</Chalk><Chalk size={200} color={ACC} delay={dur * 0.4}>C = 2π · R</Chalk></div>
				</>
			);
		}
		case 6: // было
			return (
				<>
					<EarthGap r={260} cy={860} gap={4} showR />
					<div style={top}><Chalk size={100}>{L.was}</Chalk><Chalk size={170} color={ACC} delay={dur * 0.35}>C = 2πR</Chalk></div>
				</>
			);
		case 7: { // стало: подняли на h
			const g = interpolate(frame, [6, dur * 0.35], [4, 90], clamp);
			return (
				<>
					<EarthGap r={220} cy={940} gap={g} showR label="h" />
					<div style={top}>
						<Chalk size={90}>{L.now}</Chalk>
						<Chalk size={70} delay={dur * 0.3} color="rgba(244,241,232,.75)">{L.gap}</Chalk>
						<Chalk size={130} color={ACC} delay={dur * 0.5}>C + 1 = 2π(R + h)</Chalk>
					</div>
				</>
			);
		}
		case 8: { // раскрываем скобки и вычёркиваем 2πR
			const show = interpolate(frame, [dur * 0.3, dur * 0.3 + 8], [0, 1], clamp);
			const st = interpolate(frame, [dur * 0.72, dur * 0.82], [0, 1], clamp);
			return (
				<>
					<div style={at(260)}><Chalk size={80} color="rgba(244,241,232,.55)">{L.longer}</Chalk></div>
					<div style={at(380)}><Chalk size={120}>C + 1 = 2π(R + h)</Chalk></div>
					<div style={{...at(600), opacity: show, fontFamily: chalk, fontWeight: 700, fontSize: 98, color: INK, textAlign: 'center',
						transform: `translateY(${(1 - show) * 18}px)`}}>
						<Term strike={st}>2πR</Term><Term>+ 1 =</Term><Term strike={st}>2πR</Term><Term color={ACC}>+ 2πh</Term>
					</div>
					<div style={at(800)}><Chalk size={76} color="#ff8a7a" delay={dur * 0.72}>{L.cross}</Chalk></div>
				</>
			);
		}
		case 9: // 1 = 2πh → h = 1/2π
			return (
				<>
					<div style={at(240)}><Chalk size={80} color="rgba(244,241,232,.6)">{L.left}</Chalk></div>
					<div style={at(340)}><Chalk size={150}>{`1 ${L.m} = 2πh`}</Chalk></div>
					<div style={at(580)}><Chalk size={190} color={ACC} delay={dur * 0.35}>{`h = 1 ${L.m} / 2π`}</Chalk></div>
					<div style={at(860)}><Chalk size={120} delay={dur * 0.62}>{`= 1 ${L.m} / 6,28`}</Chalk></div>
				</>
			);
		case 10: { // 16 см
			const w = interpolate(frame, [4, 20], [0, 1], clamp);
			return (
				<>
					<div style={{...top, top: 340}}><Chalk size={120}>{`1 / 6,28 ≈ 0,16 ${L.m}`}</Chalk></div>
					<div style={{position: 'absolute', top: 640, left: 0, right: 0, transform: `scale(${0.7 + 0.3 * sp()})`}}>
						<Chalk size={300} color={ACC}>{`16 ${L.cm}`}</Chalk>
					</div>
					<div style={{position: 'absolute', top: 1010, left: 540 - 300 * w, width: 600 * w, height: 46, background: '#e9d9a6',
						borderRadius: 6, backgroundImage: 'repeating-linear-gradient(90deg, #5a4a20 0 3px, transparent 3px 37px)'}} />
				</>
			);
		}
		case 11: { // почему: каждый сантиметр высоты = 6,28 см длины
			const h = interpolate(frame, [dur * 0.2, dur * 0.85], [0, 16], clamp);
			const hs = Math.floor(h * 10) / 10;
			const add = hs * 2 * Math.PI;
			const done = h >= 16;
			const num: React.CSSProperties = {fontFamily: chalk, fontWeight: 700, fontSize: 84, textAlign: 'center', lineHeight: 1.05};
			return (
				<>
					<EarthGap r={140} cy={710} gap={4 + h * 5} label={h > 2.5 ? `${Math.round(h)} ${L.cm}` : undefined} />
					<div style={top}><Chalk size={110} color={ACC}>{L.why}</Chalk><Chalk size={70} delay={8}>{L.perCm}</Chalk></div>
					<div style={{position: 'absolute', top: 960, left: 20, width: 500, ...num, color: INK}}>
						<div style={{fontSize: 64, opacity: 0.7}}>{L.up}</div>+{hs.toFixed(1).replace('.', ',')} {L.cm}
					</div>
					<div style={{position: 'absolute', top: 960, right: 20, width: 500, ...num, color: done ? ACC : INK}}>
						<div style={{fontSize: 64, opacity: 0.7}}>{L.len}</div>+{done ? '100' : Math.round(add)} {L.cm}{done ? ` = 1 ${L.m}` : ''}
					</div>
				</>
			);
		}
		case 12: // кошка пролезает
			return (
				<>
					<Closeup gapPx={190} catX={interpolate(frame, [0, dur], [-180, 1100], clamp)} showCat />
					<div style={top}><Chalk size={120} color={ACC}>{L.yes}</Chalk><Chalk size={78} delay={dur * 0.45}>{L.cancel}</Chalk></div>
				</>
			);
		case 13: { // мяч, Земля, Солнце
			const a = sp(), b = sp(dur * 0.25), c = sp(dur * 0.5);
			return (
				<>
					<Earth r={50 * a} cx={130} cy={820} rope={a ? 6 : 0} gap={22} color="#f2f2f2" />
					<Earth r={120 * b} cx={370} cy={820} rope={b ? 7 : 0} gap={22} />
					<Earth r={180 * c} cx={790} cy={820} rope={c ? 8 : 0} gap={22} color="#ff9a1f" />
					{([[130, L.ball, 0], [370, L.earth, 0.25], [790, L.sun, 0.5]] as const).map(([x, t, d]) => (
						<div key={t} style={{position: 'absolute', top: 1080, left: x - 150, width: 300}}>
							<Chalk size={70} delay={dur * d}>{t}</Chalk>
						</div>
					))}
					<div style={top}><Chalk size={120} color={ACC}>{L.everywhere}</Chalk></div>
				</>
			);
		}
		default: // призыв
			return (
				<div style={{...top, top: 420}}>
					<Chalk size={200} color={ACC}>{L.cta}</Chalk>
					<Chalk size={100} delay={10}>{L.ctaSub}</Chalk>
				</div>
			);
	}
};

export const MathRope: React.FC<MathProps> = ({voice, lines, lang = 'ru'}) => {
	const {fps, durationInFrames} = useVideoConfig();
	return (
		<AbsoluteFill>
			<Board />
			{lines.map((l, i) => {
				const from = i === 0 ? 0 : Math.round(l.s * fps) - 4;
				const to = i + 1 < lines.length ? Math.round(lines[i + 1].s * fps) - 4 : durationInFrames;
				return (
					<Sequence key={i} from={from} durationInFrames={Math.max(1, to - from)}>
						<Scene i={i} dur={Math.max(1, to - from)} lang={lang} />
					</Sequence>
				);
			})}
			{voice ? <Audio src={staticFile(voice)} /> : null}
		</AbsoluteFill>
	);
};
