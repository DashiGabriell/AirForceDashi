import { describe, expect, it } from "vitest";
import { createApiApp } from "./app";

async function allowOrigin(origin: string): Promise<string | null> {
  const { app } = createApiApp(undefined, { persist: null });
  const res = await app.request("/health", { headers: { origin } });
  return res.headers.get("access-control-allow-origin");
}

describe("API CORS origins", () => {
  it("allows localhost, production and this project's previews", async () => {
    expect(await allowOrigin("http://localhost:5173")).toBe("http://localhost:5173");
    expect(await allowOrigin("https://airforcedashi.vercel.app")).toBe(
      "https://airforcedashi.vercel.app",
    );
    const preview = "https://airforcedashi-git-main-gabriells-projects-e500fc5c.vercel.app";
    expect(await allowOrigin(preview)).toBe(preview);
  });

  it("refuses other Vercel sites", async () => {
    expect(await allowOrigin("https://evil.vercel.app")).toBeNull();
    expect(await allowOrigin("https://airforcedashi-x-otheruser.vercel.app")).toBeNull();
  });
});
