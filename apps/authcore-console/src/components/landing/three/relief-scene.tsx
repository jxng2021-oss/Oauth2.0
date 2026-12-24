"use client";

// Hero background: a kinetic modular relief. One InstancedMesh of bevelled square tiles in a tight
// grid, lit by a soft studio key light. Individual tiles slowly extend out of the surface, hold,
// retract, dip slightly below it and settle, each on its own seeded schedule, so roughly a third
// of the surface is moving at any moment and nothing moves in sync.
//
// Tile size is constant in screen pixels (the camera distance follows the canvas height), and the
// tiles behind the hero text are always light, so the headline keeps its contrast.
// Rendered with neutral tone mapping (live-canvas.tsx) so the whites stay white.

import { Environment, Lightformer, PerspectiveCamera } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { useCinematicCamera } from "./common";
import { getTheme, subscribeTheme } from "../theme";
import { mottled } from "./textures";

const PITCH = 1; // tile + gap, world units
const TILE = 0.93; // tile face size: narrow, even gaps
const DEPTH = 1.0; // tile thickness
const TILE_PX = 74; // on-screen tile pitch at rest
const FOV = 18;
const TILT: [number, number, number] = [-0.2, 0.15, 0]; // nearly front-facing, slight architectural tilt

/** Small deterministic PRNG: the same arrangement on every visit. */
// Dark theme palette: the light field turns near-black, the black accents turn pale, graphite
// lifts slightly, so the relief keeps the same rhythm in either theme.
const LIGHT_BG = new THREE.Color("#f2f2f2");
const DARK_BG = new THREE.Color("#0b0b0b");
const LIGHT_PLATE = new THREE.Color("#b9b9b9");
const DARK_PLATE = new THREE.Color("#050505");
// (Instance colours are linear: 0.012 ≈ #1c1c1c on screen, 0.6 ≈ #cbcbcb.)
const darkShade = (v: number) => (v >= 0.5 ? 0.008 + (v - 0.8) * 0.05 : v < 0.12 ? 0.55 + v * 2 : 0.05);

function rng(seed: number) {
    let s = seed >>> 0;
    return () => {
        s = (s + 0x6d2b79f5) >>> 0;
        let t = s;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

/**
 * Depth offset for one tile at time t. Within its loop the tile is still most of the time; during
 * its move it rises to +out, holds, falls through the surface to -dip, and settles back to flush.
 */
function depthAt(t: number, loop: number, start: number, dur: number, out: number, dip: number) {
    const local = (((t + start) % loop) + loop) % loop;
    if (local > dur) return 0;
    const u = local / dur;
    if (u < 0.34) return out * ease(u / 0.34); // extend
    if (u < 0.5) return out; // hold
    if (u < 0.78) return out + (-dip - out) * ease((u - 0.5) / 0.28); // retract, past flush
    return -dip * (1 - ease((u - 0.78) / 0.22)); // settle
}

type Tile = { x: number; y: number; loop: number; start: number; dur: number; out: number; dip: number };

export default function ReliefScene() {
    const size = useThree((s) => s.size);
    const mesh = useRef<THREE.InstancedMesh>(null);

    // Camera distance so one tile pitch is ~TILE_PX on screen, whatever the canvas size.
    const rowsVisible = size.height / TILE_PX;
    const dist = (rowsVisible * PITCH) / 2 / Math.tan(((FOV / 2) * Math.PI) / 180);
    const aspect = size.width / Math.max(1, size.height);

    const geometry = useMemo(() => new RoundedBoxGeometry(TILE, TILE, DEPTH, 3, 0.05), []);
    const material = useMemo(() => {
        const grain = mottled([1, 1], 150, 70, 41);
        return new THREE.MeshStandardMaterial({
            color: "#ffffff",
            roughness: 0.82,
            metalness: 0,
            roughnessMap: grain,
            bumpMap: grain,
            bumpScale: 0.6,
        });
    }, []);

    // Grid covering the (tilted) view with a margin, plus per-tile colour and schedule.
    const { tiles, colors } = useMemo(() => {
        const cols = Math.ceil(rowsVisible * aspect) + 8;
        const rows = Math.ceil(rowsVisible) + 6;
        // Light-only zone behind the hero text: left column on desktop, top block when stacked.
        const stacked = size.width < 960;
        const c = Math.min(size.width, 1680);
        const textEdge = stacked ? 1 : ((size.width - c) / 2 + c * 0.4) / size.width; // fraction of width
        const textBottom = stacked ? 0.55 : 1; // fraction of height (from top)
        const r = rng(20261222);
        const out: Tile[] = [];
        const col: number[] = [];
        for (let j = 0; j < rows; j++) {
            for (let i = 0; i < cols; i++) {
                const x = (i - (cols - 1) / 2) * PITCH;
                const y = (j - (rows - 1) / 2) * PITCH;
                // Screen-space position of this tile (approximate; tilt is small).
                const fx = 0.5 + x / (rowsVisible * aspect);
                const fy = 0.5 - y / rowsVisible;
                const underText = fx < textEdge + 0.02 && fy < textBottom;
                const p = r();
                let shade: number;
                if (!underText && p < 0.1)
                    shade = 0.035 + r() * 0.03; // matte black
                else if (!underText && p < 0.15)
                    shade = 0.26 + r() * 0.1; // graphite
                else shade = 0.8 + r() * 0.17; // white / light grey
                col.push(shade);
                const dur = 4.5 + r() * 2.5; // one movement: 4.5–7 s
                out.push({
                    x,
                    y,
                    dur,
                    loop: dur / (0.24 + r() * 0.1), // moving ~25–35% of the time; the rest are still
                    start: r() * 60,
                    out: TILE * (0.38 + r() * 0.2), // extend ~40–60% of width: clearly readable at a glance
                    dip: TILE * (0.08 + r() * 0.06), // recess ~8–14%
                });
            }
        }
        return { tiles: out, colors: col };
    }, [rowsVisible, aspect, size.width]);

    // Theme: 0 = light, 1 = dark, applied on the next frame (on-demand canvases are invalidated).
    const mix = useRef<number | null>(null);
    const applied = useRef(-1);
    const bg = useMemo(() => new THREE.Color("#f2f2f2"), []);
    const hemi = useRef<THREE.HemisphereLight>(null);
    const key = useRef<THREE.DirectionalLight>(null);
    const plate = useRef<THREE.MeshStandardMaterial>(null);
    const invalidate = useThree((s) => s.invalidate);
    useEffect(() => subscribeTheme(() => invalidate()), [invalidate]);

    const paint = (k: number) => {
        const m = mesh.current;
        if (!m) return;
        const c = new THREE.Color();
        colors.forEach((v, i) => m.setColorAt(i, c.setScalar(THREE.MathUtils.lerp(v, darkShade(v), k))));
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
        bg.setRGB(0, 0, 0).lerpColors(LIGHT_BG, DARK_BG, k);
        if (hemi.current) hemi.current.intensity = THREE.MathUtils.lerp(0.9, 0.32, k);
        if (key.current) key.current.intensity = THREE.MathUtils.lerp(2.8, 2.3, k);
        plate.current?.color.lerpColors(LIGHT_PLATE, DARK_PLATE, k);
        applied.current = k;
    };

    useLayoutEffect(() => {
        applied.current = -1; // repaint the new instance colours at the current theme mix
    }, [colors, tiles]);

    const o = useMemo(() => new THREE.Object3D(), []);
    useFrame((state) => {
        const m = mesh.current;
        if (!m) return;
        // Snap to the theme: the vein transition already reveals it gradually, and easing here
        // would show the old palette inside the first veins (a visible flicker over the hero).
        mix.current = getTheme() === "dark" ? 1 : 0;
        if (mix.current !== applied.current) paint(mix.current);
        const t = state.clock.elapsedTime;
        for (let i = 0; i < tiles.length; i++) {
            const k = tiles[i];
            o.position.set(k.x, k.y, depthAt(t, k.loop, k.start, k.dur, k.out, k.dip) - DEPTH / 2);
            o.updateMatrix();
            m.setMatrixAt(i, o.matrix);
        }
        m.instanceMatrix.needsUpdate = true;
    });

    useCinematicCamera({
        position: [0, 0, dist],
        target: [0, 0, 0],
        drift: [0, 0, 0],
        period: 30,
        parallax: [0.5, 0.3],
        rotateEnv: 0,
    });

    const span = Math.max(rowsVisible * aspect, rowsVisible) + 10;

    return (
        <>
            <PerspectiveCamera makeDefault fov={FOV} near={1} far={dist * 3} position={[0, 0, dist]} />
            <primitive attach="background" object={bg} />

            <Environment resolution={64} frames={1}>
                <color attach="background" args={["#bdbdbd"]} />
                <Lightformer form="rect" intensity={1.6} position={[-6, 8, 10]} scale={[12, 8, 1]} />
            </Environment>

            <hemisphereLight ref={hemi} args={["#ffffff", "#d8d8d8", 0.9]} />
            <directionalLight
                ref={key}
                position={[-span * 0.7, span * 0.32, dist * 0.3]}
                intensity={2.8}
                castShadow
                shadow-mapSize={[2048, 2048]}
                shadow-bias={-0.0006}
                shadow-normalBias={0.02}
                shadow-radius={4}
                shadow-camera-left={-span * 0.7}
                shadow-camera-right={span * 0.7}
                shadow-camera-top={span * 0.7}
                shadow-camera-bottom={-span * 0.7}
                shadow-camera-near={1}
                shadow-camera-far={dist * 3}
            />

            <group rotation={TILT}>
                <instancedMesh
                    key={tiles.length}
                    ref={mesh}
                    args={[geometry, material, tiles.length]}
                    castShadow
                    receiveShadow
                />
                {/* Backing plate: the narrow gaps read as soft shadowed seams */}
                <mesh position={[0, 0, -DEPTH - 0.25]} receiveShadow>
                    <planeGeometry args={[span * 2, span * 2]} />
                    <meshStandardMaterial ref={plate} color="#b9b9b9" roughness={1} />
                </mesh>
            </group>
        </>
    );
}
