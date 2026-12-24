// Procedural PBR textures, generated once on the client and cached. No downloaded assets:
// brushed-metal grain (roughness + bump), polished-concrete variation, and the perforated
// steel used on server cabinet doors. All monochrome.

import * as THREE from "three";

const cache = new Map<string, THREE.Texture>();

function canvas(w: number, h: number) {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    return [c, c.getContext("2d")!] as const;
}

// Deterministic PRNG so every visit renders the same grain.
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

function finish(key: string, c: HTMLCanvasElement, repeat: [number, number], color = false) {
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat[0], repeat[1]);
    t.anisotropy = 8;
    t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.needsUpdate = true;
    cache.set(key, t);
    return t;
}

/** Long horizontal grain, like directionally brushed steel. Used as roughness and bump map. */
export function brushed(repeat: [number, number] = [1, 1], base = 150, spread = 60) {
    const key = `brushed:${repeat}:${base}:${spread}`;
    const hit = cache.get(key);
    if (hit) return hit;
    const [c, g] = canvas(1024, 1024);
    const r = rng(11);
    g.fillStyle = `rgb(${base},${base},${base})`;
    g.fillRect(0, 0, 1024, 1024);
    for (let i = 0; i < 9000; i++) {
        const y = r() * 1024;
        const x = r() * 1024;
        const len = 80 + r() * 700;
        const v = Math.round(base + (r() - 0.5) * spread);
        g.strokeStyle = `rgba(${v},${v},${v},${0.18 + r() * 0.35})`;
        g.lineWidth = 0.6 + r() * 1.1;
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + len, y + (r() - 0.5) * 0.8);
        g.stroke();
        if (x + len > 1024) {
            g.beginPath();
            g.moveTo(x - 1024, y);
            g.lineTo(x + len - 1024, y);
            g.stroke();
        }
    }
    return finish(key, c, repeat);
}

/** Low-frequency mottling for polished concrete / powder coat. */
export function mottled(repeat: [number, number] = [1, 1], base = 140, spread = 40, seed = 5) {
    const key = `mottled:${repeat}:${base}:${spread}:${seed}`;
    const hit = cache.get(key);
    if (hit) return hit;
    const [c, g] = canvas(512, 512);
    const r = rng(seed);
    g.fillStyle = `rgb(${base},${base},${base})`;
    g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 1400; i++) {
        const x = r() * 512,
            y = r() * 512,
            rad = 6 + r() * 60;
        const v = Math.round(base + (r() - 0.5) * spread);
        const grd = g.createRadialGradient(x, y, 0, x, y, rad);
        grd.addColorStop(0, `rgba(${v},${v},${v},0.35)`);
        grd.addColorStop(1, `rgba(${v},${v},${v},0)`);
        g.fillStyle = grd;
        g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
    for (let i = 0; i < 26000; i++) {
        const v = Math.round(base + (r() - 0.5) * spread * 1.6);
        g.fillStyle = `rgba(${v},${v},${v},0.5)`;
        g.fillRect(r() * 512, r() * 512, 1, 1);
    }
    return finish(key, c, repeat);
}

/** Perforated cabinet door: white = steel, black = hole. Used as alphaMap (alphaTest). */
export function perforated(repeat: [number, number] = [1, 1]) {
    const key = `perf:${repeat}`;
    const hit = cache.get(key);
    if (hit) return hit;
    const [c, g] = canvas(256, 256);
    g.fillStyle = "#fff";
    g.fillRect(0, 0, 256, 256);
    g.fillStyle = "#000";
    // 16 columns × 18 rows (even) so the staggered hex pattern tiles seamlessly.
    const step = 16;
    const rows = 18;
    const rowH = 256 / rows;
    for (let row = 0; row <= rows; row++) {
        for (let col = 0; col <= 256 / step; col++) {
            const x = col * step + (row % 2 ? step / 2 : 0);
            const y = row * rowH;
            g.beginPath();
            g.arc(x, y, 5.2, 0, Math.PI * 2);
            g.fill();
        }
    }
    return finish(key, c, repeat);
}

/** Raised-floor tiles: light concrete with fine seams on a 1-tile repeat. sRGB color map. */
export function floorTiles(repeat: [number, number] = [1, 1]) {
    const key = `tiles:${repeat}`;
    const hit = cache.get(key);
    if (hit) return hit;
    const [c, g] = canvas(512, 512);
    const r = rng(29);
    g.fillStyle = "rgb(172,172,172)";
    g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 900; i++) {
        const x = r() * 512,
            y = r() * 512,
            rad = 10 + r() * 70;
        const v = Math.round(172 + (r() - 0.5) * 26);
        const grd = g.createRadialGradient(x, y, 0, x, y, rad);
        grd.addColorStop(0, `rgba(${v},${v},${v},0.45)`);
        grd.addColorStop(1, `rgba(${v},${v},${v},0)`);
        g.fillStyle = grd;
        g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
    for (let i = 0; i < 20000; i++) {
        const v = Math.round(172 + (r() - 0.5) * 40);
        g.fillStyle = `rgba(${v},${v},${v},0.5)`;
        g.fillRect(r() * 512, r() * 512, 1, 1);
    }
    g.fillStyle = "rgba(60,60,60,0.55)";
    g.fillRect(0, 0, 512, 2);
    g.fillRect(0, 0, 2, 512);
    return finish(key, c, repeat, true);
}
