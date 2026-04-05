declare namespace Express {

    interface Request {
        user?: {
            id: string;
            clientId: string;
            scope: string;
            role: string
        };
    }
}