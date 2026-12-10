export type Segment = {in: number; out: number; at: number; zoom: number};
export type Caption = {w: string; s: number; e: number; em: boolean};
export type Title = {text: string; sub: string; s: number; e: number; kind: 'hook' | 'title'};
export type Broll = {src: string; kind: 'video' | 'image'; mode: 'full' | 'card' | 'pip'; s: number; e: number};
export type Sfx = {src: string; at: number; vol: number};

export type EditProps = {
	fps: number;
	durationInFrames: number;
	video: {src: string; width: number; height: number};
	segments: Segment[];
	captions: Caption[];
	titles: Title[];
	broll: Broll[];
	sfx: Sfx[];
	music: {src: string; volume: number} | null;
	style: {
		accent: string;
		captions: 'bold' | 'minimal' | 'editorial' | 'none';
		titles: 'serif' | 'poster';
		progress: boolean;
	};
};
