export const THEMES = ["light", "dark", "system"] as const;
export type Theme = (typeof THEMES)[number];
export const THEME_COOKIE = "theme";
export const toTheme = (value: string | undefined): Theme => THEMES.find((t) => t === value) ?? "system";
