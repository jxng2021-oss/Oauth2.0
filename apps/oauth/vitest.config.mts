import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// Component tests (job "2.4 Frontend component tests"): the hosted login, MFA and consent
// screens rendered in jsdom, with the network (axios) and Next's router mocked.
export default defineConfig({
    plugins: [react()],
    resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
    test: {
        environment: "jsdom",
        include: ["src/**/*.test.tsx"],
        setupFiles: ["./src/test/setup.ts"],
        env: { NEXT_PUBLIC_API_URL: "http://api.test" },
    },
});
