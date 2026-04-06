import axios from "axios";
import { useAuth } from "./use-auth";

export function useApi() {

    const { tokens } = useAuth();

    const api = axios.create({
        baseURL: process.env.NEXT_PUBLIC_API_URL,
        headers: { Authorization: tokens?.accessToken ? `Bearer ${tokens.accessToken}` : undefined }
    });

    return api;
}