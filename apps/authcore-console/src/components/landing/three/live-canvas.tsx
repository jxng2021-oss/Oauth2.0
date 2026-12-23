"use client";

// The WebGL canvas itself. Loaded on demand by SceneHost; each scene is its own chunk.

import { Canvas, useFrame } from "@react-three/fiber";
import { lazy, Suspense, useEffect, useRef, type ComponentType } from "react";
import * as THREE from "three";

const SCENES = {
    ring: lazy(() => import("./ring-scene")),
    relief: lazy(() => import("./relief-scene")),
    laptop: lazy(() => import("./laptop-scene")),
    facade: lazy(() => import("./facade-scene")),
} satisfies Record<string, ComponentType>;

export type SceneName = keyof typeof SCENES;

// @react-three/fiber (9.8.2, latest) still creates a THREE.Clock for every canvas, which three
// r183+ reports as deprecated. Nothing in our code uses Clock, so drop just that one notice and
// pass every other three.js message through unchanged.
THREE.setConsoleFunction((level, message, ...params) => {
    if (typeof message === "string" && message.startsWith("THREE.Clock:")) return;
    const log = console[level as "log" | "warn" | "error"] ?? console.log;
    log(message, ...params);
});

/** Fires onReady once the scene has actually rendered a couple of frames. */
function Ready({ onReady }: { onReady: () => void }) {
    const frames = useRef(0);
    const done = useRef(false);
    useFrame((state) => {
        if (done.current) return;
        frames.current += 1;
        if (frames.current > 3) {
            done.current = true;
            onReady();
        } else {
            state.invalidate(); // also drives the first frames in "demand" (still) mode
        }
    });
    return null;
}

export default function LiveCanvas({
    scene,
    active,
    still,
    onReady,
    className,
}: {
    scene: SceneName;
    active: boolean;
    still: boolean;
    onReady: () => void;
    className?: string;
}) {
    const Scene = SCENES[scene];
    const capture = typeof window !== "undefined" && window.location.search.includes("lp-capture");
    // Keep a few frames running after a still render so Ready and transmission settle.
    const frameloop = capture ? "always" : still ? "demand" : active ? "always" : "never";

    useEffect(() => {
        if (capture) document.documentElement.dataset.lpCapture = "";
    }, [capture]);

    return (
        <Canvas
            className={className}
            frameloop={frameloop}
            dpr={capture ? 1.5 : scene === "facade" ? [1, 1.5] : [1, 1.75]}
            // PCF: three removed PCFSoftShadowMap, which fiber's boolean `shadows` still requests.
            shadows="percentage"
            gl={{
                antialias: true,
                powerPreference: "high-performance",
                // Keep the last frame: the theme switch (View Transitions) snapshots the page, and a
                // canvas whose buffer was already cleared can be captured blank for a frame (flash).
                preserveDrawingBuffer: true,
                // The light relief keeps true whites; the studio scenes use filmic contrast.
                toneMapping: scene === "relief" ? THREE.NeutralToneMapping : THREE.ACESFilmicToneMapping,
                toneMappingExposure: 1,
            }}
            data-scene={scene}
        >
            <Suspense fallback={null}>
                <Scene />
                <Ready onReady={onReady} />
            </Suspense>
        </Canvas>
    );
}
