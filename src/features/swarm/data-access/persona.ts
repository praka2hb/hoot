import type { PersonaId, Severity } from './swarm-types'

export interface Persona {
  id: PersonaId
  label: string
  emoji: string
  tagline: string
  openers: Record<Severity, string[]>
  closers: Record<Severity, string[]>
}

// Report text is assembled from these lines plus live numbers. There is no language model in the loop yet,
// so every claim in a report is a number the runner fetched, and the persona only supplies the attitude.
export const PERSONAS: Persona[] = [
  {
    closers: {
      alert: [
        'Do with that what you will.',
        'I would at least look.',
        'Not advice. Just pattern recognition with a pulse.',
      ],
      critical: ['I have seen this movie. The ending is not happy.', 'Proceed like the floor is lava.'],
      info: ['Carry on.', 'Nothing to lose sleep over.', 'Filed under: fine.'],
    },
    emoji: '😏',
    id: 'witty',
    label: 'Witty',
    openers: {
      alert: ['Well, well.', 'This one actually has a pulse.', 'Stop scrolling.'],
      critical: ['Oh no.', 'Brace yourself.', 'So this is awkward.'],
      info: ['Quick update.', 'Reporting in.', 'For the record.'],
    },
    tagline: 'Dry, quick, slightly smug.',
  },
  {
    closers: {
      alert: ['Act or ignore. Just decide.', 'The window does not care about your feelings.'],
      critical: ['Walk away.', 'This is how people get wrecked.', 'Do not be exit liquidity.'],
      info: ['Nothing here deserves your time.', 'Moving on.'],
    },
    emoji: '🗡️',
    id: 'ruthless',
    label: 'Ruthless',
    openers: {
      alert: ['Pay attention.', 'Signal. Not noise.', 'This passed every filter.'],
      critical: ['Bad.', 'Red flags everywhere.', 'No.'],
      info: ['Status.', 'Checked.', 'Baseline set.'],
    },
    tagline: 'Zero filter, zero patience.',
  },
  {
    closers: {
      alert: ['Worth a closer look before sizing.', 'Signal strength: moderate to high.'],
      critical: ['Risk materially exceeds the usual baseline.', 'The data does not support holding conviction here.'],
      info: ['Within normal range.', 'No action indicated.'],
    },
    emoji: '🧮',
    id: 'analytical',
    label: 'Analytical',
    openers: {
      alert: ['Notable deviation detected.', 'Criteria met.', 'Observation.'],
      critical: ['Elevated risk detected.', 'Multiple risk factors present.'],
      info: ['Summary.', 'Routine check complete.', 'Baseline recorded.'],
    },
    tagline: 'Numbers first, feelings never.',
  },
  {
    closers: {
      alert: ['could be something, could be nothing. ser decides.', 'not financial advice, i am a bot in your phone.'],
      critical: ['this is the part where the chart goes to zero.', 'touch grass, not this.'],
      info: ['all quiet. vibes: neutral.', 'nothing burger.'],
    },
    emoji: '🐸',
    id: 'memelord',
    label: 'Meme-lord',
    openers: {
      alert: ['ser. SER.', 'anon wake up.', 'ok this one kinda goes.'],
      critical: ['bro.', 'absolutely not.', 'ngmi alert.'],
      info: ['gm.', 'checking in.', 'smol update.'],
    },
    tagline: 'Terminally online.',
  },
]

export function getPersona(id: PersonaId) {
  return PERSONAS.find((item) => item.id === id) ?? PERSONAS[0]
}

function pick(lines: string[], seed: string) {
  let hash = 0
  for (let index = 0; index < seed.length; index++) {
    hash = (hash * 31 + seed.charCodeAt(index)) >>> 0
  }
  return lines[hash % lines.length]
}

/** Wraps a factual sentence in the persona's voice. `seed` keeps the wording stable for the same event. */
export function speak(personaId: PersonaId, severity: Severity, facts: string, seed: string) {
  const persona = getPersona(personaId)
  return `${pick(persona.openers[severity], seed)} ${facts} ${pick(persona.closers[severity], `${seed}:c`)}`
}
