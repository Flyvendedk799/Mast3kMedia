/* ─────────────────────────────────────────────────────────────
   work.js — Multi-view portfolio explorer for arbejde.html
   Supports admin-governed view modes (grid, showcase, table,
   timeline, stack, collections), spotlight banner, presets,
   quick-look drawer, side-by-side comparison, deep-link URLs,
   and ⌘K command palette.
   ───────────────────────────────────────────────────────────── */
(function () {
  'use strict';

  var ESC = function (s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  };

  var VIEW_DEFS = {
    grid: {
      label: 'Kort',
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>',
    },
    showcase: {
      label: 'Showcase',
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="M10 9l5 3-5 3V9z"/></svg>',
    },
    table: {
      label: 'Spec-indeks',
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18M3 12h18M3 18h18"/></svg>',
    },
    timeline: {
      label: 'Tidslinje',
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/></svg>',
    },
    stack: {
      label: 'Teknologi',
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m12 2 10 5-10 5L2 7l10-5z"/><path d="m2 12 10 5 10-5"/><path d="m2 17 10 5 10-5"/></svg>',
    },
    collections: {
      label: 'Samlinger',
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>',
    },
  };

  /* ── State ── */
  var projects = [];
  var collections = [];
  var experience = {
    enabled_views: ['grid', 'showcase', 'table', 'timeline', 'stack', 'collections'],
    default_view: 'grid',
    default_sort: 'manual',
    enable_compare: true,
    enable_quicklook: true,
    enable_command_palette: true,
    enable_industry_filter: true,
    enable_sort_control: true,
    spotlight_slug: '',
    spotlight_label: 'Fremhævet case',
    saved_presets: [],
  };

  var activeView = 'grid';
  var activeCat = 'all';
  var activeIndustry = '';
  var activeSort = 'manual';
  var activeChips = [];
  var activeCollection = '';
  var searchTerm = '';
  var compareSlugs = [];
  var quickSlug = '';
  var quickTab = 'overview';

  /* ── DOM refs ── */
  var grid, altViews, countEl, emptyEl, chipsEl, searchInput, searchWrap;
  var viewSwitcher, industrySelect, sortSelect, shareBtn, presetsEl;
  var spotlightEl, collectionsStripEl, activeBannerEl;
  var drawerBackdrop, compareTray, compareBackdrop, cmdBackdrop;

  function showToast(text) {
    var existing = document.querySelector('.work-toast');
    if (existing) existing.remove();
    var node = document.createElement('div');
    node.className = 'work-toast';
    node.textContent = text;
    document.body.appendChild(node);
    setTimeout(function () { node.remove(); }, 2600);
  }

  /* ── Hydrate bootstrap data or fetch fallback ── */
  function readBootstrap() {
    var script = document.getElementById('m3kPortfolioBootstrap');
    if (!script) return false;
    try {
      var data = JSON.parse(script.textContent || '{}');
      if (Array.isArray(data.projects)) projects = data.projects;
      if (Array.isArray(data.collections)) collections = data.collections;
      if (data.experience) experience = Object.assign({}, experience, data.experience);
      if (data.activeCollection) activeCollection = data.activeCollection;
      return true;
    } catch (e) {
      return false;
    }
  }

  function readUrlState() {
    var sp = new URLSearchParams(window.location.search);
    var v = sp.get('view');
    if (v && experience.enabled_views.indexOf(v) !== -1) activeView = v;
    else activeView = experience.default_view || experience.enabled_views[0] || 'grid';

    var c = sp.get('cat') || sp.get('category');
    if (c) activeCat = c.toLowerCase();

    var ind = sp.get('industry');
    if (ind) activeIndustry = ind;

    var srt = sp.get('sort');
    if (srt) activeSort = srt;
    else activeSort = experience.default_sort || 'manual';

    var q = sp.get('q') || sp.get('search');
    if (q) searchTerm = q.trim().toLowerCase();

    var tg = sp.get('tag') || sp.get('tags');
    if (tg) {
      activeChips = tg.split(',').map(function (t) { return t.trim().toLowerCase(); }).filter(Boolean);
    }

    var col = sp.get('collection');
    if (col) activeCollection = col;

    var cmp = sp.get('compare');
    if (cmp && experience.enable_compare !== false) {
      compareSlugs = cmp.split(',').map(function (s) { return s.trim(); }).filter(Boolean).slice(0, 4);
    }
  }

  function buildShareUrl() {
    var url = new URL(window.location.href);
    var sp = new URLSearchParams();
    if (activeView && activeView !== (experience.default_view || 'grid')) sp.set('view', activeView);
    if (activeCat && activeCat !== 'all') sp.set('cat', activeCat);
    if (activeIndustry) sp.set('industry', activeIndustry);
    if (activeSort && activeSort !== (experience.default_sort || 'manual')) sp.set('sort', activeSort);
    if (searchTerm) sp.set('q', searchTerm);
    if (activeChips.length) sp.set('tags', activeChips.join(','));
    if (activeCollection && window.location.pathname.indexOf('/arbejde/samling/') !== 0) {
      sp.set('collection', activeCollection);
    }
    if (compareSlugs.length >= 2) sp.set('compare', compareSlugs.join(','));
    var qs = sp.toString();
    url.search = qs ? '?' + qs : '';
    return url.toString();
  }

  function syncUrlQuiet() {
    try {
      var next = buildShareUrl();
      window.history.replaceState(null, '', next);
    } catch (e) {}
  }

  /* ── Matching & Sorting ── */
  function matchesProject(p) {
    if (activeCollection) {
      var col = collections.find(function (c) { return c.slug === activeCollection; });
      if (col && Array.isArray(col.project_slugs) && col.project_slugs.indexOf(p.slug) === -1) {
        return false;
      }
    }
    if (activeCat !== 'all') {
      var catLower = (p.category || '').toLowerCase();
      if (activeCat === 'web') {
        var webHit = ['software', 'e-commerce', 'marketing', 'design', 'web'].indexOf(catLower) !== -1 ||
          (p.tags || []).some(function (t) { return String(t).toLowerCase() === 'web'; });
        if (!webHit) return false;
      } else if (catLower.indexOf(activeCat) === -1) {
        return false;
      }
    }
    if (activeIndustry) {
      if ((p.industry || '').toLowerCase() !== activeIndustry.toLowerCase()) return false;
    }
    if (searchTerm) {
      var blob = [
        p.title, p.subtitle, p.description, p.long_description,
        p.client, p.category, p.industry, p.deliverables, p.services,
        (p.tags || []).join(' '), (p.tech_stack || []).join(' '),
      ].join(' ').toLowerCase();
      if (blob.indexOf(searchTerm) === -1) return false;
    }
    if (activeChips.length) {
      var pool = [].concat(p.tags || [], p.tech_stack || []).map(function (x) { return String(x).toLowerCase(); });
      var hit = activeChips.some(function (c) { return pool.indexOf(c) !== -1; });
      if (!hit) return false;
    }
    return true;
  }

  function filteredProjects() {
    var list = projects.filter(matchesProject);
    if (activeCollection && activeSort === 'manual') {
      var col = collections.find(function (c) { return c.slug === activeCollection; });
      if (col && Array.isArray(col.project_slugs)) {
        list.sort(function (a, b) {
          return col.project_slugs.indexOf(a.slug) - col.project_slugs.indexOf(b.slug);
        });
        return list;
      }
    }
    list.sort(function (a, b) {
      if (activeSort === 'year_desc') return (b.year || 0) - (a.year || 0) || (a.sort_order || 0) - (b.sort_order || 0);
      if (activeSort === 'year_asc') return (a.year || 0) - (b.year || 0) || (a.sort_order || 0) - (b.sort_order || 0);
      if (activeSort === 'title_asc') return String(a.title || '').localeCompare(String(b.title || ''), 'da');
      if (activeSort === 'updated_desc') return String(b.updated_at || '').localeCompare(String(a.updated_at || ''));
      return (a.sort_order || 0) - (b.sort_order || 0);
    });
    return list;
  }

  /* ── Spotlight & Collections Strip ── */
  function renderSpotlight() {
    if (!spotlightEl) return;
    var slug = experience.spotlight_slug;
    if (!slug || activeCollection || searchTerm || activeChips.length || activeCat !== 'all') {
      spotlightEl.hidden = true;
      return;
    }
    var p = projects.find(function (x) { return x.slug === slug; });
    if (!p) { spotlightEl.hidden = true; return; }

    var media = p.thumbnail_url
      ? '<img src="' + ESC(p.thumbnail_url) + '" alt="' + ESC(p.title) + '" loading="lazy" />'
      : '';
    var metric = (p.metrics && p.metrics[0])
      ? '<span class="tag" style="border-color:var(--lime);color:var(--lime)">' + ESC(p.metrics[0].value) + ' ' + ESC(p.metrics[0].label) + '</span>'
      : '';
    var quickBtn = experience.enable_quicklook !== false
      ? '<button type="button" class="btn btn-ghost" data-quick-open="' + ESC(p.slug) + '">Hurtigvisning</button>'
      : '';

    spotlightEl.hidden = false;
    spotlightEl.innerHTML =
      '<div class="ws-body">' +
        '<span class="ws-eyebrow">' + ESC(experience.spotlight_label || 'Fremhævet case') + ' · ' + ESC(p.category || '') + (p.year ? ' ' + ESC(p.year) : '') + '</span>' +
        '<h2 class="ws-title">' + ESC(p.title) + '</h2>' +
        '<p class="ws-desc">' + ESC(p.subtitle || p.description || '') + '</p>' +
        '<div style="display:flex;flex-wrap:wrap;gap:0.4rem">' + metric +
          (p.tech_stack || []).slice(0, 4).map(function (t) { return '<span class="tag">' + ESC(t) + '</span>'; }).join('') +
        '</div>' +
        '<div class="ws-actions">' +
          '<a href="/arbejde/' + ESC(p.slug) + '" class="btn btn-solid"><span class="btn-label">Læs fuld case →</span></a>' +
          quickBtn +
        '</div>' +
      '</div>' +
      (media ? '<div class="ws-media">' + media + '</div>' : '');
  }

  function renderCollectionsStrip() {
    if (!collectionsStripEl) return;
    var valid = (collections || []).filter(function (c) { return (c.project_count || (c.projects || []).length) > 0; });
    if (!valid.length || experience.enabled_views.indexOf('collections') === -1) {
      collectionsStripEl.hidden = true;
      return;
    }
    collectionsStripEl.hidden = false;
    collectionsStripEl.innerHTML =
      '<div class="wcs-head">' +
        '<span class="wcs-label">Kuraterede samlinger</span>' +
      '</div>' +
      '<div class="wcs-pills">' +
        valid.map(function (c) {
          var count = c.project_count != null ? c.project_count : (c.projects || []).length;
          var cls = activeCollection === c.slug ? 'wcs-pill active' : 'wcs-pill';
          return '<button type="button" class="' + cls + '" data-col-select="' + ESC(c.slug) + '">' +
            (c.badge ? '<span class="mono" style="font-size:0.65rem;opacity:0.75">' + ESC(c.badge) + ' ·</span>' : '') +
            '<span>' + ESC(c.title) + '</span>' +
            '<span class="wcs-pill-count">' + count + '</span>' +
          '</button>';
        }).join('') +
      '</div>';

    collectionsStripEl.querySelectorAll('[data-col-select]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var slug = btn.dataset.colSelect;
        activeCollection = (activeCollection === slug) ? '' : slug;
        if (activeView === 'collections' && activeCollection) activeView = 'grid';
        renderCollectionsStrip();
        renderActiveBanner();
        renderViewSwitcher();
        applyFilters();
      });
    });
  }

  function renderActiveBanner() {
    if (!activeBannerEl) return;
    if (!activeCollection) {
      activeBannerEl.hidden = true;
      activeBannerEl.innerHTML = '';
      return;
    }
    var col = collections.find(function (c) { return c.slug === activeCollection; });
    if (!col) { activeBannerEl.hidden = true; return; }
    activeBannerEl.hidden = false;
    activeBannerEl.innerHTML =
      '<div>' +
        '<div class="wab-title">Samling: ' + ESC(col.title) + '</div>' +
        (col.description || col.subtitle ? '<div class="wab-sub">' + ESC(col.description || col.subtitle) + '</div>' : '') +
      '</div>' +
      '<div style="display:flex;gap:0.6rem;align-items:center">' +
        '<a href="/arbejde/samling/' + ESC(col.slug) + '" class="work-util-btn mono" style="text-decoration:none">Direkte link</a>' +
        '<button type="button" class="work-util-btn mono" id="clearCollectionBtn">Vis alle cases ×</button>' +
      '</div>';
    var clr = document.getElementById('clearCollectionBtn');
    if (clr) clr.onclick = function () {
      activeCollection = '';
      if (window.location.pathname.indexOf('/arbejde/samling/') === 0) {
        window.location.href = '/arbejde.html';
        return;
      }
      renderCollectionsStrip();
      renderActiveBanner();
      applyFilters();
    };
  }

  function renderPresets() {
    if (!presetsEl) return;
    var presets = Array.isArray(experience.saved_presets) ? experience.saved_presets : [];
    if (!presets.length) { presetsEl.hidden = true; return; }
    presetsEl.hidden = false;
    presetsEl.innerHTML = '<span class="work-preset-label">Hurtigvalg:</span>' +
      presets.map(function (pr, idx) {
        return '<button type="button" class="work-preset-btn" data-preset-idx="' + idx + '">' + ESC(pr.label) + '</button>';
      }).join('');
    presetsEl.querySelectorAll('[data-preset-idx]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var pr = presets[Number(btn.dataset.presetIdx)];
        if (!pr) return;
        activeCat = pr.category ? pr.category.toLowerCase() : 'all';
        activeIndustry = pr.industry || '';
        searchTerm = pr.search ? pr.search.toLowerCase() : '';
        activeChips = Array.isArray(pr.tags) ? pr.tags.map(function (t) { return t.toLowerCase(); }) : [];
        if (pr.view && experience.enabled_views.indexOf(pr.view) !== -1) activeView = pr.view;
        if (pr.sort) activeSort = pr.sort;
        syncControlsToState();
        applyFilters();
      });
    });
  }

  function renderViewSwitcher() {
    if (!viewSwitcher) return;
    var views = (experience.enabled_views || ['grid']).filter(function (v) {
      if (v === 'collections' && !collections.length) return false;
      return Boolean(VIEW_DEFS[v]);
    });
    if (views.length <= 1) {
      viewSwitcher.innerHTML = '';
      return;
    }
    if (views.indexOf(activeView) === -1) activeView = views[0];
    viewSwitcher.innerHTML = views.map(function (v) {
      var def = VIEW_DEFS[v];
      var cls = v === activeView ? 'work-view-btn active' : 'work-view-btn';
      return '<button type="button" role="tab" aria-selected="' + (v === activeView) + '" class="' + cls + '" data-view-mode="' + v + '">' +
        def.icon + '<span>' + ESC(def.label) + '</span></button>';
    }).join('');
    viewSwitcher.querySelectorAll('[data-view-mode]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        activeView = btn.dataset.viewMode;
        renderViewSwitcher();
        applyFilters();
      });
    });
  }

  /* ── Decorate SSR Grid Cards with Quick-Look & Compare Buttons ── */
  function decorateGridCards() {
    if (!grid) return;
    var canQuick = experience.enable_quicklook !== false;
    var canCmp = experience.enable_compare !== false;
    if (!canQuick && !canCmp) return;

    grid.querySelectorAll('.wcard').forEach(function (card) {
      var slug = card.dataset.slug || (card.getAttribute('href') || '').replace('/arbejde/', '');
      if (!slug) return;
      card.dataset.slug = slug;
      var media = card.querySelector('.wcard-media');
      if (!media || media.querySelector('.wcard-quickbar')) return;

      var bar = document.createElement('div');
      bar.className = 'wcard-quickbar';
      var html = '';
      if (canQuick) {
        html += '<button type="button" class="wcard-qbtn" data-quick-open="' + ESC(slug) + '">Hurtigvisning</button>';
      }
      if (canCmp) {
        var on = compareSlugs.indexOf(slug) !== -1;
        html += '<button type="button" class="wcard-qbtn' + (on ? ' active' : '') + '" data-cmp-toggle="' + ESC(slug) + '">' +
          (on ? '✓ Valgt' : '+ Sammenlign') + '</button>';
      }
      bar.innerHTML = html;
      media.appendChild(bar);
    });
  }

  function updateCompareHighlights() {
    document.querySelectorAll('[data-cmp-toggle]').forEach(function (btn) {
      var slug = btn.dataset.cmpToggle;
      var on = compareSlugs.indexOf(slug) !== -1;
      btn.classList.toggle('active', on);
      btn.textContent = on ? '✓ Valgt' : '+ Sammenlign';
    });
    if (grid) {
      grid.querySelectorAll('.wcard').forEach(function (card) {
        card.classList.toggle('is-compared', compareSlugs.indexOf(card.dataset.slug) !== -1);
      });
    }
    renderCompareTray();
  }

  /* ── Alternate View Renderers ── */
  function actionButtonsHtml(slug) {
    var html = '';
    if (experience.enable_quicklook !== false) {
      html += '<button type="button" class="work-util-btn mono" data-quick-open="' + ESC(slug) + '">Hurtigvisning</button>';
    }
    if (experience.enable_compare !== false) {
      var on = compareSlugs.indexOf(slug) !== -1;
      html += '<button type="button" class="work-util-btn mono' + (on ? ' active' : '') + '" style="' + (on ? 'border-color:var(--lime);color:var(--lime)' : '') + '" data-cmp-toggle="' + ESC(slug) + '">' + (on ? '✓ Valgt' : '+ Sammenlign') + '</button>';
    }
    return html;
  }

  function renderShowcaseView(list) {
    return '<div class="w-showcase-list">' + list.map(function (p) {
      var imgs = [];
      if (p.thumbnail_url) imgs.push({ url: p.thumbnail_url, label: p.title });
      (p.media || []).forEach(function (m) {
        if (m && m.url && m.type !== 'video' && m.type !== 'embed' && !/\.(mp4|webm)(\?|$)/i.test(m.url)) {
          if (!imgs.some(function (x) { return x.url === m.url; })) {
            imgs.push({ url: m.url, label: m.caption || m.alt || p.title });
          }
        }
      });
      imgs = imgs.slice(0, 5);
      var mainImg = imgs[0] ? '<img class="wsc-main-img" src="' + ESC(imgs[0].url) + '" alt="' + ESC(imgs[0].label) + '" loading="lazy" />' : '';
      var thumbs = imgs.length > 1
        ? '<div class="wsc-thumbs">' + imgs.map(function (im, idx) {
            return '<button type="button" class="wsc-thumb-btn' + (idx === 0 ? ' active' : '') + '" data-src="' + ESC(im.url) + '" aria-label="Skift billede ' + (idx + 1) + '"><img src="' + ESC(im.url) + '" alt="" loading="lazy" /></button>';
          }).join('') + '</div>'
        : '';

      return '<article class="w-showcase-card">' +
        '<div class="wsc-stage">' + mainImg + thumbs + '</div>' +
        '<div class="wsc-body">' +
          '<div class="wsc-meta">' + ESC(p.category || 'Case') + (p.industry ? ' · ' + ESC(p.industry) : '') + (p.year ? ' · ' + ESC(p.year) : '') + '</div>' +
          '<h3 class="wsc-title"><a href="/arbejde/' + ESC(p.slug) + '">' + ESC(p.title) + '</a></h3>' +
          '<p class="muted">' + ESC(p.subtitle || p.description || '') + '</p>' +
          '<div class="wsc-facts">' +
            '<div><span>Kunde</span>' + ESC(p.client || 'Eget produkt') + '</div>' +
            '<div><span>Tidslinje</span>' + ESC(p.timeline || String(p.year || '—')) + '</div>' +
            '<div><span>Leverancer</span>' + ESC(p.deliverables || p.services || 'Software') + '</div>' +
            '<div><span>Nøgletal</span>' + (p.metrics && p.metrics[0] ? '<strong style="color:var(--lime)">' + ESC(p.metrics[0].value) + '</strong> ' + ESC(p.metrics[0].label) : 'Dokumenteret i case') + '</div>' +
          '</div>' +
          '<div class="wst-stack">' + (p.tech_stack || []).slice(0, 6).map(function (t) { return '<span>' + ESC(t) + '</span>'; }).join('') + '</div>' +
          '<div class="wsc-actions">' +
            '<a href="/arbejde/' + ESC(p.slug) + '" class="btn btn-solid"><span class="btn-label">Åbn case →</span></a>' +
            actionButtonsHtml(p.slug) +
          '</div>' +
        '</div>' +
      '</article>';
    }).join('') + '</div>';
  }

  function renderTableView(list) {
    var sortIcon = function (key) { return activeSort === key ? ' ↓' : ''; };
    return '<div class="w-spec-wrap"><table class="w-spec-table">' +
      '<thead><tr>' +
        '<th><button type="button" data-col-sort="year_desc" class="' + (activeSort.indexOf('year') === 0 ? 'sorted' : '') + '">År' + sortIcon('year_desc') + '</button></th>' +
        '<th><button type="button" data-col-sort="title_asc" class="' + (activeSort === 'title_asc' ? 'sorted' : '') + '">Projekt' + sortIcon('title_asc') + '</button></th>' +
        '<th>Kategori &amp; Branche</th>' +
        '<th>Tidslinje &amp; Leverancer</th>' +
        '<th>Tech Stack</th>' +
        '<th>Nøgletal</th>' +
        '<th>Handling</th>' +
      '</tr></thead><tbody>' +
      list.map(function (p) {
        var metric = p.metrics && p.metrics[0]
          ? '<strong style="color:var(--lime)">' + ESC(p.metrics[0].value) + '</strong> <span class="muted" style="font-size:0.8rem">' + ESC(p.metrics[0].label) + '</span>'
          : '<span class="muted">—</span>';
        return '<tr>' +
          '<td class="mono" style="color:var(--muted)">' + ESC(p.year || '') + '</td>' +
          '<td><a class="wst-title" href="/arbejde/' + ESC(p.slug) + '">' + ESC(p.title) + '</a>' +
            (p.subtitle ? '<div class="muted" style="font-size:0.8rem;margin-top:0.15rem">' + ESC(p.subtitle) + '</div>' : '') + '</td>' +
          '<td><span class="tag">' + ESC(p.category || '') + '</span>' +
            (p.industry ? '<div class="mono muted" style="font-size:0.7rem;margin-top:0.25rem">' + ESC(p.industry) + '</div>' : '') + '</td>' +
          '<td style="font-size:0.83rem">' + ESC(p.timeline || '') +
            (p.deliverables ? '<div class="muted" style="font-size:0.78rem">' + ESC(p.deliverables) + '</div>' : '') + '</td>' +
          '<td><div class="wst-stack">' + (p.tech_stack || []).slice(0, 4).map(function (t) { return '<span>' + ESC(t) + '</span>'; }).join('') + '</div></td>' +
          '<td>' + metric + '</td>' +
          '<td><div style="display:flex;gap:0.4rem;flex-wrap:wrap">' +
            '<a href="/arbejde/' + ESC(p.slug) + '" class="work-util-btn mono" style="text-decoration:none">Læs →</a>' +
            actionButtonsHtml(p.slug) +
          '</div></td>' +
        '</tr>';
      }).join('') +
      '</tbody></table></div>';
  }

  function renderTimelineView(list) {
    var byYear = {};
    list.forEach(function (p) {
      var y = p.year || 'Øvrige';
      if (!byYear[y]) byYear[y] = [];
      byYear[y].push(p);
    });
    var years = Object.keys(byYear).sort(function (a, b) { return Number(b) - Number(a); });
    var nav = '<div class="w-timeline-nav">' + years.map(function (y) {
      return '<a href="#arbejde-aar-' + ESC(y) + '" class="work-chip" style="text-decoration:none">' + ESC(y) + ' (' + byYear[y].length + ')</a>';
    }).join('') + '</div>';

    return nav + years.map(function (y) {
      var items = byYear[y];
      return '<div class="w-tl-year-group" id="arbejde-aar-' + ESC(y) + '">' +
        '<div class="w-tl-year-badge">' + ESC(y) + '<span class="w-tl-year-count">' + items.length + ' ' + (items.length === 1 ? 'projekt' : 'projekter') + '</span></div>' +
        '<div class="w-tl-cards">' +
          items.map(function (p) {
            return '<article class="w-tl-card">' +
              '<div style="display:flex;justify-content:space-between;gap:0.5rem;align-items:center">' +
                '<span class="mono" style="font-size:0.7rem;color:var(--lime)">' + ESC(p.category || '') + (p.timeline ? ' · ' + ESC(p.timeline) : '') + '</span>' +
                (p.industry ? '<span class="mono muted" style="font-size:0.68rem">' + ESC(p.industry) + '</span>' : '') +
              '</div>' +
              '<h3 class="wcard-title"><a href="/arbejde/' + ESC(p.slug) + '" style="color:inherit;text-decoration:none">' + ESC(p.title) + '</a></h3>' +
              '<p class="muted" style="font-size:0.88rem">' + ESC(p.description || '') + '</p>' +
              (p.deliverables ? '<div class="mono muted" style="font-size:0.72rem">Leverancer: ' + ESC(p.deliverables) + '</div>' : '') +
              '<div style="display:flex;gap:0.45rem;flex-wrap:wrap;margin-top:auto;padding-top:0.5rem">' +
                '<a href="/arbejde/' + ESC(p.slug) + '" class="work-util-btn mono" style="text-decoration:none">Åbn case →</a>' +
                actionButtonsHtml(p.slug) +
              '</div>' +
            '</article>';
          }).join('') +
        '</div>' +
      '</div>';
    }).join('');
  }

  function renderStackView(list) {
    var map = {};
    var maxCount = 1;
    list.forEach(function (p) {
      (p.tech_stack || []).forEach(function (t) {
        var name = String(t || '').trim();
        if (!name) return;
        var k = name.toLowerCase();
        if (!map[k]) map[k] = { name: name, count: 0, projects: [], categories: {} };
        map[k].count++;
        if (map[k].count > maxCount) maxCount = map[k].count;
        if (p.category) map[k].categories[p.category] = true;
        map[k].projects.push(p);
      });
    });
    var entries = Object.keys(map).map(function (k) { return map[k]; })
      .sort(function (a, b) { return b.count - a.count || a.name.localeCompare(b.name); });

    if (!entries.length) {
      return '<div class="work-empty show"><div class="we-title">Ingen teknologier registreret på de valgte cases</div></div>';
    }
    return '<div class="w-stack-grid">' + entries.map(function (e) {
      var pct = Math.max(12, Math.round((e.count / maxCount) * 100));
      var cats = Object.keys(e.categories).join(' · ');
      return '<div class="w-stack-card">' +
        '<div class="w-stack-head">' +
          '<div><div class="w-stack-name">' + ESC(e.name) + '</div>' +
            (cats ? '<div class="mono muted" style="font-size:0.66rem;margin-top:0.15rem">' + ESC(cats) + '</div>' : '') +
          '</div>' +
          '<button type="button" class="work-util-btn mono" data-stack-filter="' + ESC(e.name.toLowerCase()) + '">' +
            e.count + ' ' + (e.count === 1 ? 'case' : 'cases') + ' →</button>' +
        '</div>' +
        '<div class="w-stack-bar"><span style="width:' + pct + '%"></span></div>' +
        '<div class="w-stack-projects">' +
          e.projects.map(function (p) {
            return '<a class="w-stack-proj" href="/arbejde/' + ESC(p.slug) + '">' + ESC(p.title) + ' <span class="mono muted" style="font-size:0.68rem">' + ESC(p.year || '') + '</span></a>';
          }).join('') +
        '</div>' +
      '</div>';
    }).join('') + '</div>';
  }

  function renderCollectionsView() {
    if (!collections.length) {
      return '<div class="work-empty show"><div class="we-title">Ingen kuraterede samlinger endnu</div></div>';
    }
    return '<div class="w-collections-grid">' + collections.map(function (c) {
      var projs = c.projects || [];
      return '<article class="w-col-card">' +
        '<div style="display:flex;justify-content:space-between;align-items:center">' +
          '<span class="mono" style="font-size:0.7rem;color:var(--lime);text-transform:uppercase;letter-spacing:0.1em">' + ESC(c.badge || 'Samling') + '</span>' +
          '<span class="mono muted" style="font-size:0.72rem">' + projs.length + ' ' + (projs.length === 1 ? 'case' : 'cases') + '</span>' +
        '</div>' +
        '<h3 class="ws-title" style="font-size:1.45rem">' + ESC(c.title) + '</h3>' +
        (c.subtitle ? '<div style="font-weight:500;color:var(--paper)">' + ESC(c.subtitle) + '</div>' : '') +
        (c.description ? '<p class="muted" style="font-size:0.92rem">' + ESC(c.description) + '</p>' : '') +
        '<div class="w-stack-projects">' +
          projs.map(function (p) {
            return '<a class="w-stack-proj" href="/arbejde/' + ESC(p.slug) + '">' + ESC(p.title) + '</a>';
          }).join('') +
        '</div>' +
        '<div style="display:flex;gap:0.6rem;margin-top:auto;padding-top:0.6rem">' +
          '<button type="button" class="btn btn-solid" data-col-open="' + ESC(c.slug) + '"><span class="btn-label">Udforsk samling</span></button>' +
          '<a href="/arbejde/samling/' + ESC(c.slug) + '" class="work-util-btn mono" style="text-decoration:none">Åbn side →</a>' +
        '</div>' +
      '</article>';
    }).join('') + '</div>';
  }

  /* ── Apply Filters & Active View ── */
  function applyFilters() {
    if (!grid) return;
    renderSpotlight();

    // If projects wasn't bootstrapped (e.g. minimal HTML), fallback to DOM card filtering
    if (!projects.length) {
      var cards = grid.querySelectorAll('.wcard');
      var domShown = 0;
      cards.forEach(function (card) {
        var ok = true;
        if (activeCat !== 'all' && (card.dataset.cat || '').toLowerCase().indexOf(activeCat) === -1) ok = false;
        if (ok && searchTerm) {
          var blob = ((card.textContent || '') + ' ' + (card.dataset.tags || '')).toLowerCase();
          if (blob.indexOf(searchTerm) === -1) ok = false;
        }
        if (ok && activeChips.length) {
          var ct = (card.dataset.tags || '').toLowerCase().split(',');
          if (!activeChips.some(function (c) { return ct.indexOf(c) !== -1; })) ok = false;
        }
        card.classList.toggle('hide', !ok);
        if (ok) domShown++;
      });
      if (countEl) countEl.innerHTML = '<b>' + domShown + '</b> ' + (domShown === 1 ? 'projekt' : 'projekter');
      if (emptyEl) emptyEl.classList.toggle('show', domShown === 0 && cards.length > 0);
      grid.style.display = domShown === 0 ? 'none' : '';
      return;
    }

    var matched = filteredProjects();
    var shown = activeView === 'collections' ? collections.length : matched.length;

    if (countEl) {
      countEl.innerHTML = activeView === 'collections'
        ? '<b>' + collections.length + '</b> ' + (collections.length === 1 ? 'samling' : 'samlinger')
        : '<b>' + matched.length + '</b> ' + (matched.length === 1 ? 'projekt' : 'projekter');
    }

    if (activeView === 'grid') {
      if (altViews) { altViews.hidden = true; altViews.innerHTML = ''; }
      var matchedSet = {};
      var orderIndex = {};
      matched.forEach(function (p, i) { matchedSet[p.slug] = true; orderIndex[p.slug] = i; });
      var cardNodes = Array.prototype.slice.call(grid.querySelectorAll('.wcard'));
      cardNodes.forEach(function (card) {
        var slug = card.dataset.slug || (card.getAttribute('href') || '').replace('/arbejde/', '');
        var show = Boolean(matchedSet[slug]);
        card.classList.toggle('hide', !show);
      });
      cardNodes.sort(function (a, b) {
        var ia = orderIndex[a.dataset.slug] != null ? orderIndex[a.dataset.slug] : 9999;
        var ib = orderIndex[b.dataset.slug] != null ? orderIndex[b.dataset.slug] : 9999;
        return ia - ib;
      }).forEach(function (card) { grid.appendChild(card); });

      if (emptyEl) emptyEl.classList.toggle('show', matched.length === 0 && projects.length > 0);
      grid.style.display = matched.length === 0 ? 'none' : '';
    } else {
      grid.style.display = 'none';
      if (matched.length === 0 && activeView !== 'collections') {
        if (altViews) { altViews.hidden = true; altViews.innerHTML = ''; }
        if (emptyEl) emptyEl.classList.toggle('show', projects.length > 0);
      } else {
        if (emptyEl) emptyEl.classList.remove('show');
        if (altViews) {
          altViews.hidden = false;
          if (activeView === 'showcase') altViews.innerHTML = renderShowcaseView(matched);
          else if (activeView === 'table') altViews.innerHTML = renderTableView(matched);
          else if (activeView === 'timeline') altViews.innerHTML = renderTimelineView(matched);
          else if (activeView === 'stack') altViews.innerHTML = renderStackView(matched);
          else if (activeView === 'collections') altViews.innerHTML = renderCollectionsView();
          wireAltViewInteractions();
        }
      }
    }

    updateCompareHighlights();
    syncUrlQuiet();
    if (window.ScrollTrigger) ScrollTrigger.refresh();
  }

  function wireAltViewInteractions() {
    if (!altViews) return;
    altViews.querySelectorAll('.wsc-thumb-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var card = btn.closest('.w-showcase-card');
        var img = card && card.querySelector('.wsc-main-img');
        if (img && btn.dataset.src) img.src = btn.dataset.src;
        card.querySelectorAll('.wsc-thumb-btn').forEach(function (b) { b.classList.remove('active'); });
        btn.classList.add('active');
      });
    });
    altViews.querySelectorAll('[data-col-sort]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var target = btn.dataset.colSort;
        if (target === 'year_desc' && activeSort === 'year_desc') activeSort = 'year_asc';
        else activeSort = target;
        if (sortSelect) sortSelect.value = activeSort;
        applyFilters();
      });
    });
    altViews.querySelectorAll('[data-stack-filter]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var tag = btn.dataset.stackFilter;
        if (activeChips.indexOf(tag) === -1) activeChips.push(tag);
        activeView = 'grid';
        syncControlsToState();
        renderViewSwitcher();
        applyFilters();
      });
    });
    altViews.querySelectorAll('[data-col-open]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        activeCollection = btn.dataset.colOpen;
        activeView = 'grid';
        renderCollectionsStrip();
        renderActiveBanner();
        renderViewSwitcher();
        applyFilters();
      });
    });
  }

  /* ── Quick-Look Slide-Over Drawer ── */
  function openQuickLook(slug) {
    if (experience.enable_quicklook === false) return;
    var p = projects.find(function (x) { return x.slug === slug; });
    if (!p) return;
    quickSlug = slug;
    quickTab = 'overview';
    if (!drawerBackdrop) {
      drawerBackdrop = document.createElement('div');
      drawerBackdrop.className = 'work-drawer-backdrop';
      drawerBackdrop.addEventListener('click', function (e) {
        if (e.target === drawerBackdrop) closeQuickLook();
      });
      document.body.appendChild(drawerBackdrop);
    }
    drawerBackdrop.hidden = false;
    renderQuickLookContent();
  }

  function closeQuickLook() {
    quickSlug = '';
    if (drawerBackdrop) drawerBackdrop.hidden = true;
  }

  function renderQuickLookContent() {
    if (!drawerBackdrop || !quickSlug) return;
    var list = filteredProjects();
    if (!list.length) list = projects;
    var idx = list.findIndex(function (x) { return x.slug === quickSlug; });
    var p = idx !== -1 ? list[idx] : projects.find(function (x) { return x.slug === quickSlug; });
    if (!p) return;

    var prevSlug = list.length > 1 ? list[(idx - 1 + list.length) % list.length].slug : '';
    var nextSlug = list.length > 1 ? list[(idx + 1) % list.length].slug : '';

    var tabBody = '';
    if (quickTab === 'overview') {
      tabBody =
        '<p style="color:var(--paper);font-size:1rem;line-height:1.65">' + ESC(p.long_description || p.description || '') + '</p>' +
        '<div class="wsc-facts" style="margin-top:1rem">' +
          '<div><span>Kunde</span>' + ESC(p.client || 'Eget produkt') + '</div>' +
          '<div><span>Branche</span>' + ESC(p.industry || p.category || '—') + '</div>' +
          '<div><span>Rolle</span>' + ESC(p.role_scope || 'Udvikling & Design') + '</div>' +
          '<div><span>Tidslinje</span>' + ESC(p.timeline || String(p.year || '—')) + '</div>' +
          '<div style="grid-column:1 / -1"><span>Leverancer</span>' + ESC(p.deliverables || p.services || '—') + '</div>' +
        '</div>';
    } else if (quickTab === 'challenge') {
      tabBody =
        (p.challenge ? '<div style="margin-bottom:1.1rem"><span class="eyebrow">Udfordringen</span><p class="muted" style="margin-top:0.4rem">' + ESC(p.challenge) + '</p></div>' : '') +
        (p.approach ? '<div><span class="eyebrow">Tilgangen</span><p class="muted" style="margin-top:0.4rem">' + ESC(p.approach) + '</p></div>' : '') +
        (!p.challenge && !p.approach ? '<p class="muted">Læs den fulde gennemgang på case-siden.</p>' : '');
    } else {
      tabBody =
        (p.results ? '<div style="margin-bottom:1.1rem"><span class="eyebrow">Resultater</span><p class="muted" style="margin-top:0.4rem">' + ESC(p.results) + '</p></div>' : '') +
        '<div><span class="eyebrow">Tech Stack</span><div class="wst-stack" style="margin-top:0.55rem">' +
          (p.tech_stack || []).map(function (t) { return '<span>' + ESC(t) + '</span>'; }).join('') +
        '</div></div>';
    }

    var metricsHtml = (p.metrics && p.metrics.length)
      ? '<div class="wd-metrics">' + p.metrics.map(function (m) {
          return '<div class="wd-metric"><div class="wd-metric-v">' + ESC(m.value) + '</div><div class="wd-metric-l">' + ESC(m.label) + '</div></div>';
        }).join('') + '</div>'
      : '';

    drawerBackdrop.innerHTML =
      '<aside class="work-drawer" role="dialog" aria-modal="true" aria-label="Hurtigvisning af ' + ESC(p.title) + '">' +
        '<div class="wd-top">' +
          '<span class="mono" style="font-size:0.72rem;color:var(--lime)">' + ESC(p.category || '') + ' · ' + ESC(p.year || '') + '</span>' +
          '<div style="display:flex;gap:0.4rem">' +
            (prevSlug ? '<button type="button" class="work-util-btn mono" data-ql-nav="' + ESC(prevSlug) + '" title="Forrige case">←</button>' : '') +
            (nextSlug ? '<button type="button" class="work-util-btn mono" data-ql-nav="' + ESC(nextSlug) + '" title="Næste case">→</button>' : '') +
            '<button type="button" class="work-util-btn mono" id="qlCloseBtn">Luk ✕</button>' +
          '</div>' +
        '</div>' +
        '<div>' +
          '<h2 class="ws-title" style="font-size:1.75rem">' + ESC(p.title) + '</h2>' +
          (p.subtitle ? '<p class="muted" style="margin-top:0.3rem">' + ESC(p.subtitle) + '</p>' : '') +
        '</div>' +
        (p.thumbnail_url ? '<div class="wd-hero"><img src="' + ESC(p.thumbnail_url) + '" alt="' + ESC(p.title) + '" /></div>' : '') +
        metricsHtml +
        '<div class="wd-tabs">' +
          '<button type="button" class="wd-tab' + (quickTab === 'overview' ? ' active' : '') + '" data-ql-tab="overview">Overblik</button>' +
          '<button type="button" class="wd-tab' + (quickTab === 'challenge' ? ' active' : '') + '" data-ql-tab="challenge">Udfordring &amp; Løsning</button>' +
          '<button type="button" class="wd-tab' + (quickTab === 'results' ? ' active' : '') + '" data-ql-tab="results">Resultater &amp; Stack</button>' +
        '</div>' +
        '<div>' + tabBody + '</div>' +
        '<div style="margin-top:auto;padding-top:1rem;border-top:1px solid var(--line);display:flex;gap:0.7rem;flex-wrap:wrap">' +
          '<a href="/arbejde/' + ESC(p.slug) + '" class="btn btn-solid"><span class="btn-label">Åbn fuld case →</span></a>' +
          (p.case_url ? '<a href="' + ESC(p.case_url) + '" target="_blank" rel="noopener" class="work-util-btn mono" style="text-decoration:none">Besøg live site ↗</a>' : '') +
        '</div>' +
      '</aside>';

    document.getElementById('qlCloseBtn').onclick = closeQuickLook;
    drawerBackdrop.querySelectorAll('[data-ql-nav]').forEach(function (b) {
      b.onclick = function () { quickSlug = b.dataset.qlNav; renderQuickLookContent(); };
    });
    drawerBackdrop.querySelectorAll('[data-ql-tab]').forEach(function (b) {
      b.onclick = function () { quickTab = b.dataset.qlTab; renderQuickLookContent(); };
    });
  }

  /* ── Side-by-Side Comparison Tray & Modal ── */
  function toggleCompare(slug) {
    if (experience.enable_compare === false) return;
    var i = compareSlugs.indexOf(slug);
    if (i !== -1) compareSlugs.splice(i, 1);
    else {
      if (compareSlugs.length >= 4) {
        showToast('Du kan sammenligne op til 4 cases ad gangen');
        return;
      }
      compareSlugs.push(slug);
    }
    updateCompareHighlights();
    syncUrlQuiet();
  }

  function renderCompareTray() {
    if (experience.enable_compare === false) return;
    if (!compareTray) {
      compareTray = document.createElement('div');
      compareTray.className = 'work-compare-tray';
      compareTray.hidden = true;
      document.body.appendChild(compareTray);
    }
    if (!compareSlugs.length) {
      compareTray.hidden = true;
      return;
    }
    compareTray.hidden = false;
    var names = compareSlugs.map(function (s) {
      var p = projects.find(function (x) { return x.slug === s; });
      return p ? p.title : s;
    });
    compareTray.innerHTML =
      '<span class="mono" style="font-size:0.73rem;color:var(--paper)"><strong style="color:var(--lime)">' + compareSlugs.length + '</strong> valgt: ' + ESC(names.join(', ')) + '</span>' +
      '<button type="button" class="btn btn-solid" id="openCompareModalBtn"' + (compareSlugs.length < 2 ? ' disabled style="opacity:0.5"' : '') + '><span class="btn-label">Sammenlign cases</span></button>' +
      '<button type="button" class="work-util-btn mono" id="clearCompareBtn">Ryd</button>';

    document.getElementById('clearCompareBtn').onclick = function () {
      compareSlugs = [];
      updateCompareHighlights();
      syncUrlQuiet();
    };
    var openBtn = document.getElementById('openCompareModalBtn');
    if (openBtn) openBtn.onclick = openCompareModal;
  }

  function openCompareModal() {
    if (compareSlugs.length < 2) return;
    var selected = compareSlugs.map(function (s) {
      return projects.find(function (x) { return x.slug === s; });
    }).filter(Boolean);
    if (selected.length < 2) return;

    // Shared tech detection
    var techCounts = {};
    selected.forEach(function (p) {
      (p.tech_stack || []).forEach(function (t) {
        techCounts[t] = (techCounts[t] || 0) + 1;
      });
    });

    if (!compareBackdrop) {
      compareBackdrop = document.createElement('div');
      compareBackdrop.className = 'work-modal-backdrop';
      compareBackdrop.addEventListener('click', function (e) {
        if (e.target === compareBackdrop) compareBackdrop.hidden = true;
      });
      document.body.appendChild(compareBackdrop);
    }
    compareBackdrop.hidden = false;

    var rows = [
      { label: 'Kategori', fn: function (p) { return ESC(p.category || '—'); } },
      { label: 'Branche', fn: function (p) { return ESC(p.industry || '—'); } },
      { label: 'År & Tidslinje', fn: function (p) { return ESC((p.year || '') + (p.timeline ? ' · ' + p.timeline : '')); } },
      { label: 'Kunde & Rolle', fn: function (p) { return ESC((p.client || 'Eget produkt') + (p.role_scope ? ' (' + p.role_scope + ')' : '')); } },
      { label: 'Leverancer', fn: function (p) { return ESC(p.deliverables || p.services || '—'); } },
      {
        label: 'Nøgletal',
        fn: function (p) {
          if (!p.metrics || !p.metrics.length) return '<span class="muted">—</span>';
          return p.metrics.map(function (m) {
            return '<div><strong style="color:var(--lime)">' + ESC(m.value) + '</strong> ' + ESC(m.label) + '</div>';
          }).join('');
        },
      },
      {
        label: 'Tech Stack (fælles fremhævet)',
        fn: function (p) {
          return '<div class="wst-stack">' + (p.tech_stack || []).map(function (t) {
            var shared = techCounts[t] === selected.length;
            return '<span class="' + (shared ? 'wcm-shared-chip' : '') + '">' + ESC(t) + '</span>';
          }).join('') + '</div>';
        },
      },
      { label: 'Kort beskrivelse', fn: function (p) { return '<span class="muted">' + ESC(p.description || '') + '</span>'; } },
      {
        label: 'Links',
        fn: function (p) {
          return '<a href="/arbejde/' + ESC(p.slug) + '" class="ulink">Læs case →</a>' +
            (p.case_url ? ' · <a href="' + ESC(p.case_url) + '" target="_blank" rel="noopener" class="ulink">Live ↗</a>' : '');
        },
      },
    ];

    compareBackdrop.innerHTML =
      '<div class="work-compare-modal" role="dialog" aria-modal="true" aria-label="Sammenligning af cases">' +
        '<div style="display:flex;justify-content:space-between;align-items:center;gap:1rem;flex-wrap:wrap">' +
          '<div><span class="eyebrow">Side om side</span><h2 class="ws-title" style="font-size:1.5rem">Case-sammenligning</h2></div>' +
          '<div style="display:flex;gap:0.5rem">' +
            '<button type="button" class="work-util-btn mono" id="copyCompareLinkBtn">Kopiér sammenligningslink</button>' +
            '<button type="button" class="work-util-btn mono" id="closeCompareModalBtn">Luk ✕</button>' +
          '</div>' +
        '</div>' +
        '<div style="overflow-x:auto"><table class="wcm-table">' +
          '<thead><tr><th>Parameter</th>' +
            selected.map(function (p) {
              return '<td><strong style="font-family:var(--font-display);font-size:1.1rem;color:var(--paper)">' + ESC(p.title) + '</strong></td>';
            }).join('') +
          '</tr></thead>' +
          '<tbody>' +
            rows.map(function (r) {
              return '<tr><th>' + r.label + '</th>' + selected.map(function (p) { return '<td>' + r.fn(p) + '</td>'; }).join('') + '</tr>';
            }).join('') +
          '</tbody>' +
        '</table></div>' +
      '</div>';

    document.getElementById('closeCompareModalBtn').onclick = function () { compareBackdrop.hidden = true; };
    document.getElementById('copyCompareLinkBtn').onclick = function () {
      navigator.clipboard && navigator.clipboard.writeText(buildShareUrl());
      showToast('Sammenligningslink kopieret');
    };
  }

  /* ── Command Palette (⌘K) ── */
  function openCommandPalette() {
    if (experience.enable_command_palette === false) return;
    if (!cmdBackdrop) {
      cmdBackdrop = document.createElement('div');
      cmdBackdrop.className = 'work-modal-backdrop';
      cmdBackdrop.addEventListener('click', function (e) {
        if (e.target === cmdBackdrop) cmdBackdrop.hidden = true;
      });
      document.body.appendChild(cmdBackdrop);
    }
    cmdBackdrop.hidden = false;
    cmdBackdrop.innerHTML =
      '<div class="work-cmd-box" role="dialog" aria-modal="true" aria-label="Hurtigkommandoer">' +
        '<input type="search" class="work-cmd-input" id="workCmdInput" placeholder="Gå til case, skift visning eller vælg samling…" autocomplete="off" />' +
        '<div class="work-cmd-list" id="workCmdList"></div>' +
      '</div>';

    var inp = document.getElementById('workCmdInput');
    var listEl = document.getElementById('workCmdList');
    var cursor = 0;
    var currentActions = [];

    function buildActions(q) {
      var term = (q || '').trim().toLowerCase();
      var out = [];
      (experience.enabled_views || []).forEach(function (v) {
        if (!VIEW_DEFS[v]) return;
        var label = 'Skift visning: ' + VIEW_DEFS[v].label;
        if (!term || label.toLowerCase().indexOf(term) !== -1 || v.indexOf(term) !== -1) {
          out.push({ label: label, kind: 'Visning', run: function () { activeView = v; renderViewSwitcher(); applyFilters(); } });
        }
      });
      collections.forEach(function (c) {
        if (!term || c.title.toLowerCase().indexOf(term) !== -1) {
          out.push({ label: 'Samling: ' + c.title, kind: 'Samling', run: function () { activeCollection = c.slug; activeView = 'grid'; renderCollectionsStrip(); renderActiveBanner(); renderViewSwitcher(); applyFilters(); } });
        }
      });
      projects.forEach(function (p) {
        var hay = (p.title + ' ' + p.category + ' ' + (p.tech_stack || []).join(' ')).toLowerCase();
        if (!term || hay.indexOf(term) !== -1) {
          out.push({ label: p.title + ' (' + (p.category || '') + ' · ' + (p.year || '') + ')', kind: 'Åbn case', run: function () { window.location.href = '/arbejde/' + p.slug; } });
          if (experience.enable_quicklook !== false) {
            out.push({ label: p.title + ' · Hurtigvisning', kind: 'Smugkig', run: function () { openQuickLook(p.slug); } });
          }
        }
      });
      return out.slice(0, 24);
    }

    function paint() {
      currentActions = buildActions(inp.value);
      if (cursor >= currentActions.length) cursor = 0;
      if (!currentActions.length) {
        listEl.innerHTML = '<div class="muted" style="padding:1rem;text-align:center;font-size:0.88rem">Ingen match</div>';
        return;
      }
      listEl.innerHTML = currentActions.map(function (a, i) {
        return '<button type="button" class="work-cmd-item' + (i === cursor ? ' active' : '') + '" data-cmd-idx="' + i + '">' +
          '<span>' + ESC(a.label) + '</span><span class="work-cmd-kind">' + ESC(a.kind) + '</span></button>';
      }).join('');
      listEl.querySelectorAll('[data-cmd-idx]').forEach(function (b) {
        b.onclick = function () {
          var act = currentActions[Number(b.dataset.cmdIdx)];
          cmdBackdrop.hidden = true;
          if (act) act.run();
        };
      });
    }

    inp.addEventListener('input', function () { cursor = 0; paint(); });
    inp.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); cursor = (cursor + 1) % Math.max(1, currentActions.length); paint(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); cursor = (cursor - 1 + Math.max(1, currentActions.length)) % Math.max(1, currentActions.length); paint(); }
      else if (e.key === 'Enter' && currentActions[cursor]) { e.preventDefault(); var act = currentActions[cursor]; cmdBackdrop.hidden = true; act.run(); }
      else if (e.key === 'Escape') { cmdBackdrop.hidden = true; }
    });
    paint();
    inp.focus();
  }

  /* ── Controls Wiring ── */
  function syncControlsToState() {
    if (searchInput) {
      searchInput.value = searchTerm;
      if (searchWrap) searchWrap.classList.toggle('has-value', searchTerm.length > 0);
    }
    document.querySelectorAll('.filter').forEach(function (b) {
      b.classList.toggle('active', (b.dataset.filter || '') === activeCat);
    });
    if (industrySelect) industrySelect.value = activeIndustry;
    if (sortSelect) sortSelect.value = activeSort;
    if (chipsEl) {
      chipsEl.querySelectorAll('.work-chip:not(.work-chip-toggle)').forEach(function (c) {
        c.classList.toggle('active', activeChips.indexOf(c.dataset.tag) !== -1);
      });
    }
  }

  function initFilters() {
    document.querySelectorAll('.filter').forEach(function (btn) {
      btn.addEventListener('click', function () {
        document.querySelectorAll('.filter').forEach(function (b) { b.classList.remove('active'); });
        btn.classList.add('active');
        activeCat = btn.dataset.filter || 'all';
        applyFilters();
      });
    });
  }

  function renderChips(tags) {
    if (!chipsEl) return;
    var seen = {};
    var list = [];
    (tags || []).forEach(function (t) {
      var key = String(t).trim();
      if (!key) return;
      var lk = key.toLowerCase();
      if (seen[lk]) return;
      seen[lk] = true;
      list.push(key);
    });
    list.sort(function (a, b) { return a.toLowerCase().localeCompare(b.toLowerCase()); });
    var VISIBLE = 8;
    var chipHtml = list.map(function (t, i) {
      var lk = t.toLowerCase();
      var isAct = activeChips.indexOf(lk) !== -1;
      var hidden = (i >= VISIBLE && !isAct) ? ' style="display:none" data-extra-chip' : '';
      return '<button type="button" class="work-chip' + (isAct ? ' active' : '') + '"' + hidden + ' data-tag="' + ESC(lk) + '">' + ESC(t) + '</button>';
    }).join('');
    if (list.length > VISIBLE) {
      chipHtml += '<button type="button" class="work-chip work-chip-toggle">Flere filtre ▾</button>';
    }
    chipsEl.innerHTML = chipHtml;
    var toggle = chipsEl.querySelector('.work-chip-toggle');
    if (toggle) {
      var expanded = false;
      toggle.addEventListener('click', function () {
        expanded = !expanded;
        chipsEl.querySelectorAll('[data-extra-chip]').forEach(function (c) {
          c.style.display = expanded ? '' : 'none';
        });
        toggle.textContent = expanded ? 'Færre filtre ▴' : 'Flere filtre ▾';
      });
    }
    chipsEl.querySelectorAll('.work-chip:not(.work-chip-toggle)').forEach(function (chip) {
      chip.addEventListener('click', function () {
        var tag = chip.dataset.tag;
        var i = activeChips.indexOf(tag);
        if (i === -1) { activeChips.push(tag); chip.classList.add('active'); }
        else { activeChips.splice(i, 1); chip.classList.remove('active'); }
        applyFilters();
      });
    });
  }

  function renderIndustries(industries) {
    if (!industrySelect) return;
    if (experience.enable_industry_filter === false || !industries || !industries.length) {
      industrySelect.hidden = true;
      return;
    }
    industrySelect.hidden = false;
    industrySelect.innerHTML = '<option value="">Alle brancher</option>' +
      industries.map(function (ind) {
        return '<option value="' + ESC(ind) + '"' + (activeIndustry.toLowerCase() === ind.toLowerCase() ? ' selected' : '') + '>' + ESC(ind) + '</option>';
      }).join('');
    industrySelect.onchange = function () {
      activeIndustry = industrySelect.value;
      applyFilters();
    };
  }

  function initSearch() {
    if (!searchInput) return;
    var t = null;
    var trackTimer = null;
    var lastTracked = '';
    searchInput.addEventListener('input', function () {
      var raw = searchInput.value;
      if (searchWrap) searchWrap.classList.toggle('has-value', raw.length > 0);
      clearTimeout(t);
      t = setTimeout(function () {
        searchTerm = raw.trim().toLowerCase();
        applyFilters();
      }, 150);
      clearTimeout(trackTimer);
      trackTimer = setTimeout(function () {
        var term = raw.trim();
        if (term.length < 3 || term === lastTracked || !window.m3kTrack) return;
        lastTracked = term;
        m3kTrack('search', { search_term: term });
      }, 1000);
    });
  }

  function clearSearch() {
    searchTerm = '';
    if (searchInput) searchInput.value = '';
    if (searchWrap) searchWrap.classList.remove('has-value');
    applyFilters();
    if (searchInput) searchInput.focus();
  }

  function resetAll() {
    searchTerm = '';
    activeChips = [];
    activeCat = 'all';
    activeIndustry = '';
    activeCollection = '';
    activeSort = experience.default_sort || 'manual';
    syncControlsToState();
    renderCollectionsStrip();
    renderActiveBanner();
    applyFilters();
  }

  function wireGlobalEvents() {
    document.addEventListener('click', function (e) {
      var qBtn = e.target.closest('[data-quick-open]');
      if (qBtn) {
        e.preventDefault();
        e.stopPropagation();
        openQuickLook(qBtn.dataset.quickOpen);
        return;
      }
      var cBtn = e.target.closest('[data-cmp-toggle]');
      if (cBtn) {
        e.preventDefault();
        e.stopPropagation();
        toggleCompare(cBtn.dataset.cmpToggle);
      }
    });

    document.addEventListener('keydown', function (e) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        if (experience.enable_command_palette !== false) {
          e.preventDefault();
          openCommandPalette();
        }
      } else if (e.key === 'Escape') {
        if (drawerBackdrop && !drawerBackdrop.hidden) closeQuickLook();
        if (compareBackdrop && !compareBackdrop.hidden) compareBackdrop.hidden = true;
        if (cmdBackdrop && !cmdBackdrop.hidden) cmdBackdrop.hidden = true;
      }
    });
  }

  /* ── Boot ── */
  function boot() {
    grid = document.querySelector('.work-grid');
    altViews = document.getElementById('workAltViews');
    countEl = document.querySelector('.work-count');
    emptyEl = document.querySelector('.work-empty');
    chipsEl = document.querySelector('.work-chips');
    searchWrap = document.querySelector('.work-search');
    searchInput = searchWrap ? searchWrap.querySelector('input') : null;
    viewSwitcher = document.getElementById('workViewSwitcher');
    industrySelect = document.getElementById('workIndustrySelect');
    sortSelect = document.getElementById('workSortSelect');
    shareBtn = document.getElementById('workShareViewBtn');
    presetsEl = document.getElementById('workPresets');
    spotlightEl = document.getElementById('workSpotlight');
    collectionsStripEl = document.getElementById('workCollectionsStrip');
    activeBannerEl = document.getElementById('workActiveBanner');

    var hasBootstrap = readBootstrap();
    readUrlState();

    var cmdTrigger = document.getElementById('workCmdTrigger');
    if (cmdTrigger) {
      if (experience.enable_command_palette === false) cmdTrigger.style.display = 'none';
      else cmdTrigger.onclick = openCommandPalette;
    }

    if (sortSelect) {
      if (experience.enable_sort_control === false) sortSelect.hidden = true;
      else {
        sortSelect.value = activeSort;
        sortSelect.onchange = function () { activeSort = sortSelect.value; applyFilters(); };
      }
    }

    if (shareBtn) {
      shareBtn.onclick = function () {
        var url = buildShareUrl();
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(url);
        }
        showToast('Link til visning kopieret');
      };
    }

    initFilters();
    initSearch();
    wireGlobalEvents();

    var resetBtn = emptyEl ? emptyEl.querySelector('.work-reset') : null;
    if (resetBtn) resetBtn.addEventListener('click', resetAll);

    var clearBtn = searchWrap ? searchWrap.querySelector('.work-search-clear') : null;
    if (clearBtn) clearBtn.addEventListener('click', clearSearch);

    decorateGridCards();
    renderViewSwitcher();
    renderCollectionsStrip();
    renderActiveBanner();
    renderPresets();
    syncControlsToState();

    // Derive chips & industries immediately from bootstrap if present, then refresh via /api/tags
    if (hasBootstrap && projects.length) {
      var bootTags = [];
      var bootInds = [];
      projects.forEach(function (p) {
        (p.tags || []).forEach(function (t) { bootTags.push(t); });
        (p.tech_stack || []).forEach(function (t) { bootTags.push(t); });
        if (p.industry && bootInds.indexOf(p.industry) === -1) bootInds.push(p.industry);
      });
      renderChips(bootTags);
      renderIndustries(bootInds.sort());
      applyFilters();
      if (compareSlugs.length >= 2) openCompareModal();
    } else {
      Promise.all([
        fetch('/api/tags').then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
        fetch('/api/projects').then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
        fetch('/api/portfolio/experience').then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
      ]).then(function (res) {
        var tagsData = res[0];
        var projData = res[1];
        var expData = res[2];
        if (Array.isArray(projData)) projects = projData;
        if (expData) {
          experience = Object.assign({}, experience, expData);
          if (Array.isArray(expData.collections)) collections = expData.collections;
        }
        readUrlState();
        if (tagsData && Array.isArray(tagsData.tags)) renderChips(tagsData.tags);
        if (tagsData && Array.isArray(tagsData.industries)) renderIndustries(tagsData.industries);
        decorateGridCards();
        renderViewSwitcher();
        renderCollectionsStrip();
        renderActiveBanner();
        renderPresets();
        syncControlsToState();
        applyFilters();
        if (compareSlugs.length >= 2) openCompareModal();
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
