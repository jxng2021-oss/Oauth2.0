import type { Response } from "express"

// GET /oauth/authorize is hit by a direct browser navigation (redirected from the
// third-party client), not an XHR call — so when it fails, the visitor should see a
// readable page instead of the same JSON payload the API returns to programmatic callers.
export function renderOAuthErrorPage(res: Response, statusCode: number, code: string, message: string): void {

    const html = `
        <!DOCTYPE html>
        <html lang="en">
        <head>
            <meta charset="UTF-8">
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
            <title>Sign-in unavailable — AuthCore</title>
            <style>
                * { box-sizing: border-box; }
                body {
                    margin: 0;
                    min-height: 100vh;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    background: #f9fafb;
                    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
                    color: #111827;
                }
                .card {
                    max-width: 420px;
                    width: 100%;
                    margin: 24px;
                    background: #ffffff;
                    border: 1px solid #e5e7eb;
                    border-radius: 12px;
                    padding: 32px;
                    text-align: center;
                }
                .icon {
                    width: 48px;
                    height: 48px;
                    margin: 0 auto 20px;
                    border-radius: 999px;
                    background: #fef2f2;
                    color: #dc2626;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    font-size: 24px;
                }
                h1 {
                    font-size: 16px;
                    font-weight: 600;
                    margin: 0 0 8px;
                }
                p {
                    font-size: 14px;
                    line-height: 1.6;
                    color: #6b7280;
                    margin: 0;
                }
                .code {
                    display: inline-block;
                    margin-top: 16px;
                    padding: 4px 10px;
                    border-radius: 999px;
                    background: #f3f4f6;
                    color: #6b7280;
                    font-size: 11px;
                    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
                }
                .brand {
                    margin-top: 24px;
                    font-size: 12px;
                    color: #9ca3af;
                }
            </style>
        </head>
        <body>
            <div class="card">
                <div class="icon">&#9888;</div>
                <h1>Sign-in unavailable</h1>
                <p>${escapeHtml(message)}</p>
                <div class="code">${escapeHtml(code)}</div>
                <div class="brand">AuthCore</div>
            </div>
        </body>
        </html>
    `;

    res.status(statusCode).type("html").send(html);
}

function escapeHtml(value: string): string {
    return value
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}
