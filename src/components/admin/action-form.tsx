"use client";

import { useActionState, useEffect, type ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

type State = { ok: boolean; message: string } | null;

/** Small wrapper: a form bound to a server action that toasts the result. */
export function ActionForm({
  action,
  children,
  submit,
  variant = "outline",
  hidden,
  className,
  confirm,
}: {
  action: (prev: State, f: FormData) => Promise<State>;
  children?: ReactNode;
  submit: string;
  variant?: "default" | "outline" | "destructive" | "secondary";
  hidden?: Record<string, string>;
  className?: string;
  confirm?: string;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  useEffect(() => {
    if (state) (state.ok ? toast.success : toast.error)(state.message);
  }, [state]);
  return (
    <form
      action={formAction}
      className={className}
      onSubmit={(e) => {
        if (confirm && !window.confirm(confirm)) e.preventDefault();
      }}
    >
      {hidden && Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      {children}
      <Button type="submit" size="sm" variant={variant} disabled={pending}>
        {pending ? "…" : submit}
      </Button>
    </form>
  );
}
