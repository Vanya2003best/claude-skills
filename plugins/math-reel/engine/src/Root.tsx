import React from 'react';
import {Composition} from 'remotion';
import {Reel} from './Reel';
import type {EditProps} from './types';
import {MathRope, type MathProps} from './MathRope';
import {TreeShadow, type TreeProps} from './TreeShadow';
import {HeatDegree, type HeatProps} from './HeatDegree';
import {FuelTrip, type FuelProps} from './FuelTrip';

// Пустой пример для студии; настоящий монтаж приходит через --props=edit.json.
const demo: EditProps = {
	fps: 30,
	durationInFrames: 90,
	video: {src: '', width: 1080, height: 1920},
	segments: [],
	captions: [
		{w: 'Закинул', s: 0.2, e: 0.7, em: false},
		{w: 'видео', s: 0.7, e: 1.1, em: true},
		{w: '—', s: 1.1, e: 1.2, em: false},
		{w: 'забрал', s: 1.3, e: 1.8, em: false},
		{w: 'рилс', s: 1.8, e: 2.4, em: true},
	],
	titles: [{text: 'Монтаж сам', sub: 'за минуту', s: 0, e: 2.2, kind: 'hook'}],
	broll: [],
	sfx: [],
	music: null,
	style: {accent: '#FFD23F', captions: 'bold', titles: 'serif', progress: true},
};

export const Root: React.FC = () => (
	<>
	<Composition
		id="MathRope"
		component={MathRope}
		width={1080}
		height={1920}
		fps={30}
		durationInFrames={300}
		defaultProps={{voice: '', lines: [], duration: 10} as MathProps}
		calculateMetadata={({props}) => ({durationInFrames: Math.max(30, Math.round(props.duration * 30))})}
	/>
	<Composition
		id="TreeShadow"
		component={TreeShadow}
		width={1080}
		height={1920}
		fps={30}
		durationInFrames={300}
		defaultProps={{voice: '', lines: [], duration: 10} as TreeProps}
		calculateMetadata={({props}) => ({durationInFrames: Math.max(30, Math.round(props.duration * 30))})}
	/>
	<Composition
		id="HeatDegree"
		component={HeatDegree}
		width={1080}
		height={1920}
		fps={30}
		durationInFrames={300}
		defaultProps={{voice: '', lines: [], duration: 10, lang: 'pl'} as HeatProps}
		calculateMetadata={({props}) => ({durationInFrames: Math.max(30, Math.round(props.duration * 30))})}
	/>
	<Composition
		id="FuelTrip"
		component={FuelTrip}
		width={1080}
		height={1920}
		fps={30}
		durationInFrames={300}
		defaultProps={{voice: '', lines: [], duration: 10, lang: 'pl'} as FuelProps}
		calculateMetadata={({props}) => ({durationInFrames: Math.max(30, Math.round(props.duration * 30))})}
	/>
	<Composition
		id="Reel"
		component={Reel}
		width={1080}
		height={1920}
		fps={30}
		durationInFrames={90}
		defaultProps={demo}
		calculateMetadata={({props}) => ({durationInFrames: props.durationInFrames, fps: props.fps})}
	/>
	</>
);
