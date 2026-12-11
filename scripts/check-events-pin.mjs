#!/usr/bin/env node
/**
 * check-events-pin.mjs — verifica que el pin "ON THE HORIZON" renderice bien.
 *
 * Renderiza el módulo REAL (src/ui/events-pin.js) contra el HTML del build y
 * los datos REALES de src/events.js, con jsdom. No es un test de navegador:
 * prueba la regla (qué eventos entran, cómo se etiqueta la urgencia, que el
 * texto salga escapado), que es donde se rompen las cosas.
 *
 * Por qué existe: el pin es la única parte de la UI que muestra datos curados a
 * mano. Un escape mal hecho o un `hidden` que no se destapa no se ve en el
 * build — solo al mirar el DOM. Esto lo mira por vos.
 *
 * Uso: node scripts/check-events-pin.mjs
 * Requiere: jsdom (devDependency) y `npm run build` corrido antes.
 */
import { JSDOM } from 'jsdom'
import { readFileSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const DIST = join(ROOT, 'dist', 'index.html')

if (!existsSync(DIST)) {
  console.error('✗ falta dist/index.html — corre `npm run build` primero')
  process.exit(1)
}

const dom = new JSDOM(readFileSync(DIST, 'utf8'), { url: 'http://localhost/' })
global.document = dom.window.document

const { renderEventsPin } = await import('../src/ui/events-pin.js')
const { upcoming, daysUntil } = await import('../src/events.js')

const section = document.getElementById('events-section')
const list = document.getElementById('events-list')

const problems = []
const check = (cond, msg) => { if (!cond) problems.push(msg) }

// --- La sección existe y arranca oculta ---
check(!!section, 'no existe #events-section en el HTML')
check(!!list, 'no existe #events-list en el HTML')
if (section) check(section.hidden === true, 'la sección debería arrancar con hidden')

renderEventsPin()

// --- Cuántos eventos DEBERÍAN entrar (misma regla que el módulo) ---
const expected = upcoming().filter(e => {
  const d = daysUntil(e.date)
  return d <= 30 && daysUntil(e.endDate || e.date) >= 0
}).slice(0, 3)

const rendered = [...document.querySelectorAll('.ev-item')]

if (expected.length === 0) {
  // Semana tranquila: el pin debe esconderse, no dejar un hueco vacío.
  check(section.hidden === true, 'sin eventos próximos la sección debería quedar oculta')
  check(rendered.length === 0, 'sin eventos próximos no debería renderizar items')
} else {
  check(section.hidden === false, 'con eventos próximos la sección debería mostrarse')
  check(rendered.length === expected.length,
    `renderizó ${rendered.length} items, se esperaban ${expected.length}`)

  // Cada item debe tener nombre y fecha, y ser uno de los esperados.
  const names = rendered.map(el => el.querySelector('.ev-name')?.textContent || '')
  expected.forEach((e, i) => {
    check(names[i] === e.name, `item ${i}: se esperaba "${e.name}", salió "${names[i]}"`)
  })
  rendered.forEach((el, i) => {
    check(!!el.querySelector('.ev-date')?.textContent?.trim(), `item ${i}: sin fecha`)
    check(!!el.querySelector('.ev-urg')?.textContent?.trim(), `item ${i}: sin etiqueta de urgencia`)
  })
}

// --- Anti-XSS: inyectar un evento con payload y confirmar que sale escapado ---
// Sin esto el check es decorativo: con datos limpios, un escape roto pasaría
// igual porque no hay nada peligroso que escapar. Forzamos el caso.
{
  const { EVENTS } = await import('../src/events.js')
  const payload = '<img src=x onerror=alert(1)>'
  const victim = {
    id: '__xss_probe__',
    name: payload,
    date: new Date().toISOString().slice(0, 10), // hoy → siempre entra en la ventana
    city: payload,
    venue: '',
    lineup: [payload],
    tags: []
  }
  EVENTS.push(victim)
  try {
    renderEventsPin()
    // El payload escapado queda como TEXTO: se ve "&lt;img...&gt;" en el source
    // y NO existe ningún nodo <img> real dentro de la sección. Chequear por
    // nodos y no por substring (el texto escapado igual contiene "onerror").
    const imgs = section ? section.querySelectorAll('img') : []
    check(imgs.length === 0,
      `XSS: se creó ${imgs.length} nodo(s) <img> desde el nombre del evento (escape roto)`)
    const nameEl = [...document.querySelectorAll('.ev-name')]
      .find(el => el.textContent.includes('onerror'))
    check(!!nameEl, 'XSS: el payload no se renderizó como TEXTO (escape mal hecho)')
    // Restaurar el render real para el reporte final
    EVENTS.pop()
    renderEventsPin()
  } finally {
    const i = EVENTS.indexOf(victim)
    if (i >= 0) EVENTS.splice(i, 1)
  }
}

// --- Reporte ---
if (problems.length) {
  console.error(`✗ pin de eventos con ${problems.length} problema/s:`)
  for (const p of problems) console.error('  · ' + p)
  process.exit(1)
}

const detail = expected.length
  ? expected.map(e => `${e.name} (en ${daysUntil(e.date)}d)`).join(', ')
  : 'sin eventos próximos → oculto'
console.log(`✓ pin OK · ${expected.length} evento/s · ${detail}`)
