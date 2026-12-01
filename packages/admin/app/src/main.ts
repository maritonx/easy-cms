import '@fontsource-variable/anuphan'
import { createApp } from 'vue'
import App from './App.vue'
import { refreshCounts } from './lib/counts'
import { setMessages } from './lib/i18n'
import { loadSession } from './lib/session'
import { settings } from './lib/settings'
import { installStudio } from './lib/studio'
import { applyBrand, applyTheme } from './lib/theme'
import { router } from './router'
import './styles.css'

// Before mounting, so the first paint already has the right colors.
applyTheme()
applyBrand()
setMessages(settings.messages)

createApp(App).use(router).mount('#app')

installStudio(async () => {
  await loadSession()
  void refreshCounts({ fresh: true })
})
