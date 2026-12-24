"use client";

// Marketing-site theme ("light" | "dark") and the "Branching Liquid Veins" switch.
//
// The theme lives on <html data-lp-theme>, set before first paint by the marketing layout from
// localStorage["authcore-theme"] (the console's own key, so the choice is shared). Switching only
// flips that attribute: nothing remounts, so scroll position, walkthrough step, code tab,
// terminal progress and the laptop's lid all survive.
//
// The transition uses the View Transition API: the browser keeps a snapshot of the old theme
// (::view-transition-old) under the live new theme (::view-transition-new). The new layer is
// masked by an animated SVG <mask>: procedurally generated, noise-bent spline branches that grow
// from the toggle, sprout secondary branches, thicken and merge. Their union is made liquid by a
// blur + alpha-threshold filter, which is a metaball / smooth-SDF union with anti-aliased edges.
// (A WebGL canvas cannot feed a CSS mask without encoding an image every frame, so the mask is
// vector geometry composited by the browser.) The animation loop exists only during a switch and
// every temporary node is removed when it ends.

export type LpTheme = "light" | "dark";

const KEY = "authcore-theme";
const DURATION = 1700;
const listeners = new Set<() => void>();

export function getTheme(): LpTheme {
    if (typeof document === "undefined") return "light";
    return document.documentElement.dataset.lpTheme === "dark" ? "dark" : "light";
}

export function subscribeTheme(cb: () => void) {
    listeners.add(cb);
    return () => {
        listeners.delete(cb);
    };
}

function apply(t: LpTheme) {
    const d = document.documentElement;
    d.dataset.lpTheme = t;
    d.setAttribute("data-theme", t); // keep the console's theme in step
    try {
        localStorage.setItem(KEY, t);
    } catch {
        /* storage unavailable: the switch still applies for this page */
    }
    listeners.forEach((f) => f());
}

/* ---------- vein geometry ---------- */

type Branch = {
    el: SVGPathElement;
    len: number;
    start: number; // ms
    grow: number; // ms to reach full length
    w0: number; // initial width
    w1: number; // width after liquid expansion
};

const SVG_NS = "http://www.w3.org/2000/svg";
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
const phase = (ms: number, a: number, b: number) => clamp01((ms - a) / (b - a));

/** Smooth path through points (Catmull-Rom converted to cubic Béziers). */
function spline(p: [number, number][]) {
    let d = `M${p[0][0].toFixed(1)} ${p[0][1].toFixed(1)}`;
    for (let i = 0; i < p.length - 1; i++) {
        const p0 = p[Math.max(0, i - 1)],
            p1 = p[i],
            p2 = p[i + 1],
            p3 = p[Math.min(p.length - 1, i + 2)];
        const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
        const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
        d += ` C${c1[0].toFixed(1)} ${c1[1].toFixed(1)} ${c2[0].toFixed(1)} ${c2[1].toFixed(1)} ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
    }
    return d;
}

/** A gently curving channel: heading drifts with low-frequency noise (sum of slow sines). */
function channel(x: number, y: number, angle: number, length: number, rnd: () => number, steps = 9) {
    const pts: [number, number][] = [[x, y]];
    const f1 = 0.6 + rnd() * 0.8,
        f2 = 1.4 + rnd() * 1.2,
        ph1 = rnd() * 6.28,
        ph2 = rnd() * 6.28;
    const bend = (rnd() - 0.5) * 0.9; // overall curvature
    const seg = length / steps;
    let a = angle;
    for (let i = 1; i <= steps; i++) {
        const u = i / steps;
        a = angle + bend * u + 0.32 * Math.sin(u * f1 * 6.28 + ph1) + 0.14 * Math.sin(u * f2 * 6.28 + ph2);
        x += Math.cos(a) * seg;
        y += Math.sin(a) * seg;
        pts.push([x, y]);
    }
    return pts;
}

function buildVeins(ox: number, oy: number, w: number, h: number) {
    // nosemgrep: ajinabraham.njsscan.crypto.crypto_node.node_insecure_random_generator -- seeds a decorative animation, not used for security
    let seed = (Math.random() * 2 ** 31) | 0;
    const rnd = () => {
        seed = (seed + 0x6d2b79f5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const R = Math.max(Math.hypot(ox, oy), Math.hypot(w - ox, oy), Math.hypot(ox, h - oy), Math.hypot(w - ox, h - oy));
    const unit = Math.min(w, h) / 900; // scale widths with the viewport

    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("width", "0");
    svg.setAttribute("height", "0");
    svg.style.cssText = "position:fixed;left:0;top:0;width:0;height:0;pointer-events:none";
    svg.innerHTML = `
        <defs>
            <filter id="lp-veins-goo" filterUnits="userSpaceOnUse" x="-60" y="-60" width="${w + 120}" height="${h + 120}" color-interpolation-filters="sRGB">
                <feGaussianBlur in="SourceGraphic" stdDeviation="12" result="b" />
                <feColorMatrix in="b" type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 22 -9" />
            </filter>
            <mask id="lp-veins-mask" maskUnits="userSpaceOnUse" x="0" y="0" width="${w}" height="${h}">
                <rect x="0" y="0" width="${w}" height="${h}" fill="#000" />
                <g filter="url(#lp-veins-goo)" fill="none" stroke="#fff" stroke-linecap="round" stroke-linejoin="round">
                    <circle cx="${ox}" cy="${oy}" r="0" fill="#fff" stroke="none" />
                </g>
                <rect class="lp-veins-final" x="0" y="0" width="${w}" height="${h}" fill="#fff" opacity="0" />
            </mask>
        </defs>`;
    document.body.appendChild(svg);

    const group = svg.querySelector("g")!;
    const blur = svg.querySelector("feGaussianBlur")!;
    const core = svg.querySelector("circle")!;
    const final = svg.querySelector<SVGRectElement>(".lp-veins-final")!;
    const branches: Branch[] = [];

    const add = (pts: [number, number][], start: number, grow: number, w0: number, w1: number) => {
        const el = document.createElementNS(SVG_NS, "path");
        el.setAttribute("d", spline(pts));
        group.appendChild(el);
        const len = el.getTotalLength();
        el.setAttribute("stroke-dasharray", `${len} ${len + 10}`);
        el.setAttribute("stroke-dashoffset", `${len}`);
        el.setAttribute("stroke-width", "0");
        branches.push({ el, len, start, grow, w0, w1 });
        return el;
    };

    // Primary channels: 5–8, fanned toward the page from the toggle, each at its own pace.
    const n = 5 + Math.floor(rnd() * 4);
    const toward = Math.atan2(h / 2 - oy, w / 2 - ox);
    for (let i = 0; i < n; i++) {
        const a = toward + (n === 1 ? 0 : -1.35 + (2.7 * i) / (n - 1)) + (rnd() - 0.5) * 0.3;
        const len = R * (0.75 + rnd() * 0.45);
        const start = 170 + rnd() * 110;
        const grow = 380 + rnd() * 260; // reach full length between ~550 and ~900 ms
        const pts = channel(ox, oy, a, len, rnd);
        const prim = add(pts, start, grow, (11 + rnd() * 5) * unit, (150 + rnd() * 70) * unit);
        const primLen = branches[branches.length - 1].len;

        // Secondary channels sprout from along the primary once its tip has passed them.
        const kids = 2 + Math.floor(rnd() * 2);
        for (let k = 0; k < kids; k++) {
            const s = 0.22 + rnd() * 0.55;
            const p = prim.getPointAtLength(primLen * s);
            const q = prim.getPointAtLength(Math.min(primLen, primLen * s + 2));
            const tangent = Math.atan2(q.y - p.y, q.x - p.x);
            const side = rnd() < 0.5 ? -1 : 1;
            const ka = tangent + side * (0.45 + rnd() * 0.5);
            add(
                channel(p.x, p.y, ka, R * (0.18 + rnd() * 0.28), rnd, 6),
                start + grow * s + 40,
                260 + rnd() * 200,
                (7 + rnd() * 3) * unit,
                (90 + rnd() * 60) * unit
            );
        }
    }

    return {
        /** Draw the mask for time ms since the transition started. */
        frame(ms: number) {
            // Phase 1 (0–200): a small liquid core emerges; it keeps swelling afterwards.
            const r =
                42 * unit * easeOut(phase(ms, 0, 200)) +
                R * 0.32 * easeInOut(phase(ms, 300, 1200)) +
                R * 0.85 * easeInOut(phase(ms, 1150, 1600));
            core.setAttribute("r", r.toFixed(1));
            // Phases 2–4: branches grow along their paths, then thicken until they merge.
            const thicken = easeInOut(phase(ms, 600, 1250));
            const settle = easeInOut(phase(ms, 1150, 1600));
            for (const b of branches) {
                const g = easeOut(clamp01((ms - b.start) / b.grow));
                b.el.setAttribute("stroke-dashoffset", (b.len * (1 - g)).toFixed(1));
                const width = g <= 0 ? 0 : b.w0 + (b.w1 - b.w0) * thicken + b.w1 * 2.2 * settle;
                b.el.setAttribute("stroke-width", width.toFixed(1));
            }
            // Liquid softness: tight while channels grow (thin strokes survive the threshold), wider
            // while they merge, relaxing again as the liquid settles and the last gaps close.
            const soft = 3.5 + 8 * easeInOut(phase(ms, 550, 1050)) - 6 * settle;
            blur.setAttribute("stdDeviation", (soft * Math.max(0.75, unit)).toFixed(2));
            final.setAttribute("opacity", easeInOut(phase(ms, 1450, DURATION)).toFixed(3));
        },
        destroy() {
            svg.remove();
        },
    };
}

/* ---------- the switch ---------- */

type VT = { ready: Promise<void>; finished: Promise<void>; skipTransition: () => void };
let current: { vt: VT; stop: () => void } | null = null;

export function toggleTheme(origin?: { x: number; y: number }) {
    const next: LpTheme = getTheme() === "dark" ? "light" : "dark";
    const d = document.documentElement;
    const start = (document as Document & { startViewTransition?: (cb: () => void) => VT }).startViewTransition?.bind(
        document
    );

    // A switch already running finishes instantly; the new one starts from its end state.
    if (current) {
        current.vt.skipTransition();
        current.stop();
        current = null;
    }

    if (!start) {
        // No View Transitions: a short fade on the page itself.
        d.classList.add("lp-theme-fade");
        apply(next);
        window.setTimeout(() => d.classList.remove("lp-theme-fade"), 300);
        return;
    }

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        d.classList.add("lp-vt-fade");
        const vt = start(() => apply(next));
        vt.finished.finally(() => d.classList.remove("lp-vt-fade"));
        return;
    }

    const w = window.innerWidth,
        h = window.innerHeight;
    const ox = origin?.x ?? w - 40,
        oy = origin?.y ?? 30;
    const veins = buildVeins(ox, oy, w, h);
    veins.frame(0);
    d.classList.add("lp-veins");

    let raf = 0;
    let t0 = 0;
    const tick = (now: number) => {
        if (!t0) t0 = now;
        const ms = now - t0;
        veins.frame(ms);
        if (ms < DURATION) raf = requestAnimationFrame(tick);
    };
    const stop = () => {
        cancelAnimationFrame(raf);
        veins.destroy();
        d.classList.remove("lp-veins");
    };

    const vt = start(() => apply(next));
    current = { vt, stop };
    vt.ready.then(() => {
        raf = requestAnimationFrame(tick);
    }, stop);
    vt.finished.finally(() => {
        if (current?.vt === vt) current = null;
        stop();
    });
}
