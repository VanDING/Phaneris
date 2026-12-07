const anytimeGreetings = [
  'hello', 'glad', 'listening', 'together', 'share', 'howAreYou', 'attention', 'yourPace',
  'start', 'mulling', 'newIdea', 'untangle', 'question', 'smallStep', 'unfinished',
  'firstLine', 'perspective', 'curious', 'brainstorm', 'compare', 'nextStep', 'discovery',
] as const

const timeGreetings = {
  late: ['late', 'lateNote'],
  morning: ['morning', 'morningStart'],
  afternoon: ['afternoon', 'afternoonIdea'],
  evening: ['evening', 'eveningChat'],
} as const

type GreetingKey = typeof anytimeGreetings[number] | typeof timeGreetings[keyof typeof timeGreetings][number]

// Keep the draw when a recent empty session is reopened or appears in two panels.
const maxRememberedSessions = 128
const sessionGreetings = new Map<string, GreetingKey>()
const drawnGreetings = new Set<GreetingKey>()
let previousGreeting: GreetingKey | undefined

export function getNewSessionGreeting(sessionId: string): GreetingKey {
  const remembered = sessionGreetings.get(sessionId)
  if (remembered) return remembered

  const hour = new Date().getHours()
  const period = hour < 5 ? 'late' : hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening'
  const timed = timeGreetings[period]
  const eligible = [...anytimeGreetings, ...timed]
  let choices = eligible.filter(key => !drawnGreetings.has(key))
  if (!previousGreeting && Math.random() < .5) {
    choices = [timed[0], 'glad']
  } else if (choices.length === 0) {
    drawnGreetings.clear()
    choices = eligible.filter(key => key !== previousGreeting)
  }

  const key = choices[Math.floor(Math.random() * choices.length)]!
  drawnGreetings.add(key)
  previousGreeting = key
  if (sessionGreetings.size >= maxRememberedSessions) {
    const oldest = sessionGreetings.keys().next().value
    if (oldest !== undefined) sessionGreetings.delete(oldest)
  }
  sessionGreetings.set(sessionId, key)
  return key
}

export function getGreetingNameParts(displayName: string, language: string) {
  let name = displayName.trim()
  if (!name) return { before: '', after: '' }

  if (language === 'ja' && !/(さん|さま|様|ちゃん|くん|君|先生|氏|先輩)$/u.test(name)) name += 'さん'
  const comma = language === 'zh-Hans' ? '，' : language === 'ja' ? '、' : ', '
  return { before: name + comma, after: comma + name }
}
