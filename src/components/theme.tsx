"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { useSyncExternalStore } from "react";
import { type Theme, THEME_COOKIE, toTheme } from "@/lib/theme";
import { cn } from "cn";

const CHANGED = "theme-changed";
const subscribe = (run: () => void) => {
  window.addEventListener(CHANGED, run);
  return () => window.removeEventListener(CHANGED, run);
};
const saved = () => toTheme(document.cookie.split("; ").find((c) => c.startsWith(`${THEME_COOKIE}=`))?.split("=")[1]);

function setTheme(theme: Theme) {
  document.cookie = `${THEME_COOKIE}=${theme}; path=/; max-age=31536000; samesite=lax`;
  const dark = theme === "dark" || (theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
  window.dispatchEvent(new Event(CHANGED));
}

const CHOICES: [Theme, string, typeof Sun][] = [["light", "Light", Sun], ["dark", "Dark", Moon], ["system", "Device", Monitor]];

export function ThemeChoice() {
  const theme = useSyncExternalStore<Theme | null>(subscribe, saved, () => null);
  return (
    <div role="radiogroup" aria-label="Theme" className="grid gap-3 sm:grid-cols-3">
      {CHOICES.map(([value, label, Icon]) => (
        <button
          key={value} type="button" role="radio" aria-checked={theme === value} onClick={() => setTheme(value)}
          className={cn("flex items-center gap-2.5 rounded-lg border bg-card px-4 py-3 text-sm font-medium hover:bg-muted", theme === value && "border-primary bg-accent text-accent-foreground ring-1 ring-primary hover:bg-accent")}
        >
          <Icon className="size-4" aria-hidden />{label}
        </button>
      ))}
    </div>
  );
}

/** Switches between light and dark. */
export function ThemeToggle() {
  return (
    <button
      type="button" aria-label="Switch between light and dark theme" title="Light or dark theme"
      onClick={() => setTheme(document.documentElement.classList.contains("dark") ? "light" : "dark")}
      className="grid size-9 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
    >
      <Moon className="size-4.5 dark:hidden" aria-hidden /><Sun className="size-4.5 not-dark:hidden" aria-hidden />
    </button>
  );
}
