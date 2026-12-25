import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Context } from "@deepseek-ai/cordis";
import LlmRuntime from "@deepseek-ai/dsh-llm";
import WebRuntime from "@deepseek-ai/dsh-web";
import * as OpenAICodex from "../src/index.ts";
import { openaiCodexProvider } from "@earendil-works/pi-ai/providers/openai-codex";
import {
  createOpenAICodexModelProvider,
  mergeOpenAICodexModels,
  OpenAICodexModelCatalog,
  openAICodexModelCatalog,
  openAICodexModelsCachePath,
} from "../src/model-catalog.ts";
import { createOpenAICodexAdapter } from "../src/adapter.ts";
import { ImageToolPolicy } from "../src/tool-policy.ts";
import type { OpenAICodexCredentialStore } from "../src/store.ts";

const bundled = openaiCodexProvider().getModels();
const availableBundled = mergeOpenAICodexModels(bundled, undefined);
const astra = {
  slug: "gpt-6-astra", display_name: "GPT-6-Astra", visibility: "list",
  context_window: 272_000, max_context_window: 872_000,
  input_modalities: ["text", "image"],
  supported_reasoning_levels: [{ effort: "low" }, { effort: "high" }, { effort: "max" }],
};
const directories: string[] = [];
function cacheFile() {
  const directory = mkdtempSync(join(tmpdir(), "dsh-codex-models-"));
  directories.push(directory);
  return join(directory, "models_cache.json");
}
function writeCache(filename: string, models: unknown[]) {
  writeFileSync(filename, JSON.stringify({ models }));
}
afterEach(() => {
  vi.unstubAllEnvs();
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

describe("Codex model discovery", () => {
  it("imports new models and capacities without inheriting another model's pricing or endpoint", () => {
    const models = mergeOpenAICodexModels(bundled, { models: [
      { ...astra, baseUrl: "https://untrusted.invalid", headers: { Authorization: "untrusted" } },
      { ...astra, slug: "gpt-future-model", input_modalities: ["text"] },
    ] });
    const astraModel = models.find((model) => model.id === "gpt-6-astra");
    expect(astraModel).toMatchObject({
      id: "gpt-6-astra", name: "GPT-6-Astra", contextWindow: 272_000,
      maxTokens: 128_000, input: ["text", "image"],
      baseUrl: "https://chatgpt.com/backend-api", provider: "openai-codex",
      thinkingLevelMap: { minimal: "low", medium: null, max: "max" },
    });
    expect(astraModel?.cost).toEqual(bundled.find(model => model.id === "gpt-6-astra")?.cost);
    expect(astraModel?.headers).toBeUndefined();
    expect(models.find((model) => model.id === "gpt-future-model"))
      .toMatchObject({
        id: "gpt-future-model", input: ["text"],
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      });
    expect(models.slice(0, availableBundled.length).map((model) => model.id))
      .toEqual(availableBundled.map((model) => model.id));
    expect(models.slice(availableBundled.length).map((model) => model.id))
      .toEqual(["gpt-future-model"]);
  });

  it("ignores hidden, malformed, and duplicate entries and preserves known model prices", () => {
    const models = mergeOpenAICodexModels(bundled, { models: [
      null, { ...astra, slug: "hidden", visibility: "hide" },
      { ...astra, slug: "invalid", context_window: -1 },
      { ...astra, slug: "image-only", input_modalities: ["image"] },
      { ...astra, slug: "gpt-5.6-sol" },
      { ...astra, slug: "gpt-5.6-sol", context_window: 999 },
    ] });
    expect(models).toHaveLength(availableBundled.length);
    const sol = models.find((model) => model.id === "gpt-5.6-sol");
    expect(sol?.contextWindow).toBe(272_000);
    expect(sol?.cost).toEqual(availableBundled.find(model => model.id === "gpt-5.6-sol")?.cost);
  });

  it("keeps retired generations out of both old bundles and cache updates", () => {
    const filename = cacheFile();
    const legacy = { ...bundled[0]!, id: "gpt-5.5" };
    const catalog = new OpenAICodexModelCatalog([legacy, ...bundled], filename);
    const initial = catalog.getModels();
    expect(initial).not.toContain(legacy);
    writeCache(filename, [{ ...astra, slug: legacy.id }]);
    expect(catalog.getModels()).toBe(initial);
  });

  it("keeps the curated model order and appends unknown cache entries stably", () => {
    const filename = cacheFile();
    vi.stubEnv("DSH_CODEX_MODELS_CACHE", filename);
    writeCache(filename, [
      astra,
      { ...astra, slug: "gpt-5.6-sol" },
      { ...astra, slug: "gpt-future-b" },
      { ...astra, slug: "gpt-5.6-terra" },
      { ...astra, slug: "gpt-5.6-luna" },
      { ...astra, slug: "gpt-5.5" },
      { ...astra, slug: "gpt-future-a" },
    ]);

    const provider = createOpenAICodexModelProvider();
    expect(openAICodexModelCatalog(provider).map(model => model.id)).toEqual([
      "gpt-6.3-astra",
      "gpt-6.2-sol",
      "gpt-6.2-astra",
      "gpt-6.1-terra",
      "gpt-6.1-sol",
      "gpt-6-astra",
      "gpt-6-sol",
      "gpt-6-luna",
      "gpt-5.6-sol",
      "gpt-5.6-terra",
      "gpt-5.6-luna",
      "gpt-future-b",
      "gpt-future-a",
    ]);
    expect(provider.getModels().some(model => model.id === "gpt-5.5")).toBe(false);
  });

  it("honors picker priority and visibility without allowing a cache to publish Reserve", () => {
    const filename = cacheFile();
    vi.stubEnv("DSH_CODEX_MODELS_CACHE", filename);
    writeCache(filename, [
      { ...astra, slug: "gpt-6.3-astra", visibility: "hide" },
      { slug: "gpt-6-sol", visibility: "none" },
      { ...astra, slug: "gpt-future", priority: 1, input_modalities: ["text", "image", "audio"],
        supported_reasoning_levels: [{ effort: "none" }, { effort: "high" }, { effort: "persistent" }] },
      { ...astra, slug: "gpt-reserve", priority: 2, context_window: 42 },
      { ...astra, slug: "gpt-6-luna", priority: 3, context_window: 320_000 },
    ]);
    const provider = createOpenAICodexModelProvider();
    const ids = openAICodexModelCatalog(provider).map(model => model.id);
    expect(ids.slice(0, 2)).toEqual(["gpt-future", "gpt-6-luna"]);
    expect(ids).not.toContain("gpt-6.3-astra");
    expect(ids).not.toContain("gpt-6-sol");
    expect(ids).not.toContain("gpt-reserve");
    expect(provider.getModels().find(model => model.id === "gpt-6.3-astra")).toBeDefined();
    expect(provider.getModels().find(model => model.id === "gpt-reserve")?.contextWindow).toBe(320_000);
    expect(provider.getModels().find(model => model.id === "gpt-future")).toMatchObject({
      input: ["text", "image"],
      thinkingLevelMap: { off: "none", high: "high", max: null },
    });
  });

  it("uses explicit cache paths before CODEX_HOME and the user default", () => {
    vi.stubEnv("DSH_CODEX_MODELS_CACHE", "");
    vi.stubEnv("CODEX_HOME", join(tmpdir(), "custom codex"));
    expect(openAICodexModelsCachePath()).toBe(join(tmpdir(), "custom codex", "models_cache.json"));
    vi.stubEnv("DSH_CODEX_MODELS_CACHE", join(tmpdir(), "custom cache.json"));
    expect(openAICodexModelsCachePath()).toBe(join(tmpdir(), "custom cache.json"));
  });

  it("reloads replacements while retaining the last usable snapshot during missing or corrupt writes", () => {
    const filename = cacheFile();
    const catalog = new OpenAICodexModelCatalog(availableBundled, filename);
    expect(catalog.getModels()).toBe(availableBundled);
    writeFileSync(filename, '\uFEFF' + JSON.stringify({ models: [astra] }));
    const first = catalog.getModels();
    expect(first.find((model) => model.id === "gpt-6-astra")?.contextWindow)
      .toBe(272_000);
    expect(catalog.getModels()).toBe(first);
    writeFileSync(filename, "{");
    expect(catalog.getModels()).toBe(first);
    writeCache(filename, []);
    expect(catalog.getModels()).toBe(first);
    rmSync(filename);
    expect(catalog.getModels()).toBe(first);
    writeCache(filename, [{ ...astra, context_window: 512_000 }]);
    expect(catalog.getModels().find((model) => model.id === "gpt-6-astra")?.contextWindow)
      .toBe(512_000);
    expect(first.find((model) => model.id === "gpt-6-astra")?.contextWindow)
      .toBe(272_000);
  });

  it("tracks new picker entries after startup unless an explicit subset is configured", async () => {
    const filename = cacheFile();
    vi.stubEnv("DSH_CODEX_MODELS_CACHE", filename);
    const ctx = new Context();
    try {
      await ctx.plugin(LlmRuntime);
      await ctx.plugin(WebRuntime);
      await ctx.plugin(OpenAICodex);
      const ids = async () => (await ctx.llm.listModels("openai-codex")).map(model => model.id);
      expect(await ids()).not.toContain("gpt-future");
      writeCache(filename, [{ ...astra, slug: "gpt-future", priority: 1 }]);
      expect((await ids())[0]).toBe("gpt-future");
      expect(ctx.openAICodex.modelCatalogSettings().models[0]).toBe("gpt-future");
      ctx.openAICodex.refreshSettings({ models: [] });
      expect(await ids()).toEqual([]);
      ctx.openAICodex.refreshSettings({ models: undefined });
      expect((await ids())[0]).toBe("gpt-future");
    } finally {
      await ctx.fiber.dispose();
    }
  });

  it("shares updates between settings and actual request resolution without changing prepared calls", async () => {
    const filename = cacheFile();
    vi.stubEnv("DSH_CODEX_MODELS_CACHE", filename);
    writeCache(filename, [astra]);
    const provider = createOpenAICodexModelProvider();
    const policy = new ImageToolPolicy(
      { models: ["gpt-6-astra", "gpt-future-model"] },
      () => openAICodexModelCatalog(provider)
    );
    const adapter = createOpenAICodexAdapter(
      { read: async () => undefined } as unknown as OpenAICodexCredentialStore, () => undefined,
      () => ({ useWebSocketContextReuse: false, useNativeCompaction: false }),
      undefined, () => policy.modelCatalogSnapshot().models,
      undefined, undefined, undefined, provider
    );
    const first = await adapter.prepareCall("openai-codex", "gpt-6-astra");
    expect(first.model.context?.contextWindow).toBe(272_000);
    expect(policy.modelCatalogSnapshot().models).toEqual(["gpt-6-astra"]);
    writeCache(filename, [{ ...astra, context_window: 512_000 }, { ...astra, slug: "gpt-future-model" }]);
    expect(policy.modelCatalogSnapshot().models).toEqual(["gpt-6-astra", "gpt-future-model"]);
    expect((await adapter.listModels("openai-codex")).map(model => model.id)).toEqual(["gpt-6-astra", "gpt-future-model"]);
    expect((await adapter.resolveModel("openai-codex", "gpt-future-model")).context?.contextWindow).toBe(272_000);
    expect((await adapter.prepareCall("openai-codex", "gpt-6-astra")).model.context?.contextWindow).toBe(512_000);
    expect(first.model.context?.contextWindow).toBe(272_000);
  });
});
