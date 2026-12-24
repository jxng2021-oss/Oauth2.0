"use client";

import { useEffect } from "react";
import axios from "axios";
import { API_BASE_URL } from "./api-url";

// Double-submit-cookie CSRF defense (Finding API-01 / Ticket SEC-021 (21b)). The API lives on a
// different origin than this app, so document.cookie can never see the csrf_token cookie it
// sets — the token is instead learned from the x-csrf-token response header (present on every
// response, CORS-exposed) and echoed back as a request header on the next mutating call.
//
// Unlike accounts/console/admin, this app has no single shared axios instance — every page
// calls the bare `axios` import directly — so this registers once against the global axios
// singleton instead.
//
// This must run as a mounted client component (<CsrfInit /> in the root layout), not a bare
// side-effect import — `app/layout.tsx` is a Server Component, and a plain `import "@/lib/csrf"`
// there never ships to the browser at all (nothing in the render tree references a "use client"
// boundary), so the interceptors below would only ever execute during SSR and never touch the
// browser's own axios calls. Registering them inside a rendered client component's effect is
// what actually gets this code into the client bundle and running in the browser.
let csrfToken: string | null = null;
let initialized = false;

function initCsrf() {
    if (initialized) return;
    initialized = true;

    // Every response carries the token, error responses included, and every one that creates the
    // csrf_token cookie also sets it. Learn it from both: a 401 (e.g. /users/me for a signed-out
    // visitor) racing the first successful request could otherwise replace the cookie with a
    // token this app never saw, and the next form submit failed with "CSRF token missing or invalid".
    axios.interceptors.response.use(
        (response) => {
            const token = response.headers["x-csrf-token"];
            if (token) csrfToken = token;
            return response;
        },
        (error) => {
            const token = error?.response?.headers?.["x-csrf-token"];
            if (token) csrfToken = token;
            return Promise.reject(error);
        }
    );

    axios.interceptors.request.use((config) => {
        const method = (config.method ?? "get").toUpperCase();
        if (csrfToken && !["GET", "HEAD", "OPTIONS"].includes(method)) {
            config.headers = config.headers ?? {};
            (config.headers as Record<string, string>)["x-csrf-token"] = csrfToken;
        }
        return config;
    });

    // This app has no auth-context that fires a bootstrapping GET on mount before any mutating
    // request — a visitor's very first action is often a direct POST (e.g. /users/login). Fire
    // a lightweight GET here so the token is already known by the time a form is submitted.
    axios.get(`${API_BASE_URL}/health`, { withCredentials: true }).catch(() => {});
}

export function CsrfInit() {
    useEffect(() => {
        initCsrf();
    }, []);
    return null;
}
