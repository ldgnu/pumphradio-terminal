/**
 * audio.js — Player global persistente con Web Audio.
 *
 * Singleton a nivel de módulo: el <audio> se crea una vez y NUNCA se destruye.
 * Para el visualizador real usa un grafo Web Audio:
 *   mediaElementSource → analyser → gain → destination
 * El stream de Zeno manda `access-control-allow-origin: *`, así que
 * crossOrigin='anonymous' permite que el AnalyserNode reciba audio real.
 * Si un stream NO manda CORS, hay fallback: se recarga sin analizador
 * (visualizer pasa a modo simulado) y el audio no se corta.
 *
 * Metadata:
 *  - "zeno-sse": EventSource a api.zeno.fm/mounts/metadata/subscribe/<id>
 *  - "none":     sin metadata
 */
import { setPlaying, setLoading, setNow, getState, setVolume as storeSetVolume, setBuffered } from '../store.js'
import { parseStreamTitle } from './metadata.js'
import { enrich } from './enrich.js'
import { AnalyserBridge } from '../visualizer/analyser.js'

class AudioEngine {
  constructor() {
    this.audio = this._createAudio(true)
    this.station = null
    this.eventSource = null
    this.reconnectTimer = null
    this.reconnectAttempts = 0
    this.maxReconnect = 5
    this.baseDelay = 3000
    this.corsFallback = false
    // FIX visualizador: el grafo Web Audio se construye PEREZOSO, en el primer
    // gesto del usuario (no acá). Si se construye al cargar la página, el
    // AudioContext arranca suspended; cuando el elemento ya suena (autoplay
    // muteado) y recién después se hace resume(), Chrome/Safari dejan el
    // MediaElementSourceNode en silencio para siempre (energía 0 → visualizer
    // en SIM eterno). Construir el grafo DENTRO del gesto reproduce el orden
    // resume→play que sí funciona (verificado con repro headless).
    this.bridge = null
    this._rebuilds = 0
    this.lastTitle = ''
    // El grafo Web Audio solo se arma dentro de un gesto real del usuario.
    // Este flag es la garantía central: ensureBridge() lo consulta, así el
    // invariant no depende de que cada call site se acuerde de no llamar.
    this._hasGesture = false
    this._bindGesture()
    this.bindEvents()
  }

  // Crea el elemento <audio> y lo ADJUNTA al DOM (oculto).
  // iOS/Safari: un elemento creado con new Audio() y nunca insertado en el
  // documento no participa del pipeline de media de forma confiable —
  // createMediaElementSource() sobre un elemento huérfano deja el grafo en
  // silencio (el visualizer se queda sin señal para siempre). Además iOS
  // necesita playsinline explícito. Un solo lugar para los 4 sitios que
  // recrean el elemento (init, toFallback, restoreCors, rebuildGraph).
  _createAudio(withCors) {
    const a = document.createElement('audio')
    a.preload = 'none'
    a.playsInline = true
    a.setAttribute('playsinline', '')
    a.setAttribute('webkit-playsinline', '')
    if (withCors) a.crossOrigin = 'anonymous' // analizador real (requiere CORS)
    a.id = 'pumphradio-audio'
    a.style.display = 'none'
    // Sacar el anterior del DOM para no acumular elementos fantasma
    // (cada uno seguiría conectado al contexto viejo).
    try {
      document.querySelectorAll('audio#pumphradio-audio').forEach((old) => old.remove())
    } catch { /* ignore */ }
    try { document.body.appendChild(a) } catch { /* pre-DOM: se adjunta al vuelo */ }
    this._attachWhenReady(a)
    return a
  }

  // Si el motor arranca antes de que exista <body>, adjuntar en cuanto se pueda.
  _attachWhenReady(a) {
    if (a.isConnected) return
    const attach = () => {
      if (a.isConnected) return
      try { document.body?.appendChild(a) } catch { /* ignore */ }
    }
    if (document.body) attach()
    else document.addEventListener('DOMContentLoaded', attach, { once: true })
  }

  // Marca "hubo gesto real" (pointer/tecla). Se registra en el constructor, o
  // sea ANTES que los listeners de main.js: cuando unmuteAutostart() o play()
  // llamen a ensureBridge() en el mismo evento, el flag ya está puesto.
  // capture:true para correr antes que cualquier otro handler (y que un
  // stopPropagation de otro componente no lo saltee).
  _bindGesture() {
    const mark = () => { this._hasGesture = true }
    for (const evt of ['pointerdown', 'touchend', 'keydown']) {
      document.addEventListener(evt, mark, { passive: true, capture: true })
    }
  }

  // Construye el grafo la primera vez que hay un gesto real (click/tecla).
    // NO llamar desde código que corre sin gesto: el ctx nacería suspended y el
    // elemento sonando → silencio permanente en el analyser (ver commit
    // 3f98a87). El flag `_hasGesture` lo hace estructural en vez de rely-on-
    // comment: el fast path de loadStation() con el autostart muteado dispara
    // play() al boot SIN gesto, y desde ahí el ctx quedaba suspended siempre.
    ensureBridge() {
      if (this.corsFallback || this.bridge) return this.bridge
      if (!this._hasGesture) return null // sin gesto: NO se arma el grafo
      try {
        this.bridge = new AnalyserBridge(this.audio)
        this.bridge.ensureRunning()
        // El grafo recién armado empieza con gain hardcodeado (0.8) y el
        // elemento en volume nativo: hay que aplicar el volumen real del store
        // o el usuario escucha siempre al 80% y VOL % miente.
        this.applyVolume(getState().volume)
      } catch (e) {
        console.warn('[audio] no se pudo construir el grafo Web Audio:', e.message)
        this.bridge = null
      }
      return this.bridge
    }

  bindEvents() {
    this.audio.onplay = () => { setPlaying(true); this.bridge?.ensureRunning() }
    this.audio.onpause = () => setPlaying(false)
    this.audio.onwaiting = () => setLoading(true)
    this.audio.onplaying = () => {
      setLoading(false)
      // Reconexión lograda: resetear el contador de reintentos. Sin esto,
      // micro-cortes acumulados a lo largo de una sesión larga agotaban el
      // techo de scheduleReconnect() y la radio quedaba sin recuperación
      // para siempre aunque el stream estuviera sano.
      this.reconnectAttempts = 0
      if (this.reconnectTimer) { clearTimeout(this.reconnectTimer); this.reconnectTimer = null }
      this.logTimeToAudio()
    }
    this.audio.onerror = () => {
      setLoading(false)
      // Si estábamos en modo CORS (analizador real) y falla, recargar sin él
      if (!this.corsFallback) {
        this.toFallback()
      }
      this.scheduleReconnect()
    }
    this.syncBuffered()
    // Eventos que mantienen el buffer al día sin polling: 'progress' cada vez
    // que el navegador descarga del stream, 'timeupdate' mientras avanza.
    this.audio.addEventListener('progress', () => this.syncBuffered())
    this.audio.addEventListener('timeupdate', () => this.syncBuffered())
  }

  // Segundos REALES de audioahead: el último rango buffered del elemento menos
  // currentTime. Para un stream vivo no da un % (no hay duración total), así que
  // se expone en segundos. Antes la status bar inventaba un porcentaje con
  // Math.random() — dato falso en una interfaz que se presenta como terminal.
  // Los eventos 'progress'/'timeupdate'/'waiting'/'playing' mantienen el valor
  // fresco sin polling.
  syncBuffered() {
    const a = this.audio
    if (!a) return
    const ranges = a.buffered
    let ahead = 0
    try {
      if (ranges && ranges.length) ahead = Math.max(0, ranges.end(ranges.length - 1) - a.currentTime)
    } catch { ahead = 0 }
    if (!isFinite(ahead)) ahead = 0
    setBuffered(ahead)
  }

  // Pasa a modo sin-Web-Audio (stream sin CORS): audio sigue, visualizer simulado.
  toFallback() {
    this.corsFallback = true
    try { this.bridge.disconnect() } catch { /* ignore */ }
    try { if (this.bridge.ctx && this.bridge.ctx.state !== 'closed') this.bridge.ctx.close() } catch { /* ignore */ }
    // recrear audio sin crossOrigin
    this.audio.pause()
    const src = this.audio.src
    this.audio = this._createAudio(false)
    this.audio.volume = getState().volume / 100
    if (src) this.audio.src = src
    // rebind
    const that = this
    this.audio.onplay = () => setPlaying(true)
    this.audio.onpause = () => setPlaying(false)
    this.audio.onwaiting = () => setLoading(true)
    this.audio.onplaying = () => {
      setLoading(false)
      // igual que en bindEvents: reconexión lograda → resetear reintentos
      this.reconnectAttempts = 0
      if (this.reconnectTimer) { clearTimeout(this.reconnectTimer); this.reconnectTimer = null }
    }
    // rebinding manual acá: mantener el BUFFER de la status bar vivo también
    // en fallback (sin estos listeners quedaba congelado en el último valor).
    this.audio.addEventListener('progress', () => this.syncBuffered())
    this.audio.addEventListener('timeupdate', () => this.syncBuffered())
    // Sin reconexión el stream queda muerto para siempre en este modo.
    this.audio.onerror = () => {
      setLoading(false)
      this.scheduleReconnect()
    }
    if (src) { this.audio.load(); this.audio.play().catch(() => setLoading(false)) }
    console.warn('[audio] CORS fallback (sin analizador real)')
    that.bridge = null
  }

  // Reintenta el modo con analizador: recrea el <audio> con crossOrigin y
  // reconstruye el grafo Web Audio. Para recuparse de toFallback() cuando el
  // stream vuelve a mandar CORS (p.ej. Zeno cambió de backend).
  restoreCors() {
    if (!this.corsFallback) return false
    // MISMO invariant que ensureBridge()/rebuildGraph(): el grafo Web Audio
    // solo se arma con un gesto real del usuario. restoreCors() se llama
    // desde el rAF del visualizer (sin gesto garantizado): armar acá el
    // grafo nace un AudioContext suspended con el elemento ya sonando →
    // el MediaElementSource queda MUDO para siempre (la radio se apaga y
    // parece "stream caído"). Sin gesto: seguir en fallback (el audio
    // nativo sigue sonando) y esperar el próximo gesto.
    if (!this._hasGesture) return false
    const src = this.audio.src
    this.audio.pause()
    this.audio = this._createAudio(true)
    this.audio.volume = getState().volume / 100
    if (src) this.audio.src = src
    this.bridge = new AnalyserBridge(this.audio)
    this.corsFallback = false
    // El bridge nuevo nace con gain 0.8 hardcodeado (AnalyserBridge.build):
    // aplicar el volumen real del store y arrancar el ctx, igual que
    // ensureBridge() y rebuildGraph() hacen. Sin esto el usuario escuchaba
    // al 80% y el VOL % mentía justo después de un restore.
    this.bridge.ensureRunning()
    this.applyVolume(getState().volume)
    this.bindEvents()
    if (src) { this.audio.load(); this.audio.play().catch(() => setLoading(false)) }
    console.info('[audio] CORS restaurado (analizador real de vuelta)')
    return true
  }

  // Autostart: autoplay MUTEADO (los browsers lo permiten sin gesto).
  // Bufferiza Y reproduce en silencio; al primer gesto del usuario se
  // desmutea → la radio ya suena al instante en vez de arrancar de cero.
  tryAutostart(station) {
    if (!station?.streamUrl) return false
    if (this._autostarted) return true
    this._autostarted = true
    this.loadStation(station)
    this.audio.muted = true // clave: muteado el autoplay no se bloquea
    this.playWithRetry()
    // si el navegador igual lo bloquea, limpiar el flag muteado para no
    // desmutear una reproducción que nunca arrancó
    this.audio.play().catch(() => { this.audio.muted = false })
    return true
  }

  // Desmutea el autostart en el primer gesto (click/touch/tecla).
  unmuteAutostart() {
    if (!this._autostarted || !this.audio.muted) return
    this.audio.muted = false
    // Marca temporal: este mismo gesto va a generar además un click en el
    // botón play (pointerdown → click). toggle() la consume para NO pausar
    // lo que el usuario acaba de arrancar (bug iPhone).
    this._justUnmutedAt = (typeof performance !== 'undefined' ? performance.now() : Date.now())
    // primer gesto: acá sí (y es el momento clave) para construir el grafo
    this.ensureBridge()
    // si el autoplay muteado quedó pausado (algunos browsers), reanudar ya
    // con el gesto del usuario como desbloqueo
    if (this.audio.paused && this.audio.src) this.playWithRetry()
  }

  loadStation(station) {
    if (!station?.streamUrl) return
    if (this.eventSource) { this.eventSource.close(); this.eventSource = null }
    if (this.reconnectTimer) { clearTimeout(this.reconnectTimer); this.reconnectTimer = null }
    this.reconnectAttempts = 0
    this.station = station

    // Fast path: ya es la estación actual. Si suena, nada; si está pausada,
    // solo play() (el buffer vivo sigue conectado → arranque inmediato).
    if (this.audio.src === station.streamUrl) {
      if (this.audio.paused) { this.play() } else { setLoading(false) }
      this.connectMetadata(station)
      return
    }

    // Cambio de estación: cortar en seco el stream anterior ANTES de asignar
    // el nuevo. Sin esto, el buffer del viejo seguía vivo y al hacer play() del
    // nuevo quedaban las DOS radios sonando a la vez (reportado por Javi).
    // pause() + removeAttribute('src') + load() es la secuencia que realmente
    // descarta el buffer; solo cambiar src no lo garantiza.
    const prev = this.audio.src
    if (prev && prev !== station.streamUrl) {
      try {
        this.audio.pause()
        this.audio.removeAttribute('src')
        this.audio.load()
      } catch { /* ignore */ }
    }

    this.audio.src = station.streamUrl
    this.applyVolume(getState().volume)
    setLoading(true)
    this.audio.load()
    // Al cambiar de estación soltamos los preloaders sobrantes: si no, quedan
    // hasta 4 conexiones abiertas a Zeno consumiendo datos de más.
    this._releasePreloadersExcept(station.id)
    // OJO: sin ensureBridge() acá — loadStation() también corre sin gesto
    // (tryAutostart al boot). El grafo lo arman play()/unmuteAutostart,
    // que siempre son gesto.
    this.audio.play().catch(() => setLoading(false))
    // La estación ya quedó cargada en el elemento principal: su preloader
    // (creado por prefetch/warm) queda duplicando la conexión a Zeno mientras
    // se escucha. Se libera al primer 'playing' real (y por techo de tiempo
    // si el evento nunca llega) para no dejar 2 conexiones vivas al mount.
    this._releasePreloaderWhenLive(station.id)

    this.connectMetadata(station)
  }

  // Precarga temprana: se llama en pointerdown del selector de estación
  // (~100-300ms antes del click). Usa un elemento DESCARTABLE, nunca el que
  // está reproduciendo: pisar audio.src del elemento activo dejaba el stream
  // anterior con buffer vivo y sonaban las dos radios a la vez.
  prefetch(station) {
    if (!station?.streamUrl) return
    if (this.station?.id === station.id) return
    const pre = this._getPreloader(station.id)
    if (!pre) return
    if (pre.dataset.url === station.streamUrl) return // ya está precargado
    pre.dataset.url = station.streamUrl
    pre.src = station.streamUrl
    try { pre.load() } catch { /* ignore */ }
  }

  // Warm-up al abrir la página: bufferiza la estación elegida SIN reproducir.
  // Igual que prefetch(): elemento aparte, jamás el activo.
  warm(station) {
    if (!station?.streamUrl) return
    if (this.station?.id === station.id) return
    this.station = station
    this.prefetch(station)
    this.connectMetadata(station)
  }

  // Elemento de precarga por estación (reusa uno existente). Vive fuera del
  // grafo Web Audio y nunca se reproduce: solo llena buffer del stream.
  _getPreloader(stationId) {
    if (!this._preloaders) this._preloaders = new Map()
    if (this._preloaders.has(stationId)) return this._preloaders.get(stationId)
    const a = document.createElement('audio')
    a.preload = 'auto'
    a.muted = true
    a.crossOrigin = 'anonymous'
    a.dataset.preloadFor = stationId
    a.style.display = 'none'
    try { document.body.appendChild(a) } catch { return null }
    this._preloaders.set(stationId, a)
    return a
  }

  // Suelta un preloader (al cambiar de estación o cerrar): cortar src + load()
  // libera la conexión al stream en vez de dejarla colgada consumiendo datos.
  _releasePreloader(stationId) {
    const a = this._preloaders?.get(stationId)
    if (!a) return
    try { a.pause(); a.removeAttribute('src'); a.load() } catch { /* ignore */ }
    try { a.remove() } catch { /* ignore */ }
    this._preloaders.delete(stationId)
  }

  // Libera TODOS los preloaders menos el indicado (evita 4 conexiones vivas).
  _releasePreloadersExcept(stationId) {
    for (const id of [...(this._preloaders?.keys() || [])]) {
      if (id !== stationId) this._releasePreloader(id)
    }
  }

  // Suelta el preloader de la estación que acaba de arrancar en el elemento
  // principal: mientras se escucha, ese preloader mantiene una SEGUNDA
  // conexión viva al mismo mount de Zeno (consumo de datos duplicado) hasta
  // que el usuario cambie de estación. Se libera al primer 'playing' y, si
  // el evento no llega, por techo de tiempo de todos modos. Liberar dos
  // veces es inofensivo (_releasePreloader chequea que exista).
  _releasePreloaderWhenLive(stationId) {
    if (!this._preloaders?.has(stationId)) return
    const release = () => this._releasePreloader(stationId)
    this.audio.addEventListener('playing', release, { once: true })
    setTimeout(() => {
      try { this.audio.removeEventListener('playing', release) } catch { /* ignore */ }
      release()
    }, 12000)
  }

  connectMetadata(station) {
    if (station.metaType === 'zeno-sse' && station.metadataUrl) {
      this._metadataRetries = 0
      this._openMetadata(station)
    } else if (station.metaType === 'none') {
      setNow({ artist: station.name, track: '', streamTitle: '', source: 'none' })
    }
  }

  // Abre el SSE de metadata de Zeno. Un error puntual de red lo maneja el
  // propio EventSource (reconecta solo), pero si la conexión muere de forma
  // definitiva (endpoint caído, HTTP != 200, CORS) readyState queda CLOSED y
  // NADIE lo reabre: "now playing" se congelaba con el último título para
  // siempre. Acá se reabre con backoff (15s → 30s → ... techo 5 intentos) y
  // solo si la estación sigue siendo la misma (cortes limpios al cambiar).
  _openMetadata(station) {
    let es
    try {
      es = new EventSource(station.metadataUrl)
    } catch { /* ignore */ return }
    this.eventSource = es
    es.onmessage = (e) => {
      try {
        const data = JSON.parse(e.data)
        if (data.streamTitle) this.handleTitle(data.streamTitle)
      } catch { /* ignore */ }
    }
    es.onerror = () => {
      if (es.readyState !== EventSource.CLOSED) return // reconexión propia: no tocar
      es.close()
      if (this.eventSource === es) this.eventSource = null
      if (this.station?.id !== station.id) return
      if ((this._metadataRetries || 0) >= 5) return
      this._metadataRetries = (this._metadataRetries || 0) + 1
      const delay = 15000 * this._metadataRetries
      console.warn(`[audio] metadata SSE muerta, reintento en ${delay / 1000}s`)
      setTimeout(() => {
        if (this.station?.id === station.id && !this.eventSource) {
          this._openMetadata(station)
        }
      }, delay)
    }
  }

  handleTitle(streamTitle) {
    if (streamTitle === this.lastTitle) return
    this.lastTitle = streamTitle
    const meta = parseStreamTitle(streamTitle, this.station?.name)
    setNow(meta)
    // Enriquecer en background (no bloquea UI)
    if (meta.artist && meta.track) {
      enrich(meta.artist, meta.track).then((data) => {
        if (this.lastTitle !== streamTitle) return // otro track ganó la carrera
        setNow({ ...meta, ...data })
      }).catch(() => { /* ignore */ })
    }
  }

  scheduleReconnect() {
    if (this.reconnectAttempts >= this.maxReconnect) return
    this.reconnectAttempts++
    const delay = this.baseDelay * Math.pow(1.5, this.reconnectAttempts - 1)
    this.reconnectTimer = setTimeout(() => {
      if (!this.station?.streamUrl) return
      setLoading(true)
      this.audio.src = this.station.streamUrl
      this.audio.load()
      this.audio.play().catch(() => setLoading(false))
    }, delay)
  }

  // Métrica time-to-audio (prioridad 3 de Javi): tiempo desde el gesto de play
  // hasta el evento 'playing' real. Log + expuesto en window.__pumph.ttfa
  // para poder medirlo desde QA externo sin tocar el DOM.
  logTimeToAudio() {
    if (!this._playRequestedAt) return
    const ms = Math.round(performance.now() - this._playRequestedAt)
    this._playRequestedAt = null
    console.info(`[audio] time-to-audio ${ms}ms (${this.station?.id || '?'})`)
    window.__pumph = window.__pumph || {}
    window.__pumph.ttfa = ms
    window.__pumph.ttfa_station = this.station?.id || null
  }

  play() {
    this.ensureBridge() // dentro del gesto → resume/build en el orden correcto
    if (!this.audio.src) {
      const st = getState().station || this.station
      if (st?.streamUrl) { this.loadStation(st); return }
    }
    if (this.audio.src) this.playWithRetry()
  }

  // play() con reintento: en el primer click, la load() del warm-up puede
  // seguir en curso → play() rechaza con AbortError y muere en silencio.
  // Reintentar cuando el stream esté listo (canplay) en vez de tragarse el error.
  playWithRetry() {
    const a = this.audio
    if (!this._playRequestedAt) this._playRequestedAt = performance.now()
    const p = a.play()
    if (!p) return
    p.catch((err) => {
      if (err?.name === 'AbortError') {
        const retry = () => {
          a.removeEventListener('canplay', retry)
          a.play().catch(() => setLoading(false))
        }
        a.addEventListener('canplay', retry)
        // techo de seguridad: si nunca llega canplay, liberar el "loading"
        setTimeout(() => a.removeEventListener('canplay', retry), 10000)
      } else {
        // NotAllowedError (sin gesto), NotSupportedError, red: feedback al usuario
        setLoading(false)
      }
    })
  }
  pause() { this.audio.pause() }

  // ¿Estamos en autostart muteado? (elemento reproduciendo en silencio,
  // esperando el primer gesto del usuario para desmutear).
  isMutedAutostart() {
    return !!(this._autostarted && this.audio && this.audio.muted && !this.audio.paused)
  }

  toggle() {
    // BUG iPhone: con autostart muteado el elemento YA está reproduciendo.
    // El primer tap disparaba unmuteAutostart() (listener global de
    // pointerdown) y después este toggle() veía "no está pausado" → PAUSABA
    // la radio. Resultado: en iPhone el primer toque en play apagaba el
    // audio y el visualizer quedaba muerto (parecía que "no funciona").
    // Con autostart muteado, tocar play = desmutear, nunca pausar.
    if (this.isMutedAutostart()) {
      this.unmuteAutostart()
      return
    }
    // El listener global de unmute ya corrió en este mismo gesto: el usuario
    // quiso empezar a escuchar, así que NO se alterna (se consume la marca).
    const now = (typeof performance !== 'undefined' ? performance.now() : Date.now())
    if (this._justUnmutedAt && now - this._justUnmutedAt < 800) {
      this._justUnmutedAt = 0
      if (this.audio.paused && this.audio.src) this.playWithRetry()
      return
    }
    this.audio.paused ? this.play() : this.pause()
  }

  applyVolume(v) {
    const vol = Math.max(0, Math.min(100, v))
    if (this.bridge && this.bridge.gain) {
      // iOS ignora audio.volume — usamos SOLO el GainNode para controlar volumen.
      // No tocar this.audio.volume para evitar doble-atenuación en desktop.
      // setValueAtTime evita glitches/ramps en iOS.
      const now = this.bridge.ctx.currentTime
      this.bridge.gain.gain.setValueAtTime(vol / 100, now)
    } else {
      // Fallback: sin bridge (CORS fallback), usar audio.volume nativo
      this.audio.volume = vol / 100
    }
  }

  setVolume(v) {
    const vol = Math.max(0, Math.min(100, v))
    const currentVol = getState().volume
    // Si estamos muteando (vol=0) y habia volumen > 0, guardar como previo
    if (vol === 0 && currentVol > 0) {
      localStorage.setItem('pumphradio_previous_volume', String(currentVol))
    }
    // OJO: acá NO va ensureBridge(). setVolume() también corre al boot vía
    // initVolume() SIN gesto del usuario → construiría el grafo suspended
    // con el elemento ya sonando → MediaElementSource mudo para siempre
    // (bug del visualizador en SIM). El grafo lo construyen las rutas con
    // gesto real: unmuteAutostart (pointerdown/keydown global) y play().
    this.applyVolume(vol)
    storeSetVolume(vol)
    localStorage.setItem('pumphradio_volume', String(vol))
  }

  initVolume() {
    const saved = parseInt(localStorage.getItem('pumphradio_volume') || '80', 10)
    // Si el volumen guardado es 0 (quedo muteado en una sesion anterior),
    // arrancar con el volumen previo (o default 80) para no iniciar mudo.
    if (saved === 0) {
      const prev = parseInt(localStorage.getItem('pumphradio_previous_volume') || '80', 10)
      this.setVolume(prev)
    } else {
      this.setVolume(saved)
    }
  }

  // Reconstruye el grafo COMPLETO (elemento nuevo + ctx nuevo) para escapar
  // del estado "source en silencio permanente" de Chrome/Safari: si el
  // elemento arrancó a sonar con el AudioContext suspendido, el resume()
  // tardío no recupera el MediaElementSource. La única salida sana es
  // re-crear el <audio> y el grafo dentro de un contexto ya desbloqueado.
  // La llama el visualizer cuando detecta energía 0 sostenida sonando.
  // Respeta el mismo invariant que ensureBridge(): sin gesto previo NO se arma
  // (si no, el "arreglo" reintroduce el ctx suspended que queremos evitar).
  rebuildGraph() {
    if (this.corsFallback) return false
    if (!this._hasGesture) return false
    if (this._rebuilds >= 3) return false // techo: no rebuild infinito
    const src = this.audio.src
    if (!src) return false
    console.warn('[audio] rebuild del grafo Web Audio (source en silencio)')
    try { this.bridge?.disconnect() } catch { /* ignore */ }
    try { if (this.bridge?.ctx && this.bridge.ctx.state !== 'closed') this.bridge.ctx.close() } catch { /* ignore */ }
    const wasPlaying = !this.audio.paused
    this.audio.pause()
    // NO tocar audio.volume: cuando hay grafo, el volumen vive SOLO en el
    // GainNode (ver applyVolume: audio.volume nativo + gain = doble
    // atenuación; en iOS el nativo se ignora y el gain gana de todos modos).
    this.audio = this._createAudio(true)
    this.audio.src = src
    this.bindEvents()
    this.bridge = new AnalyserBridge(this.audio)
    this._rebuilds++
    // El bridge nuevo nace con gain 0.8 hardcodeado (AnalyserBridge.build):
    // aplicar el volumen real del store o el usuario escucha al 80% y VOL %
    // miente justo después de un rebuild.
    this.applyVolume(getState().volume)
    if (wasPlaying || this.station) {
      this.audio.load()
      // el rebuild lo dispara el visualizer (rAF) tras un gesto previo del
      // usuario: el ctx nuevo arranca resume-able. Si el play falla, cae al
      // flujo normal de loading/reconnect.
      this.bridge.ensureRunning()
      this.audio.play().catch(() => setLoading(false))
    }
    return true
  }

  getAnalyser() {
    return this.corsFallback || !this.bridge ? null : this.bridge
  }
}

export const audio = new AudioEngine()
