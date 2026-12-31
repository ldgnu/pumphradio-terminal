import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { readFileSync } from 'node:fs'
import { initOverlay, openOverlay, closeOverlay, isOverlayOpen } from '../src/ui/overlay.js'

const dom = new JSDOM(readFileSync(new URL('../index.html', import.meta.url), 'utf8'))
globalThis.document = dom.window.document
const overlay = document.getElementById('overlay')
const close = document.getElementById('ov-close')
const help = document.getElementById('btn-help')
const play = document.getElementById('btn-play')
initOverlay()

// Shortcut from the page body, where there was no focusable trigger.
assert.equal(document.activeElement, document.body)
openOverlay('History')
assert.equal(document.activeElement, close)
close.click()
assert.equal(document.activeElement, help, 'closing from the body must focus a visible control')
assert.equal(overlay.getAttribute('aria-hidden'), 'true')
assert.ok(overlay.hasAttribute('inert'), 'closed overlay must be inert')

// Restore the actual trigger, and keep repeated closings harmless.
play.focus()
openOverlay('History')
openOverlay('Help')
document.dispatchEvent(new dom.window.KeyboardEvent('keydown', {key: 'Escape'}))
assert.equal(document.activeElement, play, 'Escape must restore the original trigger')
assert.equal(isOverlayOpen(), false)
assert.ok(overlay.hasAttribute('inert'))
help.focus()
closeOverlay()
assert.equal(document.activeElement, help, 'closing an already-closed overlay must be a no-op')

// An opener removed while the dialog was active must not trap focus.
const transient = document.createElement('button')
document.body.append(transient)
transient.focus()
openOverlay('History')
assert.ok(!overlay.hasAttribute('inert'))
transient.remove()
closeOverlay()
assert.equal(document.activeElement, help)
assert.ok(!overlay.contains(document.activeElement))
console.log('✓ generic overlay focus / inert / Escape / removed opener OK')
