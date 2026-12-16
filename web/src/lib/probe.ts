/**
 * A counter hook for diagnostics. The library calls probe(key) on its busy
 * paths (each serial read, each frame received or sent); it does nothing until
 * an app sets a function with setProbe, e.g. a watchdog that tells where a
 * frozen page keeps spinning.
 */
let counter: ((key: string) => void) | null = null

export function setProbe(fn: ((key: string) => void) | null) {
	counter = fn
}

export function probe(key: string) {
	counter?.(key)
}
