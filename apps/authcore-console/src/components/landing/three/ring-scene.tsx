"use client";

// Closing CTA: a thick black brushed-steel ring with an inner optical lens, standing on a shallow
// brushed pedestal in a dark studio, lit by one large softbox from the right. Echoes the hero.

import {
    ContactShadows,
    Environment,
    Lightformer,
    MeshReflectorMaterial,
    PerspectiveCamera,
    RoundedBox,
} from "@react-three/drei";
import { useMemo } from "react";
import * as THREE from "three";
import { annulus, ensureAreaLights, useBrushedMetal, useCinematicCamera, useGlass } from "./common";
import { mottled } from "./textures";

ensureAreaLights();

const R = { outer: 2.35, inner: 1.62, depth: 0.95, cy: 2.35 + 0.62 };

export default function RingScene() {
    const ring = useMemo(() => annulus(R.outer, R.inner, R.depth, 0.09), []);
    const innerRim = useMemo(() => annulus(R.inner + 0.001, R.inner - 0.07, 0.16, 0.02), []);
    const black = useBrushedMetal({
        color: "#6e6e6e",
        roughness: 0.34,
        anisotropy: 0.95,
        repeat: [0.3, 0.3],
        rotation: Math.PI / 2,
        clearcoat: 0.3,
    });
    const chrome = useBrushedMetal({
        color: "#e6e6e6",
        roughness: 0.08,
        anisotropy: 0.4,
        repeat: [0.5, 0.5],
        bump: 0.0006,
    });
    const plinth = useBrushedMetal({ color: "#8c8c8c", roughness: 0.3, anisotropy: 0.9, repeat: [0.18, 0.5] });
    const lens = useGlass({ roughness: 0.04, thickness: 0.35 });
    const floorRough = useMemo(() => mottled([5, 5], 120, 50, 3), []);
    const lensGeo = useMemo(() => {
        const g = new THREE.CylinderGeometry(R.inner - 0.02, R.inner - 0.02, 0.08, 160, 1);
        g.rotateX(Math.PI / 2);
        return g;
    }, []);

    useCinematicCamera({
        position: [-2.2, 3.4, 16.5],
        target: [0.1, 2.5, 0],
        drift: [0.55, 0.06, 0.2],
        period: 12,
        parallax: [0.3, 0.12],
        rotateEnv: 0.3,
    });

    return (
        <>
            <PerspectiveCamera makeDefault fov={32} near={0.5} far={60} position={[-2.2, 3.4, 16.5]} />
            <color attach="background" args={["#0b0b0b"]} />
            <fog attach="fog" args={["#0b0b0b", 16, 34]} />

            <Environment resolution={256} frames={1}>
                <color attach="background" args={["#050505"]} />
                {/* One large softbox camera-right (the key), a top strip, a thin rim left, a dim front fill */}
                <Lightformer
                    form="rect"
                    intensity={6}
                    position={[8, 4.5, 9]}
                    rotation-y={-Math.PI / 5}
                    scale={[7, 14, 1]}
                />
                <Lightformer
                    form="rect"
                    intensity={3}
                    position={[0, 10, 2]}
                    rotation-x={Math.PI / 2}
                    scale={[14, 4, 1]}
                />
                <Lightformer
                    form="rect"
                    intensity={3}
                    position={[-9, 3, 1]}
                    rotation-y={Math.PI / 2}
                    scale={[1.2, 8, 1]}
                />
                <Lightformer form="rect" intensity={2.2} position={[-3, 3.5, 14]} scale={[10, 5, 1]} />
            </Environment>

            <ambientLight intensity={0.08} />
            <spotLight
                position={[9, 10, 6]}
                angle={0.42}
                penumbra={0.9}
                intensity={520}
                distance={40}
                decay={2}
                castShadow
                shadow-mapSize={[2048, 2048]}
                shadow-bias={-0.0003}
            />
            <rectAreaLight
                position={[7, 4, 4]}
                rotation-y={Math.PI / 3.2}
                width={3}
                height={7}
                intensity={4}
                color="#ffffff"
            />

            <group rotation-y={-0.32}>
                {/* Ring, standing on the pedestal */}
                <mesh geometry={ring} material={black} position={[0, R.cy, 0]} castShadow receiveShadow />
                <mesh geometry={innerRim} material={chrome} position={[0, R.cy, 0]} castShadow />
                <mesh geometry={lensGeo} material={lens} position={[0, R.cy, 0]} />

                {/* Pedestal */}
                <RoundedBox
                    args={[6.6, 0.62, 2.9]}
                    radius={0.04}
                    smoothness={4}
                    position={[0.3, 0.31, 0]}
                    material={plinth}
                    castShadow
                    receiveShadow
                />
            </group>

            <mesh rotation-x={-Math.PI / 2} receiveShadow>
                <planeGeometry args={[70, 70]} />
                <MeshReflectorMaterial
                    blur={[360, 120]}
                    resolution={1024}
                    mixBlur={1}
                    mixStrength={2.2}
                    mirror={0.5}
                    depthScale={1}
                    minDepthThreshold={0.4}
                    maxDepthThreshold={1.4}
                    color="#141414"
                    metalness={0.3}
                    roughness={0.7}
                    roughnessMap={floorRough}
                />
            </mesh>
            <ContactShadows position={[0, 0.01, 0]} opacity={0.8} scale={18} blur={2.2} far={3} resolution={1024} />
        </>
    );
}
