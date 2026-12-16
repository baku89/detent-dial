// Freeze watchdog, worker side (see watchdog.ts). Runs on its own thread, so it
// notices when the page's heartbeats stop and posts what it knows to the log
// server: once when the page has been stuck for STALL_MS, again a while later
// (which paths are still spinning), and once more when it comes back.

const LOG_SERVER = 'http://localhost:4180'
/** Stuck this long while in front: a freeze. */
const STALL_MS = 3000
/** In the background the browser may hold timers for up to a minute. */
const HIDDEN_STALL_MS = 90_000
/** After the first report, update it once with how the counts went on. */
const FOLLOW_UP_MS = 10_000

type Counts = Record<string, number>
interface Beat {
	hidden: boolean
	counts: Counts
	recent: string[]
	context: Record<string, unknown>
}

let last: (Beat & {at: number}) | null = null
let marks: {counts: Counts; recent: string[]; at: number} | null = null
let stall: {id: string; since: number; followedUp: boolean} | null = null
/** The last report sent, so long frames that come in after it can be added to it. */
let sent: {id: string; incident: Record<string, unknown>; longFrames: unknown[]} | null = null

const pad = (n: number) => String(n).padStart(2, '0')
function stamp(d: Date) {
	return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`
}

/** How much each count grew from `a` to `b`, the busiest first. */
function growth(a: Counts, b: Counts): Record<string, number> {
	return Object.fromEntries(
		Object.entries(b)
			.map(([k, v]) => [k, v - (a[k] ?? 0)] as const)
			.filter(([, d]) => d > 0)
			.sort((x, y) => y[1] - x[1])
	)
}

function report(state: 'stuck' | 'still stuck' | 'recovered', now: number) {
	if (!last || !stall) return
	const stuckMs = now - last.at
	const incident = {
		id: stall.id,
		kind: 'freeze',
		time: new Date(last.at).toISOString(),
		note: `page ${state}: no heartbeat for ${(stuckMs / 1000).toFixed(1)} s`,
		freeze: {
			state,
			stuckMs,
			// Paths counted after the last heartbeat: these ran while the page was stuck.
			// Empty means the page was stuck somewhere no counter sees.
			whileStuck: marks ? growth(last.counts, marks.counts) : {},
			lastCountedMsAfterBeat: marks ? marks.at - last.at : null,
			recentBeforeStuck: last.recent,
			recentWhileStuck: marks?.recent ?? [],
			countsAtLastBeat: last.counts,
		},
		...last.context,
	}
	if (sent?.id !== stall.id) sent = {id: stall.id, incident, longFrames: []}
	else sent.incident = incident
	post()
}

function post() {
	if (!sent) return
	fetch(`${LOG_SERVER}/incident`, {
		method: 'POST',
		headers: {'Content-Type': 'application/json'},
		body: JSON.stringify({...sent.incident, longFrames: sent.longFrames}),
	}).catch(() => {})
}

addEventListener('message', (e: MessageEvent) => {
	const d = e.data
	const now = Date.now()
	if (d.t === 'beat') {
		if (stall) {
			report('recovered', now)
			stall = null
		}
		last = {hidden: d.hidden, counts: d.counts, recent: d.recent, context: d.context, at: now}
		marks = null
	} else if (d.t === 'marks') marks = {counts: d.counts, recent: d.recent, at: now}
	// Only a frame that ran into the last freeze reported belongs with it.
	else if (d.t === 'longFrame' && sent && Date.parse(d.frame.at) + d.frame.duration >= Date.parse(String(sent.incident.time))) {
		sent.longFrames.push(d.frame)
		post()
	}
})

setInterval(() => {
	if (!last) return
	const now = Date.now()
	const gap = now - last.at
	if (!stall) {
		if (gap < (last.hidden ? HIDDEN_STALL_MS : STALL_MS)) return
		stall = {id: `${stamp(new Date(last.at))}-freeze`, since: now, followedUp: false}
		report('stuck', now)
	} else if (!stall.followedUp && now - stall.since >= FOLLOW_UP_MS) {
		stall.followedUp = true
		report('still stuck', now)
	}
}, 500)
