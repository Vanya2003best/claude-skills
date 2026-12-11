// Общие 3D-кирпичики роликов: мультяшный материал, тело с рёбрами-линиями (без мерцания), брусок между точками.
import React, {useMemo} from 'react';
import * as THREE from 'three';

export const useToon = () =>
	useMemo(() => {
		const t = new THREE.DataTexture(new Uint8Array([90, 90, 90, 255, 175, 175, 175, 255, 255, 255, 255, 255]), 3, 1);
		t.minFilter = THREE.NearestFilter;
		t.magFilter = THREE.NearestFilter;
		t.needsUpdate = true;
		return t;
	}, []);
export const ToonCtx = React.createContext<THREE.Texture | null>(null);

export const Mat: React.FC<{color: string; opacity?: number; emissive?: string; ei?: number}> = ({color, opacity = 1, emissive, ei = 0}) => {
	const g = React.useContext(ToonCtx);
	return <meshToonMaterial color={color} gradientMap={g} transparent={opacity < 1} opacity={opacity} depthWrite={opacity >= 1}
		emissive={emissive ?? '#000000'} emissiveIntensity={ei} polygonOffset polygonOffsetFactor={1} polygonOffsetUnits={2} />;
};

type V3 = [number, number, number];
// Коробка с тёмными рёбрами-линиями. Ничего не класть в плоскость другой детали (SKILL § 3 «Без мерцания»).
export const Box: React.FC<{size: V3; pos?: V3; color: string; rot?: V3; opacity?: number; edges?: boolean; shadow?: boolean;
	emissive?: string; ei?: number}> = ({size, pos = [0, 0, 0], color, rot = [0, 0, 0], opacity = 1, edges = true, shadow = true, emissive, ei}) => {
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
					<lineBasicMaterial color="#2a2018" transparent opacity={0.6 * opacity} />
				</lineSegments>
			) : null}
		</group>
	);
};
// Любая фигура без обводки (цилиндр, шар, конус): geo — элемент геометрии.
export const Solid: React.FC<{geo: React.ReactElement; color: string; pos?: V3; rot?: V3; opacity?: number; shadow?: boolean;
	emissive?: string; ei?: number}> = ({geo, color, pos = [0, 0, 0], rot = [0, 0, 0], opacity = 1, shadow = true, emissive, ei}) => {
	if (opacity <= 0.01) return null;
	return (
		<mesh position={pos} rotation={rot} castShadow={shadow && opacity >= 1} receiveShadow>
			{geo}
			<Mat color={color} opacity={opacity} emissive={emissive} ei={ei} />
		</mesh>
	);
};
export const Beam: React.FC<{a: THREE.Vector3; b: THREE.Vector3; r?: number; color: string; opacity?: number}> = ({a, b, r = 0.05, color, opacity = 1}) => {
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
