import { CalendarCheck2 } from "lucide-react";

export const Logo = () => (
  <span className="flex items-center gap-2.5 font-semibold">
    <span className="grid size-9 place-items-center rounded-xl bg-primary text-primary-foreground"><CalendarCheck2 className="size-5" aria-hidden /></span>
    Team management
  </span>
);
