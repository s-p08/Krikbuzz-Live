export function Card({ className = '', children, ...props }) {
  return (
    <div
      className={`rounded-2xl border border-[#1b2f52] bg-[#0c1629]/90 shadow-[0_8px_32px_rgba(2,8,20,0.45)] backdrop-blur-sm ${className}`}
      {...props}
    >
      {children}
    </div>
  );
}

export function CardHeader({ title, subtitle, action, className = '' }) {
  return (
    <div
      className={`flex items-center justify-between gap-3 border-b border-[#172847] px-4 py-3 sm:px-5 ${className}`}
    >
      <div className="min-w-0">
        <h3 className="truncate text-sm font-semibold tracking-tight text-white">
          {title}
        </h3>
        {subtitle && (
          <p className="truncate text-xs text-slate-400">{subtitle}</p>
        )}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}
