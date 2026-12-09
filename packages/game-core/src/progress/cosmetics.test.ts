import { describe, expect, it } from "vitest";
import { normalizeEmblemId } from "./cosmetics";

describe("emblema do Hangar", () => {
  it("aceita os do código e os publicados no painel (emb_…)", () => {
    expect(normalizeEmblemId("signal")).toBe("signal");
    expect(normalizeEmblemId("emb_falcao")).toBe("emb_falcao");
  });

  it("qualquer outra coisa volta ao padrão", () => {
    expect(normalizeEmblemId("frm_ouro")).toBe("wing");
    expect(normalizeEmblemId("emb_")).toBe("wing");
    expect(normalizeEmblemId("emb_<script>")).toBe("wing");
    expect(normalizeEmblemId(undefined)).toBe("wing");
  });
});
