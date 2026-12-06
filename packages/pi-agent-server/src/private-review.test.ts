import { expect, test } from 'bun:test'
import { PrivateReviewAttempts } from './private-review'

test('private review uses real receipts across context refreshes and isolates targets and new foreground runs', () => {
  const attempts = new PrivateReviewAttempts()
  const review = {action:'review',taskId:'inventory'}
  const note = {action:'review',taskId:'note'}
  attempts.record('private', review, 'Missing quotation')
  attempts.record('private', note, 'Missing quotation')
  attempts.record('private', review, 'Missing quotation')
  expect(attempts.blocker('private')).toBeUndefined()
  attempts.record('private', {action:'inspect',taskId:'inventory'})
  attempts.record('private', review, 'Missing quotation')
  expect(attempts.blocker('private')).toBe('Missing quotation')
  expect(attempts.blocker('foreground')).toBeUndefined()
  attempts.record('private', review)
  expect(attempts.blocker('private')).toBeUndefined()
  for (let index=0;index<6;index++) attempts.record('next-private',review,'Missing passage '+index)
  expect(attempts.blocker('next-private')).toBe('Missing passage 5')
  attempts.record('new-private',review,'Missing passage 1')
  expect(attempts.blocker('new-private')).toBeUndefined()
})
