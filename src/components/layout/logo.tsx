import { cn } from "@/lib/utils";

/** Pin2Action mark — same artwork as /public/logo.svg. */
export function LogoMark({ className, title = "Pin2Action" }: { className?: string; title?: string }) {
  return (
    <svg viewBox="290 20 1290 1640" role="img" aria-label={title} className={cn("h-8 w-auto", className)}>
      <path fill="#1D9BF0" d="M818 1640C700 1490 307 1000 307 750a511 511 0 0 1 1022 0c0 250-393 740-511 890z" />
      <circle cx="818" cy="750" r="383" fill="#FFFFFF" />
      <path fill="#0F1419" d="M565 787l73-73 106 103 157-157-58-60 231-41-40 233-57-55-233 231z" />
      <g fill="none" stroke="#1D9BF0" strokeWidth="64">
        <path d="M1085 193a420 420 0 0 1 305 319" />
        <path d="M1127 55a560 560 0 0 1 403 413" />
      </g>
    </svg>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <LogoMark />
      <span className="text-lg font-bold tracking-tight">
        Pin<span className="text-primary">2</span>Action
      </span>
    </span>
  );
}
