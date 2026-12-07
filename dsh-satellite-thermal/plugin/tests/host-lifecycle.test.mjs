import test from 'node:test'
import assert from 'node:assert/strict'
import { apply } from '../src/index.mjs'

test('the thermal Host can unload and reload without stale HTTP or Agent registrations', async () => {
  const routes = new Map(), fetchRoutes = new Map(), workspaces = new Map()
  const config = { serviceUrl: { get: () => 'http://127.0.0.1:8790' }, connectMcp: { get: () => false } }
  const register = (table, key, value) => {
    assert.equal(table.has(key), false, `duplicate registration: ${key}`)
    table.set(key, value)
    return () => table.delete(key)
  }
  for (let generation = 0; generation < 3; generation++) {
    const effects = []
    const ctx = {
      fiber: {},
      effect: fn => { const dispose = fn(); effects.push(dispose); return dispose },
      settings: { configure: () => () => {} },
      credentials: { resolve: async () => undefined },
      webServer: { register: route => register(routes, `${route.kind}:${route.path}`, route) },
      inject: (deps, callback) => {
        assert.equal(deps.includes('skills'), false, 'installing the thermal plugin must not register public Skills')
        if (deps[0] === 'agentWorkspaces') callback({
          effect: ctx.effect,
          agentWorkspaces: { register: entry => register(workspaces, entry.id, entry) },
        })
      },
      connection: { fetch: { register: route => ctx.effect(() => register(fetchRoutes, route.path, route)) } },
    }
    await apply(ctx, config)
    assert.equal(routes.size, 2)
    assert.equal(fetchRoutes.size, 3)
    assert.equal(workspaces.size, 1)
    for (const dispose of effects.reverse()) await dispose?.()
    assert.equal(routes.size, 0)
    assert.equal(fetchRoutes.size, 0)
    assert.equal(workspaces.size, 0)
  }
})
