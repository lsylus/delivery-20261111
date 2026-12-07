/** Validate an iframe request before writing to the current native draft. */
export function thermalDraft(data, sessionId, draft = '') {
  if (!sessionId) throw new Error('请先创建或选择 DSH 会话。')
  if (data?.sessionId !== undefined && data.sessionId !== sessionId) throw new Error('会话已切换，请重新打开热设计面板。')
  if (data?.type !== 'satellite-thermal:chat' || typeof data.projectId !== 'string' || !data.projectId
    || !Number.isInteger(data.revision) || data.revision < 0 || typeof data.prompt !== 'string'
    || !data.prompt.trim() || data.prompt.length > 20000) throw new Error('热项目或问题内容无效。')
  const selection = {}
  for (const key of ['componentId', 'faceId', 'linkId', 'boundaryId', 'caseId', 'environment']) {
    if (typeof data.selection?.[key] === 'string') selection[key] = data.selection[key].slice(0, 200)
  }
  return `${draft}${draft ? '\n\n' : ''}热建模项目 ${data.projectId}，修订 ${data.revision}，选择 ${JSON.stringify(selection)}。请先读取 satellite_thermal 的项目与标准参数，修改前检查修订号。\n${data.prompt.trim()}`
}
