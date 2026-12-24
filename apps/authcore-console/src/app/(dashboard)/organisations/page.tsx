"use client";

import { useEffect, useRef, useState } from "react";
import { Search, Settings2, Building2, Check, ShieldCheck, Users, Mail, KeyRound } from "lucide-react";
import { AuthGuard } from "@/components/auth-guard";
import { Page, PageHeader, Section, EmptyState, TableCard } from "@/components/ui/page";
import { Badge } from "@/components/ui/badge";
import { formatDate } from "@/lib/format";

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

const FEATURES = [
    { icon: Users, title: "Teams", body: "Users create an organisation and act on behalf of it." },
    { icon: Mail, title: "Invitations", body: "Members invite teammates by email, with a role attached." },
    { icon: KeyRound, title: "Shared access", body: "Roles granted to the organisation apply to every member." },
];

export default function OrganisationsPage() {
    const [enabled, setEnabled] = useState(false);
    const [hydrated, setHydrated] = useState(false);
    const [search, setSearch] = useState("");
    const [visibleColumns, setVisibleColumns] = useState<Set<ColumnDef["key"]>>(new Set(COLUMNS.map((c) => c.key)));
    const [showColumnMenu, setShowColumnMenu] = useState(false);
    const columnMenuRef = useRef<HTMLDivElement>(null);

    // No backend for organisations yet — persist the enabled flag locally so the
    // toggle survives a refresh instead of resetting every time.
    useEffect(() => {
        const stored = localStorage.getItem(ENABLED_STORAGE_KEY);
        // eslint-disable-next-line react-hooks/set-state-in-effect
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
    const filteredOrganisations = organisations.filter((o) => o.name.toLowerCase().includes(search.toLowerCase()));

    const orderedColumns = COLUMNS.filter((c) => visibleColumns.has(c.key));

    return (
        <AuthGuard>
            <Page>
                <PageHeader
                    eyebrow={
                        <span className="inline-flex items-center gap-2">
                            B2B <Badge tone="amber">Preview</Badge>
                        </span>
                    }
                    title="Organisations"
                    description="Let your application's users create teams, invite members, and share access under one organisation."
                    actions={
                        hydrated && (
                            <button
                                type="button"
                                onClick={toggleEnabled}
                                className={enabled ? "btn-secondary" : "btn-primary"}
                            >
                                {enabled ? (
                                    <>
                                        <ShieldCheck size={14} /> Enabled
                                    </>
                                ) : (
                                    "Enable organisations"
                                )}
                            </button>
                        )
                    }
                />

                {!enabled ? (
                    <Section>
                        <EmptyState
                            icon={Building2}
                            title="Organisations aren't enabled"
                            description="Turn them on to let users collaborate under a shared account instead of managing access one person at a time."
                        />
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 -mt-4">
                            {FEATURES.map(({ icon: Icon, title, body }) => (
                                <div
                                    key={title}
                                    className="rounded-xl p-4"
                                    style={{
                                        background: "var(--color-surface-soft)",
                                        border: "1px solid var(--color-hairline)",
                                    }}
                                >
                                    <Icon size={15} style={{ color: "var(--accent)" }} />
                                    <div
                                        className="text-[13px] mt-2.5"
                                        style={{ color: "var(--color-ink)", fontWeight: 500 }}
                                    >
                                        {title}
                                    </div>
                                    <p
                                        className="text-xs mt-1"
                                        style={{ color: "var(--color-muted)", lineHeight: 1.6 }}
                                    >
                                        {body}
                                    </p>
                                </div>
                            ))}
                        </div>
                    </Section>
                ) : (
                    <TableCard
                        toolbar={
                            <>
                                <div className="relative flex-1 max-w-sm">
                                    <Search
                                        size={14}
                                        className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                                        style={{ color: "var(--color-muted)" }}
                                    />
                                    <input
                                        type="text"
                                        className="input-base text-[13px]"
                                        style={{ paddingLeft: 32, minHeight: 34, paddingTop: 6, paddingBottom: 6 }}
                                        placeholder="Search organisations…"
                                        aria-label="Search organisations"
                                        value={search}
                                        onChange={(e) => setSearch(e.target.value)}
                                    />
                                </div>
                                <div className="flex-1" />
                                <div className="relative" ref={columnMenuRef}>
                                    <button
                                        type="button"
                                        onClick={() => setShowColumnMenu((s) => !s)}
                                        className="btn-ghost btn-sm"
                                        aria-label="Configure columns"
                                    >
                                        <Settings2 size={14} /> Columns
                                    </button>
                                    {showColumnMenu && (
                                        <div
                                            className="glass-card absolute right-0 top-full mt-2 z-20 animate-fade-up"
                                            style={{ padding: 6, minWidth: 170, borderRadius: 10 }}
                                        >
                                            <div className="eyebrow px-2 py-1.5" style={{ fontSize: 10 }}>
                                                Columns
                                            </div>
                                            {COLUMNS.map(({ key, label }) => {
                                                const selected = visibleColumns.has(key);
                                                return (
                                                    <button
                                                        key={key}
                                                        type="button"
                                                        onClick={() => toggleColumn(key)}
                                                        className="flex items-center gap-2 w-full px-2 py-1.5 rounded-md text-left text-[13px] transition-colors hover:bg-[var(--color-surface-soft)]"
                                                        style={{ color: "var(--color-body)" }}
                                                    >
                                                        <span
                                                            style={{
                                                                width: 14,
                                                                height: 14,
                                                                borderRadius: 4,
                                                                flexShrink: 0,
                                                                display: "flex",
                                                                alignItems: "center",
                                                                justifyContent: "center",
                                                                background: selected ? "var(--brand)" : "transparent",
                                                                border: `1.5px solid ${selected ? "var(--brand)" : "var(--color-surface-strong)"}`,
                                                            }}
                                                        >
                                                            {selected && (
                                                                <Check
                                                                    size={10}
                                                                    color="var(--brand-ink)"
                                                                    strokeWidth={3}
                                                                />
                                                            )}
                                                        </span>
                                                        {label}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    )}
                                </div>
                            </>
                        }
                    >
                        {filteredOrganisations.length === 0 ? (
                            <EmptyState
                                compact
                                icon={Building2}
                                title="No organisations yet"
                                description={
                                    organisations.length === 0
                                        ? "Organisations created by your users will show up here."
                                        : "Try adjusting your search."
                                }
                            />
                        ) : (
                            <table className="data-table">
                                <thead>
                                    <tr>
                                        {orderedColumns.map((c) => (
                                            <th key={c.key}>{c.label}</th>
                                        ))}
                                    </tr>
                                </thead>
                                <tbody>
                                    {filteredOrganisations.map((org) => (
                                        <tr key={org.id}>
                                            {orderedColumns.map((c) => (
                                                <td key={c.key}>
                                                    {c.key === "name" && org.name}
                                                    {c.key === "id" && <code className="mono">{org.id}</code>}
                                                    {c.key === "members" && org.members}
                                                    {c.key === "created" && formatDate(org.createdAt)}
                                                </td>
                                            ))}
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        )}
                    </TableCard>
                )}
            </Page>
        </AuthGuard>
    );
}
