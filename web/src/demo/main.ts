// Detent Dial demo: improvise knobs with different feels and parameter types.
// UI built with Tweeq (github.com/baku89/tweeq).
// Copyright 2026 Baku Hashimoto. GPL-3.0-or-later.

import {createPinia} from 'pinia'
import {vTooltip} from 'tweeq'
import {createApp} from 'vue'

import App from './App.vue'

const app = createApp(App)
app.use(createPinia())
app.directive('tooltip', vTooltip)
app.mount('#app')
