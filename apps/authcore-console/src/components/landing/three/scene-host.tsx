"use client";

// Hosts one decorative WebGL scene.
//
// - Three.js and the scene code load only when the host comes within ~one viewport.
// - The render loop runs only while the host is on screen and the tab is visible.
// - Mobile / coarse pointers / reduced motion get a still image rendered from the same scene
//   (public/landing/posters), so there is no WebGL cost and no motion there.
// - The poster also sits underneath the live canvas as the loading state, so nothing shifts.
// - ?lp-capture forces the live scene (used to render the posters).

import dynamic from "next/dynamic";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { SceneName } from "./live-canvas";
import s from "./three.module.css";

const LiveCanvas = dynamic(() => import("./live-canvas"), { ssr: false });

const STILL_QUERY = "(max-width: 767px), (pointer: coarse), (prefers-reduced-motion: reduce)";
const subscribeStill = (cb: () => void) => {
    const mq = window.matchMedia(STILL_QUERY);
    mq.addEventListener("change", cb);
    return () => mq.removeEventListener("change", cb);
};
const getStill = () => window.matchMedia(STILL_QUERY).matches && !window.location.search.includes("lp-capture");
const getStillServer = () => true;

export default function SceneHost({
    scene,
    poster,
    priority = false,
    className = "",
}: {
    scene: SceneName;
    /** Still frame of this scene, e.g. "/landing/posters/hero.webp". */
    poster?: string;
    /** Load immediately (above the fold). */
    priority?: boolean;
    className?: string;
}) {
    const ref = useRef<HTMLDivElement>(null);
    const still = useSyncExternalStore(subscribeStill, getStill, getStillServer);
    const [near, setNear] = useState(false);
    const [onScreen, setOnScreen] = useState(false);
    const [tabVisible, setTabVisible] = useState(true);
    const [ready, setReady] = useState(false);

    useEffect(() => {
        const el = ref.current;
        if (!el) return;
        const nearIo = new IntersectionObserver(
            ([e]) => {
                if (e.isIntersecting) {
                    setNear(true);
                    nearIo.disconnect();
                }
            },
            { rootMargin: "100% 0px" }
        );
        const seenIo = new IntersectionObserver(([e]) => setOnScreen(e.isIntersecting), { rootMargin: "10% 0px" });
        nearIo.observe(el);
        seenIo.observe(el);
        const onVis = () => setTabVisible(!document.hidden);
        document.addEventListener("visibilitychange", onVis);
        return () => {
            nearIo.disconnect();
            seenIo.disconnect();
            document.removeEventListener("visibilitychange", onVis);
        };
    }, []);

    // A still-mode visitor without a poster still gets one rendered frame of the real scene.
    const live = !still || !poster;

    return (
        <div ref={ref} className={`${s.host} ${className}`} data-scene-host={scene} aria-hidden>
            {poster && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                    src={poster}
                    alt=""
                    className={s.poster}
                    decoding="async"
                    loading={priority ? "eager" : "lazy"}
                    fetchPriority={priority ? "high" : "auto"}
                    draggable={false}
                />
            )}
            {live && (near || priority) && (
                <LiveCanvas
                    scene={scene}
                    active={onScreen && tabVisible}
                    still={still}
                    onReady={() => setReady(true)}
                    className={`${s.canvas} ${ready ? s.canvasReady : ""}`}
                />
            )}
        </div>
    );
}
