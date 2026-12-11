// Звук сцены: фон-петля и короткие эффекты в нужные кадры. Файлы — public/sfx (tools/make_sfx.py), пути приходят
// в props.sfx (их кладёт tools/reel_voice.py), иначе облако их не возьмёт. Фон лучше давать монтажом
// (`montazh.py --music sfx/air.wav --no-denoise`): шумодав монтажа срезает тихий фон, положенный в сцену.
import React from 'react';
import {Audio, Loop, Sequence, staticFile, useVideoConfig} from 'remotion';

export type SfxName = 'pop' | 'whoosh' | 'ding' | 'coin' | 'buzz' | 'tick';
export type Cue = {t: number; s: SfxName; v?: number}; // t — секунды от начала ролика
const VOL: Record<SfxName, number> = {pop: 0.22, whoosh: 0.25, ding: 0.28, coin: 0.3, buzz: 0.22, tick: 0.18};

export const SfxTrack: React.FC<{files?: Record<string, string>; cues: Cue[]; bg?: 'air' | 'pad'; bgVol?: number}> = ({
	files, cues, bg, bgVol = 0.05}) => {
	const {fps, durationInFrames} = useVideoConfig();
	if (!files) return null;
	const bgFile = bg ? files[bg] : undefined;
	return (
		<>
			{bgFile ? (
				<Loop durationInFrames={20 * fps}>
					<Audio src={staticFile(bgFile)} volume={bgVol} />
				</Loop>
			) : null}
			{cues.map((c, k) => {
				const f = Math.round(c.t * fps);
				if (!files[c.s] || f < 0 || f >= durationInFrames) return null;
				return (
					<Sequence key={k} from={f} durationInFrames={Math.round(1.5 * fps)}>
						<Audio src={staticFile(files[c.s])} volume={(c.v ?? 1) * VOL[c.s]} />
					</Sequence>
				);
			})}
		</>
	);
};
