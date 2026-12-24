"use client";

import { useEffect, useState } from "react";
import { useApi } from "@/hooks/use-api";
import { useAuth } from "@/hooks/use-auth";
import { PageHeader } from "@/components/page-header";

interface PlanFeatureValueRow {
    id: string;
    featureKey: string;
    value: string;
}

interface PlanRow {
    id: string;
    key: string;
    priceMonthly: number | null;
    priceAnnual: number | null;
    featureValues: PlanFeatureValueRow[];
}

// Local editable copy of one plan's pricing + feature values, keyed by featureKey for easy
// input binding. Kept separate from the fetched PlanRow so edits don't mutate state mid-render.
interface PlanDraft {
    priceMonthly: string;
    priceAnnual: string;
    features: Record<string, string>;
}

function toDraft(plan: PlanRow): PlanDraft {
    const features: Record<string, string> = {};
    for (const fv of plan.featureValues) {
        features[fv.featureKey] = fv.value;
    }
    return {
        priceMonthly: plan.priceMonthly === null ? "" : String(plan.priceMonthly),
        priceAnnual: plan.priceAnnual === null ? "" : String(plan.priceAnnual),
        features,
    };
}

export default function PlansPage() {
    const api = useApi();
    const { hasPermission } = useAuth();
    const canManage = hasPermission("authcore.billing.manage");

    const [plans, setPlans] = useState<PlanRow[]>([]);
    const [drafts, setDrafts] = useState<Record<string, PlanDraft>>({});
    const [savingId, setSavingId] = useState<string | null>(null);
    const [statusById, setStatusById] = useState<Record<string, string>>({});

    const load = () => {
        api.get<PlanRow[]>("/internal-admin/plans")
            .then((res) => {
                setPlans(res.data);
                const nextDrafts: Record<string, PlanDraft> = {};
                for (const plan of res.data) {
                    nextDrafts[plan.id] = toDraft(plan);
                }
                setDrafts(nextDrafts);
            })
            .catch(() => {});
    };

    useEffect(load, [api]);

    const updateDraft = (planId: string, patch: Partial<PlanDraft>) => {
        setDrafts((prev) => ({ ...prev, [planId]: { ...prev[planId], ...patch } }));
    };

    const updateFeature = (planId: string, featureKey: string, value: string) => {
        setDrafts((prev) => ({
            ...prev,
            [planId]: { ...prev[planId], features: { ...prev[planId].features, [featureKey]: value } },
        }));
    };

    const save = async (planId: string) => {
        const draft = drafts[planId];
        if (!draft) return;

        setSavingId(planId);
        setStatusById((prev) => ({ ...prev, [planId]: "" }));

        try {
            await api.put(`/internal-admin/plans/${planId}`, {
                priceMonthly: draft.priceMonthly === "" ? null : Number(draft.priceMonthly),
                priceAnnual: draft.priceAnnual === "" ? null : Number(draft.priceAnnual),
                features: draft.features,
            });
            setStatusById((prev) => ({ ...prev, [planId]: "Saved" }));
            load();
        } catch {
            setStatusById((prev) => ({ ...prev, [planId]: "Failed to save" }));
        } finally {
            setSavingId(null);
        }
    };

    return (
        <div className="p-7 fade-up">
            <PageHeader
                title="Plans"
                description="Pricing, tier limits, and feature values backing the authcore-console /upgrade page. Plan names, taglines, and marketing copy live in the console app itself — only the numbers and comparison-table cells below are stored here."
            />

            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                {plans.map((plan) => {
                    const draft = drafts[plan.id];
                    if (!draft) return null;

                    const featureKeys = Object.keys(draft.features).sort();

                    return (
                        <div key={plan.id} className="card p-5">
                            <div className="flex items-center justify-between mb-4">
                                <h3
                                    className="text-sm font-semibold capitalize"
                                    style={{ color: "var(--text-primary)" }}
                                >
                                    {plan.key}
                                </h3>
                                {statusById[plan.id] && (
                                    <span
                                        className={statusById[plan.id] === "Saved" ? "success-msg" : "error-msg"}
                                        style={{ padding: "2px 8px" }}
                                    >
                                        {statusById[plan.id]}
                                    </span>
                                )}
                            </div>

                            <div className="grid grid-cols-2 gap-3 mb-4">
                                <label className="block">
                                    <span
                                        className="text-[11px] font-medium block mb-1"
                                        style={{ color: "var(--text-tertiary)" }}
                                    >
                                        Monthly price ($, blank = Custom)
                                    </span>
                                    <input
                                        className="input-base"
                                        type="number"
                                        value={draft.priceMonthly}
                                        disabled={!canManage}
                                        onChange={(e) => updateDraft(plan.id, { priceMonthly: e.target.value })}
                                    />
                                </label>
                                <label className="block">
                                    <span
                                        className="text-[11px] font-medium block mb-1"
                                        style={{ color: "var(--text-tertiary)" }}
                                    >
                                        Annual price ($, blank = Custom)
                                    </span>
                                    <input
                                        className="input-base"
                                        type="number"
                                        value={draft.priceAnnual}
                                        disabled={!canManage}
                                        onChange={(e) => updateDraft(plan.id, { priceAnnual: e.target.value })}
                                    />
                                </label>
                            </div>

                            <p className="text-[11px] font-medium mb-2" style={{ color: "var(--text-tertiary)" }}>
                                Feature values
                            </p>
                            <div className="space-y-2 mb-4" style={{ maxHeight: 320, overflowY: "auto" }}>
                                {featureKeys.map((featureKey) => (
                                    <div key={featureKey} className="flex items-center gap-2">
                                        <span
                                            className="text-xs mono flex-1"
                                            style={{ color: "var(--text-secondary)" }}
                                        >
                                            {featureKey}
                                        </span>
                                        <input
                                            className="input-base"
                                            style={{ maxWidth: 160 }}
                                            value={draft.features[featureKey]}
                                            disabled={!canManage}
                                            onChange={(e) => updateFeature(plan.id, featureKey, e.target.value)}
                                        />
                                    </div>
                                ))}
                            </div>

                            {canManage && (
                                <button
                                    className="btn-primary"
                                    disabled={savingId === plan.id}
                                    onClick={() => save(plan.id)}
                                >
                                    {savingId === plan.id ? "Saving…" : "Save changes"}
                                </button>
                            )}
                        </div>
                    );
                })}
                {plans.length === 0 && (
                    <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>
                        No plans found.
                    </p>
                )}
            </div>
        </div>
    );
}
