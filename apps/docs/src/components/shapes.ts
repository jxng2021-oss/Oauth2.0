// Target point clouds for the docs home page's particle field. Every shape has exactly `count`
// points, so the shader can morph point i of one shape into point i of the next.
// One shape per chapter, in scroll order.

type Rand = () => number;

// Small deterministic PRNG so the field looks identical on every load (no hydration
// mismatch concerns either, since it only runs client-side, but stable is nicer).
function mulberry32(seed: number): Rand {
    return () => {
        seed |= 0;
        seed = (seed + 0x6d2b79f5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

const GOLDEN = Math.PI * (3 - Math.sqrt(5));

// 00 Identity — an even Fibonacci sphere with a faint inner halo.
function sphere(count: number, rand: Rand, radius = 1.6): Float32Array {
    const out = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
        const y = 1 - (i / (count - 1)) * 2;
        const r = Math.sqrt(1 - y * y);
        const theta = GOLDEN * i;
        const shell = rand() < 0.88 ? 1 : 0.55 + rand() * 0.3;
        const rr = radius * shell;
        out[i * 3] = Math.cos(theta) * r * rr;
        out[i * 3 + 1] = y * rr;
        out[i * 3 + 2] = Math.sin(theta) * r * rr;
    }
    return out;
}

// 01 Sign-in — a thin tilted ring (one door) with a few points orbiting just off it.
function ring(count: number, rand: Rand): Float32Array {
    const out = new Float32Array(count * 3);
    const R = 2.1;
    for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2 * 7 + rand() * 0.02;
        const tube = rand() < 0.92 ? 0.06 : 0.35;
        const b = rand() * Math.PI * 2;
        const rr = R + Math.cos(b) * tube * rand();
        out[i * 3] = Math.cos(a) * rr;
        out[i * 3 + 1] = Math.sin(b) * tube * rand();
        out[i * 3 + 2] = Math.sin(a) * rr;
    }
    return out;
}

// 02 Tokens — three parallel slabs (header . payload . signature), the middle one widest.
function slabs(count: number, rand: Rand): Float32Array {
    const out = new Float32Array(count * 3);
    const widths = [1.5, 2.4, 1.9];
    const xs = [-1.7, 0, 1.7];
    for (let i = 0; i < count; i++) {
        const s = i % 3;
        const w = widths[s];
        // Grid-ish but jittered, so slabs read as solid planes from a distance.
        out[i * 3] = xs[s] + (rand() - 0.5) * 0.08;
        out[i * 3 + 1] = (rand() - 0.5) * w * 1.25;
        out[i * 3 + 2] = (rand() - 0.5) * w * 0.55;
    }
    return out;
}

// 03 Tenancy — isolated clusters (workspaces), each with its own small satellites (apps).
function clusters(count: number, rand: Rand): Float32Array {
    const out = new Float32Array(count * 3);
    const centers: [number, number, number, number][] = [
        [-1.9, 0.6, 0, 0.62],
        [0.1, -0.7, 0.4, 0.78],
        [2.0, 0.5, -0.3, 0.55],
        [-0.6, 1.5, -0.8, 0.32],
        [1.2, -1.7, -0.6, 0.3],
    ];
    for (let i = 0; i < count; i++) {
        const c = centers[i % centers.length];
        const u = rand() * 2 - 1;
        const phi = rand() * Math.PI * 2;
        const r = c[3] * Math.cbrt(rand()) ** 0.35; // dense surface, sparse core
        const s = Math.sqrt(1 - u * u);
        out[i * 3] = c[0] + Math.cos(phi) * s * r;
        out[i * 3 + 1] = c[1] + u * r;
        out[i * 3 + 2] = c[2] + Math.sin(phi) * s * r;
    }
    return out;
}

// 04 Audit — a long double helix, a stream of events receding into depth.
function helix(count: number, rand: Rand): Float32Array {
    const out = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
        const t = i / count;
        const strand = i % 2 === 0 ? 0 : Math.PI;
        const a = t * Math.PI * 2 * 5 + strand;
        const r = 0.9 + (rand() - 0.5) * 0.08;
        out[i * 3] = (t - 0.5) * 6.4;
        out[i * 3 + 1] = Math.cos(a) * r;
        out[i * 3 + 2] = Math.sin(a) * r;
        // A sparse rung between strands every so often.
        if (rand() < 0.07) {
            const k = rand() * 2 - 1;
            out[i * 3 + 1] = Math.cos(a) * r * k;
            out[i * 3 + 2] = Math.sin(a) * r * k;
        }
    }
    return out;
}

// 05 Ship — the identity sphere again, but opened up into a wide, calm field.
function bloom(count: number, rand: Rand): Float32Array {
    const out = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
        const y = 1 - (i / (count - 1)) * 2;
        const r = Math.sqrt(1 - y * y);
        const theta = GOLDEN * i;
        const rr = 2.6 + rand() * 1.6;
        out[i * 3] = Math.cos(theta) * r * rr;
        out[i * 3 + 1] = y * rr * 0.6;
        out[i * 3 + 2] = Math.sin(theta) * r * rr;
    }
    return out;
}

export const SHAPE_COUNT = 6;

export function buildShapes(count: number): Float32Array[] {
    const rand = mulberry32(7);
    return [
        sphere(count, rand),
        ring(count, rand),
        slabs(count, rand),
        clusters(count, rand),
        helix(count, rand),
        bloom(count, rand),
    ];
}

// Per-point random seeds (size variance, accent selection, transition jitter).
export function buildSeeds(count: number): Float32Array {
    const rand = mulberry32(42);
    const out = new Float32Array(count);
    for (let i = 0; i < count; i++) out[i] = rand();
    return out;
}
