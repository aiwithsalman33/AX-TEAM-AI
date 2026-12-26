import base from "./playwright.config";

/** Makes the pictures in public/guide with invented people. Run `npm run build` first. */
const config = { ...base, testMatch: "guide.shots.ts" };
export default config;
