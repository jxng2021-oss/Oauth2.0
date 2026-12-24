"use client";

// Name/logo/status of the application currently open in the console. The sidebar, breadcrumbs
// and per-app layout all need it, so it's fetched once per application and shared, instead of
// three components each making the same request on every navigation.

import { useEffect, useState } from "react";
import { useApi } from "@/hooks/use-api";

export interface AppSummary {
    id: string;
    name: string;
    logoUri: string | null;
    isActive: boolean;
}

const cache = new Map<string, AppSummary>();
const inflight = new Map<string, Promise<AppSummary | null>>();
const listeners = new Set<() => void>();

/** Call after renaming/(de)activating an application so every consumer re-reads it. */
export function invalidateAppSummary(id: string) {
    cache.delete(id);
    inflight.delete(id);
    listeners.forEach((l) => l());
}

export function useAppSummary(id: string | undefined): AppSummary | null {
    const api = useApi();
    const [, bump] = useState(0);

    useEffect(() => {
        const l = () => bump((n) => n + 1);
        listeners.add(l);
        return () => {
            listeners.delete(l);
        };
    }, []);

    const cached = id ? (cache.get(id) ?? null) : null;

    useEffect(() => {
        if (!id || cache.has(id)) return;
        let p = inflight.get(id);
        if (!p) {
            p = api
                .get<AppSummary>(`/applications/${id}`)
                .then((res) => {
                    const { name, logoUri, isActive } = res.data;
                    const summary = { id, name, logoUri: logoUri ?? null, isActive };
                    cache.set(id, summary);
                    return summary;
                })
                .catch(() => null)
                .finally(() => inflight.delete(id));
            inflight.set(id, p);
        }
        p.then(() => listeners.forEach((l) => l()));
    }, [id, api]);

    return cached;
}
