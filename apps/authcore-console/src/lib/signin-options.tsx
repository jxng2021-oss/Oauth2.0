import { Mail, Phone, UserRound } from "lucide-react"
import { GoogleIcon } from "@/components/google-icon"
import { GitHubIcon } from "@/components/github-icon"

export type SignInOptionKey = "email" | "phone" | "username" | "google" | "github";

export const BASIC_METHOD_KEYS: SignInOptionKey[] = ["email", "phone", "username"];

// Every option here has a real OAuth integration on the backend — Apple/Facebook were
// removed since they were preview-only toggles with no backend implementation.
export const IMPLEMENTED_OAUTH_PROVIDERS: SignInOptionKey[] = ["google", "github"];

export const SIGNIN_OPTIONS: { key: SignInOptionKey; label: string; desc: string; icon: React.ReactNode }[] = [
    { key: "email", label: "Email", desc: "Email + password", icon: <Mail size={15} /> },
    { key: "phone", label: "Phone number", desc: "SMS one-time code", icon: <Phone size={15} /> },
    { key: "username", label: "Username", desc: "Username + password", icon: <UserRound size={15} /> },
    { key: "google", label: "Google", desc: "Social login", icon: <GoogleIcon size={15} /> },
    { key: "github", label: "GitHub", desc: "Social login", icon: <GitHubIcon size={15} /> },
];

export const OAUTH_PROVIDER_META: Record<string, { label: string; icon: React.ReactNode; consoleName: string }> = {
    google: { label: "Google", icon: <GoogleIcon size={15} />, consoleName: "Google Cloud Console" },
    github: { label: "GitHub", icon: <GitHubIcon size={15} />, consoleName: "GitHub OAuth App settings" },
};

export type AppearanceKey = "light" | "dark" | "blue" | "green" | "grey";

// Theme applied to the hosted /authorize (login), /consent, and choose-account pages —
// swatch colors here are just for the picker UI, the real palettes live in the oauth
// app's globals.css ([data-theme="..."] blocks).
export const APPEARANCE_OPTIONS: { value: AppearanceKey; label: string; swatch: string; textSwatch: string }[] = [
    { value: "light", label: "Light", swatch: "#ffffff", textSwatch: "#111111" },
    { value: "dark", label: "Dark", swatch: "#101010", textSwatch: "#f5f5f5" },
    { value: "blue", label: "Blue", swatch: "#2563eb", textSwatch: "#ffffff" },
    { value: "green", label: "Green", swatch: "#16a34a", textSwatch: "#ffffff" },
    { value: "grey", label: "Grey", swatch: "#9ca3af", textSwatch: "#111111" },
];

/** Toggles `key` in a sign-in-methods set, keeping email/phone/username mutually exclusive. */
export function toggleSignInOption(prev: Set<SignInOptionKey>, key: SignInOptionKey): Set<SignInOptionKey> {

    const next = new Set(prev);

    if (next.has(key)) {
        next.delete(key);
        return next;
    }

    if (BASIC_METHOD_KEYS.includes(key)) {
        BASIC_METHOD_KEYS.forEach((k) => next.delete(k));
    }

    next.add(key);
    return next;
}
