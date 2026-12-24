"use client";

import Link from "next/link";
import { Fragment } from "react";
import { usePathname, useParams } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { useAppSummary } from "@/lib/app-summary";

const LABELS: Record<string, string> = {
    overview: "Overview",
    applications: "Applications",
    organisations: "Organisations",
    users: "Users",
    "roles-permissions": "Roles & permissions",
    roles: "Role",
    permissions: "Permission",
    groups: "Groups",
    security: "MFA & passkeys",
    sessions: "Sessions",
    "oauth-clients": "OAuth clients",
    "signing-keys": "Signing keys",
    "audit-logs": "Audit logs",
    usage: "Usage",
    "api-keys": "API keys",
    webhooks: "Webhooks",
    new: "New",
};

// Path segments that are record IDs rather than pages, labelled by the collection they're in.
const DETAIL_LABEL: Record<string, string> = {
    users: "User",
    groups: "Group",
    "oauth-clients": "Client",
    roles: "Role",
    permissions: "Permission",
};

export function Breadcrumbs() {
    const pathname = usePathname();
    const params = useParams();
    const appId = pathname.startsWith("/applications/") ? (params.id as string | undefined) : undefined;
    const app = useAppSummary(appId);

    const parts = pathname.split("/").filter(Boolean);
    const crumbs: { href: string; label: string }[] = [];

    parts.forEach((seg, i) => {
        const href = "/" + parts.slice(0, i + 1).join("/");
        const prev = parts[i - 1];
        if (appId && seg === appId) {
            crumbs.push({ href, label: app?.name ?? "…" });
        } else if (LABELS[seg] && !(seg === "roles" || seg === "permissions")) {
            crumbs.push({ href, label: LABELS[seg] });
        } else if (seg === "roles" || seg === "permissions") {
            // /roles-permissions/roles/[roleId] — "roles" itself isn't a page, skip it.
        } else if (prev && DETAIL_LABEL[prev]) {
            crumbs.push({ href, label: DETAIL_LABEL[prev] });
        }
    });

    if (crumbs.length === 0) return null;

    return (
        <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 min-w-0 text-[13px]">
            {crumbs.map((c, i) => {
                const last = i === crumbs.length - 1;
                return (
                    <Fragment key={c.href}>
                        {i > 0 && (
                            <ChevronRight size={13} className="shrink-0" style={{ color: "var(--color-muted-soft)" }} />
                        )}
                        {last ? (
                            <span
                                aria-current="page"
                                className="truncate"
                                style={{ color: "var(--color-ink)", fontWeight: 500 }}
                            >
                                {c.label}
                            </span>
                        ) : (
                            <Link
                                href={c.href}
                                className={`truncate transition-colors hover:text-[var(--color-ink)] ${i < crumbs.length - 2 ? "hidden md:inline" : ""}`}
                                style={{ color: "var(--color-muted)" }}
                            >
                                {c.label}
                            </Link>
                        )}
                    </Fragment>
                );
            })}
        </nav>
    );
}
