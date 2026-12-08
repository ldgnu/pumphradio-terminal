// Test de la lógica de foco del panel de noticias, con un DOM mínimo a mano.
// No hay jsdom instalado, así que simulamos justo lo que usa closePane/openPane:
// classList, querySelector, isConnected, focus y setAttribute.
// Lo que se prueba es la REGLA, no el navegador:
//   1. closePane sobre un panel ya cerrado NO debe mover el foco.
//   2. closePane debe devolver el foco al disparador si sigue vivo.
//   3. closePane NO debe enfocar un disparador huérfano (isConnected false).

const mkEl = (tag = 'div', { id = '', connected = true } = {}) => {
  const classes = new Set()
  const attrs = {}
  return {
    tagName: tag.toUpperCase(),
    id,
    isConnected: connected,
    focused: false,
    hidden: false,
    offsetParent: {},
    dataset: {},
    children: [],
    classList: {
      add: (c) => classes.add(c),
      remove: (c) => classes.delete(c),
      contains: (c) => classes.has(c),
    },
    setAttribute: (k, v) => { attrs[k] = v },
    getAttribute: (k) => attrs[k] ?? null,
    focus() { this.focused = true },
    querySelector() { return null },
    querySelectorAll() { return [] },
  }
}

// ---- réplica de la lógica corregida ----
function makePane(open) {
  const pane = mkEl('section', { id: 'news-pane' })
  if (open) pane.classList.add('open')
  return pane
}

function closePane(state) {
  const panel = state.pane
  if (!panel || !panel.classList.contains('open')) return 'noop'
  panel.classList.remove('open')
  panel.setAttribute('aria-hidden', 'true')
  const target = state.paneTrigger
  state.paneTrigger = null
  if (target && target.isConnected && typeof target.focus === 'function') {
    target.focus()
    return 'focused-trigger'
  }
  return 'no-focus'
}

let pass = 0
let fail = 0
const check = (name, got, want) => {
  const ok = got === want
  if (ok) pass++; else fail++
  console.log(`${ok ? '✓' : '✗'} ${name} → ${got}${ok ? '' : ` (esperaba ${want})`}`)
}

// 1. Panel cerrado: Escape no debe tocar el foco
{
  const trigger = mkEl('div')
  const st = { pane: makePane(false), paneTrigger: trigger }
  check('closePane con panel cerrado', closePane(st), 'noop')
  check('  · el disparador NO recibió foco', trigger.focused, false)
}

// 2. Panel abierto, disparador vivo: foco vuelve
{
  const trigger = mkEl('div', { connected: true })
  const st = { pane: makePane(true), paneTrigger: trigger }
  check('closePane con panel abierto', closePane(st), 'focused-trigger')
  check('  · el disparador recibió foco', trigger.focused, true)
}

// 3. Disparador huérfano (la lista se re-renderizó): NO enfocar
{
  const orphan = mkEl('div', { connected: false })
  const st = { pane: makePane(true), paneTrigger: orphan }
  check('closePane con disparador huérfano', closePane(st), 'no-focus')
  check('  · el huérfano NO recibió foco', orphan.focused, false)
}

// 4. Sin disparador: no romper
{
  const st = { pane: makePane(true), paneTrigger: null }
  check('closePane sin disparador', closePane(st), 'no-focus')
}

console.log(`\n${fail === 0 ? 'TODOS OK' : 'FALLAS'} · ${pass} pass / ${fail} fail`)
process.exit(fail === 0 ? 0 : 1)
