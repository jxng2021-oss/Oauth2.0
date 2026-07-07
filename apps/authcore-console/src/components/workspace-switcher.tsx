"use client"

import { useEffect, useRef, useState } from "react"
import { ChevronDown, Plus, Check, Settings } from "lucide-react"
import { useWorkspace, type WorkspaceSummary, type WorkspaceStage } from "@/context/workspace-context"
import { CreateWorkspaceModal } from "./create-workspace-modal"
import { EditWorkspaceModal } from "./edit-workspace-modal"

const STAGE_META: Record<WorkspaceStage, { label: string; color: string }> = {
    dev: { label: "Dev", color: "#3b82f6" },
    staging: { label: "Staging", color: "#f59e0b" },
    prod: { label: "Prod", color: "#16a34a" },
};

function WorkspaceAvatar({ workspace, size = 22 }: { workspace: WorkspaceSummary; size?: number }) {
    return (
        <div
            className="rounded-md shrink-0 flex items-center justify-center overflow-hidden font-semibold"
            style={{ width: size, height: size, background: "var(--color-surface-card)", fontSize: size * 0.5, color: "var(--text-secondary)" }}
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

function StageBadge({ stage }: { stage: WorkspaceStage }) {
    const meta = STAGE_META[stage];
    return (
        <span
            className="text-[10px] font-semibold px-1.5 py-0.5 rounded"
            style={{ background: `${meta.color}1a`, color: meta.color }}
        >
            {meta.label}
        </span>
    );
}

export function WorkspaceSwitcher() {

    const { workspaces, active, switchWorkspace } = useWorkspace();
    const [open, setOpen] = useState(false);
    const [showCreate, setShowCreate] = useState(false);
    const [editing, setEditing] = useState<WorkspaceSummary | null>(null);
    const rootRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const onClickOutside = (e: MouseEvent) => {
            if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
        };
        document.addEventListener("mousedown", onClickOutside);
        return () => document.removeEventListener("mousedown", onClickOutside);
    }, []);

    if (!active) return null;

    return (
        <div ref={rootRef} className="relative">
            <button
                type="button"
                onClick={() => setOpen((o) => !o)}
                className="flex items-center gap-2 pl-1.5 pr-2 py-1.5 rounded-lg transition-colors"
                style={{ background: open ? "var(--color-surface-soft)" : "transparent" }}
            >
                <WorkspaceAvatar workspace={active} />
                <span className="text-sm font-medium truncate max-w-32" style={{ color: "var(--text-primary)" }}>
                    {active.name}
                </span>
                <StageBadge stage={active.stage} />
                <ChevronDown size={14} style={{ color: "var(--text-tertiary)" }} />
            </button>

            {open && (
                <div
                    className="absolute left-0 top-full mt-1 rounded-xl overflow-hidden"
                    style={{
                        width: 260,
                        background: "var(--color-canvas)",
                        border: "1px solid var(--color-hairline)",
                        boxShadow: "var(--shadow-elevated)",
                        zIndex: 100,
                    }}
                >
                    <div className="p-1.5">
                        {workspaces.map((w) => (
                            <div
                                key={w.id}
                                className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg transition-colors group"
                                onMouseEnter={(e) => (e.currentTarget.style.background = "var(--color-surface-soft)")}
                                onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                            >
                                <button
                                    type="button"
                                    onClick={() => { setOpen(false); if (w.id !== active.id) switchWorkspace(w.id); }}
                                    className="flex items-center gap-2 flex-1 min-w-0 text-left"
                                >
                                    <WorkspaceAvatar workspace={w} />
                                    <span className="text-sm flex-1 min-w-0 truncate" style={{ color: "var(--text-primary)" }}>
                                        {w.name}
                                    </span>
                                </button>
                                <StageBadge stage={w.stage} />
                                {w.id === active.id && <Check size={14} style={{ color: "var(--accent)" }} />}
                                <button
                                    type="button"
                                    onClick={() => { setOpen(false); setEditing(w); }}
                                    title="Edit workspace"
                                    className="shrink-0 p-1 rounded-md"
                                    style={{ color: "var(--text-tertiary)", cursor: "pointer" }}
                                >
                                    <Settings size={13} />
                                </button>
                            </div>
                        ))}
                    </div>

                    <div className="p-1.5 border-t" style={{ borderColor: "var(--color-hairline)" }}>
                        <button
                            type="button"
                            onClick={() => { setOpen(false); setShowCreate(true); }}
                            className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-left transition-colors"
                            style={{ color: "var(--text-secondary)" }}
                            onMouseEnter={(e) => (e.currentTarget.style.background = "var(--color-surface-soft)")}
                            onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                        >
                            <div className="w-[22px] h-[22px] rounded-md flex items-center justify-center" style={{ border: "1px dashed var(--border)" }}>
                                <Plus size={12} />
                            </div>
                            <span className="text-sm">Create workspace</span>
                        </button>
                    </div>
                </div>
            )}

            {showCreate && <CreateWorkspaceModal onClose={() => setShowCreate(false)} />}
            {editing && <EditWorkspaceModal workspace={editing} onClose={() => setEditing(null)} />}
        </div>
    );
}
