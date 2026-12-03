import { describe, expect, it } from "vitest";
import { loadConfig } from "./config";

const allowed = (origin: string) => loadConfig({}).allowedOrigins.test(origin);

describe("default browser origins", () => {
  it("allows localhost and the production site", () => {
    expect(allowed("http://localhost:5173")).toBe(true);
    expect(allowed("http://127.0.0.1:4173")).toBe(true);
    expect(allowed("https://airforcedashi.vercel.app")).toBe(true);
  });

  it("allows this project's Vercel previews", () => {
    expect(
      allowed("https://airforcedashi-git-main-gabriells-projects-e500fc5c.vercel.app"),
    ).toBe(true);
    expect(
      allowed("https://airforcedashi-abc123-gabriells-projects-e500fc5c.vercel.app"),
    ).toBe(true);
  });

  it("refuses any other Vercel site and look-alike hosts", () => {
    expect(allowed("https://evil.vercel.app")).toBe(false);
    expect(allowed("https://airforcedashi-evil.vercel.app")).toBe(false);
    expect(allowed("https://airforcedashi.vercel.app.evil.com")).toBe(false);
    expect(allowed("https://airforcedashi-x-otheruser.vercel.app")).toBe(false);
    expect(allowed("http://airforcedashi.vercel.app")).toBe(false);
  });

  it("ALLOWED_ORIGINS overrides the default", () => {
    const cfg = loadConfig({ ALLOWED_ORIGINS: "^https://only\\.example$" });
    expect(cfg.allowedOrigins.test("https://only.example")).toBe(true);
    expect(cfg.allowedOrigins.test("http://localhost:5173")).toBe(false);
  });
});
