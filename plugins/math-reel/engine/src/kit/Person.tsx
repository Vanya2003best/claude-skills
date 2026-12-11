// Человечек, как у hejMietek: простая фигура, сама делает действие. Рост ≈ 1,75 при scale 1.
// walk — фаза шага (растёт со временем, 0 — стоит); armL/armR — поднятие рук вперёд (рад); wave — машет правой.
import React from 'react';
import {Mat} from './toon';

type V3 = [number, number, number];
const Limb: React.FC<{len: number; r: number; color: string; pos: V3; rotX: number; rotZ?: number}> = ({len, r, color, pos, rotX, rotZ = 0}) => (
	<group position={pos} rotation={[rotX, 0, rotZ]}>
		<mesh position={[0, -len / 2, 0]} castShadow>
			<capsuleGeometry args={[r, len - 2 * r, 4, 10]} />
			<Mat color={color} />
		</mesh>
	</group>
);

export const Person: React.FC<{pos: V3; rotY?: number; walk?: number; armL?: number; armR?: number; wave?: number; scale?: number;
	shirt?: string; pants?: string; skin?: string; hair?: string; opacity?: number}> = ({pos, rotY = 0, walk = 0, armL = 0, armR = 0,
	wave = 0, scale = 1, shirt = '#3d7fd9', pants = '#2d3748', skin = '#f2c29b', hair = '#4a3020', opacity = 1}) => {
	if (opacity <= 0.01) return null;
	const sw = walk ? Math.sin(walk * Math.PI * 2) * 0.55 : 0;
	const bob = walk ? Math.abs(Math.cos(walk * Math.PI * 2)) * 0.04 : 0;
	const wv = wave ? Math.sin(wave * Math.PI * 6) * 0.35 : 0;
	return (
		<group position={pos} rotation={[0, rotY, 0]} scale={scale}>
			<group position={[0, bob, 0]}>
				<Limb len={0.85} r={0.09} color={pants} pos={[-0.12, 0.88, 0]} rotX={sw} />
				<Limb len={0.85} r={0.09} color={pants} pos={[0.12, 0.88, 0]} rotX={-sw} />
				<mesh position={[0, 1.18, 0]} castShadow>
					<capsuleGeometry args={[0.2, 0.36, 4, 12]} />
					<Mat color={shirt} />
				</mesh>
				<Limb len={0.66} r={0.07} color={shirt} pos={[-0.28, 1.45, 0]} rotX={-sw * 0.8 - armL} rotZ={-0.12} />
				<Limb len={0.66} r={0.07} color={shirt} pos={[0.28, 1.45, 0]} rotX={sw * 0.8 - armR - (wave ? 2.6 : 0)} rotZ={0.12 + wv} />
				<mesh position={[0, 1.66, 0]} castShadow>
					<sphereGeometry args={[0.17, 16, 12]} />
					<Mat color={skin} />
				</mesh>
				<mesh position={[0, 1.73, -0.02]} scale={[1.05, 0.7, 1.05]}>
					<sphereGeometry args={[0.17, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2]} />
					<Mat color={hair} />
				</mesh>
				<mesh position={[-0.06, 1.68, 0.15]}>
					<sphereGeometry args={[0.022, 8, 6]} />
					<meshBasicMaterial color="#1b1b1b" />
				</mesh>
				<mesh position={[0.06, 1.68, 0.15]}>
					<sphereGeometry args={[0.022, 8, 6]} />
					<meshBasicMaterial color="#1b1b1b" />
				</mesh>
			</group>
		</group>
	);
};
