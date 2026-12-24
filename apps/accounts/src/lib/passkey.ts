import { startAuthentication, startRegistration } from "@simplewebauthn/browser";
import type { AxiosInstance } from "axios";

export interface PasskeyInfo {
    id: string;
    name: string;
    deviceType: string;
    backedUp: boolean;
    createdAt: string;
    lastUsedAt: string | null;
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
