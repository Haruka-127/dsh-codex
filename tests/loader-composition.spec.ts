import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import Include, { parseEntryYaml, type PatchOptions } from '@deepseek-ai/cordis-plugin-include'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import LlmRuntime from '@deepseek-ai/dsh-llm'
import WebRuntime from '@deepseek-ai/dsh-web'
import * as OpenAICodex from '../src/index.ts'
import * as LegacyInvariant from '../src/invariant.ts'
import * as Tui from '../src/tui.ts'

let root: string | undefined
let context: Context | undefined

afterEach(async () => {
  await context?.fiber.dispose()
  context = undefined
  if (root !== undefined) await rm(root, { recursive: true, force: true })
  root = undefined
})

describe('OpenAI Codex real composition', () => {
  it('loads the legacy invariant companion without the retired service', async () => {
    const ctx = new Context()
    context = ctx
    await expect(ctx.plugin(LegacyInvariant)).resolves.toBeDefined()
  })

  it('loads through the Loader, exposes the catalog, and unregisters on disposal', async () => {
    root = await mkdtemp(join(tmpdir(), 'dsh-openai-codex-loader-'))
    const configPath = join(root, 'cordis.yml')
    await writeFile(configPath, [
      '- id: llm',
      "  name: 'test-llm-service'",
      '- id: web',
      "  name: 'test-web-service'",
      '- id: agent-default-model',
      '  name: test-default-model',
      '',
    ].join('\n'))
    const patches = parseEntryYaml(await readFile(new URL('../cordis.patch.yml', import.meta.url), 'utf8')) as PatchOptions[]
    patches.push({ id: 'llm-openai-codex', config: {
      contextWindow: 512_000,
      models: ['gpt-6-luna', 'gpt-6.1-terra'],
    } })

    const ctx = new Context()
    context = ctx
    ctx.baseUrl = pathToFileURL(root).href + '/'
    await ctx.plugin(Loader)
    ctx.loader.builtins.include = Include
    const modules = new Map<string, unknown>([
      ['test-llm-service', LlmRuntime],
      ['test-web-service', WebRuntime],
      ['test-default-model', { apply() {} }],
      ['dsh-codex', OpenAICodex],
      ['dsh-codex/tui', Tui],
    ])
    ctx.loader.internal = {
      version: 'v2',
      async import(specifier: string) {
        if (!modules.has(specifier)) throw new Error(`unexpected Loader import: ${specifier}`)
        return modules.get(specifier)
      },
    } as unknown as NonNullable<typeof ctx.loader.internal>
    await ctx.loader.create({
      name: 'cordis:include',
      config: { path: pathToFileURL(configPath).href, patches },
    })
    await ctx.loader.await()

    const entries = [...ctx.loader.entries()].map(candidate => candidate.options)
    expect(entries).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'agent-default-model', config: { provider: 'openai-codex', model: 'gpt-6.3-astra' } }),
      expect.objectContaining({ id: 'web', config: { searchProvider: 'openai-codex' } }),
      expect.objectContaining({ id: 'openai-codex-tui', name: 'dsh-codex/tui' }),
    ]))
    expect(ctx.llm.listProviders()).toEqual([{ id: 'openai-codex', name: 'OpenAI Codex' }])
    const models = await ctx.llm.listModels('openai-codex')
    expect(models.map(model => model.id)).toEqual(['gpt-6.1-terra', 'gpt-6-luna'])
    await expect(ctx.llm.resolveModelInfo('openai-codex', 'gpt-6-luna')).resolves.toMatchObject({
      context: { contextWindow: 512_000 },
    })

    const entry = [...ctx.loader.entries()].find(candidate => candidate.options.name === 'dsh-codex')
    if (entry === undefined) throw new Error('OpenAI Codex Loader entry missing')
    if (entry.fiber === undefined) throw new Error('OpenAI Codex plugin fiber missing')
    // A profile's config replaces the bundle config, so an omitted mode must still resolve to live.
    expect(OpenAICodex.Config(entry.options.config).searchMode).toBe('live')
    await entry.fiber.dispose()
    expect(ctx.llm.listProviders()).toEqual([])
  })
})
