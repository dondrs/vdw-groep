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
    }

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

    function saveQuote() { try { localStorage.setItem('vdw-quote', JSON.stringify(quote)); } catch (err) { /* */ } }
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

  // Walmarkt: WhatsApp-link per partij + filter per soort
  var WM_ORDER = ['Kuilgras', 'Hooi', 'Stro', 'Maïs', 'Strooisel', 'Bijproduct', 'Beton', 'Overig'];
  function initWalmarkt() {
    document.querySelectorAll('a[data-vdw-wa]').forEach(function (a) {
      var n = (a.getAttribute('data-vdw-wa') || '').trim();
      var msg = 'Hoi, ik heb interesse in de partij "' + n + '" op de Walmarkt. Is deze nog beschikbaar?';
      a.setAttribute('href', 'https://wa.me/31683775050?text=' + encodeURIComponent(msg));
    });
    var bar = document.querySelector('[data-vdw-wm-filter]');
    if (!bar || bar.getAttribute('data-ready')) return;
    bar.setAttribute('data-ready', '1');
    var items = [].slice.call(document.querySelectorAll('[data-wm-soort]'));
    var counts = {};
    items.forEach(function (it) { var s = (it.getAttribute('data-wm-soort') || '').trim(); if (s) counts[s] = (counts[s] || 0) + 1; });
    var soorten = Object.keys(counts).sort(function (a, b) {
      var ia = WM_ORDER.indexOf(a), ib = WM_ORDER.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });
    if (items.length < 2 || soorten.length < 2) { bar.hidden = true; return; }
    var active = '';
    function chip(label, val, n) {
      return '<button type="button" class="filter__chip" data-wm-val="' + esc(val) + '"><span>' + esc(label) + '</span><span class="filter__count">' + n + '</span></button>';
    }
    bar.innerHTML = chip('Alles', '', items.length) + soorten.map(function (s) { return chip(s, s, counts[s]); }).join('');
    function apply() {
      items.forEach(function (it) { it.hidden = !!active && (it.getAttribute('data-wm-soort') || '').trim() !== active; });
      bar.querySelectorAll('[data-wm-val]').forEach(function (b) {
        var on = b.getAttribute('data-wm-val') === active;
        b.classList.toggle('is--active', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    }
    bar.addEventListener('click', function (e) {
      var b = e.target.closest('[data-wm-val]'); if (!b) return;
      active = b.getAttribute('data-wm-val');
      apply();
    });
    var p = new URLSearchParams(location.search).get('soort');
    if (p && counts[p]) active = p;
    apply();
  }

  function initAll() {
    document.querySelectorAll('[data-vdw-filter-root]').forEach(initProductFilter);
    initSpecTables();
    initItemLinks();
    initWalmarkt();
    prefillContact();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initAll);
  else initAll();

  // Barba (paginatransities): opnieuw initialiseren na elke paginawissel
  function hookBarba() {
    if (window.barba && window.barba.hooks && !hookBarba.done) {
      hookBarba.done = true;
      window.barba.hooks.afterEnter(function () { setTimeout(initAll, 0); });
    }
  }
  hookBarba();
  window.addEventListener('load', hookBarba);
})();
