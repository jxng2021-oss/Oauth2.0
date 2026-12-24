export function PageHeader({
    title,
    description,
    action,
}: {
    title: string;
    description?: string;
    action?: React.ReactNode;
}) {
    return (
        <div className="flex items-center justify-between mb-5">
            <div>
                <h1 className="text-lg font-semibold mb-0.5" style={{ color: "var(--text-primary)" }}>
                    {title}
                </h1>
                {description && (
                    <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                        {description}
                    </p>
                )}
            </div>
            {action}
        </div>
    );
}
