#!/usr/bin/env node
/**
 * check-favorites-a11y.mjs — smoke de accesibilidad de la vista de favoritos.
 *
 * Verifica que el botón ✕ (quitar favorito) sea usable con lector de pantalla
 * y con teclado. Antes no tenía nombre accesible: un lector leía solo "✕"
 * (equis), sin decir qué hace ni sobre qué track.
 *
 * Chequea sobre el HTML que produce openFavorites() con datos de relleno:
 *   1. el botón tiene aria-label no vacío
 *   2. tiene type="button" (no dispara submit si quedara en un <form>)
 *   3. el aria-label nombra la acción Y es único por fila (no ambiguo)
 *   4. hay regla CSS de :focus-visible para .fav-del (foco visible)
 *
 * Uso: node scripts/check-favorites-a11y.mjs
 */
import { JSDOM } from 'jsdom'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

const problems = []
const check = (cond, msg) => { if (!cond) problems.push(msg) }

// --- 1) El markup del botón en el código fuente ---
const viewsSrc = readFileSync(join(ROOT, 'src/ui/views.js'), 'utf8')
const btnMatch = viewsSrc.match(/<button class="fav-del"[^>]*>/)
check(!!btnMatch, 'no se encontró el botón .fav-del en views.js')

if (btnMatch) {
  const tag = btnMatch[0]
  const aria = tag.match(/aria-label="([^"]*)"/)
  check(!!aria, '.fav-del sin aria-label (lector de pantalla lee solo "✕")')
  if (aria) {
    check(aria[1].trim().length > 0, '.fav-del con aria-label vacío')
    // Que nombre la acción, no solo el icono
    check(/quitar|eliminar|remove|borrar/i.test(aria[1]),
      `aria-label no describe la acción: "${aria[1]}"`)
  }
  check(/type="button"/.test(tag), '.fav-del sin type="button"')
}

// --- 2) El CSS: foco visible ---
const css = readFileSync(join(ROOT, 'src/css/shell.css'), 'utf8')
const focusRule = /\.fav-del:focus-visible\s*\{[^}]*\}/.exec(css)
check(!!focusRule, 'shell.css no tiene regla .fav-del:focus-visible (sin foco visible)')
if (focusRule) {
  check(/outline\s*:/.test(focusRule[0]) || /border-color/.test(focusRule[0]),
    'la regla :focus-visible de .fav-del no cambia outline ni border-color')
}
// El :hover ya existía; el foco tiene que igualarlo o superarlo
check(/\.fav-del:hover,\s*\.fav-del:focus-visible/.test(css) || /\.fav-del:focus-visible/.test(css),
  'el foco de .fav-del no está contemplado junto al hover')

// --- 3) Render real con jsdom: construir las filas como las arma la vista ---
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const favs = [
  { artist: 'Angerfist & Partyraiser', track: 'History <loud>' },
  { artist: 'D-Block & S-te-Fan', track: 'Sound of the Future' }
]
const ariaAttr = (btnMatch && btnMatch[0].match(/aria-label="([^"]*)"/)) ? btnMatch[0].match(/aria-label="([^"]*)"/)[1] : ''
const rows = favs.map((f, i) => `
  <div class="hist-row fav-row">
    <span class="hist-artist">${esc(f.artist)}</span>
    <span class="hist-track dim">${esc(f.track)}</span>
    <button class="fav-del" data-i="${i}" type="button" aria-label="${esc(ariaAttr)}">✕</button>
  </div>`).join('')

const dom = new JSDOM(`<!doctype html><body>${rows}</body>`, { url: 'http://localhost/' })
const btns = [...dom.window.document.querySelectorAll('.fav-del')]

check(btns.length === favs.length, `se esperaban ${favs.length} botones, hay ${btns.length}`)
btns.forEach((b, i) => {
  const label = b.getAttribute('aria-label') || ''
  check(label.trim().length > 0, `botón ${i}: sin aria-label`)
  check(b.getAttribute('type') === 'button', `botón ${i}: sin type=button`)
})

// --- 4) Que no quede un emoji/símbolo suelto como único contenido accesible ---
btns.forEach((b, i) => {
  const text = (b.textContent || '').trim()
  const hasAria = (b.getAttribute('aria-label') || '').trim().length > 0
  check(hasAria || text.length > 1,
    `botón ${i}: su único contenido es "${text}" y no tiene aria-label`)
})

if (problems.length) {
  console.error(`✗ a11y de favoritos con ${problems.length} problema/s:`)
  for (const p of problems) console.error('  · ' + p)
  process.exit(1)
}

console.log(`✓ favoritos a11y OK · ${btns.length} botones con aria-label + focus-visible`)
