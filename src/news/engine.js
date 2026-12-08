/**
 * news/engine.js — Noticias del lado cliente.
 * Carga public/news.json (generado en build-time por scripts/fetch-news.mjs)
 * del mismo origen (sin CORS), filtra por los géneros de la estación actual
 * y las renderiza en el shell.
 */
import { getState, on } from '../store.js'

const NEWS_URL = import.meta.env.BASE_URL + 'news.json'
const NEWS_FILTER_KEY = 'pumph.news.filter'
const NEWS_FILTERS = [
  { id: 'all', label: 'todos' },
  { id: 'hardcore', label: 'hardcore' },
  { id: 'hardstyle', label: 'hardstyle' },
  { id: 'deep-techno', label: 'deep techno' },
  { id: 'nujazz', label: 'nujazz' },
  // Cajón de sastre de los feeds (DJMAG, EDMTunes): no es subgénero de ninguna
  // estación, así que en modo auto esas noticias nunca aparecían — 18 de 80
  // (23%) quedaban invisibles salvo con el chip "todos". Tenerlo como chip
  // propio las hace alcanzables sin ensuciar el filtro de cada frecuencia.
  { id: 'electronica', label: 'electrónica' },
]
let allItems = []
let loaded = false
let manualFilter = loadFilter()

function loadFilter() {
  try {
    const v = localStorage.getItem(NEWS_FILTER_KEY)
    return NEWS_FILTERS.some((f) => f.id === v) ? v : 'auto'
  } catch { return 'auto' }
}
function saveFilter(v) {
  try { localStorage.setItem(NEWS_FILTER_KEY, v) } catch { /* noop */ }
}
function setFilter(v) {
  manualFilter = v
  saveFilter(v)
  renderForStation(getState().station)
  renderFilterChips()
}

// Predicado ÚNICO para chips y filtro: contador y click tienen que usar la
// misma regla, si no el chip dice "12" y el panel queda vacío (bug 2026-12-03:
// el chip "deep techno" contaba 12 con match laxo y filtraba exacto → 0,
// porque los feeds etiquetan el género "deep", no "deep-techno").
// Match por tokens: "deep-techno" matchea "deep" y "deep techno", pero
// "hardcore" NO matchea "hardstyle" ni nada que solo lo contenga como substring.
function matchesFilter(item, id) {
  if (id === 'all') return true
  const idTokens = String(id).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
  return (item.genres || []).some((g) => {
    const gTokens = String(g).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
    return gTokens.some((t) => idTokens.includes(t))
  })
}

function $(sel) { return document.querySelector(sel) }

export async function initNews() {
  // Re-render al cambiar de estación
  on('station', renderForStation)

  try {
    const res = await fetch(NEWS_URL, { cache: 'no-cache' })
    if (!res.ok) throw new Error('HTTP ' + res.status)
    const data = await res.json()
    allItems = data.items || []
    loaded = true
  } catch (e) {
    console.warn('[news] no se pudo cargar news.json:', e.message)
    allItems = []
  }
  renderForStation(getState().station)
  renderFilterChips()
}

function itemsForStation(station) {
  // Filtro manual de género (chips): tiene prioridad sobre la estación activa.
  if (manualFilter && manualFilter !== 'auto') {
    if (manualFilter === 'all') return allItems
    // Sin fallback: si el género no tiene noticias, el panel queda vacío.
    // Mostrar "todas" mezclaba hardcore dentro de nujazz (bug reportado por Javi).
    return allItems.filter((it) => matchesFilter(it, manualFilter))
  }
  if (!station || !allItems.length) return allItems
  // Match por TOKENS, igual que los chips (matchesFilter). Con `includes` exacto
  // el auto se rompía en cuanto un feed mandaba "Deep Techno" en vez de "deep"
  // — exactamente el desajuste que dejó el chip "deep techno" contando 12 y
  // filtrando 0. Un solo criterio para chips, filtro manual y modo auto.
  const keys = [...(station.subgenres || []), ...(station.genres || []), station.id]
    .flatMap((g) => String(g).toLowerCase().split(/[^a-z0-9]+/))
    .filter(Boolean)
  const uniq = [...new Set(keys)]
  return allItems.filter((it) => matchesTokens(it, uniq))
}

/** true si algún género del item comparte un token con `keys`. */
function matchesTokens(item, keys) {
  return (item.genres || []).some((g) => {
    const gt = String(g).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
    return gt.some((t) => keys.includes(t))
  })
}

function renderFilterChips() {
  const bar = $('#news-filter')
  if (!bar) return
  const counts = { all: allItems.length }
  for (const f of NEWS_FILTERS) {
    if (f.id === 'all') continue
    counts[f.id] = allItems.filter((it) => matchesFilter(it, f.id)).length
  }
  bar.innerHTML = NEWS_FILTERS.map((f) => {
    const active = manualFilter === f.id
    // botones toggle (aria-pressed): no hay tabpanel ni pestañas reales acá,
    // role=tab sin role=tabpanel era semántica ARIA suelta.
    return `<button class="news-chip ${active ? 'active' : ''}" aria-pressed="${active}" data-filter="${f.id}" title="${f.label} (${counts[f.id] ?? 0})">${escapeHtml(f.label)}${counts[f.id] ? ` <span class="nf-count">${counts[f.id]}</span>` : ''}</button>`
  }).join('') + '<button class="news-chip nf-auto ' + (manualFilter === 'auto' ? 'active' : '') + '" aria-pressed="' + (manualFilter === 'auto') + '" data-filter="auto" title="Seguir la estación activa">auto</button>'
  bar.querySelectorAll('.news-chip').forEach((el) => {
    el.addEventListener('click', () => setFilter(el.dataset.filter))
  })
}

function cleanTitle(t) {
  // decodificar entidades HTML antes (&#8211; → –, &amp; → &, etc.)
  let s = decodeEntities(t)
  // prettify títulos de feeds de releases (underscores → espacios, quitar catálogo)
  s = s.replace(/_/g, ' ')
  s = s.replace(/\s*[-–—]\s*[A-Z]{2,6}-?\d{2,4}.*$/i, '') // quitar "-(LABELxxx)-WEB-2026"
  return s.trim()
}

function decodeEntities(s) {
  const d = document.createElement('textarea')
  d.innerHTML = String(s)
  return d.value
}

export function renderForStation(station) {
  const wrap = $('#news-list')
  if (!wrap) return
  // Estilo distinto por género: deep techno/nujazz ≠ hardstyle/hardcore
  const newsSec = wrap.closest('.news')
  if (newsSec) {
    newsSec.dataset.station = station?.id || ''
    newsSec.dataset.genre = station?.subgenres?.[0] || station?.genres?.[0] || ''
  }
  const items = itemsForStation(station).slice(0, 8)
  if (!items.length) {
    // Panel honesto: decir que este género no tiene noticias, sin mezclar las de otros.
    const label = manualFilter && manualFilter !== 'auto' && manualFilter !== 'all'
      ? manualFilter
      : (station?.subgenres?.[0] || station?.genres?.[0] || station?.id || 'esta frecuencia')
    wrap.innerHTML = `<div class="news-empty dim">— sin noticias de ${escapeHtml(String(label))} —</div>`
    return
  }
  wrap.innerHTML = items.map((it, i) => `
    <div class="news-item" role="button" tabindex="0" data-idx="${i}"
         aria-label="${escapeAttr(cleanTitle(it.title))} — abrir original">
      <span class="ni-time">${fmtDate(it.date)}</span>
      <span class="ni-title">${escapeHtml(cleanTitle(it.title))}</span>
      ${it.genres?.[0] ? `<span class="ni-tag">${escapeHtml(it.genres[0])}</span>` : ''}
      ${freshness(it.date) ? `<span class="ni-fresh ${freshness(it.date).cls}">${freshness(it.date).label}</span>` : ''}
      <span class="ni-src dim">${escapeHtml(it.source)}</span>
    </div>
  `).join('')

  // click / Enter / Espacio → abrir pane tmux con el artículo
  wrap.querySelectorAll('.news-item').forEach((el, i) => {
    el.style.animationDelay = (i * 0.03) + 's'
    el.addEventListener('click', () => openPane(items[i]))
    el.addEventListener('keydown', (e) => {
      // igual que boot.js: con Ctrl/Cmd/Alt no es "abrir noticia" (es atajo
      // del navegador/usuario) — si no, Ctrl+Enter abría el pane encima.
      if (e.ctrlKey || e.metaKey || e.altKey) return
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        e.stopPropagation() // no debe caer en los atajos globales de main.js
        openPane(items[i])
      }
    })
  })
}

function openPane(item) {
  const pane = $('#news-pane')
  const scrim = $('#pane-scrim')
  if (!pane) return
  paneTrigger = document.activeElement instanceof HTMLElement ? document.activeElement : null
  setTextEl('#pane-source', item.source)
  setTextEl('#pane-title', cleanTitle(item.title))
  const langLabel = item.lang === 'es' ? 'ES' : 'EN'
  setTextEl('#pane-meta', `${fmtFullDate(item.date)} · ${langLabel} · ${item.genres?.[0] || ''}`)
  setTextEl('#pane-summary', stripHtml(item.summary || '(sin resumen)'))
  const open = $('#pane-open')
  if (open) {
    if (item.link) {
      open.href = item.link
      open.hidden = false
    } else {
      open.hidden = true // sin link real, no ofrecer botón que abre '#'
    }
  }
  pane.classList.add('open')
  pane.setAttribute('aria-hidden', 'false')
  bodyOverflowRestore = document.body.style.overflow
  document.body.style.overflow = 'hidden' // el fondo no scrollea detrás del modal
  if (scrim) scrim.classList.add('show')
  document.getElementById('cmd-line')?.classList.add('dimmed')
  // Mover el foco ADENTRO del diálogo (WCAG 2.4.3). Preferimos el botón de
  // cerrar; si no está, el primer focusable del panel. Sin esto el foco se
  // quedaba en la lista de atrás y quien navega con teclado tabulaba por el
  // fondo del documento, fuera del modal visible.
  const closeBtn = $('#pane-close')
  if (closeBtn) {
    closeBtn.focus({ preventScroll: true })
  } else {
    const first = pane.querySelector('button, a[href], [tabindex]:not([tabindex="-1"])')
    if (first) first.focus({ preventScroll: true })
    else { pane.setAttribute('tabindex', '-1'); pane.focus({ preventScroll: true }) }
  }
}

let paneTrigger = null
let bodyOverflowRestore = null

// Modal real: sin scroll del fondo y sin que Tab escape del diálogo (WCAG 2.4.3).
function constrainPaneFocus(e) {
  const pane = $('#news-pane')
  if (!e || e.key !== 'Tab' || !pane || !pane.classList.contains('open')) return
  const focusables = Array.from(pane.querySelectorAll('button, a[href], [tabindex]:not([tabindex="-1"])'))
    .filter((el) => !el.hidden && el.offsetParent !== null)
  if (!focusables.length) { e.preventDefault(); return }
  const first = focusables[0]
  const last = focusables[focusables.length - 1]
  const active = document.activeElement
  if (!pane.contains(active)) { e.preventDefault(); first.focus({ preventScroll: true }) }
  else if (e.shiftKey && active === first) { e.preventDefault(); last.focus({ preventScroll: true }) }
  else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus({ preventScroll: true }) }
}

function closePane() {
  const pane = $('#news-pane')
  if (!pane || !pane.classList.contains('open')) return // ya cerrado: no tocar el foco
  const scrim = $('#pane-scrim')
  pane.classList.remove('open')
  pane.setAttribute('aria-hidden', 'true')
  if (scrim) scrim.classList.remove('show')
  document.getElementById('cmd-line')?.classList.remove('dimmed')
  if (bodyOverflowRestore !== null) {
    document.body.style.overflow = bodyOverflowRestore
    bodyOverflowRestore = null
  }
  // Devolver el foco al disparador SOLO si sigue en el DOM y es focusable.
  // Si la lista se re-renderizó mientras el panel estaba abierto, el nodo
  // original ya no existe: enfocar un elemento huérfano tira el foco a <body>
  // y el usuario de teclado queda perdido al principio del documento.
  const target = paneTrigger
  paneTrigger = null
  if (target && target.isConnected && typeof target.focus === 'function') {
    target.focus({ preventScroll: true })
  }
}

export function initPaneControls() {
  const close = $('#pane-close')
  const scrim = $('#pane-scrim')
  const open = $('#pane-open')
  if (close) close.addEventListener('click', closePane)
  if (scrim) scrim.addEventListener('click', closePane)
  if (open) open.addEventListener('click', () => { /* deja que abra en otra pestaña */ })
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closePane()
    else constrainPaneFocus(e)
  })
}

function setTextEl(sel, text) {
  const el = document.querySelector(sel)
  if (el) el.textContent = text
}

function stripHtml(s) {
  // Sin innerHTML con contenido remoto (riesgo XSS): remover tags con regex + decodificar entidades
  return decodeEntities(
    String(s)
      .replace(/<!\[CDATA\[|\]\]>/g, '') // artefactos CDATA de feeds (DJ Mag/WeRaveYou)
      .replace(/<[^>]*>/g, '')
  ).trim()
}

function fmtDate(d) {
  if (!d) return '--:--'
  const ts = Date.parse(d)
  if (isNaN(ts)) return String(d).slice(0, 5)
  const dt = new Date(ts)
  const now = new Date()
  const hh = String(dt.getHours()).padStart(2, '0')
  const mm = String(dt.getMinutes()).padStart(2, '0')
  if (dt.toDateString() === now.toDateString()) return hh + ':' + mm
  return (dt.getMonth() + 1) + '/' + dt.getDate()
}

/** Frescura relativa: NUEVO < 6h, HACE < 24h, else ''.
 *  Algunos feeds (DJ Mag, TZ +0100) vienen con timestamps adelantados
 *  hasta ~3h vs el reloj local: los tratamos como frescura 0 en vez de
 *  edad negativa; si el item "viene del futuro" de más, no mostramos badge. */
function freshness(d) {
  if (!d) return ''
  const ts = Date.parse(d)
  if (isNaN(ts)) return ''
  let hours = (Date.now() - ts) / 3600000
  if (hours > -3) hours = Math.max(0, hours)
  else return ''
  if (hours < 6) return { label: 'NUEVO', cls: 'fresh-new' }
  if (hours < 24) return { label: 'HACE ' + Math.floor(hours) + 'h', cls: 'fresh-warm' }
  return ''
}

function fmtFullDate(d) {
  if (!d) return ''
  const ts = Date.parse(d)
  if (isNaN(ts)) return ''
  const dt = new Date(ts)
  return dt.toLocaleDateString('es-AR', { day: '2-digit', month: 'short', year: 'numeric' })
}

function escapeHtml(s) {
  const d = document.createElement('div')
  d.textContent = s
  return d.innerHTML
}
function escapeAttr(s) {
  // escapar entidades primero (& y <), recién después las comillas:
  // al revés termina con &amp;quot; (doble-escape) en aria-label.
  return escapeHtml(s).replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}
