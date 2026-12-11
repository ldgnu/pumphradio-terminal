/**
 * events.js — Agenda de eventos de la escena harder styles.
 *
 * Datos curados a mano (no hay API ni RSS confiable de festivales: hardstyle.com
 * no tiene feed, Q-dance es SPA y los agregadores tipo Festileaks mezclan
 * géneros). Se mantiene acá y se refresca cuando hay anuncios.
 *
 * El comando `/nye` (New Year's Eve) filtra por la ventana de fin de año;
 * `events` sin filtro muestra todo lo que esté por venir.
 */

// `date` en formato ISO (YYYY-MM-DD) = primer día del evento.
export const EVENTS = [
  {
    id: 'hardshift-2026',
    name: 'Hardshift Festival',
    date: '2026-12-04',
    endDate: '2026-12-05',
    city: 'Múnich',
    country: 'DE',
    venue: 'Zenith',
    lineup: ['Angerfist', 'Neophyte', 'Sub Zero Project', 'Phuture Noize', 'D-Block & S-te-Fan', 'Rebelion', 'Sound Rush'],
    tags: ['hardstyle', 'hardcore'],
    note: '4 escenarios · +40 acts.'
  },
  {
    id: 'dystopia-2026',
    name: 'Dystopia',
    date: '2026-12-04',
    endDate: '2026-12-05',
    city: 'Mannheim',
    country: 'DE',
    venue: '',
    lineup: ['Billx', 'The Prophet', 'Sound Rush'],
    tags: ['hardstyle', 'frenchcore']
  },
  {
    id: 'toxicator-2026',
    name: 'Toxicator',
    date: '2026-12-05',
    endDate: '2026-12-06',
    city: 'Mannheim',
    country: 'DE',
    venue: 'Maimarkthalle',
    lineup: [],
    tags: ['hardstyle', 'hardcore'],
    note: '3 pisos · 20:00 a 06:00. Anthem oficial: GIFTIG (Dr Donk & DIKKE BAAP).'
  },
  {
    id: 'epik-2026',
    name: 'EPIK Festival',
    date: '2026-12-12',
    city: 'Sídney',
    country: 'AU',
    venue: '',
    lineup: ['Project One', 'Code Black', 'Phuture Noize', 'Rebelion'],
    tags: ['hardstyle'],
    note: 'Estreno mundial de "MWI" de Rebelion.'
  },
  {
    id: 'army-of-hardcore-2026',
    name: 'Army of Hardcore',
    date: '2026-12-25',
    city: 'Oberhausen',
    country: 'DE',
    venue: 'Turbinenhalle',
    lineup: ['Angerfist', 'DRS', 'Korsakoff', 'Miss K8', 'Partyraiser', 'The Dark Horror', 'Marc Acardipane'],
    tags: ['hardcore'],
    note: '7 áreas · +60 acts. Cartel completo por área publicado.'
  },
  {
    id: 'thunderdome-2026',
    name: 'Thunderdome',
    date: '2026-12-11',
    endDate: '2026-12-12',
    city: 'Amberes',
    country: 'BE',
    venue: 'Sportpaleis',
    lineup: ['Angerfist', 'Miss K8', 'Deadly Guns', 'Dr. Peacock'],
    tags: ['hardcore'],
    note: 'AFAS Dome · dos noches ORDER & CHAOS. Viernes agotado. Cartel completo por noche publicado.'
  },
  {
    id: 'fcknye-2026',
    name: 'FCKNYE Festival',
    date: '2026-12-30',
    endDate: '2027-01-01',
    city: 'Bruselas',
    country: 'BE',
    venue: 'Brussels Expo',
    lineup: ['Angerfist', 'Showtek', 'Rebelion', 'Partyraiser', 'Rooler', 'Sickmode', 'Dimitri K', 'Miss K8'],
    tags: ['hardstyle', 'hardcore', 'rawstyle'],
    note: 'Tres días: 30 y 31 dic + 1 ene. Battles tipo Deadly Guns vs Miss K8.'
  },
  {
    id: 'bloodline-2027',
    name: 'Bloodline: Warbound Protocol',
    date: '2027-01-09',
    city: 'Róterdam',
    country: 'NL',
    venue: 'Maassilo',
    lineup: ['Unresolved', 'Radical Redemption', 'Rejecta', 'Bloodlust', 'E-Force'],
    tags: ['rawstyle', 'hardcore'],
    note: 'Release party del álbum nuevo de Unresolved · 13:00 a 23:00. Fase 1 sold out.'
  },
  {
    id: 'rebirth-2027',
    name: 'REBiRTH Festival',
    date: '2027-04-09',
    endDate: '2027-04-11',
    city: 'Haaren',
    country: 'NL',
    venue: 'Evenemententerrein',
    lineup: [],
    tags: ['hardstyle', 'hardcore'],
    note: '300+ artistas confirmados · 13 REBiRTH Evolution Specials.'
  },
  {
    id: 'defqon1-2027',
    name: 'Defqon.1 — The Deepening',
    date: '2027-06-24',
    endDate: '2027-06-27',
    city: 'Biddinghuizen',
    country: 'NL',
    venue: 'Evenemententerrein Walibi',
    lineup: [],
    tags: ['hardstyle', 'hardcore'],
    note: 'SOLD OUT 8 meses antes. Anthem de Rebelion. Waiting list abierta en Q-dance.'
  },
  {
    id: 'dominator-2027',
    name: 'Dominator',
    date: '2027-07-15',
    endDate: '2027-07-17',
    city: 'Eersel',
    country: 'NL',
    venue: 'Evenemententerrein',
    lineup: [],
    tags: ['hardcore'],
    note: 'Se expande a 3 días (agrega jueves). Tema: FUEL THE CHAOS.'
  }
]

const MS_DAY = 86400000

/** Fecha de hoy a medianoche local (para comparar por día, no por hora). */
function today0 () {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  return d
}

/** Días que faltan desde hoy hasta `iso` (negativo = ya pasó). */
export function daysUntil (iso) {
  const t = new Date(iso + 'T00:00:00')
  if (Number.isNaN(t.getTime())) return NaN
  return Math.round((t - today0()) / MS_DAY)
}

/** Eventos que todavía no terminaron, ordenados por fecha. */
export function upcoming (list = EVENTS) {
  return list
    .filter(e => {
      const end = e.endDate || e.date
      return daysUntil(end) >= 0
    })
    .sort((a, b) => a.date.localeCompare(b.date))
}

/**
 * Ventana de fin de año: eventos que arrancan desde el 26/12 del año en curso
 * hasta el 2/01 del siguiente (los festivales de NYE caen ahí). Si hoy ya
 * estamos dentro de esa ventana, devuelve los que aún no terminaron.
 */
export function nyeEvents (now = new Date()) {
  const y = now.getFullYear()
  // La ventana cruza el cambio de año: el 1 y 2 de enero la ventana viva es la
  // que arrancó el 26/12 del año ANTERIOR (el 1/01 FCKNYE sigue en juego y no
  // tiene que desaparecer). Sin este anclaje, `from` saltaba al 26/12 del año
  // nuevo y `/nye` devolvía vacío justamente 31 dic → 2 ene, cuando más se usa.
  const enVentana = now.getMonth() === 0 && now.getDate() <= 2
  const from = `${enVentana ? y - 1 : y}-12-26`
  const to = `${enVentana ? y : y + 1}-01-02`
  const all = upcoming()
  return all.filter(e => {
    const start = e.date
    const end = e.endDate || e.date
    // solapamiento con la ventana
    return start <= to && end >= from
  })
}

/**
 * Eventos de "esta semana": arrancan dentro de los próximos 7 días (o ya
 * están en curso). Es la ventana que importa para promocionar en la radio.
 */
export function thisWeek (now = new Date()) {
  return upcoming().filter(e => {
    const d = daysUntil(e.date)
    const end = daysUntil(e.endDate || e.date)
    return end >= 0 && d <= 7
  })
}

/**
 * Chequeo de integridad de los datos curados. Devuelve la lista de problemas
 * (vacía = todo bien). Se usa en el build y en `events doctor`.
 *
 * Por qué existe: la agenda es data a mano; si un `endDate` es anterior al
 * `date`, o si una fecha es inválida, el filtro de `upcoming()` esconde el
 * evento en silencio y el sitio muestra una agenda incompleta sin avisar.
 */
export function validateEvents (list = EVENTS) {
  const problems = []
  const seen = new Set()
  const isoOk = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(new Date(s + 'T00:00:00').getTime())

  for (const e of list) {
    const who = e.id || e.name || '(sin id)'
    if (!e.id) problems.push(`${who}: falta id`)
    if (e.id && seen.has(e.id)) problems.push(`${who}: id duplicado`)
    if (e.id) seen.add(e.id)

    if (!isoOk(e.date)) problems.push(`${who}: date inválida (${e.date})`)
    if (e.endDate && !isoOk(e.endDate)) problems.push(`${who}: endDate inválida (${e.endDate})`)
    if (isoOk(e.date) && isoOk(e.endDate) && e.endDate < e.date) {
      problems.push(`${who}: endDate (${e.endDate}) es anterior a date (${e.date})`)
    }
    if (!Array.isArray(e.lineup)) problems.push(`${who}: lineup no es array`)
    if (!Array.isArray(e.tags)) problems.push(`${who}: tags no es array`)
  }
  return problems
}

/** "30 dic" / "30 dic – 1 ene" */
export function fmtRange (e) {
  const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
  const p = (iso) => {
    const [y, m, d] = iso.split('-').map(Number)
    return { d, m: MES[m - 1], y }
  }
  const a = p(e.date)
  if (!e.endDate || e.endDate === e.date) return `${a.d} ${a.m}`
  const b = p(e.endDate)
  if (a.m === b.m) return `${a.d}–${b.d} ${a.m}`
  return `${a.d} ${a.m} – ${b.d} ${b.m}`
}

/** Línea compacta para la línea de comando. */
export function fmtLine (e, { showDays = true } = {}) {
  const left = daysUntil(e.endDate || e.date)
  const when = showDays
    ? (left === 0 ? 'HOY' : left === 1 ? 'MAÑANA' : `en ${left}d`)
    : ''
  const parts = [`${fmtRange(e)} ${e.name}`]
  if (e.city) parts.push(e.city)
  if (when) parts.push(when)
  return parts.join(' · ')
}
