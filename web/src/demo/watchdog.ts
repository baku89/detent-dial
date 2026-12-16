// Freeze watchdog. The page sends a heartbeat to a worker four times a second;
// if the beats stop while the page is in front, the worker (on its own thread,
// so it keeps running) posts a "freeze" incident to the log server: what the
// page was doing, and which counted paths kept running while it was stuck.
// The library counts its busy paths through setProbe; the page adds its own.

import {setProbe} from '../lib'

const BEAT_MS = 250
/** The last keys counted, oldest first: what the page did just before it stuck. */
const RECENT = 64

/** A frame this long is worth reporting. */
const LONG_FRAME_MS = 1000

interface LongFrameScript {
	invoker: string
	invokerType: string
	sourceURL: string
	sourceFunctionName: string
	sourceCharPosition: number
	duration: number
	forcedStyleAndLayoutDuration: number
	pauseDuration: number
}
interface LongFrame extends PerformanceEntry {
	blockingDuration: number
	renderStart: number
	styleAndLayoutStart: number
	scripts: LongFrameScript[]
}

const ms = (v: number) => Math.round(v)
function describe(e: LongFrame) {
	const end = e.startTime + e.duration
	return {
		at: new Date(performance.timeOrigin + e.startTime).toISOString(),
		duration: ms(e.duration),
		blocking: ms(e.blockingDuration),
		// Time spent before rendering (scripts and tasks), in rendering, and in style and layout.
		beforeRender: e.renderStart ? ms(e.renderStart - e.startTime) : ms(e.duration),
		render: e.renderStart ? ms(end - e.renderStart) : 0,
		styleAndLayout: e.styleAndLayoutStart ? ms(end - e.styleAndLayoutStart) : 0,
		scripts: [...e.scripts]
			.sort((a, b) => b.duration - a.duration)
			.slice(0, 8)
			.map(x => ({
				duration: ms(x.duration),
				forcedLayout: ms(x.forcedStyleAndLayoutDuration),
				invoker: x.invoker,
				type: x.invokerType,
				source: `${x.sourceURL.replace(location.origin, '')}:${x.sourceCharPosition} ${x.sourceFunctionName}`,
			})),
	}
}

const counts: Record<string, number> = {}
const recent: string[] = new Array(RECENT)
let total = 0
let worker: Worker | null = null

function recentKeys(): string[] {
	const out: string[] = []
	for (let i = Math.max(0, total - RECENT); i < total; i++) out.push(recent[i % RECENT])
	return out
}

/** Count one pass of a path. Cheap: a stuck page may call this millions of times. */
export function mark(key: string) {
	counts[key] = (counts[key] ?? 0) + 1
	recent[total % RECENT] = key
	total++
	// While the page is stuck no timer runs, so also report from here now and then.
	if (total % 4096 === 0) worker?.postMessage({t: 'marks', counts: {...counts}, recent: recentKeys()})
}

export function startWatchdog(context: () => Record<string, unknown>) {
	if (worker || typeof Worker === 'undefined') return
	worker = new Worker(new URL('./watchdog.worker.ts', import.meta.url), {type: 'module'})
	setProbe(mark)
	const beat = () =>
		worker?.postMessage({
			t: 'beat',
			hidden: document.hidden,
			counts: {...counts},
			recent: recentKeys(),
			context: {...context(), url: location.href, userAgent: navigator.userAgent},
		})
	beat()
	window.setInterval(beat, BEAT_MS)
	// A tab in the background has its timers slowed: tell the worker at once.
	document.addEventListener('visibilitychange', beat)
	// Frames that took over a second, with what ran in them (Chrome's Long
	// Animation Frames): sent once the page is back, to go with the freeze report.
	try {
		new PerformanceObserver(list => {
			for (const e of list.getEntries() as LongFrame[]) {
				if (e.duration < LONG_FRAME_MS) continue
				worker?.postMessage({t: 'longFrame', frame: describe(e)})
			}
		}).observe({type: 'long-animation-frame', buffered: true})
	} catch {
		// Not in this browser.
	}
	// Animation frames: they stop when the page is stuck, and also when it is hidden.
	const frame = () => {
		mark('frame')
		requestAnimationFrame(frame)
	}
	requestAnimationFrame(frame)
}
