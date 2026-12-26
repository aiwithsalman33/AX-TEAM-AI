import { type ComponentProps, type ReactNode, useId } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";

function Wrapper({ id, label, hint, children }: { id: string; label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && <p id={`${id}-hint`} className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

type Common = { label: string; hint?: string };

export function Field({ label, hint, ...props }: Common & ComponentProps<typeof Input>) {
  const id = useId();
  return <Wrapper id={id} label={label} hint={hint}><Input id={id} aria-describedby={hint && `${id}-hint`} {...props} /></Wrapper>;
}

export function TextField({ label, hint, ...props }: Common & ComponentProps<typeof Textarea>) {
  const id = useId();
  return <Wrapper id={id} label={label} hint={hint}><Textarea id={id} rows={3} aria-describedby={hint && `${id}-hint`} {...props} /></Wrapper>;
}

export type Option = { value: string | number; label: string };

export function SelectField({ label, hint, options, placeholder, ...props }: Common & { options: Option[]; placeholder?: string } & Omit<ComponentProps<typeof NativeSelect>, "size">) {
  const id = useId();
  return (
    <Wrapper id={id} label={label} hint={hint}>
      <NativeSelect id={id} className="w-full" aria-describedby={hint && `${id}-hint`} {...props}>
        {placeholder !== undefined && <NativeSelectOption value="">{placeholder}</NativeSelectOption>}
        {options.map((o) => <NativeSelectOption key={o.value} value={o.value}>{o.label}</NativeSelectOption>)}
      </NativeSelect>
    </Wrapper>
  );
}

export function CheckField({ label, ...props }: { label: string } & ComponentProps<"input">) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" className="size-4 accent-primary" {...props} />
      {label}
    </label>
  );
}
