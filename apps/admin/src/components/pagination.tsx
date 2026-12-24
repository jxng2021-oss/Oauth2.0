export interface PaginationInfo {
    page: number;
    limit: number;
    total: number;
    pages: number;
}

export function Pagination({ info, onChange }: { info: PaginationInfo; onChange: (page: number) => void }) {
    if (info.pages <= 1) return null;

    return (
        <div className="flex items-center justify-between mt-4">
            <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>
                Page {info.page} of {info.pages} — {info.total} total
            </p>
            <div className="flex gap-2">
                <button
                    className="btn-secondary"
                    style={{ padding: "6px 12px" }}
                    disabled={info.page <= 1}
                    onClick={() => onChange(info.page - 1)}
                >
                    Previous
                </button>
                <button
                    className="btn-secondary"
                    style={{ padding: "6px 12px" }}
                    disabled={info.page >= info.pages}
                    onClick={() => onChange(info.page + 1)}
                >
                    Next
                </button>
            </div>
        </div>
    );
}
