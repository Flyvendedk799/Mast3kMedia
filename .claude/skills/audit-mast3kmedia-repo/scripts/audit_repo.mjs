#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const PROJECT_FIELDS = [
  'title',
  'slug',
  'category',
  'description',
  'long_description',
  'challenge',
  'approach',
  'tags',
  'tech_stack',
  'client',
  'year',
  'status',
  'featured',
  'sort_order',
  'metrics',
  'testimonial_text',
  'testimonial_author',
  'testimonial_role',
  'thumbnail_url',
  'case_url',
  'media',
  'blocks',
];

const REQUIRED_MCP_TOOLS = [
  'list_projects',
  'get_project',
  'get_stats',
  'create_project',
  'update_project',
  'delete_project',
  'publish_project',
  'unpublish_project',
  'set_featured',
  'reorder_projects',
  'bulk_import',
  'set_blocks',
  'add_media',
  'query_projects',
  'compare_projects',
  'audit_portfolio_health',
  'clone_project',
  'batch_update_projects',
  'list_collections',
  'get_collection',
  'save_collection',
  'delete_collection',
  'list_project_snapshots',
  'restore_project_snapshot',
];

const DESTINATION_FILES = [
  'mcp-server.mjs',
  '.mcp.json',
  '.codex/config.toml',
  'server.js',
  'admin/index.html',
  'admin/admin.js',
  'admin/admin.css',
  'index.html',
  'arbejde.html',
  'case.html',
];

const ADMIN_FIELD_IDS = {
  title: ['fieldTitle'],
  slug: ['fieldSlug'],
  category: ['fieldCategory'],
  description: ['fieldDescription'],
  long_description: ['fieldLongDesc'],
  challenge: ['fieldChallenge'],
  approach: ['fieldApproach'],
  tags: ['tagsInput', 'tagsDisplay', 'fieldTags'],
  tech_stack: ['techInput', 'techDisplay', 'fieldTech'],
  client: ['fieldClient'],
  year: ['fieldYear'],
  featured: ['fieldFeatured'],
  sort_order: ['fieldSortOrder'],
  metrics: ['metricsRows', 'addMetricBtn'],
  testimonial_text: ['fieldTestiText'],
  testimonial_author: ['fieldTestiAuthor'],
  testimonial_role: ['fieldTestiRole'],
  thumbnail_url: ['fieldThumb', 'thumbPreview'],
  case_url: ['fieldCaseUrl'],
  media: ['fieldMedia', 'mediaManager', 'mediaUploadInput', 'embedUrlInput'],
  blocks: ['fieldBlocks', 'blocksBuilder'],
};

// §1.2 media roles the v2 case renderer understands. Default role is "gallery".
const MEDIA_ROLES = [
  'hero',
  'gallery',
  'feature',
  'before',
  'after',
  'device-desktop',
  'device-mobile',
  'demo',
];

function parseArgs(argv) {
  const args = {
    target: null,
    portfolioRoot: process.cwd(),
    productionUrl: process.env.MAST3KMEDIA_PRODUCTION_URL || 'https://mast3kmedia.dk',
    output: null,
    adminUser: process.env.MAST3KMEDIA_ADMIN_USER || 'admin',
    adminPass: process.env.MAST3KMEDIA_ADMIN_PASS || 'abe12345',
    draft: false,
    featured: true,
    production: true,
    noBrowser: false,
    headed: false,
    port: null,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--portfolio-root') args.portfolioRoot = argv[++i];
    else if (arg === '--production-url') args.productionUrl = argv[++i];
    else if (arg === '--output') args.output = argv[++i];
    else if (arg === '--admin-user') args.adminUser = argv[++i];
    else if (arg === '--admin-pass') args.adminPass = argv[++i];
    else if (arg === '--draft') args.draft = true;
    else if (arg === '--featured') args.featured = true;
    else if (arg === '--not-featured') args.featured = false;
    else if (arg === '--local-only' || arg === '--no-production') args.production = false;
    else if (arg === '--no-browser') args.noBrowser = true;
    else if (arg === '--headed') args.headed = true;
    else if (arg === '--port') args.port = Number(argv[++i]);
    else if (!args.target) args.target = arg;
    else throw new Error(`Unknown argument: ${arg}`);
  }

  if (!args.target) throw new Error('Usage: audit_repo.mjs <repo-url-or-path>');
  args.portfolioRoot = path.resolve(args.portfolioRoot);
  return args;
}

function stamp() {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

function isRepoUrl(value) {
  return /^(https?:\/\/|git@|ssh:\/\/)/.test(value);
}

function repoParts(target) {
  const match = String(target).match(/github\.com[:/]([^/]+)\/([^/.#?]+)(?:\.git)?/i);
  if (!match) return { owner: null, repo: path.basename(String(target)).replace(/\.git$/, '') };
  return { owner: match[1], repo: match[2] };
}

async function exists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function readText(filePath) {
  return fs.readFile(filePath, 'utf8');
}

function isGithubPageUrl(value) {
  return /(^https?:\/\/)?(www\.)?github\.com\//i.test(String(value || ''))
    || /opengraph\.githubassets\.com/i.test(String(value || ''));
}

function isDeploymentManagementUrl(value) {
  try {
    const url = new URL(String(value || ''));
    const host = url.hostname.toLowerCase();
    const pathName = url.pathname.toLowerCase();
    return (
      (/(\.|^)railway\.app$/.test(host) && /\/dashboard|\/project|\/account|\/login|\/settings/.test(pathName))
      || (/(\.|^)vercel\.com$/.test(host) && /\/dashboard|\/account|\/login|\/settings/.test(pathName))
      || (/(\.|^)netlify\.com$/.test(host) && /\/app|\/dashboard|\/account|\/login|\/settings/.test(pathName))
      || (/(\.|^)render\.com$/.test(host) && /\/dashboard|\/account|\/login|\/settings/.test(pathName))
      || (/(\.|^)cloudflare\.com$/.test(host) && /\/dash|\/dashboard|\/login/.test(pathName))
    );
  } catch {
    return false;
  }
}

function repoNeedlesFromTarget(target, metadata = null) {
  const parts = repoParts(target);
  const repo = metadata?.repo || parts.repo || '';
  const owner = metadata?.owner || parts.owner || '';
  return {
    repoNeedle: String(repo).toLowerCase().replace(/[^a-z0-9]/g, ''),
    ownerNeedle: String(owner).toLowerCase().replace(/[^a-z0-9]/g, ''),
  };
}

function isProjectLiveUrl(value, target, metadata = null) {
  if (!validPublicUrl(value) || isGithubPageUrl(value)) return false;
  try {
    const url = new URL(String(value));
    const host = url.hostname.toLowerCase();
    const pathName = url.pathname.toLowerCase();
    const normalized = `${host}${pathName}`.replace(/[^a-z0-9]/g, '');
    const { repoNeedle, ownerNeedle } = repoNeedlesFromTarget(target, metadata);
    const namesProject = Boolean(
      (repoNeedle && normalized.includes(repoNeedle))
      || (ownerNeedle && normalized.includes(ownerNeedle)),
    );
    const referenceHost = /(^|\.)((godotengine|nodejs|npmjs|python)\.org|react\.dev|vitejs\.dev|nextjs\.org|docs\.github\.com|developer\.mozilla\.org)$/i.test(host);
    const referencePath = /(^|\/)(docs?|documentation|manual|guide|api|download|archive|releases?|examples?)(\/|$|-)/i.test(pathName);
    if (!namesProject && (referenceHost || referencePath || /^docs?\./i.test(host))) return false;
    if (/\/download\/archive\//i.test(pathName)) return false;
    return true;
  } catch {
    return false;
  }
}

function mediaMimeFor(filePath, buffer = null) {
  if (buffer?.length >= 12) {
    if (buffer[0] === 0xff && buffer[1] === 0xd8) return 'image/jpeg';
    if (buffer[0] === 0x89 && buffer.toString('ascii', 1, 4) === 'PNG') return 'image/png';
    if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  }
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  return null;
}

function imageDimensions(buffer, mime) {
  if (!buffer?.length) return null;
  if (mime === 'image/png' && buffer.length >= 24) {
    return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
  }
  if (mime === 'image/jpeg' && buffer[0] === 0xff && buffer[1] === 0xd8) {
    let offset = 2;
    while (offset < buffer.length - 9) {
      if (buffer[offset] !== 0xff) {
        offset += 1;
        continue;
      }
      const marker = buffer[offset + 1];
      const length = buffer.readUInt16BE(offset + 2);
      if (length < 2) break;
      if ((marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7) || (marker >= 0xc9 && marker <= 0xcb) || (marker >= 0xcd && marker <= 0xcf)) {
        return { height: buffer.readUInt16BE(offset + 5), width: buffer.readUInt16BE(offset + 7) };
      }
      offset += 2 + length;
    }
  }
  if (mime === 'image/webp' && buffer.toString('ascii', 0, 4) === 'RIFF') {
    const chunk = buffer.toString('ascii', 12, 16);
    if (chunk === 'VP8X' && buffer.length >= 30) {
      const width = 1 + buffer.readUIntLE(24, 3);
      const height = 1 + buffer.readUIntLE(27, 3);
      return { width, height };
    }
  }
  return null;
}

function isUsefulImageSize(dimensions) {
  if (!dimensions) return true;
  const { width, height } = dimensions;
  if (width < 700 || height < 380) return false;
  const ratio = width / height;
  if (ratio < 0.7 || ratio > 3.2) return false;
  return true;
}

function limitPortfolioMedia(items, max = 5) {
  const seen = new Set();
  const clean = [];
  for (const item of items.filter(Boolean)) {
    if (!item.url) continue;
    const key = `${item.type || 'image'}:${item.caption || ''}:${String(item.url).slice(0, 96)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    clean.push(item);
  }
  const images = clean.filter(item => item.type !== 'video');
  const videos = clean.filter(item => item.type === 'video');
  if (videos.length && max > 1) return [...images.slice(0, max - 1), videos[0]];
  return images.slice(0, max);
}

function portfolioMediaStats(items) {
  const media = Array.isArray(items) ? items : [];
  const images = media.filter(item => item?.type !== 'video' && item?.url && !isGithubPageUrl(item.url));
  const videos = media.filter(item => item?.type === 'video' && item?.url && !isGithubPageUrl(item.url));
  return {
    imageCount: images.length,
    videoCount: videos.length,
    hasEnoughForPublishedCase: images.length >= 2 && videos.length >= 1,
    firstImage: images[0] || null,
  };
}

function ensureImageThumbnail(project) {
  const stats = portfolioMediaStats(project.media);
  if (stats.firstImage) project.thumbnail_url = stats.firstImage.url;
  else if (!project.thumbnail_url && project.media?.length) project.thumbnail_url = project.media[0].url;
  return stats;
}

// §1.2 provider inference: shared rule used by the renderer and MCP. URL alone
// decides the provider, falling back to "file" for everything else.
function inferMediaProvider(item) {
  const url = String(item?.url || '').toLowerCase();
  if (item?.type === 'embed' || /youtube\.com|youtu\.be/.test(url)) {
    if (/youtube\.com|youtu\.be/.test(url)) return 'youtube';
    if (/vimeo\.com/.test(url)) return 'vimeo';
  }
  if (/vimeo\.com/.test(url)) return 'vimeo';
  if (/\.(mp4|webm)(\?|#|$)/.test(url) || url.startsWith('data:video/')) return 'mp4';
  return 'file';
}

// §1.2 role heuristic: assign a media role from filename + caption keywords so the
// v2 case renderer can place each item (hero band, device showcase, before/after,
// demo gallery, etc.) instead of dumping everything into the generic gallery.
function inferMediaRole(item) {
  if (item?.role && MEDIA_ROLES.includes(item.role)) return item.role;
  const haystack = `${item?.caption || ''} ${item?.alt || ''} ${item?.fileHint || ''} ${item?.url || ''}`.toLowerCase();
  if (item?.type === 'video' || item?.type === 'embed') return 'demo';
  if (/\bhero\b|forside|frontpage|landing|primær|primaer|overview|overblik|dashboard/.test(haystack)) return 'hero';
  if (/mobile|mobil|narrow|phone|telefon/.test(haystack)) return 'device-mobile';
  if (/desktop|widescreen|fullscreen/.test(haystack)) return 'device-desktop';
  if (/\bbefore\b|før\b|foer\b|gammel|old/.test(haystack)) return 'before';
  if (/\bafter\b|efter\b|ny version|new version|resultat/.test(haystack)) return 'after';
  if (/demo|video|walkthrough|gennemgang|flow/.test(haystack)) return 'demo';
  if (/feature|funktion|showcase|tab/.test(haystack)) return 'feature';
  return 'gallery';
}

// Enrich every media item in place with role + provider per §1.2. Backward
// compatible: existing {type,url,caption,alt} items keep rendering, we only add
// the optional keys when absent.
function enrichMediaRoles(media) {
  const items = Array.isArray(media) ? media : [];
  let assignedHero = false;
  for (const item of items) {
    if (!item || !item.url) continue;
    if (!item.provider) item.provider = inferMediaProvider(item);
    if (!item.role || !MEDIA_ROLES.includes(item.role)) item.role = inferMediaRole(item);
    if (item.role === 'hero') {
      // Only one hero; demote later heroes to gallery so the renderer band is unambiguous.
      if (assignedHero) item.role = 'gallery';
      else assignedHero = true;
    }
  }
  // Promote the first usable image to hero when nothing else claimed the band.
  if (!assignedHero) {
    const firstImage = items.find(item => item?.url && item.type !== 'video' && item.type !== 'embed');
    if (firstImage) firstImage.role = 'hero';
  }
  return items;
}

// §1.3 timeline block: build from documented project phases (Roadmap / Process /
// Milestones / Phases sections) when the repo actually documents them. Returns
// null when there is no phase evidence so we never invent a process narrative.
function buildTimelineBlock(docs) {
  const source = [
    extractSection(docs, 'Roadmap'),
    extractSection(docs, 'Phases'),
    extractSection(docs, 'Process'),
    extractSection(docs, 'Milestones'),
    extractSection(docs, 'Development Phases'),
    extractSection(docs, 'Project Phases'),
  ].filter(Boolean).join('\n');
  if (!source.trim()) return null;
  const bullets = extractBullets(source, 8);
  const phases = [];
  let index = 1;
  for (const bullet of bullets) {
    const [labelPart, bodyPart] = String(bullet).split(/:\s*/, 2);
    const title = (labelPart || '').trim();
    if (title.length < 3) continue;
    phases.push({
      label: `Fase ${String(index).padStart(2, '0')}`,
      title,
      body: (bodyPart || '').trim(),
    });
    index += 1;
    if (phases.length >= 6) break;
  }
  if (phases.length < 2) return null;
  return { type: 'timeline', id: 'proces', title: 'Proces', phases };
}

// §1.3 gallery block: collect screenshot media (role gallery/feature, real images)
// into an explicit gallery block when there is enough evidence (>= 3 images). The
// core gallery section already renders untagged images, so this is additive depth
// for richer cases, not a replacement.
function buildGalleryBlock(media) {
  const items = (Array.isArray(media) ? media : [])
    .filter(item => item?.url && item.type !== 'video' && item.type !== 'embed')
    .filter(item => !item.role || item.role === 'gallery' || item.role === 'feature');
  if (items.length < 3) return null;
  return {
    type: 'gallery',
    id: 'galleri',
    title: 'Skærmbilleder',
    layout: 'grid',
    items: items.slice(0, 8).map(item => ({
      type: 'image',
      url: item.url,
      caption: item.caption || '',
      alt: item.alt || item.caption || '',
      role: 'gallery',
      provider: item.provider || inferMediaProvider(item),
    })),
  };
}

// Build the §1.3 blocks array from evidence: timeline from documented phases +
// gallery from screenshots. Existing blocks are preserved; we only append the
// auto-generated ones when they are not already present by type.
function autoGenerateBlocks(existingBlocks, docs, media) {
  const blocks = Array.isArray(existingBlocks) ? [...existingBlocks] : [];
  const hasType = type => blocks.some(block => block?.type === type);
  if (!hasType('timeline')) {
    const timeline = buildTimelineBlock(docs);
    if (timeline) blocks.push(timeline);
  }
  if (!hasType('gallery')) {
    const gallery = buildGalleryBlock(media);
    if (gallery) blocks.push(gallery);
  }
  return blocks;
}

// §2 upload route: probe POST /api/admin/uploads on the local Mast3kMedia server.
// When reachable, the runner prefers uploaded /uploads/<name> URLs over inlined
// base64 data URLs so payloads stay small and media is served as static files.
async function uploadMediaItem(baseUrl, token, item) {
  const url = String(item?.url || '');
  const match = url.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) return null; // already a real URL (incl. existing /uploads/*) — leave as-is
  const mime = match[1];
  if (!/^image\/|^video\//.test(mime)) return null;
  const buffer = Buffer.from(match[2], 'base64');
  if (!buffer.length) return null;
  const ext = mime.split('/')[1]?.replace('+xml', '').replace('jpeg', 'jpg') || 'bin';
  const res = await fetch(`${baseUrl.replace(/\/$/, '')}/api/admin/uploads`, {
    method: 'POST',
    headers: {
      'Content-Type': mime,
      'X-Filename': `${safeFileStem(item.caption || 'media')}.${ext}`,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: buffer,
  }).catch(() => null);
  if (!res || !res.ok) return null;
  const body = await res.json().catch(() => null);
  if (!body?.url) return null;
  return body.url;
}

// Prefer uploaded /uploads URLs over base64 when the upload route is reachable.
// Mutates media items in place, replacing data: URLs with the returned static URL.
// Silently leaves base64 in place when the route is unavailable (offline-safe).
async function preferUploadedMedia(baseUrl, token, media, checks) {
  const items = (Array.isArray(media) ? media : []).filter(item => item?.url?.startsWith('data:'));
  if (!baseUrl || !items.length) return media;
  let uploaded = 0;
  for (const item of items) {
    const url = await uploadMediaItem(baseUrl, token, item);
    if (url) {
      item.url = url;
      uploaded += 1;
    }
  }
  makeCheck(
    checks,
    'destination.media-upload',
    'Media uploaded to /uploads and preferred over base64 data URLs',
    uploaded > 0,
    { uploaded, candidates: items.length, baseUrl },
    uploaded > 0 ? 'error' : 'warn',
  );
  return media;
}

function runCommand(command, args, options = {}) {
  const timeoutMs = options.timeoutMs ?? 120000;
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: { ...process.env, ...(options.env || {}) },
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error(`Command timed out: ${command} ${args.join(' ')}`));
    }, timeoutMs);
    child.stdout.on('data', chunk => { stdout += chunk.toString(); });
    child.stderr.on('data', chunk => { stderr += chunk.toString(); });
    child.on('error', error => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', code => {
      clearTimeout(timer);
      const result = { code, stdout, stderr, command: `${command} ${args.join(' ')}` };
      if (code === 0 || options.allowFailure) resolve(result);
      else reject(new Error(`${result.command} failed with ${code}\n${stderr || stdout}`));
    });
  });
}

async function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

function makeCheck(checks, id, label, passed, details = {}, severity = 'error') {
  const check = { id, label, passed: Boolean(passed), severity, details };
  checks.push(check);
  return check;
}

function slugify(value) {
  return String(value).toLowerCase().trim()
    .replace(/æ/g, 'ae').replace(/ø/g, 'oe').replace(/å/g, 'aa')
    .replace(/([a-z])([A-Z])/g, '$1-$2')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function titleFromRepoName(name) {
  return String(name || 'Project')
    .replace(/[-_]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\b\w/g, char => char.toUpperCase())
    .replace(/\s+/g, ' ')
    .trim();
}

const TAG_DA = new Map([
  ['E-commerce', 'E-commerce'],
  ['SaaS', 'SaaS'],
  ['Web', 'Web'],
  ['Software', 'Software'],
  ['Rental', 'Udlejning'],
  ['Booking', 'Booking'],
  ['Payments', 'Betaling'],
  ['Admin', 'Admin'],
  ['Calendar', 'Kalender'],
  ['Delivery', 'Levering'],
  ['Email', 'E-mail'],
  ['AI', 'AI'],
  ['Dashboard', 'Dashboard'],
  ['DevOps', 'DevOps'],
  ['Trello', 'Trello'],
  ['Prompt', 'Prompting'],
  ['Leads', 'Leads'],
  ['Export', 'Eksport'],
  ['PDF', 'PDF'],
  ['Screenshots', 'Screenshots'],
  ['Portfolio', 'Portfolio'],
  ['MCP', 'MCP'],
  ['Kurser', 'Kurser'],
  ['DevTools', 'DevTools'],
  ['Next.js', 'Next.js'],
  ['React', 'React'],
  ['Flask', 'Flask'],
  ['Express', 'Express'],
  ['Fastify', 'Fastify'],
  ['Prisma', 'Prisma'],
  ['Supabase', 'Supabase'],
]);

const FEATURE_DA = new Map([
  ['Source Management', 'kildestyring med region, kategori, frekvens og status'],
  ['Discovery engine', 'discovery-motor til offentlige kilder, parsering, deduplikering og scoring'],
  ['Community import', 'manuel community-import med AI-udtræk og menneskelig bekræftelse'],
  ['Lead scoring', 'forklarlig lead-scoring med justerbare vægte'],
  ['Watchlists & lists', 'watchlists, lister, tags, gemte søgninger og reminders'],
  ['Opportunity detail', 'detaljeside for muligheder med krav, kontaktdata, noter og aktivitet'],
  ['Search & filtering', 'søgning og filtrering på budget, frister, status, kilde og score'],
  ['AI suite', 'AI-assistance til resume, klassificering, matchforklaring og udkast'],
  ['Exporting', 'eksport til CSV, XLSX, PDF, Markdown og Notion-klare formater'],
  ['Alerts', 'reminders, digest-notifikationer og high-match alerts'],
  ['Deploy', 'deploy-flow fra GitHub-repo til build, logs og runtime'],
  ['Git', 'GitHub-integration med webhooks, polling, rollback og redeploy'],
  ['Routing', 'host-baseret reverse proxy, SSL og tunnel-understøttelse'],
  ['Runtime', 'proces- og Docker-services med auto-restart og healthchecks'],
  ['Observability', 'live logs, metrics, health score og notifikationer'],
  ['Databases', 'lokale database-containere, connection strings, backups og restore'],
  ['Projects', 'projekter med miljøvariabler, tags og start/stop/deploy-handlinger'],
  ['Security', 'krypterede secrets, sessions, rate limiting og audit log'],
  ['UX', 'dashboard-UX med tema, sidebar, modals, toasts og responsivt layout'],
  ['Product Catalog', 'produktkatalog med kategorier, søgning og filtrering'],
  ['Product Details', 'produktsider med billeder og tilgængelighedstjek'],
  ['Availability Calendar', 'visuel kalender til ledighed og bookingperioder'],
  ['Interactive Calendar', 'interaktiv kalender med ledighedstjek for valgte datoer'],
  ['Shopping Cart', 'kurv med datoer, antal og flere produkter'],
  ['Checkout', 'checkout-flow med betaling'],
  ['Payment Processing', 'betalingsflow via Stripe'],
  ['Order Confirmation', 'ordrebekræftelse og faktura-download'],
  ['Customer Portal', 'kundeportal med login, bookinghistorik og status'],
  ['Responsive Design', 'responsivt interface til mobil og desktop'],
  ['Dashboard', 'dashboard med bookinger, omsætning og driftsoverblik'],
  ['Product Management', 'produktstyring med kategorier, billeder og lagerdata'],
  ['Booking Management', 'bookingstyring med status og kundehistorik'],
  ['Customer Management', 'kundestyring med konti og bookinghistorik'],
  ['Calendar View', 'kalendervisning for alle bookinger'],
  ['Upsell Products', 'styring af tilkøbsprodukter og accessories'],
  ['Email System', 'e-mails til nyhedsbreve, bekræftelser og notifikationer'],
  ['Calendar Integration', 'kalendersynkronisering til Outlook eller Google Calendar'],
  ['Settings', 'indstillinger for levering, moms og CMS-indhold'],
  ['User Management', 'bruger- og rolleadministration'],
  ['report.md', 'Markdown-rapport med koncept, vision, stack og nøglemoduler'],
  ['deck.html', 'selvstændig HTML-præsentation bygget fra rapport og assets'],
  ['deck.pdf', 'printklar PDF-rendering af præsentationen'],
  ['GitHub URL', 'input-flow hvor et GitHub-repo bliver analyseret'],
  ['Screenshots', 'automatiske screenshots som del af dokumentationen'],
  ['Video walkthrough', 'kort browser-video af projektflowet'],
]);

function translateTag(tag) {
  return TAG_DA.get(tag) || tag;
}

function translateFeature(raw) {
  const [name, rest] = String(raw).split(/:\s*/, 2);
  const mapped = FEATURE_DA.get(name.trim());
  if (mapped) return mapped;
  return (rest || name || raw).trim();
}

function daList(items, fallback) {
  const clean = items.filter(Boolean);
  if (!clean.length) return fallback;
  if (clean.length === 1) return clean[0];
  return `${clean.slice(0, -1).join(', ')} og ${clean.at(-1)}`;
}

async function resolveTarget(target, outputDir) {
  if (isRepoUrl(target)) {
    const cloneDir = path.join(outputDir, 'work', 'repo');
    await fs.mkdir(path.dirname(cloneDir), { recursive: true });
    await runCommand('git', ['clone', '--depth', '1', target, cloneDir], { timeoutMs: 180000 });
    return { repoDir: cloneDir, cloned: true };
  }
  const repoDir = path.resolve(target);
  if (!(await exists(repoDir))) throw new Error(`Target path does not exist: ${repoDir}`);
  return { repoDir, cloned: false };
}

async function listRepoFiles(repoDir) {
  const git = await runCommand('git', ['ls-files'], { cwd: repoDir, allowFailure: true });
  const clean = files => files.map(line => line.trim()).filter(Boolean).filter(file => !isIgnoredRepoFile(file));
  if (git.code === 0 && git.stdout.trim()) {
    return clean(git.stdout.split('\n'));
  }
  const find = await runCommand('find', ['.', '-type', 'f'], { cwd: repoDir, allowFailure: true });
  return clean(find.stdout.split('\n').map(line => line.replace(/^\.\//, '')));
}

function scoreMediaCandidate(file) {
  const lower = file.toLowerCase();
  let score = 0;
  if (/screenshots?|captures?|demo|preview|case|portfolio/.test(lower)) score += 80;
  if (/full|hero|home|dashboard|admin|mobile|desktop|flow|checkout|builder|editor|overview|grid|product/.test(lower)) score += 35;
  if (/public\/|assets\/|static\/|images?\//.test(lower)) score += 10;
  if (/(^|\/)(header|footer|banner|cover)\.(png|jpe?g|webp)$/i.test(lower)) score -= 90;
  if (/doc\/assets\//i.test(lower) && !/screenshots?|captures?|demo|preview|case|portfolio/i.test(lower)) score -= 45;
  if (/logo|icon|favicon|sprite|placeholder|mock|avatar|badge/.test(lower)) score -= 90;
  if (/node_modules|\.next|dist|build|coverage|\.git/.test(lower)) score -= 200;
  return score;
}

function captionForMedia(file, title) {
  const base = path.basename(file, path.extname(file))
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, char => char.toUpperCase())
    .trim();
  const lowerFile = file.toLowerCase();
  const lowerBase = base.toLowerCase();
  if (/mobile|mobil/i.test(base)) return `${title} mobilvisning`;
  if (/admin/i.test(base)) return `${title} adminflow`;
  if (/facts?|fakta|benefit|udbytte/.test(lowerFile)) return `${title} fakta- og udbyttesektion`;
  if (/dates?|dato|calendar|kalender|booking|reservation/.test(lowerFile)) return `${title} dato- og reservationsflow`;
  if (/^0?2\b/.test(lowerBase)) return `${title} detalje- og indholdsvisning`;
  if (/^0?3\b/.test(lowerBase)) return `${title} kursus-/produktlandingsside`;
  if (/checkout|betaling/i.test(base)) return `${title} betalingsflow`;
  if (/dashboard|overview|overblik/i.test(base)) return `${title} overblik`;
  if (/hero|home|forside/i.test(base)) return `${title} forside`;
  if (/full|page|screen/.test(lowerBase)) return `${title} fuld sidevisning`;
  return base ? `${title}: ${base}` : `${title} produktscreenshot`;
}

function safeFileStem(value) {
  return slugify(String(value || 'view')).slice(0, 48) || 'view';
}

function captureTargetLabel(value) {
  const clean = String(value || '')
    .replace(/\s+/g, ' ')
    .replace(/^[#./-]+/, '')
    .trim();
  if (!clean) return 'forside';
  return clean.length > 64 ? `${clean.slice(0, 61)}...` : clean;
}

function scoreCaptureTarget(target) {
  const haystack = `${target.label || ''} ${target.href || ''}`.toLowerCase();
  let score = 0;
  const rules = [
    [/booking|book|reservation|tilmelding|dato|calendar|kalender|rental|udlejning/, 120],
    [/shop|produkt|product|catalog|katalog|course|kursus|services|ydelser|menu|collection/, 110],
    [/checkout|betaling|payment|ordre|order/, 90],
    [/dashboard|admin|portal|account|konto|overview|overblik/, 70],
    [/case|portfolio|arbejde|project|projekter|gallery|galleri|demo/, 65],
    [/pricing|pris|kontakt|contact/, 35],
  ];
  for (const [rule, value] of rules) if (rule.test(haystack)) score += value;
  if (/cart|kurv|basket/i.test(haystack)) score -= 70;
  if (/login|log-in|signin|sign-in|register|privacy|cookie|terms|betingelser|facebook|instagram|linkedin|mailto:|tel:/i.test(haystack)) score -= 180;
  if (/\.pdf$|\.zip$|\.png$|\.jpe?g$|\.webp$|\.svg$/i.test(haystack)) score -= 120;
  return score;
}

async function dismissObviousOverlays(page) {
  const names = [/accept/i, /accepter/i, /tillad/i, /^ok$/i, /luk/i, /close/i, /fortsæt/i];
  for (const name of names) {
    const button = page.getByRole('button', { name }).first();
    if (await button.isVisible({ timeout: 250 }).catch(() => false)) {
      await button.click({ timeout: 800 }).catch(() => {});
      await page.waitForTimeout(250).catch(() => {});
      break;
    }
  }
}

async function gotoAndSettle(page, url) {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForLoadState('networkidle', { timeout: 7000 }).catch(() => {});
  await dismissObviousOverlays(page);
  await page.waitForTimeout(700);
}

async function inspectPageState(page) {
  return page.evaluate(() => {
    const visible = element => {
      const rect = element.getBoundingClientRect();
      const style = window.getComputedStyle(element);
      return rect.width > 8 && rect.height > 8 && style.visibility !== 'hidden' && style.display !== 'none';
    };
    const text = document.body?.innerText || '';
    const h1 = [...document.querySelectorAll('h1,h2')]
      .map(element => element.textContent.trim())
      .find(Boolean) || document.title || '';
    const images = [...document.images].filter(img => img.complete && img.naturalWidth >= 220 && img.naturalHeight >= 140).length;
    const cards = [...document.querySelectorAll('[class*="card" i], article, li, [class*="product" i], [class*="course" i], [class*="item" i]')].filter(visible).length;
    const controls = [...document.querySelectorAll('a,button,input,select,textarea')].filter(visible).length;
    const hasPassword = [...document.querySelectorAll('input[type="password"]')].some(visible);
    const loginOnly = hasPassword && /sign in|log in|login|adgangskode|password/i.test(text) && controls < 10;
    const emptyCart = /kurv|cart|basket/i.test(h1) && /kurv er tom|tom kurv|cart is empty|empty cart|basket is empty|basket empty/i.test(text);
    const accountOnly = hasPassword && /opret konto|create account|log ind|login|sign in/i.test(text) && controls < 14;
    const errorPage = /something went wrong|application error|internal server error|runtime error|500\s+internal|server error|unexpected error/i.test(text) && images < 3 && controls < 10;
    const blankish = text.trim().length < 90 && images < 2 && controls < 4;
    return {
      h1,
      textLength: text.trim().length,
      images,
      cards,
      controls,
      scrollHeight: Math.max(document.body?.scrollHeight || 0, document.documentElement?.scrollHeight || 0),
      viewportHeight: window.innerHeight,
      loginOnly,
      emptyCart,
      accountOnly,
      errorPage,
      blankish,
    };
  });
}

async function discoverCaptureTargets(page, baseUrl, maxTargets = 6) {
  const currentOrigin = new URL(baseUrl).origin;
  const links = await page.evaluate(origin => {
    const visible = element => {
      const rect = element.getBoundingClientRect();
      const style = window.getComputedStyle(element);
      return rect.width > 8 && rect.height > 8 && style.visibility !== 'hidden' && style.display !== 'none';
    };
    return [...document.querySelectorAll('a[href]')]
      .filter(visible)
      .map(element => {
        const href = element.getAttribute('href') || '';
        let url = null;
        try { url = new URL(href, window.location.href); } catch {}
        return {
          href,
          url: url?.href || '',
          sameOrigin: url?.origin === origin,
          label: (element.innerText || element.getAttribute('aria-label') || element.getAttribute('title') || href).trim(),
        };
      });
  }, currentOrigin);

  const seen = new Set([baseUrl.replace(/\/$/, '')]);
  return links
    .filter(link => link.sameOrigin && link.url)
    .map(link => ({
      url: link.url,
      label: captureTargetLabel(link.label || new URL(link.url).pathname),
      href: link.href,
      score: scoreCaptureTarget({ label: link.label, href: link.href || link.url }),
    }))
    .filter(link => link.score > 0)
    .sort((a, b) => b.score - a.score)
    .filter(link => {
      const key = link.url.replace(/\/$/, '');
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, maxTargets);
}

async function scrollToUsefulSection(page) {
  return page.evaluate(() => {
    const viewport = window.innerHeight || 900;
    const candidates = [...document.querySelectorAll('main section, section, [class*="grid" i], [class*="cards" i], [class*="product" i], [class*="course" i], [class*="booking" i], [class*="feature" i], [class*="gallery" i]')]
      .map(element => {
        const rect = element.getBoundingClientRect();
        const y = rect.top + window.scrollY;
        const text = element.textContent || '';
        const score = (text.length > 80 ? 20 : 0)
          + (element.querySelectorAll('img').length * 12)
          + (element.querySelectorAll('a,button').length * 8)
          + (/booking|produkt|product|kursus|course|pris|cart|kurv|checkout|feature|ydelser|services/i.test(`${element.className} ${text}`) ? 35 : 0)
          - (y < viewport * 0.45 ? 25 : 0);
        return { y, score };
      })
      .filter(item => item.y > viewport * 0.45);
    candidates.sort((a, b) => b.score - a.score);
    const y = candidates[0]?.y ?? Math.min(viewport * 0.75, Math.max(0, document.documentElement.scrollHeight - viewport));
    window.scrollTo(0, Math.max(0, y - 90));
    return window.scrollY;
  });
}

async function currentViewportHeading(page, fallback) {
  return page.evaluate(fb => {
    const headings = [...document.querySelectorAll('h1,h2,h3,[aria-label]')]
      .map(element => {
        const rect = element.getBoundingClientRect();
        const text = (element.textContent || element.getAttribute('aria-label') || '').trim();
        return { text, top: rect.top, visible: rect.width > 8 && rect.height > 8 };
      })
      .filter(item => item.visible && item.text && item.top >= 70 && item.top < window.innerHeight * 0.82)
      .sort((a, b) => a.top - b.top);
    return headings[0]?.text || fb;
  }, fallback).catch(() => fallback);
}

async function addViewportMedia(page, screenshotsDir, media, artifacts, fileStem, caption, alt, portfolioEligible) {
  const filePath = path.join(screenshotsDir, `${safeFileStem(fileStem)}.jpg`);
  await page.screenshot({ path: filePath, type: 'jpeg', quality: 74, fullPage: false, animations: 'disabled' });
  artifacts.screenshots.push(filePath);
  if (!portfolioEligible) return null;
  let buffer = await fs.readFile(filePath);
  if (buffer.length > 1_500_000) {
    await page.screenshot({ path: filePath, type: 'jpeg', quality: 58, fullPage: false, animations: 'disabled' });
    buffer = await fs.readFile(filePath);
  }
  if (buffer.length > 1_800_000) return null;
  const item = {
    type: 'image',
    url: `data:image/jpeg;base64,${buffer.toString('base64')}`,
    caption,
    alt,
  };
  media.push(item);
  return item;
}

async function fillPrimaryInputForCapture(page) {
  return page.evaluate(() => {
    const visible = element => {
      const rect = element.getBoundingClientRect();
      const style = window.getComputedStyle(element);
      return rect.width > 40 && rect.height > 20 && style.visibility !== 'hidden' && style.display !== 'none';
    };
    const input = [...document.querySelectorAll('input, textarea')]
      .find(element => {
        const type = (element.getAttribute('type') || 'text').toLowerCase();
        return visible(element)
          && !element.disabled
          && !element.readOnly
          && !['password', 'hidden', 'checkbox', 'radio', 'file', 'submit', 'button'].includes(type);
      });
    if (!input) return null;
    const type = (input.getAttribute('type') || 'text').toLowerCase();
    const value = type === 'email' ? 'kontakt@mast3kmedia.dk' : 'https://github.com/Flyvendedk799/HighendEvent';
    input.focus();
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return {
      placeholder: input.getAttribute('placeholder') || '',
      type,
    };
  }).catch(() => null);
}

async function compactVideoForEmbedding(inputPath, outputPath) {
  const hasFfmpeg = await runCommand('ffmpeg', ['-version'], { allowFailure: true, timeoutMs: 5000 }).catch(() => null);
  if (!hasFfmpeg || hasFfmpeg.code !== 0) return inputPath;
  const result = await runCommand('ffmpeg', [
    '-y',
    '-i', inputPath,
    '-t', '12',
    '-vf', 'fps=10,scale=960:-2',
    '-an',
    '-c:v', 'libvpx-vp9',
    '-deadline', 'realtime',
    '-cpu-used', '8',
    '-b:v', '0',
    '-crf', '42',
    outputPath,
  ], { allowFailure: true, timeoutMs: 160000 }).catch(() => null);
  if (result?.code === 0 && await exists(outputPath)) return outputPath;
  return inputPath;
}

async function createScreenshotWalkthroughVideo(imageFiles, title, outputDir, checks, prefix = 'source-repo-screenshots') {
  const usable = imageFiles.filter(Boolean).slice(0, 4);
  const artifacts = { videos: [] };
  if (usable.length < 2) return { media: [], artifacts };
  const hasFfmpeg = await runCommand('ffmpeg', ['-version'], { allowFailure: true, timeoutMs: 5000 }).catch(() => null);
  if (!hasFfmpeg || hasFfmpeg.code !== 0) {
    makeCheck(checks, 'source.repo-screenshot-video', 'Repo screenshot walkthrough video skipped because ffmpeg is unavailable', false, {}, 'warn');
    return { media: [], artifacts };
  }

  const videosDir = path.join(outputDir, 'videos');
  await fs.mkdir(videosDir, { recursive: true });
  const videoPath = path.join(videosDir, `${prefix}-walkthrough.webm`);
  const args = ['-y'];
  for (const file of usable) args.push('-loop', '1', '-t', '2.4', '-i', file);
  const filters = usable
    .map((_, index) => `[${index}:v]scale=960:540:force_original_aspect_ratio=decrease,pad=960:540:(ow-iw)/2:(oh-ih)/2:color=white,setsar=1,fade=t=in:st=0:d=0.18,fade=t=out:st=2.12:d=0.22[v${index}]`)
    .join(';');
  const concatInputs = usable.map((_, index) => `[v${index}]`).join('');
  args.push(
    '-filter_complex', `${filters};${concatInputs}concat=n=${usable.length}:v=1:a=0,format=yuv420p[v]`,
    '-map', '[v]',
    '-an',
    '-c:v', 'libvpx-vp9',
    '-deadline', 'realtime',
    '-cpu-used', '8',
    '-b:v', '0',
    '-crf', '42',
    videoPath,
  );
  const result = await runCommand('ffmpeg', args, { allowFailure: true, timeoutMs: 160000 }).catch(() => null);
  if (!result || result.code !== 0 || !(await exists(videoPath))) {
    makeCheck(checks, 'source.repo-screenshot-video', 'Repo screenshot walkthrough video generated from real screenshots', false, {
      stderr: result?.stderr?.slice(-1200) || 'ffmpeg failed',
    }, 'warn');
    return { media: [], artifacts };
  }

  artifacts.videos.push(videoPath);
  const stat = await fs.stat(videoPath).catch(() => null);
  if (!stat || stat.size > 2_300_000) {
    makeCheck(checks, 'source.repo-screenshot-video', 'Repo screenshot walkthrough video kept as artifact only because it is too large to embed', true, {
      bytes: stat?.size || 0,
    }, 'warn');
    return { media: [], artifacts };
  }

  const buffer = await fs.readFile(videoPath);
  const media = [{
    type: 'video',
    url: `data:video/webm;base64,${buffer.toString('base64')}`,
    caption: `${title} visuel gennemgang af repoets produktskærme`,
    alt: `${title} screenshotbaseret videogennemgang`,
  }];
  makeCheck(checks, 'source.repo-screenshot-video', 'Repo screenshot walkthrough video generated from real screenshots', true, {
    images: usable.length,
    bytes: stat.size,
  });
  return { media, artifacts };
}

async function performGuidedFlow(page, baseUrl, targets) {
  await gotoAndSettle(page, baseUrl);
  await page.mouse.move(720, 520).catch(() => {});
  await page.waitForTimeout(400);
  await scrollToUsefulSection(page).catch(() => {});
  await page.waitForTimeout(900);
  await page.mouse.wheel(0, 650).catch(() => {});
  await page.waitForTimeout(700);
  for (const target of targets.slice(0, 2)) {
    await gotoAndSettle(page, target.url).catch(() => {});
    await page.waitForTimeout(500);
    await scrollToUsefulSection(page).catch(() => {});
    await page.waitForTimeout(900);
  }
}

async function captureBrowserProductMedia(browser, sourceUrl, title, outputDir, checks, options = {}) {
  const {
    prefix = 'source-product',
    portfolioEligible = true,
    maxImages = 4,
  } = options;
  const screenshotsDir = path.join(outputDir, 'screenshots');
  const videosDir = path.join(outputDir, 'videos');
  const rawVideoDir = path.join(videosDir, 'raw');
  await fs.mkdir(screenshotsDir, { recursive: true });
  await fs.mkdir(rawVideoDir, { recursive: true });

  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    recordVideo: { dir: rawVideoDir, size: { width: 960, height: 600 } },
  });
  const page = await context.newPage();
  const artifacts = { screenshots: [], videos: [], consoleErrors: [], pageErrors: [], sourceUrl };
  const media = [];
  let thumbnailDataUrl = null;
  let targets = [];
  const capturedTargets = [];
  let captured = false;
  page.on('console', msg => {
    if (msg.type() === 'error') artifacts.consoleErrors.push(msg.text());
  });
  page.on('pageerror', error => artifacts.pageErrors.push(error.message));

  try {
    await gotoAndSettle(page, sourceUrl);
    let state = await inspectPageState(page);
    if (state.loginOnly) {
      makeCheck(checks, `browser.${prefix}.quality`, 'Source rendered only a login wall, not portfolio media', false, { sourceUrl }, 'warn');
    } else if (state.errorPage) {
      makeCheck(checks, `browser.${prefix}.quality`, 'Source rendered an application error page, not portfolio media', false, { sourceUrl, state }, 'warn');
    } else if (state.blankish) {
      makeCheck(checks, `browser.${prefix}.quality`, 'Source rendered too little visible product UI for portfolio media', false, { sourceUrl, state }, 'warn');
    } else {
      targets = await discoverCaptureTargets(page, sourceUrl, 6);
      const orderedTargets = [
        { url: sourceUrl, label: state.h1 || 'forside', score: 999 },
        ...targets,
      ];
      const visited = new Set();
      let shotIndex = 1;
      for (const target of orderedTargets) {
        if (media.length >= maxImages && portfolioEligible) break;
        const key = target.url.replace(/\/$/, '');
        if (visited.has(key)) continue;
        visited.add(key);
        await gotoAndSettle(page, target.url);
        state = await inspectPageState(page);
        if (state.loginOnly || state.emptyCart || state.accountOnly || state.errorPage || state.blankish) continue;
        const sourceKey = sourceUrl.replace(/[#?].*$/, '').replace(/\/$/, '');
        const targetKey = target.url.replace(/[#?].*$/, '').replace(/\/$/, '');
        const primaryView = sourceKey === targetKey;
        const label = captureTargetLabel(primaryView ? (state.h1 || target.label || 'produktvisning') : (target.label || state.h1 || 'produktvisning'));
        const firstItem = await addViewportMedia(
          page,
          screenshotsDir,
          media,
          artifacts,
          `${prefix}-${shotIndex}-${label}`,
          shotIndex === 1 ? `${title} forside / primær produktvisning` : `${title}: ${label}`,
          `${title} ${label}`,
          portfolioEligible,
        );
        if (firstItem && !thumbnailDataUrl) thumbnailDataUrl = firstItem.url;
        captured = true;
        capturedTargets.push(target);
        shotIndex += 1;
        if ((state.scrollHeight > state.viewportHeight * 1.45 || state.cards >= 3) && media.length < maxImages) {
          await scrollToUsefulSection(page);
          await page.waitForTimeout(500);
          const detailLabel = captureTargetLabel(await currentViewportHeading(page, label));
          await addViewportMedia(
            page,
            screenshotsDir,
            media,
            artifacts,
            `${prefix}-${shotIndex}-${detailLabel}-detail`,
            `${title}: ${detailLabel} med flere detaljer`,
            `${title} detaljevisning`,
            portfolioEligible,
          );
          shotIndex += 1;
        }
      }
      if (portfolioEligible && media.filter(item => item.type !== 'video').length < 2 && media.length < maxImages) {
        const inputState = await fillPrimaryInputForCapture(page);
        if (inputState) {
          await page.waitForTimeout(300);
          await addViewportMedia(
            page,
            screenshotsDir,
            media,
            artifacts,
            `${prefix}-${shotIndex}-input-flow`,
            `${title}: input-flow med udfyldt felt`,
            `${title} input-flow`,
            portfolioEligible,
          );
          shotIndex += 1;
        }
      }
      const videoTargets = capturedTargets
        .filter(target => target.url.replace(/[#?].*$/, '').replace(/\/$/, '') !== sourceUrl.replace(/[#?].*$/, '').replace(/\/$/, ''))
        .slice(0, 3);
      await performGuidedFlow(page, sourceUrl, videoTargets);
      makeCheck(checks, `browser.${prefix}.media`, 'Relevant product screenshots and guided browser flow captured', captured, {
        sourceUrl,
        targets: targets.slice(0, 4).map(target => ({ url: target.url, label: target.label, score: target.score })),
        screenshots: artifacts.screenshots.length,
        embeddedMedia: media.length,
      }, captured ? 'error' : 'warn');
    }
  } finally {
    const video = page.video();
    await context.close();
    if (video) {
      const rawPath = path.join(videosDir, `${prefix}-raw.webm`);
      const compactPath = path.join(videosDir, `${prefix}-guided.webm`);
      await video.saveAs(rawPath).catch(() => {});
      if (await exists(rawPath)) {
        artifacts.videos.push(rawPath);
        const embedPath = await compactVideoForEmbedding(rawPath, compactPath);
        if (embedPath !== rawPath) artifacts.videos.push(embedPath);
        const stat = await fs.stat(embedPath).catch(() => null);
        if (portfolioEligible && media.length && stat && stat.size <= 2_300_000) {
          const buffer = await fs.readFile(embedPath);
          media.push({
            type: 'video',
            url: `data:video/webm;base64,${buffer.toString('base64')}`,
            caption: `${title} kort guidet browserflow`,
            alt: `${title} demovideo`,
          });
        }
      }
    }
  }

  return { media, artifacts, thumbnailDataUrl, captured, targets };
}

async function collectRepoMedia(repoDir, title, checks) {
  const find = await runCommand('find', ['.', '-type', 'f'], { cwd: repoDir, allowFailure: true });
  const candidates = find.stdout
    .split('\n')
    .map(line => line.trim().replace(/^\.\//, ''))
    .filter(file => /\.(png|jpe?g|webp)$/i.test(file))
    .map(file => ({ file, score: scoreMediaCandidate(file) }))
    .filter(item => item.score >= 45)
    .sort((a, b) => b.score - a.score)
    .slice(0, 10);

  const media = [];
  const artifacts = { screenshots: [] };
  for (const { file } of candidates) {
    const absolute = path.join(repoDir, file);
    const stat = await fs.stat(absolute).catch(() => null);
    if (!stat || stat.size < 8_000 || stat.size > 2_200_000) continue;
    const buffer = await fs.readFile(absolute);
    const mime = mediaMimeFor(file, buffer);
    const dimensions = imageDimensions(buffer, mime);
    if (!mime || !isUsefulImageSize(dimensions)) continue;
    media.push({
      type: 'image',
      url: `data:${mime};base64,${buffer.toString('base64')}`,
      caption: captionForMedia(file, title),
      alt: `${title} screenshot fra ${file}`,
    });
    artifacts.screenshots.push(absolute);
    if (media.length >= 5) break;
  }

  makeCheck(checks, 'source.repo-media', 'Real screenshot/image assets discovered in repository', media.length > 0, {
    count: media.length,
    files: candidates.map(item => item.file).slice(0, 5),
  }, media.length > 0 ? 'error' : 'warn');

  return { media, artifacts };
}

async function findRunnableWebApp(repoDir) {
  const find = await runCommand('find', ['.', '-path', '*/node_modules', '-prune', '-o', '-name', 'package.json', '-type', 'f', '-print'], { cwd: repoDir, allowFailure: true });
  const packageFiles = find.stdout
    .split('\n')
    .map(line => line.trim().replace(/^\.\//, ''))
    .filter(Boolean)
    .sort((a, b) => {
      const score = file => (file === 'package.json' ? 20 : 0) + (/apps\/web\/package\.json$/.test(file) ? 15 : 0) - file.split('/').length;
      return score(b) - score(a);
    });

  for (const file of packageFiles) {
    const json = JSON.parse(await readIfPresent(repoDir, file) || '{}');
    const dev = json.scripts?.dev || '';
    const start = json.scripts?.start || '';
    const scriptText = /vite|next|react-scripts|astro|svelte-kit/i.test(dev) ? dev : (/vite|next|react-scripts|astro|svelte-kit/i.test(start) ? start : '');
    const script = scriptText === dev && scriptText ? 'dev' : (scriptText ? 'start' : null);
    if (!script) continue;
    return {
      packageFile: file,
      cwd: path.join(repoDir, path.dirname(file)),
      workspaceName: json.name || null,
      script,
      framework: /next/i.test(scriptText) ? 'next' : (/react-scripts/i.test(scriptText) ? 'react-scripts' : 'standard'),
      commandLabel: `${json.name || path.dirname(file) || 'root'}:${script}`,
    };
  }
  return null;
}

function spawnManaged(command, args, options = {}) {
  const child = spawn(command, args, {
    cwd: options.cwd,
    env: { ...process.env, ...(options.env || {}) },
    detached: true,
    shell: false,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const state = { child, stdout: '', stderr: '', exited: false, code: null };
  child.stdout.on('data', chunk => { state.stdout += chunk.toString(); });
  child.stderr.on('data', chunk => { state.stderr += chunk.toString(); });
  child.on('close', code => { state.exited = true; state.code = code; });
  return state;
}

async function stopManaged(state) {
  if (!state) return;
  await signalManagedProcessGroup(state, 'SIGTERM');
  await new Promise(resolve => setTimeout(resolve, 1200));
  if (!state.exited) await signalManagedProcessGroup(state, 'SIGKILL');
}

async function signalManagedProcessGroup(state, signal) {
  if (!state?.child?.pid) return;
  try {
    process.kill(-state.child.pid, signal);
  } catch {
    await killProcessTree(state.child.pid, signal);
  }
}

async function killProcessTree(pid, signal) {
  if (!pid) return;
  const children = await runCommand('pgrep', ['-P', String(pid)], { allowFailure: true, timeoutMs: 5000 }).catch(() => null);
  for (const child of (children?.stdout || '').split('\n').map(line => Number(line.trim())).filter(Boolean)) {
    await killProcessTree(child, signal);
  }
  try {
    process.kill(pid, signal);
  } catch {}
}

function isSafeLocalDatabaseUrl(value) {
  try {
    const url = new URL(String(value || ''));
    return ['localhost', '127.0.0.1', '::1'].includes(url.hostname) || url.protocol === 'file:';
  } catch {
    return false;
  }
}

async function runLocalSetupIfSafe(repoDir, candidate, packageManager, workspaceSelector, rootJson, checks) {
  const dbUrl = process.env.DATABASE_URL || '';
  if (!isSafeLocalDatabaseUrl(dbUrl)) return;
  const candidateJson = JSON.parse(await readIfPresent(repoDir, candidate.packageFile) || '{}');
  const target = rootJson.scripts?.setup
    ? { cwd: repoDir, args: ['run', 'setup'], label: 'root setup' }
    : (candidateJson.scripts?.setup
      ? {
        cwd: packageManager === 'npm' ? (rootJson.workspaces ? repoDir : candidate.cwd) : repoDir,
        args: packageManager === 'pnpm'
          ? ['--filter', workspaceSelector, 'run', 'setup']
          : (packageManager === 'yarn'
            ? ['workspace', workspaceSelector, 'run', 'setup']
            : ['run', 'setup', ...(rootJson.workspaces ? ['-w', workspaceSelector] : [])]),
        label: `${workspaceSelector} setup`,
      }
      : null);
  if (!target) return;
  const setup = await runCommand(packageManager, target.args, {
    cwd: target.cwd,
    timeoutMs: 240000,
    allowFailure: true,
  });
  makeCheck(checks, 'source.local-app-setup', 'Local demo/setup script ran against a localhost database before capture', setup.code === 0, {
    command: `${packageManager} ${target.args.join(' ')}`,
    label: target.label,
    stderr: setup.stderr.slice(-1400),
    stdout: setup.stdout.slice(-1400),
  }, setup.code === 0 ? 'error' : 'warn');
}

async function captureLocalRepoAppMedia(repoDir, title, outputDir, checks, headed) {
  const candidate = await findRunnableWebApp(repoDir);
  if (!candidate) {
    makeCheck(checks, 'source.local-app-detect', 'No recognizable runnable frontend app found for local capture', false, {}, 'warn');
    return captureLocalPythonRepoAppMedia(repoDir, title, outputDir, checks, headed);
  }

  const rootPackage = path.join(repoDir, 'package.json');
  const rootJson = await exists(rootPackage) ? JSON.parse(await readIfPresent(repoDir, 'package.json') || '{}') : {};
  const rootHasWorkspaces = Boolean(rootJson.workspaces);
  const useWorkspace = rootHasWorkspaces && candidate.cwd !== repoDir;
  const installCwd = (await exists(rootPackage)) && (rootHasWorkspaces || candidate.cwd === repoDir) ? repoDir : candidate.cwd;
  const rootPackageManager = String(rootJson.packageManager || '');
  const packageManager = rootPackageManager.startsWith('pnpm') || await exists(path.join(repoDir, 'pnpm-lock.yaml'))
    ? 'pnpm'
    : (rootPackageManager.startsWith('yarn') || await exists(path.join(repoDir, 'yarn.lock')) ? 'yarn' : 'npm');
  const installArgs = packageManager === 'npm'
    ? ['install', '--silent', '--ignore-scripts']
    : (packageManager === 'pnpm' ? ['install', '--ignore-scripts'] : ['install', '--ignore-scripts']);
  const install = await runCommand(packageManager, installArgs, { cwd: installCwd, timeoutMs: 240000, allowFailure: true });
  makeCheck(checks, 'source.local-app-install', 'Runnable frontend dependencies installed for local capture', install.code === 0, {
    cwd: installCwd,
    packageManager,
    stderr: install.stderr.slice(-1200),
  }, install.code === 0 ? 'error' : 'warn');
  if (install.code !== 0) return { media: [], artifacts: { screenshots: [], videos: [] } };

  const port = await getFreePort();
  const frameworkArgs = candidate.framework === 'next'
    ? ['--hostname', '127.0.0.1', '--port', String(port)]
    : (candidate.framework === 'react-scripts' ? [] : ['--host', '127.0.0.1', '--port', String(port)]);
  const workspaceSelector = candidate.workspaceName || path.dirname(candidate.packageFile);
  await runLocalSetupIfSafe(repoDir, candidate, packageManager, workspaceSelector, rootJson, checks);
  const extraArgs = packageManager === 'npm'
    ? (frameworkArgs.length ? ['--', ...frameworkArgs] : [])
    : frameworkArgs;
  const devArgs = (() => {
    if (packageManager === 'pnpm' && useWorkspace) return ['--filter', workspaceSelector, 'run', candidate.script, ...extraArgs];
    if (packageManager === 'yarn' && useWorkspace) return ['workspace', workspaceSelector, 'run', candidate.script, ...extraArgs];
    if (useWorkspace) return ['run', candidate.script, '-w', workspaceSelector, ...extraArgs];
    return ['run', candidate.script, ...extraArgs];
  })();
  const app = spawnManaged(packageManager, devArgs, {
    cwd: useWorkspace ? repoDir : candidate.cwd,
    env: {
      HOST: '127.0.0.1',
      PORT: String(port),
      AUTH_SECRET: process.env.AUTH_SECRET || 'mast3kmedia-local-capture-secret',
      NEXTAUTH_URL: process.env.NEXTAUTH_URL || `http://127.0.0.1:${port}`,
    },
  });
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    await waitForHttp(baseUrl, 45000, app);
  } catch (error) {
    makeCheck(checks, 'source.local-app-start', 'Runnable frontend app started for local capture', false, {
      command: `${packageManager} ${devArgs.join(' ')}`,
      packageManager,
      stdout: app.stdout.slice(-1600),
      stderr: app.stderr.slice(-1600),
      error: error.message,
    }, 'warn');
    await stopManaged(app);
    return { media: [], artifacts: { screenshots: [], videos: [] } };
  }

  const playwright = await ensurePlaywright(outputDir, checks);
  const browser = await launchChromium(playwright.chromium, outputDir, headed);
  try {
    const capture = await captureBrowserProductMedia(browser, baseUrl, title, outputDir, checks, {
      prefix: 'source-local-app',
      portfolioEligible: true,
      maxImages: 4,
    });
    makeCheck(checks, 'source.local-app-media', 'Runnable local frontend captured as real product media', capture.media.length > 0, {
      baseUrl,
      command: candidate.commandLabel,
      media: capture.media.length,
      screenshots: capture.artifacts.screenshots.length,
      videos: capture.artifacts.videos.length,
    }, capture.media.length > 0 ? 'error' : 'warn');
    return { media: capture.media, artifacts: capture.artifacts };
  } catch (error) {
    makeCheck(checks, 'source.local-app-media', 'Runnable local frontend captured as real product media', false, {
      error: error.message,
      baseUrl,
    }, 'warn');
    return { media: [], artifacts: { screenshots: [], videos: [] } };
  } finally {
    await browser.close();
    await stopManaged(app);
  }
}

async function findRunnablePythonWebApp(repoDir) {
  const files = await listRepoFiles(repoDir);
  const candidates = ['run.py', 'app.py', 'main.py', 'wsgi.py'].filter(file => files.includes(file));
  for (const file of candidates) {
    const source = await readIfPresent(repoDir, file);
    if (!/from flask import|import flask|Flask\(/i.test(source)) continue;
    const hasFactory = /def\s+create_app\s*\(/.test(source);
    return {
      file,
      appTarget: hasFactory ? `${file.replace(/\.py$/, '')}:create_app` : file.replace(/\.py$/, ''),
      routes: [
        '/app1/',
        '/catalog',
        '/chat',
        '/about',
        '/support',
        '/min-laering',
        '/',
      ],
    };
  }
  return null;
}

async function captureLocalPythonRepoAppMedia(repoDir, title, outputDir, checks, headed) {
  const candidate = await findRunnablePythonWebApp(repoDir);
  if (!candidate) {
    makeCheck(checks, 'source.local-python-app-detect', 'No recognizable runnable Python/Flask app found for local capture', false, {}, 'warn');
    return { media: [], artifacts: { screenshots: [], videos: [] } };
  }

  const venvDir = path.join(outputDir, 'tools', 'python-venv');
  const python = process.platform === 'win32' ? path.join(venvDir, 'Scripts', 'python.exe') : path.join(venvDir, 'bin', 'python');
  const pip = process.platform === 'win32' ? path.join(venvDir, 'Scripts', 'pip.exe') : path.join(venvDir, 'bin', 'pip');
  const venv = await runCommand('python3', ['-m', 'venv', venvDir], { timeoutMs: 120000, allowFailure: true });
  if (venv.code !== 0) {
    makeCheck(checks, 'source.local-python-app-venv', 'Python virtualenv created for Flask capture', false, { stderr: venv.stderr.slice(-1200) }, 'warn');
    return { media: [], artifacts: { screenshots: [], videos: [] } };
  }

  const requirements = path.join(repoDir, 'requirements.txt');
  let install = await runCommand(pip, ['install', '-q', '-r', requirements], { cwd: repoDir, timeoutMs: 300000, allowFailure: true });
  if (install.code !== 0) {
    install = await runCommand(pip, [
      'install', '-q',
      'Flask', 'PyMySQL', 'python-dotenv', 'requests', 'openai',
      'fuzzywuzzy', 'python-Levenshtein', 'bleach', 'PyJWT', 'redis',
    ], { cwd: repoDir, timeoutMs: 240000, allowFailure: true });
  }
  makeCheck(checks, 'source.local-python-app-install', 'Python/Flask dependencies installed for local capture', install.code === 0, {
    appTarget: candidate.appTarget,
    stderr: install.stderr.slice(-1400),
  }, install.code === 0 ? 'error' : 'warn');
  if (install.code !== 0) return { media: [], artifacts: { screenshots: [], videos: [] } };

  const port = await getFreePort();
  const env = {
    SANDBOX: '1',
    SECRET_KEY: process.env.SECRET_KEY || 'mast3kmedia-local-capture-secret',
    MYSQL_HOST: process.env.MYSQL_HOST || '127.0.0.1',
    MYSQL_USER: process.env.MYSQL_USER || 'mast3kmedia',
    MYSQL_PASSWORD: process.env.MYSQL_PASSWORD || 'mast3kmedia',
    MYSQL_DB: process.env.MYSQL_DB || 'mast3kmedia',
    FLASK_APP: candidate.appTarget,
  };
  const app = spawnManaged(python, ['-m', 'flask', 'run', '--host', '127.0.0.1', '--port', String(port)], {
    cwd: repoDir,
    env,
  });
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    await waitForHttp(baseUrl, 45000, app);
  } catch (error) {
    makeCheck(checks, 'source.local-python-app-start', 'Python/Flask app started for local capture', false, {
      command: `${python} -m flask run --host 127.0.0.1 --port ${port}`,
      stdout: app.stdout.slice(-1600),
      stderr: app.stderr.slice(-1600),
      error: error.message,
    }, 'warn');
    await stopManaged(app);
    return { media: [], artifacts: { screenshots: [], videos: [] } };
  }

  try {
    const routes = candidate.routes.map(route => `${baseUrl}${route}`);
    const capture = await captureSourceMedia(routes, outputDir, checks, headed, title);
    makeCheck(checks, 'source.local-python-app-media', 'Runnable Python/Flask app captured as real product media', capture.media.length > 0, {
      baseUrl,
      routes: candidate.routes,
      media: capture.media.length,
      screenshots: capture.artifacts.screenshots.length,
      videos: capture.artifacts.videos.length,
    }, capture.media.length > 0 ? 'error' : 'warn');
    return { media: capture.media, artifacts: capture.artifacts };
  } finally {
    await stopManaged(app);
  }
}

function htmlVisibleTextLength(html) {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&[a-z0-9#]+;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .length;
}

function scoreStaticHtmlCandidate(file, html) {
  const lowerFile = file.toLowerCase();
  const lowerHtml = String(html || '').toLowerCase();
  const textLength = htmlVisibleTextLength(html);
  if (/(^|\/)(node_modules|\.next|dist|build|coverage|vendor)\//.test(lowerFile)) return -100;
  if (/(^|\/)(base|layout|partial|template|email|error|404)\.html?$/.test(lowerFile)) return -30;
  if (/<div[^>]+id=["']root["'][^>]*>\s*<\/div>/i.test(html) && htmlVisibleTextLength(html) < 220) return -80;
  if (textLength < 220 && !/<(img|video)\b/i.test(html)) return -80;

  let score = 0;
  if (/landing|showcase|marketing|packaging|public|site|demo/.test(lowerFile)) score += 45;
  if (/\/index\.html?$/.test(lowerFile)) score += 8;
  if (/<main|<section|<article|<h1/i.test(html)) score += 20;
  if (/deploy|dashboard|catalog|course|booking|preview|portfolio|agent|analytics|chat|support|pricing|features/i.test(lowerHtml)) score += 30;
  if (textLength > 900) score += 35;
  else if (textLength > 420) score += 18;
  else score -= 20;
  if ((lowerHtml.match(/<a\b/g) || []).length >= 2) score += 8;
  if ((lowerHtml.match(/<section\b/g) || []).length >= 2) score += 8;
  return score;
}

async function findStaticProductHtml(repoDir) {
  const files = await listRepoFiles(repoDir);
  const candidates = [];
  for (const file of files.filter(item => /\.html?$/i.test(item)).slice(0, 80)) {
    const html = await readIfPresent(repoDir, file);
    const score = scoreStaticHtmlCandidate(file, html);
    if (score > 45) candidates.push({ file, score });
  }
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0] || null;
}

async function captureLocalStaticHtmlMedia(repoDir, title, outputDir, checks, headed) {
  const candidate = await findStaticProductHtml(repoDir);
  if (!candidate) {
    makeCheck(checks, 'source.local-static-html-detect', 'No useful static product/landing HTML found for capture', false, {}, 'warn');
    return { media: [], artifacts: { screenshots: [], videos: [] } };
  }
  const filePath = path.join(repoDir, candidate.file);
  const sourceUrl = pathToFileURL(filePath).href;
  const capture = await captureSourceMedia([sourceUrl], outputDir, checks, headed, title);
  makeCheck(checks, 'source.local-static-html-media', 'Static product/landing HTML captured as real product media', capture.media.length > 0, {
    file: candidate.file,
    score: candidate.score,
    media: capture.media.length,
    screenshots: capture.artifacts.screenshots.length,
    videos: capture.artifacts.videos.length,
  }, capture.media.length > 0 ? 'error' : 'warn');
  return { media: capture.media, artifacts: capture.artifacts };
}

function isIgnoredRepoFile(file) {
  return /(^|\/)(node_modules|\.next|dist|build|coverage|\.git|__pycache__|venv|\.venv|vendor)\//.test(file)
    || /(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?)$/.test(file)
    || /\.(png|jpe?g|gif|webp|ico|mp4|webm|mov|pdf|zip)$/i.test(file);
}

async function readIfPresent(repoDir, relativePath) {
  const filePath = path.join(repoDir, relativePath);
  if (!(await exists(filePath))) return '';
  return readText(filePath).catch(() => '');
}

function firstParagraph(text) {
  return String(text)
    .split(/\n\s*\n/)
    .map(block => block.replace(/^#+\s+.*/gm, '').replace(/```[\s\S]*?```/g, '').trim())
    .find(block => block.length > 80 && !block.startsWith('-')) || '';
}

function normalizeHeading(value) {
  return String(value)
    .replace(/^#{1,6}\s+/, '')
    .replace(/[*_`~]/g, '')
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function extractSection(text, heading) {
  const lines = String(text).split(/\r?\n/);
  const wanted = normalizeHeading(heading);
  let collecting = false;
  let startLevel = null;
  const collected = [];

  for (const line of lines) {
    const headingMatch = line.match(/^(#{1,6})\s+/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const normalized = normalizeHeading(line);
      if (collecting && level <= startLevel) break;
      if (!collecting && (normalized === wanted || normalized.includes(wanted))) {
        collecting = true;
        startLevel = level;
        continue;
      }
    }
    if (collecting) collected.push(line);
  }

  return collected.join('\n').trim();
}

function extractBullets(text, max = 12) {
  const bullets = [];
  const re = /^\s*[-*]\s+(?:\*\*)?([^:\n*]+)(?:\*\*)?:?\s*(.*)$/gm;
  let match;
  while ((match = re.exec(text)) && bullets.length < max) {
    const title = match[1].trim();
    const rest = match[2].trim();
    if (title.length > 2) bullets.push(rest ? `${title}: ${rest}` : title);
  }
  return bullets;
}

function extractTableRows(text, max = 12) {
  const rows = [];
  for (const line of String(text).split(/\r?\n/)) {
    if (!line.trim().startsWith('|') || /^ *\|? *-+/.test(line)) continue;
    const cells = line.split('|').map(cell => cell.replace(/[*_`]/g, '').trim()).filter(Boolean);
    if (cells.length >= 2 && !/^module|area|var|field$/i.test(cells[0]) && rows.length < max) {
      rows.push(`${cells[0]}: ${cells.slice(1).join(' ')}`);
    }
  }
  return rows;
}

function extractLiveUrl(text, target) {
  const { owner, repo } = repoParts(target);
  const repoNeedle = String(repo || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const ownerNeedle = String(owner || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const source = String(text);
  const candidates = [...source.matchAll(/https?:\/\/[^\s)>"']+/g)]
    .map(match => {
      const url = match[0].replace(/[`.,;)\]]+$/, '');
      const start = Math.max(0, match.index - 140);
      const end = Math.min(source.length, match.index + url.length + 140);
      return { url, context: source.slice(start, end) };
    });
  const filtered = candidates.filter(({ url, context }) => {
    const lower = url.toLowerCase();
    const contextLower = context.toLowerCase();
    return validPublicUrl(url)
      && !isDeploymentManagementUrl(url)
      && !lower.includes('github.com')
      && !lower.includes('stripe.com')
      && !lower.includes('api.openai.com')
      && !lower.includes('trello.com/app-key')
      && !lower.includes('yourdomain.')
      && !lower.includes('your-host')
      && !lower.includes('your_token')
      && !lower.includes('example.')
      && !lower.includes('/stripe/webhook')
      && !lower.includes('/.well-known/acme-challenge')
      && !url.includes('${')
      && !url.includes('<')
      && !url.includes('>')
      && !lower.includes('pythonanywhere.com/user')
      && !lower.includes('localhost')
      && !lower.includes('127.0.0.1')
      && !/(example|sample|mock|test url|testurl|target url|input url|e\.g\.|for example|placeholder|few-shot|minimal site)/i.test(contextLower);
  });
  const scored = filtered.map(({ url, context }) => {
    const parsed = new URL(url);
    const normalized = url.toLowerCase().replace(/[^a-z0-9]/g, '');
    const host = parsed.hostname.toLowerCase();
    const contextLower = context.toLowerCase();
    let score = 0;
    if (repoNeedle && normalized.includes(repoNeedle)) score += 80;
    if (ownerNeedle && normalized.includes(ownerNeedle)) score += 25;
    if (/(^|\.)((vercel|netlify|railway|render|fly|pages|surge)\.(app|com|dev|sh)|pythonanywhere\.com)$/i.test(host)) score += 45;
    if (/(live|production|deployed|deployment|homepage|frontend url|website|public url|site url|visit|open)/i.test(contextLower)) score += 45;
    if (/(api endpoint|webhook|callback|asset url|image url|article url|product url|profile url|backend api|cors)/i.test(contextLower)) score -= 80;
    return { url, score };
  }).filter(item => item.score >= 55)
    .sort((a, b) => b.score - a.score);
  if (scored.length) return scored[0].url;
  return owner && repo ? `https://github.com/${owner}/${repo}` : null;
}

async function fetchRepoMetadata(target) {
  const { owner, repo } = repoParts(target);
  if (!owner || !repo) return null;
  try {
    const res = await fetch(`https://api.github.com/repos/${owner}/${repo}`, {
      headers: { 'User-Agent': 'mast3kmedia-repo-case' },
    });
    if (!res.ok) return null;
    const data = await res.json();
    return {
      owner,
      repo,
      description: data.description || '',
      homepage: data.homepage || '',
      language: data.language || '',
      htmlUrl: data.html_url || `https://github.com/${owner}/${repo}`,
      topics: data.topics || [],
      pushedAt: data.pushed_at || '',
    };
  } catch {
    return null;
  }
}

function validPublicUrl(value) {
  try {
    const url = new URL(String(value || ''));
    return ['http:', 'https:'].includes(url.protocol)
      && Boolean(url.hostname)
      && !isDeploymentManagementUrl(value)
      && !/localhost|127\.0\.0\.1|example\.|yourdomain\.|your-host|your-|your_.*|your-railway-domain|railway-domain|your_token|api\.openai\.com|trello\.com\/app-key|\.well-known\/acme-challenge|<|>|\$\{|`/i.test(String(value));
  } catch {
    return false;
  }
}

function displayPackageName(name) {
  const map = new Map([
    ['next', 'Next.js'],
    ['react', 'React'],
    ['react-dom', 'React'],
    ['vite', 'Vite'],
    ['typescript', 'TypeScript'],
    ['tailwindcss', 'Tailwind CSS'],
    ['@tailwindcss/vite', 'Tailwind CSS'],
    ['@prisma/client', 'Prisma'],
    ['prisma', 'Prisma'],
    ['pg', 'PostgreSQL'],
    ['postgres', 'PostgreSQL'],
    ['sqlite', 'SQLite'],
    ['sqlite3', 'SQLite'],
    ['better-sqlite3', 'SQLite'],
    ['express', 'Express'],
    ['fastify', 'Fastify'],
    ['bullmq', 'BullMQ'],
    ['redis', 'Redis'],
    ['ioredis', 'Redis'],
    ['playwright', 'Playwright'],
    ['@playwright/test', 'Playwright'],
    ['zod', 'Zod'],
    ['@anthropic-ai/sdk', 'Anthropic SDK'],
    ['openai', 'OpenAI API'],
    ['ai', 'Vercel AI SDK'],
    ['@ai-sdk/openai', 'Vercel AI SDK'],
    ['@ai-sdk/anthropic', 'Vercel AI SDK'],
    ['@supabase/supabase-js', 'Supabase'],
    ['stripe', 'Stripe'],
    ['exceljs', 'ExcelJS'],
    ['pdf-lib', 'pdf-lib'],
    ['@react-pdf/renderer', 'PDF rendering'],
    ['lucide-react', 'Lucide React'],
    ['framer-motion', 'Framer Motion'],
    ['reveal.js', 'Reveal.js'],
    ['@modelcontextprotocol/sdk', 'MCP SDK'],
  ]);
  return map.get(name) || null;
}

function detectTechStack(files, docs, requirements, packageJsonTexts, metadata) {
  const stack = new Set();
  const addIf = (needle, label) => {
    if (docs.toLowerCase().includes(needle.toLowerCase())) stack.add(label);
  };

  if (metadata?.language) stack.add(metadata.language);
  if (files.some(file => file.endsWith('.py'))) stack.add('Python');
  if (files.some(file => /\.(ts|tsx)$/i.test(file))) stack.add('TypeScript');
  if (files.some(file => /\.(js|jsx|mjs)$/i.test(file))) stack.add('JavaScript');
  if (requirements.includes('Flask')) stack.add('Flask');
  if (requirements.includes('Django')) stack.add('Django');
  if (requirements.includes('FastAPI')) stack.add('FastAPI');
  if (requirements.includes('SQLAlchemy') || docs.includes('SQLAlchemy')) stack.add('SQLAlchemy');
  if (requirements.includes('stripe') || docs.toLowerCase().includes('stripe')) stack.add('Stripe');
  if (requirements.includes('Flask-Mail') || docs.includes('SMTP')) stack.add('Flask-Mail');
  if (requirements.toLowerCase().includes('reportlab') || docs.includes('ReportLab')) stack.add('ReportLab');
  if (requirements.includes('pytest')) stack.add('pytest');
  if (docs.includes('MySQL')) stack.add('MySQL');
  if (docs.includes('SQLite')) stack.add('SQLite');
  addIf('Tailwind', 'Tailwind CSS');
  addIf('HTMX', 'HTMX');
  addIf('Alpine.js', 'Alpine.js');
  addIf('FullCalendar', 'FullCalendar');
  addIf('DAWA', 'DAWA');
  addIf('Brevo', 'Brevo SMTP');
  addIf('Outlook', 'ICS Calendar');
  addIf('Google Calendar', 'ICS Calendar');
  addIf('Cloudflare Tunnel', 'Cloudflare Tunnel');
  addIf('GitHub webhooks', 'GitHub Webhooks');
  addIf('Trello REST', 'Trello API');
  addIf('Trello cards', 'Trello API');
  addIf('MCP', 'MCP');

  for (const packageJson of packageJsonTexts) {
    try {
      const pkg = JSON.parse(packageJson);
      for (const deps of [pkg.dependencies, pkg.devDependencies]) {
        for (const name of Object.keys(deps || {})) {
          const label = displayPackageName(name);
          if (label) stack.add(label);
        }
      }
    } catch {
      // Ignore malformed package.json.
    }
  }

  return [...stack].slice(0, 18);
}

function detectCategory(docs, stack) {
  const lower = docs.toLowerCase();
  if (lower.includes('self-hosted deploy') || lower.includes('hosting control plane') || lower.includes('reverse proxy')) return 'DevTools';
  if (lower.includes('course marketplace') || lower.includes('kursus-webshop') || lower.includes('stripe') || lower.includes('checkout') || lower.includes('cart') || lower.includes('webshop')) return 'E-commerce';
  if (lower.includes('lead-intelligence') || lower.includes('dashboard') || lower.includes('admin') || lower.includes('customer portal')) return 'SaaS';
  if (lower.includes('ai') || lower.includes('llm')) return 'AI';
  if (stack.includes('React') || stack.includes('Next.js') || stack.includes('Vite') || stack.includes('Flask')) return 'Web';
  return 'Software';
}

function detectTags(docs, stack, category) {
  const lower = docs.toLowerCase();
  const tags = new Set([category]);
  if (lower.includes('rental')) tags.add('Rental');
  if (lower.includes('booking')) tags.add('Booking');
  if (lower.includes('payment') || lower.includes('stripe')) tags.add('Payments');
  if (lower.includes('admin')) tags.add('Admin');
  if (lower.includes('calendar')) tags.add('Calendar');
  if (lower.includes('delivery')) tags.add('Delivery');
  if (lower.includes('email') || lower.includes('newsletter')) tags.add('Email');
  if (lower.includes('ai') || lower.includes('claude') || lower.includes('openai')) tags.add('AI');
  if (lower.includes('dashboard')) tags.add('Dashboard');
  if (lower.includes('deploy') || lower.includes('hosting') || lower.includes('reverse proxy')) tags.add('DevOps');
  if (lower.includes('trello')) tags.add('Trello');
  if (lower.includes('prompt')) tags.add('Prompt');
  if (lower.includes('lead') || lower.includes('opportunit')) tags.add('Leads');
  if (lower.includes('export')) tags.add('Export');
  if (lower.includes('pdf')) tags.add('PDF');
  if (lower.includes('screenshots') || lower.includes('screenshot')) tags.add('Screenshots');
  if (lower.includes('portfolio')) tags.add('Portfolio');
  if (lower.includes('mcp')) tags.add('MCP');
  if (lower.includes('course') || lower.includes('kursus')) tags.add('Kurser');
  for (const tech of stack.filter(item => ['Next.js', 'React', 'Flask', 'Express', 'Fastify', 'Prisma', 'Supabase'].includes(item)).slice(0, 3)) tags.add(tech);
  return [...tags].slice(0, 8).map(translateTag);
}

function classifyDomain(docs, title) {
  const lower = `${title}\n${docs}`.toLowerCase();
  if (lower.includes('github url') && lower.includes('report.md') && (lower.includes('deck.pdf') || lower.includes('screenshots'))) return 'repo-documentation';
  if (/(godot|gdscript|firstp|fps|gameplay|split-screen|weapon|level editor|snake|platformer|campaign|enemy locomotion)/i.test(lower)) return 'game';
  if (/(preview engine|demo preview|preview saas|mymetaview|multi-modal fusion|og meta|prerender)/i.test(lower)) return 'preview-engine';
  if (lower.includes('lead-intelligence') || lower.includes('funded startup work') || lower.includes('opportunity detail')) return 'lead-intelligence';
  if (lower.includes('self-hosted deploy') || lower.includes('hosting control plane') || lower.includes('reverse proxy')) return 'hosting-control-plane';
  if (lower.includes('trello cards') || lower.includes('delegation prompts')) return 'trello-prompts';
  if (/\bhr\b/i.test(lower) && (lower.includes('course_orders') || lower.includes('learning') || lower.includes('employee'))) return 'hr-learning';
  if ((lower.includes('futurematch') || lower.includes('course marketplace')) && (lower.includes('course') || lower.includes('kursus'))) return 'course-marketplace';
  if (lower.includes('mast3kmedia') && (lower.includes('portfolio') || lower.includes('admin ui') || lower.includes('mcp'))) return 'portfolio-cms';
  if (/(highendevent|eventudstyr|professionelt udstyr til fester|slush|popcorn|hoppeborg|udlejningsudstyr|lejeprodukter|borde og stole|foldestole)/i.test(lower)) return 'event-rental';
  if (lower.includes('rental') || lower.includes('udlejning')) return 'rental';
  if (/(robotklipper|havekongen|havelandet|havemåling|havemaaling|havekompagnon|plantepleje|danske haver|frø og planter|jord og gødning)/i.test(lower)) return 'garden-commerce';
  if (/(paperclipai|paperclip|agent adapter|adapter-claude|adapter-codex|agent control|control plane|task orchestration)/i.test(lower)) return 'agent-control-plane';
  if (/(open-codesign|codesign|claude design|design prompt|canvas|artifact exporter|pptxgen)/i.test(lower)) return 'design-collaboration';
  if (/(webshop|checkout|cart|kurv|payment|betaling|produktkatalog|products|e-commerce|ecommerce)/i.test(lower)) return 'ecommerce-platform';
  return 'generic';
}

function categoryForDomain(domain, fallback) {
  const overrides = {
    'repo-documentation': 'AI',
    'agent-control-plane': 'AI',
    'design-collaboration': 'AI',
    'preview-engine': 'SaaS',
    game: 'Game',
    'lead-intelligence': 'SaaS',
    'hosting-control-plane': 'DevTools',
    'trello-prompts': 'AI',
    'course-marketplace': 'E-commerce',
    'event-rental': 'E-commerce',
    'ecommerce-platform': 'E-commerce',
    'portfolio-cms': 'Web',
    'garden-commerce': 'E-commerce',
    'hr-learning': 'SaaS',
    rental: 'E-commerce',
  };
  return overrides[domain] || fallback;
}

function fallbackFeatureDaForDomain(domain) {
  const map = {
    'repo-documentation': [
      'repo-analyse fra GitHub URL',
      'Markdown-rapport med teknisk og produktmæssig opsummering',
      'HTML-præsentation og PDF-export',
      'Playwright-capture med screenshots og kort video',
    ],
    'agent-control-plane': [
      'agent- og opgavestyring på tværs af coding tools',
      'adaptere til lokale og eksterne agentmiljøer',
      'server, CLI og web-UI omkring samme datamodel',
      'konfiguration, status og eksekveringshistorik',
    ],
    'design-collaboration': [
      'AI-understøttet design- og artifact-workflow',
      'canvas, promptstruktur og eksportformater',
      'pakker til providers, runtime og UI',
      'dokumenteret designsystem og website',
    ],
    'preview-engine': [
      'preview- og renderflow for webindhold',
      'metadata, screenshots eller demo-output',
      'frontend til inspektion og redigering',
      'backend/API til generering eller prerendering',
    ],
    game: [
      'interaktiv gameplay-loop',
      'levels, assets og visuel feedback',
      'kamera, fysik eller kontrolsystemer',
      'test- eller valideringsscripts for spiloplevelsen',
    ],
    'lead-intelligence': [
      'kildestyring for offentlige muligheder',
      'discovery, deduplikering og scoring',
      'watchlists, lister, tags og reminders',
      'AI-assistance og eksport til arbejdsformater',
    ],
    'hosting-control-plane': [
      'GitHub-deploy med build logs',
      'reverse proxy, SSL og tunnel-understøttelse',
      'proces- og Docker-runtime med healthchecks',
      'databaser, secrets, backups og audit log',
    ],
    'trello-prompts': [
      'Trello board-analyse på tværs af lister og labels',
      'AI-vurdering af actionable cards',
      'manuelle overrides gemt pr. board',
      'prompt-generering pr. kort eller pr. liste',
    ],
    'course-marketplace': [
      'kursussider med udbytte, pris og sessioner',
      'dato- og lokationsvalg for kursusbooking',
      'bookingflow til tilmelding og forespørgsler',
      'adminstyring af kurser, kategorier, sessioner og bookinger',
    ],
    'event-rental': [
      'udstyrskatalog for events og fester',
      'datobaseret leje- og bookingflow',
      'kurv, betaling og kundeoplysninger',
      'adminstyring af produkter, lager, bookinger og kalender',
    ],
    'ecommerce-platform': [
      'produktkatalog og filtrering',
      'kurv, checkout og ordreflow',
      'adminstyring af produkter og indhold',
      'kunde- eller forespørgselsflow',
    ],
    'portfolio-cms': [
      'public company-site med ydelser og cases',
      'projekt-API med publicering, featured-status og sortering',
      'admin UI til casefelter, metrics og medier',
      'MCP-værktøjer til at styre portfolioindhold',
    ],
    'garden-commerce': [
      'havemåling og zoneværktøjer',
      'webshop, kurv og checkout',
      'AI-assistance til plantepleje og anbefalinger',
      'adminområder for produkter, ordrer og indhold',
    ],
    'hr-learning': [
      'kursusordrer og approval-flow',
      'HR-dashboard og company analytics',
      'GDPR, SSO og enterprise-konfiguration',
      'AI-rådgiver og rapportering',
    ],
    rental: [
      'produktkatalog og datobaseret booking',
      'kurv, checkout og betaling',
      'kundeportal og bookinghistorik',
      'adminstyring af produkter, kunder og status',
    ],
  };
  return map[domain] || [];
}

function narrativeForDomain(domain, title, category, stack, featuresDa, adminDa, integrationNames, testCount) {
  const stackDa = stack.slice(0, 6).join(', ') || 'projektets eksisterende stack';
  const featureText = daList(featuresDa.slice(0, 5), 'de centrale brugerflows');
  const adminText = daList(adminDa.slice(0, 4), 'admin- og backofficefunktioner');
  const integrations = daList(integrationNames, 'de dokumenterede integrationer');
  const tests = testCount ? ` Der er ${testCount} testfiler i repoet for dele af forretningslogikken.` : '';
  const titleKey = title.toLowerCase();
  const agentNarrative = titleKey.includes('paperlocal')
    ? {
      description: `${title} er en lokal Paperclip/PaperclipAI workspace med CLI, server, web-UI og adapterpakker til at køre coding agents fra egen maskine.`,
      longIntro: `${title} dokumenterer den lokale udviklings- og driftspakke omkring Paperclip: adaptere, CLI, server, UI og shared packages samlet i en workspace, der kan køres uden at splitte workflowet på tværs af værktøjer.`,
      challenge: 'Lokale agent-workflows bliver hurtigt svære at styre, når CLI, server, web-UI, adaptere og databasekontrakter udvikles hver for sig.',
      approachLead: `Løsningen er bygget med ${stackDa} og organiserer lokale adaptere, CLI, server, UI, databasepakker og delte typer som en samlet workspace.`,
    }
    : (titleKey.includes('papersrrv')
      ? {
        description: `${title} er et Paperclip server- og control-plane projekt med opgaver, adaptere, database og web-UI til agentiske udviklingsflows.`,
        longIntro: `${title} fokuserer på server- og kontrolfladen i Paperclip-universet, hvor agentopgaver, adaptere, API, datamodel og UI skal hænge sammen i et kontrollerbart flow.`,
        challenge: 'Når agentiske udviklingsopgaver skal køre på tværs af værktøjer, kræver det en serverflade der kan samle status, historik, adapterkontrakter og brugerhandlinger uden løse terminalsessioner.',
        approachLead: `Løsningen er bygget med ${stackDa} og samler server, database, adapterlag, web-UI og delte typer omkring opgaveflowet.`,
      }
      : {
        description: `${title} er en agent- og opgaveplatform til at styre coding tools, adaptere, serverflow og brugergrænseflade fra samme system.`,
        longIntro: `${title} samler kontrolflade, server, CLI og adaptere omkring agentiske workflows, så forskellige coding tools kan håndteres mere ensartet.`,
        challenge: 'Agentiske udviklingsværktøjer har forskellige processer, outputformater og konfigurationer. Projektet samler dem i et kontrollerbart workflow i stedet for løse terminalsessioner.',
        approachLead: `Løsningen er bygget med ${stackDa} og organiserer UI, server, database, CLI, adaptere og delte typer i adskilte moduler.`,
      });

  const narratives = {
    'repo-documentation': {
      description: `${title} er et værktøj, der omsætter et GitHub-repo til rapport, præsentation, PDF og browser-evidence med screenshots og video.`,
      longIntro: `${title} automatiserer den tunge del af teknisk projektdokumentation: et repo analyseres, køres igennem en pipeline og bliver til konkrete artefakter, der kan deles eller afleveres.`,
      challenge: 'Repo-dokumentation bliver hurtigt manuel, ujævn og svær at stole på, især når der både skal beskrives arkitektur, brugeroplevelse og faktisk browser-evidence.',
      approachLead: `Løsningen er bygget som en pipeline omkring ${stackDa}, hvor web-UI, worker, kø, capture-lag og render-lag er skilt ad.`,
    },
    'agent-control-plane': agentNarrative,
    'design-collaboration': {
      description: `${title} er et AI-understøttet design- og artifact-workflow med website, pakker, runtime og eksportfunktioner.`,
      longIntro: `${title} dokumenterer et system til at arbejde med prompts, canvas/artifacts, providers og eksportformater på tværs af en designorienteret kodebase.`,
      challenge: 'AI-genereret designarbejde kræver struktur omkring prompt, rendering, eksport, versionsspor og UI, ellers bliver output svært at gentage eller videreudvikle.',
      approachLead: `Løsningen er bygget med ${stackDa} og opdeler website, UI, core, providers, runtime og eksportører i separate pakker.`,
    },
    'preview-engine': {
      description: `${title} er en preview- og renderplatform til at generere, inspicere eller prerenderere webbaseret indhold og metadata.`,
      longIntro: `${title} arbejder med preview-kvalitet, renderede visninger, metadata og frontend/backend-flow omkring inspektion af webindhold.`,
      challenge: 'Preview- og metadataflows bliver hurtigt upålidelige, når HTML, visuel rendering, billeder og kontekst skal tolkes sammen.',
      approachLead: `Løsningen er bygget med ${stackDa} og organiserer preview-UI, API, renderlogik og dokumenterede kvalitetsforbedringer omkring samme pipeline.`,
    },
    game: {
      description: `${title} er et spilprojekt med gameplay, levels, assets og tekniske systemer til rendering, input og visuel feedback.`,
      longIntro: `${title} dokumenterer en spiloplevelse, hvor interaktion, baner, assets, kamera/fysik og performance skal fungere sammen i et samlet flow.`,
      challenge: 'Spilprojekter kræver, at styring, feedback, leveldesign, assets og performance hænger sammen, ellers føles oplevelsen ufærdig uanset hvor meget kode der findes.',
      approachLead: `Løsningen er bygget med ${stackDa} og organiserer gameplay, assets, levelstruktur, rendering og valideringsscripts omkring spillets kerneflow.`,
    },
    'lead-intelligence': {
      description: `${title} er en lead-intelligence platform til at finde, vurdere, gemme og eksportere finansierede muligheder og relevante offentlige kilder.`,
      longIntro: `${title} samler discovery, scoring, lister, AI-assistance og eksport i et arbejdsflow for en bruger, der løbende vurderer nye muligheder og frister.`,
      challenge: 'Relevante leads ligger spredt på offentlige sider, feeds, portaler og manuelle community-kilder. Uden scoring, deduplikering og struktur bliver hver vurdering tidskrævende og svær at gentage.',
      approachLead: `Løsningen er bygget med ${stackDa} og organiserer kilder, ingestion, scoring, AI-lag, eksport og dashboard som separate moduler.`,
    },
    'hosting-control-plane': {
      description: `${title} er en self-hosted deploy- og hostingplatform til egne maskiner med dashboard, GitHub-deploys, logs, routing og driftsoverblik.`,
      longIntro: `${title} giver en lokal maskine eller server et PaaS-lignende kontrolpanel, hvor projekter kan deployes, overvåges og routes uden at flytte driften til en ekstern hostingplatform.`,
      challenge: 'Egen hosting kræver normalt mange spredte beslutninger om Git, builds, processer, reverse proxy, SSL, logs, secrets og databaser. Projektet samler de dele i et operatørflow.',
      approachLead: `Løsningen er bygget med ${stackDa} og deler dashboard, API, runtime, routing, secrets, logs og databasefunktioner op i tydelige moduler.`,
    },
    'trello-prompts': {
      description: `${title} er en workflow-app, der omsætter Trello-kort til rene delegation prompts til agentiske coding tools.`,
      longIntro: `${title} hjælper med at gøre Trello-arbejde klar til AI-agentværktøjer ved at analysere board-struktur, finde actionable cards og generere prompts, der kan kopieres direkte videre.`,
      challenge: 'Trello-boards bruger forskellige lister, labels og arbejdsgange. Uden en oversættelse til klare prompts bliver delegation til coding agents manuel og let inkonsistent.',
      approachLead: `Løsningen er bygget med ${stackDa} og holder Trello-adgang, AI-providerlag, struktureret output, lokale overrides og UI adskilt.`,
    },
    'course-marketplace': {
      description: `${title} er en dansk kursus-webshop med kursussider, datoer/lokationer, bookingflow, admin og backend til kurser, sessioner og forespørgsler.`,
      longIntro: `${title} omsætter kursussalg til en digital købsoplevelse, hvor indhold, udbytte, datoer, lokationer, pladser og booking skal præsenteres anderledes end fysiske produkter.`,
      challenge: 'Et kursus er ikke en almindelig vare. Brugeren skal forstå udbytte, underviser, lokation, dato, pris og tilmelding, mens administratorer skal kunne håndtere katalog, sessioner og bookinger.',
      approachLead: `Løsningen kombinerer frontend-prototyper, admin UI og en backend omkring ${stackDa}, så kursuskatalog og bookingdata kan hænge sammen.`,
    },
    'event-rental': {
      description: `${title} er en event- og udlejningsplatform med katalog, datoer, kurv, booking og adminstyring af udstyr.`,
      longIntro: `${title} samler en udlejningsforretning for fest- og eventudstyr i et digitalt flow, hvor brugeren kan se udstyr, vælge produkter og gå videre mod booking.`,
      challenge: 'Eventudlejning skal koordinere produkter, datoer, lager, priser, kundeoplysninger og praktisk levering uden at gøre bestillingen tung for kunden.',
      approachLead: `Løsningen er bygget med ${stackDa} og opdeler public site, katalog, booking-/ordreflow, betaling og adminfunktioner i tydelige moduler.`,
    },
    'ecommerce-platform': {
      description: `${title} er en e-commerce platform med produktvisning, brugerflow, ordrelogik og dokumenterede backend- eller adminfunktioner.`,
      longIntro: `${title} omsætter et produkt- eller servicekatalog til en webbaseret købsoplevelse, hvor præsentation, filtrering, kurv og drift skal hænge sammen.`,
      challenge: 'E-commerce-projekter skal forbinde brugeroplevelse, produktdata, lager/ordrelogik og administration uden at miste overblik i koden.',
      approachLead: `Løsningen er bygget med ${stackDa} og organiserer produktflows, datahåndtering, admin eller backendlogik omkring de dokumenterede brugerrejser.`,
    },
    'portfolio-cms': {
      description: `${title} er et portfolio- og company-site med admin UI, projekt-API og MCP-understøttelse til at publicere cases og styre indhold.`,
      longIntro: `${title} samler brandsite, cases, admin, SQLite-backed API og MCP-workflow i en publicerbar platform til et digitalt bureau.`,
      challenge: 'Et professionelt bureau-site skal både sælge ydelser, vise cases og kunne opdateres hurtigt uden at miste kontrol over felter, publicering og kvalitet.',
      approachLead: `Løsningen er bygget med ${stackDa} og forbinder statiske frontend-sider, Express API, SQLite, admin UI og MCP-værktøjer.`,
    },
    'garden-commerce': {
      description: `${title} er en have- og webshopplatform med værktøjer til havemåling, robotklippervalg, plantepleje og ordreflow.`,
      longIntro: `${title} kombinerer e-commerce med interaktive haveværktøjer, så brugeren kan gå fra opmåling og anbefaling til produkter, kurv og checkout.`,
      challenge: 'Haveprodukter og robotklippere kræver mere kontekst end almindelige webshopvarer: areal, zoner, billeder, anbefalinger, pleje og valg skal hænge sammen.',
      approachLead: `Løsningen er bygget med ${stackDa} og samler produktflows, haveværktøjer, AI-assistance, checkout og admin i én frontend-kodebase.`,
    },
    'hr-learning': {
      description: `${title} er en HR- og læringsplatform med kursusordrer, AI-rådgiver, compliance, rapportering og enterprise-funktioner.`,
      longIntro: `${title} dokumenterer en omfattende backend til læring, HR-drift, ordreflow, dashboards, GDPR, notifikationer og AI-understøttet rådgivning.`,
      challenge: 'HR- og læringsflows kræver tenant-sikkerhed, roller, approvals, rapportering, kursusdata og compliance uden at blokere den daglige drift.',
      approachLead: `Løsningen er bygget med ${stackDa} og organiserer services for ordrer, dashboards, compliance, rapportering, AI og enterprise-konfiguration.`,
    },
    rental: {
      description: `${title} er en webplatform til udlejning med katalog, datobaseret booking, betaling, kundeportal og adminstyring.`,
      longIntro: `${title} samler en serviceforretning med udlejning, lager, datoer og betaling i et digitalt flow. Kunden kan gå fra produktvalg til booking, mens virksomheden får styr på drift, tilgængelighed og kommunikation.`,
      challenge: 'En udlejningsforretning skal koordinere produkter, datoer, lager, levering, depositum, betaling og kundekommunikation på samme tid.',
      approachLead: `Løsningen er bygget med ${stackDa} og opdeler public site, transaktionelle flows, kundeområde og admin i separate moduler.`,
    },
    generic: {
      description: `${title} er et ${category.toLowerCase()}-projekt bygget med ${stack.slice(0, 4).join(', ') || 'en specialbygget webstack'}.`,
      longIntro: `${title} omsætter et konkret produktbehov til en webbaseret løsning med tydelige brugerflows og vedligeholdbar kode.`,
      challenge: 'Projektet skulle samle produktidé, brugerflow, datahåndtering og drift i en løsning, der kan forstås, vedligeholdes og videreudvikles.',
      approachLead: `Løsningen er bygget med ${stack.slice(0, 8).join(', ') || 'en pragmatisk applikationsstack'} og organiseret omkring de dokumenterede brugerflows.`,
    },
  };

  const chosen = narratives[domain] || narratives.generic;
  const evidenceParagraph = adminDa.length
    ? `Repoet dokumenterer en løsning omkring ${stackDa}. Nøgleflows omfatter ${featureText}. På driftssiden dokumenterer repoet ${adminText}.`
    : `Repoet dokumenterer en løsning omkring ${stackDa}. Nøgleflows omfatter ${featureText}. Kodebase, routes, assets eller dokumentation er brugt som evidens for de viste flows.`;
  const longDescription = [
    chosen.longIntro,
    evidenceParagraph,
  ].join('\n\n');
  const approach = [
    chosen.approachLead,
    integrationNames.length ? `Dokumenterede integrationer eller centrale tekniske komponenter inkluderer ${integrations}.` : 'Kodebasen er organiseret omkring applikationsmoduler, services og dokumentation.',
    tests.trim() || 'Repoet indeholder dokumentation til opsætning, drift eller videreudvikling.',
  ].join(' ');

  return {
    description: chosen.description,
    longDescription,
    challenge: chosen.challenge,
    approach,
  };
}

async function analyzeRepo(repoDir, target, options) {
  let parts = repoParts(target);
  if (!parts.owner) {
    const remote = await runCommand('git', ['remote', 'get-url', 'origin'], { cwd: repoDir, allowFailure: true });
    if (remote.code === 0 && remote.stdout.trim()) parts = repoParts(remote.stdout.trim());
  }
  const repoTarget = parts.owner && parts.repo ? `https://github.com/${parts.owner}/${parts.repo}` : target;
  const metadata = await fetchRepoMetadata(repoTarget);
  const files = await listRepoFiles(repoDir);
  const readme = await readIfPresent(repoDir, 'README.md');
  const docCandidates = files.filter(file => /\.(md|txt)$/i.test(file)
    && !/^chats\//i.test(file)
    && (
      /^README/i.test(file)
      || /^docs\//i.test(file)
      || /explainer|project_status|status|deployment|plan|architecture|compliance|roadmap|guide|whitelabel|value|audit|readiness/i.test(file)
    )).slice(0, 10);
  const explainerCandidates = docCandidates.filter(file => file !== 'README.md');
  const extraDocs = [];
  for (const file of explainerCandidates) extraDocs.push((await readIfPresent(repoDir, file)).slice(0, 24000));
  const metadataDoc = metadata ? [
    metadata.description ? `Repository description: ${metadata.description}` : '',
    metadata.homepage ? `Repository homepage: ${metadata.homepage}` : '',
    metadata.topics?.length ? `Repository topics: ${metadata.topics.join(', ')}` : '',
  ].filter(Boolean).join('\n') : '';
  const docs = [metadataDoc, readme.slice(0, 30000), ...extraDocs].filter(Boolean).join('\n\n');
  const requirements = await readIfPresent(repoDir, 'requirements.txt');
  const packageFiles = files.filter(file => /(^|\/)package\.json$/i.test(file)).slice(0, 16);
  const packageJsonTexts = [];
  for (const file of packageFiles) packageJsonTexts.push(await readIfPresent(repoDir, file));
  const stack = detectTechStack(files, docs, requirements, packageJsonTexts, metadata);
  const title = titleFromRepoName(parts.repo || path.basename(repoDir));
  const evidenceText = `${title}\n${docs}`;
  const evidenceFlags = {
    agentControlPlane: /(paperclipai|paperclip|agent adapter|adapter-claude|adapter-codex|agent control|control plane|task orchestration)/i.test(evidenceText),
    designCollaboration: /(open-codesign|codesign|claude design|design prompt|canvas|artifact exporter|pptxgen)/i.test(evidenceText),
    previewEngine: /(preview engine|demo preview|preview saas|mymetaview|multi-modal fusion|og meta|prerender)/i.test(evidenceText),
    game: /(godot|gdscript|firstp|fps|gameplay|split-screen|weapon|level editor|snake|platformer|campaign|enemy locomotion)/i.test(evidenceText),
    eventRental: /(highendevent|eventudstyr|professionelt udstyr til fester|slush|popcorn|hoppeborg|udlejningsudstyr|lejeprodukter|borde og stole|foldestole|udlejning)/i.test(evidenceText),
    gardenCommerce: /(robotklipper|havekongen|havelandet|havemåling|havemaaling|havekompagnon|plantepleje|danske haver|frø og planter|jord og gødning)/i.test(evidenceText),
    courseMarketplace: /(futurematch|course marketplace|kursus|course|sessioner|tilmelding)/i.test(evidenceText),
    hrLearning: /\bhr\b/i.test(evidenceText) && /(course_orders|learning|employee|compliance|rapportering)/i.test(evidenceText),
    leadIntelligence: /(lead-intelligence|funded startup work|opportunity detail|discovery engine|lead scoring)/i.test(evidenceText),
    hostingControlPlane: /(self-hosted deploy|hosting control plane|reverse proxy|cloudflare tunnel|deploy-flow)/i.test(evidenceText),
    trelloPrompts: /(trello cards|delegation prompts|trello board|trello api)/i.test(evidenceText),
    portfolioCms: /(mast3kmedia)/i.test(evidenceText) && /(portfolio|admin ui|mcp|project api|case)/i.test(evidenceText),
  };
  const domain = classifyDomain(docs, title);
  const category = categoryForDomain(domain, detectCategory(docs, stack));
  const tags = detectTags(docs, stack, category);
  const slug = slugify(title);
  const repoUrl = metadata?.htmlUrl || (parts.owner && parts.repo ? `https://github.com/${parts.owner}/${parts.repo}` : (isRepoUrl(target) ? target : null));
  const extractedUrl = extractLiveUrl(docs, target);
  const metadataHomepage = isProjectLiveUrl(metadata?.homepage, target, metadata) ? metadata.homepage : null;
  const extractedLiveUrl = isProjectLiveUrl(extractedUrl, target, metadata) ? extractedUrl : null;
  const liveUrl = metadataHomepage || extractedLiveUrl;
  const featuresSource = `${extractSection(docs, 'What it does')}\n${extractSection(docs, 'What It Covers')}\n${extractSection(docs, 'Features')}\n${extractSection(docs, 'Key Features')}\n${extractSection(docs, 'Completed Features')}`;
  const features = [
    ...extractTableRows(featuresSource, 10),
    ...extractBullets(featuresSource, 10),
  ].slice(0, 12);
  const publicFeatures = extractBullets(`${extractSection(docs, 'Public Features')}\n${extractSection(docs, 'Customer-Facing Features')}`, 6);
  const adminFeatures = [
    ...extractTableRows(`${extractSection(docs, 'Admin Features')}\n${extractSection(docs, 'Admin Management System')}`, 6),
    ...extractBullets(`${extractSection(docs, 'Admin Features')}\n${extractSection(docs, 'Admin Management System')}`, 6),
  ].slice(0, 6);
  const latestCommit = await runCommand('git', ['log', '-1', '--format=%cd', '--date=format:%Y'], { cwd: repoDir, allowFailure: true });
  const year = Number(latestCommit.stdout.trim()) || new Date().getFullYear();
  const routeCount = files.filter(file => /blueprints|routes|pages|app\/.*\.py|src\/.*\.(tsx|jsx|vue|svelte)$/i.test(file)).length;
  const templateCount = files.filter(file => /templates\/.*\.(html|jinja|jinja2)$/i.test(file)).length;
  const testCount = files.filter(file => /^tests\/|\.test\.|\.spec\./i.test(file)).length;
  const integrationNames = ['Stripe', 'Flask-Mail', 'Brevo SMTP', 'ICS Calendar', 'DAWA', 'ReportLab', 'GitHub Webhooks', 'Cloudflare Tunnel', 'Trello API', 'Anthropic SDK', 'OpenAI API', 'Vercel AI SDK', 'Supabase', 'Redis', 'Playwright', 'MCP', 'MCP SDK']
    .filter(name => stack.includes(name));
  const integrationCount = integrationNames.length;

  const extractedFeatureDa = (features.length ? features : publicFeatures).slice(0, 6).map(translateFeature);
  const fallbackFeatureDa = fallbackFeatureDaForDomain(domain);
  const preferFallback = ['repo-documentation', 'agent-control-plane', 'design-collaboration', 'preview-engine', 'game', 'trello-prompts', 'course-marketplace', 'event-rental', 'portfolio-cms', 'garden-commerce', 'hr-learning'].includes(domain);
  const featureDa = (preferFallback && fallbackFeatureDa.length) || !extractedFeatureDa.length
    ? fallbackFeatureDa
    : extractedFeatureDa;
  const adminDa = adminFeatures.slice(0, 4).map(translateFeature);
  const repoSaysProduction = Boolean(liveUrl) && /production deployment|successfully deployed|live at|produktion|deployed to|domain configuration|live/i.test(docs);
  const repoSaysRental = /rental|udlejning/i.test(docs);
  const repoSaysPayment = /stripe|payment|checkout|betaling/i.test(docs);
  const narrative = narrativeForDomain(domain, title, category, stack, featureDa, adminDa, integrationNames, testCount);

  const metrics = [];
  if (repoSaysProduction) metrics.push({ value: 'Live', label: 'produktion dokumenteret i repoet' });
  if (integrationCount) metrics.push({ value: String(integrationCount), label: 'dokumenterede tekniske integrationer' });
  if (testCount) metrics.push({ value: String(testCount), label: 'testfiler i repoet' });
  if (templateCount) metrics.push({ value: String(templateCount), label: 'UI-templates kortlagt' });
  else if (routeCount) metrics.push({ value: String(routeCount), label: 'appmoduler kortlagt' });
  if (metrics.length < 4 && packageFiles.length) metrics.push({ value: String(packageFiles.length), label: 'package manifests kortlagt' });
  if (!metrics.length && routeCount) metrics.push({ value: String(routeCount), label: 'appmoduler kortlagt' });

  const project = {
    title,
    slug,
    category,
    description: narrative.description,
    long_description: narrative.longDescription,
    challenge: narrative.challenge,
    approach: narrative.approach,
    tags,
    tech_stack: stack,
    client: title,
    year,
    status: options.draft ? 'draft' : 'published',
    featured: Boolean(options.featured),
    sort_order: options.featured ? -10 : 0,
    metrics: metrics.slice(0, 4),
    testimonial_text: '',
    testimonial_author: '',
    testimonial_role: '',
    thumbnail_url: '',
    case_url: liveUrl || repoUrl || target,
    media: [],
    blocks: [],
  };

  return {
    parts,
    metadata,
    docs,
    files,
    docsUsed: ['README.md', ...explainerCandidates],
    packageFiles,
    domain,
    liveUrl,
    repoUrl,
    stack,
    category,
    tags,
    features,
    publicFeatures,
    adminFeatures,
    evidenceFlags,
    routeCount,
    templateCount,
    testCount,
    integrationCount,
    claims: {
      production: repoSaysProduction,
      rental: repoSaysRental,
      payments: repoSaysPayment,
      docsUsed: ['README.md', ...explainerCandidates],
      note: 'Copy and metrics are derived from repository files and public/live-page evidence only.',
    },
    project,
  };
}

function validateProjectTruthfulness(analysis, checks) {
  const project = analysis.project;
  const unsupportedClaims = [];
  const text = [
    project.description,
    project.long_description,
    project.challenge,
    project.approach,
  ].join('\n').toLowerCase();

  const inventedMarketingPatterns = [
    /\baward[-\s]?winning\b/,
    /\bbest[-\s]?in[-\s]?class\b/,
    /\bguaranteed\b/,
    /\b100%\b/,
    /\bproven results\b/,
    /\benterprise[-\s]?grade\b/,
    /\bmarkedsledende\b/,
    /\bgaranteret\b/,
    /\bdokumenterede resultater\b/,
  ];

  for (const pattern of inventedMarketingPatterns) {
    if (pattern.test(text)) unsupportedClaims.push(String(pattern));
  }

  const inventedMetric = (project.metrics || []).some(metric => /[%+]/.test(String(metric.value || '')));
  if (inventedMetric) unsupportedClaims.push('percentage_or_growth_metric_without_evidence');

  const inventedTestimonial = Boolean(
    project.testimonial_text || project.testimonial_author || project.testimonial_role,
  );
  if (inventedTestimonial) unsupportedClaims.push('testimonial_without_source_quote');

  makeCheck(
    checks,
    'truth.claim-boundary',
    'Project copy uses only conservative, evidence-bound claims',
    unsupportedClaims.length === 0,
    {
      unsupportedClaims,
      docsUsed: analysis.docsUsed,
      note: analysis.claims.note,
    },
  );

  const evidence = analysis.evidenceFlags || {};
  const requiredDomainEvidence = {
    'agent-control-plane': ['agentControlPlane'],
    'design-collaboration': ['designCollaboration'],
    'preview-engine': ['previewEngine'],
    game: ['game'],
    'lead-intelligence': ['leadIntelligence'],
    'hosting-control-plane': ['hostingControlPlane'],
    'trello-prompts': ['trelloPrompts'],
    'course-marketplace': ['courseMarketplace'],
    'event-rental': ['eventRental'],
    'garden-commerce': ['gardenCommerce'],
    'hr-learning': ['hrLearning'],
    'portfolio-cms': ['portfolioCms'],
  };
  const requiredFlags = requiredDomainEvidence[analysis.domain] || [];
  const missingDomainEvidence = requiredFlags.filter(flag => !evidence[flag]);
  makeCheck(
    checks,
    'truth.copy-domain-fit',
    'Project narrative domain is supported by repository evidence',
    missingDomainEvidence.length === 0,
    {
      domain: analysis.domain,
      missingDomainEvidence,
      evidence,
    },
  );

  return unsupportedClaims.length === 0 && missingDomainEvidence.length === 0;
}

function extractObjectKeys(source, objectName) {
  const match = source.match(new RegExp(`const\\s+${objectName}\\s*=\\s*\\{([\\s\\S]*?)\\n\\};`));
  if (!match) return [];
  const keys = [];
  const keyPattern = /^\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*:/gm;
  let keyMatch;
  while ((keyMatch = keyPattern.exec(match[1]))) keys.push(keyMatch[1]);
  return keys;
}

function extractAdminPayloadKeys(source) {
  const match = source.match(/const\s+payload\s*=\s*\{([\s\S]*?)\n\s*\};/);
  if (!match) return [];
  const keys = [];
  const keyPattern = /^\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*(?::|,)/gm;
  let keyMatch;
  while ((keyMatch = keyPattern.exec(match[1]))) keys.push(keyMatch[1]);
  return keys;
}

function extractServerNames(source, callName) {
  const names = [];
  const pattern = callName === 'tool'
    ? /(?:server\.tool|server\.registerTool|regTool|\btool)\(\s*['"`]([^'"`]+)['"`]/g
    : new RegExp(`server\\.${callName}\\(\\s*['"\`]([^'"\`]+)['"\`]`, 'g');
  let match;
  while ((match = pattern.exec(source))) names.push(match[1]);
  return names;
}

function missing(expected, actual) {
  const set = new Set(actual);
  return expected.filter(item => !set.has(item));
}

async function verifyDestinationContract(portfolioRoot, checks) {
  for (const rel of DESTINATION_FILES) {
    makeCheck(checks, `destination.file.${rel}`, `Mast3kMedia destination has ${rel}`, await exists(path.join(portfolioRoot, rel)));
  }

  const adminHtml = await readIfPresent(portfolioRoot, 'admin/index.html');
  const adminJs = await readIfPresent(portfolioRoot, 'admin/admin.js');
  const mcpJs = [
    await readIfPresent(portfolioRoot, 'mcp-server.mjs'),
    await readIfPresent(portfolioRoot, 'lib/mcp-app.mjs'),
    await readIfPresent(portfolioRoot, 'lib/mcp-admin.mjs'),
  ].filter(Boolean).join('\n');
  const adminPayloadFields = extractAdminPayloadKeys(adminJs);
  const mcpFields = extractObjectKeys(mcpJs, 'PROJECT_FIELDS');
  const toolNames = extractServerNames(mcpJs, 'tool');

  makeCheck(checks, 'destination.admin-payload-fields', 'Admin submits all supported project fields', missing(PROJECT_FIELDS, adminPayloadFields).length === 0, {
    missing: missing(PROJECT_FIELDS, adminPayloadFields),
    actual: adminPayloadFields,
  });
  makeCheck(checks, 'destination.admin-html-fields', 'Admin UI has controls for project fields', Object.values(ADMIN_FIELD_IDS).every(ids => ids.every(id => adminHtml.includes(`id="${id}"`) || adminHtml.includes(`id='${id}'`))), {
    missing: Object.fromEntries(
      Object.entries(ADMIN_FIELD_IDS)
        .map(([field, ids]) => [field, ids.filter(id => !adminHtml.includes(`id="${id}"`) && !adminHtml.includes(`id='${id}'`))])
        .filter(([, ids]) => ids.length),
    ),
  });
  makeCheck(checks, 'destination.mcp-fields', 'MCP supports every admin project field', missing(PROJECT_FIELDS, mcpFields).length === 0, {
    missing: missing(PROJECT_FIELDS, mcpFields),
    actual: mcpFields,
  });
  makeCheck(checks, 'destination.mcp-tools', 'MCP declares required portfolio tools', missing(REQUIRED_MCP_TOOLS, toolNames).length === 0, {
    missing: missing(REQUIRED_MCP_TOOLS, toolNames),
    actual: toolNames,
  });
}

async function ensurePortfolioDeps(portfolioRoot, checks) {
  const packageJson = path.join(portfolioRoot, 'package.json');
  if (!(await exists(packageJson))) {
    makeCheck(checks, 'destination.install.package-json', 'Mast3kMedia package.json exists', false);
    return;
  }
  const sqliteProbe = "const Database=require('better-sqlite3'); const db=new Database(':memory:'); db.close(); console.log('better-sqlite3 ok')";
  const probe = await runCommand('node', ['-e', sqliteProbe], { cwd: portfolioRoot, timeoutMs: 30000, allowFailure: true });
  if (probe.code === 0) {
    makeCheck(checks, 'destination.install', 'Mast3kMedia dependencies load', true);
    return;
  }
  const install = await runCommand('npm', ['install'], { cwd: portfolioRoot, timeoutMs: 240000, allowFailure: true });
  const reprobe = await runCommand('node', ['-e', sqliteProbe], { cwd: portfolioRoot, timeoutMs: 30000, allowFailure: true });
  makeCheck(checks, 'destination.install', 'Mast3kMedia dependencies install and native deps load', install.code === 0 && reprobe.code === 0, {
    firstError: probe.stderr.slice(-1200) || probe.stdout.slice(-1200),
    installError: install.stderr.slice(-1200) || install.stdout.slice(-1200),
    reprobeError: reprobe.stderr.slice(-1200) || reprobe.stdout.slice(-1200),
  });
}

class McpStdioClient {
  constructor(repoDir) {
    this.repoDir = repoDir;
    this.nextId = 1;
    this.pending = new Map();
    this.buffer = '';
    this.stderr = '';
  }

  async start() {
    this.child = spawn('node', ['mcp-server.mjs'], {
      cwd: this.repoDir,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env },
    });
    this.child.stdout.on('data', chunk => this.onData(chunk));
    this.child.stderr.on('data', chunk => { this.stderr += chunk.toString(); });
    this.child.on('close', code => {
      for (const { reject } of this.pending.values()) reject(new Error(`MCP server closed with ${code}`));
      this.pending.clear();
    });
    await new Promise((resolve, reject) => {
      this.child.once('spawn', resolve);
      this.child.once('error', reject);
    });
  }

  onData(chunk) {
    this.buffer += chunk.toString();
    let index;
    while ((index = this.buffer.indexOf('\n')) !== -1) {
      const line = this.buffer.slice(0, index).replace(/\r$/, '');
      this.buffer = this.buffer.slice(index + 1);
      if (!line.trim()) continue;
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        continue;
      }
      if (message.id !== undefined && this.pending.has(message.id)) {
        const { resolve, reject, timer } = this.pending.get(message.id);
        clearTimeout(timer);
        this.pending.delete(message.id);
        if (message.error) reject(new Error(message.error.message || JSON.stringify(message.error)));
        else resolve(message.result);
      }
    }
  }

  request(method, params = {}, timeoutMs = 30000) {
    const id = this.nextId++;
    const message = { jsonrpc: '2.0', id, method, params };
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`MCP request timed out: ${method}\n${this.stderr.slice(-2000)}`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.child.stdin.write(`${JSON.stringify(message)}\n`);
    });
  }

  notify(method, params = {}) {
    this.child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method, params })}\n`);
  }

  async initialize() {
    const result = await this.request('initialize', {
      protocolVersion: '2025-11-25',
      capabilities: {},
      clientInfo: { name: 'mast3kmedia-repo-case', version: '1.0.0' },
    });
    this.notify('notifications/initialized', {});
    return result;
  }

  async close() {
    if (!this.child || this.child.killed) return;
    this.child.kill('SIGTERM');
    await new Promise(resolve => setTimeout(resolve, 200));
  }
}

function toolText(result) {
  return (result?.content || []).map(item => item.text || '').join('\n');
}

function parseToolJson(result) {
  const text = toolText(result).trim();
  if (!text) return null;
  const starts = [text.indexOf('{'), text.indexOf('[')].filter(index => index >= 0).sort((a, b) => a - b);
  for (const start of starts) {
    try {
      return JSON.parse(text.slice(start));
    } catch {
      // Try the next JSON-looking offset.
    }
  }
  return null;
}

async function upsertProjectThroughMcp(portfolioRoot, project, checks) {
  const client = new McpStdioClient(portfolioRoot);
  const calls = [];
  const callTool = async (name, args) => {
    const result = await client.request('tools/call', { name, arguments: args });
    calls.push({ name, args: redactLargeDataUrls(args), isError: Boolean(result.isError), text: redactLargeDataUrls(toolText(result)).slice(0, 3000) });
    return result;
  };

  try {
    await client.start();
    await client.initialize();
    const tools = await client.request('tools/list');
    const toolNames = (tools.tools || []).map(tool => tool.name);
    makeCheck(checks, 'mcp.runtime-tools', 'Mast3kMedia MCP runtime exposes required tools', missing(REQUIRED_MCP_TOOLS, toolNames).length === 0, {
      missing: missing(REQUIRED_MCP_TOOLS, toolNames),
    });

    const existing = await callTool('get_project', { ref: project.slug });
    let action = 'create';
    let writeResult;
    if (existing.isError) {
      writeResult = await callTool('create_project', project);
    } else {
      action = 'update';
      writeResult = await callTool('update_project', { ref: project.slug, ...project });
    }

    if (writeResult.isError) throw new Error(toolText(writeResult));
    const saved = parseToolJson(await callTool('get_project', { ref: project.slug }));
    const badFields = PROJECT_FIELDS.filter(field => {
      if (field === 'metrics' || field === 'media') return JSON.stringify(saved?.[field] || []) !== JSON.stringify(project[field] || []);
      if (field === 'tags' || field === 'tech_stack') return JSON.stringify(saved?.[field] || []) !== JSON.stringify(project[field] || []);
      return (saved?.[field] ?? '') !== (project[field] ?? '');
    });
    makeCheck(checks, 'mcp.project-upsert', `Project ${action} through Mast3kMedia MCP`, badFields.length === 0, {
      action,
      slug: project.slug,
      badFields,
    });
    return { action, calls, saved };
  } catch (error) {
    makeCheck(checks, 'mcp.project-upsert', 'Project create/update through Mast3kMedia MCP', false, {
      error: error.message,
      stderr: client.stderr.slice(-3000),
      calls,
    });
    throw error;
  } finally {
    await client.close();
  }
}

function startPortfolioServer(portfolioRoot, port, adminUser, adminPass) {
  const state = { exited: false, code: null, signal: null };
  const child = spawn('node', ['server.js'], {
    cwd: portfolioRoot,
    env: {
      ...process.env,
      PORT: String(port),
      ADMIN_USER: adminUser,
      ADMIN_PASS: adminPass,
      JWT_SECRET: `repo-case-secret-${Date.now()}`,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', chunk => { output += chunk.toString(); });
  child.stderr.on('data', chunk => { output += chunk.toString(); });
  child.on('exit', (code, signal) => {
    state.exited = true;
    state.code = code;
    state.signal = signal;
  });
  return { child, state, getOutput: () => output };
}

async function waitForHttp(url, timeoutMs = 20000, server = null) {
  const start = Date.now();
  let lastError;
  while (Date.now() - start < timeoutMs) {
    if (server?.state?.exited) {
      throw new Error(`Server exited before becoming reachable (code=${server.state.code}, signal=${server.state.signal})\n${server.getOutput().slice(-3000)}`);
    }
    try {
      const res = await fetch(url);
      if (res.status < 500) return;
    } catch (error) {
      lastError = error;
    }
    await new Promise(resolve => setTimeout(resolve, 300));
  }
  throw new Error(`Timed out waiting for ${url}: ${lastError?.message || 'no response'}\n${server?.getOutput?.().slice(-3000) || ''}`);
}

async function ensurePlaywright(outputDir, checks) {
  const toolsDir = path.join(outputDir, 'tools', 'playwright');
  await fs.mkdir(toolsDir, { recursive: true });
  const packageJson = path.join(toolsDir, 'package.json');
  if (!(await exists(packageJson))) {
    await fs.writeFile(packageJson, JSON.stringify({ private: true, type: 'commonjs', dependencies: { playwright: 'latest' } }, null, 2));
  }
  const localPlaywright = path.join(toolsDir, 'node_modules', 'playwright');
  if (!(await exists(localPlaywright))) {
    const install = await runCommand('npm', ['install', '--silent'], { cwd: toolsDir, timeoutMs: 240000, allowFailure: true });
    makeCheck(checks, 'browser.playwright-install', 'Playwright package installed for evidence capture', install.code === 0, {
      stderr: install.stderr.slice(-1200),
    });
    if (install.code !== 0) throw new Error(`Could not install Playwright: ${install.stderr}`);
  }
  const requireFromTools = createRequire(path.join(toolsDir, 'package.json'));
  return requireFromTools('playwright');
}

async function launchChromium(chromium, outputDir, headed) {
  try {
    return await chromium.launch({ headless: !headed });
  } catch (error) {
    const bin = path.join(outputDir, 'tools', 'playwright', 'node_modules', '.bin', process.platform === 'win32' ? 'playwright.cmd' : 'playwright');
    if (await exists(bin)) {
      const install = await runCommand(bin, ['install', 'chromium'], { timeoutMs: 240000, allowFailure: true });
      if (install.code !== 0) throw new Error(`Playwright browser install failed: ${install.stderr || install.stdout || error.message}`);
    }
    return chromium.launch({ headless: !headed });
  }
}

async function screenshot(page, screenshotsDir, name, fullPage = true) {
  const filePath = path.join(screenshotsDir, `${name}.png`);
  await page.screenshot({ path: filePath, fullPage });
  return filePath;
}

async function warmLazyMedia(page) {
  await page.evaluate(async () => {
    const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
    const height = Math.max(document.body?.scrollHeight || 0, document.documentElement?.scrollHeight || 0);
    const step = Math.max(500, Math.floor(window.innerHeight * 0.78));
    for (let y = 0; y <= height; y += step) {
      window.scrollTo(0, y);
      await sleep(180);
    }
    window.scrollTo(0, 0);
  }).catch(() => {});
  await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(400).catch(() => {});
}

async function captureSourceMedia(sourceUrls, outputDir, checks, headed, title = 'Projekt') {
  sourceUrls = [...new Set([].concat(sourceUrls).filter(Boolean))];
  const playwright = await ensurePlaywright(outputDir, checks);
  const browser = await launchChromium(playwright.chromium, outputDir, headed);
  const artifacts = { screenshots: [], videos: [], consoleErrors: [], pageErrors: [], sourceUrl: null };

  let thumbnailDataUrl = null;
  const media = [];
  let captured = false;
  let usedSourceUrl = null;
  let lastError = null;

  for (const sourceUrl of sourceUrls) {
    const portfolioEligible = !isGithubPageUrl(sourceUrl);
    try {
      const capture = await captureBrowserProductMedia(browser, sourceUrl, title, outputDir, checks, {
        prefix: `source-project-${artifacts.screenshots.length + 1}`,
        portfolioEligible,
        maxImages: 4,
      });
      for (const key of ['screenshots', 'videos', 'consoleErrors', 'pageErrors']) {
        artifacts[key].push(...(capture.artifacts[key] || []));
      }
      if (!portfolioEligible) {
        makeCheck(checks, 'browser.source-thumbnail', 'GitHub screenshots are source evidence only, not portfolio media', true, {
          sourceUrl,
        }, 'warn');
      } else if (capture.media.length) {
        media.push(...capture.media);
        thumbnailDataUrl = capture.thumbnailDataUrl || media.find(item => item.type !== 'video')?.url || null;
        makeCheck(checks, 'browser.source-thumbnail', 'Live product screenshots/video embedded as project media', true, {
          media: capture.media.length,
          sourceUrl,
        });
      } else {
        makeCheck(checks, 'browser.source-thumbnail', 'Live source captured but no embeddable product media was produced', false, {
          sourceUrl,
        }, 'warn');
      }
      captured = Boolean(capture.captured);
      usedSourceUrl = sourceUrl;
      makeCheck(checks, 'browser.source-evidence', 'Source project page screenshot/video evidence captured', captured, {
        sourceUrl,
        screenshots: capture.artifacts.screenshots.length,
        videos: capture.artifacts.videos.length,
      }, captured ? 'error' : 'warn');
    } catch (error) {
      lastError = error;
    }
    if (captured) break;
  }

  if (!captured) {
    makeCheck(checks, 'browser.source-evidence', 'Source project page screenshot captured', false, {
      sourceUrls,
      error: lastError?.message || 'No source URL available',
    }, 'warn');
  }

  await browser.close();
  artifacts.sourceUrl = usedSourceUrl || sourceUrls[0] || null;
  return { artifacts, thumbnailDataUrl, media };
}

async function runDestinationEvidence(baseUrl, project, outputDir, checks, adminUser, adminPass, headed, prefix = 'mast3kmedia') {
  const screenshotsDir = path.join(outputDir, 'screenshots');
  const videosDir = path.join(outputDir, 'videos');
  const rawVideoDir = path.join(videosDir, 'raw');
  await fs.mkdir(screenshotsDir, { recursive: true });
  await fs.mkdir(rawVideoDir, { recursive: true });

  const playwright = await ensurePlaywright(outputDir, checks);
  const browser = await launchChromium(playwright.chromium, outputDir, headed);
  const artifacts = { screenshots: [], videos: [], consoleErrors: [], pageErrors: [] };

  const portfolioContext = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    recordVideo: { dir: rawVideoDir, size: { width: 1440, height: 1000 } },
  });
  const page = await portfolioContext.newPage();
  page.on('console', msg => {
    if (msg.type() === 'error') artifacts.consoleErrors.push(msg.text());
  });
  page.on('pageerror', error => artifacts.pageErrors.push(error.message));
  try {
    await page.goto(`${baseUrl}/admin`, { waitUntil: 'domcontentloaded' });
    await page.fill('#loginUser', adminUser);
    await page.fill('#loginPass', adminPass);
    await page.click('#loginBtn');
    await page.locator('#appShell').waitFor({ state: 'visible', timeout: 10000 });
    await page.click('[data-view="projects"]');
    await page.locator('#projectsTable').waitFor({ state: 'visible', timeout: 10000 });
    await page.waitForFunction(() => {
      const table = document.querySelector('#projectsTable');
      return table && (table.querySelector('tbody tr') || table.querySelector('.table-empty'));
    }, null, { timeout: 15000 });
    const token = await page.evaluate(() => localStorage.getItem('m3k_token'));
    const adminProjects = await jsonRequest(baseUrl, 'GET', '/api/admin/projects', undefined, token);
    const adminProject = Array.isArray(adminProjects) ? adminProjects.find(item => item.slug === project.slug) || null : null;
    if (!adminProject) throw new Error(`Project ${project.slug} not found in admin API`);
    await page.locator('#projectSearch').fill(project.title).catch(() => {});
    await page.waitForTimeout(700);
    artifacts.screenshots.push(await screenshot(page, screenshotsDir, `${prefix}-admin-projects`));
    const rowEdit = page.locator(`#projectsTable .edit-btn[data-id="${adminProject.id}"]`).first();
    if (await rowEdit.count()) {
      await rowEdit.click();
    } else {
      await page.evaluate(id => window.navigate('form', { editId: id }), adminProject.id);
    }
    await page.locator('#fieldTitle').waitFor({ timeout: 10000 });
    artifacts.screenshots.push(await screenshot(page, screenshotsDir, `${prefix}-admin-edit`));

    if (project.status === 'published') {
      await page.goto(`${baseUrl}/case.html?slug=${encodeURIComponent(project.slug)}`, { waitUntil: 'networkidle' });
      await page.getByText(project.title).first().waitFor({ timeout: 10000 });
      await warmLazyMedia(page);
      artifacts.screenshots.push(await screenshot(page, screenshotsDir, `${prefix}-public-case`));
    }
    makeCheck(checks, `browser.${prefix}.destination-evidence`, 'Mast3kMedia admin/public evidence captured', true, { baseUrl, slug: project.slug });
  } catch (error) {
    makeCheck(checks, `browser.${prefix}.destination-evidence`, 'Mast3kMedia admin/public evidence captured', false, { error: error.message, baseUrl });
  } finally {
    const video = page.video();
    await portfolioContext.close();
    if (video) {
      const videoPath = path.join(videosDir, `${prefix}-case-flow.webm`);
      await video.saveAs(videoPath).catch(() => {});
      if (await exists(videoPath)) artifacts.videos.push(videoPath);
    }
  }
  await browser.close();

  makeCheck(checks, `browser.${prefix}.videos`, 'Browser videos were captured', artifacts.videos.length >= 1, { videos: artifacts.videos });
  makeCheck(checks, `browser.${prefix}.screenshots`, 'Browser screenshots were captured', artifacts.screenshots.length >= 2, { screenshots: artifacts.screenshots });
  return artifacts;
}

async function jsonRequest(baseUrl, method, route, body, token) {
  const res = await fetch(`${baseUrl.replace(/\/$/, '')}${route}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${route} ${res.status}: ${JSON.stringify(data)}`);
  return data;
}

async function upsertProductionProject(productionUrl, project, checks, adminUser, adminPass) {
  if (!productionUrl) {
    makeCheck(checks, 'production.skip', 'Production sync skipped because no production URL was configured', true, {}, 'warn');
    return null;
  }
  try {
    const login = await jsonRequest(productionUrl, 'POST', '/api/auth/login', { username: adminUser, password: adminPass });
    const projects = await jsonRequest(productionUrl, 'GET', '/api/admin/projects', undefined, login.token);
    const existing = Array.isArray(projects) ? projects.find(item => item.slug === project.slug) : null;
    const saved = existing
      ? await jsonRequest(productionUrl, 'PUT', `/api/admin/projects/${existing.id}`, project, login.token)
      : await jsonRequest(productionUrl, 'POST', '/api/admin/projects', project, login.token);
    const readableProject = project.status === 'published'
      ? await jsonRequest(productionUrl, 'GET', `/api/projects/${encodeURIComponent(project.slug)}`)
      : saved;
    const badFields = PROJECT_FIELDS.filter(field => {
      if (field === 'metrics' || field === 'media') return JSON.stringify(readableProject[field] || []) !== JSON.stringify(project[field] || []);
      if (field === 'tags' || field === 'tech_stack') return JSON.stringify(readableProject[field] || []) !== JSON.stringify(project[field] || []);
      return (readableProject[field] ?? '') !== (project[field] ?? '');
    });
    makeCheck(checks, 'production.project-upsert', 'Production Mast3kMedia project created/updated and verified', badFields.length === 0, {
      action: existing ? 'update' : 'create',
      id: saved.id,
      slug: saved.slug,
      badFields,
      productionUrl,
      visibility: project.status === 'published' ? 'public' : 'admin-only draft',
    });
    return {
      action: existing ? 'update' : 'create',
      saved: redactLargeDataUrls(saved),
      publicProject: project.status === 'published' ? redactLargeDataUrls(readableProject) : null,
    };
  } catch (error) {
    makeCheck(checks, 'production.project-upsert', 'Production Mast3kMedia project created/updated and verified', false, {
      error: error.message,
      productionUrl,
    });
    throw error;
  }
}

function formatCheck(check) {
  const status = check.severity === 'warn' ? 'WARN' : (check.passed ? 'PASS' : 'FAIL');
  return `| ${status} | ${check.id} | ${check.label.replace(/\|/g, '\\|')} |`;
}

function redactLargeDataUrls(value) {
  if (typeof value === 'string') {
    if (value.startsWith('data:image/') && value.length > 200) {
      return `[data image URL ${value.length} chars; exact value stored in project.json]`;
    }
    return value;
  }
  if (Array.isArray(value)) return value.map(redactLargeDataUrls);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, redactLargeDataUrls(entry)]));
  }
  return value;
}

async function writeReports(outputDir, report) {
  const failed = report.checks.filter(check => !check.passed && check.severity !== 'warn');
  const warned = report.checks.filter(check => check.severity === 'warn');
  await fs.writeFile(path.join(outputDir, 'project.json'), JSON.stringify(report.project, null, 2));
  const reportForDisplay = redactLargeDataUrls(report);
  await fs.writeFile(path.join(outputDir, 'report.json'), JSON.stringify(reportForDisplay, null, 2));
  const markdown = [
    '# Mast3kMedia Repo-To-Case Run',
    '',
    `Status: ${failed.length ? 'FAIL' : 'PASS'}`,
    `Target: ${reportForDisplay.target}`,
    `Source repo: ${reportForDisplay.repoDir}`,
    `Portfolio root: ${reportForDisplay.portfolioRoot}`,
    `Generated: ${reportForDisplay.generatedAt}`,
    '',
    `Project: ${reportForDisplay.project?.title || 'none'} (${reportForDisplay.project?.slug || 'no slug'})`,
    `MCP action: ${reportForDisplay.mcp?.action || 'not completed'}`,
    reportForDisplay.production ? `Production action: ${reportForDisplay.production.action || 'not completed'}` : 'Production action: not completed',
    `Status in portfolio: ${reportForDisplay.project?.status || 'unknown'}`,
    '',
    `Checks: ${report.checks.length - failed.length - warned.length} passed, ${failed.length} failed, ${warned.length} warnings.`,
    '',
    '## Findings',
    '',
    failed.length ? failed.map(check => `- FAIL ${check.id}: ${check.label} ${JSON.stringify(check.details)}`).join('\n') : '- No blocking failures.',
    warned.length ? `\n${warned.map(check => `- WARN ${check.id}: ${check.label} ${JSON.stringify(check.details)}`).join('\n')}` : '',
    '',
    '## Check Table',
    '',
    '| Status | ID | Check |',
    '| --- | --- | --- |',
    ...report.checks.map(formatCheck),
    '',
    '## Project Payload',
    '',
    '```json',
    JSON.stringify(reportForDisplay.project, null, 2),
    '```',
    '',
    '## Artifacts',
    '',
    ...(report.artifacts?.screenshots?.length ? report.artifacts.screenshots.map(file => `- Screenshot: ${file}`) : ['- Screenshots: none']),
    ...(report.artifacts?.videos?.length ? report.artifacts.videos.map(file => `- Video: ${file}`) : ['- Videos: none']),
    '',
  ].join('\n');
  await fs.writeFile(path.join(outputDir, 'report.md'), markdown);
}

function mergeArtifacts(...groups) {
  const merged = { screenshots: [], videos: [], consoleErrors: [], pageErrors: [] };
  for (const group of groups) {
    if (!group) continue;
    for (const key of ['screenshots', 'videos', 'consoleErrors', 'pageErrors']) {
      if (Array.isArray(group[key])) merged[key].push(...group[key]);
    }
    if (group.sourceUrl && !merged.sourceUrl) merged.sourceUrl = group.sourceUrl;
  }
  return merged;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const outputRoot = path.resolve(args.output || path.join(process.cwd(), 'mast3kmedia-repo-case'));
  const outputDir = path.join(outputRoot, stamp());
  await fs.mkdir(outputDir, { recursive: true });

  const checks = [];
  let repoDir = null;
  let analysis = null;
  let mcp = null;
  let production = null;
  let server = null;
  let baseUrl = null;
  let artifacts = { screenshots: [], videos: [] };

  try {
    const resolved = await resolveTarget(args.target, outputDir);
    repoDir = resolved.repoDir;
    analysis = await analyzeRepo(repoDir, args.target, args);
    makeCheck(checks, 'source.analysis', 'Source repository analyzed into portfolio payload', Boolean(analysis.project?.title && analysis.project?.description), {
      title: analysis.project?.title,
      stack: analysis.stack,
      liveUrl: analysis.liveUrl,
    });
    const truthfulPayload = validateProjectTruthfulness(analysis, checks);
    if (!truthfulPayload && !args.draft) {
      analysis.project.status = 'draft';
      analysis.project.featured = false;
      analysis.project.sort_order = 0;
      makeCheck(checks, 'truth.publish-gate', 'Project forced to draft because copy evidence checks failed', false, {
        domain: analysis.domain,
      }, 'warn');
    }

    if (!args.noBrowser) {
      if (analysis.liveUrl) {
        const sourceCapture = await captureSourceMedia(
          [analysis.liveUrl],
          outputDir,
          checks,
          args.headed,
          analysis.project.title,
        );
        artifacts = mergeArtifacts(artifacts, sourceCapture.artifacts);
        if (sourceCapture.media?.length) {
          analysis.project.media = limitPortfolioMedia([...sourceCapture.media, ...(analysis.project.media || [])]);
        }
        if (sourceCapture.thumbnailDataUrl) analysis.project.thumbnail_url = sourceCapture.thumbnailDataUrl;
      } else {
        makeCheck(checks, 'browser.source-live-url', 'No live product URL found, so browser capture did not use GitHub as portfolio media', true, {
          repoUrl: analysis.repoUrl,
        }, 'warn');
        const localCapture = await captureLocalRepoAppMedia(repoDir, analysis.project.title, outputDir, checks, args.headed);
        artifacts = mergeArtifacts(artifacts, localCapture.artifacts);
        if (localCapture.media?.length) {
          analysis.project.media = limitPortfolioMedia([...localCapture.media, ...(analysis.project.media || [])]);
          const firstLocalImage = localCapture.media.find(item => item.type !== 'video');
          analysis.project.thumbnail_url = analysis.project.thumbnail_url || firstLocalImage?.url || localCapture.media[0].url;
        }

        if (!portfolioMediaStats(analysis.project.media || []).hasEnoughForPublishedCase) {
          const staticCapture = await captureLocalStaticHtmlMedia(repoDir, analysis.project.title, outputDir, checks, args.headed);
          artifacts = mergeArtifacts(artifacts, staticCapture.artifacts);
          if (staticCapture.media?.length) {
            analysis.project.media = limitPortfolioMedia([...staticCapture.media, ...(analysis.project.media || [])]);
            const firstStaticImage = staticCapture.media.find(item => item.type !== 'video');
            analysis.project.thumbnail_url = analysis.project.thumbnail_url || firstStaticImage?.url || staticCapture.media[0].url;
          }
        }
      }

      if (!portfolioMediaStats(analysis.project.media || []).hasEnoughForPublishedCase) {
        const repoMedia = await collectRepoMedia(repoDir, analysis.project.title, checks);
        artifacts = mergeArtifacts(artifacts, repoMedia.artifacts);
        if (repoMedia.media.length) {
          analysis.project.media = limitPortfolioMedia([...(analysis.project.media || []), ...repoMedia.media]);
          const firstRepoImage = repoMedia.media.find(item => item.type !== 'video');
          analysis.project.thumbnail_url = analysis.project.thumbnail_url || firstRepoImage?.url || repoMedia.media[0].url;
          const screenshotVideo = await createScreenshotWalkthroughVideo(repoMedia.artifacts.screenshots, analysis.project.title, outputDir, checks);
          artifacts = mergeArtifacts(artifacts, screenshotVideo.artifacts);
          if (screenshotVideo.media.length) {
            analysis.project.media = limitPortfolioMedia([...(analysis.project.media || []), ...screenshotVideo.media]);
          }
        }
      }

      analysis.project.media = limitPortfolioMedia(analysis.project.media || []);
      const mediaStats = ensureImageThumbnail(analysis.project);
      if (mediaStats.hasEnoughForPublishedCase) {
        makeCheck(checks, 'source.portfolio-media', 'Portfolio case has multiple screenshots plus a walkthrough video', true, {
          count: analysis.project.media.length,
          imageCount: mediaStats.imageCount,
          videoCount: mediaStats.videoCount,
        });
      } else {
        makeCheck(checks, 'source.portfolio-media', 'Not enough real product media for a published case; project forced to draft and unfeatured', false, {
          count: analysis.project.media?.length || 0,
          imageCount: mediaStats.imageCount,
          videoCount: mediaStats.videoCount,
          thumbnail_url: analysis.project.thumbnail_url,
        }, 'warn');
        analysis.project.status = 'draft';
        analysis.project.featured = false;
        analysis.project.sort_order = 0;
      }
    } else {
      const repoMedia = await collectRepoMedia(repoDir, analysis.project.title, checks);
      artifacts = mergeArtifacts(artifacts, repoMedia.artifacts);
      if (repoMedia.media.length) {
        analysis.project.media = limitPortfolioMedia(repoMedia.media);
        analysis.project.thumbnail_url = analysis.project.thumbnail_url || repoMedia.media[0].url;
      }
      makeCheck(checks, 'browser.skip', 'Browser evidence skipped by flag', false, {}, 'warn');
    }

    await verifyDestinationContract(args.portfolioRoot, checks);
    await ensurePortfolioDeps(args.portfolioRoot, checks);

    // §1.2 + §1.3: assign media roles from filename/caption evidence and
    // auto-generate timeline (documented phases) + gallery (screenshots) blocks
    // before the payload is persisted, so admin/MCP/renderer all agree.
    enrichMediaRoles(analysis.project.media);
    analysis.project.blocks = autoGenerateBlocks(analysis.project.blocks, analysis.docs || '', analysis.project.media);
    makeCheck(checks, 'destination.blocks', 'Layout blocks derived from evidence (timeline phases + screenshot gallery)', true, {
      blockTypes: (analysis.project.blocks || []).map(block => block?.type),
      mediaRoles: (analysis.project.media || []).map(item => item?.role),
    }, 'warn');

    // Start the local site first so we can prefer uploaded /uploads URLs over
    // base64 (§2) before the payload is persisted through the MCP/production.
    const port = args.port || await getFreePort();
    baseUrl = `http://127.0.0.1:${port}`;
    server = startPortfolioServer(args.portfolioRoot, port, args.adminUser, args.adminPass);
    await waitForHttp(`${baseUrl}/api/projects`, 20000, server);
    makeCheck(checks, 'destination.server', 'Mast3kMedia local site starts before MCP update', true, { baseUrl });

    // §2: when POST /api/admin/uploads is reachable, swap base64 data URLs for
    // /uploads/<name> static URLs in both media and block-gallery items.
    const uploadToken = process.env.MAST3KMEDIA_ADMIN_TOKEN || args.adminPass || null;
    await preferUploadedMedia(baseUrl, uploadToken, analysis.project.media, checks);
    for (const block of analysis.project.blocks || []) {
      if (Array.isArray(block?.items)) await preferUploadedMedia(baseUrl, uploadToken, block.items, checks);
    }
    if (analysis.project.thumbnail_url?.startsWith('data:')) {
      const heroItem = (analysis.project.media || []).find(item => item.role === 'hero' && !item.url?.startsWith('data:'));
      if (heroItem) analysis.project.thumbnail_url = heroItem.url;
    }

    await fs.writeFile(path.join(outputDir, 'project.json'), JSON.stringify(analysis.project, null, 2));

    mcp = await upsertProjectThroughMcp(args.portfolioRoot, analysis.project, checks);

    if (args.production) {
      production = await upsertProductionProject(args.productionUrl, analysis.project, checks, args.adminUser, args.adminPass);
    } else {
      makeCheck(checks, 'production.skip', 'Production sync skipped by flag', false, {}, 'warn');
    }

    if (!args.noBrowser) {
      const localArtifacts = await runDestinationEvidence(
        baseUrl,
        analysis.project,
        outputDir,
        checks,
        args.adminUser,
        args.adminPass,
        args.headed,
        'mast3kmedia-local',
      );
      artifacts = mergeArtifacts(artifacts, localArtifacts);

      if (args.production) {
        const liveArtifacts = await runDestinationEvidence(
          args.productionUrl.replace(/\/$/, ''),
          analysis.project,
          outputDir,
          checks,
          args.adminUser,
          args.adminPass,
          args.headed,
          'mast3kmedia-live',
        );
        artifacts = mergeArtifacts(artifacts, liveArtifacts);
      }
    }

    const report = {
      generatedAt: new Date().toISOString(),
      target: args.target,
      repoDir,
      portfolioRoot: args.portfolioRoot,
      baseUrl,
      analysis,
      project: analysis.project,
      mcp,
      production,
      artifacts,
      checks,
    };
    await writeReports(outputDir, report);
    const failed = checks.filter(check => !check.passed && check.severity !== 'warn');
    console.log(`Repo-to-case ${failed.length ? 'FAILED' : 'PASSED'}: ${path.join(outputDir, 'report.md')}`);
    console.log(`Project payload: ${path.join(outputDir, 'project.json')}`);
    console.log(`Mast3kMedia slug: ${analysis.project.slug}`);
    if (failed.length) {
      for (const check of failed) console.log(`FAIL ${check.id}: ${check.label}`);
      process.exitCode = 1;
    }
  } catch (error) {
    makeCheck(checks, 'run.unhandled-error', 'Repo-to-case run completed without unhandled errors', false, { error: error.stack || error.message });
    const report = {
      generatedAt: new Date().toISOString(),
      target: args.target,
      repoDir,
      portfolioRoot: args.portfolioRoot,
      baseUrl,
      analysis,
      project: analysis?.project || null,
      mcp,
      production,
      artifacts,
      checks,
    };
    await writeReports(outputDir, report);
    console.error(`Repo-to-case failed: ${error.message}`);
    console.error(`Report: ${path.join(outputDir, 'report.md')}`);
    process.exitCode = 1;
  } finally {
    if (server?.child && !server.child.killed) server.child.kill('SIGTERM');
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main();
}
