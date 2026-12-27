// Runs inside iOS WebKit when the shell is launched with the argument "test". Results go to the console.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms)), raf = () => new Promise(requestAnimationFrame)
  const until = async (f, ms = 20000) => { const t = Date.now(); for (;;) { const v = f(); if (v) return v; if (Date.now() - t > ms) throw Error('timeout ' + f); await wait(40) } }
  const ok = (n, c, x) => log(c ? 'PASS' : 'FAIL', n, x ?? '')
  try {
    log('UA', navigator.userAgent, { dpr: devicePixelRatio, w: innerWidth, h: innerHeight, secure: isSecureContext, subtle: !!crypto.subtle })
    log('FEATURES', { wakeLock: 'wakeLock' in navigator, persist: !!navigator.storage?.persist, highlight: !!CSS.highlights, scrollend: 'onscrollend' in window, anchor: CSS.supports('overflow-anchor', 'auto'), share: !!navigator.canShare, limitChars: CSS.supports('hyphenate-limit-chars', '5 2 2'), switchInput: 'switch' in HTMLInputElement.prototype })
    if (!crypto.subtle) Object.defineProperty(crypto, 'subtle', { value: { digest: async (_, b) => { const h = new Uint32Array(8); new Uint8Array(b).forEach((x, i) => { h[i % 8] = Math.imul(h[i % 8] ^ x, 16777619) + i }); return h.buffer } } })
    const box = document.createElement('div'); box.style.cssText = 'position:fixed;top:0;height:200px;width:100px;overflow:auto;opacity:0'; box.innerHTML = '<div style="height:5000px"></div>'; document.body.append(box)
    for (let i = 0; i < 60; i++) { await raf(); box.scrollTop += 0.33 } log('SCROLLTOP after 60 × 0.33 px:', box.scrollTop); box.remove()
    const input = await until(() => document.querySelector('input[type=file][multiple]'))
    const names = ['lalka.epub', 'alice.epub'], dt = new DataTransfer()
    for (const n of names) dt.items.add(new File([await (await fetch('/test/' + n)).arrayBuffer()], n))
    let t = performance.now(); input.files = dt.files; input.dispatchEvent(new Event('change', { bubbles: true }))
    const tile = await until(() => document.querySelectorAll('.tile').length === 2 && document.querySelector('.tile[aria-label^=Lalka]')); log('IMPORT ms', Math.round(performance.now() - t))
    await wait(600); t = performance.now(); tile.click(); await until(() => window.reader?.get().ready); log('OPEN ms', Math.round(performance.now() - t))
    const r = window.reader, L = r.book.sections.findIndex((x, i) => i > 1 && x.chars > 20000), P = () => JSON.stringify(r.get().pos)
    await r.setProfile('classic'); await wait(300)
    const follows = (c, want) => (c.fixed === 'none' || c.fixed === want) && c.theme === want && c.page === want
    // The status bar of the installed app takes its color from the page; it has to follow the theme.
    for (const [mode, theme, want] of [['classic', 'sepia', '#f6eedd'], ['classic', 'dark', '#1c1c1e'], ['auto', 'light', '#ffffff'], ['rsvp', 'black', '#000000'], ['classic', 'light', '#ffffff'], ['classic', 'custom', '#f7f3ea']]) {
      await r.setMode(mode); r.update(theme === 'custom' ? { theme, bg: want } : { theme }); await wait(700); const c = await webkit.messageHandlers.edge.postMessage(0)
      ok(`status bar ${mode} ${theme}`, follows(c, want), c)
    }
    const press = (n) => [...document.querySelectorAll('button')].filter((b) => (b.getAttribute('aria-label') ?? b.textContent).startsWith(n)).at(-1).click()
    r.set({ chrome: true }); await wait(300); press('Wygląd i ustawienia'); await wait(700); r.update({ theme: 'sepia' }); await wait(500)
    const bar = await webkit.messageHandlers.edge.postMessage(0); ok('status bar with the look sheet open', follows(bar, '#f6eedd'), bar); press('Zamknij'); await wait(500)
    await r.setProfile('classic'); r.revert(); await wait(300)
    log('SECTIONS', r.book.sections.slice(0, 12).map((x) => x.chars), 'long:', L)
    const drawn = () => { const p = r.get().pos; for (const d of r.content.live) if (d.i === p.s) { const q = d.rectOf(p.o); return q.left >= 0 && q.left < innerWidth && q.top >= 0 && q.top < innerHeight } return false }
    await r.go({ s: L, o: 5000 }); const p0 = P()
    ok('chapter is split into pages', r.view.items.find((x) => x.dom.i === L).pages > 5, r.view.items.map((x) => x.pages))
    r.view.turn(1, true); await wait(900); ok('page turn moves forward', r.get().pos.s === L && r.get().pos.o > 5000, P()); r.view.turn(-1, true); await wait(900)
    await r.go({ s: L, o: 5000 })
    for (const c of [{ size: 28 }, { size: 14 }, { font: 'literata' }, { font: 'charter', margin: 50 }, { line: 2 }, { theme: 'sepia' }]) { t = performance.now(); r.update(c); await raf(); await raf(); const ms = Math.round(performance.now() - t); await wait(250); ok('position kept ' + JSON.stringify(c), P() === p0 && drawn(), ms + ' ms') }
    r.revert(); await wait(200)
    for (const m of ['auto', 'rsvp', 'classic']) { t = performance.now(); await r.setMode(m); const ms = Math.round(performance.now() - t); ok('mode ' + m, Math.abs(r.get().pos.o - 5000) < 18 && (m === 'rsvp' || drawn()), P() + ' ' + ms + ' ms') }
    // Autoscroll: displacement per frame of a real element.
    r.update({ autoWpm: 200 }); await r.setMode('auto'); r.play(); await wait(1500)
    const run = async (ms) => { const el = r.view.items.find((d) => d.i === r.get().pos.s).el, s = []; let y = el.getBoundingClientRect().top, l = await raf(); const t0 = l; while (l - t0 < ms) { const n = await raf(), z = el.getBoundingClientRect().top; s.push([n - l, y - z]); y = z; l = n } return s }
    const stat = (s) => { const d = s.map((x) => x[0]).sort((a, b) => a - b), v = r.auto.speed, e = s.map((x) => Math.abs(x[1] - v * x[0] / 1000)).sort((a, b) => a - b); return { frames: s.length, pxPerSec: +v.toFixed(2), p50: d[s.length >> 1], p95: d[Math.floor(s.length * .95)], max: d.at(-1), still: s.filter((x) => x[1] <= 0).length, errP95: +e[Math.floor(s.length * .95)].toFixed(3), errMax: +e.at(-1).toFixed(3) } }
    let a = stat(await run(8000)); log('AUTOSCROLL 200', a); ok('autoscroll never stands still or jumps', a.still <= 2 && a.errP95 < 0.5, '')
    r.halt(); await wait(200); await r.go({ s: L, o: r.book.sections[L].chars - 700 }); r.update({ autoWpm: 900 }); r.play(); await wait(1200); const s0 = r.get().pos.s
    a = stat(await run(7000)); log('AUTOSCROLL 900 across a chapter', a, 'sections', s0, r.get().pos.s); ok('chapter seam', r.get().pos.s > s0 && a.errMax < 4); r.halt(); await wait(200)
    // RSVP tempo and pivot.
    r.update({ rsvpWpm: 600, rsvpAdaptive: false, pauseComma: 0, pauseSentence: 0, pausePara: 0 }); await r.setMode('rsvp'); r.play(); await wait(1000)
    let n = 0; const xs = [], c = document.querySelector('.rsvp-c'), mo = new MutationObserver(() => { n++; const q = c.getBoundingClientRect(); xs.push(q.left + q.width / 2) }); mo.observe(c, { childList: true, characterData: true, subtree: true })
    t = performance.now(); await wait(8000); mo.disconnect(); const wpm = n / ((performance.now() - t) / 60000); r.halt()
    log('RSVP', { wpm: Math.round(wpm), pivotSpread: +(Math.max(...xs) - Math.min(...xs)).toFixed(2) }); ok('rsvp tempo', Math.abs(wpm - 600) < 18); ok('pivot still', Math.max(...xs) - Math.min(...xs) < 0.7)
    r.revert(); await r.setMode('classic'); await r.go({ s: L, o: 0 }, false); await r.putAnnotation({ id: 'sim', bookId: r.book.id, type: 'highlight', s: L, o: 120, end: 220, text: 'x', note: '', createdAt: 1 }); ok('highlight registered', CSS.highlights?.get('fr-hl')?.size === 1)
    r.set({ chrome: false }); log('INSETS', getComputedStyle(document.querySelector('.reader')).paddingTop, getComputedStyle(document.querySelector('.reader')).paddingBottom)
    // Translation: a stand-in for Google, the edge of the translation has to sit on the line in every frame.
    press('Wróć do biblioteki'); await wait(700); localStorage.setItem('lektor-klucz', 'x')
    const web = window.fetch; window.fetch = async (u, i) => String(u).includes('googleapis') ? (await wait(200), Response.json({ data: { translations: JSON.parse(i.body).q.map((x) => ({ translatedText: x.replace(/\p{L}+/gu, (w) => w + 'ął') })) } })) : web(u, i)
    document.querySelector('.tile[aria-label^=Alice]').click(); await until(() => window.reader && window.reader !== r && window.reader.get().ready)
    const q = window.reader, K = q.book.sections.findIndex((x, i) => i > 1 && x.chars > 6000), line = () => { const b = document.querySelector('.rule').getBoundingClientRect(); return (b.top + b.bottom) / 2 }
    await q.setProfile('classic'); await q.go({ s: K, o: 2500 }, false); const at = JSON.stringify(q.get().pos); await q.setTranslate(true)
    const off = () => { const el = [...document.querySelectorAll('.tr')].find((x) => x.style.clipPath); return el ? Math.abs(el.getBoundingClientRect().bottom - parseFloat(/([\d.]+)px\)$|([\d.]+)px 0(?:px)?\)$/.exec(el.style.clipPath)?.slice(1).find(Boolean)) - line()) : NaN }
    await until(() => off() < 1).catch(() => log('STATE', { ...q.get().pos, on: q.get().translate, mode: q.get().mode, line: line(), spans: [...document.querySelectorAll('.tr')].map((x) => { const b = x.getBoundingClientRect(); return [Math.round(b.top), Math.round(b.bottom), x.style.clipPath || x.style.visibility] }), text: document.querySelector('.reader')?.innerText.slice(0, 200) })); ok('translation up to the line', JSON.stringify(q.get().pos) === at, { off: +off().toFixed(2), clip: [...document.querySelectorAll('.tr')].map((x) => x.style.clipPath).filter(Boolean) }); await wait(1500)
    q.update({ autoWpm: 300 }); await q.setMode('auto'); q.play(); await wait(1500); let worst = 0, seen = 0
    const sm = []; for (let l = await raf(), k = 0; k < 480; k++) { const el = q.view.items[0].el, y = el.getBoundingClientRect().top, n = await raf(); if (el.isConnected) sm.push([n - l, y - el.getBoundingClientRect().top]); l = n; const d = off(); if (!Number.isNaN(d)) { seen++; worst = Math.max(worst, d) } }
    const er = sm.map((x) => Math.abs(x[1] - q.auto.speed * x[0] / 1000)).sort((a, b) => a - b), fr = sm.map((x) => x[0]).sort((a, b) => a - b)
    log('TRANSLATED AUTOSCROLL', { frames: sm.length, p95: +fr[Math.floor(fr.length * 0.95)].toFixed(1), errP95: +er[Math.floor(er.length * 0.95)].toFixed(3), errMax: +er.at(-1).toFixed(2), lineOff: +worst.toFixed(3), seen })
    ok('translated autoscroll', er[Math.floor(er.length * 0.95)] < 0.5 && worst < 1 && seen > 200); q.halt(); await q.setMode('classic')
    log('DONE')
  } catch (e) { log('FAIL exception', String(e), e.stack ?? '') }
})()
