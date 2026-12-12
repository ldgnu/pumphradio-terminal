/**
 * command.js — Command palette. Se abre con "/".
 * pumphradio > <comando>
 *
 * Comandos PHASE 1 (funcionales):
 *   play | pause | next | station <id|num> | stations
 *   volume <0-100> | help | quit
 * (artist/track/news/discover/visualizer se expanden en fases posteriores)
 */
import { STATIONS, getState, setStation, setVisualizer, setView } from '../store.js'
import { audio } from '../engine/audio.js'
import { renderForStation } from '../news/engine.js'
import { getHistory, getFavorites, toggleFavorite, getStats, fmtDuration, isFavorite } from '../session.js'
import { openHistory, openFavorites } from './views.js'
import { toggleAmbient, isAmbient } from './ambient.js'
import { openHelp } from './help.js'
import { setTheme, currentTheme, THEMES } from '../themes.js'
import { upcoming, nyeEvents, thisWeek, fmtLine, fmtRange, fmtLineupByDay, daysUntil, validateEvents, EVENTS } from '../events.js'

let input = null
let open = false

export function initCommand() {
  const line = document.getElementById('cmd-line')
  input = document.getElementById('cmd-input')
  if (!line || !input) return

  // Click en la línea de comando la abre
  line.addEventListener('click', () => { open = true; line.classList.add('open'); input.focus() })

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const val = input.value.trim()
      run(val)
      input.value = ''
      close()
    } else if (e.key === 'Escape') {
      input.value = ''
      close()
    }
  })
}

export function openCommand() {
  if (!input) return
  open = true
  document.getElementById('cmd-line').classList.add('open')
  input.focus()
}

function close() {
  open = false
  document.getElementById('cmd-line').classList.remove('open')
  input.blur()
}

function log(txt) {
  const area = document.getElementById('cmd-log')
  if (area) {
    area.textContent = txt
    setTimeout(() => { if (area.textContent === txt) area.textContent = '' }, 4000)
  }
}

function run(cmd) {
  // aceptar comandos con o sin "/" inicial (/stations ≡ stations)
  const [c, ...args] = cmd.replace(/^\//, '').trim().split(/\s+/)
  const a = args.join(' ').toLowerCase()

  switch (c) {
    case 'play': audio.play(); log('> play'); break
    case 'pause': audio.pause(); log('> pause'); break
    case 'next': nextStation(); break
    case 'station': {
      const st = resolveStation(a)
      if (st) { audio.loadStation(st); setStation(st); log('> station ' + st.name) }
      else log('> station not found: ' + a)
      break
    }
    case 'stations':
      log('> ' + STATIONS.filter(s => s.enabled).map(s => `0${s.num} ${s.name}`).join(' | '))
      break
    case 'news':
      renderForStation(getState().station)
      log('> signal intelligence · ' + (getState().station?.name || 'all'))
      break
    case 'nye':
    case 'nuevo':
    case 'nye26': {
      const list = nyeEvents()
      if (!list.length) {
        const next = upcoming()[0]
        log('> nye · sin eventos de fin de año cargados' + (next ? ' · próximo: ' + fmtLine(next) : ''))
        break
      }
      // Una sola línea (la consola es de un renglón): separador " ·· ".
      log('> NYE ' + list.length + ' · ' + list.map(e => fmtLine(e)).join('  ··  '))
      break
    }
    case 'week':
    case 'semana':
    case 'esta-semana': {
      const list = thisWeek()
      if (!list.length) {
        const next = upcoming()[0]
        log('> WEEK · nada en 7 días' + (next ? ' · próximo: ' + fmtLine(next) : ''))
        break
      }
      // Los que arrancan hoy o ya están en curso van primero (destacados).
      const hoy = list.filter(e => daysUntil(e.date) <= 0)
      const rest = list.filter(e => daysUntil(e.date) > 0)
      const all = [...hoy, ...rest]
      log('> WEEK ' + all.length + ' · ' + all.map(e => fmtLine(e)).join('  ··  '))
      break
    }
    case 'doctor':
    case 'check': {
      // Integridad de la agenda curada (fechas, ids, arrays).
      const probs = validateEvents()
      if (!probs.length) log('> DOCTOR OK · ' + EVENTS.length + ' eventos, 0 problemas')
      else log('> DOCTOR · ' + probs.length + ' problema(s): ' + probs.join(' · '))
      break
    }
    case 'events':
    case 'agenda':
    case 'shows': {
      const list = upcoming()
      if (!list.length) { log('> agenda vacía'); break }
      const lim = a === 'all' ? list.length : 4
      const shown = list.slice(0, lim)
      const tail = list.length > shown.length ? ` · +${list.length - shown.length} más (events all)` : ''
      log('> AGENDA ' + list.length + ' · ' + shown.map(e => fmtLine(e)).join('  ··  ') + tail)
      break
    }
    case 'event': {
      const list = upcoming()
      const q = a.trim()
      const e = list.find(x => x.id === q || x.name.toLowerCase().includes(q))
      if (!e) { log('> event not found: ' + (q || '(vacío)') + ' · try events'); break }
      const dias = daysUntil(e.date)
      const cuando = dias < 0 ? 'en curso' : dias === 0 ? 'HOY' : `en ${dias}d`
      // Si hay cartel por jornada, ese manda: el lineup plano repetiría a
      // todos los artistas sin decir qué día toca cada uno.
      const byDay = fmtLineupByDay(e)
      const lineup = byDay
        ? ' · POR DÍA: ' + byDay
        : (e.lineup.length ? ' · LINE-UP: ' + e.lineup.join(', ') : '')
      const note = e.note ? ' · ' + e.note : ''
      log(`> ${e.name} · ${fmtRange(e)} · ${cuando}${e.city ? ' · ' + e.city : ''}${e.venue ? ' · ' + e.venue : ''}${lineup}${note}`)
      break
    }
    case 'history':
    case 'log':
      openHistory()
      break
    case 'fav':
    case 'favorites':
    case '♥':
      openFavorites()
      break
    case 'ambient':
    case 'am':
      toggleAmbient()
      log(isAmbient() ? '> ambient ON' : '> ambient OFF')
      break
    case 'uptime':
      log('> session uptime: ' + fmtDuration(getStats().sessionSeconds) + ' · total: ' + fmtDuration(getStats().totalSeconds))
      break
    case 'stats':
      log('> stats · session ' + fmtDuration(getStats().sessionSeconds) + ' · total ' + fmtDuration(getStats().totalSeconds) + ' · tracks ' + getStats().totalTracks + ' · favs ' + getStats().favorites)
      break
    case 'theme': {
      const names = THEMES.map(t => t.id)
      if (a && names.includes(a)) {
        setTheme(a)
        log('> theme: ' + a)
      } else {
        log('> theme (' + currentTheme() + ') · ' + names.join(' | '))
      }
      break
    }
    case 'clear':
    case 'cls': {
      const area = document.getElementById('cmd-log')
      if (area) area.textContent = ''
      break
    }
    case 'whoami':
      log('> root@pump!station:~$ underground listener · node ' + (getState().station?.node || '---'))
      break
    case 'time':
      log('> ' + new Date().toISOString().slice(11, 19) + ' UTC')
      break
    case 'ls':
    case 'status':
      log('> ' + (getState().station?.name || 'no station') + ' · ' + (getState().playing ? 'PLAYING' : 'PAUSED') + ' · vol ' + getState().volume + '%')
      break
    case 'signal': {
      // Señal REAL medida del AnalyserNode (antes: 88 + Math.random(), un
      // dato inventado en una interfaz que se presenta como terminal).
      const an = audio.getAnalyser && audio.getAnalyser()
      const st = getState()
      if (!st.playing) { log('> SIGNAL --- · ' + (st.station?.name || 'no station') + ' · IDLE (sin reproduccion)'); break }
      if (!an || !an.ctx || an.ctx.state !== 'running') {
        log('> SIGNAL --- · ' + (st.station?.name || '?') + ' · sin analizador (CORS/sin gesto)')
        break
      }
      const f = an.readFrequency()
      let sum = 0
      for (let i = 0; i < f.length; i++) sum += f[i]
      const avg = sum / f.length              // 0..255
      const pct = Math.round((avg / 255) * 100) // % de escala del analizador
      const bars = '▮'.repeat(Math.max(0, Math.min(10, Math.round(pct / 10))))
      log('> SIGNAL ' + pct + '% ' + bars + ' · NODE ' + (st.station?.node || '---') + ' · BPM ' + (st.station?.bpmHint || '?') + ' · LIVE')
      break
    }
    case 'volume': {
      const v = parseInt(a, 10)
      if (!isNaN(v)) { audio.setVolume(v); log('> volume ' + v + '%') } else log('> usage: volume <0-100>')
      break
    }
    case 'visualizer':
    case 'viz':
      setVisualizer(a || 'spectrum'); log('> visualizer ' + (a || 'spectrum')); break
    case 'view':
      setView(a || 'nowplaying'); log('> view ' + (a || 'nowplaying')); break
    case 'help':
      openHelp()
      break
    case 'quit':
      close(); break
    case '': break
    default:
      log('> unknown command: ' + c + ' (try help)')
  }
}

function resolveStation(q) {
  if (!q) return null
  return STATIONS.find(s =>
    s.id === q ||
    s.name.toLowerCase() === q ||
    String(s.num) === q
  ) || null
}

function nextStation() {
  const enabled = STATIONS.filter(s => s.enabled)
  if (!enabled.length) return
  const cur = getState().station
  const idx = enabled.findIndex(s => s.id === cur?.id)
  const next = enabled[(idx + 1) % enabled.length]
  audio.loadStation(next)
  setStation(next)
}
