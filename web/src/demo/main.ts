// Detent Dial demo: improvise knobs with different feels and parameter types.
// UI built with Tweeq (github.com/baku89/tweeq).
// Copyright 2026 Baku Hashimoto. MIT.

import {createPinia} from 'pinia'
import {vTooltip} from 'tweeq'
import {createApp} from 'vue'

import App from './App.vue'
import {activePreset, connected, dial, sim, transportName} from './store'
import {startWatchdog} from './watchdog'

const app = createApp(App)
app.use(createPinia())
app.directive('tooltip', vTooltip)
app.mount('#app')

// Posts a "freeze" incident to the log server if the page stops responding.
startWatchdog(() => ({
	feel: activePreset.value,
	simulated: !!sim.value,
	transport: transportName.value,
	connected: connected.value,
	lastStateMillis: dial.state?.millis ?? null,
	protocolVersion: dial.info?.protocolVersion ?? null,
}))
