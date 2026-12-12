"use client";
import { useEffect, useRef } from "react";
import { toast } from "sonner";
import type { ActionResult } from "@/server/action-result";

/** Toast the outcome of a useActionState action once per result; call onSuccess after success. */
export function useActionFeedback(state: ActionResult<unknown> | null, onSuccess?: () => void) {
  const cb = useRef(onSuccess);
  useEffect(() => { cb.current = onSuccess; });
  useEffect(() => {
    if (!state) return;
    if (state.ok) {
      toast.success(state.message ?? "Saved");
      cb.current?.();
    } else if (!state.fieldErrors) toast.error(state.error);
  }, [state]);
  return state && !state.ok ? state.fieldErrors ?? {} : {};
}

/** Run a one-off action (archive/delete/merge) with toasts. */
export async function runAction(p: Promise<ActionResult<unknown>>): Promise<boolean> {
  const r = await p;
  if (r.ok) toast.success(r.message ?? "Done");
  else toast.error(r.error);
  return r.ok;
}
