// Flight recorder: keeps the last 30 s of State and a timeline of what the page
// did, freezes them into an incident when the device drops off (or on demand),
// stores incidents in IndexedDB and posts them to the local log server
// (npm run logs) so the firmware developer gets them without any hand work.
// Copyright 2026 Baku Hashimoto. GPL-3.0-or-later.

import {ref, shallowRef} from 'vue'

import type {State} from '../lib'
import {SAMPLE_FIELDS, SampleRing, summarize, type Incident, type TimelineEvent} from './incident'

declare const __BUILD__: string

export const LOG_SERVER = 'http://localhost:4180'
const KEEP = 50
const TIMELINE_MAX = 600

export interface Stored {
	id: string
	delivered: boolean
	/** File name on the log server, once delivered. */
	file: string
	incident: Incident
}

/** Newest first. */
export const incidents = shallowRef<Stored[]>([])
/** null = not tried yet */
export const serverUp = ref<boolean | null>(null)

const ring = new SampleRing()
let timeline: TimelineEvent[] = []

export function recordState(s: State) {
	ring.push(s)
}

export function recordEvent(kind: string, data: Record<string, unknown> = {}) {
	timeline.push({t: new Date().toISOString(), kind, ...data})
	if (timeline.length > TIMELINE_MAX) timeline = timeline.slice(-TIMELINE_MAX * 0.8)
}

/** Start a new recording (a new connection): old samples belong to another device run. */
export function resetSamples() {
	ring.clear()
}

export interface Context {
	feel: string
	simulated: boolean
	transport: string
	info: unknown
	globals: number[]
	profile: unknown
}

const pad = (n: number) => String(n).padStart(2, '0')

export function freeze(
	kind: Incident['kind'],
	ctx: Context,
	extra: {note?: string; disconnect?: Incident['disconnect']} = {}
): Stored {
	const now = new Date()
	const rows = ring.rows(30)
	const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
	const incident: Incident = {
		id: `${stamp}-${kind}`,
		kind,
		time: now.toISOString(),
		note: extra.note ?? '',
		feel: ctx.feel,
		simulated: ctx.simulated,
		transport: ctx.transport,
		disconnect: extra.disconnect ?? null,
		page: {build: typeof __BUILD__ === 'string' ? __BUILD__ : 'dev', url: location.href, userAgent: navigator.userAgent},
		info: ctx.info,
		globals: ctx.globals.slice(),
		profile: ctx.profile,
		summary: summarize(rows),
		last50: rows.slice(-50),
		timeline: timeline.slice(),
		samples: {fields: SAMPLE_FIELDS, rows},
		logAfterReconnect: [],
	}
	const stored: Stored = {id: incident.id, delivered: false, file: '', incident}
	incidents.value = [stored, ...incidents.value.filter(i => i.id !== stored.id)].slice(0, KEEP)
	void save(stored).then(prune)
	void deliver()
	return stored
}

/** Change a stored incident (note, log lines after the reconnect) and send it again. */
export function amend(id: string, change: (i: Incident) => void) {
	const s = incidents.value.find(i => i.id === id)
	if (!s) return
	change(s.incident)
	s.delivered = false
	incidents.value = incidents.value.slice()
	void save(s)
	void deliver()
}

export function remove(id: string) {
	incidents.value = incidents.value.filter(i => i.id !== id)
	void tx('readwrite', st => st.delete(id))
}

// ---------------------------------------------------------------- IndexedDB

let dbPromise: Promise<IDBDatabase> | null = null
function db() {
	return (dbPromise ??= new Promise((resolve, reject) => {
		const req = indexedDB.open('detent-dial', 1)
		req.onupgradeneeded = () => req.result.createObjectStore('incidents', {keyPath: 'id'})
		req.onsuccess = () => resolve(req.result)
		req.onerror = () => reject(req.error)
	}))
}
async function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
	try {
		const d = await db()
		return await new Promise<T>((resolve, reject) => {
			const req = run(d.transaction('incidents', mode).objectStore('incidents'))
			req.onsuccess = () => resolve(req.result)
			req.onerror = () => reject(req.error)
		})
	} catch (e) {
		console.warn('incident store:', e)
		return undefined
	}
}
// Plain copies: Vue proxies and typed arrays inside would not survive structured clone.
const save = (s: Stored) => tx('readwrite', st => st.put(JSON.parse(JSON.stringify(s))))
async function prune() {
	const all = ((await tx<Stored[]>('readonly', st => st.getAll())) ?? []).sort((a, b) => (a.incident.time < b.incident.time ? 1 : -1))
	for (const old of all.slice(KEEP)) await tx('readwrite', st => st.delete(old.id))
}

// ---------------------------------------------------------------- delivery

let delivering = false
/** Post every incident that the log server has not confirmed yet. */
export async function deliver() {
	if (delivering) return
	delivering = true
	try {
		for (const s of incidents.value.filter(i => !i.delivered).reverse()) {
			let ok = false
			try {
				const res = await fetch(`${LOG_SERVER}/incident`, {
					method: 'POST',
					headers: {'Content-Type': 'application/json'},
					body: JSON.stringify(s.incident),
				})
				ok = res.ok
				if (ok) s.file = (await res.json()).file ?? ''
			} catch {
				ok = false
			}
			serverUp.value = ok
			if (!ok) break
			s.delivered = true
			incidents.value = incidents.value.slice()
			void save(s)
		}
		if (!incidents.value.some(i => !i.delivered)) {
			// Nothing queued: still show whether the server is there.
			try {
				serverUp.value = (await fetch(`${LOG_SERVER}/health`)).ok
			} catch {
				serverUp.value = false
			}
		}
	} finally {
		delivering = false
	}
}

export async function initRecorder() {
	const all = (await tx<Stored[]>('readonly', st => st.getAll())) ?? []
	const known = new Set(incidents.value.map(i => i.id))
	incidents.value = [...incidents.value, ...all.filter(i => !known.has(i.id))]
		.sort((a, b) => (a.incident.time < b.incident.time ? 1 : -1))
		.slice(0, KEEP)
	void deliver()
	// Queued incidents go out when the server comes up.
	window.setInterval(() => void deliver(), 10000)
}
