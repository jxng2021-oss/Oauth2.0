"use client";

import { useLocalPreference } from "@/hooks/use-local-preference";
import { Section } from "./settings-ui";

const TIMEZONES = [
    "UTC",
    "America/New_York",
    "America/Chicago",
    "America/Denver",
    "America/Los_Angeles",
    "Europe/London",
    "Europe/Paris",
    "Europe/Berlin",
    "Asia/Singapore",
    "Asia/Tokyo",
    "Asia/Kolkata",
    "Australia/Sydney",
];

const DATE_FORMATS = [
    { id: "MM/DD/YYYY", label: "MM/DD/YYYY", example: "07/02/2026" },
    { id: "DD/MM/YYYY", label: "DD/MM/YYYY", example: "02/07/2026" },
    { id: "YYYY-MM-DD", label: "YYYY-MM-DD", example: "2026-07-02" },
] as const;

function detectTimezone() {
    try {
        return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    } catch {
        return "UTC";
    }
}

export function LanguageRegionTab() {
    const [timezone, setTimezone] = useLocalPreference<string>("authcore:pref:timezone", detectTimezone());
    const [dateFormat, setDateFormat] = useLocalPreference<string>("authcore:pref:dateFormat", "MM/DD/YYYY");
    const [timeFormat, setTimeFormat] = useLocalPreference<"12h" | "24h">("authcore:pref:timeFormat", "12h");

    const timezoneList = TIMEZONES.includes(timezone) ? TIMEZONES : [timezone, ...TIMEZONES];

    return (
        <div>
            <Section title="Language" description="More languages are coming soon">
                <select className="input-base" disabled value="en-US" style={{ cursor: "not-allowed", opacity: 0.6 }}>
                    <option value="en-US">English (US)</option>
                </select>
            </Section>

            <Section title="Timezone" description="Used to display dates and times, including in audit logs">
                <select className="input-base" value={timezone} onChange={(e) => setTimezone(e.target.value)}>
                    {timezoneList.map((tz) => (
                        <option key={tz} value={tz}>
                            {tz}
                        </option>
                    ))}
                </select>
            </Section>

            <Section title="Date format">
                <div className="grid grid-cols-3 gap-2">
                    {DATE_FORMATS.map(({ id, label, example }) => {
                        const selected = dateFormat === id;
                        return (
                            <button
                                key={id}
                                type="button"
                                onClick={() => setDateFormat(id)}
                                className="p-3 rounded-lg text-left transition-all"
                                style={{
                                    background: selected ? "var(--color-surface-card)" : "var(--color-canvas)",
                                    border: `1px solid ${selected ? "var(--color-ink)" : "var(--border)"}`,
                                }}
                            >
                                <p
                                    className="text-xs font-medium mb-0.5"
                                    style={{ color: selected ? "var(--text-primary)" : "var(--text-secondary)" }}
                                >
                                    {label}
                                </p>
                                <p className="text-xs" style={{ color: "var(--text-tertiary)", fontSize: 10 }}>
                                    {example}
                                </p>
                            </button>
                        );
                    })}
                </div>
            </Section>

            <Section title="Time format" description="Useful for reading timestamps in audit logs">
                <div className="grid grid-cols-2 gap-2">
                    {(["12h", "24h"] as const).map((fmt) => {
                        const selected = timeFormat === fmt;
                        return (
                            <button
                                key={fmt}
                                type="button"
                                onClick={() => setTimeFormat(fmt)}
                                className="p-3 rounded-lg text-left transition-all"
                                style={{
                                    background: selected ? "var(--color-surface-card)" : "var(--color-canvas)",
                                    border: `1px solid ${selected ? "var(--color-ink)" : "var(--border)"}`,
                                }}
                            >
                                <p
                                    className="text-xs font-medium mb-0.5"
                                    style={{ color: selected ? "var(--text-primary)" : "var(--text-secondary)" }}
                                >
                                    {fmt === "12h" ? "12-hour" : "24-hour"}
                                </p>
                                <p className="text-xs" style={{ color: "var(--text-tertiary)", fontSize: 10 }}>
                                    {fmt === "12h" ? "2:30 PM" : "14:30"}
                                </p>
                            </button>
                        );
                    })}
                </div>
            </Section>
        </div>
    );
}
