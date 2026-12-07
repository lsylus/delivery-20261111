import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'

// Account profiles can link a newly installed package outside their own home.
// Resolve shared services from the launcher's anchor, preserving host identity
// even before that account's package-resolution generation has refreshed.
export async function loadHostModule(ctx, specifier) {
  const anchor = ctx.get?.('profileContext')?.installAnchor
  if (anchor) return import(pathToFileURL(createRequire(anchor).resolve(specifier)).href)
  // Published older hosts do not expose profileContext.
  return import(specifier)
}
