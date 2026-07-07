import type { AuthCoreConfig, ResolvedConfig, DiscoveryDocument } from "./types.js";
export declare function resolveConfig(config?: AuthCoreConfig): ResolvedConfig;
export declare function discoverEndpoints(issuer: string, fetchImpl: typeof fetch, clientId: string): Promise<DiscoveryDocument>;
//# sourceMappingURL=config.d.ts.map