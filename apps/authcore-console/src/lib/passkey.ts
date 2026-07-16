import { startAuthentication, startRegistration } from "@simplewebauthn/browser"
import type { AxiosInstance } from "axios"

export interface PasskeyInfo {
    id: string;
    name: string;
    deviceType: string;
    backedUp: boolean;
    createdAt: string;
    lastUsedAt: string | null;
}

// The login page is usernameless/pre-auth, so it has no way to ask the server "does this
// user have a passkey" before they've signed in. The only realistic signal is client-side:
// remember on this browser whether a passkey was ever added, so the login page knows
// whether to bother showing the button at all.
const HAS_PASSKEY_STORAGE_KEY = "authcore_has_passkey";

export function markHasPasskey(hasPasskey: boolean) {
    if (typeof window === "undefined") return;
    if (hasPasskey) {
        localStorage.setItem(HAS_PASSKEY_STORAGE_KEY, "1");
    } else {
        localStorage.removeItem(HAS_PASSKEY_STORAGE_KEY);
    }
}

export function getHasPasskeyHint(): boolean {
    if (typeof window === "undefined") return false;
    return localStorage.getItem(HAS_PASSKEY_STORAGE_KEY) === "1";
}

// Usernameless — the browser prompts the user to pick from any discoverable passkey it has
// for this site, no email/username needed up front.
export async function loginWithPasskey(api: AxiosInstance) {
    const { data } = await api.post("/users/login/passkey/options");
    const response = await startAuthentication({ optionsJSON: data.options });
    const verify = await api.post("/users/login/passkey/verify", { stateId: data.stateId, response });
    return verify.data;
}

export async function registerPasskey(api: AxiosInstance, name?: string): Promise<PasskeyInfo> {
    const { data: optionsJSON } = await api.post("/users/me/passkeys/register/options");
    const response = await startRegistration({ optionsJSON });
    const { data } = await api.post("/users/me/passkeys/register/verify", { response, name });
    return data;
}

export async function listPasskeys(api: AxiosInstance): Promise<PasskeyInfo[]> {
    const { data } = await api.get("/users/me/passkeys");
    return data;
}

export async function removePasskey(api: AxiosInstance, id: string): Promise<void> {
    await api.delete(`/users/me/passkeys/${id}`);
}
