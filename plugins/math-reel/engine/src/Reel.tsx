import React, {useMemo} from 'react';
import {
	AbsoluteFill,
	Audio,
	Img,
	interpolate,
	OffthreadVideo,
	Sequence,
	spring,
	staticFile,
	useCurrentFrame,
	useVideoConfig,
} from 'remotion';
import {loadFont as loadMontserrat} from '@remotion/google-fonts/Montserrat';
import {loadFont as loadPlayfair} from '@remotion/google-fonts/PlayfairDisplay';
import {loadFont as loadOswald} from '@remotion/google-fonts/Oswald';
import type {Broll, Caption, EditProps, Segment, Title} from './types';

const sans = loadMontserrat('normal', {weights: ['700', '800'], subsets: ['latin', 'latin-ext', 'cyrillic']}).fontFamily;
const serif = loadPlayfair('normal', {weights: ['600'], subsets: ['latin', 'latin-ext', 'cyrillic']}).fontFamily;
loadPlayfair('italic', {weights: ['500'], subsets: ['latin', 'latin-ext', 'cyrillic']});
loadMontserrat('normal', {weights: ['500', '600'], subsets: ['latin', 'latin-ext', 'cyrillic']});
const condensed = loadOswald('normal', {weights: ['700'], subsets: ['latin', 'latin-ext', 'cyrillic']}).fontFamily;

const clamp = {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'} as const;

/* ---------------- говорящая голова: куски встык, зум-перебивки ---------------- */
const Piece: React.FC<{seg: Segment; dur: number; src: string}> = ({seg, dur, src}) => {
	const frame = useCurrentFrame();
	const {fps} = useVideoConfig();
	// Медленный наезд внутри куска + зум-перебивка у каждого второго — склейка не бросается в глаза.
	const drift = interpolate(frame, [0, Math.max(1, dur)], [1, 1.035], clamp);
	return (
		<AbsoluteFill style={{overflow: 'hidden'}}>
			<OffthreadVideo
				src={src}
				startFrom={Math.round(seg.in * fps)}
				// 2 кадра мягкого входа/выхода звука — без щелчков на склейках.
				volume={(f) => Math.min(1, (f + 1) / 3, (dur - f) / 3)}
				style={{
					width: '100%',
					height: '100%',
					objectFit: 'cover',
					transform: `scale(${seg.zoom * drift})`,
					transformOrigin: '50% 38%',
				}}
			/>
		</AbsoluteFill>
	);
};

const Talking: React.FC<{props: EditProps}> = ({props}) => {
	const {fps} = useVideoConfig();
	const src = staticFile(props.video.src);
	return (
		<>
			{props.segments.map((seg, i) => {
				const from = Math.round(seg.at * fps);
				const to = Math.round((seg.at + seg.out - seg.in) * fps);
				const dur = Math.max(1, to - from);
				return (
					<Sequence key={i} from={from} durationInFrames={dur} premountFor={fps}>
						<Piece seg={seg} dur={dur} src={src} />
					</Sequence>
				);
			})}
		</>
	);
};

/* ---------------- вставки ---------------- */
const BrollView: React.FC<{b: Broll; dur: number}> = ({b, dur}) => {
	const frame = useCurrentFrame();
	const {fps} = useVideoConfig();
	const src = staticFile(b.src);
	const media =
		b.kind === 'video' ? (
			<OffthreadVideo src={src} muted style={{width: '100%', height: '100%', objectFit: 'cover'}} />
		) : (
			<Img src={src} style={{width: '100%', height: '100%', objectFit: 'cover'}} />
		);
	const out = interpolate(frame, [dur - 5, dur], [1, 0], clamp);
	if (b.mode === 'full') {
		const zoom = interpolate(frame, [0, 8, dur], [1.18, 1.04, 1.0], clamp);
		return (
			<AbsoluteFill style={{opacity: out}}>
				<AbsoluteFill style={{transform: `scale(${zoom})`}}>{media}</AbsoluteFill>
			</AbsoluteFill>
		);
	}
	const pop = spring({frame, fps, config: {damping: 14, stiffness: 160}});
	const inner = (
		<div style={{width: '100%', height: '100%', transform: `scale(${interpolate(frame, [0, dur], [1.08, 1], clamp)})`}}>
			{media}
		</div>
	);
	if (b.mode === 'card') {
		// Карточка по центру на размытой копии той же картинки — переход от человека к показу.
		return (
			<AbsoluteFill style={{opacity: out}}>
				<AbsoluteFill style={{filter: 'blur(48px) brightness(0.45)', transform: 'scale(1.2)'}}>{media}</AbsoluteFill>
				<AbsoluteFill style={{alignItems: 'center', justifyContent: 'center'}}>
					<div
						style={{
							width: 860,
							height: 1180,
							borderRadius: 46,
							overflow: 'hidden',
							boxShadow: '0 50px 120px rgba(0,0,0,.6)',
							transform: `translateY(${(1 - pop) * 80}px) scale(${0.9 + 0.1 * pop})`,
						}}
					>
						{inner}
					</div>
				</AbsoluteFill>
			</AbsoluteFill>
		);
	}
	// pip: карточка на уровне груди — лицо остаётся видно.
	return (
		<AbsoluteFill style={{alignItems: 'center', opacity: out}}>
			<div
				style={{
					marginTop: 860,
					width: 780,
					height: 470,
					borderRadius: 34,
					overflow: 'hidden',
					boxShadow: '0 40px 90px rgba(0,0,0,.55)',
					border: '5px solid rgba(255,255,255,.92)',
					transform: `scale(${0.82 + 0.18 * pop}) rotate(${(1 - pop) * -4}deg)`,
				}}
			>
				{inner}
			</div>
		</AbsoluteFill>
	);
};

/* ---------------- заголовки ---------------- */
const PosterTitle: React.FC<{t: Title; dur: number; accent: string}> = ({t, dur, accent}) => {
	// Крупный сжатый шрифт в цвет акцента поверх кадра, подпись мелко сверху — как афиша.
	const frame = useCurrentFrame();
	const {fps} = useVideoConfig();
	const pop = spring({frame, fps, config: {damping: 11, stiffness: 180}, durationInFrames: 12});
	const out = interpolate(frame, [dur - 5, dur], [1, 0], clamp);
	const hook = t.kind === 'hook';
	const len = t.text.length;
	const size = Math.max(120, Math.min(hook ? 230 : 210, Math.round(1500 / Math.max(4, len))));
	return (
		<AbsoluteFill style={{opacity: out, alignItems: 'center'}}>
			<div style={{position: 'absolute', top: hook ? 250 : 190, left: 50, right: 50, textAlign: 'center'}}>
				{t.sub ? (
					<div style={{fontFamily: sans, fontWeight: 600, fontSize: 46, color: 'white', textTransform: 'lowercase',
						textShadow: '0 3px 14px rgba(0,0,0,.7)', marginBottom: 6, opacity: pop}}>
						{t.sub}
					</div>
				) : null}
				<div
					style={{
						fontFamily: condensed,
						fontWeight: 700,
						fontSize: size,
						lineHeight: 1.0,
						color: accent,
						textTransform: 'uppercase',
						letterSpacing: -2,
						textShadow: '0 10px 40px rgba(0,0,0,.35)',
						transform: `scale(${1.25 - 0.25 * pop})`,
						opacity: Math.min(1, pop * 1.5),
					}}
				>
					{t.text}
				</div>
			</div>
		</AbsoluteFill>
	);
};

const TitleView: React.FC<{t: Title; dur: number; accent: string}> = ({t, dur, accent}) => {
	const frame = useCurrentFrame();
	const {fps} = useVideoConfig();
	const words = t.text.split(/\s+/).filter(Boolean);
	const out = interpolate(frame, [dur - 6, dur], [1, 0], clamp);
	const hook = t.kind === 'hook';
	return (
		<AbsoluteFill style={{opacity: out}}>
			<AbsoluteFill
				style={{
					background: hook
						? 'linear-gradient(180deg, rgba(0,0,0,.55) 0%, rgba(0,0,0,.25) 45%, rgba(0,0,0,0) 70%)'
						: 'linear-gradient(180deg, rgba(0,0,0,.45) 0%, rgba(0,0,0,0) 38%)',
				}}
			/>
			<div
				style={{
					position: 'absolute',
					top: hook ? 360 : 230,
					left: 70,
					right: 70,
					textAlign: 'center',
					color: 'white',
					textShadow: '0 6px 30px rgba(0,0,0,.6)',
				}}
			>
				<div style={{fontFamily: serif, fontWeight: 600, fontSize: hook ? 118 : 96, lineHeight: 1.02, letterSpacing: -1}}>
					{words.map((w, i) => {
						const p = spring({frame: frame - i * 3, fps, config: {damping: 200}, durationInFrames: 14});
						return (
							<span
								key={i}
								style={{
									display: 'inline-block',
									marginRight: '0.25em',
									opacity: p,
									filter: `blur(${(1 - p) * 10}px)`,
									transform: `translateY(${(1 - p) * 40}px)`,
								}}
							>
								{w.toUpperCase()}
							</span>
						);
					})}
				</div>
				{t.sub ? (
					<div
						style={{
							fontFamily: serif,
							fontStyle: 'italic',
							fontWeight: 500,
							fontSize: hook ? 70 : 62,
							marginTop: 8,
							color: accent,
							textShadow: '0 2px 6px rgba(0,0,0,.9), 0 6px 30px rgba(0,0,0,.7)',
							opacity: interpolate(frame, [words.length * 3 + 4, words.length * 3 + 14], [0, 1], clamp),
						}}
					>
						{t.sub}
					</div>
				) : null}
			</div>
		</AbsoluteFill>
	);
};

/* ---------------- субтитры по словам ---------------- */
type Chunk = {words: Caption[]; s: number; e: number};

// whisper рвёт «из-за» → «из» + «-за», «80 %» → «80» + «%»: склеиваем обратно.
function glue(caps: Caption[]): Caption[] {
	const out: Caption[] = [];
	for (const c of caps) {
		const prev = out[out.length - 1];
		// «6» + «,28» — одно число, клеим при любой паузе
		const num = prev && /\d$/.test(prev.w) && /^[.,]\d/.test(c.w);
		if (prev && (num || (/^[-–%‰.,!?…:;»)]/.test(c.w) && c.s - prev.e < 0.4))) {
			out[out.length - 1] = {...prev, w: prev.w + (c.w.startsWith('%') ? ' ' : '') + c.w, e: c.e, em: prev.em || c.em};
		} else out.push({...c});
	}
	return out;
}

function chunkCaptions(caps: Caption[], maxWords: number, maxChars: number): Chunk[] {
	caps = glue(caps);
	const chunks: Chunk[] = [];
	let cur: Caption[] = [];
	const flush = () => {
		if (cur.length) chunks.push({words: cur, s: cur[0].s, e: cur[cur.length - 1].e});
		cur = [];
	};
	for (const c of caps) {
		if (cur.length) {
			const prev = cur[cur.length - 1];
			const chars = cur.reduce((n, x) => n + x.w.length + 1, 0) + c.w.length;
			if (cur.length >= maxWords || chars > maxChars || c.s - prev.e > 0.35 || /[.!?…]$/.test(prev.w)) flush();
		}
		cur.push(c);
	}
	flush();
	// Держим фразу на экране до следующей (без мигания), но не дольше 0,6 с после последнего слова.
	return chunks.map((ch, i) => ({...ch, e: Math.min(chunks[i + 1]?.s ?? ch.e + 0.6, ch.e + 0.6)}));
}

const ChunkView: React.FC<{ch: Chunk; style: EditProps['style']}> = ({ch, style}) => {
	const frame = useCurrentFrame();
	const {fps} = useVideoConfig();
	const t = ch.s + frame / fps;
	const pop = spring({frame, fps, config: {damping: 12, stiffness: 220}, durationInFrames: 10});
	const mode = style.captions;
	const bold = mode === 'bold';
	const editorial = mode === 'editorial';
	return (
		<AbsoluteFill style={{justifyContent: 'flex-end', alignItems: 'center', paddingBottom: editorial ? 760 : bold ? 470 : 420}}>
			<div
				style={{
					maxWidth: 940,
					textAlign: 'center',
					fontFamily: bold || editorial ? sans : serif,
					fontWeight: bold ? 800 : editorial ? 600 : 600,
					fontSize: bold ? 84 : editorial ? 52 : 58,
					lineHeight: 1.1,
					letterSpacing: bold ? -1 : 0,
					textTransform: bold ? 'uppercase' : editorial ? 'lowercase' : 'none',
					transform: `scale(${bold ? 0.85 + 0.15 * pop : 1})`,
					opacity: bold ? 1 : pop,
				}}
			>
				{ch.words.map((w, i) => {
					const active = t >= w.s && t < w.e + 0.05;
					// В редакционном стиле акцентное слово уходит в крупный «удар» (PunchWord), в строке — белое.
					const color = editorial ? 'white' : w.em ? style.accent : active && bold ? style.accent : 'white';
					return (
						<React.Fragment key={i}>
							{i > 0 ? ' ' : null}
							<span
								style={{
									display: 'inline-block',
									color,
									margin: bold ? '0 0.07em' : undefined,
									// π, Δ и другие греческие буквы не переводим в прописные (π → П)
									textTransform: /[Ͱ-Ͽ]/.test(w.w) ? 'none' : undefined,
									transform: active && bold ? 'scale(1.06)' : 'none',
									WebkitTextStroke: bold ? '3px rgba(0,0,0,.85)' : undefined,
									paintOrder: 'stroke fill',
									textShadow: bold ? '0 8px 22px rgba(0,0,0,.55)' : '0 2px 4px rgba(0,0,0,.6), 0 4px 18px rgba(0,0,0,.6)',
								}}
							>
								{w.w}
							</span>
						</React.Fragment>
					);
				})}
			</div>
		</AbsoluteFill>
	);
};

/* Крупное слово-удар: акцентное слово огромным сжатым шрифтом на уровне груди. */
const PunchWord: React.FC<{w: string; dur: number; accent: string}> = ({w, dur, accent}) => {
	const frame = useCurrentFrame();
	const {fps} = useVideoConfig();
	const pop = spring({frame, fps, config: {damping: 10, stiffness: 200}, durationInFrames: 10});
	const out = interpolate(frame, [dur - 4, dur], [1, 0], clamp);
	const text = w.replace(/[.,!?…:;»«"]/g, '');
	const size = Math.max(130, Math.min(240, Math.round(1400 / Math.max(3, text.length))));
	return (
		<AbsoluteFill style={{alignItems: 'center', justifyContent: 'center', paddingBottom: 140, opacity: out}}>
			<div style={{fontFamily: condensed, fontWeight: 700, fontSize: size, lineHeight: 1, color: accent,
				textTransform: 'uppercase', letterSpacing: -2, transform: `scale(${1.35 - 0.35 * pop})`,
				textShadow: '0 12px 40px rgba(0,0,0,.35)'}}>
				{text}
			</div>
		</AbsoluteFill>
	);
};

/* ---------------- прогресс ---------------- */
const Progress: React.FC<{accent: string}> = ({accent}) => {
	const frame = useCurrentFrame();
	const {durationInFrames} = useVideoConfig();
	return (
		<div
			style={{
				position: 'absolute',
				top: 0,
				left: 0,
				height: 8,
				width: `${(frame / Math.max(1, durationInFrames - 1)) * 100}%`,
				background: accent,
				opacity: 0.9,
			}}
		/>
	);
};

/* ---------------- весь рилс ---------------- */
export const Reel: React.FC<EditProps> = (props) => {
	const {fps, durationInFrames} = useVideoConfig();
	const f = (sec: number) => Math.round(sec * fps);
	const chunks = useMemo(
		() => {
			const m = props.style.captions;
			if (m === 'none') return [];
			return chunkCaptions(props.captions, m === 'bold' ? 3 : m === 'editorial' ? 3 : 6, m === 'bold' ? 18 : m === 'editorial' ? 24 : 34);
		},
		[props.captions, props.style.captions],
	);
	// Удары не наслаиваются на заголовки: слово показываем, только если в этот момент нет заголовка.
	const punches = useMemo(() => {
		if (props.style.captions !== 'editorial') return [];
		const busy = (t: number) => props.titles.some((x) => t >= x.s - 0.2 && t <= x.e + 0.2);
		const nextTitle = (t: number) => Math.min(...props.titles.filter((x) => x.s > t).map((x) => x.s - 0.1), Infinity);
		return glue(props.captions)
			.filter((c) => c.em && !busy(c.s))
			.map((c) => ({w: c.w, s: c.s, e: Math.min(Math.max(c.e + 0.45, c.s + 0.7), nextTitle(c.s))}));
	}, [props.captions, props.titles, props.style.captions]);
	return (
		<AbsoluteFill style={{backgroundColor: 'black'}}>
			{props.video.src ? <Talking props={props} /> : null}

			{props.broll.map((b, i) => (
				<Sequence key={`b${i}`} from={f(b.s)} durationInFrames={Math.max(1, f(b.e) - f(b.s))} premountFor={fps}>
					<BrollView b={b} dur={Math.max(1, f(b.e) - f(b.s))} />
				</Sequence>
			))}

			{props.titles.map((t, i) => (
				<Sequence key={`t${i}`} from={f(t.s)} durationInFrames={Math.max(1, f(t.e) - f(t.s))}>
					{props.style.titles === 'poster' ? (
						<PosterTitle t={t} dur={Math.max(1, f(t.e) - f(t.s))} accent={props.style.accent} />
					) : (
						<TitleView t={t} dur={Math.max(1, f(t.e) - f(t.s))} accent={props.style.accent} />
					)}
				</Sequence>
			))}

			{chunks.map((ch, i) => (
				<Sequence key={`c${i}`} from={f(ch.s)} durationInFrames={Math.max(1, f(ch.e) - f(ch.s))}>
					<ChunkView ch={ch} style={props.style} />
				</Sequence>
			))}

			{punches.map((p, i) => (
				<Sequence key={`p${i}`} from={f(p.s)} durationInFrames={Math.max(1, f(p.e) - f(p.s))}>
					<PunchWord w={p.w} dur={Math.max(1, f(p.e) - f(p.s))} accent={props.style.accent} />
				</Sequence>
			))}

			{props.style.progress ? <Progress accent={props.style.accent} /> : null}

			{props.music ? (
				<Audio
					src={staticFile(props.music.src)}
					loop
					volume={(fr) =>
						props.music!.volume *
						interpolate(fr, [0, 15, durationInFrames - 30, durationInFrames], [0, 1, 1, 0], clamp)
					}
				/>
			) : null}
			{props.sfx.map((s, i) => (
				<Sequence key={`s${i}`} from={f(s.at)} durationInFrames={f(1.5)}>
					<Audio src={staticFile(s.src)} volume={s.vol} />
				</Sequence>
			))}
		</AbsoluteFill>
	);
};
