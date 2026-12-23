import { execFileSync } from 'node:child_process'
function crop(source: string, name: string, rect: string) {
  execFileSync('ffmpeg', [
    '-y',
    '-loglevel',
    'error',
    '-i',
    'public/media/' + source + '.webp',
    '-vf',
    'crop=' + rect,
    '-q:v',
    '95',
    'public/media/' + name + '.webp',
  ])
}
crop('summary-1840', 'decisions', '1060:550:434:302')
crop('transcript-1840', 'passage', '960:524:430:305')
crop('search-1840', 'result', '1056:350:392:458')
crop('calendar-1840', 'agenda', '1320:824:434:188')
crop('recording-1840', 'recorder', '830:90:684:1138')
crop('timeline-1840', 'library', '1390:690:370:168')
crop('notes-1840', 'editor', '938:418:434:300')
