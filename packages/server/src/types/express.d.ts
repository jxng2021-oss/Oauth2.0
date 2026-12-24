declare namespace Express {
    interface Request {
        user?: {
            id: string;
            clientId: string;
            scope: string;
            role: string;
        };
        workspaceId?: string;
        client?: { id: string; ownerId: string; workspaceId: string };
        application?: { id: string; ownerId: string; workspaceId: string };
    }
}
