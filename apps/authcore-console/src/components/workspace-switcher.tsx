"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronsUpDown, Plus, Check, Settings } from "lucide-react";
import { useWorkspace, type WorkspaceSummary, type WorkspaceStage } from "@/context/workspace-context";
import { CreateWorkspaceModal } from "./create-workspace-modal";
import { EditWorkspaceModal } from "./edit-workspace-modal";

const STAGE_META: Record<WorkspaceStage, { label: string; color: string }> = {
    dev: { label: "Dev", color: "var(--color-muted)" },
    staging: { label: "Staging", color: "var(--color-warning)" },
    prod: { label: "Prod", color: "var(--brand)" },
};

function WorkspaceAvatar({ workspace, size = 24 }: { workspace: WorkspaceSummary; size?: number }) {
    return (
        <div
            className="shrink-0 flex items-center justify-center overflow-hidden"
            style={{
                width: size,
                height: size,
                borderRadius: 7,
                background: "var(--color-surface-card)",
                border: "1px solid var(--color-hairline)",
                fontSize: size * 0.46,
                fontWeight: 600,
                color: "var(--color-ink)",
            }}
        >
            {workspace.logoUri ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={workspace.logoUri} alt="" className="w-full h-full object-cover" />
            ) : (
                workspace.name[0]?.toUpperCase()
            )}
        </div>
    );
}

function StageTag({ stage }: { stage: WorkspaceStage }) {
    const meta = STAGE_META[stage];
    return (
        <span className="inline-flex items-center gap-1 mono" style={{ fontSize: 10, color: "var(--color-muted)" }}>
            <span className="status-dot" style={{ width: 6, height: 6, background: meta.color }} />
            {meta.label}
        </span>
    );
}

/** Lives at the top of the sidebar. `collapsed` shows just the avatar and opens the menu to the right. */
export function WorkspaceSwitcher({ collapsed = false }: { collapsed?: boolean }) {
    const { workspaces, active, switchWorkspace } = useWorkspace();
    const [open, setOpen] = useState(false);
    const [showCreate, setShowCreate] = useState(false);
    const [editing, setEditing] = useState<WorkspaceSummary | null>(null);
    const rootRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const onClickOutside = (e: MouseEvent) => {
            if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
        };
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") setOpen(false);
        };
        document.addEventListener("mousedown", onClickOutside);
        document.addEventListener("keydown", onKey);
        return () => {
            document.removeEventListener("mousedown", onClickOutside);
            document.removeEventListener("keydown", onKey);
        };
    }, []);

    if (!active) {
        return <div style={{ height: 40 }} />;
    }

    return (
        <div ref={rootRef} className="relative">
            <button
                type="button"
                onClick={() => setOpen((o) => !o)}
                aria-haspopup="menu"
                aria-expanded={open}
                title={collapsed ? `${active.name} (switch workspace)` : undefined}
                className="w-full flex items-center gap-2.5 rounded-lg transition-colors hover:bg-[var(--color-surface-soft)]"
                style={{
                    padding: collapsed ? 6 : "6px 8px",
                    justifyContent: collapsed ? "center" : "flex-start",
                    background: open ? "var(--color-surface-soft)" : undefined,
                }}
            >
                <WorkspaceAvatar workspace={active} />
                {!collapsed && (
                    <>
                        <span className="flex-1 min-w-0 text-left">
                            <span
                                className="block text-[13px] truncate"
                                style={{ color: "var(--color-ink)", fontWeight: 500 }}
                            >
                                {active.name}
                            </span>
                            <StageTag stage={active.stage} />
                        </span>
                        <ChevronsUpDown size={14} style={{ color: "var(--color-muted-soft)" }} />
                    </>
                )}
            </button>

            {open && (
                <div
                    role="menu"
                    className="absolute rounded-xl overflow-hidden animate-fade-up"
                    style={{
                        top: collapsed ? 0 : "calc(100% + 6px)",
                        left: collapsed ? "calc(100% + 10px)" : 0,
                        width: 264,
                        background: "var(--color-panel)",
                        border: "1px solid var(--color-hairline)",
                        boxShadow: "var(--shadow-elevated)",
                        zIndex: 100,
                    }}
                >
                    <div className="eyebrow px-3.5 pt-3 pb-1.5">Workspaces</div>
                    <div className="px-1.5 pb-1.5 max-h-72 overflow-y-auto">
                        {workspaces.map((w) => (
                            <div
                                key={w.id}
                                className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg transition-colors hover:bg-[var(--color-surface-soft)]"
                            >
                                <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => {
                                        setOpen(false);
                                        if (w.id !== active.id) switchWorkspace(w.id);
                                    }}
                                    className="flex items-center gap-2.5 flex-1 min-w-0 text-left"
                                >
                                    <WorkspaceAvatar workspace={w} size={22} />
                                    <span className="flex-1 min-w-0">
                                        <span
                                            className="block text-[13px] truncate"
                                            style={{ color: "var(--color-ink)" }}
                                        >
                                            {w.name}
                                        </span>
                                        <StageTag stage={w.stage} />
                                    </span>
                                </button>
                                {w.id === active.id && <Check size={14} style={{ color: "var(--accent)" }} />}
                                <button
                                    type="button"
                                    onClick={() => {
                                        setOpen(false);
                                        setEditing(w);
                                    }}
                                    aria-label={`Edit ${w.name}`}
                                    title="Edit workspace"
                                    className="shrink-0 p-1 rounded-md transition-colors hover:text-[var(--color-ink)]"
                                    style={{ color: "var(--color-muted-soft)" }}
                                >
                                    <Settings size={13} />
                                </button>
                            </div>
                        ))}
                    </div>

                    <div className="p-1.5" style={{ borderTop: "1px solid var(--color-hairline)" }}>
                        <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                                setOpen(false);
                                setShowCreate(true);
                            }}
                            className="w-full flex items-center gap-2.5 px-2 py-2 rounded-lg text-left transition-colors hover:bg-[var(--color-surface-soft)]"
                            style={{ color: "var(--color-body)" }}
                        >
                            <span
                                className="w-[22px] h-[22px] rounded-md flex items-center justify-center"
                                style={{ border: "1px dashed var(--color-surface-strong)" }}
                            >
                                <Plus size={12} />
                            </span>
                            <span className="text-[13px]">Create workspace</span>
                        </button>
                    </div>
                </div>
            )}

            {showCreate && <CreateWorkspaceModal onClose={() => setShowCreate(false)} />}
            {editing && <EditWorkspaceModal workspace={editing} onClose={() => setEditing(null)} />}
        </div>
    );
}
