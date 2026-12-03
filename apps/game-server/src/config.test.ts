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

describe("operations config", () => {
  it("has safe defaults", () => {
    const c = loadConfig({});
    expect(c).toMatchObject({ drainSec: 300, maxConnsPerIp: 12, maxConns: 500, trustProxy: false, statsSec: 600 });
    expect(loadConfig({ NODE_ENV: "production" }).trustProxy).toBe(true);
  });

  it("reads and clamps the env", () => {
    const c = loadConfig({
      DRAIN_SECONDS: "5000",
      MAX_CONNS_PER_IP: "0",
      MAX_CONNS: "abc",
      TRUST_PROXY: "0",
      STATS_SECONDS: "0",
      NODE_ENV: "production",
    });
    expect(c).toMatchObject({ drainSec: 900, maxConnsPerIp: 1, maxConns: 500, trustProxy: false, statsSec: 0 });
    expect(loadConfig({ DRAIN_SECONDS: "0" }).drainSec).toBe(0);
  });
});
