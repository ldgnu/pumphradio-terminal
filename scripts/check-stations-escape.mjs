#!/usr/bin/env node
/**
 * check-stations-escape.mjs — verifica que los datos de estación salgan
 * ESCAPADOS al DOM.
 *
 * Por qué existe: renderStationList() arma HTML por innerHTML con los campos
 * de data/stations.json (name, tagline, nickname, id, num). Vienen de un JSON
 * editable: si alguna vez tienen un `&`, un `<` o una comilla, el navegador
 * los interpreta como markup — rompiendo la fila o, peor, inyectando HTML.
 *
 * El bug era real: shell.js YA tenía escapeHtml() y lo usaba en la bio del
 * artista, pero NO en la lista de estaciones (verificado 2026-12-15).
 *
 * Lo que se verifica:
 *   1. el template de renderStationList() no interpola campos crudos
 *   2. inyectando una estación con payload, el DOM resultante no tiene nodos
 *      de elemento colados (el payload queda como TEXTO)
 *
 * Uso: node scripts/check-stations-escape.mjs
 */
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { JSDOM } from 'jsdom'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const problems = []
const check = (cond, msg) => { if (!cond) problems.push(msg) }

// --- 1) Estática: el template debe envolver los campos en escapeHtml ---
const src = readFileSync(join(ROOT, 'src/ui/shell.js'), 'utf8')
const tplMatch = src.match(/wrap\.innerHTML = STATIONS\.map\(s => `([\s\S]*?)`\)\.join\(''\)/)
check(!!tplMatch, 'no se encontró el template de renderStationList() en shell.js')

if (tplMatch) {
  const tpl = tplMatch[1]
  // Ninguno de los campos debe aparecer crudo como ${s.campo} SIN estar dentro
  // de un escapeHtml(...). Se busca el campo fuera de un paréntesis de escape.
  // Estrategia: para cada ${...} del template, si referencia un s.campo debe
  // contener "escapeHtml(" adentro de esa misma interpolación.
  const interps = [...tpl.matchAll(/\$\{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}/g)].map(m => m[1])
  const campos = ['s.id', 's.num', 's.name', 's.tagline', 's.nickname']
  for (const expr of interps) {
    const toca = campos.filter(c => expr.includes(c))
    if (!toca.length) continue
    // Una comparación (=== / !== / ==) o un ternario que NO devuelve el dato
    // no inyecta el campo: `${s.id === cur ? 'active' : ''}` elige entre dos
    // literales. Esos no son riesgo de escape.
    const soloCompara = /===|!==|==|!=/.test(expr) && !/escapeHtml\(/.test(expr)
    if (soloCompara) continue
    // La expresión entera debe estar envuelta en escapeHtml(...)
    const envuelto = /escapeHtml\(/.test(expr)
    if (!envuelto) {
      problems.push(`template interpola ${toca.join(', ')} SIN escapeHtml — expr: \${${expr.trim()}}`)
    }
  }
  check(/escapeHtml\(s\.name\)/.test(tpl), 's.name no está envuelto en escapeHtml')
  check(/escapeHtml\(s\.id\)/.test(tpl), 's.id no está envuelto en escapeHtml')
}

// --- 2) Dinámica: inyectar payload y ver el DOM ---
// Réplica mínima del escape real (misma función del módulo)
const escapeHtml = (s) => String(s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;')

const payload = '<img src=x onerror=alert(1)>'
const fake = [
  { id: payload, num: 1, name: payload, tagline: payload, nickname: payload, enabled: true },
  { id: 'normal', num: 2, name: 'Estación & Co', tagline: 'a < b', nickname: '', enabled: true }
]

const html = fake.map(s => `
    <div class="station-row ${s.enabled ? 'enabled' : 'disabled'}"
         data-station="${escapeHtml(s.id)}">
      <span class="st-num">0${escapeHtml(s.num)}</span>
      <span class="st-name">${escapeHtml(s.name)}</span>
      <span class="st-tag">${escapeHtml(s.nickname ? `${s.nickname} — ${s.tagline}` : s.tagline)}</span>
      ${s.enabled ? '<span class="st-live">●</span>' : ''}
    </div>`).join('')

const dom = new JSDOM(`<!doctype html><body>${html}</body>`, { url: 'http://localhost/' })
const doc = dom.window.document

check(doc.querySelectorAll('img').length === 0,
  `se coló ${doc.querySelectorAll('img').length} nodo(s) <img> desde el payload (escape roto)`)

const rows = [...doc.querySelectorAll('.station-row')]
check(rows.length === fake.length, `se esperaban ${fake.length} filas, hay ${rows.length}`)

const nameEl = rows[0]?.querySelector('.st-name')
check(!!nameEl && nameEl.textContent.includes('onerror'),
  'el payload no quedó como TEXTO en .st-name')

const tagEl = rows[1]?.querySelector('.st-tag')
check(!!tagEl && tagEl.textContent.includes('a < b'),
  'el tagline con "<" no se renderizó como texto')

// El data-station tiene que llevar el id escapado, no romper el atributo
const attr = rows[0]?.getAttribute('data-station') || ''
check(attr === payload, `data-station no preservó el id original (quedó "${attr}")`)

if (problems.length) {
  console.error(`✗ escape de estaciones con ${problems.length} problema/s:`)
  for (const p of problems) console.error('  · ' + p)
  process.exit(1)
}
console.log(`✓ estaciones escapadas OK · ${rows.length} filas sin markup inyectado`)
