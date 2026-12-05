"use client";

import { useActionState, type ReactNode } from "react";
import { idleState, type ActionState } from "@/server/result";

export function ActionForm({
  action,
  children,
  className,
}: {
  action: (prev: ActionState, formData: FormData) => Promise<ActionState>;
  children: ReactNode;
  className?: string;
}) {
  const [state, formAction, pending] = useActionState(action, idleState);
  return (
    <form action={formAction} className={className}>
      {state.error ? (
        <p className="banner" role="alert">
          {state.error}
        </p>
      ) : null}
      <fieldset disabled={pending} className="plain">
        {children}
      </fieldset>
    </form>
  );
}
