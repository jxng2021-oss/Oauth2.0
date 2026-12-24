"use client";

import { useState, type ReactNode } from "react";
import { Loader2, Plus } from "lucide-react";
import { Modal, ModalHeader } from "./modal";
import { SearchInput, Hint } from "./page";

/** "Pick one to add" modal: a filterable list where clicking a row runs `onPick`. */
export function PickerModal<T>({
    title,
    description,
    items,
    getKey,
    getLabel,
    getSub,
    busyKey,
    onPick,
    onClose,
    emptyText,
}: {
    title: string;
    description?: ReactNode;
    items: T[];
    getKey: (item: T) => string;
    getLabel: (item: T) => string;
    getSub?: (item: T) => string | undefined;
    busyKey: string | null;
    onPick: (key: string) => void;
    onClose: () => void;
    emptyText: string;
}) {
    const [q, setQ] = useState("");
    const query = q.trim().toLowerCase();
    const shown = items.filter(
        (i) => !query || getLabel(i).toLowerCase().includes(query) || (getSub?.(i) ?? "").toLowerCase().includes(query)
    );

    return (
        <Modal onClose={onClose} maxWidth={460}>
            <ModalHeader title={title} description={description} onClose={onClose} />
            {items.length > 6 && <SearchInput value={q} onChange={setQ} placeholder="Filter" className="mb-3" />}
            <div className="space-y-1.5 overflow-y-auto -mx-1 px-1" style={{ maxHeight: 360 }}>
                {shown.length === 0 ? (
                    <Hint>{items.length === 0 ? emptyText : "Nothing matches."}</Hint>
                ) : (
                    shown.map((item) => {
                        const key = getKey(item);
                        const sub = getSub?.(item);
                        return (
                            <button
                                key={key}
                                type="button"
                                onClick={() => onPick(key)}
                                disabled={busyKey === key}
                                className="group w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg text-left transition-colors hover:bg-[var(--color-surface-soft)]"
                                style={{ border: "1px solid var(--color-hairline)" }}
                            >
                                <span className="min-w-0">
                                    <span className="block text-[13px] truncate" style={{ color: "var(--color-ink)" }}>
                                        {getLabel(item)}
                                    </span>
                                    {sub && (
                                        <span
                                            className="block text-xs truncate"
                                            style={{ color: "var(--color-muted)" }}
                                        >
                                            {sub}
                                        </span>
                                    )}
                                </span>
                                {busyKey === key ? (
                                    <Loader2 size={13} className="animate-spin shrink-0" />
                                ) : (
                                    <Plus
                                        size={14}
                                        className="shrink-0 transition-colors group-hover:text-[var(--accent)]"
                                        style={{ color: "var(--color-muted)" }}
                                    />
                                )}
                            </button>
                        );
                    })
                )}
            </div>
        </Modal>
    );
}

/** One row of a danger zone: what it does on the left, the action on the right. */
export function DangerRow({
    title,
    description,
    action,
    last,
}: {
    title: ReactNode;
    description: ReactNode;
    action: ReactNode;
    last?: boolean;
}) {
    return (
        <div
            className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-3.5"
            style={{ borderBottom: last ? undefined : "1px solid var(--color-hairline)" }}
        >
            <div className="min-w-0">
                <div className="text-[13px]" style={{ color: "var(--color-ink)", fontWeight: 500 }}>
                    {title}
                </div>
                <div className="text-xs mt-0.5" style={{ color: "var(--color-muted)", lineHeight: 1.6 }}>
                    {description}
                </div>
            </div>
            <div className="shrink-0 flex gap-2">{action}</div>
        </div>
    );
}
