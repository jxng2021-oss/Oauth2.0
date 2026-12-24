"use client";

import { createContext, useContext, useState, useEffect, useCallback, type ReactNode } from "react";
import { useApi } from "@/hooks/use-api";
import { useAuth } from "./auth-context";

export type WorkspaceStage = "dev" | "staging" | "prod";

export interface Workspace {
    id: string;
    name: string;
    slug: string;
    logoUri: string | null;
    stage: WorkspaceStage;
    ownerId: string;
    createdAt: string;
    updatedAt: string;
}

// What GET /workspaces/mine actually returns — the switcher/list never renders
// slug/ownerId/createdAt/updatedAt, so the backend doesn't send them for this endpoint.
export interface WorkspaceSummary {
    id: string;
    name: string;
    logoUri: string | null;
    stage: WorkspaceStage;
}

interface WorkspaceContextValue {
    workspaces: WorkspaceSummary[];
    active: WorkspaceSummary | null;
    loading: boolean;
    switchWorkspace: (id: string) => void;
    createWorkspace: (data: {
        name: string;
        slug?: string;
        logoUri?: string;
        stage?: WorkspaceStage;
    }) => Promise<Workspace>;
    updateWorkspace: (
        id: string,
        data: { name?: string; logoUri?: string; stage?: WorkspaceStage }
    ) => Promise<Workspace>;
    refresh: () => Promise<void>;
}

const ACTIVE_WORKSPACE_KEY = "activeWorkspaceId";

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function WorkspaceProvider({ children }: { children: ReactNode }) {
    const api = useApi();
    const { user } = useAuth();

    const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([]);
    const [activeId, setActiveId] = useState<string | null>(null);
    const [loading, setLoading] = useState(true);

    const fetchWorkspaces = useCallback(async () => {
        try {
            const res = await api.get<WorkspaceSummary[]>("/workspaces/mine");
            setWorkspaces(res.data);

            const stored = typeof window !== "undefined" ? localStorage.getItem(ACTIVE_WORKSPACE_KEY) : null;
            const stillExists = stored && res.data.some((w) => w.id === stored);

            const nextActive = stillExists ? stored : (res.data[0]?.id ?? null);
            setActiveId(nextActive);

            if (typeof window !== "undefined" && nextActive) {
                localStorage.setItem(ACTIVE_WORKSPACE_KEY, nextActive);
            }
        } catch {
            setWorkspaces([]);
        } finally {
            setLoading(false);
        }
    }, [api]);

    useEffect(() => {
        if (!user) {
            setLoading(false);
            return;
        }
        fetchWorkspaces();
    }, [user, fetchWorkspaces]);

    const switchWorkspace = useCallback((id: string) => {
        setActiveId(id);
        if (typeof window !== "undefined") {
            localStorage.setItem(ACTIVE_WORKSPACE_KEY, id);
        }
        // Full navigation (not just a reload) since the page we're currently on — e.g.
        // an application's detail/tab — may belong to the workspace we're leaving and
        // wouldn't exist in the new one. Landing on /overview is always valid, and this
        // still gets every page to refetch with the new X-Workspace-Id header.
        if (typeof window !== "undefined") {
            window.location.href = "/overview";
        }
    }, []);

    const createWorkspace = useCallback(
        async (data: { name: string; slug?: string; logoUri?: string; stage?: WorkspaceStage }) => {
            const res = await api.post<Workspace>("/workspaces", data);
            await fetchWorkspaces();
            switchWorkspace(res.data.id);
            return res.data;
        },
        [api, fetchWorkspaces, switchWorkspace]
    );

    const updateWorkspace = useCallback(
        async (id: string, data: { name?: string; logoUri?: string; stage?: WorkspaceStage }) => {
            const res = await api.put<Workspace>(`/workspaces/${id}`, data);
            await fetchWorkspaces();
            return res.data;
        },
        [api, fetchWorkspaces]
    );

    const active = workspaces.find((w) => w.id === activeId) ?? null;

    return (
        <WorkspaceContext.Provider
            value={{
                workspaces,
                active,
                loading,
                switchWorkspace,
                createWorkspace,
                updateWorkspace,
                refresh: fetchWorkspaces,
            }}
        >
            {children}
        </WorkspaceContext.Provider>
    );
}

export function useWorkspace() {
    const ctx = useContext(WorkspaceContext);
    if (!ctx) throw new Error("useWorkspace must be used within WorkspaceProvider");
    return ctx;
}
