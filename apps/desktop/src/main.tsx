import { createRoot } from 'react-dom/client'
import '@astryxdesign/core/reset.css'
import '@astryxdesign/core/astryx.css'
import '@astryxdesign/theme-neutral/theme.css'
import '@fontsource-variable/inter/index.css'
import { Theme } from '@astryxdesign/core'
import { neutralTheme } from '@astryxdesign/theme-neutral/built'
import { App } from './app/App'
import './style.css'

const root = document.getElementById('root')
if (!root) throw new Error('Missing React root')
createRoot(root).render(
  <Theme mode="system" theme={neutralTheme}>
    <App />
  </Theme>,
)
