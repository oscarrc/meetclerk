function clean(text) {
  return text
    .replace(/\[\d+:\d\d(?::\d\d)?\]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function classify(segments) {
  const groups = { points: [], decisions: [], tasks: [], questions: [] }
  // Whisper can split a sentence across multiple audio segments.
  const transcript = segments.map((s) => s.text.trim()).join(' ')
  const seen = new Set()
  for (const sentence of sentences.segment(transcript)) {
    const text = clean(sentence.segment)
    if (!text || seen.has(text)) continue
    seen.add(text)
    if (/[?¿？]/u.test(text)) groups.questions.push(text)
    else if (
      /\b(decided|approved|agreed|settled on|confirmed|decidimos|acordamos|aprobamos)\b/i.test(text) &&
      !/\b(not|never|no)\b/i.test(text)
    )
      groups.decisions.push(text)
    else if (
      /\b(will(?! not)|needs? to|action item|todo|assigned|tenemos que|voy a|deberíamos)\b|['’]ll\b/i.test(
        text,
      )
    )
      groups.tasks.push(text)
    else groups.points.push(text)
  }
  return groups
}

function taskRow(text) {
  const assignment = text.match(
    /^([\p{Lu}][\p{L}'’-]*(?: [\p{Lu}][\p{L}'’-]*)?) (?:will|needs to) (.+)$/u,
  )
  const named = assignment && !/^(I|We|They|You|He|She|It|This|That|There)$/i.test(assignment[1])
  let task = named ? assignment[2] : text
  const due = task.match(
    / (?:by|para) ((?:next |el )?(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|tomorrow|today|tonight|mañana|hoy|lunes|martes|miércoles|jueves|viernes|sábado|domingo|\d{4}-\d{2}-\d{2}))[.!]?$/i,
  )
  if (due) task = task.slice(0, due.index)
  task = task[0].toUpperCase() + task.slice(1).replace(/\.$/, '')
  const cells = [task, named ? assignment[1] : '—', due ? due[1] : '—']
  return '| ' + cells.map((cell) => cell.replaceAll('|', '\\|')).join(' | ') + ' |'
}

const sentences = new Intl.Segmenter(undefined, { granularity: 'sentence' })
function excerpt(markdown = '') {
  for (const raw of markdown.split('\n')) {
    if (/^\s*(?:#|\||```|AI overview$|Highlights$|Decisions$|Open questions$|Action items$)/i.test(raw))
      continue
    const text = clean(
      raw
        .replace(/^\s*[-•*>]+\s+/, '')
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .replace(/\*\*|`/g, ''),
    )
    if (text) return sentences.segment(text).containing(0).segment.trim()
  }
  return ''
}

function formatSummary(groups, generated = [], lead = '') {
  const sentence = excerpt(lead)
  const intro =
    sentence && sentence.split(/\s+/).length <= 24
      ? sentence
      : groups.decisions[0] || groups.points[0] || groups.tasks[0] || groups.questions[0]
  const sections = intro ? [intro] : []
  const points = [
    ...new Set(
      generated
        .flatMap((note) => note.split('\n'))
        .map((line) => clean(line.replace(/^\s*(?:[-*•]|\d+\.)\s+/, '')))
        .filter((line) => line && !/^(?:#|```)/.test(line)),
    ),
  ]
  function bullets(title, items) {
    if (items.length)
      sections.push('### ' + title + '\n\n' + items.map((item) => '- ' + item).join('\n'))
  }
  bullets(
    'Key points',
    points.length ? points : groups.points.filter((point) => point !== intro).slice(0, 8),
  )
  bullets('Decisions', groups.decisions)
  if (groups.tasks.length)
    sections.push(
      [
        '### Action items',
        '',
        '| Task | Owner | Due |',
        '| --- | --- | --- |',
        ...groups.tasks.map(taskRow),
      ].join('\n'),
    )
  bullets('Open questions', groups.questions)
  return sections.join('\n\n') || 'No speech detected.'
}
module.exports = { classify, formatSummary, excerpt }
