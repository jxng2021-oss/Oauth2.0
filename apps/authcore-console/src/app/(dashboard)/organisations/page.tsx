"use client"

import { useEffect, useRef, useState } from "react"
import { Search, Settings2, Building2, Check, ShieldCheck } from "lucide-react"
import { AuthGuard } from "@/components/auth-guard"

interface OrganisationRow {
    id: string;
    name: string;
    members: number;
    createdAt: string;
}

interface ColumnDef {
    key: "name" | "id" | "members" | "created";
    label: string;
}

const COLUMNS: ColumnDef[] = [
    { key: "name", label: "Name" },
    { key: "id", label: "ID" },
    { key: "members", label: "Members" },
    { key: "created", label: "Created" },
];

const ENABLED_STORAGE_KEY = "authcore_organisations_enabled";

export default function OrganisationsPage() {

    const [enabled, setEnabled] = useState(false);
    const [hydrated, setHydrated] = useState(false);
    const [search, setSearch] = useState("");
    const [visibleColumns, setVisibleColumns] = useState<Set<ColumnDef["key"]>>(
        new Set(COLUMNS.map((c) => c.key))
    );
    const [showColumnMenu, setShowColumnMenu] = useState(false);
    const columnMenuRef = useRef<HTMLDivElement>(null);

    // No backend for organisations yet — persist the enabled flag locally so the
    // toggle survives a refresh instead of resetting every time.
    useEffect(() => {
        const stored = localStorage.getItem(ENABLED_STORAGE_KEY);
        setEnabled(stored === "true");
        setHydrated(true);
    }, []);

    useEffect(() => {
        function handleClickOutside(e: MouseEvent) {
            if (columnMenuRef.current && !columnMenuRef.current.contains(e.target as Node)) {
                setShowColumnMenu(false);
            }
        }
        document.addEventListener("mousedown", handleClickOutside);
        return () => document.removeEventListener("mousedown", handleClickOutside);
    }, []);

    const toggleEnabled = () => {
        const next = !enabled;
        setEnabled(next);
        localStorage.setItem(ENABLED_STORAGE_KEY, String(next));
    };

    const toggleColumn = (key: ColumnDef["key"]) => {
        setVisibleColumns((prev) => {
            const next = new Set(prev);
            if (next.has(key)) {
                if (next.size === 1) return next; // always keep at least one column visible
                next.delete(key);
            } else {
                next.add(key);
            }
            return next;
        });
    };

    // No backend yet, so this is always empty — the table exists to show shape/columns.
    const organisations: OrganisationRow[] = [];
    const filteredOrganisations = organisations.filter((o) =>
        o.name.toLowerCase().includes(search.toLowerCase())
    );

    const orderedColumns = COLUMNS.filter((c) => visibleColumns.has(c.key));

    return (
        <AuthGuard>
        <div className="flex-1 p-4 md:p-7 fade-up">
            {/* Header */}
            <div className="mb-6">
                <h1 className="text-lg font-semibold mb-0.5" style={{ color: "var(--text-primary)" }}>
                    Organisations
                </h1>
                <p className="text-xs max-w-xl" style={{ color: "var(--text-secondary)" }}>
                    Let your application&apos;s users create teams, invite members, and share access under a
                    shared organisation.
                </p>
            </div>

            {/* Toolbar: search, column config, enable toggle */}
            <div className="flex items-center gap-2 mb-4">
                <div className="relative flex-1 max-w-sm">
                    <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: "var(--text-tertiary)" }} />
                    <input
                        type="text"
                        className="input-base pl-8!"
                        placeholder="Search organisations…"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                    />
                </div>

                <div className="relative" ref={columnMenuRef}>
                    <button
                        onClick={() => setShowColumnMenu((s) => !s)}
                        className="btn-icon-circular"
                        title="Configure columns"
                        aria-label="Configure columns"
                    >
                        <Settings2 size={14} />
                    </button>

                    {showColumnMenu && (
                        <div
                            className="card absolute right-0 top-full mt-2 z-20"
                            style={{ padding: 8, minWidth: 160 }}
                        >
                            <p
                                className="text-[11px] font-medium px-2 mb-1 tracking-wider uppercase"
                                style={{ color: "var(--color-muted-soft)" }}
                            >
                                Columns
                            </p>
                            {COLUMNS.map(({ key, label }) => {
                                const selected = visibleColumns.has(key);
                                return (
                                    <button
                                        key={key}
                                        onClick={() => toggleColumn(key)}
                                        className="flex items-center gap-2 w-full px-2 py-1.5 rounded-lg text-left text-xs transition-colors"
                                        style={{ color: "var(--text-secondary)" }}
                                        onMouseEnter={(e) => (e.currentTarget.style.background = "var(--color-surface-soft)")}
                                        onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                                    >
                                        <div style={{
                                            width: 13, height: 13, borderRadius: 3, flexShrink: 0,
                                            display: "flex", alignItems: "center", justifyContent: "center",
                                            background: selected ? "var(--accent)" : "transparent",
                                            border: `1.5px solid ${selected ? "var(--accent)" : "var(--border-strong)"}`,
                                        }}>
                                            {selected && <Check size={9} color="white" strokeWidth={3} />}
                                        </div>
                                        {label}
                                    </button>
                                );
                            })}
                        </div>
                    )}
                </div>

                <div className="flex-1" />

                {hydrated && (
                    <button
                        onClick={toggleEnabled}
                        className={enabled ? "btn-secondary" : "btn-primary"}
                        style={{ padding: "7px 14px", fontSize: "12px" }}
                    >
                        {enabled ? (
                            <>
                                <ShieldCheck size={13} />
                                Organisations enabled
                            </>
                        ) : (
                            "Enable Organisations"
                        )}
                    </button>
                )}
            </div>

            {/* Table */}
            <div className="card overflow-hidden">
                {!enabled ? (
                    <div className="p-14 text-center">
                        <Building2 size={28} className="mx-auto mb-3" style={{ color: "var(--color-hairline)" }} />
                        <p className="text-sm font-medium mb-1" style={{ color: "var(--text-secondary)" }}>
                            Organisations aren&apos;t enabled yet
                        </p>
                        <p className="text-xs max-w-sm mx-auto" style={{ color: "var(--text-tertiary)" }}>
                            Enable organisations to start letting your users create teams, invite members, and
                            collaborate under a shared account instead of managing access individually.
                        </p>
                    </div>
                ) : filteredOrganisations.length === 0 ? (
                    <div className="p-14 text-center">
                        <Building2 size={28} className="mx-auto mb-3" style={{ color: "var(--color-hairline)" }} />
                        <p className="text-sm font-medium mb-1" style={{ color: "var(--text-secondary)" }}>
                            No organisations yet
                        </p>
                        <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>
                            {organisations.length === 0
                                ? "Organisations created by your users will show up here."
                                : "Try adjusting your search."}
                        </p>
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        <table style={{ width: "100%", borderCollapse: "collapse" }}>
                            <thead>
                                <tr style={{ borderBottom: "1px solid var(--border)" }}>
                                    {orderedColumns.map((c) => (
                                        <th key={c.key} className="text-left px-4 py-2.5 text-xs font-medium" style={{ color: "var(--text-tertiary)" }}>
                                            {c.label}
                                        </th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody>
                                {filteredOrganisations.map((org) => (
                                    <tr key={org.id} style={{ borderBottom: "1px solid var(--color-hairline-soft)" }}>
                                        {orderedColumns.map((c) => (
                                            <td key={c.key} className="px-4 py-2.5 text-xs" style={{ color: "var(--text-secondary)" }}>
                                                {c.key === "name" && org.name}
                                                {c.key === "id" && <code className="mono">{org.id}</code>}
                                                {c.key === "members" && org.members}
                                                {c.key === "created" && new Date(org.createdAt).toLocaleDateString()}
                                            </td>
                                        ))}
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>
        </div>
        </AuthGuard>
    );
}
