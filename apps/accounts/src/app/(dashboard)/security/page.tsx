"use client"

import { useState, useEffect, useRef } from "react"
import { ShieldCheck, ShieldOff, Loader2, Monitor, MapPin, AlertCircle } from "lucide-react"
import { AuthGuard } from "@/components/dashboard/auth-guard"
import { useAuth } from "@/hooks/use-auth"
import { useApi } from "@/hooks/use-api"
import axios from "axios"

function Section({ title, description, children }: { title: string, description?: string; children: React.ReactNode }) {

    return (
        <div
        className="rounded-xl p-6 mb-4"
        style={{
            background: "rgba(255,255,255,0.02)",
            border: "1px solid rgba(255,255,255,0.06)",
        }}
        >
        <div className="mb-5">
            <h2
            className="text-sm font-medium"
            style={{ color: "var(--text-primary)" }}
            >
            {title}
            </h2>
            {description && (
            <p
                className="text-xs mt-1"
                style={{ color: "var(--text-secondary)" }}
            >
                {description}
            </p>
            )}
        </div>
        {children}
        </div>
    );
}

