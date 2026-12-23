"use client";

import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { buildSeeds, buildShapes, SHAPE_COUNT } from "./shapes";

// Horizontal offset of the object per chapter (in world units), so it sits opposite the
// chapter's text column on wide screens. Hero and the final CTA are centred.
const CHAPTER_X = [0, 1.7, -1.7, 1.7, -1.7, 0];
// Gentle per-chapter tilt, so each shape is seen from its most legible angle.
const CHAPTER_TILT = [0.15, 0.42, 0.0, 0.1, 0.25, 0.3];

const vertexShader = /* glsl */ `
    attribute vec3 aS0;
    attribute vec3 aS1;
    attribute vec3 aS2;
    attribute vec3 aS3;
    attribute vec3 aS4;
    attribute vec3 aS5;
    attribute float aSeed;

    uniform float uProgress;
    uniform float uTime;
    uniform float uPixelRatio;
    uniform float uSize;

    varying float vSeed;
    varying float vDepth;
    varying float vMotion;

    vec3 shapeAt(float i) {
        if (i < 0.5) return aS0;
        if (i < 1.5) return aS1;
        if (i < 2.5) return aS2;
        if (i < 3.5) return aS3;
        if (i < 4.5) return aS4;
        return aS5;
    }

    void main() {
        float idx = floor(uProgress);
        float f = uProgress - idx;

        // Each point leaves on its own schedule, so shapes dissolve and re-form rather
        // than sliding over as one rigid block.
        float t = clamp((f - aSeed * 0.3) / 0.7, 0.0, 1.0);
        t = t * t * (3.0 - 2.0 * t);

        vec3 a = shapeAt(idx);
        vec3 b = shapeAt(min(idx + 1.0, ${SHAPE_COUNT - 1}.0));
        vec3 p = mix(a, b, t);

        // Outward bulge mid-transition — the cloud exhales between forms.
        float mid = sin(t * 3.14159265);
        p += normalize(p + vec3(0.0001)) * mid * (0.2 + aSeed * 0.55);

        // Idle drift.
        p += 0.025 * vec3(
            sin(uTime * 0.6 + aSeed * 40.0),
            cos(uTime * 0.5 + aSeed * 31.0),
            sin(uTime * 0.4 + aSeed * 17.0)
        );

        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;

        float size = uSize * (0.55 + aSeed * 0.9) * (1.0 + mid * 0.6);
        gl_PointSize = size * uPixelRatio / -mv.z;

        vSeed = aSeed;
        vDepth = -mv.z;
        vMotion = mid;
    }
`;

const fragmentShader = /* glsl */ `
    uniform vec3 uColor;
    uniform vec3 uAccent;
    uniform float uOpacity;

    varying float vSeed;
    varying float vDepth;
    varying float vMotion;

    void main() {
        vec2 c = gl_PointCoord - 0.5;
        float d = length(c);
        if (d > 0.5) discard;

        float alpha = smoothstep(0.5, 0.0, d);
        alpha *= alpha;

        // ~3% of points carry the accent; more of them light up while in motion.
        float accent = step(0.97 - vMotion * 0.08, vSeed);
        vec3 col = mix(uColor, uAccent, accent);

        // Depth fade — far points recede into the dark.
        float fog = clamp(1.0 - (vDepth - 5.0) / 6.0, 0.18, 1.0);

        gl_FragColor = vec4(col, alpha * uOpacity * fog);
    }
`;

type FieldProps = {
    progressRef: RefObject<number>;
    pointerRef: RefObject<{ x: number; y: number }>;
    count: number;
    reducedMotion: boolean;
};

function Field({ progressRef, pointerRef, count, reducedMotion }: FieldProps) {

    const group = useRef<THREE.Group>(null);
    const material = useRef<THREE.ShaderMaterial>(null);
    const smooth = useRef({ progress: 0, px: 0, py: 0 });
    const { size, gl } = useThree();

    const geometry = useMemo(() => {
        const shapes = buildShapes(count);
        const geo = new THREE.BufferGeometry();
        geo.setAttribute("position", new THREE.BufferAttribute(shapes[0].slice(), 3));
        shapes.forEach((s, i) => geo.setAttribute(`aS${i}`, new THREE.BufferAttribute(s, 3)));
        geo.setAttribute("aSeed", new THREE.BufferAttribute(buildSeeds(count), 1));
        // Morphing moves points far outside the initial bounds — never cull the cloud.
        geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 50);
        return geo;
    }, [count]);

    useEffect(() => () => geometry.dispose(), [geometry]);

    const uniforms = useMemo(() => ({
        uProgress: { value: 0 },
        uTime: { value: 0 },
        uPixelRatio: { value: 1 },
        uSize: { value: 38 },
        uOpacity: { value: 0.9 },
        uColor: { value: new THREE.Color("#ecebe6") },
        uAccent: { value: new THREE.Color("#c8ff5a") },
    }), []);

    useFrame((state, delta) => {
        const s = smooth.current;
        const target = Math.min(Math.max(progressRef.current ?? 0, 0), SHAPE_COUNT - 1);
        const ease = reducedMotion ? 1 : 1 - Math.pow(0.0015, delta);
        s.progress += (target - s.progress) * ease;

        const p = pointerRef.current ?? { x: 0, y: 0 };
        s.px += (p.x - s.px) * (1 - Math.pow(0.02, delta));
        s.py += (p.y - s.py) * (1 - Math.pow(0.02, delta));

        const m = material.current;
        if (m) {
            m.uniforms.uProgress.value = s.progress;
            if (!reducedMotion) m.uniforms.uTime.value = state.clock.elapsedTime;
            m.uniforms.uPixelRatio.value = gl.getPixelRatio();
            // Narrow screens: object sits behind the text, so dim it.
            m.uniforms.uOpacity.value = size.width < 900 ? 0.55 : 0.9;
        }

        const g = group.current;
        if (g) {
            const i = Math.floor(s.progress);
            const f = s.progress - i;
            const j = Math.min(i + 1, SHAPE_COUNT - 1);
            const wide = size.width >= 900;
            const x = wide ? THREE.MathUtils.lerp(CHAPTER_X[i], CHAPTER_X[j], f) : 0;
            const tilt = THREE.MathUtils.lerp(CHAPTER_TILT[i], CHAPTER_TILT[j], f);

            g.position.x = x;
            if (!reducedMotion) g.rotation.y += delta * 0.06;
            g.rotation.x = tilt + s.py * 0.18;
            g.rotation.z = -s.px * 0.08;
            g.position.y = s.py * 0.12;
        }
    });

    return (
        <group ref={group}>
            <points geometry={geometry} frustumCulled={false}>
                <shaderMaterial
                    ref={material}
                    vertexShader={vertexShader}
                    fragmentShader={fragmentShader}
                    uniforms={uniforms}
                    transparent
                    depthWrite={false}
                    blending={THREE.AdditiveBlending}
                />
            </points>
        </group>
    );
}

function hasWebGL(): boolean {
    try {
        const c = document.createElement("canvas");
        return !!(c.getContext("webgl2") || c.getContext("webgl"));
    } catch {
        return false;
    }
}

export default function ParticleField(props: Omit<FieldProps, "count" | "reducedMotion">) {

    // Only ever rendered client-side (the page imports this with ssr:false), so reading
    // window here is safe and avoids a second render.
    const [ready] = useState<null | { count: number; reducedMotion: boolean }>(() => {
        if (typeof window === "undefined" || !hasWebGL()) return null;
        return {
            count: window.innerWidth < 900 ? 5000 : 9000,
            reducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
        };
    });

    if (!ready) return null;

    return (
        <Canvas
            dpr={[1, 2]}
            camera={{ position: [0, 0, 7], fov: 45 }}
            gl={{ antialias: false, alpha: true, powerPreference: "high-performance" }}
            style={{ position: "absolute", inset: 0 }}
        >
            <Field {...props} count={ready.count} reducedMotion={ready.reducedMotion} />
        </Canvas>
    );
}
