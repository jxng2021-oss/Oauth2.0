"use client";

import { useState } from "react";
import s from "./content.module.css";

export default function CopyButton({ text }: { text: string }) {
    const [copied, setCopied] = useState(false);

    const copy = async () => {
        try {
            await navigator.clipboard.writeText(text);
            setCopied(true);
            setTimeout(() => setCopied(false), 1600);
        } catch {
            // Clipboard can be blocked (insecure context, permissions) — nothing useful to do.
        }
    };

    return (
        <button type="button" onClick={copy} className={s.copy} aria-label={copied ? "Copied" : "Copy code"}>
            {copied ? "Copied" : "Copy"}
        </button>
    );
}
