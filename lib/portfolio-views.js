'use strict';

/**
 * Shared portfolio views, admin experience governance, curated collections,
 * project snapshots/cloning/batch operations, comparison matrix, tech radar,
 * timeline builder, and portfolio health auditing.
 *
 * Consumed by REST (`server.js`), General MCP (`lib/mcp-app.mjs`), and
 * Admin / ChatGPT OAuth MCP (`lib/mcp-admin.mjs`).
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const casework = require('./casework');

const VIEW_MODES = ['grid', 'showcase', 'table', 'timeline', 'stack', 'collections'];
const SORT_MODES = ['manual', 'year_desc', 'year_asc', 'title_asc', 'updated_desc'];

const clip = (val, max = 200) =>
  String(val ?? '').trim().replace(/\s+/g, ' ').slice(0, max);

const httpError = (status, message, extra) =>
  Object.assign(new Error(message), { status }, extra);

const revisionOf = (val) =>
  crypto.createHash('sha256').update(JSON.stringify(val)).digest('hex');

// ── Schema bootstrap ───────────────────────────────────────────────────────────
function ensurePortfolioTables(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      key        TEXT PRIMARY KEY,
      value      TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS project_collections (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      title         TEXT    NOT NULL,
      slug          TEXT    UNIQUE NOT NULL,
      subtitle      TEXT,
      description   TEXT,
      badge         TEXT,
      project_slugs TEXT    NOT NULL DEFAULT '[]',
      status        TEXT    NOT NULL DEFAULT 'published'
                            CHECK(status IN ('draft','published')),
      featured      INTEGER NOT NULL DEFAULT 0,
      sort_order    INTEGER NOT NULL DEFAULT 0,
      created_at    TEXT    NOT NULL DEFAULT (datetime('now')),
      updated_at    TEXT    NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TRIGGER IF NOT EXISTS trg_project_collections_updated
    AFTER UPDATE ON project_collections FOR EACH ROW BEGIN
      UPDATE project_collections SET updated_at = datetime('now') WHERE id = NEW.id;
    END;

    CREATE TABLE IF NOT EXISTS project_snapshots (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id  INTEGER,
      slug        TEXT    NOT NULL,
      title       TEXT    NOT NULL,
      reason      TEXT    NOT NULL DEFAULT 'manual',
      payload     TEXT    NOT NULL,
      created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_project_snapshots_project ON project_snapshots(project_id, id DESC);
    CREATE INDEX IF NOT EXISTS idx_project_snapshots_slug ON project_snapshots(slug, id DESC);
  `);
}

// ── Admin-governed Portfolio Experience Config ─────────────────────────────────
function defaultExperience() {
  return {
    enabled_views: ['grid', 'showcase', 'table', 'timeline', 'stack', 'collections'],
    default_view: 'grid',
    default_sort: 'manual',
    enable_compare: true,
    enable_quicklook: true,
    enable_command_palette: true,
    enable_industry_filter: true,
    enable_sort_control: true,
    enable_case_modes: true,
    enable_feeds: true,
    spotlight_slug: '',
    spotlight_label: 'Fremhaevet case'.replace('ae', 'æ'),
    saved_presets: [],
  };
}

function normalizePreset(raw, idx) {
  if (!raw || typeof raw !== 'object') throw httpError(400, `Ugyldigt hurtigfilter #${idx + 1}`);
  const label = clip(raw.label, 48);
  if (!label) throw httpError(400, `Hurtigfilter #${idx + 1} mangler label`);
  const tags = Array.isArray(raw.tags)
    ? raw.tags.map((t) => clip(t, 40)).filter(Boolean).slice(0, 8)
    : [];
  const view = raw.view && VIEW_MODES.includes(raw.view) ? raw.view : '';
  const sort = raw.sort && SORT_MODES.includes(raw.sort) ? raw.sort : '';
  return {
    id: casework.slugify(raw.id || label) || `preset-${idx + 1}`,
    label,
    category: clip(raw.category, 40),
    industry: clip(raw.industry, 40),
    search: clip(raw.search, 80),
    tags,
    view,
    sort,
  };
}

function normalizeExperience(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw httpError(400, 'Ugyldig visningskonfiguration');
  }
  const base = defaultExperience();
  const rawViews = Array.isArray(input.enabled_views) ? input.enabled_views : base.enabled_views;
  const enabled_views = [...new Set(rawViews.filter((v) => VIEW_MODES.includes(v)))];
  if (!enabled_views.length) {
    throw httpError(400, `Mindst én visning skal være aktiv (${VIEW_MODES.join(', ')})`);
  }

  const requestedDefault = input.default_view ?? base.default_view;
  if (!VIEW_MODES.includes(requestedDefault)) {
    throw httpError(400, `Ukendt default_view: ${requestedDefault}`);
  }
  const default_view = enabled_views.includes(requestedDefault) ? requestedDefault : enabled_views[0];

  const default_sort = input.default_sort !== undefined ? String(input.default_sort) : base.default_sort;
  if (!SORT_MODES.includes(default_sort)) {
    throw httpError(400, `Ukendt default_sort: ${default_sort}`);
  }

  const bool = (key) => (input[key] === undefined ? base[key] : Boolean(input[key]));
  const spotlight_slug = input.spotlight_slug ? casework.slugify(input.spotlight_slug) : '';
  const spotlight_label = clip(input.spotlight_label ?? base.spotlight_label, 60) || base.spotlight_label;

  const rawPresets = Array.isArray(input.saved_presets) ? input.saved_presets : [];
  if (rawPresets.length > 8) throw httpError(400, 'Højst 8 hurtigfiltre (saved_presets) er tilladt');
  const saved_presets = rawPresets.map(normalizePreset);

  return {
    enabled_views,
    default_view,
    default_sort,
    enable_compare: bool('enable_compare'),
    enable_quicklook: bool('enable_quicklook'),
    enable_command_palette: bool('enable_command_palette'),
    enable_industry_filter: bool('enable_industry_filter'),
    enable_sort_control: bool('enable_sort_control'),
    enable_case_modes: bool('enable_case_modes'),
    enable_feeds: bool('enable_feeds'),
    spotlight_slug,
    spotlight_label,
    saved_presets,
  };
}

function readExperience(db) {
  ensurePortfolioTables(db);
  const row = db.prepare("SELECT value FROM settings WHERE key='portfolio_experience'").get();
  let config;
  if (!row) {
    config = defaultExperience();
  } else {
    try {
      config = normalizeExperience(JSON.parse(row.value));
    } catch {
      config = defaultExperience();
    }
  }
  return { config, revision: revisionOf(config) };
}

function previewExperience(db, patch = {}) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    throw httpError(400, 'patch skal være et objekt');
  }
  const { config, revision } = readExperience(db);
  for (const key of Object.keys(patch)) {
    if (!Object.hasOwn(config, key)) {
      throw httpError(400, `Ukendt felt i portfolio_experience: ${key}`);
    }
  }
  const next = normalizeExperience({ ...config, ...patch });
  const changed = Object.keys(next).filter(
    (k) => JSON.stringify(next[k]) !== JSON.stringify(config[k])
  );
  return { config: next, revision, changed };
}

function saveExperience(db, patchOrFull, expectedRevision) {
  ensurePortfolioTables(db);
  const current = readExperience(db);
  if (expectedRevision !== undefined && current.revision !== expectedRevision) {
    throw httpError(409, 'Portfolio experience changed. Preview again before updating.');
  }
  const next = normalizeExperience({ ...current.config, ...(patchOrFull || {}) });
  db.prepare(`
    INSERT INTO settings (key, value, updated_at)
    VALUES ('portfolio_experience', ?, datetime('now'))
    ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=datetime('now')
  `).run(JSON.stringify(next));
  return readExperience(db);
}

// ── Curated Collections ────────────────────────────────────────────────────────
function fmtCollectionRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    title: row.title,
    slug: row.slug,
    subtitle: row.subtitle || '',
    description: row.description || '',
    badge: row.badge || '',
    project_slugs: casework.safeJSON(row.project_slugs, []),
    status: row.status,
    featured: row.featured === 1,
    sort_order: row.sort_order || 0,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function findCollection(db, ref) {
  ensurePortfolioTables(db);
  if (/^\d+$/.test(String(ref))) {
    const byId = db.prepare('SELECT * FROM project_collections WHERE id=?').get(Number(ref));
    if (byId) return byId;
  }
  return db.prepare('SELECT * FROM project_collections WHERE slug=?').get(String(ref));
}

function hydrateCollection(db, col, { publicOnly = false } = {}) {
  if (!col) return null;
  const slugs = Array.isArray(col.project_slugs) ? col.project_slugs : [];
  if (!slugs.length) return { ...col, projects: [], project_count: 0 };
  const rows = db.prepare('SELECT * FROM projects').all().map(casework.fmt);
  const bySlug = new Map(rows.map((p) => [p.slug, p]));
  const projects = [];
  for (const s of slugs) {
    const p = bySlug.get(s);
    if (!p) continue;
    if (publicOnly && p.status !== 'published') continue;
    projects.push({
      id: p.id,
      slug: p.slug,
      title: p.title,
      subtitle: p.subtitle,
      category: p.category,
      industry: p.industry,
      year: p.year,
      status: p.status,
      featured: p.featured,
      thumbnail_url: p.thumbnail_url,
      description: p.description,
      tags: p.tags,
      tech_stack: p.tech_stack,
      metrics: p.metrics,
      timeline: p.timeline,
      case_url: p.case_url,
    });
  }
  return { ...col, projects, project_count: projects.length };
}

function listCollections(db, { publicOnly = false, hydrate = true } = {}) {
  ensurePortfolioTables(db);
  let sql = 'SELECT * FROM project_collections';
  const args = [];
  if (publicOnly) {
    sql += ' WHERE status=?';
    args.push('published');
  }
  sql += ' ORDER BY sort_order ASC, created_at DESC';
  const cols = db.prepare(sql).all(...args).map(fmtCollectionRow);
  return hydrate ? cols.map((c) => hydrateCollection(db, c, { publicOnly })) : cols;
}

function getCollection(db, ref, { publicOnly = false } = {}) {
  const row = findCollection(db, ref);
  if (!row) return null;
  if (publicOnly && row.status !== 'published') return null;
  return hydrateCollection(db, fmtCollectionRow(row), { publicOnly });
}

function saveCollection(db, input, oldRow = null) {
  ensurePortfolioTables(db);
  const b = input || {};
  const o = oldRow ? fmtCollectionRow(oldRow) : {};
  const title = clip(b.title ?? o.title, 80);
  if (!title) throw httpError(400, 'Samling skal have en titel (title)');
  const slug = casework.slugify(b.new_slug || b.slug || o.slug || title);
  if (!slug) throw httpError(400, 'Slug kunne ikke udledes fra titlen');

  let projectSlugs = o.project_slugs || [];
  if (Array.isArray(b.project_slugs) || Array.isArray(b.projects)) {
    const rawList = Array.isArray(b.project_slugs) ? b.project_slugs : b.projects;
    const resolved = [];
    const seen = new Set();
    for (const ref of rawList) {
      const found = casework.findProject(db, ref);
      const s = found ? found.slug : casework.slugify(ref);
      if (s && !seen.has(s)) {
        seen.add(s);
        resolved.push(s);
      }
    }
    projectSlugs = resolved;
  }

  const values = {
    title,
    slug,
    subtitle: b.subtitle !== undefined ? (clip(b.subtitle, 120) || null) : (o.subtitle || null),
    description: b.description !== undefined ? (String(b.description || '').trim().slice(0, 800) || null) : (o.description || null),
    badge: b.badge !== undefined ? (clip(b.badge, 40) || null) : (o.badge || null),
    project_slugs: JSON.stringify(projectSlugs),
    status: ['draft', 'published'].includes(b.status) ? b.status : (o.status || 'published'),
    featured: b.featured !== undefined ? (b.featured ? 1 : 0) : (o.featured ? 1 : 0),
    sort_order: b.sort_order !== undefined ? (Number(b.sort_order) || 0) : (o.sort_order || 0),
  };

  let id = oldRow ? oldRow.id : null;
  try {
    if (oldRow) {
      db.prepare(`
        UPDATE project_collections
        SET title=?, slug=?, subtitle=?, description=?, badge=?, project_slugs=?, status=?, featured=?, sort_order=?
        WHERE id=?
      `).run(
        values.title, values.slug, values.subtitle, values.description, values.badge,
        values.project_slugs, values.status, values.featured, values.sort_order, id
      );
    } else {
      const r = db.prepare(`
        INSERT INTO project_collections
          (title, slug, subtitle, description, badge, project_slugs, status, featured, sort_order)
        VALUES (?,?,?,?,?,?,?,?,?)
      `).run(
        values.title, values.slug, values.subtitle, values.description, values.badge,
        values.project_slugs, values.status, values.featured, values.sort_order
      );
      id = r.lastInsertRowid;
    }
  } catch (e) {
    if (e.message && e.message.includes('UNIQUE')) {
      throw httpError(409, `Samling med slug "${slug}" findes allerede`);
    }
    throw e;
  }
  return getCollection(db, id, { publicOnly: false });
}

function deleteCollection(db, ref) {
  const row = findCollection(db, ref);
  if (!row) throw httpError(404, `Ingen samling fundet med "${ref}"`);
  db.prepare('DELETE FROM project_collections WHERE id=?').run(row.id);
  return { deleted: true, id: row.id, slug: row.slug, title: row.title };
}

// ── Project Snapshots (Revision History & Rollback) ────────────────────────────
function recordSnapshot(db, rowOrProject, reason = 'manual') {
  ensurePortfolioTables(db);
  if (!rowOrProject) return null;
  const formatted = Array.isArray(rowOrProject.tags) ? rowOrProject : casework.fmt(rowOrProject);
  const r = db.prepare(`
    INSERT INTO project_snapshots (project_id, slug, title, reason, payload)
    VALUES (?, ?, ?, ?, ?)
  `).run(
    formatted.id || null,
    formatted.slug || 'unknown',
    formatted.title || 'Untitled',
    clip(reason, 60) || 'manual',
    JSON.stringify(formatted)
  );
  // Keep latest 25 snapshots per project_id to keep SQLite lean
  if (formatted.id) {
    db.prepare(`
      DELETE FROM project_snapshots
      WHERE project_id = ? AND id NOT IN (
        SELECT id FROM project_snapshots WHERE project_id = ? ORDER BY id DESC LIMIT 25
      )
    `).run(formatted.id, formatted.id);
  }
  return r.lastInsertRowid;
}

function listSnapshots(db, ref, { limit = 20 } = {}) {
  ensurePortfolioTables(db);
  const lim = Math.min(50, Math.max(1, Number(limit) || 20));
  if (ref) {
    const proj = casework.findProject(db, ref);
    const rows = proj
      ? db.prepare('SELECT id, project_id, slug, title, reason, created_at FROM project_snapshots WHERE project_id=? OR slug=? ORDER BY id DESC LIMIT ?')
          .all(proj.id, proj.slug, lim)
      : db.prepare('SELECT id, project_id, slug, title, reason, created_at FROM project_snapshots WHERE slug=? ORDER BY id DESC LIMIT ?')
          .all(String(ref), lim);
    return rows;
  }
  return db.prepare('SELECT id, project_id, slug, title, reason, created_at FROM project_snapshots ORDER BY id DESC LIMIT ?').all(lim);
}

function restoreSnapshot(db, snapshotId) {
  ensurePortfolioTables(db);
  const snap = db.prepare('SELECT * FROM project_snapshots WHERE id=?').get(Number(snapshotId));
  if (!snap) throw httpError(404, `Snapshot #${snapshotId} blev ikke fundet`);
  const payload = casework.safeJSON(snap.payload, null);
  if (!payload || !payload.title) throw httpError(422, 'Snapshot-data er ugyldig');

  const existing = (snap.project_id && db.prepare('SELECT * FROM projects WHERE id=?').get(snap.project_id))
    || casework.findProject(db, payload.slug);

  if (existing) {
    recordSnapshot(db, existing, `before-restore-${snap.id}`);
  }
  const clean = { ...payload };
  delete clean.id;
  delete clean.created_at;
  delete clean.updated_at;
  const restored = casework.saveProject(db, clean, existing || undefined);
  return { restored, snapshot_id: snap.id, created_new: !existing };
}

// ── Clone & Batch Operations ───────────────────────────────────────────────────
function uniqueDraftSlug(db, baseSlug) {
  const root = casework.slugify(baseSlug) || 'projekt-kopi';
  let candidate = `${root}-kopi`;
  let n = 2;
  const exists = db.prepare('SELECT 1 FROM projects WHERE slug=?');
  while (exists.get(candidate)) {
    candidate = `${root}-kopi-${n++}`;
  }
  return candidate;
}

function cloneProject(db, ref, overrides = {}) {
  const srcRow = casework.findProject(db, ref);
  if (!srcRow) throw httpError(404, `Intet projekt fundet med "${ref}"`);
  const src = casework.fmt(srcRow);
  const title = overrides.title ? String(overrides.title).trim() : `${src.title} (kopi)`;
  const slug = overrides.slug ? casework.slugify(overrides.slug) : uniqueDraftSlug(db, src.slug);
  const payload = {
    ...src,
    ...overrides,
    title,
    slug,
    status: ['draft', 'published'].includes(overrides.status) ? overrides.status : 'draft',
    featured: overrides.featured !== undefined ? Boolean(overrides.featured) : false,
  };
  delete payload.id;
  delete payload.created_at;
  delete payload.updated_at;
  const created = casework.saveProject(db, payload);
  recordSnapshot(db, created, `cloned-from-${src.slug}`);
  return created;
}

function batchUpdateProjects(db, opts = {}) {
  const refs = Array.isArray(opts.refs) ? opts.refs : [];
  if (!refs.length) throw httpError(400, 'refs skal indeholde mindst ét projekt (slug eller id)');

  const run = db.transaction(() => {
    const updated = [];
    const not_found = [];
    let orderCursor = Number.isFinite(Number(opts.sort_from)) ? Number(opts.sort_from) : null;

    for (const ref of refs) {
      const row = casework.findProject(db, ref);
      if (!row) {
        not_found.push(String(ref));
        continue;
      }
      recordSnapshot(db, row, 'batch-update');
      const current = casework.fmt(row);
      const patch = {};

      if (opts.status !== undefined) {
        if (!['draft', 'published'].includes(opts.status)) throw httpError(400, 'status skal være draft eller published');
        patch.status = opts.status;
      }
      if (opts.featured !== undefined) patch.featured = Boolean(opts.featured);
      if (opts.category !== undefined) patch.category = String(opts.category);
      if (opts.industry !== undefined) patch.industry = String(opts.industry);
      if (orderCursor !== null) {
        patch.sort_order = orderCursor++;
      }

      if (Array.isArray(opts.add_tags) || Array.isArray(opts.remove_tags)) {
        const removeLower = new Set((opts.remove_tags || []).map((t) => String(t).toLowerCase()));
        const nextTags = current.tags.filter((t) => !removeLower.has(String(t).toLowerCase()));
        const existingLower = new Set(nextTags.map((t) => String(t).toLowerCase()));
        for (const t of opts.add_tags || []) {
          const clean = clip(t, 40);
          if (clean && !existingLower.has(clean.toLowerCase())) {
            existingLower.add(clean.toLowerCase());
            nextTags.push(clean);
          }
        }
        patch.tags = nextTags;
      }

      if (Array.isArray(opts.add_tech) || Array.isArray(opts.remove_tech)) {
        const removeLower = new Set((opts.remove_tech || []).map((t) => String(t).toLowerCase()));
        const nextTech = current.tech_stack.filter((t) => !removeLower.has(String(t).toLowerCase()));
        const existingLower = new Set(nextTech.map((t) => String(t).toLowerCase()));
        for (const t of opts.add_tech || []) {
          const clean = clip(t, 50);
          if (clean && !existingLower.has(clean.toLowerCase())) {
            existingLower.add(clean.toLowerCase());
            nextTech.push(clean);
          }
        }
        patch.tech_stack = nextTech;
      }

      const saved = casework.saveProject(db, patch, row);
      updated.push({ id: saved.id, slug: saved.slug, title: saved.title, status: saved.status, featured: saved.featured, sort_order: saved.sort_order });
    }
    return { updated_count: updated.length, updated, not_found };
  });

  return run();
}

// ── Multi-View Projections: Query, Timeline, Tech Matrix, Comparison ───────────
function hasVideoMedia(p) {
  return (p.media || []).some((m) =>
    m && (m.type === 'video' || m.type === 'embed' || m.role === 'demo' || /\.(mp4|webm)(\?|$)/i.test(m.url || ''))
  ) || (p.blocks || []).some((b) => b && (b.type === 'video' || b.type === 'embed'));
}

function buildTechMatrix(projects) {
  const techMap = new Map();
  const categories = new Set();
  const industries = new Set();

  for (const p of projects) {
    if (p.category) categories.add(p.category);
    if (p.industry) industries.add(p.industry);
    const stack = Array.isArray(p.tech_stack) ? p.tech_stack : [];
    for (const rawTech of stack) {
      const name = String(rawTech || '').trim();
      if (!name) continue;
      const key = name.toLowerCase();
      if (!techMap.has(key)) {
        techMap.set(key, {
          name,
          count: 0,
          categories: {},
          industries: {},
          years: new Set(),
          projects: [],
        });
      }
      const entry = techMap.get(key);
      entry.count++;
      if (p.category) entry.categories[p.category] = (entry.categories[p.category] || 0) + 1;
      if (p.industry) entry.industries[p.industry] = (entry.industries[p.industry] || 0) + 1;
      if (p.year) entry.years.add(p.year);
      entry.projects.push({ slug: p.slug, title: p.title, category: p.category, industry: p.industry || '', year: p.year, thumbnail_url: p.thumbnail_url });
    }
  }

  const technologies = [...techMap.values()]
    .map((e) => ({
      ...e,
      years: [...e.years].sort((a, b) => b - a),
    }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  return {
    total_projects: projects.length,
    total_technologies: technologies.length,
    categories: [...categories].sort(),
    industries: [...industries].sort(),
    technologies,
  };
}

function buildTimeline(projects) {
  const byYear = new Map();
  for (const p of projects) {
    const yr = Number(p.year) || new Date().getFullYear();
    if (!byYear.has(yr)) byYear.set(yr, []);
    const timelineBlock = (p.blocks || []).find((b) => b && b.type === 'timeline' && Array.isArray(b.phases));
    byYear.get(yr).push({
      id: p.id,
      slug: p.slug,
      title: p.title,
      subtitle: p.subtitle || '',
      category: p.category,
      industry: p.industry || '',
      client: p.client || '',
      duration: p.timeline || '',
      deliverables: p.deliverables || '',
      services: p.services || '',
      description: p.description || '',
      thumbnail_url: p.thumbnail_url || '',
      case_url: p.case_url || '',
      featured: p.featured,
      status: p.status,
      tags: p.tags || [],
      tech_stack: p.tech_stack || [],
      headline_metric: (p.metrics || [])[0] || null,
      phases_count: timelineBlock ? timelineBlock.phases.length : 0,
    });
  }

  const years = [...byYear.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([year, items]) => ({
      year,
      count: items.length,
      categories: [...new Set(items.map((i) => i.category).filter(Boolean))],
      projects: items,
    }));

  return {
    total_projects: projects.length,
    years_span: years.length ? `${years[years.length - 1].year} til ${years[0].year}` : '',
    years,
  };
}

function queryProjects(db, opts = {}) {
  ensurePortfolioTables(db);
  const status = opts.status || 'published';
  let rows = db.prepare('SELECT * FROM projects').all().map(casework.fmt);

  if (status !== 'all') {
    rows = rows.filter((p) => p.status === status);
  }
  if (opts.featured !== undefined) {
    rows = rows.filter((p) => p.featured === Boolean(opts.featured));
  }
  if (opts.category && opts.category !== 'all') {
    const cat = String(opts.category).toLowerCase();
    rows = rows.filter((p) => {
      const pCat = (p.category || '').toLowerCase();
      if (cat === 'web') return ['software', 'e-commerce', 'marketing', 'design', 'web'].includes(pCat) || (p.tags || []).some((t) => String(t).toLowerCase() === 'web');
      return pCat === cat || pCat.includes(cat);
    });
  }
  if (opts.industry) {
    const ind = String(opts.industry).toLowerCase();
    rows = rows.filter((p) => (p.industry || '').toLowerCase() === ind);
  }
  if (opts.year) {
    rows = rows.filter((p) => Number(p.year) === Number(opts.year));
  }
  if (opts.year_min) {
    rows = rows.filter((p) => Number(p.year) >= Number(opts.year_min));
  }
  if (opts.year_max) {
    rows = rows.filter((p) => Number(p.year) <= Number(opts.year_max));
  }
  if (opts.has_metrics !== undefined) {
    rows = rows.filter((p) => ((p.metrics || []).length > 0) === Boolean(opts.has_metrics));
  }
  if (opts.has_video !== undefined) {
    rows = rows.filter((p) => hasVideoMedia(p) === Boolean(opts.has_video));
  }
  if (opts.has_live_url !== undefined) {
    rows = rows.filter((p) => Boolean(p.case_url) === Boolean(opts.has_live_url));
  }
  if (opts.collection) {
    const col = getCollection(db, opts.collection, { publicOnly: status === 'published' });
    if (!col) rows = [];
    else {
      const orderMap = new Map(col.project_slugs.map((s, idx) => [s, idx]));
      rows = rows
        .filter((p) => orderMap.has(p.slug))
        .sort((a, b) => orderMap.get(a.slug) - orderMap.get(b.slug));
    }
  }

  const tagList = Array.isArray(opts.tags)
    ? opts.tags
    : (opts.tags ? String(opts.tags).split(',') : []);
  const cleanTags = tagList.map((t) => String(t).trim().toLowerCase()).filter(Boolean);
  if (cleanTags.length) {
    const matchAll = opts.tag_mode === 'all';
    rows = rows.filter((p) => {
      const pool = new Set([...(p.tags || []), ...(p.tech_stack || [])].map((v) => String(v).toLowerCase()));
      return matchAll ? cleanTags.every((t) => pool.has(t)) : cleanTags.some((t) => pool.has(t));
    });
  }

  if (opts.tech) {
    const techNeedle = String(opts.tech).trim().toLowerCase();
    rows = rows.filter((p) => (p.tech_stack || []).some((t) => String(t).toLowerCase() === techNeedle));
  }

  if (opts.search && String(opts.search).trim()) {
    const q = String(opts.search).trim().toLowerCase();
    rows = rows.filter((p) => {
      const hay = [
        p.title, p.subtitle, p.description, p.long_description, p.client,
        p.category, p.industry, p.deliverables, p.services,
        ...(p.tags || []), ...(p.tech_stack || []),
      ].filter(Boolean).join(' ').toLowerCase();
      return hay.includes(q);
    });
  }

  // Sort (unless collection order already applied and no explicit sort override)
  const sort = opts.sort || (opts.collection ? 'collection' : 'manual');
  if (sort !== 'collection') {
    rows.sort((a, b) => {
      switch (sort) {
        case 'year_desc':
          return (b.year || 0) - (a.year || 0) || (a.sort_order || 0) - (b.sort_order || 0);
        case 'year_asc':
          return (a.year || 0) - (b.year || 0) || (a.sort_order || 0) - (b.sort_order || 0);
        case 'title_asc':
          return String(a.title || '').localeCompare(String(b.title || ''), 'da');
        case 'updated_desc':
          return String(b.updated_at || '').localeCompare(String(a.updated_at || ''));
        case 'manual':
        default:
          return (a.sort_order || 0) - (b.sort_order || 0) || String(b.created_at || '').localeCompare(String(a.created_at || ''));
      }
    });
  }

  const total = rows.length;
  if (opts.limit) {
    rows = rows.slice(0, Math.max(1, Number(opts.limit)));
  }

  const view = opts.view || 'cards';
  if (view === 'timeline') return buildTimeline(rows);
  if (view === 'tech_matrix') return buildTechMatrix(rows);
  if (view === 'spec_table') {
    return {
      total,
      columns: ['year', 'title', 'category', 'industry', 'client', 'timeline', 'deliverables', 'tech_stack', 'headline_metric', 'case_url', 'status'],
      rows: rows.map((p) => ({
        id: p.id,
        slug: p.slug,
        year: p.year,
        title: p.title,
        category: p.category,
        industry: p.industry || '',
        client: p.client || '',
        timeline: p.timeline || '',
        deliverables: p.deliverables || '',
        tech_stack: p.tech_stack || [],
        headline_metric: (p.metrics || [])[0] || null,
        case_url: p.case_url || '',
        status: p.status,
        featured: p.featured,
      })),
    };
  }
  if (view === 'executive_brief') {
    return {
      total,
      briefs: rows.map((p) => ({
        slug: p.slug,
        title: p.title,
        subtitle: p.subtitle || '',
        url: `${casework.SITE_ORIGIN}/arbejde/${p.slug}`,
        live_url: p.case_url || null,
        facts: {
          category: p.category,
          industry: p.industry || null,
          year: p.year,
          client: p.client || null,
          timeline: p.timeline || null,
          role_scope: p.role_scope || null,
          deliverables: p.deliverables || null,
        },
        summary: p.description || '',
        challenge: p.challenge || '',
        approach: p.approach || '',
        results: p.results || '',
        metrics: p.metrics || [],
        tech_stack: p.tech_stack || [],
      })),
    };
  }
  if (view === 'full') return { total, projects: rows };

  // Default: 'cards'
  return {
    total,
    projects: rows.map((p) => ({
      id: p.id,
      slug: p.slug,
      title: p.title,
      subtitle: p.subtitle || '',
      category: p.category,
      industry: p.industry || '',
      year: p.year,
      status: p.status,
      featured: p.featured,
      sort_order: p.sort_order,
      description: p.description || '',
      thumbnail_url: p.thumbnail_url || '',
      case_url: p.case_url || '',
      timeline: p.timeline || '',
      deliverables: p.deliverables || '',
      tags: p.tags || [],
      tech_stack: p.tech_stack || [],
      headline_metric: (p.metrics || [])[0] || null,
      has_video: hasVideoMedia(p),
      media_count: (p.media || []).length,
      blocks_count: (p.blocks || []).length,
    })),
  };
}

function compareProjects(db, refs = [], { publicOnly = false } = {}) {
  const cleanRefs = [...new Set((Array.isArray(refs) ? refs : []).map((r) => String(r).trim()).filter(Boolean))];
  if (cleanRefs.length < 2 || cleanRefs.length > 5) {
    throw httpError(400, 'Vælg mellem 2 og 5 projekter til sammenligning');
  }

  const projects = cleanRefs.map((ref) => {
    const row = casework.findProject(db, ref);
    if (!row) throw httpError(404, `Projekt "${ref}" blev ikke fundet`);
    if (publicOnly && row.status !== 'published') throw httpError(404, `Projekt "${ref}" er ikke publiceret`);
    return casework.fmt(row);
  });

  // Compute shared vs unique tech stack
  const techCounts = new Map();
  for (const p of projects) {
    for (const t of new Set((p.tech_stack || []).map((x) => String(x).trim()).filter(Boolean))) {
      techCounts.set(t, (techCounts.get(t) || 0) + 1);
    }
  }
  const shared_tech = [...techCounts.entries()]
    .filter(([, count]) => count === projects.length)
    .map(([t]) => t);

  const matrix = [
    { key: 'category', label: 'Kategori', values: projects.map((p) => p.category || '') },
    { key: 'industry', label: 'Branche', values: projects.map((p) => p.industry || '') },
    { key: 'year', label: 'År', values: projects.map((p) => String(p.year || '')) },
    { key: 'client', label: 'Kunde', values: projects.map((p) => p.client || '') },
    { key: 'timeline', label: 'Tidslinje', values: projects.map((p) => p.timeline || '') },
    { key: 'role_scope', label: 'Rolle', values: projects.map((p) => p.role_scope || '') },
    { key: 'deliverables', label: 'Leverancer', values: projects.map((p) => p.deliverables || '') },
    { key: 'services', label: 'Ydelser', values: projects.map((p) => p.services || '') },
    { key: 'tech_stack', label: 'Tech stack', values: projects.map((p) => p.tech_stack || []) },
    { key: 'metrics', label: 'Nøgletal', values: projects.map((p) => p.metrics || []) },
    { key: 'case_url', label: 'Live site', values: projects.map((p) => p.case_url || '') },
  ];

  return {
    projects: projects.map((p) => ({
      id: p.id,
      slug: p.slug,
      title: p.title,
      subtitle: p.subtitle || '',
      description: p.description || '',
      category: p.category,
      industry: p.industry || '',
      year: p.year,
      client: p.client || '',
      timeline: p.timeline || '',
      role_scope: p.role_scope || '',
      deliverables: p.deliverables || '',
      services: p.services || '',
      thumbnail_url: p.thumbnail_url || '',
      case_url: p.case_url || '',
      tags: p.tags || [],
      tech_stack: p.tech_stack || [],
      metrics: p.metrics || [],
      challenge: p.challenge || '',
      approach: p.approach || '',
      results: p.results || '',
      media_count: (p.media || []).length,
      blocks_count: (p.blocks || []).length,
      has_video: hasVideoMedia(p),
    })),
    shared_tech,
    matrix,
  };
}

// ── Project Health & Portfolio Readiness Radar ─────────────────────────────────
function scoreProjectHealth(p, validation) {
  const media = Array.isArray(p.media) ? p.media : [];
  const roles = new Set(media.map((m) => (m && m.role) || 'gallery'));
  const coverage = {
    hero: roles.has('hero') || Boolean(p.thumbnail_url),
    desktop: roles.has('device-desktop'),
    mobile: roles.has('device-mobile'),
    feature: roles.has('feature'),
    video: hasVideoMedia(p),
    blocks: Array.isArray(p.blocks) && p.blocks.length > 0,
    challenge_approach: Boolean(p.challenge && p.approach),
    results: Boolean(p.results),
    tech_stack: Array.isArray(p.tech_stack) && p.tech_stack.length >= 2,
    fact_sheet: Boolean(p.industry && (p.timeline || p.deliverables)),
  };

  let score = 100;
  const errCount = validation ? validation.errors.length : 0;
  const warnCount = validation ? validation.warnings.length : 0;
  score -= errCount * 15;
  score -= warnCount * 4;
  if (!coverage.desktop) score -= 5;
  if (!coverage.mobile) score -= 5;
  if (!coverage.blocks) score -= 5;
  if (!coverage.fact_sheet) score -= 5;
  score = Math.max(0, Math.min(100, score));

  const grade = score >= 90 && errCount === 0 ? 'A'
    : score >= 75 && errCount === 0 ? 'B'
    : score >= 55 ? 'C'
    : 'D';

  const suggestions = [];
  if (errCount > 0) suggestions.push(`Ret ${errCount} valideringsfejl før udgivelse`);
  if (!coverage.desktop || !coverage.mobile) suggestions.push('Tilføj både desktop (1440 px) og mobil (390 px) screenshots med device-roller');
  if (!coverage.video) suggestions.push('Overvej en kort MP4/WebM skærmoptagelse (5 til 15 sek.)');
  if (!coverage.blocks) suggestions.push('Tilføj mindst én blok (f.eks. timeline eller gallery) for ekstra dybde');
  if (!coverage.fact_sheet) suggestions.push('Udfyld branche, tidslinje og leverancer til faktaarket');

  return {
    id: p.id,
    slug: p.slug,
    title: p.title,
    status: p.status,
    featured: p.featured,
    category: p.category,
    year: p.year,
    score,
    grade,
    ready_to_publish: errCount === 0,
    error_count: errCount,
    warning_count: warnCount,
    errors: validation ? validation.errors : [],
    warnings: validation ? validation.warnings : [],
    coverage,
    media_count: media.length,
    blocks_count: (p.blocks || []).length,
    suggestions,
  };
}

async function auditPortfolioHealth(db, { remote = false, uploadDir = casework.UPLOAD_DIR } = {}) {
  const rows = db.prepare('SELECT * FROM projects ORDER BY sort_order ASC, created_at DESC').all().map(casework.fmt);
  const reports = await Promise.all(
    rows.map(async (p) => {
      const val = await casework.validateProject(p, { remote });
      return scoreProjectHealth(p, val);
    })
  );

  // Detect orphan files in uploads/
  let orphan_uploads = [];
  if (uploadDir && fs.existsSync(uploadDir)) {
    const files = fs.readdirSync(uploadDir).filter((f) => !f.startsWith('.') && /\.(webp|png|jpe?g|gif|avif|mp4|webm)$/i.test(f));
    for (const file of files) {
      const used = casework.findMediaUsage(db, file);
      if (!used.length) {
        try {
          const st = fs.statSync(path.join(uploadDir, file));
          if (st.isFile()) orphan_uploads.push({ name: file, path: `/uploads/${file}`, bytes: st.size });
        } catch {}
      }
    }
  }

  const avgScore = reports.length
    ? Math.round(reports.reduce((acc, r) => acc + r.score, 0) / reports.length)
    : 100;

  return {
    total_projects: reports.length,
    published_count: reports.filter((r) => r.status === 'published').length,
    draft_count: reports.filter((r) => r.status === 'draft').length,
    ready_to_publish_count: reports.filter((r) => r.ready_to_publish).length,
    with_errors_count: reports.filter((r) => r.error_count > 0).length,
    average_score: avgScore,
    orphan_uploads_count: orphan_uploads.length,
    orphan_uploads: orphan_uploads.slice(0, 50),
    projects: reports,
  };
}

module.exports = {
  VIEW_MODES,
  SORT_MODES,
  ensurePortfolioTables,
  defaultExperience,
  normalizeExperience,
  readExperience,
  previewExperience,
  saveExperience,
  listCollections,
  getCollection,
  findCollection,
  saveCollection,
  deleteCollection,
  recordSnapshot,
  listSnapshots,
  restoreSnapshot,
  cloneProject,
  batchUpdateProjects,
  buildTechMatrix,
  buildTimeline,
  queryProjects,
  compareProjects,
  scoreProjectHealth,
  auditPortfolioHealth,
};
