import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { createRequire } from 'node:module'
import { build } from 'esbuild'
import { workspaceEntry, registerWorkspace } from '../src/workspace.mjs'

const requireWeb = createRequire(new URL('../../web/package.json', import.meta.url))

test('Agent discovery uses one descriptor on the Host and both generations of browser slots', async () => {
  const built = await build({ entryPoints: [new URL('../src/client.jsx', import.meta.url).pathname.replace(/^\/(?=[A-Za-z]:)/, '')], bundle: true, write: false, format: 'cjs', platform: 'node', external: ['react'] })
  const module = { exports: {} }
  vm.runInNewContext(built.outputFiles[0].text, { module, exports: module.exports, require: requireWeb, URLSearchParams })
  const registrations = []
  const ctx = { effect: fn => fn(), connection: { rpc: {} }, sidebarRightTabs: { register: () => () => {} }, sidebarRight: {}, slots: {
    inject: (_, fn) => fn(), register: (def, body) => { registrations.push({ def, body }); return () => {} },
  } }
  module.exports.apply(ctx)
  const nav = registrations.find(({ def }) => def.name === 'custom.agent.nav').def
  const panel = registrations.find(({ def }) => def.name === 'custom.agent.workspace').def
  assert.deepEqual(JSON.parse(JSON.stringify(nav.metadata)), workspaceEntry)
  assert.equal(nav.id, workspaceEntry.id)
  assert.equal(panel.key, workspaceEntry.key)
  assert.equal(nav.label.agentWorkspace, nav.metadata)
  assert.equal(typeof nav.label, 'function')
  // The installed old slot runtime discards metadata; the label remains discoverable.
  const legacyNavigation = { id: nav.id, label: nav.label }
  assert.equal(legacyNavigation.label.agentWorkspace.key, panel.key)
})

test('optional Host registration waits on old hosts and releases entries before plugin reload', () => {
  let activate
  registerWorkspace({ inject: (deps, callback) => { assert.deepEqual(deps, ['agentWorkspaces']); activate = callback } })
  // No registry exists on the old Agent host; optional injection does not block apply.
  const catalog = new Map(), disposers = []
  const scope = { effect: fn => disposers.push(fn()), agentWorkspaces: { register: entry => {
    assert.equal(catalog.has(entry.id), false)
    catalog.set(entry.id, entry)
    return () => catalog.delete(entry.id)
  } } }
  activate(scope)
  assert.equal(catalog.get(workspaceEntry.id), workspaceEntry)
  disposers.pop()()
  assert.equal(catalog.size, 0)
  activate(scope)
  assert.equal(catalog.size, 1)
  disposers.pop()()
})
