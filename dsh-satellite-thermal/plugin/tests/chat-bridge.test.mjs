import test from 'node:test'
import assert from 'node:assert/strict'
import { thermalDraft } from '../src/chat-bridge.mjs'
const request = { type: 'satellite-thermal:chat', sessionId: 'session-a', projectId: 'project-a', revision: 4,
  selection: { componentId: 'component-a', faceId: 'face-a', untrustedField: 'ignored' }, prompt: '核查热参数' }
test('thermal transfer preserves the draft and includes the actual project revision', () => {
  const draft = thermalDraft(request, 'session-a', '原有问题')
  assert.match(draft, /原有问题\n\n热建模项目 project-a，修订 4/)
  assert.match(draft, /component-a/)
  assert.doesNotMatch(draft, /untrustedField/)
})
test('undefined and changed sessions are rejected instead of writing to a different draft', () => {
  assert.throws(() => thermalDraft(request, undefined), /选择 DSH 会话/)
  assert.throws(() => thermalDraft(request, 'session-b'), /会话已切换/)
})
test('invalid revisions, blank prompts and oversized messages receive errors', () => {
  for (const invalid of [{ revision: -1 }, { revision: 1.5 }, { prompt: '  ' }, { prompt: 'x'.repeat(20001) }]) {
    assert.throws(() => thermalDraft({ ...request, ...invalid }, 'session-a'), /内容无效/)
  }
})
