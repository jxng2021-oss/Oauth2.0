"use client";

// Console section: a Space Black aluminium laptop on a dark studio floor. The lid swings on its
// real hinge from ~25° (nearly closed) to ~105° as the visitor scrolls (laptopBus.progress, set by
// laptop-stage.tsx); the base never moves, and the camera eases from an elevated view to a nearly
// front-facing one. No branding anywhere on the model.
//
// The console UI is real DOM (interactive). Each frame the four corners of the display's active
// area are projected to screen space and a CSS matrix3d homography maps the DOM rectangle exactly
// onto them, so perspective and aspect are exact and clicks land where they appear.

import { ContactShadows, Environment, Lightformer, MeshReflectorMaterial, PerspectiveCamera } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { laptopBus, SCREEN_PX, SCREEN_SCALE } from "./laptop-bus";
import { mottled, perforated } from "./textures";

// Dimensions in decimetres (≈ a 14" notebook).
const W = 3.12; // width
const D = 2.21; // base depth
const BASE_H = 0.095; // base thickness
const LID_T = 0.055; // lid thickness
const LID_L = 2.13; // lid height
const ACTIVE_W = 2.96; // display active area (16:10)
const ACTIVE_H = ACTIVE_W / (SCREEN_PX.w / SCREEN_PX.h);
const BEZEL_TOP = 0.085;
const ACTIVE_Y = LID_L - BEZEL_TOP - ACTIVE_H / 2; // centre of the active area along the lid
const HINGE_Z = -D / 2 + 0.07;
const OPEN_FROM = THREE.MathUtils.degToRad(25);
const OPEN_TO = THREE.MathUtils.degToRad(105);
const BG = "#0c0c0c";

/** A rounded-rectangle slab with machined (bevelled) edges, extruded along +z and centred. */
function slab(w: number, h: number, t: number, r: number, bevel: number) {
    const s = new THREE.Shape();
    const x = -w / 2 + bevel,
        y = -h / 2 + bevel,
        ww = w - 2 * bevel,
        hh = h - 2 * bevel,
        rr = Math.max(0.001, r - bevel);
    s.moveTo(x + rr, y);
    s.lineTo(x + ww - rr, y);
    s.quadraticCurveTo(x + ww, y, x + ww, y + rr);
    s.lineTo(x + ww, y + hh - rr);
    s.quadraticCurveTo(x + ww, y + hh, x + ww - rr, y + hh);
    s.lineTo(x + rr, y + hh);
    s.quadraticCurveTo(x, y + hh, x, y + hh - rr);
    s.lineTo(x, y + rr);
    s.quadraticCurveTo(x, y, x + rr, y);
    const g = new THREE.ExtrudeGeometry(s, {
        depth: t - 2 * bevel,
        bevelEnabled: true,
        bevelSize: bevel,
        bevelThickness: bevel,
        bevelSegments: 4,
        curveSegments: 10,
    });
    g.translate(0, 0, -(t - 2 * bevel) / 2);
    g.computeVertexNormals();
    return g;
}

function rrect(w: number, h: number, r: number) {
    const s = new THREE.Shape();
    const x = -w / 2,
        y = -h / 2;
    s.moveTo(x + r, y);
    s.lineTo(x + w - r, y);
    s.quadraticCurveTo(x + w, y, x + w, y + r);
    s.lineTo(x + w, y + h - r);
    s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    s.lineTo(x + r, y + h);
    s.quadraticCurveTo(x, y + h, x, y + h - r);
    s.lineTo(x, y + r);
    s.quadraticCurveTo(x, y, x + r, y);
    return new THREE.ShapeGeometry(s, 10);
}

/* ---------- keyboard layout (in key units) ---------- */

const U = 0.168; // key pitch
const KEY = 0.148; // cap size (1u)
const ROWS: { h: number; keys: number[] }[] = [
    { h: 0.55, keys: [1.5, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1] },
    { h: 1, keys: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1.5] },
    { h: 1, keys: [1.5, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1] },
    { h: 1, keys: [1.8, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1.7] },
    { h: 1, keys: [2.3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2.2] },
    { h: 1, keys: [1, 1, 1, 1.25, 5, 1.25, 1, 1, 1, 1] },
];

function keyLayout() {
    const out: { x: number; z: number; w: number; d: number }[] = [];
    const totalD = ROWS.reduce((a, r) => a + r.h * U, 0);
    let z = -totalD / 2;
    for (const row of ROWS) {
        const rowW = row.keys.reduce((a, k) => a + k, 0) * U;
        let x = -rowW / 2;
        for (const k of row.keys) {
            out.push({ x: x + (k * U) / 2, z: z + (row.h * U) / 2, w: k * U - (U - KEY), d: row.h * U - (U - KEY) });
            x += k * U;
        }
        z += row.h * U;
    }
    return { keys: out, depth: totalD };
}
const KEYS = keyLayout();
const KB_Z = HINGE_Z + 0.2 + KEYS.depth / 2 + 0.05; // keyboard centre (z) on the deck

/* ---------- materials ---------- */

function useMaterials() {
    return useMemo(() => {
        const blast = mottled([10, 10], 150, 26, 77); // fine bead-blasted grain
        const shell = new THREE.MeshPhysicalMaterial({
            color: "#a9aaad",
            metalness: 1,
            roughness: 0.3,
            roughnessMap: blast,
            bumpMap: blast,
            bumpScale: 0.0006,
            clearcoat: 0.15,
            clearcoatRoughness: 0.5,
        });
        const well = new THREE.MeshStandardMaterial({ color: "#0d0d0e", roughness: 0.7, metalness: 0.3 });
        const keycap = new THREE.MeshStandardMaterial({ color: "#0a0a0a", roughness: 0.5, metalness: 0.05 });
        const glass = new THREE.MeshPhysicalMaterial({
            color: "#020202",
            roughness: 0.12,
            metalness: 0,
            clearcoat: 0.4,
            clearcoatRoughness: 0.1,
            reflectivity: 0.15,
            envMapIntensity: 0.25,
        });
        const pad = new THREE.MeshPhysicalMaterial({
            color: "#9c9da0",
            metalness: 0.85,
            roughness: 0.26,
            clearcoat: 0.7,
            clearcoatRoughness: 0.15,
        });
        const grille = new THREE.MeshStandardMaterial({
            color: "#050505",
            roughness: 0.9,
            alphaMap: perforated([14, 2]),
            transparent: true,
        });
        const hinge = new THREE.MeshPhysicalMaterial({ color: "#2a2a2b", metalness: 1, roughness: 0.3 });
        const lens = new THREE.MeshStandardMaterial({ color: "#000", roughness: 0.2 });
        return { shell, well, keycap, glass, pad, grille, hinge, lens };
    }, []);
}

/** Key legends, drawn once onto a transparent texture laid over the keycaps. */
const LEGENDS: string[][] = [
    ["esc", "F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8", "F9", "F10", "F11", "F12", ""],
    ["`", "1", "2", "3", "4", "5", "6", "7", "8", "9", "0", "-", "=", "delete"],
    ["tab", "Q", "W", "E", "R", "T", "Y", "U", "I", "O", "P", "[", "]", "\\"],
    ["caps lock", "A", "S", "D", "F", "G", "H", "J", "K", "L", ";", "'", "return"],
    ["shift", "Z", "X", "C", "V", "B", "N", "M", ",", ".", "/", "shift"],
    ["fn", "control", "option", "command", "", "command", "option", "◀", "▲▼", "▶"],
];

function Legends() {
    const { tex, w, d } = useMemo(() => {
        const minX = Math.min(...KEYS.keys.map((k) => k.x - k.w / 2));
        const maxX = Math.max(...KEYS.keys.map((k) => k.x + k.w / 2));
        const w = maxX - minX,
            d = KEYS.depth;
        const px = 2048 / w;
        const c = document.createElement("canvas");
        c.width = 2048;
        c.height = Math.ceil(d * px);
        const g = c.getContext("2d")!;
        g.fillStyle = "#c9c9c9";
        g.textAlign = "center";
        g.textBaseline = "middle";
        let n = 0;
        LEGENDS.forEach((row) =>
            row.forEach((label) => {
                const k = KEYS.keys[n++];
                if (!label || !k) return;
                const long = label.length > 2;
                g.font = `500 ${Math.round(px * (long ? 0.028 : 0.05))}px ui-sans-serif, system-ui, sans-serif`;
                g.fillText(label, (k.x - minX) * px, (k.z + d / 2) * px);
            })
        );
        const tex = new THREE.CanvasTexture(c);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 8;
        return { tex, w, d };
    }, []);
    return (
        <mesh rotation-x={-Math.PI / 2} position={[0, BASE_H + 0.004 + 0.0092, KB_Z]} renderOrder={2}>
            <planeGeometry args={[w, d]} />
            <meshBasicMaterial map={tex} transparent opacity={0.75} depthWrite={false} toneMapped={false} />
        </mesh>
    );
}

function Keyboard({ material }: { material: THREE.Material }) {
    const ref = useRef<THREE.InstancedMesh>(null);
    const geo = useMemo(() => new RoundedBoxGeometry(1, 0.018, 1, 2, 0.006), []);
    useLayoutEffect(() => {
        const m = ref.current;
        if (!m) return;
        const o = new THREE.Object3D();
        KEYS.keys.forEach((k, i) => {
            o.position.set(k.x, BASE_H + 0.004, KB_Z + k.z);
            o.scale.set(k.w, 1, k.d);
            o.updateMatrix();
            m.setMatrixAt(i, o.matrix);
        });
        m.instanceMatrix.needsUpdate = true;
        m.computeBoundingSphere();
    }, [geo, material]);
    return <instancedMesh ref={ref} args={[geo, material, KEYS.keys.length]} castShadow receiveShadow />;
}

/* ---------- scene ---------- */

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const CORNERS = [
    new THREE.Vector3(-ACTIVE_W / 2, ACTIVE_Y + ACTIVE_H / 2, 0.0035), // top-left
    new THREE.Vector3(ACTIVE_W / 2, ACTIVE_Y + ACTIVE_H / 2, 0.0035), // top-right
    new THREE.Vector3(ACTIVE_W / 2, ACTIVE_Y - ACTIVE_H / 2, 0.0035), // bottom-right
    new THREE.Vector3(-ACTIVE_W / 2, ACTIVE_Y - ACTIVE_H / 2, 0.0035), // bottom-left
];

/** CSS matrix3d mapping the rectangle (0,0)-(w,h) onto the quad p (tl, tr, br, bl), in px. */
function homography(w: number, h: number, p: number[][]) {
    const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = p;
    const dx1 = x1 - x2,
        dx2 = x3 - x2,
        dx3 = x0 - x1 + x2 - x3;
    const dy1 = y1 - y2,
        dy2 = y3 - y2,
        dy3 = y0 - y1 + y2 - y3;
    const den = dx1 * dy2 - dx2 * dy1 || 1e-9;
    const g = (dx3 * dy2 - dx2 * dy3) / den;
    const k = (dx1 * dy3 - dx3 * dy1) / den;
    const a = (x1 - x0 + g * x1) / w,
        b = (x3 - x0 + k * x3) / h;
    const d = (y1 - y0 + g * y1) / w,
        e = (y3 - y0 + k * y3) / h;
    const gg = g / w,
        kk = k / h;
    return `matrix3d(${a},${d},0,${gg},${b},${e},0,${kk},0,0,1,0,${x0},${y0},0,1)`;
}

function Laptop() {
    const m = useMaterials();
    const lid = useRef<THREE.Group>(null);
    const face = useRef<THREE.Group>(null);
    const { camera, size } = useThree();
    const smooth = useRef<number | null>(null);
    const tmp = useMemo(
        () => ({ v: new THREE.Vector3(), n: new THREE.Vector3(), c: new THREE.Vector3(), q: new THREE.Quaternion() }),
        []
    );

    const geos = useMemo(
        () => ({
            base: slab(W, D, BASE_H, 0.16, 0.018),
            lid: slab(W, LID_L, LID_T, 0.16, 0.014),
            bezel: rrect(W - 0.03, LID_L - 0.03, 0.14),
            well: rrect(2.72, KEYS.depth + 0.07, 0.03),
            pad: slab(1.3, 0.74, 0.006, 0.05, 0.002),
            grille: rrect(0.12, KEYS.depth + 0.02, 0.02),
            scoop: rrect(0.5, 0.05, 0.025),
        }),
        []
    );

    // Fit the laptop in view whatever the canvas aspect.
    const aspect = size.width / Math.max(1, size.height);
    const fit = Math.max(0.92, 1.4 / aspect); // narrow canvases pull the camera back

    useFrame((_, dt) => {
        const target = laptopBus.still ? 1 : laptopBus.progress;
        smooth.current = smooth.current === null ? target : THREE.MathUtils.damp(smooth.current, target, 7, dt);
        const p = ease(THREE.MathUtils.clamp(smooth.current, 0, 1));
        const angle = THREE.MathUtils.lerp(OPEN_FROM, OPEN_TO, p);
        if (lid.current) lid.current.rotation.x = Math.PI / 2 - angle; // the lid swings on the hinge axis

        // Camera: elevated three-quarter-high view → nearly front-facing.
        const cy = THREE.MathUtils.lerp(5.2, 2.15, p) * fit;
        const cz = THREE.MathUtils.lerp(6.2, 7.7, p) * fit;
        camera.position.set(0, cy, cz);
        camera.lookAt(0, THREE.MathUtils.lerp(0.2, 0.82, p), THREE.MathUtils.lerp(0.1, -0.25, p));

        // Project the display's active area and map the DOM onto it.
        const el = laptopBus.screen;
        const f = face.current;
        if (!el || !f) return;
        f.updateWorldMatrix(true, false);
        tmp.n.set(0, 0, 1).applyQuaternion(f.getWorldQuaternion(tmp.q));
        tmp.c.set(0, ACTIVE_Y, 0).applyMatrix4(f.matrixWorld);
        const facing = tmp.n.dot(tmp.v.copy(camera.position).sub(tmp.c).normalize());
        const deg = THREE.MathUtils.radToDeg(angle);
        const opacity = THREE.MathUtils.smoothstep(deg, 62, 96) * THREE.MathUtils.smoothstep(facing, 0.08, 0.3);
        if (opacity <= 0.001) {
            el.style.opacity = "0";
            el.style.visibility = "hidden";
            return;
        }
        const pts = CORNERS.map((c) => {
            tmp.v.copy(c).applyMatrix4(f.matrixWorld).project(camera);
            return [((tmp.v.x + 1) / 2) * size.width, ((1 - tmp.v.y) / 2) * size.height];
        });
        el.style.visibility = "visible";
        el.style.opacity = opacity.toFixed(3);
        el.style.transform = homography(SCREEN_PX.w * SCREEN_SCALE, SCREEN_PX.h * SCREEN_SCALE, pts);
    });

    return (
        <group>
            {/* Base */}
            <mesh
                geometry={geos.base}
                material={m.shell}
                rotation-x={-Math.PI / 2}
                position={[0, BASE_H / 2, 0]}
                castShadow
                receiveShadow
            />
            <mesh
                geometry={geos.well}
                material={m.well}
                rotation-x={-Math.PI / 2}
                position={[0, BASE_H + 0.0008, KB_Z]}
                receiveShadow
            />
            <Keyboard material={m.keycap} />
            <Legends />
            {[-1, 1].map((side) => (
                <mesh
                    key={side}
                    geometry={geos.grille}
                    material={m.grille}
                    rotation-x={-Math.PI / 2}
                    position={[side * 1.45, BASE_H + 0.001, KB_Z]}
                />
            ))}
            <mesh
                geometry={geos.pad}
                material={m.pad}
                rotation-x={-Math.PI / 2}
                position={[0, BASE_H + 0.0015, D / 2 - 0.12 - 0.37]}
                receiveShadow
            />
            <mesh geometry={geos.scoop} material={m.hinge} position={[0, BASE_H - 0.03, D / 2 + 0.0005]} />
            {/* Hinge barrel */}
            <mesh
                material={m.hinge}
                rotation-z={Math.PI / 2}
                position={[0, BASE_H + 0.012, HINGE_Z - 0.035]}
                castShadow
            >
                <cylinderGeometry args={[0.032, 0.032, W - 0.9, 32]} />
            </mesh>

            {/* Lid: pivots on the hinge axis. Local +y runs up the lid, +z is the display side. */}
            <group ref={lid} position={[0, BASE_H + 0.012, HINGE_Z - 0.035]}>
                <group position={[0, 0.0, -0.005]}>
                    <mesh
                        geometry={geos.lid}
                        material={m.shell}
                        position={[0, LID_L / 2, -LID_T / 2]}
                        castShadow
                        receiveShadow
                    />
                    <group ref={face}>
                        {/* Black glass with thin bezels; the active area is where the DOM is mapped. */}
                        <mesh geometry={geos.bezel} material={m.glass} position={[0, LID_L / 2, 0.0012]} />
                        <mesh material={m.lens} position={[0, LID_L - BEZEL_TOP / 2, 0.002]}>
                            <circleGeometry args={[0.011, 20]} />
                        </mesh>
                    </group>
                </group>
            </group>
        </group>
    );
}

/** Dark seamless backdrop with a soft glow behind the laptop (as in a product studio). */
function Backdrop() {
    const tex = useMemo(() => {
        const c = document.createElement("canvas");
        c.width = c.height = 512;
        const g = c.getContext("2d")!;
        const r = g.createRadialGradient(256, 210, 10, 256, 210, 300);
        r.addColorStop(0, "#2c2c2c");
        r.addColorStop(0.6, "#161616");
        r.addColorStop(1, "#0c0c0c");
        g.fillStyle = r;
        g.fillRect(0, 0, 512, 512);
        // Fade the lower edge into the fogged floor colour so there is no horizon line.
        const f = g.createLinearGradient(0, 190, 0, 325);
        f.addColorStop(0, "rgba(12,12,12,0)");
        f.addColorStop(1, "rgba(12,12,12,1)");
        g.fillStyle = f;
        g.fillRect(0, 0, 512, 512);
        const t = new THREE.CanvasTexture(c);
        t.colorSpace = THREE.SRGBColorSpace;
        return t;
    }, []);
    return (
        <mesh position={[0, 4, -12]}>
            <planeGeometry args={[46, 26]} />
            <meshBasicMaterial map={tex} toneMapped={false} fog={false} />
        </mesh>
    );
}

/** Soft pool of light on the floor around the laptop (a falloff decal, no hotspot). */
function FloorGlow() {
    const tex = useMemo(() => {
        const c = document.createElement("canvas");
        c.width = c.height = 256;
        const g = c.getContext("2d")!;
        const r = g.createRadialGradient(128, 128, 0, 128, 128, 128);
        r.addColorStop(0, "rgba(255,255,255,0.16)");
        r.addColorStop(0.5, "rgba(255,255,255,0.06)");
        r.addColorStop(1, "rgba(255,255,255,0)");
        g.fillStyle = r;
        g.fillRect(0, 0, 256, 256);
        return new THREE.CanvasTexture(c);
    }, []);
    return (
        <mesh rotation-x={-Math.PI / 2} position={[0, 0.0015, 0.4]} renderOrder={1}>
            <planeGeometry args={[11, 6.5]} />
            <meshBasicMaterial map={tex} transparent depthWrite={false} toneMapped={false} fog={false} />
        </mesh>
    );
}

export default function LaptopScene() {
    const floorRough = useMemo(() => mottled([6, 6], 120, 50, 13), []);
    // The floor gets its own (black) environment so the studio softboxes do not wash it grey;
    // it is lit by the key light and shows blurred mirror reflections of the laptop only.
    const noEnv = useMemo(() => {
        const t = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
        t.mapping = THREE.EquirectangularReflectionMapping;
        t.needsUpdate = true;
        return t;
    }, []);
    return (
        <>
            <PerspectiveCamera makeDefault fov={30} near={0.2} far={60} position={[0, 4.6, 5.6]} />
            <color attach="background" args={[BG]} />
            <fog attach="fog" args={[BG, 9, 21]} />
            <Environment resolution={256} frames={1}>
                <color attach="background" args={["#3a3a3a"]} />
                <Lightformer
                    form="rect"
                    intensity={2.8}
                    position={[0, 8, 7]}
                    rotation-x={Math.PI / 2.6}
                    scale={[14, 6, 1]}
                />
                <Lightformer form="rect" intensity={0.8} position={[0, 4, -8]} scale={[14, 5, 1]} />
                <Lightformer form="rect" intensity={1.1} position={[0, -0.6, -9]} scale={[18, 3.5, 1]} />
                <Lightformer
                    form="rect"
                    intensity={5}
                    position={[0, 7, 1]}
                    rotation-x={Math.PI / 2}
                    scale={[12, 4, 1]}
                />
                <Lightformer
                    form="rect"
                    intensity={3.2}
                    position={[-7, 3, 3]}
                    rotation-y={Math.PI / 2}
                    scale={[3, 8, 1]}
                />
                <Lightformer
                    form="rect"
                    intensity={2.6}
                    position={[7, 3, 2]}
                    rotation-y={-Math.PI / 2}
                    scale={[3, 7, 1]}
                />
                <Lightformer form="rect" intensity={2.2} position={[0, 2, 9]} scale={[14, 2.5, 1]} />
                <Lightformer form="rect" intensity={1.4} position={[0, 0.4, 7]} scale={[10, 0.6, 1]} />
            </Environment>
            <ambientLight intensity={0.15} />
            <directionalLight
                position={[2, 9, 5]}
                intensity={1.6}
                castShadow
                shadow-mapSize={[2048, 2048]}
                shadow-bias={-0.0003}
                shadow-camera-left={-3}
                shadow-camera-right={3}
                shadow-camera-top={3}
                shadow-camera-bottom={-3}
            />
            <Laptop />
            <Backdrop />
            <FloorGlow />
            <mesh rotation-x={-Math.PI / 2} position={[0, -0.001, 0]} receiveShadow>
                <planeGeometry args={[60, 60]} />
                <MeshReflectorMaterial
                    blur={[300, 90]}
                    resolution={1024}
                    mixBlur={1}
                    mixStrength={2.6}
                    mirror={0.55}
                    depthScale={1}
                    minDepthThreshold={0.4}
                    maxDepthThreshold={1.4}
                    color="#1c1c1c"
                    metalness={0.3}
                    roughness={0.6}
                    roughnessMap={floorRough}
                    envMap={noEnv}
                />
            </mesh>
            <ContactShadows position={[0, 0.002, 0]} opacity={0.9} scale={8} blur={2.2} far={1.5} resolution={1024} />
        </>
    );
}
