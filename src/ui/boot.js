/**
 * boot.js — Secuencia breve de arranque terminal, una vez por pestaña y saltable.
 * Logo ASCII + typewriter + barra de progreso. Todo estético, no bloquea.
 */
import { boot } from '../store.js'

const LOGO = [
  ' █████░ █    █ █▒  ▒█ █████░   █   ',
  ' █   ▓█ █    █ ██  ██ █   ▓█   █   ',
  ' █    █ █    █ ██░░██ █    █   █   ',
  ' █   ▓█ █    █ █▒▓▓▒█ █   ▓█   █   ',
  ' █████░ █    █ █ ██ █ █████░   █   ',
  ' █      █    █ █ █▓ █ █        █   ',
  ' █      █    █ █    █ █            ',
  ' █      █▒  ▒█ █    █ █        █   ',
  ' █       ████  █    █ █        █   ',
  '  ▓███▒███████   ██  ███████ █████   ▓██▓  ██   █',
  ' █▓  ░█   █      ██     █      █    ▒█  █▒ ██░  █',
  ' █        █     ▒██▒    █      █    █░  ░█ █▒▓  █',
  ' █▓░      █     ▓▒▒▓    █      █    █    █ █ █  █',
  '  ▓██▓    █     █░░█    █      █    █    █ █ ▓▓ █',
  '     ▓█   █     █  █    █      █    █    █ █  █ █',
  '      █   █    ▒████▒   █      █    █░  ░█ █  ▓▒█',
  ' █░  ▓█   █    ▓▒  ▒▓   █      █    ▒█  █▒ █  ░██',
  ' ▒████░   █    █░  ░█   █    █████   ▓██▓  █   ██',
]

const LINES = [
  ['INIT UNDERGROUND FREQUENCIES', 'OK'],
  ['MOUNTING STATION TABLE', 'OK'],
  ['ALLOCATING AUDIO ENGINE', 'OK'],
  ['CONNECTING METADATA NODES', 'OK'],
  ['SYNCING SIGNAL INTELLIGENCE', 'OK'],
  ['UPLINK TO NETWORK', 'OK'],
]

export function initBoot(onDone) {
  const overlay = document.getElementById('boot')
  if (!overlay) { boot(); onDone && onDone(); return }

  const seenKey = 'pumphradio_intro_seen'
  const reveal = () => {
    overlay.remove()
    boot()
    onDone?.()
  }
  let alreadySeen = false
  try { alreadySeen = sessionStorage.getItem(seenKey) === '1' } catch {}
  if (alreadySeen || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    reveal()
    return
  }

  let done = false
  let animationTimer
  const next = (fn, ms) => { animationTimer = setTimeout(fn, ms) }
  const deadline = setTimeout(finish, 950)
  overlay.addEventListener('click', finish, { once: true })

  // Salto con tecla (bug QA 17/sep: solo respondía al click)
  const onKey = (e) => {
    // no robar atajos con modificadores (Ctrl/Cmd/Meta/Alt)
    if (e.ctrlKey || e.metaKey || e.altKey) return
    if (!e.repeat) finish()
  }
  document.addEventListener('keydown', onKey)

  const body = overlay.querySelector('#boot-body')
  const sep = overlay.querySelector('.boot-sep')
  if (sep) sep.style.display = 'none'

  // Logo ASCII con typewriter por línea
  const logoWrap = document.createElement('pre')
  logoWrap.className = 'boot-logo'
  body.appendChild(logoWrap)

  let logoLine = 0
  const drawLogo = () => {
    if (logoLine < LOGO.length) {
      logoWrap.textContent += LOGO[logoLine] + '\n'
      logoLine++
      next(drawLogo, 15)
    } else {
      drawLines()
    }
  }

  // Líneas de boot con typewriter
  let lineIdx = 0
  const bootLog = document.createElement('div')
  bootLog.className = 'boot-log'
  body.appendChild(bootLog)

  const drawLines = () => {
    if (lineIdx >= LINES.length) {
      progress() // arranca la barra
      return
    }
    const [label, status] = LINES[lineIdx]
    const row = document.createElement('div')
    row.className = 'boot-line'
    bootLog.appendChild(row)
    typeRow(row, label, status)
  }

  function typeRow(row, label, status, idx = 0) {
    if (idx <= label.length) {
      row.innerHTML = `<span class="boot-label">${label.slice(0, idx)}</span>`
      idx++
      next(() => typeRow(row, label, status, idx), 3)
    } else {
      row.innerHTML = `<span class="boot-label">${label}</span><span class="boot-status"> ${status}</span>`
      lineIdx++
      next(drawLines, 28)
    }
  }

  // Barra de progreso visual, acotada por el límite del arranque
  const barWrap = document.createElement('div')
  barWrap.className = 'boot-bar-wrap'
  const bar = document.createElement('div')
  bar.className = 'boot-bar'
  barWrap.appendChild(bar)
  body.appendChild(barWrap)

  let pct = 0
  function progress() {
    if (pct >= 100) {
      // READY_
      const ready = document.createElement('div')
      ready.className = 'boot-ready'
      ready.innerHTML = '<span class="dim">NODE: SOUTH-AMERICA-01</span> <span class="dim">STATUS: ONLINE</span><br>&gt; READY_'
      body.appendChild(ready)
      next(finish, 100)
      return
    }
    pct += Math.random() * 14 + 4
    pct = Math.min(100, pct)
    bar.style.width = pct + '%'
    next(progress, 60)
  }

  function finish() {
    if (done) return
    done = true
    clearTimeout(deadline)
    clearTimeout(animationTimer)
    try { sessionStorage.setItem(seenKey, '1') } catch {}
    document.removeEventListener('keydown', onKey)
    overlay.classList.add('hide')
    setTimeout(reveal, 180)
  }

  drawLogo()
}
