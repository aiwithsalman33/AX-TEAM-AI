"use client";

import { createContext, type ComponentProps, type FormEvent, type ReactNode, useContext, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useHydrated } from "@/components/use-hydrated";
import type { Action } from "@/lib/action";

const CloseDialog = createContext<(() => void) | null>(null);

type ButtonStyle = Pick<ComponentProps<typeof Button>, "variant" | "size">;

/** Runs a server action, keeps the input after an error and shows the result. */
export function ActionForm({
  action, submit, children, className = "grid gap-4", keepValues = false, confirm, buttonClassName, variant, size,
}: {
  action: Action; submit: ReactNode; children?: ReactNode; className?: string;
  /** For forms that edit something, so they do not reset after saving. */
  keepValues?: boolean; confirm?: string; buttonClassName?: string;
} & ButtonStyle) {
  const hydrated = useHydrated();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  const close = useContext(CloseDialog);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // A ref, because a second click can arrive before the button is disabled.
    if (busy.current || (confirm && !window.confirm(confirm))) return;
    busy.current = true;
    const form = event.currentTarget;
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const data = new FormData(form, submitter);
    start(async () => {
      try {
        const result = await action(null, data);
        setError(result && !result.ok ? result.message : null);
        if (result?.ok) {
          // A temporary password is shown once, so it stays until dismissed.
          const secret = result.message.includes("password:");
          toast.success(result.message, secret ? { duration: Infinity, closeButton: true } : undefined);
          if (!keepValues) form.reset();
          close?.();
        }
      } catch {
        setError("The server could not be reached. Check your connection and try again.");
      } finally {
        busy.current = false;
      }
    });
  }

  return (
    <form onSubmit={onSubmit} className={className}>
      {children}
      {error && <p role="alert" className="text-sm whitespace-normal text-destructive">{error}</p>}
      {submit && (
        <Button type="submit" disabled={!hydrated || pending} aria-busy={pending} variant={variant} size={size} className={buttonClassName}>
          {submit}
        </Button>
      )}
    </form>
  );
}

/** A single button that runs an action with fixed values. */
export function ActionButton({ values = {}, children, ...props }: {
  action: Action; values?: Record<string, string>; children: ReactNode; confirm?: string; buttonClassName?: string;
} & ButtonStyle) {
  return (
    <ActionForm {...props} submit={children} className="contents">
      {Object.entries(values).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
    </ActionForm>
  );
}

export function FormDialog({ trigger, title, description, children, variant = "outline", size = "sm" }: {
  trigger: ReactNode; title: string; description?: string; children: ReactNode;
} & ButtonStyle) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button variant={variant} size={size}>{trigger}</Button></DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className={description ? undefined : "sr-only"}>{description ?? title}</DialogDescription>
        </DialogHeader>
        <CloseDialog value={() => setOpen(false)}>{children}</CloseDialog>
      </DialogContent>
    </Dialog>
  );
}
