// Схема-итог поверх кадра (как круг в конце ролика hejMietek): узлы по кругу, стрелки по кругу (cycle) или к центру
// (radial); узлы появляются по очереди, p — 0…1.
import React from 'react';

export type CycleNode = {text: string; sub?: string; color: string};
export const Cycle: React.FC<{nodes: CycleNode[]; center?: string; centerColor?: string; p: number; mode?: 'cycle' | 'radial';
	top?: number; size?: number; font: string}> = ({nodes, center, centerColor = '#FFD23F', p, mode = 'cycle', top = 420, size = 900, font}) => {
	if (p <= 0) return null;
	const R = size * 0.36, cx = size / 2, cy = size / 2, n = nodes.length;
	const at = (k: number) => {
		const a = -Math.PI / 2 + (k / n) * Math.PI * 2;
		return [cx + R * Math.cos(a), cy + R * Math.sin(a)];
	};
	const shown = (k: number) => Math.max(0, Math.min(1, p * (n + 1) - k));
	const arrow = (x1: number, y1: number, x2: number, y2: number, op: number, key: string, shrink = 120) => {
		const dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy);
		const ux = dx / L, uy = dy / L;
		const ax = x1 + ux * shrink, ay = y1 + uy * shrink, bx = x2 - ux * shrink, by = y2 - uy * shrink;
		return (
			<g key={key} opacity={op}>
				<line x1={ax} y1={ay} x2={bx} y2={by} stroke="#ffffff" strokeWidth={10} strokeLinecap="round" />
				<polygon points={`${bx + ux * 18},${by + uy * 18} ${bx - uy * 16},${by + ux * 16} ${bx + uy * 16},${by - ux * 16}`} fill="#ffffff" />
			</g>
		);
	};
	return (
		<div style={{position: 'absolute', top, left: (1080 - size) / 2, width: size, height: size, opacity: Math.min(1, p * 4), fontFamily: font}}>
			<svg width={size} height={size} style={{position: 'absolute', inset: 0}}>
				{nodes.map((_, k) => {
					const [x1, y1] = at(k);
					if (mode === 'radial') return arrow(x1, y1, cx, cy, shown(k + 0.6), `a${k}`, 110);
					const [x2, y2] = at((k + 1) % n);
					return arrow(x1, y1, x2, y2, shown(k + 0.6), `a${k}`);
				})}
			</svg>
			{center ? (
				<div style={{position: 'absolute', left: cx, top: cy, transform: `translate(-50%,-50%) scale(${0.7 + 0.3 * shown(n)})`, opacity: shown(n),
					background: 'rgba(20,22,26,.92)', border: `6px solid ${centerColor}`, color: centerColor, borderRadius: 999, padding: '22px 34px',
					fontWeight: 900, fontSize: 52, textAlign: 'center', maxWidth: 400}}>{center}</div>
			) : null}
			{nodes.map((nd, k) => {
				const [x, y] = at(k);
				const s = shown(k);
				if (s <= 0) return null;
				return (
					<div key={k} style={{position: 'absolute', left: x, top: y, transform: `translate(-50%,-50%) scale(${0.6 + 0.4 * s})`, opacity: s,
						background: 'rgba(20,22,26,.92)', border: `5px solid ${nd.color}`, borderRadius: 26, padding: '12px 22px', textAlign: 'center',
						color: '#fff', maxWidth: 330}}>
						<div style={{fontWeight: 900, fontSize: 46, color: nd.color, lineHeight: 1.1}}>{nd.text}</div>
						{nd.sub ? <div style={{fontWeight: 700, fontSize: 32, marginTop: 4}}>{nd.sub}</div> : null}
					</div>
				);
			})}
		</div>
	);
};
