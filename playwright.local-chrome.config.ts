import base from "./playwright.config";

// Runs the suite in the installed Google Chrome instead of Playwright's
// bundled Chromium: `pnpm exec playwright test -c playwright.local-chrome.config.ts`
const config = {
  ...base,
  reporter: [["list"]],
  use: { ...base.use, channel: "chrome" },
  projects: base.projects!.map((p) => ({
    ...p,
    use: { ...p.use, channel: "chrome" },
  })),
};

export default config;
