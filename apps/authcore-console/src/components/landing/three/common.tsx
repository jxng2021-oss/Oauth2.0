"use client";

// Shared geometry builders and physically based materials for the landing scenes.

import { useThree, useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { RectAreaLightUniformsLib } from "three/examples/jsm/lights/RectAreaLightUniformsLib.js";
import { brushed, mottled } from "./textures";

// Area lights (softboxes, ceiling fixtures) need their LTC lookup tables registered once.
let areaReady = false;
export function ensureAreaLights() {
    if (areaReady) return;
    RectAreaLightUniformsLib.init();
    areaReady = true;
}

/** Directionally brushed metal (anisotropic GGX, grain in roughness + bump). */
export function useBrushedMetal({
    color,
    roughness = 0.32,
    anisotropy = 0.85,
    repeat = [0.25, 0.25] as [number, number],
    rotation = 0,
    bump = 0.0025,
    clearcoat = 0,
}: {
    color: string;
    roughness?: number;
    anisotropy?: number;
    repeat?: [number, number];
    rotation?: number;
    bump?: number;
    clearcoat?: number;
}) {
    const [rx, ry] = repeat;
    return useMemo(() => {
        const grain = brushed([rx, ry]);
        return new THREE.MeshPhysicalMaterial({
            color,
            metalness: 1,
            roughness,
            roughnessMap: grain,
            bumpMap: grain,
            bumpScale: bump,
            anisotropy,
            anisotropyRotation: rotation,
            clearcoat,
            clearcoatRoughness: 0.4,
            envMapIntensity: 1,
        });
    }, [color, roughness, anisotropy, rx, ry, rotation, bump, clearcoat]);
}

/** Optical glass: transmissive, low roughness, crisp edge reflections. */
export function useGlass({ tint = "#ffffff", roughness = 0.03, thickness = 0.25 } = {}) {
    return useMemo(
        () =>
            new THREE.MeshPhysicalMaterial({
                color: tint,
                metalness: 0,
                roughness,
                transmission: 1,
                thickness,
                ior: 1.5,
                clearcoat: 1,
                clearcoatRoughness: 0.02,
                attenuationColor: new THREE.Color("#f2f2f2"),
                attenuationDistance: 2.5,
                specularIntensity: 1,
                envMapIntensity: 1.2,
            }),
        [tint, roughness, thickness]
    );
}

/** Matte painted / powder-coated surface with slight mottling. */
export function useMatte(color: string, roughness = 0.75, repeat: [number, number] = [1, 1], metalness = 0) {
    const [rx, ry] = repeat;
    return useMemo(() => {
        const m = mottled([rx, ry], 170, 50);
        return new THREE.MeshStandardMaterial({ color, roughness, roughnessMap: m, metalness });
    }, [color, roughness, rx, ry, metalness]);
}

/** A flat annulus (washer) extruded to `depth`, with machined bevels. Centered on its axis. */
export function annulus(outer: number, inner: number, depth: number, bevel = 0.05) {
    const shape = new THREE.Shape();
    shape.absarc(0, 0, outer, 0, Math.PI * 2, false);
    const hole = new THREE.Path();
    hole.absarc(0, 0, inner, 0, Math.PI * 2, true);
    shape.holes.push(hole);
    const g = new THREE.ExtrudeGeometry(shape, {
        depth,
        bevelEnabled: true,
        bevelThickness: bevel,
        bevelSize: bevel,
        bevelSegments: 5,
        curveSegments: 160,
    });
    g.translate(0, 0, -depth / 2);
    g.computeVertexNormals();
    return g;
}

/** A rectangle with a rectangular or circular opening, extruded. Origin at bottom-centre, front face at z=0. */
export function framed({
    width,
    height,
    depth,
    hole,
    bevel = 0.04,
}: {
    width: number;
    height: number;
    depth: number;
    hole: { kind: "circle"; cy: number; r: number } | { kind: "rect"; w: number; h: number; cy: number };
    bevel?: number;
}) {
    const shape = new THREE.Shape();
    shape.moveTo(-width / 2, 0);
    shape.lineTo(width / 2, 0);
    shape.lineTo(width / 2, height);
    shape.lineTo(-width / 2, height);
    shape.lineTo(-width / 2, 0);
    const p = new THREE.Path();
    if (hole.kind === "circle") {
        p.absarc(0, hole.cy, hole.r, 0, Math.PI * 2, true);
    } else {
        const { w, h, cy } = hole;
        p.moveTo(-w / 2, cy - h / 2);
        p.lineTo(-w / 2, cy + h / 2);
        p.lineTo(w / 2, cy + h / 2);
        p.lineTo(w / 2, cy - h / 2);
        p.lineTo(-w / 2, cy - h / 2);
    }
    shape.holes.push(p);
    const g = new THREE.ExtrudeGeometry(shape, {
        depth,
        bevelEnabled: bevel > 0,
        bevelThickness: bevel,
        bevelSize: bevel,
        bevelSegments: 3,
        curveSegments: 160,
    });
    g.translate(0, 0, -depth);
    g.computeVertexNormals();
    return g;
}

// Canvases are pointer-events: none (decorative), so parallax follows the mouse over the window.
const pointer = { x: 0, y: 0 };
let tracking = false;
function trackPointer() {
    if (tracking || typeof window === "undefined") return;
    tracking = true;
    window.addEventListener(
        "pointermove",
        (e) => {
            if (e.pointerType !== "mouse") return;
            pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
            pointer.y = -((e.clientY / window.innerHeight) * 2 - 1);
        },
        { passive: true }
    );
    document.documentElement.addEventListener("pointerleave", () => {
        pointer.x = 0;
        pointer.y = 0;
    });
}

/**
 * Slow cinematic camera: a long sinusoidal drift around a base pose, plus (fine pointers only)
 * a small eased parallax. Never bounces; returns to rest smoothly.
 */
export function useCinematicCamera({
    position,
    target,
    drift = [0.25, 0.06, 0.1],
    period = 11,
    parallax = [0.35, 0.15],
    rotateEnv = 0,
}: {
    position: [number, number, number];
    target: [number, number, number];
    drift?: [number, number, number];
    period?: number;
    parallax?: [number, number];
    rotateEnv?: number;
}) {
    const { camera, scene } = useThree();
    const [tx, ty, tz] = target;
    const look = useMemo(() => new THREE.Vector3(tx, ty, tz), [tx, ty, tz]);
    const p = useRef({ x: 0, y: 0 });
    const fine = useMemo(() => {
        const ok = typeof window !== "undefined" && window.matchMedia("(pointer: fine)").matches;
        if (ok) trackPointer();
        return ok;
    }, []);

    useFrame((state) => {
        const t = state.clock.elapsedTime;
        const w = (t / period) * Math.PI * 2;
        const px = fine ? pointer.x : 0;
        const py = fine ? pointer.y : 0;
        p.current.x += (px - p.current.x) * 0.04;
        p.current.y += (py - p.current.y) * 0.04;
        camera.position.set(
            position[0] + Math.sin(w) * drift[0] + p.current.x * parallax[0],
            position[1] + Math.sin(w * 0.7) * drift[1] + p.current.y * parallax[1],
            position[2] + Math.cos(w * 0.5) * drift[2]
        );
        camera.lookAt(look);
        // Rotating the environment (not the objects) makes reflections glide across the metal.
        if (rotateEnv) scene.environmentRotation.set(0, Math.sin(w * 0.6) * rotateEnv, 0);
    });
}
