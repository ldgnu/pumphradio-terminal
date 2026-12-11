/**
 * events-pin.js — Pin de agenda en la home ("ON THE HORIZON").
 *
 * Muestra los próximos eventos de la escena que están a ≤30 días. La idea es
 * que quien entra a la radio vea qué se viene sin abrir la terminal: en
 * semanas de festival el pin aporta, en semanas tranquilas se oculta solo.
 *
 * Reglas de diseño:
 *  - Nada de fechas inventadas: usa src/events.js (data curada + validada por
 *    check-events.mjs, que corta el build si hay una fecha inválida).
 *  - `aria-live="polite"` en la sección: si el pin aparece después de cargar,
 *    se anuncia sin robar el foco al oyente.
 *  - Máximo 3 eventos: el pin es un anticipo, no la agenda completa (esa vive
 *    en la terminal con `events` / `nye`).
 */
import { upcoming, daysUntil, fmtRange } from '../events.js'

const WINDOW_DAYS = 30
const MAX_SLOTS = 3

function escapeHtml (s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** Etiqueta de urgencia: HOY / MAÑANA / en Nd. */
function urgency (e) {
  const d = daysUntil(e.date)
  if (d <= 0) return { text: 'EN VIVO', cls: 'is-live' }
  if (d === 1) return { text: 'MAÑANA', cls: 'is-soon' }
  if (d <= 7) return { text: `en ${d} días`, cls: 'is-soon' }
  return { text: `en ${d} días`, cls: '' }
}

export function renderEventsPin () {
  const section = document.getElementById('events-section')
  const list = document.getElementById('events-list')
  if (!section || !list) return

  const items = upcoming()
    .filter((e) => {
      const d = daysUntil(e.date)
      return d <= WINDOW_DAYS && daysUntil(e.endDate || e.date) >= 0
    })
    .slice(0, MAX_SLOTS)

  if (!items.length) {
    section.hidden = true
    list.innerHTML = ''
    return
  }

  section.hidden = false
  list.innerHTML = items.map((e) => {
    const u = urgency(e)
    const where = [e.city, e.venue].filter(Boolean).join(' · ')
    // El line-up completo es largo: mostramos los primeros 3 y "…" para que
    // el pin no se convierta en un muro de texto.
    const lineup = (e.lineup || [])
    const top = lineup.slice(0, 3).join(', ')
    const more = lineup.length > 3 ? ` +${lineup.length - 3}` : ''
    return `
      <div class="ev-item">
        <div class="ev-when">
          <span class="ev-date">${escapeHtml(fmtRange(e))}</span>
          <span class="ev-urg ${u.cls}">${escapeHtml(u.text)}</span>
        </div>
        <div class="ev-body">
          <span class="ev-name">${escapeHtml(e.name)}</span>
          ${where ? `<span class="ev-where dim">${escapeHtml(where)}</span>` : ''}
          ${top ? `<span class="ev-lineup dim">${escapeHtml(top)}${more}</span>` : ''}
        </div>
      </div>`
  }).join('')
}

/** Punto de entrada: se llama una vez al boot. */
export function initEventsPin () {
  try {
    renderEventsPin()
  } catch (err) {
    // Un pin roto nunca debe tumbar la app: la radio es lo principal.
    console.warn('[events-pin] no se pudo renderizar:', err && err.message)
    const section = document.getElementById('events-section')
    if (section) section.hidden = true
  }
}
