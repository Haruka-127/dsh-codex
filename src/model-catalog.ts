import { readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Api, Model, Provider, ThinkingLevelMap } from "@earendil-works/pi-ai";
import { openaiCodexProvider } from "./oauth-provider.ts";
import type { ModelCatalogEntry } from "./tool-policy.ts";

/** Backend-authorized route, never offered for manual selection. */
export const OPENAI_CODEX_LUNA_RESERVE_MODEL = "gpt-reserve";

// Codex 0.177.4 picker order when no local catalog is available.
const bundledOrder = new Map([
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
].map((id, index) => [id, index]));

// Keep exact resolution for older sessions while following Codex's picker retirement.
const hiddenByDefault = new Set(["gpt-5.6-sol", "gpt-5.6-terra"]);
type CodexModel = Model<Api> & {
  codexVisible?: boolean;
  supportsFastMode?: boolean;
};

export function supportsOpenAICodexFastMode(model: CodexModel): boolean {
  return model.id !== OPENAI_CODEX_LUNA_RESERVE_MODEL && model.supportsFastMode !== false;
}

/** Codex retired GPT-5.5 and earlier for ChatGPT sign-in. */
export function isSupportedOpenAICodexModel(id: string): boolean {
  const version = /^gpt-(\d+)(?:\.(\d+))?(?:-|$)/u.exec(id);
  if (version === null) return true;
  const major = Number(version[1]);
  const minor = Number(version[2] ?? 0);
  return major > 5 || (major === 5 && minor >= 6);
}

function byPriority(priorities: ReadonlyMap<string, number>) {
  const rank = (model: CodexModel) => priorities.get(model.id) ?? Number.MAX_SAFE_INTEGER;
  return (a: CodexModel, b: CodexModel) => rank(a) - rank(b);
}

function isPickerModel(model: CodexModel): boolean {
  return model.id !== OPENAI_CODEX_LUNA_RESERVE_MODEL &&
    (model.codexVisible ?? !hiddenByDefault.has(model.id));
}

function supportedModels(models: readonly Model<Api>[]): readonly Model<Api>[] {
  const supported = (model: Model<Api>) => isSupportedOpenAICodexModel(model.id);
  return models.every(supported) ? models : models.filter(supported);
}

/** Only model metadata is shared with Codex; its credentials are never read. */
export function openAICodexModelsCachePath(): string {
  return process.env["DSH_CODEX_MODELS_CACHE"]?.trim() ||
    join(process.env["CODEX_HOME"]?.trim() || join(homedir(), ".codex"), "models_cache.json");
}

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown> : undefined;
}

function positiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

/** Only expose efforts that can be represented by the pi-ai adapter. */
function reasoningMetadata(levels: unknown): Pick<Model<Api>, "reasoning" | "thinkingLevelMap"> | undefined {
  if (!Array.isArray(levels)) return undefined;
  const efforts = new Set(levels.map(level => record(level)?.["effort"]));
  const thinkingLevelMap: ThinkingLevelMap = {};
  for (const level of ["minimal", "low", "medium", "high", "xhigh", "max"] as const) {
    thinkingLevelMap[level] = efforts.has(level) ? level : null;
  }
  thinkingLevelMap.off = efforts.has("none") || efforts.has("off") ? "none" : null;
  if (!efforts.has("minimal") && efforts.has("low")) thinkingLevelMap.minimal = "low";
  return { reasoning: Object.values(thinkingLevelMap).some(level => level !== null), thinkingLevelMap };
}

/** Merge Codex picker metadata without accepting transport settings or prices from disk. */
export function mergeOpenAICodexModels(
  bundled: readonly Model<Api>[],
  document: unknown
): readonly CodexModel[] {
  const available = supportedModels(bundled);
  const entries = record(document)?.["models"];
  const transport = available[0];
  if (!Array.isArray(entries) || transport === undefined) return available;
  const models = new Map<string, CodexModel>(available.map(model => [model.id, model]));
  const priorities = new Map<string, number>();
  for (const value of entries) {
    const entry = record(value);
    const id = entry?.["slug"];
    const contextWindow = entry?.["context_window"];
    if (!entry || typeof id !== "string" || !isSupportedOpenAICodexModel(id) ||
      id === OPENAI_CODEX_LUNA_RESERVE_MODEL || priorities.has(id) ||
      !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(id)) continue;
    const existing = models.get(id);
    const tiers = entry["service_tiers"];
    const fastMode = Array.isArray(tiers)
      ? { supportsFastMode: tiers.some(tier => record(tier)?.["id"] === "priority") }
      : {};
    if ((entry["visibility"] === "hide" || entry["visibility"] === "none") && existing) {
      models.set(id, { ...existing, ...fastMode, codexVisible: false });
      priorities.set(id, Number.MAX_SAFE_INTEGER);
      continue;
    }
    if (entry["visibility"] !== "list" || !positiveInteger(contextWindow)) continue;
    const modalities = entry["input_modalities"];
    const input: ("text" | "image")[] = Array.isArray(modalities)
      ? modalities.filter((item): item is "text" | "image" => item === "text" || item === "image")
      : existing?.input ?? ["text", "image"];
    if (!input.includes("text")) continue;
    const priority = entry["priority"];
    priorities.set(id, typeof priority === "number" && Number.isSafeInteger(priority) ? priority : Number.MAX_SAFE_INTEGER);
    models.set(id, {
      ...(existing ?? {
        id,
        api: transport.api,
        provider: transport.provider,
        baseUrl: transport.baseUrl,
        // A newly discovered model must not inherit another model's price or compatibility flags.
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        reasoning: true,
      }),
      ...fastMode,
      codexVisible: true,
      name: typeof entry["display_name"] === "string" && entry["display_name"].trim()
        ? entry["display_name"] : existing?.name ?? id,
      contextWindow,
      maxTokens: Math.min(existing?.maxTokens ?? 128_000, contextWindow),
      input,
      ...reasoningMetadata(entry["supported_reasoning_levels"]),
    });
  }
  if (priorities.size === 0) return available;
  return [...models.values()].sort(byPriority(priorities));
}

/** Reload changed metadata without invalidating in-flight request snapshots. */
export class OpenAICodexModelCatalog {
  private signature: string | undefined;
  private current: readonly CodexModel[];
  private readonly bundled: readonly Model<Api>[];

  constructor(
    bundled: readonly Model<Api>[],
    private readonly filename = openAICodexModelsCachePath()
  ) {
    this.bundled = supportedModels(bundled);
    this.current = this.bundled;
  }

  getModels(): readonly CodexModel[] {
    try {
      const stat = statSync(this.filename);
      if (!stat.isFile() || stat.size > 10 * 1024 * 1024) return this.current;
      const signature = `${stat.ino}:${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}`;
      if (signature === this.signature) return this.current;
      const document: unknown = JSON.parse(readFileSync(this.filename, "utf8").replace(/^\uFEFF/, ""));
      const next = mergeOpenAICodexModels(this.bundled, document);
      if (next !== this.bundled) this.current = next;
      this.signature = signature;
    } catch {
      // Missing, unreadable, or partially rewritten cache. Keep the last usable snapshot.
    }
    return this.current;
  }
}

/** Use pi-ai's own model definitions, including pricing and transcript capabilities. */
export function createOpenAICodexModelProvider(requestFetch?: typeof globalThis.fetch): Provider {
  const provider = openaiCodexProvider(requestFetch);
  const bundled = provider.getModels().toSorted(byPriority(bundledOrder));
  const catalog = new OpenAICodexModelCatalog(bundled);
  let previous: readonly CodexModel[] | undefined;
  let snapshot: readonly CodexModel[] = [];
  function getModels() {
    const models = catalog.getModels();
    if (models !== previous) {
      const luna = models.find(model => model.id === "gpt-6-luna");
      snapshot = !luna || models.some(model => model.id === OPENAI_CODEX_LUNA_RESERVE_MODEL)
        ? models
        : [...models, { ...luna, id: OPENAI_CODEX_LUNA_RESERVE_MODEL, name: "Luna Reserve" }];
      previous = models;
    }
    return snapshot;
  }
  return { ...provider, getModels, getAllModels: getModels };
}

/** Return a detached copy of the picker catalog for settings and model discovery. */
export function openAICodexModelCatalog(
  provider: Provider = createOpenAICodexModelProvider()
): readonly ModelCatalogEntry[] {
  return provider.getModels().filter(isPickerModel).map(model => ({
    id: model.id,
    name: model.name,
    contextWindow: model.contextWindow,
    ...(!supportsOpenAICodexFastMode(model) ? { supportsFastMode: false } : {}),
  }));
}
