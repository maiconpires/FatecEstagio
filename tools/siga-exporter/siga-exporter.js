/*
 * Exportador de alunos do SIGA (Fatec) → CSV (+ ZIP de fotos) para o importador do FatecEstagio.
 *
 * Uso (ver README.md ao lado):
 *   1. No SIGA, abra Pessoal → Alunos → Catálogo de Alunos da Unidade.
 *   2. F12 → Console, cole este arquivo inteiro e tecle Enter.
 *   3. No painel que aparece: escolha cursos e situação → Iniciar.
 *
 * Para cada curso escolhido, com a situação escolhida: filtra, percorre todas as
 * páginas da lista e, para cada aluno, dispara o mesmo evento do clique no nome
 * (BTEXPANDIR). O redirecionamento para a ficha é interceptado: a URL da ficha é
 * lida via fetch, sem sair da lista. O script SÓ LÊ — nunca aciona botões de
 * salvar, excluir, inativar, enviar e-mail etc.
 *
 * Uso sem painel (console): sigaExport.run({ courseIds: ['24'], situacao: '1', autoDownload: false })
 * Opções globais (defina antes de colar): window.SIGA_EXPORT_OPTIONS = { delayMs: 250 }
 */
(() => {
  'use strict'

  // O SIGA é um <frameset>: a lógica e os dados ficam na janela principal; o painel,
  // dentro do frame "sistema" (remontado se o frame recarregar).
  const TOP = window.top
  if (TOP.sigaExport?.destroy) TOP.sigaExport.destroy()

  const OPTS = Object.assign({ delayMs: 250 }, TOP.SIGA_EXPORT_OPTIONS || {})
  const DEFAULT_SITUACAO = '1' // "Em Curso"
  const PAGE_SIZE = 50
  const LOG = '[siga-export]'
  const MSG_NOT_LIST = 'Abra Pessoal → Alunos → Catálogo de Alunos da Unidade para usar o exportador.'

  const COLUMNS = [
    ['ra', 'RA'],
    ['full_name', 'Nome'],
    ['social_name', 'Nome Social'],
    ['cpf', 'CPF'],
    ['birth_date', 'Nascimento'],
    ['nationality', 'Nacionalidade'],
    ['birthplace', 'Naturalidade'],
    ['sex', 'Sexo'],
    ['rg', 'RG/RNE'],
    ['email_institutional', 'Email Institucional'],
    ['email1', 'Email1'],
    ['email2', 'Email2'],
    ['phone1', 'Telefone1'],
    ['phone2', 'Telefone2'],
    ['course', 'Curso'],
  ]

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const frameEl = () => TOP.document.querySelector('frame[name="sistema"], iframe[name="sistema"]')
  const frame = () => TOP.frames['sistema']
  const doc = () => frame().document
  const txt = (s) => (s == null ? '' : String(s)).replace(/\s+/g, ' ').trim()
  const esc = (s) =>
    String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
  const slug = (s) =>
    txt(s)
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')

  const state = (TOP.sigaExport = {
    status: 'idle', // idle | running | done | stopped | error
    rows: [],
    errors: [],
    photos: new Map(), // RA → { data, ext, crc }
    photoErrors: [],
    perCourse: {},
    progress: { courseIndex: 0, courseCount: 0, course: '', page: 0 },
    stopRequested: false,
    run,
    stop() {
      this.stopRequested = true
      notify()
    },
    toCsv,
    download,
    downloadPhotos,
    destroy,
  })

  // ================================================================ lista
  function isListPage() {
    try {
      return (
        /acd_alunocatalogounidade_pes\.aspx$/i.test(frame().location.pathname) &&
        !!doc().getElementById('vFILTER_ACD_CURSOID')
      )
    } catch {
      return false
    }
  }

  const selectOptions = (id) =>
    [...(doc().getElementById(id)?.options || [])].map((o) => ({ id: o.value, name: txt(o.textContent) }))
  const listCourses = () => selectOptions('vFILTER_ACD_CURSOID').filter((o) => o.id !== '0')
  const listSituacoes = () => selectOptions('vGER_TIPOSITUACAOCURSOID')

  const listSignature = () =>
    [...doc().querySelectorAll('[id^="span_vACD_ALUNOCURSOREGISTROACADEMICOCURSO_"]')]
      .map((e) => txt(e.textContent))
      .join(',')

  async function waitIdle(timeoutMs = 20000) {
    const t0 = Date.now()
    while (frame().gx?.evt?.processing && Date.now() - t0 < timeoutMs) await sleep(100)
  }

  /** Clica e espera a lista mudar. Devolve false se não mudou (ex.: última página). */
  async function clickAndWaitList(buttonId, timeoutMs) {
    await waitIdle()
    const before = listSignature()
    doc().getElementById(buttonId).click()
    const t0 = Date.now()
    while (Date.now() - t0 < timeoutMs) {
      await sleep(200)
      if (listSignature() !== before) {
        await waitIdle()
        return true
      }
    }
    await waitIdle()
    return false
  }

  function listRows() {
    return [...doc().querySelectorAll('[id^="span_vPRO_PESSOALNOME_"]')].map((el) => {
      const row = el.id.slice(-4)
      return {
        row,
        ra: txt(doc().getElementById('span_vACD_ALUNOCURSOREGISTROACADEMICOCURSO_' + row)?.textContent),
        nameEl: el,
      }
    })
  }

  // ================================================================ ficha
  let captured = []
  let originalRedirect = null

  function patchRedirect() {
    const http = frame().gx.http
    originalRedirect = http.redirect
    http.redirect = (url) => {
      captured.push(String(url))
    }
  }

  function restoreRedirect() {
    try {
      if (originalRedirect) frame().gx.http.redirect = originalRedirect
    } catch {
      /* lista já não existe */
    }
    originalRedirect = null
  }

  /** Dispara o evento do clique no nome e devolve a URL da ficha (sem navegar). */
  async function fichaUrl(listRow) {
    await waitIdle()
    const n = captured.length
    frame().gx.evt.execEvt("E'BTEXPANDIR'." + listRow.row, listRow.nameEl)
    const t0 = Date.now()
    while (captured.length === n && Date.now() - t0 < 15000) await sleep(100)
    await waitIdle()
    return captured[n] || null
  }

  async function fetchFicha(url) {
    const abs = new URL(url, new URL('/fatec/', frame().location.href))
    const res = await fetch(abs, { credentials: 'include' })
    if (!res.ok) throw new Error('HTTP ' + res.status)
    return { fdoc: new DOMParser().parseFromString(await res.text(), 'text/html'), url: abs.href }
  }

  // ================================================================ foto
  const MAX_PHOTO_BYTES = 1024 * 1024 // mesmo limite do bucket student-photos
  const PLACEHOLDER_MIN = 5 // mesma imagem em ≥ 5 alunos = figura "sem foto" do SIGA

  /**
   * URLs da foto, a partir da miniatura da lista. O SIGA guarda o original em
   * /image//<CHAVE>.<EXT> (JPG ou PNG, ~110–400 px) e mostra variantes
   * <CHAVE>.ICS.<EXT> (ícone 20×26, na lista), .TMB.<EXT> e .ICO.<EXT> (120×120; em
   * JPEG mesmo quando EXT é PNG). Aluno sem foto aparece com /image//padrao.jpg, que
   * não casa com o padrão. O src vem com "\\" no lugar de "//"; o URL normaliza.
   */
  function photoUrls(listRow) {
    const src = doc().querySelector(`#span_vPRO_PESSOALFOTO_${listRow.row} img`)?.getAttribute('src') || ''
    const m = src.match(/^(.*[\\/]image[\\/]+[^\\/]+?)\.(?:ICS|TMB|ICO)\.(JPE?G|PNG)$/i)
    if (!m) return []
    const base = new URL(m[1], frame().location.href).href
    return [`${base}.${m[2]}`, `${base}.TMB.${m[2]}`]
  }

  /** JPEG/PNG pelos bytes iniciais (o content-type do SIGA não é confiável). */
  function imageExt(u8) {
    if (u8[0] === 0xff && u8[1] === 0xd8 && u8[2] === 0xff) return 'jpg'
    if (u8[0] === 0x89 && u8[1] === 0x50 && u8[2] === 0x4e && u8[3] === 0x47) return 'png'
    return null
  }

  /** Original; se faltar ou passar de 1 MB, a miniatura 120×120. null = aluno sem foto. */
  async function fetchPhoto(listRow) {
    const urls = photoUrls(listRow)
    if (urls.length === 0) return null
    for (const url of urls) {
      const res = await fetch(url, { credentials: 'include' })
      if (!res.ok) continue
      const data = new Uint8Array(await res.arrayBuffer())
      const ext = imageExt(data)
      if (ext && data.length <= MAX_PHOTO_BYTES) return { data, ext, crc: crc32(data) }
    }
    throw new Error('foto listada, mas não baixou (nem original nem miniatura)')
  }

  // ================================================================ zip (sem compressão)
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256)
    for (let n = 0; n < 256; n++) {
      let c = n
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      t[n] = c >>> 0
    }
    return t
  })()

  function crc32(u8) {
    let c = 0xffffffff
    for (let i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 0xff] ^ (c >>> 8)
    return (c ^ 0xffffffff) >>> 0
  }

  /** ZIP "stored" (JPEG/PNG já são comprimidos). files: [{ name, data: Uint8Array }] */
  function makeZip(files) {
    const enc = new TextEncoder()
    const now = new Date()
    const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)
    const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()
    const local = []
    const central = []
    let offset = 0
    for (const f of files) {
      const name = enc.encode(f.name)
      const crc = crc32(f.data)
      const size = f.data.length
      const lh = new DataView(new ArrayBuffer(30))
      lh.setUint32(0, 0x04034b50, true)
      lh.setUint16(4, 20, true) // versão necessária
      lh.setUint16(6, 0x0800, true) // nomes em UTF-8
      lh.setUint16(8, 0, true) // stored
      lh.setUint16(10, dosTime, true)
      lh.setUint16(12, dosDate, true)
      lh.setUint32(14, crc, true)
      lh.setUint32(18, size, true)
      lh.setUint32(22, size, true)
      lh.setUint16(26, name.length, true)
      local.push(new Uint8Array(lh.buffer), name, f.data)

      const ch = new DataView(new ArrayBuffer(46))
      ch.setUint32(0, 0x02014b50, true)
      ch.setUint16(4, 20, true)
      ch.setUint16(6, 20, true)
      ch.setUint16(8, 0x0800, true)
      ch.setUint16(10, 0, true)
      ch.setUint16(12, dosTime, true)
      ch.setUint16(14, dosDate, true)
      ch.setUint32(16, crc, true)
      ch.setUint32(20, size, true)
      ch.setUint32(24, size, true)
      ch.setUint16(28, name.length, true)
      ch.setUint32(42, offset, true)
      central.push(new Uint8Array(ch.buffer), name)
      offset += 30 + name.length + size
    }
    const cdSize = central.reduce((n, p) => n + p.length, 0)
    const end = new DataView(new ArrayBuffer(22))
    end.setUint32(0, 0x06054b50, true)
    end.setUint16(8, files.length, true)
    end.setUint16(10, files.length, true)
    end.setUint32(12, cdSize, true)
    end.setUint32(16, offset, true)
    return new Blob([...local, ...central, new Uint8Array(end.buffer)], { type: 'application/zip' })
  }

  /** Fotos válidas: descarta imagens repetidas em ≥ PLACEHOLDER_MIN alunos. */
  function realPhotos() {
    const byCrc = new Map()
    for (const p of state.photos.values()) byCrc.set(p.crc, (byCrc.get(p.crc) || 0) + 1)
    return [...state.photos.entries()].filter(([, p]) => byCrc.get(p.crc) < PLACEHOLDER_MIN)
  }

  function gridData(fdoc, n) {
    const el = fdoc.querySelector(`input[name="W0026W0012Grid${n}ContainerDataV"]`)
    if (!el) return []
    try {
      const data = JSON.parse(el.value)
      return Array.isArray(data) ? data : []
    } catch {
      return []
    }
  }

  function parseFicha(fdoc, course) {
    const byId = (id) => fdoc.getElementById(id)
    const val = (name) => {
      const span = byId('span_W0026W0012' + name)
      if (span) return txt(span.textContent)
      const input = byId('W0026W0012' + name)
      return input ? txt(input.value) : ''
    }
    const selected = (name) => {
      const sel = byId('W0026W0012' + name)
      const opt = sel?.selectedOptions?.[0] || sel?.querySelector('option[selected]')
      const v = opt ? txt(opt.textContent) : val(name)
      return /^\((nenhum|selecione)\)$|^selecionar$/i.test(v) ? '' : v // placeholders do SIGA
    }
    const emailIn = (id) => (txt(byId(id)?.textContent).match(/[^\s@]+@[^\s@]+\.[^\s@]+/) || [''])[0].toLowerCase()

    const instCps = emailIn('W0026W0012TEXTEMAILINSTITUCIONALEMAILCPS')
    const instFatec = emailIn('W0026W0012TEXTEMAILINSTITUCIONALEMAIL')
    const personal = gridData(fdoc, 2)
      .map((r) => txt(r[2]).toLowerCase())
      .filter((e) => e.includes('@') && e !== instCps && e !== instFatec)
    const phones = gridData(fdoc, 3)
      .map((r) => {
        const ddd = txt(r[1]).replace(/\D/g, '')
        const num = txt(r[3])
        return num ? (ddd ? `(${ddd}) ${num}` : num) : ''
      })
      .filter((p, i, all) => p && all.indexOf(p) === i) // o SIGA às vezes repete o mesmo número

    const city = txt(byId('span_W0026W0012vGER_CIDADENOME')?.textContent)
    const uf = txt(byId('span_W0026W0012vGER_ESTADOSIGLA')?.textContent)

    return {
      ra: txt(byId('span_W0009vACD_ALUNOCURSOREGISTROACADEMICOCURSO')?.textContent),
      full_name: val('vPRO_PESSOALNOME'),
      social_name: val('vPRO_PESSOALNOMESOCIAL'),
      cpf: val('vPRO_PESSOALDOCSCPF'),
      birth_date: val('vPRO_PESSOALDATANASCIMENTO'),
      nationality: selected('vGER_TIPONACIONALIDADEID'),
      birthplace: city ? (uf ? `${city}/${uf}` : city) : val('vPRO_PESSOALNATURALIDADE'),
      sex: selected('vGER_TIPOSEXOID'),
      rg: val('vPRO_PESSOALREGISTROIDENTIDADEID'),
      email_institutional: instCps,
      email1: personal[0] || '',
      email2: personal[1] || '',
      phone1: phones[0] || '',
      phone2: phones[1] || '',
      course,
    }
  }

  async function exportStudent(listRow, course, withPhoto) {
    let lastErr
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const url = await fichaUrl(listRow)
        if (!url) throw new Error('ficha não abriu (sem redirecionamento)')
        const ficha = await fetchFicha(url)
        const data = parseFicha(ficha.fdoc, course)
        if (!data.ra) throw new Error('ficha sem RA (sessão expirada?)')
        if (data.ra !== listRow.ra) throw new Error('RA da ficha difere da lista')
        if (withPhoto) {
          // Falha na foto não descarta o aluno: só fica sem foto e é contada no painel.
          try {
            const photo = await fetchPhoto(listRow)
            if (photo) state.photos.set(data.ra, photo)
          } catch (e) {
            state.photoErrors.push({ ra: data.ra, error: String(e?.message || e) })
          }
        }
        return data
      } catch (e) {
        lastErr = e
        await sleep(1000)
      }
    }
    throw lastErr
  }

  // ================================================================ execução
  async function run({ courseIds = null, situacao = DEFAULT_SITUACAO, autoDownload = true, withPhotos = true } = {}) {
    if (state.status === 'running') throw new Error('Exportação já em andamento.')
    if (!isListPage()) throw new Error(MSG_NOT_LIST)
    const all = listCourses()
    const courses = courseIds ? all.filter((c) => courseIds.includes(c.id)) : all
    if (courses.length === 0) throw new Error('Nenhum curso selecionado.')
    const situacaoName = listSituacoes().find((s) => s.id === situacao)?.name || situacao

    Object.assign(state, {
      status: 'running',
      rows: [],
      errors: [],
      photos: new Map(),
      photoErrors: [],
      withPhotos,
      perCourse: {},
      fatal: null,
      stopRequested: false,
      startedAt: Date.now(),
      endedAt: null,
      situacao: situacaoName,
      progress: { courseIndex: 0, courseCount: courses.length, course: '', page: 0 },
    })
    const ticker = setInterval(notify, 1000)
    let consecutiveErrors = 0
    captured = []
    patchRedirect()
    notify()
    try {
      for (const [i, course] of courses.entries()) {
        if (state.stopRequested) break
        state.progress = { courseIndex: i + 1, courseCount: courses.length, course: course.name, page: 1 }
        state.perCourse[course.name] = 0
        notify()
        console.log(LOG, `Curso ${course.name}…`)
        doc().getElementById('vFILTER_ACD_CURSOID').value = course.id
        doc().getElementById('vGER_TIPOSITUACAOCURSOID').value = situacao
        await clickAndWaitList('BTFILTERON', 15000)
        // O SIGA mantém a página corrente ao refiltrar: sem isto, o curso seguinte a um
        // curso com várias páginas começaria (e talvez terminasse vazio) na página N.
        await clickAndWaitList('BTFIRST', 8000)

        const seen = new Set()
        for (;;) {
          const rows = listRows()
          for (const r of rows) {
            if (state.stopRequested) break
            if (!r.ra || seen.has(r.ra)) continue
            try {
              state.rows.push(await exportStudent(r, course.name, withPhotos))
              seen.add(r.ra)
              state.perCourse[course.name]++
              consecutiveErrors = 0
            } catch (e) {
              state.errors.push({ ra: r.ra, course: course.name, error: String(e?.message || e) })
              console.warn(LOG, `RA ${r.ra}: ${e?.message || e}`)
              if (++consecutiveErrors >= 5) throw new Error('5 erros seguidos — abortado (sessão expirada?).')
            }
            notify()
            await sleep(OPTS.delayMs)
          }
          if (state.stopRequested || rows.length < PAGE_SIZE) break
          state.progress.page++
          if (!(await clickAndWaitList('BTNEXT', 10000))) break
        }
        console.log(LOG, `Curso ${course.name}: ${state.perCourse[course.name]} alunos.`)
      }
      state.status = state.stopRequested ? 'stopped' : 'done'
    } catch (e) {
      state.status = 'error'
      state.fatal = String(e?.message || e)
      console.error(LOG, state.fatal)
    } finally {
      restoreRedirect()
      clearInterval(ticker)
      state.endedAt = Date.now()
    }
    console.log(LOG, `${state.status}: ${state.rows.length} alunos, ${state.errors.length} erros.`)
    if (autoDownload && state.status === 'done' && state.rows.length > 0) {
      download()
      if (realPhotos().length > 0) setTimeout(downloadPhotos, 1000) // 2º download: o Chrome pode pedir permissão
    }
    notify()
    return state
  }

  function toCsv() {
    const q = (v) => {
      const s = v == null ? '' : String(v)
      return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
    }
    const lines = [COLUMNS.map(([, h]) => h).join(';')]
    for (const r of state.rows) lines.push(COLUMNS.map(([k]) => q(r[k])).join(';'))
    return '﻿' + lines.join('\r\n') + '\r\n'
  }

  function fileName(prefix, ext) {
    const partial = state.status === 'stopped' || state.status === 'error' ? '-parcial' : ''
    const day = new Date().toISOString().slice(0, 10)
    return `${prefix}-${slug(state.situacao || 'em curso')}${partial}-${day}.${ext}`
  }

  function saveBlob(blob, name) {
    const a = doc().createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = name
    doc().body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(a.href), 10000)
    return name
  }

  function download(name) {
    return saveBlob(new Blob([toCsv()], { type: 'text/csv;charset=utf-8' }), name || fileName('siga-alunos', 'csv'))
  }

  /** ZIP com <RA>.jpg|png por aluno (formato lido pelo importador). */
  function downloadPhotos(name) {
    const files = realPhotos().map(([ra, p]) => ({ name: `${ra}.${p.ext}`, data: p.data }))
    if (files.length === 0) throw new Error('Nenhuma foto para baixar.')
    return saveBlob(makeZip(files), name || fileName('siga-fotos', 'zip'))
  }

  // ================================================================ painel
  const PANEL_ID = 'sigaexp-panel'
  const ui = { selected: null, situacao: DEFAULT_SITUACAO, autoDownload: true, withPhotos: true, minimized: false }

  const CSS = `
#${PANEL_ID}{position:fixed;bottom:16px;right:16px;z-index:2147483647;width:340px;max-height:calc(100vh - 32px);display:flex;flex-direction:column;background:#fff;color:#222;border:1px solid #bbb;border-radius:8px;box-shadow:0 6px 24px rgba(0,0,0,.25);font:13px/1.4 system-ui,"Segoe UI",Arial,sans-serif}
#${PANEL_ID} *{box-sizing:border-box;font:inherit}
#${PANEL_ID} .hd{display:flex;align-items:center;gap:6px;padding:8px 10px;background:#a5150f;color:#fff;border-radius:7px 7px 0 0;font-weight:600}
#${PANEL_ID} .hd span{flex:1}
#${PANEL_ID} .hd button{background:none;border:0;color:#fff;cursor:pointer;font-size:15px;line-height:1;padding:0 4px}
#${PANEL_ID} .bd{padding:10px;overflow:auto;display:flex;flex-direction:column;gap:10px}
#${PANEL_ID}.min .bd{display:none}
#${PANEL_ID} .lbl{font-weight:600;display:flex;justify-content:space-between;align-items:baseline}
#${PANEL_ID} .lbl a{font-weight:400;font-size:12px;color:#1a5fb4;cursor:pointer;text-decoration:underline;margin-left:8px}
#${PANEL_ID} .courses{border:1px solid #ddd;border-radius:4px;padding:4px 6px;max-height:200px;overflow:auto}
#${PANEL_ID} label.ck{display:flex;gap:6px;align-items:center;cursor:pointer;padding:1px 0}
#${PANEL_ID} select{width:100%;padding:4px;margin-top:4px}
#${PANEL_ID} .actions{display:grid;grid-template-columns:1fr 1fr;gap:6px}
#${PANEL_ID} .actions button{flex:1;padding:6px;border:1px solid #888;border-radius:4px;background:#f4f4f4;color:#222;cursor:pointer}
#${PANEL_ID} .actions button.primary{background:#a5150f;border-color:#a5150f;color:#fff}
#${PANEL_ID} .actions button:disabled{opacity:.45;cursor:default}
#${PANEL_ID} .status{background:#f6f6f6;border-radius:4px;padding:8px;display:flex;flex-direction:column;gap:6px}
#${PANEL_ID} .bar{height:6px;background:#ddd;border-radius:3px;overflow:hidden}
#${PANEL_ID} .bar div{height:100%;background:#a5150f;transition:width .3s}
#${PANEL_ID} table{width:100%;border-collapse:collapse;font-size:12px}
#${PANEL_ID} td{padding:1px 2px;color:#222;background:none;border:0}
#${PANEL_ID} td.n{text-align:right;font-variant-numeric:tabular-nums}
#${PANEL_ID} .err{color:#a5150f}
#${PANEL_ID} .muted{color:#666;font-size:12px}
#${PANEL_ID} details summary{cursor:pointer}`

  const STATUS_LABEL = {
    idle: 'Pronto.',
    running: 'Exportando… não use esta aba até terminar.',
    done: 'Concluído.',
    stopped: 'Interrompido — os arquivos terão só o que foi lido.',
    error: 'Erro',
  }

  const fmtTime = (ms) => {
    const s = Math.max(0, Math.round(ms / 1000))
    return `${Math.floor(s / 60)}min ${String(s % 60).padStart(2, '0')}s`
  }

  function mountPanel() {
    let d
    try {
      d = doc()
    } catch {
      return
    }
    if (!d?.body) return
    d.getElementById(PANEL_ID)?.remove()
    d.getElementById(PANEL_ID + '-css')?.remove()

    const style = d.createElement('style')
    style.id = PANEL_ID + '-css'
    style.textContent = CSS
    d.head.appendChild(style)

    const panel = d.createElement('div')
    panel.id = PANEL_ID
    if (ui.minimized) panel.classList.add('min')
    panel.innerHTML = `
      <div class="hd"><span>Exportar alunos (SIGA)</span>
        <button data-act="min" title="Minimizar">${ui.minimized ? '▢' : '–'}</button>
        <button data-act="close" title="Fechar o exportador">×</button></div>
      <div class="bd"></div>`
    d.body.appendChild(panel)

    panel.querySelector('[data-act="min"]').onclick = () => {
      ui.minimized = !ui.minimized
      mountPanel()
    }
    panel.querySelector('[data-act="close"]').onclick = () => {
      if (state.status === 'running' && !TOP.confirm('A exportação está em andamento. Parar e fechar?')) return
      destroy()
    }

    const bd = panel.querySelector('.bd')
    if (!isListPage() && state.status !== 'running') {
      bd.innerHTML = `<p>${esc(MSG_NOT_LIST)}</p>${state.rows.length ? '<div class="status"></div>' : ''}`
      renderStatus()
      return
    }

    const courses = listCourses()
    if (!ui.selected) ui.selected = new Set(courses.map((c) => c.id))
    const situacoes = listSituacoes()
    const running = state.status === 'running'

    bd.innerHTML = `
      <div>
        <div class="lbl">Cursos <span><a data-act="all">todos</a><a data-act="none">nenhum</a></span></div>
        <div class="courses">${courses
          .map(
            (c) =>
              `<label class="ck"><input type="checkbox" value="${esc(c.id)}" ${ui.selected.has(c.id) ? 'checked' : ''} ${running ? 'disabled' : ''}>${esc(c.name)}</label>`,
          )
          .join('')}</div>
      </div>
      <div>
        <div class="lbl">Situação</div>
        <select ${running ? 'disabled' : ''}>${situacoes
          .map((s) => `<option value="${esc(s.id)}" ${s.id === ui.situacao ? 'selected' : ''}>${esc(s.name)}</option>`)
          .join('')}</select>
      </div>
      <label class="ck"><input type="checkbox" data-act="photos" ${ui.withPhotos ? 'checked' : ''} ${running ? 'disabled' : ''}>Incluir fotos (ZIP separado)</label>
      <label class="ck"><input type="checkbox" data-act="auto" ${ui.autoDownload ? 'checked' : ''} ${running ? 'disabled' : ''}>Baixar os arquivos ao terminar</label>
      <div class="actions">
        <button class="primary" data-act="start">Iniciar</button>
        <button data-act="stop">Parar</button>
        <button data-act="download">Baixar CSV</button>
        <button data-act="photos-download">Baixar fotos</button>
      </div>
      <div class="status"></div>`

    bd.querySelectorAll('.courses input').forEach((cb) => {
      cb.onchange = () => {
        if (cb.checked) ui.selected.add(cb.value)
        else ui.selected.delete(cb.value)
        renderStatus()
      }
    })
    const setAll = (on) => {
      ui.selected = new Set(on ? courses.map((c) => c.id) : [])
      mountPanel()
    }
    bd.querySelector('[data-act="all"]').onclick = () => !running && setAll(true)
    bd.querySelector('[data-act="none"]').onclick = () => !running && setAll(false)
    bd.querySelector('select').onchange = (e) => {
      ui.situacao = e.target.value
    }
    bd.querySelector('[data-act="auto"]').onchange = (e) => {
      ui.autoDownload = e.target.checked
    }
    bd.querySelector('[data-act="photos"]').onchange = (e) => {
      ui.withPhotos = e.target.checked
    }
    bd.querySelector('[data-act="start"]').onclick = () => {
      run({
        courseIds: [...ui.selected],
        situacao: ui.situacao,
        autoDownload: ui.autoDownload,
        withPhotos: ui.withPhotos,
      })
        .catch((e) => {
          state.status = 'error'
          state.fatal = String(e?.message || e)
        })
        .finally(() => mountPanel())
      mountPanel()
    }
    bd.querySelector('[data-act="stop"]').onclick = () => state.stop()
    bd.querySelector('[data-act="download"]').onclick = () => download()
    bd.querySelector('[data-act="photos-download"]').onclick = () => downloadPhotos()
    renderStatus()
  }

  function renderStatus() {
    let d
    try {
      d = doc()
    } catch {
      return
    }
    const panel = d?.getElementById(PANEL_ID)
    if (!panel) return
    const running = state.status === 'running'
    const btn = (act) => panel.querySelector(`[data-act="${act}"]`)
    if (btn('start')) btn('start').disabled = running || !ui.selected?.size || !isListPage()
    if (btn('stop')) btn('stop').disabled = !running || state.stopRequested
    if (btn('download')) btn('download').disabled = running || state.rows.length === 0
    const photoCount = state.photos.size ? realPhotos().length : 0
    if (btn('photos-download')) btn('photos-download').disabled = running || photoCount === 0

    const box = panel.querySelector('.status')
    if (!box) return
    const p = state.progress
    const pct = p.courseCount ? Math.round(((p.courseIndex - (running ? 1 : 0)) / p.courseCount) * 100) : 0
    const elapsed = state.startedAt ? fmtTime((state.endedAt || Date.now()) - state.startedAt) : ''
    const label = state.status === 'error' ? `Erro: ${state.fatal}` : STATUS_LABEL[state.status]
    const courseRows = Object.entries(state.perCourse)
      .map(
        ([name, n]) =>
          `<tr><td>${running && name === p.course ? '▸ ' : ''}${esc(name)}</td><td class="n">${n}</td></tr>`,
      )
      .join('')
    const errors = state.errors.length
      ? `<details class="err"><summary>${state.errors.length} aluno(s) com erro</summary><table>${state.errors
          .map((e) => `<tr><td>${esc(e.ra)}</td><td>${esc(e.error)}</td></tr>`)
          .join('')}</table></details>`
      : ''
    const photoErrors = state.photoErrors.length
      ? `<details class="err"><summary>${state.photoErrors.length} foto(s) com erro (aluno exportado sem foto)</summary><table>${state.photoErrors
          .map((e) => `<tr><td>${esc(e.ra)}</td><td>${esc(e.error)}</td></tr>`)
          .join('')}</table></details>`
      : ''

    box.innerHTML =
      state.status === 'idle'
        ? `<span class="muted">${ui.selected?.size ?? 0} curso(s) selecionado(s). Leva ~1 s por aluno (~2 s com fotos).</span>`
        : `<div class="${state.status === 'error' ? 'err' : ''}">${esc(label)}</div>
           ${running ? `<div class="bar"><div style="width:${pct}%"></div></div><div class="muted">Curso ${p.courseIndex} de ${p.courseCount} · página ${p.page}</div>` : ''}
           <div><strong>${state.rows.length}</strong> alunos${state.withPhotos ? ` · <strong>${photoCount}</strong> fotos` : ''} · ${elapsed}${state.situacao ? ` · ${esc(state.situacao)}` : ''}</div>
           ${courseRows ? `<table>${courseRows}</table>` : ''}
           ${errors}${photoErrors}`
  }

  function notify() {
    try {
      if (!doc()?.getElementById(PANEL_ID)) mountPanel()
      else renderStatus()
    } catch {
      /* frame trocando de página */
    }
  }

  const onFrameLoad = () => mountPanel()

  function destroy() {
    state.stopRequested = true
    frameEl()?.removeEventListener('load', onFrameLoad)
    try {
      doc().getElementById(PANEL_ID)?.remove()
      doc().getElementById(PANEL_ID + '-css')?.remove()
    } catch {
      /* frame inacessível */
    }
  }

  frameEl()?.addEventListener('load', onFrameLoad)
  mountPanel()
  console.log(LOG, isListPage() ? 'Painel aberto.' : MSG_NOT_LIST)
})()
