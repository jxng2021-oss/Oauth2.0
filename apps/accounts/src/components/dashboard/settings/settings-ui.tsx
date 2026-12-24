"use client";

import { useState } from "react";
import { Loader2, Check } from "lucide-react";

export function Section({
    title,
    description,
    children,
}: {
    title: string;
    description?: string;
    children: React.ReactNode;
}) {
    return (
        <div className="card-mockup p-6 mb-4">
            <div className="mb-5">
                <h2 className="text-sm font-medium" style={{ color: "var(--text-primary)" }}>
                    {title}
                </h2>
                {description && (
                    <p className="text-xs mt-1" style={{ color: "var(--text-secondary)" }}>
                        {description}
                    </p>
                )}
            </div>
            {children}
        </div>
    );
}

export function Field({
    label,
    value,
    onSave,
    type = "text",
    editable = true,
    multiline = false,
    placeholder,
}: {
    label: string;
    value: string;
    onSave?: (val: string) => Promise<void>;
    type?: string;
    editable?: boolean;
    multiline?: boolean;
    placeholder?: string;
}) {
    const [editing, setEditing] = useState(false);
    const [input, setInput] = useState(value);
    const [saving, setSaving] = useState(false);
    const [saved, setSaved] = useState(false);

    const handleSave = async () => {
        if (!onSave) return;
        setSaving(true);
        try {
            await onSave(input);
            setSaved(true);
            setEditing(false);
            setTimeout(() => setSaved(false), 2000);
        } finally {
            setSaving(false);
        }
    };

    const actions = editable && (
        <div className="flex items-center gap-2 shrink-0">
            {saved && <Check size={14} style={{ color: "var(--success)" }} />}
            {editing ? (
                <>
                    <button
                        onClick={() => {
                            setEditing(false);
                            setInput(value);
                        }}
                        className="text-xs px-3 py-1.5 rounded-lg transition-colors"
                        style={{ color: "var(--text-secondary)" }}
                    >
                        Cancel
                    </button>
                    <button
                        onClick={handleSave}
                        disabled={saving}
                        className="text-xs px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors"
                        style={{ background: "var(--accent)", color: "var(--color-on-primary)" }}
                    >
                        {saving && <Loader2 size={11} className="animate-spin" />}
                        Save
                    </button>
                </>
            ) : (
                <button
                    onClick={() => setEditing(true)}
                    className="text-xs px-3 py-1.5 rounded-lg transition-colors"
                    style={{ color: "var(--accent)", border: "1px solid var(--color-hairline)" }}
                >
                    Edit
                </button>
            )}
        </div>
    );

    if (multiline) {
        return (
            <div className="py-3.5" style={{ borderBottom: "1px solid var(--color-hairline)" }}>
                <div className="flex items-center justify-between mb-1.5">
                    <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>
                        {label}
                    </p>
                    {!editing && actions}
                </div>
                {editing ? (
                    <>
                        <textarea
                            className="input-base"
                            rows={3}
                            placeholder={placeholder}
                            value={input}
                            onChange={(e) => setInput(e.target.value)}
                            autoFocus
                            style={{ resize: "vertical" }}
                        />
                        <div className="flex justify-end mt-2">{actions}</div>
                    </>
                ) : (
                    <p className="text-sm whitespace-pre-wrap" style={{ color: "var(--text-primary)" }}>
                        {value || <span style={{ color: "var(--text-tertiary)" }}>Not set</span>}
                    </p>
                )}
            </div>
        );
    }

    return (
        <div
            className="flex items-center justify-between py-3.5"
            style={{ borderBottom: "1px solid var(--color-hairline)" }}
        >
            <div className="flex-1 min-w-0 mr-4">
                <p className="text-xs mb-1" style={{ color: "var(--text-tertiary)" }}>
                    {label}
                </p>
                {editing ? (
                    <input
                        type={type}
                        className="input-base"
                        placeholder={placeholder}
                        value={input}
                        onChange={(e) => setInput(e.target.value)}
                        autoFocus
                    />
                ) : (
                    <p className="text-sm" style={{ color: "var(--text-primary)" }}>
                        {value || <span style={{ color: "var(--text-tertiary)" }}>Not set</span>}
                    </p>
                )}
            </div>
            {actions}
        </div>
    );
}
