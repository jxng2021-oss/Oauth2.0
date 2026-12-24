"use client";

// Self-hosted section background: a kinetic graphite facade. Wide, thin (4:1) bevelled metal
// panels hang in staggered shingle rows: each row is offset by half a panel and its lower edge
// laps over the top of the row beneath. Every panel is hinged on its upper edge and slowly swings
// its lower edge outward (5–15°) and back, with a little outward travel, on its own 5–9 s cycle.
// Cycle length varies smoothly across the surface and the phase follows a diagonal, so slow
// waves roll across the facade; some panels never move. Light changes come only from geometry
// meeting the studio lighting (no colour animation).
//
// Why panels never intersect: all hinges are parallel (x axis), neighbours in a row are separated
// by a gap, and an upper panel's lower edge always sits in front of the lower row's hinge line
// (base outward tilt + forward travel only ever increase that clearance).

import { Environment, Lightformer, PerspectiveCamera } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { useBrushedMetal, useCinematicCamera } from "./common";
import { mottled } from "./textures";

const W = 4; // panel width
const H = 1; // panel height (4:1)
const T = 0.085; // panel thickness: thin plate, not a block
const GAP = 0.07; // gap between panels in a row
const STEP = H * 0.8; // row pitch: each panel laps 20% over the row beneath
const FOV = 30;
const BG = "#050505";
const GROUP_ROT: [number, number, number] = [0.06, 0.42, 0.13]; // oblique, rows rising to the right

type Panel = {
    x: number;
    y: number;
    z: number;
    base: number;
    amp: number;
    dur: number;
    phase: number;
    kind: 0 | 1 | 2;
};

function rng(seed: number) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function buildPanels(cols: number, rows: number): Panel[] {
    const r = rng(48151623);
    const out: Panel[] = [];
    for (let j = 0; j < rows; j++) {
        const y = (rows / 2 - j) * STEP; // hinge line of this row (top edge)
        const shift = (j % 2) * ((W + GAP) / 2);
        for (let i = 0; i < cols; i++) {
            const x = (i - cols / 2) * (W + GAP) + shift;
            const p = r();
            const kind: 0 | 1 | 2 = p < 0.07 ? 2 : p < 0.33 ? 1 : 0; // silver / brushed aluminium / graphite
            const still = r() < 0.22;
            // Low-frequency field so neighbouring panels have similar cycle lengths (coherent waves).
            const field = 0.5 + 0.5 * Math.sin(x * 0.11 + y * 0.07) * Math.cos(y * 0.13 - x * 0.05);
            out.push({
                x,
                y,
                z: (r() - 0.5) * 0.024, // subtle depth variation
                base: 0.07 + r() * 0.05, // resting outward tilt of the lower edge (rad)
                amp: still ? 0 : THREE.MathUtils.degToRad(5 + r() * 10),
                dur: 5 + field * 4, // 5–9 s per cycle
                phase: -(x * 0.045 + y * 0.085) + (r() - 0.5) * 0.12, // diagonal wave + a little jitter
                kind,
            });
        }
    }
    return out;
}

function FacadeSurface() {
    const { size } = useThree();
    const compact = size.width < 768;
    const aspect = size.width / Math.max(1, size.height);
    const visW = THREE.MathUtils.clamp(size.width / 82, 11, 28); // world units across the canvas
    const visH = visW / aspect;
    const dist = visH / (2 * Math.tan(THREE.MathUtils.degToRad(FOV / 2)));

    // Over-cover: the group is rotated and seen obliquely, and the surface must run past the edges.
    const span = Math.max(visW, visH) * 1.9 + 8;
    const cols = Math.ceil(span / (W + GAP)) + 2;
    const rows = Math.ceil(span / STEP) + 2;
    const panels = useMemo(() => buildPanels(cols, rows), [cols, rows]);
    const groups = useMemo(() => [0, 1, 2].map((k) => panels.filter((p) => p.kind === k)), [panels]);

    // Hinge on the top edge: shift the geometry so its origin is the upper edge's centre line.
    const geo = useMemo(() => {
        const g = new RoundedBoxGeometry(W, H, T, compact ? 1 : 2, 0.022);
        g.translate(0, -H / 2, 0);
        return g;
    }, [compact]);

    const grain = useMemo(() => mottled([14, 3.5], 140, 34, 33), []);
    const graphite = useMemo(
        () =>
            new THREE.MeshStandardMaterial({
                color: "#262626",
                metalness: 0.7,
                roughness: 0.48,
                roughnessMap: grain,
                bumpMap: grain,
                bumpScale: 0.0015,
            }),
        [grain]
    );
    const alu = useBrushedMetal({
        color: "#3d3d3d",
        roughness: 0.36,
        anisotropy: 0.9,
        repeat: [0.5, 0.12],
        bump: 0.002,
    });
    const silver = useBrushedMetal({
        color: "#a3a3a3",
        roughness: 0.24,
        anisotropy: 1,
        repeat: [0.5, 0.12],
        bump: 0.002,
        clearcoat: 0.2,
    });
    const mats = [graphite, alu, silver];

    const refs = [
        useRef<THREE.InstancedMesh>(null),
        useRef<THREE.InstancedMesh>(null),
        useRef<THREE.InstancedMesh>(null),
    ];
    const tmp = useMemo(() => new THREE.Object3D(), []);
    const t0 = useRef<number | null>(null);

    const place = (k: number, t: number, ramp: number) => {
        const mesh = refs[k].current;
        if (!mesh) return;
        const list = groups[k];
        for (let n = 0; n < list.length; n++) {
            const p = list[n];
            // 0 → 1 → 0, smooth sinusoid; squared so each panel rests between swings.
            const c = 0.5 - 0.5 * Math.cos(2 * Math.PI * (t / p.dur + p.phase));
            const swing = c * c * p.amp * ramp;
            tmp.position.set(p.x, p.y, p.z + swing * 0.55); // outward travel with the swing
            tmp.rotation.set(-(p.base + swing), 0, 0); // negative x-rotation moves the lower edge outward
            tmp.updateMatrix();
            mesh.setMatrixAt(n, tmp.matrix);
        }
        mesh.instanceMatrix.needsUpdate = true;
    };

    useLayoutEffect(() => {
        for (let k = 0; k < 3; k++) {
            place(k, 0, 0);
            refs[k].current?.computeBoundingSphere();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [groups, geo, graphite, alu, silver]);

    useFrame(({ clock }) => {
        const now = clock.getElapsedTime();
        if (t0.current === null) t0.current = now;
        const since = now - t0.current;
        const ramp = THREE.MathUtils.smoothstep(since, 0, 4); // movement eases in after the section appears
        for (let k = 0; k < 3; k++) place(k, now, ramp);
    });

    useCinematicCamera({
        position: [0, 0, dist],
        target: [0, 0, 0],
        drift: [0.25, 0.08, 0],
        period: 18,
        parallax: [0.45, 0.25],
        rotateEnv: 0.25,
    });

    const shadow = span * 0.5;
    return (
        <>
            <PerspectiveCamera makeDefault fov={FOV} near={0.5} far={dist + 60} position={[0, 0, dist]} />
            <directionalLight
                position={[visW * 0.55, visH * 0.9, dist * 0.55]}
                intensity={3.2}
                castShadow
                shadow-mapSize={compact ? [1024, 1024] : [2048, 2048]}
                shadow-bias={-0.0005}
                shadow-normalBias={0.03}
                shadow-camera-left={-shadow}
                shadow-camera-right={shadow}
                shadow-camera-top={shadow}
                shadow-camera-bottom={-shadow}
                shadow-camera-far={dist * 3}
            />
            <group rotation={GROUP_ROT}>
                {groups.map((list, k) => (
                    <instancedMesh
                        key={`${k}:${list.length}`}
                        ref={refs[k]}
                        args={[geo, mats[k], list.length]}
                        castShadow
                        receiveShadow
                    />
                ))}
                <mesh position={[0, 0, -0.35]} receiveShadow>
                    <planeGeometry args={[span * 1.4, span * 1.4]} />
                    <meshStandardMaterial color="#090909" roughness={0.9} />
                </mesh>
            </group>
        </>
    );
}

export default function FacadeScene() {
    return (
        <>
            <color attach="background" args={[BG]} />
            <fog attach="fog" args={[BG, 30, 90]} />
            {/* Studio reflections: long soft strips the panels sweep through as they tilt. */}
            <Environment resolution={256} frames={1}>
                <color attach="background" args={["#141414"]} />
                <Lightformer form="rect" intensity={0.7} position={[0, 0, 14]} scale={[40, 18, 1]} />
                <Lightformer
                    form="rect"
                    intensity={3.2}
                    position={[4, 9, 6]}
                    rotation={[-Math.PI / 3, 0, 0]}
                    scale={[34, 2.6, 1]}
                />
                <Lightformer form="rect" intensity={1.8} position={[0, 2.5, 10]} scale={[34, 1.2, 1]} />
                <Lightformer
                    form="rect"
                    intensity={1.6}
                    position={[10, 3, 5]}
                    rotation-y={-Math.PI / 3}
                    scale={[3, 16, 1]}
                />
                <Lightformer
                    form="rect"
                    intensity={0.9}
                    position={[-9, 1, 7]}
                    rotation-y={Math.PI / 3}
                    scale={[2, 12, 1]}
                />
                <Lightformer
                    form="rect"
                    intensity={0.8}
                    position={[0, -6, 8]}
                    rotation-x={Math.PI / 2.5}
                    scale={[30, 1.6, 1]}
                />
            </Environment>
            <hemisphereLight args={["#ffffff", "#000000", 0.35]} />
            <FacadeSurface />
        </>
    );
}
