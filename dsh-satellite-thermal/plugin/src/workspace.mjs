// Share one identity between the Agent Host catalog and browser slot discovery.
export const workspaceEntry = {
  id: 'custom-satellite-thermal',
  plugin: 'custom-satellite-thermal',
  key: 'satellite-thermal',
  name: { zh: '热设计', en: 'Thermal Design' },
  order: 21,
  defaultVisible: true,
}

// Older slot hosts retain label properties while dropping metadata.
export const workspaceLabel = Object.assign(() => workspaceEntry.name.en, { agentWorkspace: workspaceEntry })

export function registerWorkspace(ctx) {
  return ctx.inject(['agentWorkspaces'], scope => {
    scope.effect(() => scope.agentWorkspaces.register(workspaceEntry))
  })
}
