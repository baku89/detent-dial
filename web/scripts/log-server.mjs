#!/usr/bin/env node
// Receives incident reports from the demo page and writes them to web/logs/,
// so the firmware developer can read them without the user doing anything.
// Copyright 2026 Baku Hashimoto. GPL-3.0-or-later.
//
//   npm run logs            (http://localhost:4180, files in web/logs/)
//
// POST /incident  JSON body -> logs/incident-YYYYMMDD-HHMMSS-<kind>.json
//                 (the same incident id overwrites its file) + a line in logs/index.jsonl
// GET  /health    -> {"ok": true}
//
// The page connects to the knob by itself, so it would hold the serial port
// forever. To flash the firmware, ask it to let go:
// POST /port/release?seconds=N  (default 60) -> the page closes the port at once
// POST /port/resume             -> the page connects again
// GET  /port                    -> {"release": boolean, "until": ISO time or null}

import {appendFileSync, mkdirSync, writeFileSync} from 'node:fs'
import {createServer} from 'node:http'
import {dirname, join} from 'node:path'
import {fileURLToPath} from 'node:url'

const PORT = Number(process.env.PORT) || 4180
const DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'logs')
const MAX_BODY = 32 * 1024 * 1024
mkdirSync(DIR, {recursive: true})

const cors = {
	'Access-Control-Allow-Origin': '*',
	'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
	'Access-Control-Allow-Headers': 'Content-Type',
	'Access-Control-Allow-Private-Network': 'true',
}
const reply = (res, code, body) => {
	res.writeHead(code, {...cors, 'Content-Type': 'application/json'})
	res.end(JSON.stringify(body))
}
const pad = n => String(n).padStart(2, '0')
const stamp = d =>
	`${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`
const safe = s => String(s ?? '').replace(/[^A-Za-z0-9_-]/g, '')

// Until when the page must keep its hands off the serial port (ms since epoch, 0 = not).
let releasedUntil = 0
const portState = () => {
	const release = Date.now() < releasedUntil
	return {release, until: release ? new Date(releasedUntil).toISOString() : null}
}

createServer((req, res) => {
	if (req.method === 'OPTIONS') return reply(res, 204, {})
	const url = new URL(req.url ?? '/', 'http://localhost')
	if (url.pathname === '/port' && req.method === 'GET') return reply(res, 200, portState())
	if (url.pathname === '/port/release' && req.method === 'POST') {
		const seconds = Number(url.searchParams.get('seconds') ?? 60)
		if (!(seconds > 0)) return reply(res, 400, {error: 'seconds must be a positive number'})
		releasedUntil = Date.now() + Math.min(seconds, 24 * 3600) * 1000
		console.log(`${new Date().toISOString()}  port released for ${seconds} s`)
		return reply(res, 200, portState())
	}
	if (url.pathname === '/port/resume' && req.method === 'POST') {
		releasedUntil = 0
		console.log(`${new Date().toISOString()}  port resumed`)
		return reply(res, 200, portState())
	}
	if (req.method === 'GET' && req.url === '/health') return reply(res, 200, {ok: true, dir: DIR})
	if (req.method !== 'POST' || req.url !== '/incident') return reply(res, 404, {error: 'not found'})
	const chunks = []
	let size = 0
	req.on('data', c => {
		size += c.length
		if (size > MAX_BODY) req.destroy()
		else chunks.push(c)
	})
	req.on('end', () => {
		try {
			const incident = JSON.parse(Buffer.concat(chunks).toString('utf8'))
			const when = new Date(incident.time ?? Date.now())
			const kind = safe(incident.kind) || 'incident'
			// The page names the incident; a later update (note, log after reconnect) overwrites it.
			const id = safe(incident.id) || `${stamp(Number.isNaN(+when) ? new Date() : when)}-${kind}`
			const file = `incident-${id}.json`
			writeFileSync(join(DIR, file), JSON.stringify(incident, null, '\t') + '\n')
			appendFileSync(
				join(DIR, 'index.jsonl'),
				JSON.stringify({
					received: new Date().toISOString(),
					file,
					kind: incident.kind,
					time: incident.time,
					feel: incident.feel,
					simulated: incident.simulated,
					note: incident.note,
					disconnect: incident.disconnect,
					summary: incident.summary,
				}) + '\n'
			)
			console.log(`${new Date().toISOString()}  ${file}  (${size} bytes)`)
			reply(res, 200, {ok: true, file})
		} catch (e) {
			reply(res, 400, {error: String(e?.message ?? e)})
		}
	})
}).listen(PORT, '127.0.0.1', () => console.log(`Incident log server: http://localhost:${PORT}  ->  ${DIR}`))
