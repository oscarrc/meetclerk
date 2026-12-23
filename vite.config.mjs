import { defineConfig } from 'vite'
export default defineConfig({
  build: {
    rolldownOptions: {
      onwarn(warning, warn) {
        if (
          warning.code === 'MODULE_LEVEL_DIRECTIVE' &&
          warning.message.includes('use client') &&
          (warning.message.includes('@astryxdesign/') || warning.message.includes('lucide-react/'))
        )
          return
        warn(warning)
      },
    },
  },
})
