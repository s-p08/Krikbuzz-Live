const VARIANTS = {
  primary:
    'bg-blue-600 text-white hover:bg-blue-500 active:bg-blue-700 border border-blue-500/40 shadow-[0_0_20px_rgba(37,99,235,0.25)]',
  secondary:
    'bg-[#11203d] text-slate-100 hover:bg-[#182d54] active:bg-[#0e1b33] border border-[#243c67]',
  ghost:
    'bg-transparent text-slate-300 hover:bg-[#11203d] hover:text-white border border-transparent',
  danger:
    'bg-rose-500/15 text-rose-200 hover:bg-rose-500/25 border border-rose-500/40',
  success:
    'bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25 border border-emerald-500/40',
};

const SIZES = {
  sm: 'px-2.5 py-1.5 text-xs rounded-lg',
  md: 'px-3.5 py-2 text-sm rounded-xl',
  lg: 'px-4 py-2.5 text-sm rounded-xl',
};

export function Button({
  variant = 'primary',
  size = 'md',
  className = '',
  disabled = false,
  type = 'button',
  children,
  ...props
}) {
  return (
    <button
      type={type}
      disabled={disabled}
      className={`inline-flex cursor-pointer items-center justify-center gap-2 font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400 disabled:cursor-not-allowed disabled:opacity-50 ${VARIANTS[variant] ?? VARIANTS.primary} ${SIZES[size] ?? SIZES.md} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}
