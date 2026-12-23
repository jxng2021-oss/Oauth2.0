import { stripTrailingSlash } from "./api-url";

/** The standalone docs site (apps/docs). */
export const DOCS_URL = stripTrailingSlash(process.env.NEXT_PUBLIC_DOCS_URL ?? "http://localhost:3004");

export const docs = (path: string) => `${DOCS_URL}${path.startsWith("/") ? path : `/${path}`}`;
