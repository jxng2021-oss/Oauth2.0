// lib/refresh-token.ts

import axios from "axios";

export async function refreshAccessToken(): Promise<boolean> {
    try {
        const res = await axios.post('/users/refresh-token', {}, { withCredentials: true });
        return res.status === 200;
    } catch (error) {
        return false;
    }
}