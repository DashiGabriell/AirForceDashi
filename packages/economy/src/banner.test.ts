import { describe, expect, it } from "vitest";
import {
  DEFAULT_SITE_BANNER,
  bannerFromRows,
  isBannerUrl,
  validateSiteBanner,
} from "./banner";

const on = { ...DEFAULT_SITE_BANNER, enabled: true };

describe("site banner", () => {
  it("starts disabled", () => {
    expect(validateSiteBanner({}).enabled).toBe(false);
  });

  it("normalises colours and trims texts", () => {
    expect(validateSiteBanner({ ...on, text: "  Beta aberto  ", bgColor: "#AA0000" })).toMatchObject({
      text: "Beta aberto",
      bgColor: "#aa0000",
    });
  });

  it.each([
    ["text", { text: "   " }],
    ["text", { text: "x".repeat(161) }],
    ["tag", { tag: "x".repeat(13) }],
    ["bgColor", { bgColor: "red" }],
    ["textColor", { textColor: "#fff" }],
    ["fontSize", { fontSize: 9 }],
    ["fontSize", { fontSize: 29 }],
    ["fontSize", { fontSize: "" }],
    ["effect", { effect: "boom" }],
    ["enabled", { enabled: "yes" }],
    ["buttonUrl", { buttonEnabled: true, buttonUrl: "" }],
    ["buttonLabel", { buttonEnabled: true, buttonUrl: "https://x.com", buttonLabel: " " }],
    ["buttonUrl", { buttonUrl: "javascript:alert(1)" }],
  ])("refuses a bad %s", (field, patch) => {
    expect(() => validateSiteBanner({ ...on, ...patch })).toThrow(`invalid:${field}`);
  });

  it("only lets web and mail links through", () => {
    for (const ok of ["https://discord.gg/abc", "http://exemplo.com/x?y=1", "mailto:a@b.com"]) {
      expect(isBannerUrl(ok)).toBe(true);
    }
    for (const no of ["javascript:alert(1)", "data:text/html,x", "//evil.com", "discord.gg/abc", "https://a b.com", "https://"]) {
      expect(isBannerUrl(no)).toBe(false);
    }
  });

  it("reads the saved row, and ignores a broken one", () => {
    expect(bannerFromRows([]).banner).toBeNull();
    expect(bannerFromRows([{ id: 1, config: on }]).banner?.enabled).toBe(true);
    expect(bannerFromRows([{ id: 1, config: { ...on, bgColor: "x" } }])).toEqual({
      banner: null,
      rejected: ["site_banner:1"],
    });
  });
});

describe("banner feedback button", () => {
  it("needs no link when it opens the form", () => {
    expect(validateSiteBanner({ ...on, buttonEnabled: true, buttonAction: "feedback" }).buttonAction).toBe("feedback");
    expect(() => validateSiteBanner({ ...on, buttonAction: "other" })).toThrow("invalid:buttonAction");
  });
});
