/**
 * Public navigation. The admin console is intentionally NOT listed here
 * (or anywhere in the public UI) — see PRD §2 / §7.
 */
export const publicNav = [
  { href: "/", label: "Report" },
  { href: "/map", label: "Map" },
  { href: "/my-reports", label: "My Reports" },
] as const;
