import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  detectCompatibility,
  DSH_PLUGIN_API_PACKAGES,
  evaluateCompatibility,
  SUPPORTED_DSH_PLUGIN_API_VERSION,
  SUPPORTED_NODE_RANGE,
  SUPPORTED_PI_AI_VERSION,
} from '../src/compatibility.ts'

const compatiblePackages = {
  '@deepseek-ai/dsh-llm': SUPPORTED_DSH_PLUGIN_API_VERSION,
  '@deepseek-ai/dsh-llm-pi-ai': SUPPORTED_DSH_PLUGIN_API_VERSION,
  '@earendil-works/pi-ai': SUPPORTED_PI_AI_VERSION,
} as const

describe('compatibility contract', () => {
  it('keeps the package dependencies aligned with the supported runtime versions', () => {
    const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
      engines: { dsh: string; node: string }
      dependencies: Record<string, string>
      peerDependencies: Record<string, string>
      devDependencies: Record<string, string>
    }
    expect(manifest.engines).toEqual({ dsh: `^${SUPPORTED_DSH_PLUGIN_API_VERSION}`, node: SUPPORTED_NODE_RANGE })
    const runtime = { ...manifest.dependencies, ...manifest.peerDependencies }
    expect([...DSH_PLUGIN_API_PACKAGES].sort()).toEqual(
      Object.keys(runtime).filter(name => name.startsWith('@deepseek-ai/dsh-')).sort(),
    )
    for (const group of ['dependencies', 'peerDependencies', 'devDependencies'] as const) {
      for (const [name, version] of Object.entries(manifest[group])) {
        if (!name.startsWith('@deepseek-ai/dsh-') && name !== '@earendil-works/pi-ai') continue
        const supported = name === '@earendil-works/pi-ai' ? SUPPORTED_PI_AI_VERSION : SUPPORTED_DSH_PLUGIN_API_VERSION
        expect(version, `${group}.${name}`).toBe(group === 'peerDependencies' ? `^${supported}` : supported)
      }
    }
  })

  it.each([
    ['@deepseek-ai/dsh-llm', '0.2.3-alpha.3'],
    ['@deepseek-ai/dsh-llm-pi-ai', '0.2.3-alpha.3'],
    ['@earendil-works/pi-ai', '1.6.0'],
  ] as const)('rejects the previous runtime version of %s', (name, version) => {
    const report = evaluateCompatibility({
      nodeVersion: 'v24.22.3',
      packageVersions: { ...compatiblePackages, [name]: version },
    })
    expect(report.status).toBe('incompatible')
    expect(report.packages[name]).toMatchObject({ installed: version, status: 'incompatible' })
  })

  it('evaluates the declared Node, DSH API, and pi-ai versions as compatible', () => {
    const report = evaluateCompatibility({ nodeVersion: 'v24.22.3', packageVersions: compatiblePackages })
    expect(report).toEqual({
      schemaVersion: 1,
      status: 'compatible',
      node: { supported: SUPPORTED_NODE_RANGE, installed: 'v24.22.3', status: 'compatible' },
      packages: {
        '@deepseek-ai/dsh-llm': { supported: SUPPORTED_DSH_PLUGIN_API_VERSION, installed: SUPPORTED_DSH_PLUGIN_API_VERSION, status: 'compatible' },
        '@deepseek-ai/dsh-llm-pi-ai': { supported: SUPPORTED_DSH_PLUGIN_API_VERSION, installed: SUPPORTED_DSH_PLUGIN_API_VERSION, status: 'compatible' },
        '@earendil-works/pi-ai': { supported: SUPPORTED_PI_AI_VERSION, installed: SUPPORTED_PI_AI_VERSION, status: 'compatible' },
      },
    })
  })

  it.each([
    ['v22.19.0', 'incompatible'],
    ['v24.22.2', 'incompatible'],
    ['v24.22.3-rc.1', 'incompatible'],
    ['v24.22.3', 'compatible'],
    ['v25.99.0', 'incompatible'],
    ['v26.13.0', 'incompatible'],
    ['v26.13.1', 'compatible'],
    ['v27.0.0', 'compatible'],
  ])('evaluates Node %s as %s', (nodeVersion, status) => {
    expect(evaluateCompatibility({ nodeVersion, packageVersions: compatiblePackages }).node.status).toBe(status)
  })

  it('marks a known version mismatch incompatible', () => {
    const report = evaluateCompatibility({
      nodeVersion: 'v24.22.3',
      packageVersions: { ...compatiblePackages, '@earendil-works/pi-ai': '0.82.2' },
    })
    expect(report.status).toBe('incompatible')
    expect(report.packages['@earendil-works/pi-ai']).toMatchObject({ installed: '0.82.2', status: 'incompatible' })
  })

  it('keeps missing metadata unknown rather than claiming compatibility', () => {
    const report = evaluateCompatibility({ nodeVersion: 'not-a-node-version', packageVersions: {} })
    expect(report.status).toBe('unknown')
    expect(report.node.status).toBe('unknown')
    expect(report.packages['@deepseek-ai/dsh-llm'].installed).toBeNull()
  })

  it('supports injected package metadata without reading paths or credentials', async () => {
    const report = await detectCompatibility({
      nodeVersion: 'v26.13.1',
      readPackageVersion: async name => compatiblePackages[name],
    })
    expect(report.status).toBe('compatible')
    expect(JSON.stringify(report)).not.toMatch(/node_modules|Users|token|credential/iu)
  })
})
