/* Van der Wal Groep - eigen JS (sitebreed geladen via jsDelivr)
   Alleen wat niet in Webflow zelf kan. */
(function () {
  'use strict';

  /* ------------------------------------------------------------------
     1. Formulierknoppen
     De verzendknoppen in de nieuwsbrief- en contactformulieren zijn
     Button-icon-componenten (links), geen echte submit-knoppen. Webflow kan
     een link niet als submit instellen, dus vangen we de klik hier af en
     versturen we het omliggende formulier. Validatie blijft werken.
     ------------------------------------------------------------------ */
  document.addEventListener('click', function (e) {
    var link = e.target.closest && e.target.closest('form .btn-icon-link');
    if (!link) return;
    var form = link.closest('form');
    if (!form) return;
    e.preventDefault();
    if (typeof form.requestSubmit === 'function') {
      form.requestSubmit();
    } else if (form.reportValidity()) {
      form.submit();
    }
  });

  /* ------------------------------------------------------------------
     2. Fourage-producten: zoeken, filteren, sorteren, lijst/grid
     Markup en styling staan in Webflow (Filter__bar, Filter__chip, ...).
     Dit script leest de data-vdw-* attributen die aan de CMS gekoppeld zijn.
     ------------------------------------------------------------------ */

  // Zoekwoorden die klanten gebruiken -> termen die in de data voorkomen
  var SYNONYMS = {
    koe: ['melkvee', 'rundvee', 'vleesvee'], koeien: ['melkvee', 'rundvee'],
    rund: ['rundvee', 'melkvee', 'vleesvee'], rundvee: ['melkvee', 'vleesvee', 'jongvee'],
    melk: ['melkvee'], kalf: ['jongvee'], kalveren: ['jongvee'], pinken: ['jongvee'],
    vlees: ['vleesvee'], stier: ['vleesvee'],
    bio: ['biologisch'], organisch: ['biologisch', 'compost', 'mest'], eko: ['biologisch'],
    mest: ['mest', 'compost', 'champost', 'kunstmest'], bemesting: ['kunstmest', 'compost', 'mest'],
    bodem: ['compost', 'kunstmest', 'champost'], meststof: ['kunstmest', 'compost'],
    strooisel: ['strooisel', 'zaagsel', 'kalk', 'stro', 'ligbox'], strooi: ['strooisel'],
    ligbox: ['ligboxen', 'strooisel'], box: ['ligboxen', 'diepstrooisel'], stal: ['strooisel', 'potstallen', 'ligboxen'],
    silage: ['kuilgras', 'voordroog'], kuil: ['kuilgras'], kuilbaal: ['kuilgras', 'voordroog'],
    gras: ['gras', 'kuilgras', 'voordroog', 'graszaad', 'weidehooi'],
    mais: ['mais', 'snijmais', 'maisbalen'], snijmais: ['mais'],
    korrel: ['korrel', 'pellet'], korrels: ['korrel', 'pellet'], pellet: ['pellet', 'korrel'], brok: ['pellet', 'korrel'],
    aardappel: ['aardappel'], piepers: ['aardappel'], biet: ['biet', 'pulp'], bieten: ['biet', 'pulp'],
    ruwvoer: ['hooi', 'stro', 'kuilgras', 'luzerne', 'ruwvoer'], voer: ['ruwvoer', 'rantsoen'],
    vezel: ['vezel', 'structuur', 'stro'], structuur: ['structuur', 'stro', 'hooi']
  };

  function norm(s) {
    return (s || '').toString().toLowerCase()
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // Levenshtein <= 1, voor kleine typfouten ("luzern", "kuilgars")
  function nearlyEqual(a, b) {
    if (Math.abs(a.length - b.length) > 1) return false;
    var prev = [], cur, i, j;
    for (j = 0; j <= b.length; j++) prev[j] = j;
    for (i = 1; i <= a.length; i++) {
      cur = [i];
      var rowMin = i;
      for (j = 1; j <= b.length; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (cur[j] < rowMin) rowMin = cur[j];
      }
      if (rowMin > 1) return false;
      prev = cur;
    }
    return prev[b.length] <= 1;
  }

  function attr(el, name) { return el.getAttribute(name) || ''; }

  // ---- Offertelijst: gedeelde opslag + popup (op elke pagina, staat in Navbar__global)
  function readQuote() { try { return JSON.parse(localStorage.getItem('vdw-quote') || '[]') || []; } catch (err) { return []; } }
  function writeQuote(list) { try { localStorage.setItem('vdw-quote', JSON.stringify(list)); } catch (err) { /* */ } quoteChanged(null); }
  function quoteChanged(src) { document.dispatchEvent(new CustomEvent('vdw:quote', { detail: src })); }
  var qm = null, qmLastFocus = null, qmToast = null, qmToastTimer = null, qmPrev = [];
  var RM = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  var SHEET = window.matchMedia ? window.matchMedia('(max-width: 767px)') : { matches: false };
  function dur(x) { return RM.matches ? 0 : x; }
  function qmFocusables() {
    return [].slice.call(qm.querySelectorAll('a[href], button, input:not([type=hidden]), textarea, select, [tabindex]:not([tabindex="-1"])')).filter(function (el) {
      return !el.disabled && !el.closest('.quote__hidden') && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden';
    });
  }
  function initQuoteModal() {
    if (initQuoteModal.done) return;
    var m = document.querySelector('[data-vdw-quote-modal]');
    if (!m) return;
    initQuoteModal.done = true;
    qm = m;
    document.body.appendChild(m);
    qmToast = document.querySelector('[data-vdw-quote-toast]');
    if (qmToast) document.body.appendChild(qmToast);
    var list = m.querySelector('[data-vdw-quote-list]');
    var tpl = m.querySelector('[data-vdw-quote-tpl]');
    var empty = m.querySelector('[data-vdw-quote-empty]');
    var field = m.querySelector('[data-vdw-quote-field]');
    var pill = m.querySelector('[data-vdw-quote-pill]');
    var form = m.querySelector('form');
    if (tpl) { tpl.parentNode.removeChild(tpl); tpl.removeAttribute('data-vdw-quote-tpl'); }
    m.querySelectorAll('[data-vdw-ph]').forEach(function (i) { i.setAttribute('placeholder', i.getAttribute('data-vdw-ph')); });
    function render() {
      var q = readQuote();
      if (list && tpl) {
        list.innerHTML = '';
        q.forEach(function (n) {
          var r = tpl.cloneNode(true);
          var nm = r.querySelector('[data-vdw-quote-name]');
          if (nm) (nm.firstElementChild || nm).textContent = n;
          var rm = r.querySelector('[data-vdw-quote-remove]');
          if (rm) { rm.setAttribute('data-name', n); rm.setAttribute('aria-label', n + ' verwijderen'); rm.setAttribute('role', 'button'); }
          list.appendChild(r);
        });
        list.style.display = q.length ? '' : 'none';
      }
      if (empty) empty.style.display = q.length ? 'none' : '';
      if (pill) (pill.firstElementChild || pill).textContent = q.length ? 'Offertelijst \u00b7 ' + q.length + (q.length === 1 ? ' product' : ' producten') : 'Offertelijst';
      if (field) field.value = q.length ? q.join('\n') : '';
    }
    // product verwijderen: regel schuift weg en klapt dicht (ook de ruimte ertussen), daarna opnieuw opbouwen
    function removeRow(r) {
      var n = r.getAttribute('data-name');
      var row = r.closest('.quote__item');
      var q = readQuote().filter(function (x) { return x !== n; });
      track('offerte_verwijderd', { product: n });
      if (!row || !window.gsap || RM.matches) { writeQuote(q); return; }
      var gap = parseFloat(getComputedStyle(list).rowGap) || 0;
      var next = row.nextElementSibling || row.previousElementSibling;
      gsap.timeline({ onComplete: function () {
        writeQuote(q);
        var f = list.querySelector('[data-vdw-quote-remove]') || qm.querySelector('#quote-naam');
        if (f && m.classList.contains('is--open')) f.focus({ preventScroll: true });
      } })
        .to(row, { opacity: 0, x: 16, duration: 0.18, ease: 'power2.in' })
        .to(row, { height: 0, paddingTop: 0, paddingBottom: 0, marginTop: next ? -gap : 0, duration: 0.28, ease: 'power3.inOut' });
    }
    m.addEventListener('click', function (e) {
      var c = e.target.closest('[data-vdw-quote-close]');
      if (c) { e.preventDefault(); closeQuote(); return; }
      var r = e.target.closest('[data-vdw-quote-remove]');
      if (r) { e.preventDefault(); removeRow(r); }
    });
    // toetsenbord: Esc sluit, Tab blijft binnen de popup
    document.addEventListener('keydown', function (e) {
      if (!qm.classList.contains('is--open')) return;
      if (e.key === 'Escape') { e.preventDefault(); closeQuote(); return; }
      if (e.key !== 'Tab') return;
      var f = qmFocusables();
      if (!f.length) return;
      var first = f[0], last = f[f.length - 1], a = document.activeElement;
      if (e.shiftKey && (a === first || !qm.contains(a) || a === qm.querySelector('[data-vdw-quote-panel]'))) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (a === last || !qm.contains(a))) { e.preventDefault(); first.focus(); }
    });
    // melding "toegevoegd" als er buiten de popup iets op de lijst komt
    qmPrev = readQuote();
    document.addEventListener('vdw:quote', function () {
      var q = readQuote();
      var added = q.filter(function (x) { return qmPrev.indexOf(x) < 0; });
      qmPrev = q.slice();
      render(); updateActionBar(); bumpBadges();
      // even wachten tot de offertebalk van de pagina zelf is bijgewerkt
      if (added.length && !qm.classList.contains('is--open')) setTimeout(function () { showToast(added[added.length - 1], q.length); }, 0);
      if (!q.length) hideToast();
    });
    if (form) form.addEventListener('submit', function () {
      var q = readQuote();
      if (field) field.value = q.length ? q.join('\n') : '';
      track('offerte_lijst_versturen', { aantal: q.length, plek: 'popup' });
      var done = m.querySelector('.w-form-done'), t = 0;
      var iv = setInterval(function () {
        t++;
        if (done && getComputedStyle(done).display !== 'none') {
          clearInterval(iv);
          m.setAttribute('data-vdw-sent', '1');
          writeQuote([]);
          if (window.gsap && !RM.matches) gsap.from(done, { opacity: 0, y: 10, duration: 0.35, ease: 'power3.out' });
        }
        if (t > 60) clearInterval(iv);
      }, 250);
    });
    // openen: verzendknop van de offertebalk, menuknop en actiebalk (als er iets op de lijst staat), of [data-vdw-quote-open]
    window.addEventListener('click', function (e) {
      var a = e.target.closest && e.target.closest('a, button');
      if (!a || qm.contains(a)) return;
      var hasItems = readQuote().length > 0;
      var open = a.hasAttribute('data-vdw-quote-open') || a.hasAttribute('data-vdw-quote-link') ||
        (hasItems && (a.hasAttribute('data-vdw-actionbar-quote') || !!a.closest('.twostep-btn__wrap')));
      if (!open) return;
      e.preventDefault(); e.stopPropagation();
      openQuote(a.closest('[data-vdw-quote-toast]') ? 'melding' : trackPlace(a));
    }, true);
    render();
  }
  // na een verzonden aanvraag: bij opnieuw openen weer een leeg formulier tonen
  function resetQuoteForm() {
    if (!qm || !qm.hasAttribute('data-vdw-sent')) return;
    qm.removeAttribute('data-vdw-sent');
    var form = qm.querySelector('form');
    var done = qm.querySelector('.w-form-done'), fail = qm.querySelector('.w-form-fail');
    if (form) { form.reset(); form.style.display = ''; }
    if (done) done.style.display = 'none';
    if (fail) fail.style.display = 'none';
    var btn = qm.querySelector('[type=submit]');
    if (btn && btn.getAttribute('data-wait') && btn.defaultValue) btn.value = btn.defaultValue;
    qm.querySelectorAll('[data-vdw-ph]').forEach(function (i) { i.setAttribute('placeholder', i.getAttribute('data-vdw-ph')); });
  }
  function openQuote(place) {
    if (!qm || qm.classList.contains('is--open')) return;
    if (typeof closeCmdk === 'function') closeCmdk();
    hideToast(true);
    resetQuoteForm();
    var st = document.querySelector('[data-nav-status="active"]');
    if (st) st.setAttribute('data-nav-status', 'not-active');
    qmLastFocus = document.activeElement;
    var panel = qm.querySelector('[data-vdw-quote-panel]');
    var bd = qm.querySelector('.quote__backdrop');
    qm.style.display = 'flex';
    qm.classList.add('is--open');
    document.documentElement.classList.add('vdw-quote-open');
    if (window.lenis && lenis.stop) lenis.stop();
    if (panel) panel.scrollTop = 0;
    if (window.gsap) {
      gsap.killTweensOf([panel, bd]);
      gsap.fromTo(bd, { opacity: 0 }, { opacity: 1, duration: dur(0.3), ease: 'power2.out' });
      if (panel) {
        if (SHEET.matches) gsap.fromTo(panel, { yPercent: 100, opacity: 1, y: 0, scale: 1 }, { yPercent: 0, duration: dur(0.45), ease: 'power3.out' });
        else gsap.fromTo(panel, { opacity: 0, y: 28, scale: 0.97, yPercent: 0 }, { opacity: 1, y: 0, scale: 1, duration: dur(0.45), ease: 'power3.out' });
        // inhoud gestaffeld, zoals de rest van de site
        if (!RM.matches) {
          var parts = [].slice.call(panel.querySelectorAll('.quote__head, .quote__item, .quote__empty, .quote__fields > *, .checkbox-field, .quote__submit, .trust-list')).filter(function (el) { return el.getClientRects().length; });
          gsap.killTweensOf(parts);
          gsap.fromTo(parts, { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.4, ease: 'power3.out', stagger: 0.035, delay: 0.08, clearProps: 'opacity,transform' });
        }
      }
    }
    setTimeout(function () { if (panel) panel.focus({ preventScroll: true }); }, 30);
    track('offerte_lijst_open', { plek: place || '', aantal: readQuote().length });
  }
  function closeQuote() {
    if (!qm || !qm.classList.contains('is--open')) return;
    qm.classList.remove('is--open');
    var panel = qm.querySelector('[data-vdw-quote-panel]');
    var bd = qm.querySelector('.quote__backdrop');
    var done = function () {
      if (qm.classList.contains('is--open')) return;
      qm.style.display = 'none';
      document.documentElement.classList.remove('vdw-quote-open');
      if (window.lenis && lenis.start) lenis.start();
      if (qmLastFocus && qmLastFocus.focus && document.contains(qmLastFocus)) qmLastFocus.focus({ preventScroll: true });
    };
    if (window.gsap && panel && !RM.matches) {
      gsap.killTweensOf([panel, bd]);
      gsap.killTweensOf(panel.querySelectorAll('*'));
      gsap.to(bd, { opacity: 0, duration: 0.25, ease: 'power2.in' });
      if (SHEET.matches) gsap.to(panel, { yPercent: 100, duration: 0.3, ease: 'power3.in', onComplete: done });
      else gsap.to(panel, { opacity: 0, y: 16, scale: 0.98, duration: 0.22, ease: 'power2.in', onComplete: done });
    } else done();
  }
  // melding na "+ Offerte": schuift in, verdwijnt na 4 s (pauzeert bij hover/focus)
  function showToast(name, count) {
    if (!qmToast || (qm && qm.classList.contains('is--open'))) return;
    var txt = qmToast.querySelector('[data-vdw-toast-text]');
    if (txt) (txt.firstElementChild || txt).textContent = '\u201c' + name + '\u201d toegevoegd' + (count > 1 ? ' \u00b7 ' + count + ' op je lijst' : '');
    clearTimeout(qmToastTimer);
    // staat de offertebalk van de pagina in beeld, dan komt de melding er net boven
    var bar = document.querySelector('[data-vdw-quotebar].is--visible');
    var barBottom = bar ? parseFloat(getComputedStyle(bar).bottom) : NaN;
    qmToast.style.bottom = bar && bar.offsetHeight && getComputedStyle(bar).position === 'fixed' && !isNaN(barBottom) ? (barBottom + bar.offsetHeight + 12) + 'px' : '';
    var wasOpen = qmToast.style.display === 'flex';
    qmToast.style.display = 'flex';
    if (window.gsap) {
      gsap.killTweensOf(qmToast);
      if (wasOpen) gsap.fromTo(qmToast, { scale: 0.97 }, { scale: 1, xPercent: -50, y: 0, opacity: 1, duration: dur(0.25), ease: 'back.out(2)' });
      else gsap.fromTo(qmToast, { xPercent: -50, y: 24, opacity: 0 }, { xPercent: -50, y: 0, opacity: 1, duration: dur(0.4), ease: 'power3.out' });
    } else qmToast.style.transform = 'translateX(-50%)';
    if (!qmToast.hasAttribute('data-bound')) {
      qmToast.setAttribute('data-bound', '');
      qmToast.addEventListener('mouseenter', function () { clearTimeout(qmToastTimer); });
      qmToast.addEventListener('focusin', function () { clearTimeout(qmToastTimer); });
      qmToast.addEventListener('mouseleave', function () { qmToastTimer = setTimeout(hideToast, 2000); });
    }
    qmToastTimer = setTimeout(hideToast, 4000);
  }
  function hideToast(instant) {
    if (!qmToast || qmToast.style.display !== 'flex') return;
    clearTimeout(qmToastTimer);
    var off = function () { qmToast.style.display = 'none'; };
    if (window.gsap && !instant && !RM.matches) { gsap.killTweensOf(qmToast); gsap.to(qmToast, { y: 16, opacity: 0, duration: 0.25, ease: 'power2.in', onComplete: off }); }
    else off();
  }
  // teller op de menuknop en de actiebalk kort laten opveren als de lijst verandert
  function bumpBadges() {
    if (!window.gsap || RM.matches) return;
    document.querySelectorAll('.vdw-quote-badge').forEach(function (b) { gsap.fromTo(b, { scale: 1.35 }, { scale: 1, duration: 0.45, ease: 'back.out(3)' }); });
  }
  window.vdwOpenQuote = function () { openQuote('script'); };

  // ---- Productpagina (fourage): "+ Op offertelijst" en "Offerte aanvragen" (zet het product op de lijst en opent de popup)
  function initPdpQuote() {
    var adds = document.querySelectorAll('[data-vdw-pdp-add]');
    var opens = document.querySelectorAll('[data-vdw-pdp-open]');
    initPdpQuote.product = '';
    if (!adds.length && !opens.length) return;
    var h1 = document.querySelector('[data-barba="container"] h1') || document.querySelector('h1');
    var name = h1 ? h1.textContent.replace(/\s+/g, ' ').trim() : '';
    if (!name) return;
    initPdpQuote.product = name;
    function sync() {
      var on = readQuote().indexOf(name) > -1;
      adds.forEach(function (b) {
        b.classList.toggle('is--active', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
        (b.firstElementChild || b).textContent = on ? '\u2713 Op je offertelijst' : '+ Op offertelijst';
      });
    }
    initPdpQuote.sync = sync;
    adds.forEach(function (b) {
      if (b.hasAttribute('data-ready')) return;
      b.setAttribute('data-ready', '');
      b.setAttribute('role', 'button');
    });
    sync();
    if (initPdpQuote.bound) return;
    initPdpQuote.bound = true;
    document.addEventListener('vdw:quote', function () { if (initPdpQuote.product && initPdpQuote.sync) initPdpQuote.sync(); });
    window.addEventListener('click', function (e) {
      var a = e.target.closest && e.target.closest('a');
      if (!a || !initPdpQuote.product) return;
      // toggle: in de capture-fase afhandelen, anders pakt Barba de link als paginawissel op
      if (a.hasAttribute('data-vdw-pdp-add')) {
        e.preventDefault(); e.stopPropagation();
        var nm = initPdpQuote.product, ql = readQuote(), qi = ql.indexOf(nm);
        if (qi > -1) ql.splice(qi, 1);
        else { ql.push(nm); track('offerte_product', { product: nm, plek: 'productpagina' }); }
        writeQuote(ql);
        return;
      }
      if (!a.closest('[data-vdw-pdp-open]') || !qm) return;
      e.preventDefault(); e.stopPropagation();
      var q = readQuote();
      if (q.indexOf(initPdpQuote.product) < 0) { q.push(initPdpQuote.product); writeQuote(q); }
      openQuote('productpagina');
    }, true);
  }

  function initProductFilter(root) {
    if (!root || root._vdwFilter) return;
    var list = root.querySelector('[data-vdw-list]');
    var bar = root.querySelector('[data-vdw-filterbar]');
    if (!list || !bar) return;
    root._vdwFilter = true;

    // Zijbalk: alleen zelf scrollen (en Lenis uitzetten) als de kaart echt overloopt
    function syncSideScroll() {
      var side = root.querySelector('.filter__bar');
      if (!side) return;
      side.toggleAttribute('data-lenis-prevent', side.scrollHeight > side.clientHeight + 1);
    }
    window.addEventListener('resize', syncSideScroll);
    setTimeout(syncSideScroll, 0);

    var input = root.querySelector('[data-live-search-input]');
    var empty = root.querySelector('[data-vdw-empty]');
    var resultEl = root.querySelector('[data-vdw-result]');
    var activeEl = root.querySelector('[data-vdw-active]');
    var emptyText = empty ? empty.querySelector('p') : null;
    var emptySuggest = root.querySelector('[data-vdw-empty-suggest]');
    var clearBtn = root.querySelector('[data-vdw-clear]');
    var backdrop = root.querySelector('[data-vdw-backdrop]');
    var applyBtn = root.querySelector('[data-vdw-apply]');
    var filterCount = root.querySelector('[data-vdw-filtercount]');
    var quoteBar = root.querySelector('[data-vdw-quotebar]');
    var quoteCount = root.querySelector('[data-vdw-quote-count]');
    var quoteLink = root.querySelector('[data-vdw-quote-link]');
    var moreBtns = root.querySelectorAll('[data-vdw-more]');
    var expanded = false;
    var userAction = false;

    // ---- Data verzamelen uit de CMS-attributen
    var items = Array.prototype.map.call(list.querySelectorAll('[data-vdw-item]'), function (el, i) {
      var toep = ['t1', 't2', 't3', 't4', 't5', 't6'].map(function (k) { return attr(el, 'data-vdw-' + k); }).filter(Boolean);
      var eig = ['e1', 'e2', 'e3', 'e4'].map(function (k) { return attr(el, 'data-vdw-' + k); }).filter(Boolean);
      var extra = ['f1', 'f2', 'pc', 'oc'].map(function (k) { return attr(el, 'data-vdw-' + k); }).filter(Boolean);
      var bioTag = el.querySelector('[data-vdw-biotag]');
      var bio = !!bioTag && !bioTag.classList.contains('w-condition-invisible');
      var heading = el.querySelector('h4');
      var name = attr(el, 'data-vdw-name') || (heading ? heading.textContent : '');
      var cat = attr(el, 'data-vdw-cat');
      var rec = {
        el: el, i: i, heading: heading, name: name, cat: cat, bio: bio,
        nName: norm(name), nCat: norm(cat), nDesc: norm(attr(el, 'data-vdw-desc')),
        nToep: norm(toep.join(' ')), nEig: norm(eig.concat(extra).join(' ') + (bio ? ' biologisch' : ''))
      };
      rec.words = (rec.nName + ' ' + rec.nCat + ' ' + rec.nDesc + ' ' + rec.nToep + ' ' + rec.nEig).split(' ');
      return rec;
    });
    var total = items.length;

    // ---- State (uit URL en localStorage)
    var state = { q: '', cat: '', toep: [], bio: false, sort: 'az', sortChosen: false, view: 'list' };
    try {
      var p = new URLSearchParams(location.search);
      state.q = p.get('q') || '';
      state.cat = p.get('cat') || '';
      state.toep = (p.get('toep') || '').split(',').filter(Boolean);
      state.bio = p.get('bio') === '1';
      if (p.get('sort')) { state.sort = p.get('sort'); state.sortChosen = true; }
      state.view = p.get('view') || localStorage.getItem('vdw-view') || 'list';
    } catch (err) { /* standaardwaarden */ }
    if (input) input.value = state.q;

    // ---- Offertelijst (blijft bewaard tussen pagina's)
    var quote = [];
    try { quote = JSON.parse(localStorage.getItem('vdw-quote') || '[]') || []; } catch (err) { quote = []; }

    function saveQuote() {
      try { localStorage.setItem('vdw-quote', JSON.stringify(quote)); } catch (err) { /* negeren */ }
      quoteChanged(root);
    }
    document.addEventListener('vdw:quote', function (e) {
      if (e.detail === root || !document.contains(root)) return;
      quote = readQuote(); renderQuote();
    });

    function renderQuote() {
      items.forEach(function (rec) {
        var b = rec.el.querySelector('[data-vdw-pick]');
        if (!b) return;
        var on = quote.indexOf(rec.name) > -1;
        b.classList.toggle('is--active', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
        var label = b.querySelector('span') || b;
        label.textContent = on ? '\u2713 In offerte' : '+ Offerte';
      });
      if (quoteBar) quoteBar.classList.toggle('is--visible', quote.length > 0);
      if (quoteCount) quoteCount.textContent = quote.length + (quote.length === 1 ? ' product geselecteerd' : ' producten geselecteerd');
      if (quoteLink) quoteLink.setAttribute('href', '/contact?producten=' + encodeURIComponent(quote.join('|')));
    }

    function recFor(el) {
      for (var i = 0; i < items.length; i++) if (items[i].el.contains(el)) return items[i];
      return null;
    }

    // ---- Mobiel filterpaneel
    var side = root.querySelector('.filter__bar');
    function setSheet(open) {
      if (side) side.classList.toggle('is--open', open);
      if (backdrop) backdrop.classList.toggle('is--open', open);
      if (open && side) side.scrollTop = 0;
      syncSideScroll();
    }

    // ---- "Toon meer" in lange filtergroepen
    function renderMore() {
      moreBtns.forEach(function (btn) {
        var max = parseInt(btn.getAttribute('data-vdw-more'), 10) || 5;
        var rows = btn.parentNode.querySelectorAll('[data-vdw-filter]');
        var hiddenN = 0;
        rows.forEach(function (r, i) {
          var hide = !expanded && i >= max && !r.classList.contains('is--active');
          r.style.display = hide ? 'none' : '';
          if (hide) hiddenN++;
        });
        btn.style.display = rows.length > max ? '' : 'none';
        var label = btn.querySelector('span') || btn;
        label.textContent = expanded ? 'Toon minder' : 'Toon meer (' + hiddenN + ')';
      });
    }

    // ---- Matching en score
    function termMatches(rec, t) {
      var cands = [t].concat(SYNONYMS[t] || []);
      var score = 0;
      cands.forEach(function (c, idx) {
        var w = idx === 0 ? 1 : 0.6; // synoniem telt iets minder
        if (rec.nName.indexOf(c) === 0) score = Math.max(score, 6 * w);
        else if (rec.nName.indexOf(c) > -1) score = Math.max(score, 4 * w);
        else if (rec.nCat.indexOf(c) > -1) score = Math.max(score, 2.5 * w);
        else if (rec.nToep.indexOf(c) > -1 || rec.nEig.indexOf(c) > -1) score = Math.max(score, 2 * w);
        else if (rec.nDesc.indexOf(c) > -1) score = Math.max(score, 1 * w);
      });
      if (!score && t.length >= 4) {
        for (var k = 0; k < rec.words.length; k++) {
          if (rec.words[k].length >= 3 && nearlyEqual(t, rec.words[k])) { score = 1; break; }
        }
      }
      return score;
    }

    function queryScore(rec, terms) {
      if (!terms.length) return 1;
      var sum = 0;
      for (var i = 0; i < terms.length; i++) {
        var s = termMatches(rec, terms[i]);
        if (!s) return 0; // alle zoekwoorden moeten matchen
        sum += s;
      }
      return sum;
    }

    function passes(rec, s) {
      if (s.cat && rec.cat !== s.cat) return false;
      if (s.bio && !rec.bio) return false;
      if (s.toep.length) {
        var ok = s.toep.some(function (t) { return rec.nToep.indexOf(norm(t)) > -1; });
        if (!ok) return false;
      }
      return true;
    }

    // ---- Render
    function highlight(rec, terms) {
      if (!rec.heading) return;
      if (!terms.length) { rec.heading.textContent = rec.name; return; }
      var plain = norm(rec.name);
      if (plain.length !== rec.name.length) { rec.heading.textContent = rec.name; return; }
      var marks = [];
      terms.forEach(function (t) {
        var at = plain.indexOf(t);
        if (at > -1) marks.push([at, at + t.length]);
      });
      if (!marks.length) { rec.heading.textContent = rec.name; return; }
      marks.sort(function (a, b) { return a[0] - b[0]; });
      var out = '', pos = 0;
      marks.forEach(function (m) {
        if (m[0] < pos) return;
        out += esc(rec.name.slice(pos, m[0])) + '<mark class="vdw-hl">' + esc(rec.name.slice(m[0], m[1])) + '</mark>';
        pos = m[1];
      });
      rec.heading.innerHTML = out + esc(rec.name.slice(pos));
    }

    function toggle(b, on) {
      b.classList.toggle('is--active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    }

    function setActiveButtons() {
      bar.querySelectorAll('[data-vdw-filter="cat"]').forEach(function (b) { toggle(b, attr(b, 'data-value') === state.cat); });
      bar.querySelectorAll('[data-vdw-filter="toep"]').forEach(function (b) { toggle(b, state.toep.indexOf(attr(b, 'data-value')) > -1); });
      bar.querySelectorAll('[data-vdw-filter="bio"]').forEach(function (b) { toggle(b, state.bio); });
      root.querySelectorAll('[data-vdw-sort]').forEach(function (b) {
        toggle(b, state.sortChosen ? attr(b, 'data-vdw-sort') === state.sort : (!state.q && attr(b, 'data-vdw-sort') === 'az'));
      });
      root.querySelectorAll('[data-vdw-view]').forEach(function (b) { toggle(b, attr(b, 'data-vdw-view') === state.view); });
    }

    // Aantallen per filter, rekening houdend met de andere actieve filters
    function updateCounts(scored) {
      function countFor(mod) {
        var s = Object.assign({}, state, mod);
        var n = 0;
        scored.forEach(function (r) { if (r.score > 0 && passes(r.rec, s)) n++; });
        return n;
      }
      bar.querySelectorAll('[data-vdw-filter]').forEach(function (b) {
        var type = attr(b, 'data-vdw-filter'), val = attr(b, 'data-value'), n;
        if (type === 'cat') n = countFor({ cat: val });
        else if (type === 'toep') n = countFor({ toep: [val] }); // per optie, los van andere toepassingen
        else n = countFor({ bio: true });
        var c = b.querySelector('[data-vdw-count]');
        if (c) c.textContent = n;
        b.setAttribute('aria-disabled', (n === 0 && !b.classList.contains('is--active')) ? 'true' : 'false');
      });
    }

    function renderActive() {
      var tags = [];
      if (state.q) tags.push({ k: 'q', label: '“' + state.q + '”' });
      if (state.cat) tags.push({ k: 'cat', label: state.cat });
      state.toep.forEach(function (t) { tags.push({ k: 'toep', v: t, label: t.charAt(0).toUpperCase() + t.slice(1) }); });
      if (state.bio) tags.push({ k: 'bio', label: 'Biologisch' });
      if (activeEl) {
        activeEl.innerHTML = tags.map(function (t) {
          return '<button type="button" class="filter__chip vdw-tag" data-vdw-remove="' + t.k + '"' +
            (t.v ? ' data-value="' + esc(t.v) + '"' : '') + ' aria-label="Verwijder filter ' + esc(t.label) + '">' +
            esc(t.label) + '<span class="vdw-tag__x" aria-hidden="true">×</span></button>';
        }).join('');
      }
      root.querySelectorAll('[data-vdw-filterbar] [data-vdw-reset]').forEach(function (r) {
        r.style.display = tags.length ? '' : 'none';
      });
    }

    function syncUrl() {
      try {
        var p = new URLSearchParams();
        if (state.q) p.set('q', state.q);
        if (state.cat) p.set('cat', state.cat);
        if (state.toep.length) p.set('toep', state.toep.join(','));
        if (state.bio) p.set('bio', '1');
        if (state.sortChosen) p.set('sort', state.sort);
        if (state.view !== 'list') p.set('view', state.view);
        var qs = p.toString();
        history.replaceState(history.state, '', location.pathname + (qs ? '?' + qs : '') + location.hash);
        localStorage.setItem('vdw-view', state.view);
      } catch (err) { /* negeren */ }
    }

    function apply() {
      var terms = norm(state.q).split(' ').filter(Boolean);
      var scored = items.map(function (rec) { return { rec: rec, score: queryScore(rec, terms) }; });
      var visible = scored.filter(function (r) { return r.score > 0 && passes(r.rec, state); });

      var sort = state.sortChosen ? state.sort : (terms.length ? 'relevance' : 'az');
      visible.sort(function (a, b) {
        if (sort === 'relevance' && b.score !== a.score) return b.score - a.score;
        if (sort === 'za') return b.rec.name.localeCompare(a.rec.name, 'nl');
        if (sort === 'cat') {
          var c = a.rec.cat.localeCompare(b.rec.cat, 'nl');
          if (c) return c;
        }
        return a.rec.name.localeCompare(b.rec.name, 'nl');
      });

      var shown = {};
      visible.forEach(function (r) {
        shown[r.rec.i] = true;
        if (r.rec.el.hidden) {
          r.rec.el.hidden = false;
          r.rec.el.classList.remove('vdw-in'); void r.rec.el.offsetWidth; r.rec.el.classList.add('vdw-in');
        }
        list.appendChild(r.rec.el);
        highlight(r.rec, terms);
      });
      items.forEach(function (rec) { if (!shown[rec.i]) rec.el.hidden = true; });

      list.setAttribute('data-view', state.view);
      if (resultEl) {
        resultEl.textContent = visible.length === total
          ? total + ' producten'
          : visible.length + ' van ' + total + ' producten';
      }
      if (empty) {
        empty.style.display = visible.length ? 'none' : 'flex';
        if (emptyText) {
          emptyText.textContent = state.q
            ? 'Geen producten gevonden voor “' + state.q + '”. Probeer een ander zoekwoord of minder filters.'
            : 'Geen producten gevonden met deze filters. Probeer minder filters.';
        }
      }
      updateCounts(scored);
      setActiveButtons();
      renderActive();
      renderSuggestions(scored, visible.length);
      renderMore();
      syncUrl();

      var nActive = (state.cat ? 1 : 0) + state.toep.length + (state.bio ? 1 : 0);
      if (filterCount) filterCount.textContent = nActive ? nActive : '';
      if (applyBtn) {
        var al = applyBtn.querySelector('span') || applyBtn;
        al.textContent = visible.length ? 'Toon ' + visible.length + (visible.length === 1 ? ' product' : ' producten') : 'Geen producten, pas filters aan';
      }
      if (clearBtn) clearBtn.classList.toggle('is--visible', !!(input && input.value));
      syncSideScroll();

      // Na een filterwijziging terug naar de bovenkant van de lijst
      if (userAction && !(side && side.classList.contains('is--open'))) {
        var top = list.getBoundingClientRect().top;
        if (top < 0) window.scrollTo({ top: window.pageYOffset + top - 140, behavior: 'smooth' });
      }
      userAction = false;
    }

    // Lege staat: concrete uitwegen tonen
    function renderSuggestions(scored, nVisible) {
      if (!emptySuggest) return;
      if (nVisible) { emptySuggest.innerHTML = ''; return; }
      function count(mod, noQuery) {
        var s = Object.assign({}, state, mod), n = 0;
        scored.forEach(function (r) { if ((noQuery || r.score > 0) && passes(r.rec, s)) n++; });
        return n;
      }
      var opts = [];
      if (state.q) opts.push({ k: 'q', label: 'Zonder zoekwoord', n: count({}, true) });
      if (state.cat) opts.push({ k: 'cat', label: 'Alle categorie\u00ebn', n: count({ cat: '' }) });
      state.toep.forEach(function (t) {
        opts.push({ k: 'toep', v: t, label: 'Zonder ' + t, n: count({ toep: state.toep.filter(function (x) { return x !== t; }) }) });
      });
      if (state.bio) opts.push({ k: 'bio', label: 'Ook niet-biologisch', n: count({ bio: false }) });
      var html = opts.filter(function (o) { return o.n > 0; }).map(function (o) {
        return '<button type="button" class="filter__chip" data-vdw-remove="' + o.k + '"' + (o.v ? ' data-value="' + esc(o.v) + '"' : '') + '>' +
          esc(o.label) + ' <span class="filter__count">' + o.n + '</span></button>';
      }).join('');
      if (state.q && !state.cat && !state.toep.length && !state.bio) {
        html += ['hooi', 'stro', 'kuilgras', 'mais', 'strooisel'].map(function (t) {
          return '<button type="button" class="filter__chip" data-vdw-suggest="' + t + '">' + t + '</button>';
        }).join('');
      }
      emptySuggest.innerHTML = html;
    }

    // ---- Events
    var timer;
    if (input) {
      input.addEventListener('input', function () {
        clearTimeout(timer);
        if (clearBtn) clearBtn.classList.toggle('is--visible', !!input.value);
        timer = setTimeout(function () { state.q = input.value.trim(); userAction = true; apply(); }, 120);
      });
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') { input.value = ''; state.q = ''; apply(); }
        if (e.key === 'Enter') e.preventDefault();
      });
    }

    root.addEventListener('click', function (e) {
      if (e.target.closest('[data-vdw-backdrop]')) { setSheet(false); return; }
      var b = e.target.closest('button');
      if (!b || !root.contains(b)) return;
      if (b.hasAttribute('data-vdw-pick')) {
        e.preventDefault();
        var rec = recFor(b);
        if (!rec) return;
        var qi = quote.indexOf(rec.name);
        if (qi > -1) quote.splice(qi, 1); else quote.push(rec.name);
        saveQuote(); renderQuote();
        return;
      }
      if (b.hasAttribute('data-vdw-quote-clear')) { quote = []; saveQuote(); renderQuote(); return; }
      if (b.hasAttribute('data-vdw-sheet-open')) { setSheet(true); return; }
      if (b.hasAttribute('data-vdw-sheet-close')) {
        setSheet(false);
        if (b.hasAttribute('data-vdw-apply')) {
          var t = list.getBoundingClientRect().top;
          window.scrollTo({ top: window.pageYOffset + t - 140, behavior: 'smooth' });
        }
        return;
      }
      if (b.hasAttribute('data-vdw-more')) { expanded = !expanded; renderMore(); syncSideScroll(); return; }
      if (b.hasAttribute('data-vdw-clear')) {
        state.q = ''; if (input) { input.value = ''; input.focus(); }
      } else if (b.hasAttribute('data-vdw-filter')) {
        if (b.getAttribute('aria-disabled') === 'true') return;
        var type = attr(b, 'data-vdw-filter'), val = attr(b, 'data-value');
        if (type === 'cat') state.cat = state.cat === val ? '' : val;
        else if (type === 'toep') {
          var i = state.toep.indexOf(val);
          if (i > -1) state.toep.splice(i, 1); else state.toep.push(val);
        } else if (type === 'bio') state.bio = !state.bio;
      } else if (b.hasAttribute('data-vdw-suggest')) {
        state.q = attr(b, 'data-vdw-suggest');
        if (input) input.value = state.q;
      } else if (b.hasAttribute('data-vdw-sort')) {
        state.sort = attr(b, 'data-vdw-sort'); state.sortChosen = true;
      } else if (b.hasAttribute('data-vdw-view')) {
        state.view = attr(b, 'data-vdw-view');
      } else if (b.hasAttribute('data-vdw-remove')) {
        var k = attr(b, 'data-vdw-remove');
        if (k === 'q') { state.q = ''; if (input) input.value = ''; }
        else if (k === 'cat') state.cat = '';
        else if (k === 'bio') state.bio = false;
        else if (k === 'toep') state.toep = state.toep.filter(function (x) { return x !== attr(b, 'data-value'); });
      } else if (b.hasAttribute('data-vdw-reset')) {
        state.q = ''; state.cat = ''; state.toep = []; state.bio = false;
        if (input) input.value = '';
      } else {
        return;
      }
      e.preventDefault();
      userAction = true;
      apply();
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && side && side.classList.contains('is--open')) setSheet(false);
    });

    apply();
    renderQuote();
  }

  /* ------------------------------------------------------------------
     4. Betonproducten: uitvoeringentabel
     Rijen, stijlen en badges staan in Webflow (Spec-row, Spec-badge, ...).
     Dit script voegt toe wat Webflow niet kan: kolomkoppen, Stelcon-
     duplicaten samenvoegen, sorteren, filteren, details en offertelijst.
     ------------------------------------------------------------------ */
  var STELCON_MAP = {
    'stelcon glad': 'Glad',
    'stelcon ruw - mat gebezemd': 'Gebezemd structuur',
    'stelcon ruw - écht gebezemd': 'Gebezemd',
    'stelcon ruw - echt gebezemd': 'Gebezemd',
    'stelcon ruw - traanplaatmotief': 'Traanplaat',
    'stelcon hoeklijn': 'Hoekrand',
    'stelcon kavelpad': 'Kavelpad'
  };
  function numOf(v) { var n = parseFloat(String(v).replace(',', '.')); return isNaN(n) ? Infinity : n; }
  function cleanLabel(l) { return l.replace(/\s*\(.*?\)\s*/g, '').trim(); }
  function unitOf(l) { var m = l.match(/\((.*?)\)/); return m ? m[1] : ''; }

  function initSpecTables() {
    var lists = Array.prototype.filter.call(document.querySelectorAll('.spec-list'), function (l) {
      return !l.hasAttribute('data-vdw-spec-ready') && l.querySelector('.spec-row');
    });
    if (!lists.length) return;
    var h1 = document.querySelector('h1');
    var product = h1 ? h1.textContent.trim() : 'Betonproduct';
    var toolbar = document.querySelector('[data-vdw-spec-toolbar]');
    var quoteBar = document.querySelector('[data-vdw-quotebar]');
    var quote = [];
    try { quote = JSON.parse(localStorage.getItem('vdw-quote') || '[]') || []; } catch (err) { quote = []; }
    var allRecs = [];

    function saveQuote() { try { localStorage.setItem('vdw-quote', JSON.stringify(quote)); } catch (err) { /* */ } quoteChanged(lists[0]); }
    document.addEventListener('vdw:quote', function (e) {
      if (e.detail === lists[0] || !document.contains(lists[0])) return;
      quote = readQuote(); renderQuote();
    });
    function renderQuote() {
      allRecs.forEach(function (r) {
        var b = r.row.querySelector('[data-vdw-pick]');
        if (!b) return;
        var on = quote.indexOf(r.qname) > -1;
        b.classList.toggle('is--active', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
        (b.querySelector('span') || b).textContent = on ? '✓ In offerte' : '+ Offerte';
      });
      if (!quoteBar) return;
      quoteBar.classList.toggle('is--visible', quote.length > 0);
      var c = quoteBar.querySelector('[data-vdw-quote-count]');
      if (c) c.textContent = quote.length + (quote.length === 1 ? ' product geselecteerd' : ' producten geselecteerd');
      var a = quoteBar.querySelector('[data-vdw-quote-link]');
      if (a) a.setAttribute('href', '/contact?producten=' + encodeURIComponent(quote.join('|')));
    }

    lists.forEach(function (list, li) {
      list.setAttribute('data-vdw-spec-ready', '');
      var items = Array.prototype.slice.call(list.children);
      var first = list.querySelector('.spec-row');
      var cells0 = Array.prototype.filter.call(first.children, function (c) { return !c.classList.contains('spec-actions'); });
      var labels = cells0.map(function (c) { var l = c.querySelector('.spec-label'); return l ? l.textContent.trim() : ''; });
      var isPlaten = first.hasAttribute('data-art');
      if (isPlaten) labels[0] = 'Afwerking';

      // Records
      var recs = items.map(function (item, i) {
        var row = item.querySelector('.spec-row');
        if (!row) return null;
        var cells = Array.prototype.filter.call(row.children, function (c) { return !c.classList.contains('spec-actions'); });
        var vals = cells.map(function (c) { var v = c.querySelector('.spec-value'); return v ? v.textContent.trim() : ''; });
        cells.forEach(function (c, ci) {
          var v = c.querySelector('.spec-value');
          if (v && !v.textContent.trim()) v.textContent = '–';
          var l = c.querySelector('.spec-label');
          if (l && ci === 0 && isPlaten) l.textContent = 'Afwerking';
        });
        return {
          item: item, row: row, vals: vals, i: i,
          stelcon: !!row.querySelector('[data-flag="stelcon"]'),
          komo: !!row.querySelector('[data-flag="komo"]'),
          ownStelcon: !!row.querySelector('[data-flag="stelcon"]'),
          ownKomo: !!row.querySelector('[data-flag="komo"]'),
          art: row.getAttribute('data-art') || '', vk: row.getAttribute('data-vk') || '',
          kw: row.getAttribute('data-kwaliteit') || '', wap: row.getAttribute('data-wapening') || ''
        };
      }).filter(Boolean);

      // Betonplaten: Stelcon- en standaardvariant samenvoegen
      if (isPlaten) {
        var groups = {}, order = [];
        recs.forEach(function (r) {
          var t = r.vals[0], generic = STELCON_MAP[t.toLowerCase()] || t;
          var key = [generic, r.vals[1], r.vals[2], r.vals[3], r.vals[4]].join('|');
          if (!groups[key]) { groups[key] = { generic: generic, members: [] }; order.push(key); }
          groups[key].members.push(r);
        });
        recs = order.map(function (k) {
          var g = groups[k];
          var keep = g.members.filter(function (m) { return !m.stelcon; })[0] || g.members[0];
          g.members.forEach(function (m) { if (m !== keep) m.item.parentNode.removeChild(m.item); });
          keep.vals[0] = g.generic;
          keep.row.querySelector('.spec-value').textContent = g.generic;
          keep.variants = g.members;
          keep.stelcon = g.members.some(function (m) { return m.stelcon; });
          keep.komo = g.members.some(function (m) { return m.komo; });
          var act = keep.row.querySelector('.spec-actions');
          var btn = act && act.querySelector('[data-vdw-pick]');
          [['stelcon', 'Stelcon'], ['komo', 'KOMO']].forEach(function (f) {
            if (!act || !keep[f[0]] || act.querySelector('[data-flag="' + f[0] + '"]')) return;
            var b = document.createElement('div');
            b.className = 'spec-badge'; b.setAttribute('data-flag', f[0]); b.textContent = f[1];
            act.insertBefore(b, btn);
          });
          return keep;
        });
        // Sorteren: afwerking, dan lengte, breedte, dikte
        recs.sort(function (a, b) {
          if (a.vals[0] !== b.vals[0]) return a.vals[0].localeCompare(b.vals[0], 'nl');
          for (var c = 1; c < 5; c++) { var d = numOf(a.vals[c]) - numOf(b.vals[c]); if (d) return d; }
          return 0;
        });
        recs.forEach(function (r) { list.appendChild(r.item); });
      }

      // Offertenaam en details per regel
      recs.forEach(function (r) {
        var parts = labels.slice(1).map(function (l, k) {
          var v = r.vals[k + 1]; if (!v) return '';
          var u = unitOf(l);
          return cleanLabel(l).toLowerCase() + ' ' + v + (u ? ' ' + u : '');
        }).filter(Boolean);
        if (isPlaten) {
          var allSt = r.variants.every(function (m) { return m.ownStelcon; });
          r.qname = product + ' – ' + r.vals[0].toLowerCase() + ' ' + r.vals[1] + '×' + r.vals[2] + '×' + r.vals[3] + ' cm' +
            (r.vals[4] ? ', aslast ' + r.vals[4] + ' t' : '') + (allSt ? ' (Stelcon)' : r.stelcon ? ' (standaard of Stelcon)' : '');
        } else {
          r.qname = product + ': ' + r.vals[0] + (parts.length ? ' (' + parts.join(', ') + ')' : '');
        }
        if (r.variants) {
          var det = document.createElement('div');
          det.className = 'spec-detail';
          det.hidden = true;
          det.innerHTML = r.variants.map(function (m) {
            var bits = [];
            if (m.art) bits.push('art.nr. ' + esc(m.art));
            if (m.vk) bits.push(esc(m.vk));
            if (m.kw) bits.push(esc(m.kw));
            if (m.wap) bits.push('wapening ' + esc(m.wap));
            if (m.ownKomo) bits.push('KOMO');
            return '<div class="spec-variant"><strong>' + (m.ownStelcon ? 'Stelcon-uitvoering' : 'Standaard') + '</strong><span>' + bits.join(' · ') + '</span></div>';
          }).join('');
          r.item.appendChild(det);
          r.detail = det;
          r.row.classList.add('is--expandable');
          r.row.setAttribute('tabindex', '0');
          r.row.setAttribute('aria-expanded', 'false');
        }
        allRecs.push(r);
      });

      // Kolomkoppen
      var head = document.createElement('div');
      head.className = 'spec-row is--head';
      head.setAttribute('aria-hidden', 'true');
      head.innerHTML = labels.map(function (l) { return '<div>' + esc(l) + '</div>'; }).join('') + '<div class="spec-actions"></div>';
      list.insertBefore(head, list.firstChild);

      // Filters (alleen bij lange lijsten, alleen in de eerste lijst met toolbar)
      if (!toolbar || toolbar.hasAttribute('data-vdw-spec-ready') || recs.length < 9) return;
      toolbar.setAttribute('data-vdw-spec-ready', '');
      var dims = [];
      if (isPlaten) {
        dims.push({ key: 'afw', label: 'Afwerking', get: function (r) { return r.vals[0]; } });
        dims.push({ key: 'fmt', label: 'Formaat (cm)', get: function (r) { return r.vals[1] + ' × ' + r.vals[2]; }, num: function (v) { var p = v.split(' × '); return numOf(p[0]) * 10000 + numOf(p[1]); } });
        dims.push({ key: 'dik', label: 'Dikte (cm)', get: function (r) { return r.vals[3]; }, num: numOf });
        dims.push({ key: 'asl', label: 'Aslast (ton)', get: function (r) { return r.vals[4]; }, num: numOf });
      } else {
        labels.forEach(function (l, k) {
          var set = {}; recs.forEach(function (r) { if (r.vals[k]) set[r.vals[k]] = 1; });
          var n = Object.keys(set).length;
          if (n >= 2 && n <= 12 && n < recs.length * 0.8) dims.push({ key: 'c' + k, label: l, get: function (r) { return r.vals[k]; }, num: k ? numOf : null });
        });
      }
      var state = {}; dims.forEach(function (d) { state[d.key] = []; });
      state.stelcon = false; state.komo = false;
      var hasStelcon = recs.some(function (r) { return r.stelcon; });
      var hasKomo = recs.some(function (r) { return r.komo; });

      function passes(r, skip) {
        for (var i = 0; i < dims.length; i++) {
          var d = dims[i]; if (d.key === skip || !state[d.key].length) continue;
          if (state[d.key].indexOf(d.get(r)) < 0) return false;
        }
        if (skip !== 'stelcon' && state.stelcon && !r.stelcon) return false;
        if (skip !== 'komo' && state.komo && !r.komo) return false;
        return true;
      }

      var html = '';
      dims.forEach(function (d) {
        var set = {}; recs.forEach(function (r) { var v = d.get(r); if (v) set[v] = 1; });
        var vals = Object.keys(set).sort(function (a, b) { return d.num ? d.num(a) - d.num(b) : a.localeCompare(b, 'nl'); });
        html += '<div class="filter__group"><div class="filter__label">' + esc(d.label) + '</div>' +
          vals.map(function (v) {
            return '<button type="button" class="filter__chip" data-spec-dim="' + d.key + '" data-value="' + esc(v) + '"><span>' + esc(v) + '</span><span class="filter__count" data-spec-count></span></button>';
          }).join('') + '</div>';
      });
      if (hasStelcon || hasKomo) {
        html += '<div class="filter__group"><div class="filter__label">Kenmerk</div>' +
          (hasStelcon ? '<button type="button" class="filter__chip" data-spec-flag="stelcon"><span>Stelcon</span><span class="filter__count" data-spec-count></span></button>' : '') +
          (hasKomo ? '<button type="button" class="filter__chip" data-spec-flag="komo"><span>KOMO-gecertificeerd</span><span class="filter__count" data-spec-count></span></button>' : '') + '</div>';
      }
      html += '<div class="spec-resultbar"><div data-spec-result></div><button type="button" class="filter__chip" data-spec-reset hidden><span>Wis filters</span></button></div>';
      toolbar.innerHTML = html;

      var empty = document.createElement('div');
      empty.className = 'spec-empty';
      empty.hidden = true;
      empty.innerHTML = 'Geen uitvoering met deze combinatie. <a href="/contact">Vraag naar maatwerk of voorraad →</a>';
      list.appendChild(empty);

      function apply() {
        var n = 0;
        recs.forEach(function (r) { var ok = passes(r); r.item.hidden = !ok; if (ok) n++; });
        toolbar.querySelectorAll('[data-spec-dim]').forEach(function (b) {
          var k = b.getAttribute('data-spec-dim'), v = b.getAttribute('data-value');
          var d = dims.filter(function (x) { return x.key === k; })[0];
          var on = state[k].indexOf(v) > -1;
          var c = recs.filter(function (r) { return passes(r, k) && d.get(r) === v; }).length;
          b.classList.toggle('is--active', on);
          b.setAttribute('aria-pressed', on ? 'true' : 'false');
          b.setAttribute('aria-disabled', !on && !c ? 'true' : 'false');
          b.querySelector('[data-spec-count]').textContent = c;
        });
        toolbar.querySelectorAll('[data-spec-flag]').forEach(function (b) {
          var f = b.getAttribute('data-spec-flag');
          var c = recs.filter(function (r) { return passes(r, f) && r[f]; }).length;
          b.classList.toggle('is--active', state[f]);
          b.setAttribute('aria-pressed', state[f] ? 'true' : 'false');
          b.setAttribute('aria-disabled', !state[f] && !c ? 'true' : 'false');
          b.querySelector('[data-spec-count]').textContent = c;
        });
        var active = state.stelcon || state.komo || dims.some(function (d) { return state[d.key].length; });
        toolbar.querySelector('[data-spec-result]').innerHTML = '<strong>' + n + '</strong> van ' + recs.length + ' uitvoeringen';
        toolbar.querySelector('[data-spec-reset]').hidden = !active;
        empty.hidden = n > 0;
        head.hidden = n === 0;
      }

      toolbar.addEventListener('click', function (e) {
        var b = e.target.closest('button'); if (!b) return;
        if (b.getAttribute('aria-disabled') === 'true') return;
        if (b.hasAttribute('data-spec-dim')) {
          var k = b.getAttribute('data-spec-dim'), v = b.getAttribute('data-value'), i = state[k].indexOf(v);
          if (i > -1) state[k].splice(i, 1); else state[k].push(v);
        } else if (b.hasAttribute('data-spec-flag')) {
          var f = b.getAttribute('data-spec-flag'); state[f] = !state[f];
        } else if (b.hasAttribute('data-spec-reset')) {
          dims.forEach(function (d) { state[d.key] = []; }); state.stelcon = false; state.komo = false;
        } else return;
        apply();
      });
      apply();
    });

    function toggleDetail(r) {
      if (!r || !r.detail) return;
      var open = r.detail.hidden;
      r.detail.hidden = !open;
      r.row.setAttribute('aria-expanded', open ? 'true' : 'false');
      r.row.classList.toggle('is--open', open);
    }
    function recOf(el) { for (var i = 0; i < allRecs.length; i++) if (allRecs[i].row.contains(el)) return allRecs[i]; return null; }

    document.querySelectorAll('.spec-list').forEach(function (list) {
      if (list.hasAttribute('data-vdw-spec-bound')) return;
      list.setAttribute('data-vdw-spec-bound', '');
      list.addEventListener('click', function (e) {
        var pick = e.target.closest('[data-vdw-pick]');
        var r = recOf(e.target);
        if (!r) return;
        if (pick) {
          e.preventDefault();
          var qi = quote.indexOf(r.qname);
          if (qi > -1) quote.splice(qi, 1); else quote.push(r.qname);
          saveQuote(); renderQuote();
          return;
        }
        toggleDetail(r);
      });
      list.addEventListener('keydown', function (e) {
        if ((e.key === 'Enter' || e.key === ' ') && e.target.classList && e.target.classList.contains('is--expandable')) {
          e.preventDefault(); toggleDetail(recOf(e.target));
        }
      });
    });
    if (quoteBar && !quoteBar.hasAttribute('data-vdw-spec-bound')) {
      quoteBar.setAttribute('data-vdw-spec-bound', '');
      var clr = quoteBar.querySelector('[data-vdw-quote-clear]');
      if (clr) clr.addEventListener('click', function () { quote = []; saveQuote(); renderQuote(); });
    }
    renderQuote();
  }

  /* ------------------------------------------------------------------
     3. Contactformulier: producten uit de offertelijst invullen
     ------------------------------------------------------------------ */
  function prefillContact() {
    var p;
    try { p = new URLSearchParams(location.search).get('producten'); } catch (err) { return; }
    if (!p) return;
    var field = document.querySelector('textarea[name="Bericht"]');
    if (!field || field.value) return;
    var list = p.split('|').filter(Boolean);
    if (!list.length) return;
    field.value = 'Graag ontvang ik een offerte voor:\n' +
      list.map(function (n) { return '- ' + n; }).join('\n') +
      '\n\nGewenste hoeveelheid en leverdatum: ';
  }

  // "/" focust de zoekbalk (eenmalig sitebreed geregistreerd)
  document.addEventListener('keydown', function (e) {
    if (e.key !== '/') return;
    var input = document.querySelector('[data-vdw-filter-root] [data-live-search-input]');
    if (!input) return;
    var tag = (document.activeElement && document.activeElement.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    e.preventDefault();
    input.focus();
  });

  // CMS-kaarten: link naar de eigen detailpagina via data-vdw-base + data-vdw-slug (de API kan geen "Current item"-link zetten)
  function initItemLinks() {
    document.querySelectorAll('a[data-vdw-slug][data-vdw-base]').forEach(function (a) {
      var slug = a.getAttribute('data-vdw-slug');
      if (slug) a.setAttribute('href', a.getAttribute('data-vdw-base') + slug);
    });
  }

  // Walmarkt: WhatsApp-link per partij, filter per soort, zoeken en teller
  var WM_ORDER = ['Kuilgras', 'Hooi', 'Stro', 'Maïs', 'Strooisel', 'Bijproduct', 'Beton', 'Overig'];
  // ---- Walmarkt: 'Nieuw binnen' (eerste 14 dagen), 'Analyse beschikbaar' en 'Binnen sinds' automatisch
  var NL_MAAND = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
  var NL_MAAND_LANG = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december'];
  var EN_MAAND = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  function parseWmDate(v) {
    v = (v || '').trim();
    if (!v) return null;
    var t = Date.parse(v);
    if (!isNaN(t)) return new Date(t);
    var m = v.toLowerCase().match(/(\d{1,2})[\s.\-/]+([a-z\u00e0-\u00ff]+|\d{1,2})[\s.\-/,]+(\d{4})/);
    if (!m) return null;
    var mo = /^\d+$/.test(m[2]) ? parseInt(m[2], 10) - 1 : -1;
    if (mo < 0) { var k = m[2].slice(0, 3); mo = NL_MAAND.indexOf(k); if (mo < 0) mo = EN_MAAND.indexOf(k); if (mo < 0 && k === 'maa') mo = 2; }
    if (mo < 0) return null;
    return new Date(parseInt(m[3], 10), mo, parseInt(m[1], 10));
  }
  function showAuto(el) {
    if (!el) return;
    var sib = el.parentNode && [].slice.call(el.parentNode.children).find(function (c) { return c !== el && !c.matches('.is--auto'); });
    el.style.display = sib ? (getComputedStyle(sib).display === 'none' ? 'inline-flex' : getComputedStyle(sib).display) : 'inline-flex';
  }
  function enhanceWalmarktRows() {
    var cards = [].slice.call(document.querySelectorAll('.wm__card'));
    if (!cards.length) return;
    var now = Date.now(), DAY = 864e5;
    cards.forEach(function (card) {
      if (card.getAttribute('data-vdw-enh')) return;
      card.setAttribute('data-vdw-enh', '1');
      var d = parseWmDate(card.getAttribute('data-wm-date'));
      card._wmTime = d ? d.getTime() : 0;
      var since = card.querySelector('[data-vdw-wm-since]');
      if (since) {
        if (d) { since.textContent = 'Binnen sinds ' + d.getDate() + ' ' + NL_MAAND_LANG[d.getMonth()]; since.style.display = 'block'; }
        else since.parentNode.removeChild(since);
      }
      var tags = card.querySelector('.product__tags');
      var manual = tags ? [].slice.call(tags.querySelectorAll('.product__tag.is--bio:not(.is--auto)')).some(function (t) { return !t.querySelector('.w-dyn-bind-empty') && t.textContent.trim(); }) : false;
      if (d && !manual && now - d.getTime() < 14 * DAY && now - d.getTime() > -DAY) showAuto(card.querySelector('[data-vdw-wm-new]'));
      var hasSpec = [].slice.call(card.querySelectorAll('.wm__spec')).some(function (sp) {
        return [].slice.call(sp.children).some(function (c) { return !c.matches('.wm__spec-label') && !c.classList.contains('w-dyn-bind-empty') && c.textContent.trim(); });
      });
      if (hasSpec) showAuto(card.querySelector('[data-vdw-wm-analyse]'));
    });
    // nieuwste partij bovenaan (partijen zonder datum blijven in hun volgorde onderaan)
    var grid = document.querySelector('.wm__grid');
    if (grid && !grid.getAttribute('data-vdw-sorted')) {
      grid.setAttribute('data-vdw-sorted', '1');
      var rows = [].slice.call(grid.children);
      rows.forEach(function (r, i) { var c = r.querySelector('.wm__card') || r; r._t = c._wmTime || 0; r._i = i; });
      rows.sort(function (a, b) { return (b._t - a._t) || (a._i - b._i); });
      rows.forEach(function (r) { grid.appendChild(r); });
    }
  }

  // ---- Menu: live aantal Walmarkt-partijen (uit de zoekindex, dus altijd actueel)
  function initNavCount() {
    var els = document.querySelectorAll('[data-vdw-wm-navcount]');
    if (!els.length) return;
    function apply(n) {
      els.forEach(function (el) {
        var mode = el.getAttribute('data-vdw-wm-navcount');
        if (mode === 'long') { el.textContent = n ? n + (n === 1 ? ' partij beschikbaar' : ' partijen beschikbaar') : 'Even geen partijen'; return; }
        if (n) { el.textContent = n; el.style.display = 'inline-flex'; el.setAttribute('title', n + (n === 1 ? ' partij' : ' partijen') + ' beschikbaar'); }
        else el.style.display = 'none';
      });
    }
    var onWm = document.querySelector('.wm__grid');
    if (onWm) { apply(document.querySelectorAll('.wm__card').length); return; }
    loadIndex().then(function (idx) { apply(idx.filter(function (it) { return it.t === 'walmarkt'; }).length); });
  }

  function initWalmarkt() {
    enhanceWalmarktRows();
    document.querySelectorAll('a[data-vdw-wa]').forEach(function (a) {
      var n = (a.getAttribute('data-vdw-wa') || '').trim();
      var msg = 'Hoi, ik heb interesse in de partij "' + n + '" op de Walmarkt. Is deze nog beschikbaar?';
      a.setAttribute('href', 'https://wa.me/31683775050?text=' + encodeURIComponent(msg));
    });
    var bar = document.querySelector('[data-vdw-wm-filter]');
    var input = document.querySelector('[data-vdw-wm-search]');
    var countEl = document.querySelector('[data-vdw-wm-count]');
    var items = [].slice.call(document.querySelectorAll('[data-wm-soort]'));
    var root = bar || input;
    if (!root || root.getAttribute('data-ready')) return;
    root.setAttribute('data-ready', '1');
    var counts = {};
    items.forEach(function (it) {
      var s = (it.getAttribute('data-wm-soort') || '').trim(); if (s) counts[s] = (counts[s] || 0) + 1;
      it._txt = norm(it.textContent);
    });
    var soorten = Object.keys(counts).sort(function (a, b) {
      var ia = WM_ORDER.indexOf(a), ib = WM_ORDER.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });
    var active = '', q = '';
    function chip(label, val, n) {
      return '<button type="button" class="filter__chip" data-wm-val="' + esc(val) + '"><span>' + esc(label) + '</span><span class="filter__count">' + n + '</span></button>';
    }
    if (bar) {
      if (items.length < 2 || soorten.length < 2) bar.hidden = true;
      else bar.innerHTML = chip('Alles', '', items.length) + soorten.map(function (s) { return chip(s, s, counts[s]); }).join('');
    }
    // Geen partijen: zoeken en filteren hebben dan geen zin; de lege-staat-melding staat in Webflow
    if (!items.length) {
      var sb = input && input.closest('[role="search"], .search__bar');
      if (sb) sb.style.display = 'none';
      if (bar) bar.style.display = 'none';
    }
    var empty = document.createElement('p');
    empty.className = 'wm__nohits';
    empty.hidden = true;
    var grid = items.length ? items[0].parentNode : null;
    if (grid) grid.parentNode.insertBefore(empty, grid.nextSibling);
    function apply() {
      var toks = norm(q).split(' ').filter(Boolean), shown = 0;
      items.forEach(function (it) {
        var ok = (!active || (it.getAttribute('data-wm-soort') || '').trim() === active) &&
          toks.every(function (t) { return it._txt.indexOf(t) > -1; });
        it.hidden = !ok; if (ok) shown++;
      });
      if (bar) bar.querySelectorAll('[data-wm-val]').forEach(function (b) {
        var on = b.getAttribute('data-wm-val') === active;
        b.classList.toggle('is--active', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      if (countEl) countEl.textContent = items.length
        ? (shown === items.length ? items.length + (items.length === 1 ? ' partij' : ' partijen') + ' beschikbaar' : shown + ' van ' + items.length + ' partijen')
        : 'Even geen partijen';
      empty.hidden = !(items.length && shown === 0);
      if (!empty.hidden) empty.textContent = 'Geen partijen gevonden' + (q ? ' voor "' + q + '"' : '') + '. Bel of app ons gerust: vaak hebben we meer dan hier staat.';
    }
    if (bar) bar.addEventListener('click', function (e) {
      var b = e.target.closest('[data-wm-val]'); if (!b) return;
      active = b.getAttribute('data-wm-val');
      apply();
    });
    if (input) input.addEventListener('input', function () { q = input.value; apply(); });
    var params = new URLSearchParams(location.search);
    var p = params.get('soort');
    if (p && counts[p]) active = p;
    if (params.get('q') && input) { q = params.get('q'); input.value = q; }
    apply();
  }

  // ---------- Zoeken (Cmd/Ctrl+K) ----------
  var SEARCH_PAGES = [
    ['Home', '/', 'start voorpagina'],
    ['De Walmarkt: actuele partijen', '/walmarkt', 'voorraad aanbod partijen aanbieding marktplaats actueel b-keus'],
    ['Fourage & kunstmest', '/fourage-kunstmest', 'ruwvoer voer hooi stro kuilgras mais kunstmest compost mest biologisch'],
    ['Alle fourageproducten', '/fourage-producten', 'catalogus assortiment producten offerte'],
    ['Beton', '/beton', 'prefab betonproducten betonplaten silowanden keerwanden'],
    ['Transport', '/transport', 'vervoer vrachtwagen kraan kraanwagen bulk logistiek'],
    ['Weegbrug', '/weegbrug', 'wegen weging weegbon'],
    ['Over ons', '/over-ons', 'bedrijf familiebedrijf geschiedenis creil'],
    ['Werken bij', '/werken-bij', 'vacatures baan solliciteren chauffeur planner'],
    ['Contact', '/contact', 'bellen mail adres route openingstijden offerte']
  ];
  var BETON_KW = {
    'betonplaten': 'stelcon kavelpad traanplaat rijplaten platen',
    'silowanden': 'sleufsilo silo wanden',
    'keerwanden': 'l-wand keerwand wanden',
    'goten': 'duogoot duogoten afvoer',
    'putten': 'betonput putten',
    'betonblokken': 'blokken stapelblokken legoblokken',
    'gebruikt-en-b-keus': 'tweedehands gebruikt b keus goedkoop'
  };
  var GROUPS = [['walmarkt', 'Walmarkt'], ['fourage', 'Fourage'], ['beton', 'Beton'], ['page', "Pagina's"], ['nieuws', 'Nieuws'], ['vacature', 'Vacatures']];
  var searchIndex = null, indexLoading = null;
  function loadIndex() {
    if (searchIndex) return Promise.resolve(searchIndex);
    if (indexLoading) return indexLoading;
    var base = SEARCH_PAGES.map(function (p) { return { t: 'page', n: p[0], u: p[1], d: '', k: p[2] }; });
    try {
      var c = JSON.parse(sessionStorage.getItem('vdwIdx') || 'null');
      if (c && Date.now() - c.at < 600000) { searchIndex = base.concat(c.items); prepIndex(); return Promise.resolve(searchIndex); }
    } catch (e) {}
    indexLoading = fetch('/zoekindex', { credentials: 'same-origin' }).then(function (r) { return r.text(); }).then(function (html) {
      var d = new DOMParser().parseFromString(html, 'text/html');
      var items = [];
      d.querySelectorAll('[data-t][data-n]').forEach(function (el) {
        var t = el.getAttribute('data-t'), n = el.getAttribute('data-n') || '', s = el.getAttribute('data-s') || '';
        if (!n) return;
        var u = t === 'fourage' ? '/fourage-producten/' + s
          : t === 'beton' ? '/betonproducten/' + s
          : t === 'walmarkt' ? '/walmarkt?q=' + encodeURIComponent(n.replace(/\s*\(voorbeeld\)\s*/i, '')) + '#partijen'
          : t === 'nieuws' ? '/nieuwsberichten/' + s
          : '/werken-bij';
        items.push({ t: t, n: n, u: u, d: el.getAttribute('data-d') || '', k: (el.getAttribute('data-k') || '') + ' ' + (t === 'beton' ? (BETON_KW[s] || '') : '') });
      });
      try { sessionStorage.setItem('vdwIdx', JSON.stringify({ at: Date.now(), items: items })); } catch (e) {}
      searchIndex = base.concat(items); prepIndex();
      return searchIndex;
    }).catch(function () { searchIndex = base; prepIndex(); return searchIndex; });
    return indexLoading;
  }
  function prepIndex() {
    searchIndex.forEach(function (it) { it._n = norm(it.n); it._all = norm(it.n + ' ' + it.d + ' ' + it.k + ' ' + it.t); });
  }
  function runSearch(q) {
    var toks = norm(q).split(' ').filter(Boolean);
    if (!toks.length) return [];
    var res = [];
    searchIndex.forEach(function (it) {
      var score = 0;
      for (var i = 0; i < toks.length; i++) {
        var t = toks[i];
        if (it._all.indexOf(t) < 0) return;
        if (it._n.indexOf(t) === 0) score += 30;
        else if ((' ' + it._n).indexOf(' ' + t) > -1) score += 20;
        else if (it._n.indexOf(t) > -1) score += 10;
        else score += 2;
      }
      if (it.t === 'walmarkt') score += 3;
      res.push({ it: it, s: score });
    });
    res.sort(function (a, b) { return b.s - a.s || a.it.n.localeCompare(b.it.n); });
    return res.slice(0, 24).map(function (r) { return r.it; });
  }
  var cmdk = null, cmdkSel = 0, cmdkList = [];
  var isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  function buildCmdk() {
    if (cmdk) return cmdk;
    cmdk = document.createElement('div');
    cmdk.className = 'vdw-cmdk';
    cmdk.hidden = true;
    cmdk.setAttribute('role', 'dialog');
    cmdk.setAttribute('aria-modal', 'true');
    cmdk.setAttribute('aria-label', 'Zoeken');
    cmdk.innerHTML = '<div class="vdw-cmdk__backdrop" data-cmdk-close></div>' +
      '<div class="vdw-cmdk__panel">' +
      '<div class="vdw-cmdk__head"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>' +
      '<input class="vdw-cmdk__input" type="search" placeholder="Zoek producten, partijen of pagina\'s…" autocomplete="off" spellcheck="false" aria-label="Zoeken" aria-controls="vdw-cmdk-list">' +
      '<button type="button" class="vdw-cmdk__esc" data-cmdk-close>Esc</button></div>' +
      '<div class="vdw-cmdk__list" id="vdw-cmdk-list" role="listbox"></div>' +
      '<div class="vdw-cmdk__foot"><span><kbd>↑</kbd><kbd>↓</kbd> kiezen</span><span><kbd>Enter</kbd> openen</span><span>Niet gevonden? <a href="/contact">Vraag het ons</a></span></div>' +
      '</div>';
    document.body.appendChild(cmdk);
    var inp = cmdk.querySelector('.vdw-cmdk__input');
    inp.addEventListener('input', function () { renderCmdk(inp.value); });
    inp.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); moveSel(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); moveSel(-1); }
      else if (e.key === 'Enter') { e.preventDefault(); var it = cmdkList[cmdkSel]; if (it) go(it.u); }
    });
    cmdk.addEventListener('click', function (e) {
      if (e.target.closest('[data-cmdk-close]')) { closeCmdk(); return; }
      var q = e.target.closest('[data-cmdk-q]');
      if (q) { inp.value = q.getAttribute('data-cmdk-q'); renderCmdk(inp.value); inp.focus(); }
    });
    cmdk.addEventListener('mousemove', function (e) {
      var o = e.target.closest('[data-cmdk-i]'); if (!o) return;
      var i = +o.getAttribute('data-cmdk-i'); if (i !== cmdkSel) { cmdkSel = i; markSel(); }
    });
    return cmdk;
  }
  function go(u) { closeCmdk(); location.href = u; }
  function moveSel(d) {
    if (!cmdkList.length) return;
    cmdkSel = (cmdkSel + d + cmdkList.length) % cmdkList.length; markSel(true);
  }
  function markSel(scroll) {
    cmdk.querySelectorAll('[data-cmdk-i]').forEach(function (o) {
      var on = +o.getAttribute('data-cmdk-i') === cmdkSel;
      o.classList.toggle('is--sel', on); o.setAttribute('aria-selected', on ? 'true' : 'false');
      if (on && scroll) o.scrollIntoView({ block: 'nearest' });
    });
  }
  function renderCmdk(q) {
    var list = cmdk.querySelector('.vdw-cmdk__list');
    if (!searchIndex) { list.innerHTML = '<div class="vdw-cmdk__msg">Laden…</div>'; loadIndex().then(function () { renderCmdk(cmdk.querySelector('.vdw-cmdk__input').value); }); return; }
    if (!norm(q)) {
      cmdkList = ['/walmarkt', '/fourage-producten', '/beton', '/contact'].map(function (u) { return searchIndex.filter(function (i) { return i.u === u; })[0]; }).filter(Boolean);
      cmdkSel = 0;
      list.innerHTML = '<div class="vdw-cmdk__group">Snel naar</div>' + cmdkList.map(row).join('') +
        '<div class="vdw-cmdk__group">Populair</div><div class="vdw-cmdk__chips">' +
        ['Kuilgras', 'Hooi', 'Stro', 'Snijmaïs', 'Betonplaten', 'Silowanden', 'Weegbrug'].map(function (c) { return '<button type="button" class="vdw-cmdk__chip" data-cmdk-q="' + esc(c) + '">' + esc(c) + '</button>'; }).join('') + '</div>';
      markSel(); return;
    }
    var hits = runSearch(q);
    cmdkList = []; cmdkSel = 0;
    if (!hits.length) {
      list.innerHTML = '<div class="vdw-cmdk__msg">Niets gevonden voor "' + esc(q) + '".<br>Bel <a href="tel:+31527274800">0527 274 800</a> of <a href="https://wa.me/31683775050?text=' + encodeURIComponent('Hoi, ik zoek: ' + q) + '" target="_blank" rel="noopener">app ons</a>: we denken graag mee.</div>';
      return;
    }
    var html = '';
    GROUPS.forEach(function (g) {
      var gi = hits.filter(function (h) { return h.t === g[0]; });
      if (!gi.length) return;
      html += '<div class="vdw-cmdk__group">' + g[1] + '</div>';
      gi.forEach(function (h) { cmdkList.push(h); html += row(h); });
    });
    list.innerHTML = html;
    markSel();
  }
  function row(h) {
    var i = cmdkList.indexOf(h);
    var tag = { walmarkt: 'Partij', fourage: 'Fourage', beton: 'Beton', page: 'Pagina', nieuws: 'Nieuws', vacature: 'Vacature' }[h.t] || '';
    return '<a class="vdw-cmdk__item" role="option" href="' + esc(h.u) + '" data-cmdk-i="' + i + '">' +
      '<span class="vdw-cmdk__txt"><span class="vdw-cmdk__name">' + esc(h.n) + '</span>' +
      (h.d ? '<span class="vdw-cmdk__desc">' + esc(h.d) + '</span>' : '') + '</span>' +
      '<span class="vdw-cmdk__tag is--' + h.t + '">' + tag + '</span></a>';
  }
  var lastFocus = null;
  function openCmdk(q) {
    buildCmdk();
    lastFocus = document.activeElement;
    cmdk.hidden = false;
    document.documentElement.classList.add('vdw-cmdk-open');
    var inp = cmdk.querySelector('.vdw-cmdk__input');
    inp.value = q || '';
    renderCmdk(inp.value);
    setTimeout(function () { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }, 10);
  }
  function closeCmdk() {
    if (!cmdk || cmdk.hidden) return;
    cmdk.hidden = true;
    document.documentElement.classList.remove('vdw-cmdk-open');
    if (lastFocus && lastFocus.blur && lastFocus.matches && lastFocus.matches('[data-vdw-search-input]')) lastFocus.blur();
  }
  function initSearch() {
    document.querySelectorAll('[data-vdw-kbd]').forEach(function (k) { k.textContent = isMac ? '⌘ K' : 'Ctrl K'; });
    if (initSearch.done) return;
    initSearch.done = true;
    document.addEventListener('keydown', function (e) {
      if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); if (cmdk && !cmdk.hidden) closeCmdk(); else openCmdk(); return; }
      if (e.key === 'Escape' && cmdk && !cmdk.hidden) { e.preventDefault(); closeCmdk(); return; }
      if (e.key === '/' && !(cmdk && !cmdk.hidden)) {
        var a = document.activeElement, tag = a && a.tagName;
        if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT' && !(a && a.isContentEditable)) { e.preventDefault(); openCmdk(); }
      }
    });
    document.addEventListener('click', function (e) {
      var t = e.target.closest('[data-vdw-search-q],[data-vdw-search-open],[data-vdw-search-go],[data-vdw-search-form]');
      if (!t) return;
      if (t.hasAttribute('data-vdw-search-q')) { e.preventDefault(); openCmdk(t.getAttribute('data-vdw-search-q')); }
      else if (t.hasAttribute('data-vdw-search-open')) { e.preventDefault(); openCmdk(); }
      else if (!e.target.closest('[data-vdw-search-input]')) {
        var form = t.closest('[data-vdw-search-form]') || t;
        var inp = form.querySelector('[data-vdw-search-input]');
        e.preventDefault(); openCmdk(inp ? inp.value : '');
      }
    });
    document.addEventListener('focusin', function (e) {
      if (e.target.matches && e.target.matches('[data-vdw-search-input]')) openCmdk(e.target.value);
    });
    // index alvast op de achtergrond laden zodra de browser even niets doet
    (window.requestIdleCallback || function (f) { setTimeout(f, 1500); })(function () { loadIndex(); });
  }

  // Bedrijfsnaam in titels niet over twee regels laten breken
  function keepBrandTogether() {
    document.querySelectorAll('h1, h2, h3, h4, [class*="style--h"]').forEach(function (h) {
      var w = document.createTreeWalker(h, NodeFilter.SHOW_TEXT), n;
      while ((n = w.nextNode())) {
        if (/Fa\. van der Wal/.test(n.nodeValue)) n.nodeValue = n.nodeValue.replace(/Fa\. van der Wal/g, 'Fa.\u00a0van\u00a0der\u00a0Wal');
      }
    });
  }

  // Toegankelijkheid: icoon-knoppen zonder tekst een naam geven
  function labelIconButtons() {
    document.querySelectorAll('.swiper-prev a, .swiper-prev button').forEach(function (b) { if (!b.getAttribute('aria-label')) b.setAttribute('aria-label', 'Vorige'); });
    document.querySelectorAll('.swiper-next a, .swiper-next button').forEach(function (b) { if (!b.getAttribute('aria-label')) b.setAttribute('aria-label', 'Volgende'); });
    document.querySelectorAll('a[href="#"]').forEach(function (b) { if (b.closest('.swiper-prev, .swiper-next')) { b.setAttribute('role', 'button'); b.addEventListener('click', function (e) { e.preventDefault(); }); } });
  }

  // ---- Conversiemeting: events naar dataLayer (GTM/GA4), gtag of Plausible, zodra die op de site staan
  function track(name, params) {
    params = params || {};
    params.page_path = location.pathname;
    try {
      window.dataLayer = window.dataLayer || [];
      window.dataLayer.push(Object.assign({ event: 'vdw_' + name }, params));
      if (typeof window.gtag === 'function') window.gtag('event', 'vdw_' + name, params);
      if (typeof window.plausible === 'function') window.plausible(name, { props: params });
    } catch (err) { /* meten mag nooit de site breken */ }
  }
  window.vdwTrack = track;

  function trackPlace(el) {
    if (el.closest('[data-vdw-actionbar]')) return 'actiebalk';
    if (el.closest('.twostep-nav')) return 'menu';
    if (el.closest('.section-footer, footer')) return 'footer';
    if (el.closest('.vdw-cmdk')) return 'zoeken';
    if (el.closest('.whatsapp--button')) return 'zwevende-knop';
    var s = el.closest('section');
    return s ? (s.className.toString().split(' ')[0] || 'sectie') : 'pagina';
  }

  function initTracking() {
    if (initTracking.done) return;
    initTracking.done = true;
    document.addEventListener('click', function (e) {
      var a = e.target.closest && e.target.closest('a[href], button');
      if (!a) return;
      var href = a.getAttribute('href') || '';
      var place = trackPlace(a);
      if (a.closest('[data-vdw-quotebar]') || a.hasAttribute('data-vdw-quote-clear')) setTimeout(updateActionBar, 50);
      if (/^tel:/i.test(href)) track('contact_bellen', { plek: place });
      else if (/wa\.me|whatsapp/i.test(href)) track('contact_whatsapp', { plek: place, partij: a.getAttribute('data-vdw-wa') || '' });
      else if (/^mailto:/i.test(href)) track('contact_mail', { plek: place });
      else if (/^\/contact\?producten=/.test(href) && !qm) track('offerte_lijst_versturen', { aantal: (decodeURIComponent(href.split('=')[1] || '').split('|').filter(Boolean)).length });
      else if (a.hasAttribute('data-vdw-pick')) {
        var row = a.closest('[data-vdw-item]');
        track('offerte_product', { product: row ? (row.getAttribute('data-vdw-name') || '') : '' });
        setTimeout(updateActionBar, 50);
      }
      else if (a.closest('.vdw-cmdk') && href) track('zoeken_resultaat', { resultaat: a.textContent.trim().slice(0, 80) });
      else if (/^\/contact/.test(href)) track('cta_contact', { plek: place, tekst: a.textContent.trim().slice(0, 40) });
    }, true);
    document.addEventListener('submit', function (e) {
      var f = e.target;
      track('formulier_verstuurd', { formulier: f.getAttribute('data-name') || f.getAttribute('name') || f.id || 'formulier' });
    }, true);
    document.addEventListener('keydown', function (e) {
      if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K')) track('zoeken_open', { via: 'sneltoets' });
    }, true);
  }

  // ---- Mobiele actiebalk: offerte-knop neemt de offertelijst mee
  function updateActionBar() {
    var link = document.querySelector('[data-vdw-actionbar-quote]') || document.createElement('a');
    var list = [];
    try { list = JSON.parse(localStorage.getItem('vdw-quote') || '[]') || []; } catch (err) { list = []; }
    var label = link.querySelector('div') || link;
    var navBtn = document.querySelector('.twostep-btn__wrap a[href^="/contact"]');
    if (navBtn) {
      var badge = navBtn.querySelector('.vdw-quote-badge');
      if (list.length) {
        if (!badge) {
          badge = document.createElement('span');
          badge.className = 'vdw-quote-badge';
          var ic = navBtn.querySelector('.btn-icon-icon');
          var host = navBtn.querySelector('.btn-icon-content') || navBtn;
          if (ic && ic.parentNode === host) host.insertBefore(badge, ic); else host.appendChild(badge);
        }
        badge.textContent = list.length;
        navBtn.setAttribute('href', '/contact?producten=' + encodeURIComponent(list.join('|')));
        navBtn.setAttribute('aria-label', 'Contact opnemen, ' + list.length + (list.length === 1 ? ' product' : ' producten') + ' in je offertelijst');
      } else {
        if (badge) badge.parentNode.removeChild(badge);
        navBtn.setAttribute('href', '/contact');
        navBtn.removeAttribute('aria-label');
      }
    }
    if (list.length) {
      link.setAttribute('href', '/contact?producten=' + encodeURIComponent(list.join('|')));
      label.textContent = 'Offerte (' + list.length + ')';
    } else {
      link.setAttribute('href', '/contact');
      label.textContent = 'Offerte aanvragen';
    }
  }

  // ---- Cookiebanner (Consent Mode v2, basis): GA4 laadt pas na akkoord.
  // De head-loader (VDW consent) zet alles standaard op denied en levert window.vdwLoadGtag.
  function initCookie() {
    var b = document.querySelector('[data-vdw-cookie]');
    if (!b) return;
    if (b.parentNode !== document.body) document.body.appendChild(b);
    var KEY = 'vdw_consent', choice = null;
    try { choice = localStorage.getItem(KEY); } catch (e) {}
    function open() {
      b.classList.add('is--open');
      if (window.gsap && !reduceMotionCk) gsap.fromTo(b, { autoAlpha: 0, y: 16 }, { autoAlpha: 1, y: 0, duration: 0.45, ease: 'power3.out' });
    }
    function close() {
      if (window.gsap && !reduceMotionCk) gsap.to(b, { autoAlpha: 0, y: 16, duration: 0.3, ease: 'power2.in', onComplete: function () { b.classList.remove('is--open'); gsap.set(b, { clearProps: 'all' }); } });
      else b.classList.remove('is--open');
    }
    function set(v) {
      try { localStorage.setItem(KEY, v); } catch (e) {}
      if (v === 'granted') { if (window.vdwLoadGtag) window.vdwLoadGtag(); }
      else if (window.gtag) window.gtag('consent', 'update', { analytics_storage: 'denied' });
      close();
    }
    if (!initCookie.bound) {
      initCookie.bound = true;
      window.addEventListener('click', function (e) {
        var c = e.target.closest && e.target.closest('[data-vdw-consent]');
        var o = e.target.closest && e.target.closest('[data-vdw-cookie-open]');
        if (!c && !o) return;
        e.preventDefault(); e.stopPropagation();
        if (c) set(c.getAttribute('data-vdw-consent'));
        else open();
      }, true);
    }
    if (choice !== 'granted' && choice !== 'denied' && !b.classList.contains('is--open')) setTimeout(open, 800);
  }
  var reduceMotionCk = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---- Productpagina extra's: WhatsApp met productnaam, actuele Walmarkt-partij, sticky offertebalk, alles op offertelijst
  var wmCache = null;
  function normName(t) { return (t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim(); }
  function initPdpExtras() {
    var product = initPdpQuote.product;
    if (!product) return;
    document.querySelectorAll('a[data-vdw-pdp-wa]').forEach(function (a) {
      var kind = a.getAttribute('data-vdw-pdp-wa');
      var msg = kind === 'analyse' ? 'Hoi, kan ik een analyse krijgen van ' + product + '?' : 'Hoi, ik heb een vraag over ' + product + '.';
      a.setAttribute('href', 'https://wa.me/31683775050?text=' + encodeURIComponent(msg));
      a.setAttribute('rel', 'noopener');
    });
    // actuele partij uit de Walmarkt (naam van de partij bevat de productnaam)
    var lot = document.querySelector('[data-vdw-pdp-lot]');
    if (lot && !lot.hasAttribute('data-ready')) {
      lot.setAttribute('data-ready', '');
      (wmCache = wmCache || fetch('/walmarkt', { credentials: 'same-origin' }).then(function (r) { return r.text(); }).then(function (html) {
        var doc = new DOMParser().parseFromString(html, 'text/html');
        return [].slice.call(doc.querySelectorAll('.wm__card')).map(function (c) {
          var h = c.querySelector('h2, h3, h4');
          var specs = {};
          c.querySelectorAll('.wm__spec').forEach(function (sp) {
            var l = sp.querySelector('.wm__spec-label'), v = [].slice.call(sp.children).filter(function (x) { return x !== l && !x.classList.contains('w-dyn-bind-empty'); })[0];
            if (l && v && v.textContent.trim()) specs[l.textContent.trim()] = v.textContent.trim();
          });
          var meta = [].slice.call(c.querySelectorAll('.wm__meta > *')).filter(function (x) { return !x.classList.contains('w-dyn-bind-empty') && x.textContent.trim(); }).map(function (x) { return x.textContent.trim(); });
          var p = c.querySelector('.wm__body p');
          return { name: h ? h.textContent.trim() : '', meta: meta, specs: specs, text: p && !p.classList.contains('w-dyn-bind-empty') ? p.textContent.trim() : '' };
        });
      }).catch(function () { return []; })).then(function (lots) {
        var pn = normName(product);
        var hit = lots.filter(function (l) { return l.name && normName(l.name).indexOf(pn) > -1; })[0];
        if (!hit) return;
        var chips = [];
        if (hit.meta[0]) chips.push(hit.meta[0]);
        if (hit.specs['DS %'] && !/\bDS\b/i.test(hit.name)) chips.push(hit.specs['DS %'] + '% DS');
        if (hit.specs['VEM']) chips.push('VEM ' + hit.specs['VEM']);
        if (hit.specs['RE']) chips.push('RE ' + hit.specs['RE']);
        if (hit.meta[1]) chips.push(hit.meta[1]);
        lot.innerHTML = '<button type="button" class="pdp__lot-pill" aria-expanded="false" aria-controls="vdw-lot-pop"><span class="pdp__lot-dot" aria-hidden="true"></span>Nu leverbaar' + (hit.meta[0] ? ' \u00b7 ' + esc(hit.meta[0]) : '') + '</button>' +
          '<div class="pdp__lot-pop" id="vdw-lot-pop" role="dialog" aria-label="Actuele partij">' +
            '<div class="pdp__lot-eyebrow">Actuele partij op de Walmarkt' + (hit.meta[2] ? ' \u00b7 ' + esc(hit.meta[2]) : '') + '</div>' +
            '<div class="pdp__lot-name">' + esc(hit.name) + '</div>' +
            (chips.length ? '<div class="pdp__lot-chips">' + chips.map(function (c) { return '<span>' + esc(c) + '</span>'; }).join('') + '</div>' : '') +
            (hit.text ? '<p class="pdp__lot-text">' + esc(hit.text) + '</p>' : '') +
            '<div class="pdp__lot-links"><a href="#" class="pdp__lot-btn" data-vdw-lot-ask>Vraag deze partij aan</a><a class="pdp__lot-more" href="/walmarkt">Bekijk op de Walmarkt</a></div>' +
          '</div>';
        lot._vdwLot = hit;
        lot.style.display = 'inline-flex';
        var pill = lot.querySelector('.pdp__lot-pill');
        var hideT = null;
        var setOpen = function (on) { clearTimeout(hideT); lot.classList.toggle('is--open', on); pill.setAttribute('aria-expanded', on ? 'true' : 'false'); };
        var canHover = window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
        if (canHover) {
          lot.addEventListener('mouseenter', function () { setOpen(true); });
          lot.addEventListener('mouseleave', function () { hideT = setTimeout(function () { setOpen(false); }, 180); });
        }
        pill.addEventListener('click', function (e) { e.preventDefault(); setOpen(!lot.classList.contains('is--open')); });
        lot.addEventListener('focusout', function (e) { if (!lot.contains(e.relatedTarget)) setOpen(false); });
        document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && lot.classList.contains('is--open')) { setOpen(false); pill.focus(); } });
        document.addEventListener('click', function (e) { if (!lot.contains(e.target)) setOpen(false); });
      });
    }
    // sticky offertebalk (desktop): zichtbaar zodra de knoppen in de hero uit beeld zijn
    var bar = document.querySelector('[data-vdw-pdp-sticky]');
    var heroActions = document.querySelector('.pdp__actions[data-vdw-pdp-open]');
    if (bar && heroActions && 'IntersectionObserver' in window && !bar.hasAttribute('data-ready')) {
      bar.setAttribute('data-ready', '');
      var foot = document.querySelector('.section__final-cta, footer');
      var past = false, nearEnd = false;
      var upd = function () { bar.classList.toggle('is--visible', past && !nearEnd); };
      new IntersectionObserver(function (en) { past = !en[0].isIntersecting && en[0].boundingClientRect.top < 0; upd(); }).observe(heroActions);
      if (foot) new IntersectionObserver(function (en) { nearEnd = en[0].isIntersecting; upd(); }).observe(foot);
    }
    if (initPdpExtras.bound) return;
    initPdpExtras.bound = true;
    window.addEventListener('click', function (e) {
      var ask = e.target.closest && e.target.closest('a[data-vdw-lot-ask]');
      if (ask) {
        e.preventDefault(); e.stopPropagation();
        var box = ask.closest('[data-vdw-pdp-lot]'), lotHit = box && box._vdwLot;
        var ql = readQuote();
        if (ql.indexOf(initPdpQuote.product) < 0) { ql.push(initPdpQuote.product); writeQuote(ql); }
        track('offerte_product', { product: initPdpQuote.product, plek: 'productpagina-partij' });
        if (qm) {
          openQuote('productpagina-partij');
          var ta = qm.querySelector('textarea:not([data-vdw-quote-field])');
          if (ta && lotHit && !ta.value) { ta.value = 'Interesse in de partij "' + lotHit.name + '"' + (lotHit.meta[0] ? ' (' + lotHit.meta[0] + ')' : '') + ' van de Walmarkt.'; ta.dispatchEvent(new Event('input', { bubbles: true })); }
        }
        if (box) box.classList.remove('is--open');
        return;
      }
      var a = e.target.closest && e.target.closest('a[data-vdw-add-all]');
      if (a) {
        e.preventDefault(); e.stopPropagation();
        var names = [initPdpQuote.product].concat([].slice.call(document.querySelectorAll('.slider-main__products .swiper__card h4')).map(function (h) { return h.textContent.replace(/\s+/g, ' ').trim(); }));
        var q = readQuote();
        names.forEach(function (n) { if (n && q.indexOf(n) < 0) q.push(n); });
        writeQuote(q);
        track('offerte_product', { product: 'combinatie', plek: 'productpagina-combineer' });
        if (qm) openQuote('productpagina-combineer');
        return;
      }
    }, true);
  }

  function initAll() {
    keepBrandTogether();
    labelIconButtons();
    initTracking();
    updateActionBar();
    initNavCount();
    initQuoteModal();
    try { initPdpQuote(); } catch (err) { /* productpagina-knoppen mogen de rest niet blokkeren */ }
    try { initPdpExtras(); } catch (err) { /* idem */ }
    document.querySelectorAll('[data-vdw-filter-root]').forEach(initProductFilter);
    initSpecTables();
    initItemLinks();
    initWalmarkt();
    initSearch();
    prefillContact();
    try { initCookie(); } catch (err) { /* cookiebanner mag de rest niet blokkeren */ }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initAll);
  else initAll();

  // ---- Hero-intro: tekst schuift vanuit een mask omhoog
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function animateHero(scope) {
    if (!window.gsap || reduceMotion) return;
    var root = scope || document.querySelector('[data-barba="container"]') || document;
    var hero = root.querySelector('section');
    if (!hero || hero._vdwHero) return;
    hero._vdwHero = true;
    // alleen echte heroes animeren: niet op productpagina's of tekstpagina's, daar zou alleen de titel bewegen
    if (hero.matches('.section_pdp, .is--fourage-product') || hero.querySelector('.w-richtext')) return;
    var rest = [].slice.call(hero.querySelectorAll('.eyebrow__wrap, .wm__count, h1 ~ p, .wm__hero-text, .search__wrap, .search__bar, .wm__filters, .btn-icon-link, .button-icon, .breadcrumbs'))
      .filter(function (el, i, arr) {
        if (el.closest('.twostep-nav, .w-dyn-item')) return false;
        if (el.getBoundingClientRect().top > window.innerHeight) return false;
        return !arr.some(function (o) { return o !== el && o.contains(el); });
      });
    var h1 = hero.querySelector('h1');
    if (!rest.length) return;
    var tl = gsap.timeline({ defaults: { ease: 'expo.out' } });
    var split = null;
    if (h1) {
      if (h1.querySelector('.rotating-word') || !window.SplitText) {
        tl.fromTo(h1, { yPercent: 60, clipPath: 'inset(0% 0% 100% 0%)' }, { yPercent: 0, clipPath: 'inset(-20% -5% -20% -5%)', duration: 1.1, clearProps: 'clipPath,transform' }, 0.1);
      } else {
        split = SplitText.create(h1, { type: 'lines', mask: 'lines', linesClass: 'vdw-line' });
        tl.from(split.lines, { yPercent: 110, duration: 1.1, stagger: 0.08 }, 0.1);
      }
    }
    // Knoppen in een tijdelijke wrapper animeren: Webflow-interacties op de knop zelf zouden de tween afbreken
    var unwrap = [];
    rest = rest.map(function (el) {
      if (!el.matches('.btn-icon-link, .button-icon')) return el;
      var w = document.createElement('div');
      w.style.display = 'inline-flex';
      el.parentNode.insertBefore(w, el); w.appendChild(el);
      unwrap.push(w);
      return w;
    });
    if (rest.length) tl.from(rest, { y: '1.25em', autoAlpha: 0, duration: 0.9, stagger: 0.07 }, 0.35);
    tl.eventCallback('onComplete', function () {
      if (split) split.revert();
      unwrap.forEach(function (w) { if (w.parentNode) { w.parentNode.insertBefore(w.firstChild, w); w.parentNode.removeChild(w); } });
    });
    var img = hero.querySelector('.hero_bg-image, .card__img, .bg--element');
    if (img) tl.from(img, { scale: 1.08, duration: 1.6, ease: 'power3.out' }, 0);
  }

  // ---- Paginatransities (Barba): fade, menu blijft staan
  function closeNav() {
    var st = document.querySelector('[data-nav-status]');
    if (st) st.setAttribute('data-nav-status', 'not-active');
    var de = document.documentElement;
    de.classList.add('vdw-nav-lock');
    var unlock = function () { de.classList.remove('vdw-nav-lock'); window.removeEventListener('mousemove', unlock); };
    setTimeout(function () { window.addEventListener('mousemove', unlock); }, 700);
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  }

  function setCurrentLinks() {
    var path = location.pathname.replace(/\/$/, '') || '/';
    document.querySelectorAll('a[href]').forEach(function (a) {
      if (a.closest('[data-barba="container"]')) return;
      var href = a.getAttribute('href');
      if (!href || href.charAt(0) !== '/') return;
      var p = href.split(/[?#]/)[0].replace(/\/$/, '') || '/';
      var on = p === path;
      a.classList.toggle('w--current', on);
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
  }

  var GLOBAL_SCRIPT = /initCursorMarqueeEffect|initTwostepScalingNavigation|gsap\.registerPlugin|new Lenis|function initNavigation|barba/;
  function runScripts(nextHtml, container) {
    var doc = new DOMParser().parseFromString(nextHtml, 'text/html');
    var page = doc.documentElement.getAttribute('data-wf-page');
    if (page) document.documentElement.setAttribute('data-wf-page', page);
    var codes = [];
    container.querySelectorAll('script').forEach(function (s) { if (!s.src && s.textContent.trim()) codes.push(s.textContent); });
    doc.querySelectorAll('body script').forEach(function (s) {
      if (s.src || s.closest('[data-barba="container"]')) return;
      if (s.closest('.w-embed') && !s.closest('[data-barba="container"]') && GLOBAL_SCRIPT.test(s.textContent)) return;
      if (s.textContent.trim()) codes.push(s.textContent);
    });
    codes.forEach(function (code) {
      if (GLOBAL_SCRIPT.test(code)) return;
      var add = document.addEventListener;
      document.addEventListener = function (t, f, o) {
        if (t === 'DOMContentLoaded') { try { f(); } catch (err) { console.warn(err); } return; }
        return add.call(document, t, f, o);
      };
      try { (0, eval)('(function(){' + code + '\n})()'); } catch (err) { console.warn('[vdw] script', err); }
      finally { document.addEventListener = add; }
    });
  }

  function reinitWebflow() {
    var W = window.Webflow;
    if (!W) return;
    try { W.destroy(); W.ready(); var ix = W.require && W.require('ix2'); if (ix) ix.init(); } catch (err) { console.warn(err); }
  }

  function initBarba() {
    if (initBarba.done || !window.barba || !window.gsap) return;
    if (document.documentElement.classList.contains('w-editor') || window.self !== window.top) return;
    if (!document.querySelector('[data-barba="wrapper"]') || !document.querySelector('[data-barba="container"]')) return;
    initBarba.done = true;
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';

    document.addEventListener('click', function (e) {
      var a = e.target.closest && e.target.closest('a[href]');
      if (a && a.closest('.twostep-nav, [data-twostep-nav]')) closeNav();
    }, true);

    barba.init({
      preventRunning: true,
      timeout: 8000,
      prevent: function (d) {
        var el = d.el, href = d.href || '';
        if (!el) return false;
        if (el.hasAttribute('data-barba-prevent') || el.closest('[data-barba-prevent]')) return true;
        if (/\.(pdf|jpe?g|png|webp|zip|docx?|xlsx?)(\?|$)/i.test(href)) return true;
        if (/\/zoekindex/.test(href)) return true;
        return false;
      },
      transitions: [{
        name: 'fade',
        leave: function (d) {
          closeNav();
          closeCmdk();
          return gsap.to(d.current.container, { autoAlpha: 0, duration: 0.3, ease: 'power2.inOut' });
        },
        enter: function (d) {
          var next = d.next.container;
          d.current.container.style.display = 'none';
          gsap.set(next, { autoAlpha: 0 });
          window.scrollTo(0, 0);
          try { if (typeof lenis !== 'undefined') lenis.scrollTo(0, { immediate: true, force: true }); } catch (err) {}
          // Alles klaarzetten terwijl de nieuwe pagina nog onzichtbaar is: geen geflikker van foto's of sliders
          setCurrentLinks();
          runScripts(d.next.html, next);
          reinitWebflow();
          initAll();
          return waitForImages(next, 1400).then(function () {
            animateHero(next);
            return gsap.to(next, { autoAlpha: 1, duration: 0.4, ease: 'power2.out' });
          });
        }
      }]
    });

    barba.hooks.before(function () { closeCmdk(); closeQuote(); hideToast(true); });
    barba.hooks.after(function (d) {
      gsap.set(d.next.container, { clearProps: 'opacity,visibility' });
      if (window.ScrollTrigger) setTimeout(function () { ScrollTrigger.refresh(); }, 50);
    });
  }

  // Wacht tot de foto's bovenin de nieuwe pagina geladen en gedecodeerd zijn (met een maximum)
  function waitForImages(container, max) {
    var limit = window.innerHeight * 1.5;
    var imgs = [].slice.call(container.querySelectorAll('img')).filter(function (img) {
      var r = img.getBoundingClientRect();
      return r.top < limit && r.width > 0;
    });
    var jobs = imgs.map(function (img) {
      img.loading = 'eager';
      var ready = img.complete ? Promise.resolve() : new Promise(function (res) {
        img.addEventListener('load', res, { once: true });
        img.addEventListener('error', res, { once: true });
      });
      return ready.then(function () { return img.decode ? img.decode().catch(function () {}) : null; });
    });
    var timeout = new Promise(function (res) { setTimeout(res, max || 1200); });
    return Promise.race([Promise.all(jobs), timeout]);
  }

  function boot() { animateHero(); initBarba(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
  window.addEventListener('load', initBarba);
})();
