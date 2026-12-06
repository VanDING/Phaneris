import { expect, test } from 'bun:test'
import type { AssignmentView } from '@phaneris/session-tools-core/task-delegation-contracts'
import { deriveStage } from './stage'

test('an earlier completed result cannot hide an amended assignment that has failed', () => {
  const first: AssignmentView = { id:'first', taskId:'inventory', state:'completed', definitionVersion:1,
    requirementIds:[], createdAt:1, updatedAt:2 }
  const second: AssignmentView = { ...first, id:'second', state:'failed', definitionVersion:2 }
  expect(deriveStage({assignments:[first,second],definitionVersion:2})).toBe('failed')
  expect(deriveStage({assignments:[first],definitionVersion:2})).toBe('intake')
  expect(deriveStage({assignments:[{...first,state:'running'}],definitionVersion:2})).toBe('running')
  expect(deriveStage({assignments:[{...first,result:{definitionVersion:2,manifestRevision:1,
    source:{sessionId:'worker',messageId:'revised'},outputs:[]}}],definitionVersion:2})).toBe('candidate_result')
  expect(deriveStage({assignments:[{...first,recoveryRequired:true}],definitionVersion:2})).toBe('needs_user')
})
