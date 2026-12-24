import timing from '../src/chapters.json' with { type: 'json' }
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
const recorderCrop = '830:90:684:1138'
crop('recording-1840', 'recorder', recorderCrop)
crop('timeline-1840', 'library', '1390:690:370:168')
crop('notes-1840', 'editor', '938:418:434:300')

// Stop before the pointer moves over the recorder to end the session.
const { marks } = timing
const start = marks.recording.at + 0.4
execFileSync('ffmpeg', [
  '-y',
  '-loglevel',
  'error',
  '-ss',
  String(start),
  '-i',
  'public/media/tour-1840.mp4',
  '-t',
  String(marks.recording.focus - start),
  '-vf',
  'crop=' + recorderCrop,
  '-an',
  '-c:v',
  'libx264',
  '-pix_fmt',
  'yuv420p',
  '-crf',
  '15',
  '-g',
  '10',
  '-bf',
  '0',
  '-movflags',
  '+faststart',
  'public/media/recorder.mp4',
])

execFileSync('ffmpeg', [
  '-y',
  '-loglevel',
  'error',
  '-ss',
  String(marks.timeline.at - 1.4),
  '-i',
  'public/media/tour-1840.mp4',
  '-frames:v',
  '1',
  '-vf',
  'crop=800:332:452:232',
  '-q:v',
  '96',
  'public/media/retention.webp',
])
