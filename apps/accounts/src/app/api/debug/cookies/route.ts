import { NextRequest, NextResponse } from "next/server";

export async function GET(req: NextRequest) {
    const cookies = req.cookies;
    return NextResponse.json({
        cookies: Object.fromEntries(cookies),
        hasAccessToken: !!cookies.get("accounts_access_token"),
        hasRefreshToken: !!cookies.get("accounts_refresh_token"),
    });
}
