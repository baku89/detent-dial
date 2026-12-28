// Which of the browser's ways to a USB device the page takes. Copyright 2026 Baku Hashimoto. MIT.

export type Link = 'hid' | 'usb' | 'serial'

/**
 * The knob speaks the same protocol over HID and over its serial port. On a computer HID is the
 * one: the system holds the serial port, so WebUSB cannot have it. On Android it is WebUSB: Chrome's
 * WebHID there opened a chooser without the knob in it (Nothing Phone 3, December 2026), and its Web
 * Serial may list Bluetooth devices only. `asked` (?link=) forces one. Null: this browser has none.
 */
export function pickLink(has: Record<Link, boolean>, android: boolean, asked?: string | null): Link | null {
	if (asked && asked in has && has[asked as Link]) return asked as Link
	const order: Link[] = android ? ['usb', 'hid', 'serial'] : ['hid', 'serial']
	return order.find(l => has[l]) ?? null
}
