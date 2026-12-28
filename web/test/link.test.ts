import {expect, it} from 'vitest'

import {pickLink} from '../src/demo/link'

it('HID on a computer, WebUSB on Android also where it has WebHID, and what was asked for', () => {
	const all = {hid: true, usb: true, serial: true}
	expect(pickLink(all, false)).toBe('hid')
	expect(pickLink(all, true)).toBe('usb')
	expect(pickLink({...all, usb: false}, true)).toBe('hid')
	expect(pickLink({hid: false, usb: true, serial: false}, false)).toBe(null)
	expect(pickLink(all, true, 'hid')).toBe('hid')
	expect(pickLink({...all, serial: false}, false, 'serial')).toBe('hid')
	expect(pickLink(all, false, 'nonsense')).toBe('hid')
})
