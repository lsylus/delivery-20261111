import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { loadHostModule } from '../src/host-runtime.mjs'

test('a linked account plugin reuses the launcher module, with no plugin-local copy', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-host-anchor-'))
  try {
    const anchor = path.join(root, 'package.json')
    const pkg = path.join(root, 'node_modules/@test/host-service')
    await fs.mkdir(pkg, { recursive: true })
    await fs.writeFile(anchor, '{}')
    await fs.writeFile(path.join(pkg, 'package.json'), JSON.stringify({ type: 'module', exports: './index.mjs' }))
    await fs.writeFile(path.join(pkg, 'index.mjs'), 'export const identity = new WeakMap()')
    const ctx = { get: key => key === 'profileContext' ? { installAnchor: anchor } : undefined }
    const first = await loadHostModule(ctx, '@test/host-service')
    const second = await loadHostModule(ctx, '@test/host-service')
    assert.equal(first.identity, second.identity)
    const caller = {}; first.identity.set(caller, 'shared')
    assert.equal(second.identity.get(caller), 'shared')
    await assert.rejects(loadHostModule(ctx, '@test/missing-service'), { code: 'MODULE_NOT_FOUND' })
  } finally { await fs.rm(root, { recursive: true, force: true }) }
})

test('older hosts without a launcher anchor can still use installed dependencies', async () => {
  const module = await loadHostModule({}, '@deepseek-ai/schemastery')
  assert.equal(typeof module.default.object, 'function')
})
