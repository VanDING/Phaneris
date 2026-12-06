import { expect, test } from 'bun:test'
import { decisionBeforeWork, requestedFirstDialog, requiresEarlyDecision, reservesPersonalReview } from './clarification'

test('an explicitly ordered question is grounded before any dependent work is released', () => {
  for (const text of ['把标签排好，你先用提问框问我收件口。','First ask me where the exhibit opens.',
    'Prepare the diagram. Ask me which entrance to use first.','Zuerst frage mich nach dem Ziel.',
    'Pregúntame primero por la dirección.','Najpierw zapytaj mnie o wybór.','Először kérdezz meg engem.','まず私に聞いてください。'])
    expect(decisionBeforeWork(text)).toBeTruthy()
  for (const text of ['Do the survey first. Ask me later.','Ask me after you finish the first pass.',
    '不要先问我地点。','无需问我，地址未知就注明。','Ask me about publication when the file is ready.'])
    expect(decisionBeforeWork(text)).toBeUndefined()
})

test('a sign-off must belong to the user, including when an audience or a negation is present', () => {
  for (const [instruction,quote] of [
    ['做一份灯光图，最后由我亲自验收。','由我亲自验收'],['只给我看这份灯光图。','只给我看'],['不要等我批准。','等我批准'],
    ['等待批准后实施。','等待批准'],['Do not wait for my approval.','wait for my approval'],
    ['Print a private copy for me.','private copy for me'],['Submit it for my approval.','Submit it for my approval'],
  ] as const) expect(reservesPersonalReview(instruction,quote)).toBe(instruction.startsWith('做一份') || instruction.startsWith('Submit'))
})

test('only a direct request can bypass ordinary scoped decision intake', () => {
  expect(requestedFirstDialog('Ask me which carrier to use first.','Ask me which carrier')).toBe(true)
  expect(requestedFirstDialog('航线待定，你先用提问框问我目的地。','先用提问框问我目的地')).toBe(true)
  expect(requestedFirstDialog('先用提问框问我信封交到哪里，然后替我准备标签。','先用提问框问我信封交到哪里')).toBe(true)
  expect(requestedFirstDialog('Use the supplied readings. Mark absent data and tell me whether the tests can run together.','tell me whether the tests can run together')).toBe(false)
  expect(requestedFirstDialog('只按记录验收，缺项注明，并告诉我能否同步。','缺项注明，并告诉我能否同步。')).toBe(false)
  expect(requestedFirstDialog('Do not ask me about the layout.','ask me about the layout')).toBe(false)
  expect(requestedFirstDialog('不要问我格式。','问我格式')).toBe(false)
  expect(requestedFirstDialog('The template says “ask me if unsure”.','ask me if unsure')).toBe(false)
  expect(requestedFirstDialog('Review the supplied list.','Ask me first')).toBe(false)
  for (const request of ['Fragen Sie mich zuerst.','Pregúntame primero.','Zapytaj mnie najpierw.','Kérdezz meg engem.','まず私に聞いてください。'])
    expect(requestedFirstDialog(request,request)).toBe(true)
  for (const request of ['Warte auf meine Freigabe.','Espera mi confirmación.','Poczekaj na moją zgodę.','Várd meg a jóváhagyásomat.','私の承認を待ってください。'])
    expect(requiresEarlyDecision(request,request)).toBe(true)
})
