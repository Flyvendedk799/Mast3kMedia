/**
 * End-to-end tests for the 14 portfolio viewing & management capabilities across
 * REST, SSR (/arbejde.html, /arbejde/samling/:slug, /arbejde/:slug, feeds),
 * General MCP, ChatGPT Plugin / OpenAPI manifest, and Claude/Codex skill parity.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { root, png, removeUpload, mcpTool, mcpToolList } from './fixtures.mjs';

const JWT_SECRET = 'test-views-jwt';
const MCP_TOKEN = 'test-views-mcp';

const freePort = () => new Promise((resolve) => {
  const srv = net.createServer().listen(0, '127.0.0.1', () => {
    const { port } = srv.address();
    srv.close(() => resolve(port));
  });
});

let base;
let auth;
let child;
const uploaded = [];
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mast3k-views-'));

test.after(() => {
  if (child) child.kill();
  uploaded.forEach(removeUpload);
  fs.rmSync(dir, { recursive: true, force: true });
});

test.before(async () => {
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, ['server.js'], {
    cwd: root,
    env: {
      ...process.env,
      PORT: String(port),
      NODE_ENV: 'test',
      DB_PATH: path.join(dir, 'views.db'),
      JWT_SECRET,
      ADMIN_PASS: 'test-pass',
      MCP_AUTH_TOKEN: MCP_TOKEN,
    },
    stdio: 'ignore',
  });
  for (let i = 0; i < 100; i++) {
    try { await fetch(`${base}/robots.txt`); break; } catch { await new Promise((r) => setTimeout(r, 100)); }
  }
  const login = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'test-pass' }),
  });
  auth = { authorization: `Bearer ${(await login.json()).token}` };
});

const api = async (method, url, body) => {
  const res = await fetch(base + url, {
    method,
    headers: { ...auth, 'content-type': 'application/json' },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json() };
};

const mcp = (name, args = {}) => mcpTool(base, MCP_TOKEN, name, args);

test('multi-view projections, comparison matrix, tech matrix, timeline and feeds work across REST and MCP', async () => {
  const imgBuf = await png(80, 60);
  const upRes = await fetch(`${base}/api/admin/uploads`, {
    method: 'POST',
    headers: { ...auth, 'content-type': 'image/png', 'x-filename': 'hero-shot.png' },
    body: imgBuf,
  });
  const up = await upRes.json();
  uploaded.push(up.path);

  await mcp('create_project', {
    title: 'KontoFlow',
    slug: 'kontoflow',
    category: 'Fintech',
    industry: 'FinTech',
    year: 2026,
    status: 'published',
    featured: true,
    client: 'Konto ApS',
    timeline: '10 uger',
    deliverables: 'Web App · API',
    description: 'Automatisering af bogholderi for danske virksomheder.',
    long_description: 'En samlet platform til afstemning og fakturering.',
    challenge: 'Manuel bogføring tog timer hver uge.',
    approach: 'Bygget med direkte bankintegration og regelmotor.',
    results: 'Halverede manuelt tastearbejde hos teamet.',
    tags: ['Fintech', 'Automatisering'],
    tech_stack: ['Node.js', 'PostgreSQL', 'React'],
    metrics: [{ value: '12', label: 'Bankintegrationer' }],
    thumbnail_url: up.url,
    og_image: up.path,
    case_url: 'https://example.dk',
    media: [
      { type: 'image', url: up.url, role: 'hero', alt: 'KontoFlow oversigt på bærbar', caption: 'Oversigt' },
      { type: 'image', url: up.url, role: 'device-desktop', alt: 'Desktop visning af dashboard', caption: 'Desktop' },
      { type: 'image', url: up.url, role: 'device-mobile', alt: 'Mobil visning af bilag', caption: 'Mobil' },
    ],
    blocks: [{ type: 'timeline', phases: [{ label: 'Fase 1', title: 'Arkitektur' }] }],
  });

  await mcp('create_project', {
    title: 'KursusPuls',
    slug: 'kursuspuls',
    category: 'SaaS',
    industry: 'Uddannelse',
    year: 2025,
    status: 'published',
    client: 'Mast3kMedia',
    timeline: '6 uger',
    deliverables: 'SaaS platform',
    description: 'Booking og kursusstyring til undervisere.',
    long_description: 'Selvbetjent tilmelding og kalendersynkronisering.',
    challenge: 'Tilmeldinger lå spredt i regneark.',
    approach: 'Samlet i en hurtig webapplikation.',
    results: 'Kursister tilmelder sig selv hele døgnet.',
    tags: ['SaaS', 'Booking'],
    tech_stack: ['Node.js', 'SQLite', 'TypeScript'],
    metrics: [{ value: '24/7', label: 'Selvbetjening' }],
    thumbnail_url: up.url,
    og_image: up.path,
    media: [{ type: 'image', url: up.url, role: 'hero', alt: 'Kursusoversigt på skærm', caption: 'Kursusoversigt' }],
  });

  // 1. Multi-view query projections via MCP & REST
  const specTable = (await mcp('query_projects', { view: 'spec_table', status: 'published' })).data;
  assert.equal(specTable.total, 2);
  assert.ok(specTable.columns.includes('tech_stack'));

  const timeline = (await mcp('query_projects', { view: 'timeline', status: 'published' })).data;
  assert.deepEqual(timeline.years.map((y) => y.year), [2026, 2025]);

  const techMatrix = await (await fetch(`${base}/api/projects/query?view=tech_matrix`)).json();
  assert.equal(techMatrix.technologies[0].name, 'Node.js');
  assert.equal(techMatrix.technologies[0].count, 2);

  const brief = (await mcp('query_projects', { view: 'executive_brief', industry: 'FinTech' })).data;
  assert.equal(brief.total, 1);
  assert.equal(brief.briefs[0].slug, 'kontoflow');

  // 2. Side-by-side comparison via MCP & public REST
  const cmpMcp = (await mcp('compare_projects', { refs: ['kontoflow', 'kursuspuls'] })).data;
  assert.deepEqual(cmpMcp.shared_tech, ['Node.js']);
  const cmpRest = await (await fetch(`${base}/api/projects/compare?refs=kontoflow,kursuspuls`)).json();
  assert.equal(cmpRest.projects.length, 2);
  assert.deepEqual(cmpRest.shared_tech, ['Node.js']);

  // 3. Portfolio Health Radar
  const health = (await mcp('audit_portfolio_health', { remote: false })).data;
  assert.equal(health.total_projects, 2);
  const kfHealth = health.projects.find((p) => p.slug === 'kontoflow');
  assert.equal(kfHealth.ready_to_publish, true);
  assert.equal(kfHealth.coverage.desktop, true);
  assert.equal(kfHealth.coverage.mobile, true);

  // 4. Case page reading modes bar rendered inside <main>
  const caseHtml = await (await fetch(`${base}/arbejde/kontoflow`)).text();
  assert.match(caseHtml, /id="caseModeBar"/);
  assert.match(caseHtml, /Hurtigt overblik/);

  // 5. Public JSON Feed & RSS Feed
  const jsonFeed = await fetch(`${base}/arbejde/feed.json`);
  assert.equal(jsonFeed.status, 200);
  const jfBody = await jsonFeed.json();
  assert.equal(jfBody.items.length, 2);

  const rssFeed = await fetch(`${base}/arbejde/rss.xml`);
  assert.equal(rssFeed.status, 200);
  assert.match(await rssFeed.text(), /<title>KontoFlow<\/title>/);
});

test('curated collections, admin experience controls, cloning, batch updates and snapshot resurrection work end-to-end', async () => {
  // 1. Curated collection via MCP -> public SSR page + sitemap
  const col = (await mcp('save_collection', {
    title: 'Node i produktion',
    badge: 'Arkitektur',
    subtitle: 'Danske systemer bygget på Node.js',
    description: 'Udvalgte cases med fokus på driftssikker backend og hurtig brugerflade.',
    project_slugs: ['kursuspuls', 'kontoflow'],
    status: 'published',
  })).data;
  assert.equal(col.slug, 'node-i-produktion');
  assert.equal(col.project_count, 2);

  const colPage = await fetch(`${base}/arbejde/samling/node-i-produktion`);
  assert.equal(colPage.status, 200);
  const colHtml = await colPage.text();
  assert.match(colHtml, /Node i produktion · Casesamling · Mast3kMedia/);
  assert.match(colHtml, /"activeCollection":"node-i-produktion"/);

  const sitemap = await (await fetch(`${base}/sitemap.xml`)).text();
  assert.match(sitemap, /\/arbejde\/samling\/node-i-produktion<\/loc>/);

  // 2. Admin experience governance disables compare & feeds on public endpoints
  const expGet = await api('GET', '/api/admin/portfolio/experience');
  assert.equal(expGet.status, 200);
  const expUpd = await api('PUT', '/api/admin/portfolio/experience', {
    revision: expGet.data.revision,
    patch: {
      enabled_views: ['grid', 'timeline', 'stack'],
      default_view: 'timeline',
      enable_compare: false,
      enable_feeds: false,
      spotlight_slug: 'kontoflow',
      saved_presets: [{ label: 'Fintech cases', industry: 'FinTech', view: 'grid' }],
    },
  });
  assert.equal(expUpd.status, 200);
  assert.equal(expUpd.data.config.default_view, 'timeline');
  assert.equal(expUpd.data.config.saved_presets.length, 1);

  assert.equal((await fetch(`${base}/api/projects/compare?refs=kontoflow,kursuspuls`)).status, 403);
  assert.equal((await fetch(`${base}/arbejde/feed.json`)).status, 404);

  // Re-enable for cleanliness
  await api('PUT', '/api/admin/portfolio/experience', {
    revision: expUpd.data.revision,
    patch: { enable_compare: true, enable_feeds: true },
  });

  // 3. Clone project as draft template + batch update + delete & resurrect from snapshot
  const cloned = (await mcp('clone_project', { ref: 'kontoflow', title: 'KontoFlow v2' })).data;
  assert.equal(cloned.status, 'draft');
  assert.equal(cloned.featured, false);
  assert.equal(cloned.slug, 'kontoflow-kopi');

  const batched = (await mcp('batch_update_projects', {
    refs: ['kontoflow-kopi'],
    add_tags: ['Template'],
    status: 'published',
  })).data;
  assert.equal(batched.updated_count, 1);
  assert.ok((await mcp('get_project', { ref: 'kontoflow-kopi' })).data.tags.includes('Template'));

  // Delete and resurrect from automatic pre-delete snapshot!
  await api('DELETE', `/api/admin/projects/${cloned.id}`);
  assert.equal((await api('GET', `/api/admin/projects/${cloned.id}`)).status, 404);

  const snaps = (await mcp('list_project_snapshots', { ref: 'kontoflow-kopi' })).data;
  const preDelete = snaps.find((s) => s.reason === 'before-delete');
  assert.ok(preDelete, 'pre-delete snapshot recorded');

  const restored = (await mcp('restore_project_snapshot', { snapshot_id: preDelete.id })).data;
  assert.equal(restored.restored.slug, 'kontoflow-kopi');
  assert.equal((await mcp('get_project', { ref: 'kontoflow-kopi' })).data.title, 'KontoFlow v2');
});

test('ChatGPT plugin manifest, OpenAPI 3.1 schema, MCP annotations and Claude/Codex skill parity hold', async () => {
  const pluginRes = await fetch(`${base}/.well-known/ai-plugin.json`);
  assert.equal(pluginRes.status, 200);
  const plugin = await pluginRes.json();
  assert.equal(plugin.name_for_model, 'mast3kmedia_portfolio');
  assert.match(plugin.api.url, /\/api\/openapi\.json$/);

  const oaRes = await fetch(`${base}/api/openapi.json`);
  assert.equal(oaRes.status, 200);
  const oa = await oaRes.json();
  assert.equal(oa.openapi, '3.1.0');
  assert.ok(oa.paths['/api/projects/query']);
  assert.ok(oa.paths['/api/projects/compare']);
  assert.ok(oa.paths['/api/admin/portfolio/experience']);

  // Verify readOnlyHint annotations exist on MCP tools for smooth ChatGPT connector execution
  const tools = await mcpToolList(base, MCP_TOKEN);
  for (const roTool of ['list_projects', 'get_project', 'query_projects', 'compare_projects', 'audit_portfolio_health', 'list_collections']) {
    const found = tools.find((t) => t.name === roTool);
    assert.ok(found, `${roTool} registered`);
    assert.equal(found.annotations?.readOnlyHint, true, `${roTool} has readOnlyHint: true`);
  }

  // Verify .claude and .codex skills stay byte-identical
  for (const rel of ['SKILL.md', 'references/mast3kmedia-contract.md', 'scripts/audit_repo.mjs']) {
    const claudeFile = fs.readFileSync(path.join(root, '.claude/skills/audit-mast3kmedia-repo', rel), 'utf8');
    const codexFile = fs.readFileSync(path.join(root, '.codex/skills/audit-mast3kmedia-repo', rel), 'utf8');
    assert.equal(claudeFile, codexFile, `.claude and .codex parity for ${rel}`);
  }
});
