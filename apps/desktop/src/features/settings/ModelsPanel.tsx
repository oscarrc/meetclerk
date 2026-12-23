import { Card, Selector } from '@astryxdesign/core'
import { Languages, Mic } from 'lucide-react'
import type { AppState, Run } from '../../shared/types'
import { Setting } from '../../components/Setting'
import { Models } from '../models/Models'

const languages = [
  { value: 'auto', label: 'Automatic' },
  { value: 'en', label: 'English' },
  { value: 'es', label: 'Spanish' },
  { value: 'fr', label: 'French' },
  { value: 'de', label: 'German' },
  { value: 'it', label: 'Italian' },
  { value: 'pt', label: 'Portuguese' },
  { value: 'ja', label: 'Japanese' },
  { value: 'zh', label: 'Chinese' },
]

export function ModelsPanel({ data, run }: { data: AppState; run: Run }) {
  return (
    <>
      <h3>Models</h3>
      <Models data={data} run={run} />
      <h3>Language</h3>
      <Card className="prefs-box" padding={0}>
        <Setting
          icon={Mic}
          label="Spoken language"
          description="Choose the language used in your meetings."
        >
          <Selector
            label="Spoken language"
            isLabelHidden
            width={192}
            options={languages}
            value={data.settings.language}
            onChange={(language) => run('configure', { language })}
          />
        </Setting>
        {data.settings.summarizer.startsWith('qwen') && (
          <Setting
            icon={Languages}
            label="Overview language"
            description="Automatic follows the language of the transcript."
          >
            <Selector
              label="Overview language"
              isLabelHidden
              width={192}
              options={languages}
              value={data.settings.summaryLanguage || 'auto'}
              onChange={(summaryLanguage) => run('configure', { summaryLanguage })}
            />
          </Setting>
        )}
      </Card>
    </>
  )
}
