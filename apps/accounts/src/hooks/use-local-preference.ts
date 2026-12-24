"use client";

import { useEffect, useState } from "react";

export function useLocalPreference<T>(key: string, defaultValue: T) {
    const [value, setValue] = useState<T>(defaultValue);

    useEffect(() => {
        try {
            const stored = window.localStorage.getItem(key);
            if (stored !== null) setValue(JSON.parse(stored));
        } catch {
            // ignore malformed/unavailable storage
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key]);

    const update = (next: T) => {
        setValue(next);
        try {
            window.localStorage.setItem(key, JSON.stringify(next));
        } catch {
            // ignore unavailable storage (e.g. private browsing quota)
        }
    };

    return [value, update] as const;
}
