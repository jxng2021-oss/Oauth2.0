import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";

// next/navigation: each test sets the query string with setSearchParams(); router.push is a spy.
export const routerPush = vi.fn();
let searchParams = new URLSearchParams();
export function setSearchParams(params: Record<string, string>) {
    searchParams = new URLSearchParams(params);
}

vi.mock("next/navigation", () => ({
    useSearchParams: () => searchParams,
    useRouter: () => ({ push: routerPush, replace: vi.fn(), back: vi.fn(), prefetch: vi.fn() }),
}));

afterEach(() => {
    cleanup();
    routerPush.mockReset();
    searchParams = new URLSearchParams();
});
