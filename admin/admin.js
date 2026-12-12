'use strict';
/* ============================================================
   Mast3kMedia Admin Panel — full SPA
   ============================================================ */

// ── State ──────────────────────────────────────────────────────────────────────
const S = {
  token:    localStorage.getItem('m3k_token') || null,
  view:     'dashboard',
  projects: [],
  leads:    [],
  blogPosts: [],
  blogCategories: [],
  editId:   null,   // null = create, number = update
  blogEditId: null,
  tags:     [],
  tech:     [],
  metrics:  [],
  media:    [],
  blocks:   [],
  deleteTarget: null,
  deleteKind: null, // 'project' | 'blogPost' | 'blogCategory'
  filterStatus: '',
  filterQuery:  '',
  blogFilterStatus: '',
  blogFilterQuery: '',
  leadStatus: '',
  leadSource: '',
  leadOpenId: null,
  pricing: null,
  projectMode: 'table', // 'table' | 'kanban' | 'order' | 'health' | 'snapshots'
  selectedIds: new Set(),
  orderDraft: [],
  healthReport: null,
  snapshots: [],
  experience: null,
  experienceRevision: null,
  collections: [],
  editingCollection: null,
};

// ── API ────────────────────────────────────────────────────────────────────────
const api = {
  headers() {
    return { 'Content-Type': 'application/json', Authorization: `Bearer ${S.token}` };
  },
  async req(method, url, body) {
    const res = await fetch(url, {
      method,
      headers: this.headers(),
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) {
      S.token = null;
      localStorage.removeItem('m3k_token');
      showLogin();
    }
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  },
  async login(u, p) {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: u, password: p }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Forkert brugernavn eller adgangskode');
    return data;
  },
  me:          ()         => api.req('GET',    '/api/auth/me'),
  getStats:    ()         => api.req('GET',    '/api/admin/stats'),
  getProjects: ()         => api.req('GET',    '/api/admin/projects'),
  getLeads:    ()         => api.req('GET',    '/api/admin/leads'),
  updateLead:  (id, d)    => api.req('PATCH',  `/api/admin/leads/${id}`, d),
  deleteLead:  (id)       => api.req('DELETE', `/api/admin/leads/${id}`),
  getPricing:  ()         => api.req('GET',    '/api/admin/pricing'),
  pricingDefaults: ()     => api.req('GET',    '/api/admin/pricing/defaults'),
  savePricing: (d)        => api.req('PUT',    '/api/admin/pricing', d),
  createProject: (d)      => api.req('POST',   '/api/admin/projects', d),
  updateProject: (id, d)  => api.req('PUT',    `/api/admin/projects/${id}`, d),
  deleteProject: (id)     => api.req('DELETE', `/api/admin/projects/${id}`),
  setStatus:   (id, s)    => api.req('PATCH',  `/api/admin/projects/${id}/status`, { status: s }),
  setFeatured: (id, f)    => api.req('PATCH',  `/api/admin/projects/${id}/featured`, { featured: f }),
  reorderProjects: (order)=> api.req('POST',   '/api/admin/projects/reorder', { order }),
  cloneProject:(ref, d={})=> api.req('POST',   `/api/admin/projects/${encodeURIComponent(ref)}/clone`, d),
  batchProjects:(d)       => api.req('POST',   '/api/admin/projects/batch', d),
  previewProject:(ref, h=24)=> api.req('POST', `/api/admin/projects/${encodeURIComponent(ref)}/preview`, { hours: h }),
  validateProject:(ref)   => api.req('GET',    `/api/admin/projects/${encodeURIComponent(ref)}/validate?remote=0`),
  getPortfolioHealth: ()  => api.req('GET',    '/api/admin/portfolio/health'),
  getSnapshots:(ref='')   => api.req('GET',    `/api/admin/snapshots${ref ? '?ref=' + encodeURIComponent(ref) : ''}`),
  restoreSnapshot:(id)    => api.req('POST',   `/api/admin/snapshots/${id}/restore`),
  getExperience: ()       => api.req('GET',    '/api/admin/portfolio/experience'),
  experienceDefaults: ()  => api.req('GET',    '/api/admin/portfolio/experience/defaults'),
  saveExperience: (d)     => api.req('PUT',    '/api/admin/portfolio/experience', d),
  getCollections: ()      => api.req('GET',    '/api/admin/collections'),
  createCollection: (d)   => api.req('POST',   '/api/admin/collections', d),
  updateCollection: (ref, d) => api.req('PUT', `/api/admin/collections/${encodeURIComponent(ref)}`, d),
  deleteCollection: (ref) => api.req('DELETE', `/api/admin/collections/${encodeURIComponent(ref)}`),
  getBlogPosts: ()        => api.req('GET',    '/api/admin/blog/posts'),
  getBlogPost:  (id)      => api.req('GET',    `/api/admin/blog/posts/${id}`),
  createBlogPost: (d)     => api.req('POST',   '/api/admin/blog/posts', d),
  updateBlogPost: (id, d) => api.req('PUT',    `/api/admin/blog/posts/${id}`, d),
  deleteBlogPost: (id)    => api.req('DELETE', `/api/admin/blog/posts/${id}`),
  setBlogStatus: (id, s)  => api.req('PATCH',  `/api/admin/blog/posts/${id}/status`, { status: s }),
  getBlogCategories: ()   => api.req('GET',    '/api/admin/blog/categories'),
  createBlogCategory: (d) => api.req('POST',   '/api/admin/blog/categories', d),
  updateBlogCategory: (id, d) => api.req('PUT', `/api/admin/blog/categories/${id}`, d),
  deleteBlogCategory: (id) => api.req('DELETE', `/api/admin/blog/categories/${id}`),
  async upload(file) {
    const res = await fetch('/api/admin/uploads', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${S.token}`,
        'Content-Type': file.type || 'application/octet-stream',
        'X-Filename': file.name || 'upload',
      },
      body: file,
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) {
      S.token = null;
      localStorage.removeItem('m3k_token');
      showLogin();
    }
    if (!res.ok) throw new Error(data.error || `Upload fejlede (HTTP ${res.status})`);
    return data;
  },
};

// ── Helpers ────────────────────────────────────────────────────────────────────
const $ = (sel, ctx = document) => ctx.querySelector(sel);
const $$ = (sel, ctx = document) => [...ctx.querySelectorAll(sel)];
const el = (tag, cls, html) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  return e;
};

const slugify = (s) =>
  String(s).toLowerCase().trim()
    .replace(/æ/g,'ae').replace(/ø/g,'oe').replace(/å/g,'aa')
    .replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'');

const esc = (s) => String(s ?? '')
  .replace(/&/g,'&amp;')
  .replace(/</g,'&lt;')
  .replace(/>/g,'&gt;')
  .replace(/"/g,'&quot;')
  .replace(/'/g,'&#39;');

const fmtDate = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso + (iso.includes('Z') ? '' : 'Z'));
  return d.toLocaleDateString('da-DK', { day:'numeric', month:'short', year:'numeric' });
};

// ── Toasts ────────────────────────────────────────────────────────────────────
function toast(msg, type = 'info') {
  const icons = {
    success: '<path d="M20 6 9 17l-5-5"/>',
    error:   '<path d="M18 6 6 18M6 6l12 12"/>',
    info:    '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
  };
  const t = el('div', `toast toast-${type}`);
  t.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">${icons[type]||icons.info}</svg><span>${esc(msg)}</span>`;
  $('#toastContainer').appendChild(t);
  const dismiss = () => {
    t.classList.add('leaving');
    setTimeout(() => t.remove(), 300);
  };
  setTimeout(dismiss, 4000);
  t.addEventListener('click', dismiss);
}

// ── Modal ──────────────────────────────────────────────────────────────────────
function showModal(title, body, onConfirm, confirmLabel = 'Slet') {
  const modal = $('#deleteModal');
  $('#modalTitle').textContent = title;
  $('#modalBody').textContent  = body;
  $('#modalConfirm').textContent = confirmLabel;
  modal.hidden = false;
  const cancel  = () => { modal.hidden = true; };
  const confirm = () => { modal.hidden = true; onConfirm(); };
  $('#modalCancel').onclick  = cancel;
  $('#modalConfirm').onclick = confirm;
  modal.onclick = (e) => { if (e.target === modal) cancel(); };
}

// ── Auth ───────────────────────────────────────────────────────────────────────
async function checkAuth() {
  if (!S.token) return showLogin();
  try {
    await api.me();
    showApp();
  } catch {
    S.token = null;
    localStorage.removeItem('m3k_token');
    showLogin();
  }
}

function showLogin() {
  $('#loginScreen').hidden = false;
  $('#appShell').hidden    = true;
}

function showApp() {
  $('#loginScreen').hidden = true;
  $('#appShell').hidden    = false;
  navigate(S.view);
}

function logout() {
  S.token = null;
  localStorage.removeItem('m3k_token');
  showLogin();
  toast('Logget ud', 'info');
}

// ── Login form ─────────────────────────────────────────────────────────────────
$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = $('#loginBtn');
  const txt = btn.querySelector('.btn-text');
  const spin= btn.querySelector('.btn-spinner');
  const errEl = $('#loginError');
  errEl.hidden = true;
  btn.disabled = true; txt.hidden = true; spin.hidden = false;

  const username = $('#loginUser').value.trim();
  const password = $('#loginPass').value;
  try {
    const res = await api.login(username, password);
    if (!res.token) throw new Error('Login svarede uden adgangstoken');
    S.token = res.token;
    localStorage.setItem('m3k_token', res.token);
    showApp();
  } catch (err) {
    errEl.textContent = err.message || 'Forkert brugernavn eller adgangskode';
    errEl.hidden = false;
  } finally {
    btn.disabled = false; txt.hidden = false; spin.hidden = true;
  }
});

// ── Password toggle ────────────────────────────────────────────────────────────
$('.pw-toggle').addEventListener('click', () => {
  const input = $('#loginPass');
  input.type = input.type === 'password' ? 'text' : 'password';
});

// ── Logout ─────────────────────────────────────────────────────────────────────
$('#logoutBtn').addEventListener('click', logout);

// ── Sidebar toggle (mobile) ────────────────────────────────────────────────────
const sidebarOverlay = el('div', 'sidebar-overlay');
document.body.appendChild(sidebarOverlay);

$('#sidebarToggle').addEventListener('click', () => {
  const open = $('#sidebar').classList.toggle('open');
  sidebarOverlay.classList.toggle('show', open);
});
sidebarOverlay.addEventListener('click', () => {
  $('#sidebar').classList.remove('open');
  sidebarOverlay.classList.remove('show');
});

// ── Navigation ─────────────────────────────────────────────────────────────────
function navigate(view, params = {}) {
  S.view = view;
  Object.assign(S, params);

  // Update sidebar active state
  $$('.snav-item[data-view]').forEach(a => {
    a.classList.toggle('active', a.dataset.view === view);
  });

  // Show correct view
  const views = ['dashboardView','leadsView','pricingView','projectsView','portfolioStudioView','formView','blogPostsView','blogFormView','blogCategoriesView'];
  const map   = {
    dashboard:'dashboardView', leads:'leadsView', pricing:'pricingView', projects:'projectsView',
    portfolioStudio:'portfolioStudioView', form:'formView',
    blogPosts:'blogPostsView', blogForm:'blogFormView', blogCategories:'blogCategoriesView',
  };
  views.forEach(id => { $(`.view#${id}`) && ($(`.view#${id}`).hidden = (map[view] !== id)); });

  // Topbar title
  const titles = {
    dashboard: 'Dashboard', leads: 'Henvendelser', pricing: 'Prisberegner', projects: 'Projekter',
    portfolioStudio: 'Visninger & Samlinger',
    form: S.editId ? 'Rediger projekt' : 'Nyt projekt',
    blogPosts: 'Blog-indlæg',
    blogForm: S.blogEditId ? 'Rediger indlæg' : 'Nyt indlæg',
    blogCategories: 'Kategorier',
  };
  $('#topbarTitle').textContent = titles[view] || '';

  // Clear topbar actions
  $('#topbarActions').innerHTML = '';

  // Load view content
  if (view === 'dashboard') loadDashboard();
  if (view === 'leads')     loadLeads();
  if (view === 'pricing')   loadPricing();
  if (view === 'projects')  loadProjects();
  if (view === 'portfolioStudio') loadPortfolioStudio();
  if (view === 'form')      loadForm();
  if (view === 'blogPosts') loadBlogPosts();
  if (view === 'blogForm')  loadBlogForm();
  if (view === 'blogCategories') loadBlogCategories();

  // Attach topbar buttons for form
  if (view === 'form') {
    const actions = $('#topbarActions');
    const draftBtn = el('button','btn-outline','Gem kladde');
    const pubBtn   = el('button','btn-primary','<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12h14M12 5l7 7-7 7"/></svg> Publicer');
    draftBtn.onclick = () => submitForm('draft');
    pubBtn.onclick   = () => submitForm('published');
    actions.append(draftBtn, pubBtn);
  }
  if (view === 'blogForm') {
    const actions = $('#topbarActions');
    const draftBtn = el('button','btn-outline','Gem kladde');
    const pubBtn   = el('button','btn-primary','Publicer');
    draftBtn.onclick = () => submitBlogForm('draft');
    pubBtn.onclick   = () => submitBlogForm('published');
    actions.append(draftBtn, pubBtn);
  }
  if (view === 'pricing') {
    const actions = $('#topbarActions');
    const resetBtn = el('button', 'btn-outline', 'Nulstil til standard');
    const saveBtn = el('button', 'btn-primary', 'Gem prisberegner');
    resetBtn.onclick = resetPricingEditor;
    saveBtn.onclick = savePricingEditor;
    actions.append(resetBtn, saveBtn);
  }
  if (view === 'portfolioStudio') {
    const actions = $('#topbarActions');
    const resetBtn = el('button', 'btn-outline', 'Nulstil visninger');
    const saveBtn = el('button', 'btn-primary', 'Gem visningsoplevelse');
    resetBtn.onclick = resetExperienceEditor;
    saveBtn.onclick = saveExperienceEditor;
    actions.append(resetBtn, saveBtn);
  }
}

// Delegate nav clicks
document.addEventListener('click', (e) => {
  const a = e.target.closest('[data-view]');
  if (a && !a.closest('#projectForm') && !a.closest('#blogPostForm') && !a.closest('#blogCatForm')) {
    e.preventDefault();
    navigate(a.dataset.view);
  }
});

// ── Dashboard ──────────────────────────────────────────────────────────────────
async function loadDashboard() {
  try {
    const [stats, projects] = await Promise.all([api.getStats(), api.getProjects()]);
    S.projects = projects;

    // Stat cards
    $('#statTotal').textContent     = stats.total;
    $('#statPublished').textContent = stats.published;
    $('#statDrafts').textContent    = stats.drafts;
    $('#statFeatured').textContent  = stats.featured;
    $$('.stat-card.loading').forEach(c => c.classList.remove('loading'));

    // Badge
    const badge = $('#projectCount');
    if (badge) badge.textContent = stats.total;
    const leadBadge = $('#leadCount');
    if (leadBadge) leadBadge.textContent = stats.new_leads || stats.leads || '';
    const blogBadge = $('#blogPostCount');
    if (blogBadge) blogBadge.textContent = stats.blog_posts || '';
    const catBadge = $('#blogCatCount');
    if (catBadge) catBadge.textContent = stats.blog_categories || '';
    const colBadge = $('#collectionCount');
    if (colBadge) colBadge.textContent = stats.collections || '';

    // Recent projects table (last 5)
    renderProjectsTable($('#dashProjectsList'), projects.slice(0, 5), true);
  } catch (err) {
    toast('Kunne ikke hente data: ' + err.message, 'error');
  }
}

// ── Leads list ────────────────────────────────────────────────────────────────
const LEAD_STATUS = {
  new: 'Ny',
  contacted: 'Kontaktet',
  qualified: 'Kvalificeret',
  archived: 'Arkiveret',
};
const LEAD_SOURCE = { kontakt: 'Kontakt', pris: 'Prisberegner', hero: 'Forside' };

function leadSourceLabel(source) {
  return LEAD_SOURCE[source] || source || 'Formular';
}

async function loadLeads() {
  try {
    S.leads = await api.getLeads();
    const badge = $('#leadCount');
    if (badge) badge.textContent = S.leads.filter(l => l.status === 'new').length || '';
    const statusFilter = $('#leadStatusFilter');
    const sourceFilter = $('#leadSourceFilter');
    if (statusFilter && !statusFilter._bound) {
      statusFilter._bound = true;
      statusFilter.value = S.leadStatus;
      statusFilter.onchange = () => { S.leadStatus = statusFilter.value; renderLeads(); };
    }
    if (sourceFilter && !sourceFilter._bound) {
      sourceFilter._bound = true;
      sourceFilter.value = S.leadSource;
      sourceFilter.onchange = () => { S.leadSource = sourceFilter.value; renderLeads(); };
    }
    renderLeads();
  } catch (err) {
    toast('Kunne ikke hente henvendelser: ' + err.message, 'error');
  }
}

function filteredLeads() {
  return S.leads.filter((lead) => {
    if (S.leadStatus && lead.status !== S.leadStatus) return false;
    if (S.leadSource && lead.source !== S.leadSource) return false;
    return true;
  });
}

function renderLeads() {
  const leads = filteredLeads();
  const open = S.leadOpenId ? S.leads.find((lead) => lead.id === S.leadOpenId) : null;
  renderLeadDetail(open);
  renderLeadsTable($('#leadsTable'), leads);
}

function renderLeadDetail(lead) {
  const box = $('#leadDetail');
  if (!box) return;
  if (!lead) { box.hidden = true; box.innerHTML = ''; return; }
  const meta = lead.metadata || {};
  box.hidden = false;
  box.innerHTML = `
    <div class="lead-detail-head">
      <div>
        <h3>${esc(lead.name || lead.email)}</h3>
        <p class="muted small">${esc(leadSourceLabel(lead.source))} · ${esc(fmtDate(lead.created_at))}</p>
      </div>
      <button type="button" class="btn-ghost" id="leadClose">Luk</button>
    </div>
    <div class="lead-meta">
      <div><span class="muted small">Email</span><div><a href="mailto:${esc(lead.email)}">${esc(lead.email)}</a></div></div>
      <div><span class="muted small">Firma</span><div>${esc(lead.company || '—')}</div></div>
      <div><span class="muted small">Telefon</span><div>${esc(meta.phone || '—')}</div></div>
      <div><span class="muted small">Type</span><div>${esc(lead.project_type || '—')}</div></div>
      <div><span class="muted small">Mål</span><div>${esc(lead.goal || '—')}</div></div>
      <div><span class="muted small">Budget</span><div>${esc(lead.budget || '—')}</div></div>
      <div><span class="muted small">Tidslinje</span><div>${esc(lead.timeline || '—')}</div></div>
    </div>
    <div class="field-group">
      <label>Besked</label>
      <div class="lead-brief-full">${esc(lead.brief || 'Ingen besked.')}</div>
    </div>
    <div class="field-row" style="margin-top:1rem">
      <div class="field-group">
        <label for="leadStatusEdit">Status</label>
        <select id="leadStatusEdit">
          ${Object.entries(LEAD_STATUS).map(([key, label]) => `<option value="${key}"${lead.status === key ? ' selected' : ''}>${label}</option>`).join('')}
        </select>
      </div>
      <div class="field-group">
        <label for="leadNotes">Interne noter</label>
        <textarea id="leadNotes" rows="3" placeholder="Kun synligt her i admin">${esc(lead.notes || '')}</textarea>
      </div>
    </div>
    <div class="lead-detail-actions">
      <button type="button" class="btn-primary" id="leadSave">Gem</button>
      <button type="button" class="btn-outline" id="leadDelete">Slet henvendelse</button>
    </div>
  `;
  $('#leadClose').onclick = () => { S.leadOpenId = null; renderLeads(); };
  $('#leadSave').onclick = () => saveLead(lead.id);
  $('#leadDelete').onclick = () => {
    showModal('Slet henvendelse?', 'Beskeden fra ' + (lead.email || 'denne kontakt') + ' slettes permanent.', async () => {
      try {
        await api.deleteLead(lead.id);
        S.leads = S.leads.filter((row) => row.id !== lead.id);
        S.leadOpenId = null;
        const badge = $('#leadCount');
        if (badge) badge.textContent = S.leads.filter(l => l.status === 'new').length || '';
        toast('Henvendelse slettet', 'success');
        renderLeads();
      } catch (err) { toast(err.message, 'error'); }
    });
  };
}

async function saveLead(id) {
  try {
    const updated = await api.updateLead(id, {
      status: $('#leadStatusEdit').value,
      notes: $('#leadNotes').value,
    });
    const idx = S.leads.findIndex((lead) => lead.id === id);
    if (idx >= 0) S.leads[idx] = updated;
    const badge = $('#leadCount');
    if (badge) badge.textContent = S.leads.filter(l => l.status === 'new').length || '';
    toast('Henvendelse gemt', 'success');
    renderLeads();
  } catch (err) {
    toast(err.message, 'error');
  }
}

function renderLeadsTable(container, leads) {
  if (!leads.length) {
    container.innerHTML = '<div class="table-empty">Ingen henvendelser i det her filter.</div>';
    return;
  }

  const table = el('table');
  table.innerHTML = `
    <thead>
      <tr>
        <th>Kontakt</th>
        <th>Formular</th>
        <th>Projekt</th>
        <th>Status</th>
        <th>Modtaget</th>
        <th></th>
      </tr>
    </thead>
    <tbody>
      ${leads.map((lead) => `
        <tr class="${lead.status === 'new' ? 'is-new' : ''}">
          <td>
            <strong>${esc(lead.name || 'Ukendt')}</strong>
            <div class="muted small">${esc(lead.email)}</div>
            ${lead.company ? `<div class="muted small">${esc(lead.company)}</div>` : ''}
          </td>
          <td><span class="status-badge">${esc(leadSourceLabel(lead.source))}</span></td>
          <td>
            <div>${esc(lead.project_type || '')}</div>
            <div class="muted small">${esc(lead.goal || '')}</div>
          </td>
          <td>${esc(LEAD_STATUS[lead.status] || lead.status)}</td>
          <td>${fmtDate(lead.created_at)}</td>
          <td class="td-actions">
            <button type="button" class="btn-ghost" data-lead-open="${lead.id}">Åbn</button>
          </td>
        </tr>
      `).join('')}
    </tbody>
  `;
  container.innerHTML = '';
  container.appendChild(table);
  container.querySelectorAll('[data-lead-open]').forEach((btn) => {
    btn.onclick = () => {
      S.leadOpenId = Number(btn.dataset.leadOpen);
      renderLeads();
      $('#leadDetail')?.scrollIntoView({ block: 'nearest' });
    };
  });
}

// ── Projects list & multi-mode management studio ──────────────────────────────
async function loadProjects() {
  try {
    S.projects = await api.getProjects();
    const badge = $('#projectCount');
    if (badge) badge.textContent = S.projects.length;
    S.selectedIds = new Set([...S.selectedIds].filter(id => S.projects.some(p => p.id === id)));
    renderProjectModeTabs();
    await renderActiveProjectsMode();
  } catch (err) {
    toast('Kunne ikke hente projekter: ' + err.message, 'error');
  }

  $('#newProjectBtn').onclick = () => navigate('form', { editId: null });
  const gotoExp = $('#gotoExperienceBtn');
  if (gotoExp) gotoExp.onclick = () => navigate('portfolioStudio');

  $('#projectSearch').oninput = debounce(() => {
    S.filterQuery = $('#projectSearch').value.toLowerCase();
    renderActiveProjectsMode();
  }, 200);
  $('#statusFilter').onchange = () => {
    S.filterStatus = $('#statusFilter').value;
    renderActiveProjectsMode();
  };
}

function renderProjectModeTabs() {
  const wrap = $('#adminProjectModes');
  if (!wrap) return;
  wrap.querySelectorAll('[data-pmode]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.pmode === S.projectMode);
    btn.onclick = () => {
      S.projectMode = btn.dataset.pmode;
      renderProjectModeTabs();
      renderActiveProjectsMode();
    };
  });
}

function getFilteredProjectsList() {
  return S.projects.filter(p => {
    const matchQ = !S.filterQuery || p.title.toLowerCase().includes(S.filterQuery) ||
                   (p.description || '').toLowerCase().includes(S.filterQuery) ||
                   (p.category || '').toLowerCase().includes(S.filterQuery) ||
                   (p.slug || '').toLowerCase().includes(S.filterQuery);
    const matchS = !S.filterStatus || p.status === S.filterStatus;
    return matchQ && matchS;
  });
}

async function renderActiveProjectsMode() {
  const tableWrap = $('#projectsTable');
  const altWrap = $('#projectsAltMode');
  const bulkBar = $('#projectsBulkBar');
  const filtered = getFilteredProjectsList();

  if (S.projectMode === 'table') {
    tableWrap.hidden = false;
    altWrap.hidden = true;
    renderBulkBar();
    renderProjectsTable(tableWrap, filtered, false);
    return;
  }

  tableWrap.hidden = true;
  if (bulkBar) bulkBar.hidden = true;
  altWrap.hidden = false;

  if (S.projectMode === 'kanban') {
    renderKanbanBoard(altWrap, filtered);
  } else if (S.projectMode === 'order') {
    renderOrderOrganizer(altWrap, S.projects);
  } else if (S.projectMode === 'health') {
    altWrap.innerHTML = '<div class="table-empty">Kører sundheds- og valideringsradar…</div>';
    try {
      S.healthReport = await api.getPortfolioHealth();
      renderHealthRadar(altWrap, S.healthReport);
    } catch (err) {
      altWrap.innerHTML = `<div class="table-empty">Fejl: ${esc(err.message)}</div>`;
    }
  } else if (S.projectMode === 'snapshots') {
    altWrap.innerHTML = '<div class="table-empty">Henter versionshistorik…</div>';
    try {
      S.snapshots = await api.getSnapshots();
      renderSnapshotsView(altWrap, S.snapshots);
    } catch (err) {
      altWrap.innerHTML = `<div class="table-empty">Fejl: ${esc(err.message)}</div>`;
    }
  }
}

function renderFilteredProjects() {
  renderActiveProjectsMode();
}

function renderBulkBar() {
  const bar = $('#projectsBulkBar');
  if (!bar) return;
  if (!S.selectedIds.size || S.projectMode !== 'table') {
    bar.hidden = true;
    return;
  }
  bar.hidden = false;
  const refs = [...S.selectedIds].map(String);
  bar.innerHTML = `
    <div><strong>${refs.length}</strong> valgt til massehandling</div>
    <div style="display:flex;gap:0.45rem;flex-wrap:wrap">
      <button type="button" class="btn-primary" data-bulk="publish">Publicer</button>
      <button type="button" class="btn-outline" data-bulk="draft">Sæt til kladde</button>
      <button type="button" class="btn-outline" data-bulk="feature">Gør featured</button>
      <button type="button" class="btn-outline" data-bulk="unfeature">Fjern featured</button>
      <button type="button" class="btn-ghost" data-bulk="clear">Ryd valg</button>
    </div>
  `;
  bar.querySelectorAll('[data-bulk]').forEach(btn => {
    btn.onclick = async () => {
      const act = btn.dataset.bulk;
      if (act === 'clear') {
        S.selectedIds.clear();
        renderActiveProjectsMode();
        return;
      }
      const patch = { refs };
      if (act === 'publish') patch.status = 'published';
      if (act === 'draft') patch.status = 'draft';
      if (act === 'feature') patch.featured = true;
      if (act === 'unfeature') patch.featured = false;
      try {
        const res = await api.batchProjects(patch);
        toast(`Opdaterede ${res.updated_count} projekt(er)`, 'success');
        S.selectedIds.clear();
        await loadProjects();
      } catch (err) {
        toast(err.message, 'error');
      }
    };
  });
}

function renderProjectsTable(container, projects, compact = false) {
  if (!projects.length) {
    container.innerHTML = '<div class="table-empty">Ingen projekter fundet.</div>';
    return;
  }

  const allChecked = !compact && projects.length > 0 && projects.every(p => S.selectedIds.has(p.id));
  const table = el('table');
  table.innerHTML = `
    <thead>
      <tr>
        ${!compact ? `<th style="width:36px"><input type="checkbox" id="${container.id}_all" ${allChecked ? 'checked' : ''} aria-label="Vælg alle" /></th>` : ''}
        <th>Titel</th>
        <th>Kategori</th>
        <th>Status</th>
        <th>Featured</th>
        ${!compact ? '<th>Sortér</th>' : ''}
        <th>Oprettet</th>
        <th style="text-align:right">Handlinger</th>
      </tr>
    </thead>
    <tbody id="${container.id}_tbody"></tbody>
  `;

  const tbody = table.querySelector('tbody');
  projects.forEach(p => {
    const tr = el('tr');
    const star = p.featured
      ? '<svg viewBox="0 0 24 24" fill="#00FF88" stroke="#00FF88" stroke-width="1.5"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>'
      : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>';

    tr.innerHTML = `
      ${!compact ? `<td><input type="checkbox" class="proj-sel-cb" data-id="${p.id}" ${S.selectedIds.has(p.id) ? 'checked' : ''} aria-label="Vælg ${esc(p.title)}" /></td>` : ''}
      <td>
        <div class="td-title">${esc(p.title)}</div>
        ${p.slug ? `<div class="td-cat mono" style="margin-top:2px">/arbejde/${esc(p.slug)}</div>` : ''}
      </td>
      <td class="td-cat">${esc(p.category)}${p.industry ? `<div class="muted small">${esc(p.industry)}</div>` : ''}</td>
      <td><span class="badge badge-${p.status}">${p.status === 'published' ? 'Publiceret' : 'Kladde'}</span></td>
      <td>
        <button class="star-btn ${p.featured ? 'on' : ''}" data-id="${p.id}" data-featured="${p.featured ? 1 : 0}" aria-label="Toggle featured">
          ${star}
        </button>
      </td>
      ${!compact ? `<td class="td-cat">${p.sort_order ?? 0}</td>` : ''}
      <td class="td-cat">${fmtDate(p.created_at)}</td>
      <td>
        <div class="td-actions">
          <button class="ico-btn preview-btn" data-slug="${esc(p.slug)}" title="Åbn/kopiér signeret preview-link (24t)">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
          </button>
          ${!compact ? `<button class="ico-btn clone-btn" data-id="${p.id}" title="Klon som kladde">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
          </button>` : ''}
          <button class="ico-btn edit-btn" data-id="${p.id}" title="Rediger">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4z"/></svg>
          </button>
          <button class="ico-btn status-btn" data-id="${p.id}" data-status="${p.status}" title="${p.status === 'published' ? 'Sæt til kladde' : 'Publicer'}">
            ${p.status === 'published'
              ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M17 1l4 4-4 4M3 11V9a4 4 0 0 1 4-4h14M7 23l-4-4 4-4M21 13v2a4 4 0 0 1-4 4H3"/></svg>'
              : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="10"/><path d="M10 8l6 4-6 4V8z"/></svg>'
            }
          </button>
          <button class="ico-btn danger del-btn" data-id="${p.id}" data-title="${esc(p.title)}" title="Slet">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6M9 6V4h6v2"/></svg>
          </button>
        </div>
      </td>
    `;
    tbody.appendChild(tr);
  });

  container.innerHTML = '';
  container.appendChild(table);

  const allCb = container.querySelector(`#${container.id}_all`);
  if (allCb) {
    allCb.onchange = () => {
      projects.forEach(p => {
        if (allCb.checked) S.selectedIds.add(p.id);
        else S.selectedIds.delete(p.id);
      });
      renderBulkBar();
      renderProjectsTable(container, projects, compact);
    };
  }
  container.querySelectorAll('.proj-sel-cb').forEach(cb => {
    cb.onchange = () => {
      const id = Number(cb.dataset.id);
      if (cb.checked) S.selectedIds.add(id);
      else S.selectedIds.delete(id);
      renderBulkBar();
    };
  });

  // Preview link
  container.querySelectorAll('.preview-btn').forEach(btn => {
    btn.onclick = async () => {
      try {
        const res = await api.previewProject(btn.dataset.slug, 24);
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(window.location.origin + res.path);
        }
        window.open(res.path, '_blank', 'noopener');
        toast('Preview-link åbnet og kopieret (gyldigt 24t)', 'success');
      } catch (err) { toast(err.message, 'error'); }
    };
  });

  // Clone
  container.querySelectorAll('.clone-btn').forEach(btn => {
    btn.onclick = async () => {
      try {
        const cloned = await api.cloneProject(btn.dataset.id);
        toast(`Klonet som "${cloned.title}"`, 'success');
        await loadProjects();
      } catch (err) { toast(err.message, 'error'); }
    };
  });

  // Edit
  container.querySelectorAll('.edit-btn').forEach(btn => {
    btn.onclick = () => navigate('form', { editId: parseInt(btn.dataset.id) });
  });

  // Toggle status
  container.querySelectorAll('.status-btn').forEach(btn => {
    btn.onclick = async () => {
      const newStatus = btn.dataset.status === 'published' ? 'draft' : 'published';
      try {
        await api.setStatus(btn.dataset.id, newStatus);
        toast(`Projekt ${newStatus === 'published' ? 'publiceret' : 'sat til kladde'}`, 'success');
        if (S.view === 'dashboard') loadDashboard();
        else loadProjects();
      } catch (err) { toast(err.message, 'error'); }
    };
  });

  // Toggle featured
  container.querySelectorAll('.star-btn').forEach(btn => {
    btn.onclick = async () => {
      const featured = btn.dataset.featured === '0';
      try {
        await api.setFeatured(btn.dataset.id, featured);
        toast(`${featured ? 'Tilføjet til' : 'Fjernet fra'} featured`, 'success');
        if (S.view === 'dashboard') loadDashboard();
        else loadProjects();
      } catch (err) { toast(err.message, 'error'); }
    };
  });

  // Delete
  container.querySelectorAll('.del-btn').forEach(btn => {
    btn.onclick = () => {
      showModal(
        `Slet "${btn.dataset.title}"?`,
        'Projektet fjernes fra listen (et snapshot gemmes, så det kan gendannes under Snapshots).',
        async () => {
          try {
            await api.deleteProject(btn.dataset.id);
            toast('Projekt slettet (snapshot gemt)', 'success');
            if (S.view === 'dashboard') loadDashboard();
            else loadProjects();
          } catch (err) { toast(err.message, 'error'); }
        }
      );
    };
  });
}

// ── Kanban Pipeline Mode ───────────────────────────────────────────────────────
function renderKanbanBoard(container, projects) {
  const cols = [
    { key: 'draft', title: 'Kladder', items: projects.filter(p => p.status === 'draft') },
    { key: 'published', title: 'Publicerede', items: projects.filter(p => p.status === 'published' && !p.featured) },
    { key: 'featured', title: 'Featured på forsiden', items: projects.filter(p => p.status === 'published' && p.featured) },
  ];

  container.innerHTML = `<div class="admin-kanban">
    ${cols.map(col => `
      <div class="ak-col" data-kcol="${col.key}">
        <div class="ak-head">
          <h4>${esc(col.title)}</h4>
          <span class="snav-badge">${col.items.length}</span>
        </div>
        <div class="ak-cards">
          ${col.items.map(p => `
            <div class="ak-card" draggable="true" data-kid="${p.id}">
              <strong>${esc(p.title)}</strong>
              <div class="ak-card-meta">${esc(p.category)} · ${esc(p.year)} · #${p.sort_order ?? 0}</div>
              <div class="ak-card-actions">
                <button type="button" class="btn-ghost" data-kedit="${p.id}">Rediger</button>
                ${col.key !== 'draft' ? `<button type="button" class="btn-ghost" data-kmove="${p.id}" data-target="draft">→ Kladde</button>` : ''}
                ${col.key !== 'published' ? `<button type="button" class="btn-ghost" data-kmove="${p.id}" data-target="published">→ Publicer</button>` : ''}
                ${col.key !== 'featured' ? `<button type="button" class="btn-ghost" data-kmove="${p.id}" data-target="featured">→ Featured ★</button>` : ''}
              </div>
            </div>
          `).join('') || '<div class="muted small">Træk et projekt hertil</div>'}
        </div>
      </div>
    `).join('')}
  </div>`;

  const applyColumnMove = async (id, target) => {
    const patch = { refs: [String(id)] };
    if (target === 'draft') { patch.status = 'draft'; patch.featured = false; }
    if (target === 'published') { patch.status = 'published'; patch.featured = false; }
    if (target === 'featured') { patch.status = 'published'; patch.featured = true; }
    try {
      await api.batchProjects(patch);
      toast('Pipeline opdateret', 'success');
      await loadProjects();
    } catch (err) { toast(err.message, 'error'); }
  };

  let dragId = null;
  container.querySelectorAll('.ak-card').forEach(card => {
    card.addEventListener('dragstart', () => { dragId = card.dataset.kid; });
  });
  container.querySelectorAll('.ak-col').forEach(col => {
    col.addEventListener('dragover', (e) => { e.preventDefault(); col.classList.add('drag-over'); });
    col.addEventListener('dragleave', () => col.classList.remove('drag-over'));
    col.addEventListener('drop', (e) => {
      e.preventDefault();
      col.classList.remove('drag-over');
      if (dragId) applyColumnMove(dragId, col.dataset.kcol);
    });
  });
  container.querySelectorAll('[data-kedit]').forEach(btn => {
    btn.onclick = () => navigate('form', { editId: Number(btn.dataset.kedit) });
  });
  container.querySelectorAll('[data-kmove]').forEach(btn => {
    btn.onclick = () => applyColumnMove(btn.dataset.kmove, btn.dataset.target);
  });
}

// ── Visual Drag-and-Drop Order Mode ────────────────────────────────────────────
function renderOrderOrganizer(container, projects) {
  S.orderDraft = [...projects].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));

  function paint() {
    container.innerHTML = `
      <div class="price-card" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.8rem">
        <div>
          <strong>Træk og slip for at ændre visningsrækkefølgen</strong>
          <div class="muted small">Laveste nummer vises først på forsiden og /arbejde.html.</div>
        </div>
        <button type="button" class="btn-primary" id="saveOrderBtn">Gem ny rækkefølge</button>
      </div>
      <div class="admin-order-list" id="orderListRoot">
        ${S.orderDraft.map((p, idx) => `
          <div class="ao-row" draggable="true" data-oidx="${idx}">
            <span class="ao-num">${String(idx + 1).padStart(2, '0')}</span>
            <div style="flex:1">
              <strong>${esc(p.title)}</strong>
              <span class="muted small" style="margin-left:0.5rem">${esc(p.category)} · ${p.status === 'published' ? 'Publiceret' : 'Kladde'}${p.featured ? ' · ★ Featured' : ''}</span>
            </div>
            <div style="display:flex;gap:0.35rem">
              <button type="button" class="btn-ghost" data-omove="${idx}" data-dir="-1" ${idx === 0 ? 'disabled' : ''}>Op</button>
              <button type="button" class="btn-ghost" data-omove="${idx}" data-dir="1" ${idx === S.orderDraft.length - 1 ? 'disabled' : ''}>Ned</button>
            </div>
          </div>
        `).join('')}
      </div>
    `;

    let fromIdx = null;
    container.querySelectorAll('.ao-row').forEach(row => {
      row.addEventListener('dragstart', () => { fromIdx = Number(row.dataset.oidx); });
      row.addEventListener('dragover', (e) => { e.preventDefault(); row.classList.add('drag-over'); });
      row.addEventListener('dragleave', () => row.classList.remove('drag-over'));
      row.addEventListener('drop', (e) => {
        e.preventDefault();
        row.classList.remove('drag-over');
        const toIdx = Number(row.dataset.oidx);
        if (fromIdx === null || fromIdx === toIdx) return;
        const [moved] = S.orderDraft.splice(fromIdx, 1);
        S.orderDraft.splice(toIdx, 0, moved);
        paint();
      });
    });

    container.querySelectorAll('[data-omove]').forEach(btn => {
      btn.onclick = () => {
        const i = Number(btn.dataset.omove);
        const j = i + Number(btn.dataset.dir);
        if (j < 0 || j >= S.orderDraft.length) return;
        [S.orderDraft[i], S.orderDraft[j]] = [S.orderDraft[j], S.orderDraft[i]];
        paint();
      };
    });

    $('#saveOrderBtn').onclick = async () => {
      try {
        const order = S.orderDraft.map((p, idx) => ({ id: p.id, sort_order: idx }));
        await api.reorderProjects(order);
        toast('Ny rækkefølge gemt', 'success');
        await loadProjects();
      } catch (err) { toast(err.message, 'error'); }
    };
  }

  paint();
}

// ── Portfolio Readiness & Health Radar Mode ────────────────────────────────────
function renderHealthRadar(container, report) {
  const pill = (ok, label) => `<span class="hc-pill ${ok ? 'ok' : 'miss'}">${ok ? '✓' : '○'} ${esc(label)}</span>`;
  container.innerHTML = `
    <div class="health-summary-grid">
      <div class="stat-card"><div class="sc-label">Gns. sundhed</div><div class="sc-value green">${report.average_score}%</div></div>
      <div class="stat-card"><div class="sc-label">Klar til udgivelse</div><div class="sc-value">${report.ready_to_publish_count} / ${report.total_projects}</div></div>
      <div class="stat-card"><div class="sc-label">Med fejl</div><div class="sc-value">${report.with_errors_count}</div></div>
      <div class="stat-card"><div class="sc-label">Ubrugte uploads</div><div class="sc-value">${report.orphan_uploads_count}</div></div>
    </div>
    ${report.projects.map(r => `
      <div class="health-card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:1rem;flex-wrap:wrap">
          <div>
            <strong>${esc(r.title)}</strong>
            <span class="badge badge-${r.status}" style="margin-left:0.45rem">${r.status === 'published' ? 'Publiceret' : 'Kladde'}</span>
            <span class="muted small" style="margin-left:0.45rem">Karakter: <strong>${esc(r.grade)}</strong> (${r.score}/100)</span>
          </div>
          <div style="display:flex;gap:0.45rem">
            <button type="button" class="btn-outline" data-hpreview="${esc(r.slug)}">Preview</button>
            <button type="button" class="btn-primary" data-hedit="${r.id}">Rediger</button>
          </div>
        </div>
        <div class="hc-bar"><span style="width:${r.score}%"></span></div>
        <div class="hc-checks">
          ${pill(r.coverage.hero, 'Hero')}
          ${pill(r.coverage.desktop, 'Desktop 1440px')}
          ${pill(r.coverage.mobile, 'Mobil 390px')}
          ${pill(r.coverage.feature, 'Features')}
          ${pill(r.coverage.video, 'Video/Demo')}
          ${pill(r.coverage.blocks, `Blokke (${r.blocks_count})`)}
          ${pill(r.coverage.fact_sheet, 'Faktaark')}
        </div>
        ${r.errors.length ? `<div class="muted small" style="color:#FF5060;margin-top:0.55rem">Fejl (${r.errors.length}): ${r.errors.map(e => esc(`${e.field}: ${e.message}`)).join(' · ')}</div>` : ''}
        ${r.warnings.length ? `<div class="muted small" style="margin-top:0.35rem">Advarsler (${r.warnings.length}): ${r.warnings.slice(0, 4).map(w => esc(`${w.field} (${w.code})`)).join(' · ')}</div>` : ''}
      </div>
    `).join('') || '<div class="table-empty">Ingen projekter at analysere endnu.</div>'}
  `;

  container.querySelectorAll('[data-hedit]').forEach(btn => {
    btn.onclick = () => navigate('form', { editId: Number(btn.dataset.hedit) });
  });
  container.querySelectorAll('[data-hpreview]').forEach(btn => {
    btn.onclick = async () => {
      try {
        const res = await api.previewProject(btn.dataset.hpreview, 24);
        window.open(res.path, '_blank', 'noopener');
      } catch (err) { toast(err.message, 'error'); }
    };
  });
}

// ── Snapshots & Rollback Mode ──────────────────────────────────────────────────
function renderSnapshotsView(container, snapshots) {
  if (!snapshots.length) {
    container.innerHTML = '<div class="table-empty">Ingen snapshots gemt endnu. Snapshots gemmes automatisk ved oprettelse, redigering og sletning.</div>';
    return;
  }
  container.innerHTML = `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>ID</th>
            <th>Projekt</th>
            <th>Årsag</th>
            <th>Tidspunkt</th>
            <th style="text-align:right">Handling</th>
          </tr>
        </thead>
        <tbody>
          ${snapshots.map(s => `
            <tr>
              <td class="mono">#${s.id}</td>
              <td><strong>${esc(s.title)}</strong><div class="muted small mono">${esc(s.slug)}</div></td>
              <td><span class="status-badge mono">${esc(s.reason)}</span></td>
              <td class="td-cat">${fmtDate(s.created_at)}</td>
              <td style="text-align:right">
                <button type="button" class="btn-outline" data-snap-restore="${s.id}" data-snap-title="${esc(s.title)}">Gendan version</button>
              </td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
  container.querySelectorAll('[data-snap-restore]').forEach(btn => {
    btn.onclick = () => {
      showModal(
        `Gendan "${btn.dataset.snapTitle}"?`,
        `Projektet føres tilbage til snapshot #${btn.dataset.snapRestore}. Den nuværende tilstand gemmes automatisk som nyt snapshot først.`,
        async () => {
          try {
            await api.restoreSnapshot(btn.dataset.snapRestore);
            toast('Snapshot gendannet', 'success');
            await loadProjects();
          } catch (err) { toast(err.message, 'error'); }
        },
        'Gendan'
      );
    };
  });
}

// ── Project form ───────────────────────────────────────────────────────────────
function loadForm() {
  // Reset state
  S.tags    = [];
  S.tech    = [];
  S.metrics = [];
  S.media   = [];
  S.blocks  = [];

  const project = S.editId ? S.projects.find(p => p.id === S.editId) : null;

  if (project) {
    // Populate fields
    $('#fieldId').value            = project.id;
    $('#fieldTitle').value         = project.title;
    $('#fieldSlug').value          = project.slug;
    $('#fieldCategory').value      = project.category;
    $('#fieldYear').value          = project.year;
    $('#fieldClient').value        = project.client || '';
    $('#fieldTimeline').value      = project.timeline || '';
    $('#fieldServices').value      = project.services || '';
    $('#fieldSortOrder').value     = project.sort_order ?? 0;
    $('#fieldSubtitle').value      = project.subtitle || '';
    $('#fieldClientLogo').value    = project.client_logo || '';
    $('#fieldIndustry').value      = project.industry || '';
    $('#fieldDeliverables').value  = project.deliverables || '';
    $('#fieldRoleScope').value     = project.role_scope || '';
    $('#fieldResults').value       = project.results || '';
    $('#fieldOgImage').value       = project.og_image || '';
    $('#fieldFeatured').checked    = !!project.featured;
    $('#fieldDescription').value   = project.description || '';
    $('#fieldLongDesc').value      = project.long_description || '';
    $('#fieldChallenge').value     = project.challenge || '';
    $('#fieldApproach').value      = project.approach || '';
    $('#fieldTestiText').value     = project.testimonial_text || '';
    $('#fieldTestiAuthor').value   = project.testimonial_author || '';
    $('#fieldTestiRole').value     = project.testimonial_role || '';
    $('#fieldThumb').value         = project.thumbnail_url || '';
    $('#fieldCaseUrl').value       = project.case_url || '';
    S.tags    = Array.isArray(project.tags)       ? [...project.tags]       : [];
    S.tech    = Array.isArray(project.tech_stack) ? [...project.tech_stack] : [];
    S.metrics = Array.isArray(project.metrics)    ? project.metrics.map(m => ({...m})) : [];
    S.media   = Array.isArray(project.media)      ? project.media.map(m => ({...m})) : [];
    S.blocks  = Array.isArray(project.blocks)     ? project.blocks.map(b => ({...b})) : [];
    S.team    = Array.isArray(project.team)       ? project.team.map(t => ({...t}))   : [];
    S.awards  = Array.isArray(project.awards)     ? project.awards.map(a => ({...a})) : [];
  } else {
    // Clear all fields
    $('#projectForm').reset();
    $('#fieldId').value = '';
    $('#fieldTimeline').value = '';
    $('#fieldServices').value = '';
    $('#fieldSubtitle').value = '';
    $('#fieldClientLogo').value = '';
    $('#fieldIndustry').value = '';
    $('#fieldDeliverables').value = '';
    $('#fieldRoleScope').value = '';
    $('#fieldResults').value = '';
    $('#fieldOgImage').value = '';
    S.tags = []; S.tech = []; S.metrics = []; S.media = []; S.blocks = []; S.team = []; S.awards = [];
    $('#fieldYear').value = new Date().getFullYear();
    $('#fieldSortOrder').value = 0;
  }

  renderTags();
  renderTech();
  renderMetrics();
  initMediaManager();
  renderMedia();
  initBlocksBuilder();
  renderBlocks();
  renderTeamRows();
  renderAwardRows();

  // Auto-slug from title
  $('#fieldTitle').oninput = () => {
    if (!$('#fieldSlug').dataset.manual) {
      $('#fieldSlug').value = slugify($('#fieldTitle').value);
    }
  };
  $('#fieldSlug').oninput = () => {
    $('#fieldSlug').dataset.manual = '1';
    $('#fieldSlug').value = slugify($('#fieldSlug').value);
  };

  // Thumbnail preview
  $('#fieldThumb').oninput = debounce(() => updateThumbPreview(), 500);
  updateThumbPreview();

  // Client logo preview
  $('#fieldClientLogo').oninput = debounce(() => updateLogoPreview(), 500);
  updateLogoPreview();

  // Back button
  $('#formBackBtn').onclick = () => navigate('projects');

  // Save buttons
  $('#formSaveDraft').onclick   = () => submitForm('draft');
  $('#formSaveDraft2').onclick  = () => submitForm('draft');
  $('#formPublish').onclick     = () => submitForm('published');
  $('#formPublish2').onclick    = () => submitForm('published');

  // Add metric button
  $('#addMetricBtn').onclick = () => { S.metrics.push({ value:'', label:'' }); renderMetrics(); };

  // Add team/award buttons
  $('#addTeamBtn').onclick = () => { S.team.push({ name:'', role:'' }); renderTeamRows(); };
  $('#addAwardBtn').onclick = () => { S.awards.push({ title:'', org:'' }); renderAwardRows(); };

  // Scroll form to top
  $('#formView').scrollTop = 0;
}

function updateThumbPreview() {
  const url = $('#fieldThumb').value.trim();
  const preview = $('#thumbPreview');
  if (url) {
    preview.hidden = false;
    preview.innerHTML = `<img src="${esc(url)}" alt="Thumbnail preview" onerror="this.parentElement.hidden=true" />`;
  } else {
    preview.hidden = true;
  }
}

// ── Tag input ──────────────────────────────────────────────────────────────────
function wireTagInput(wrapId, displayId, stateKey, hiddenId) {
  const wrap    = $(`#${wrapId}`);
  const display = $(`#${displayId}`);
  const input   = wrap.querySelector('.tag-text-input');
  const hidden  = $(`#${hiddenId}`);
  const getValues = () => S[stateKey];

  function refresh() {
    const arr = getValues();
    display.innerHTML = arr.map((t, i) =>
      `<span class="tag-chip">${esc(t)}<button type="button" data-i="${i}" aria-label="Fjern ${esc(t)}">×</button></span>`
    ).join('');
    display.querySelectorAll('button').forEach(btn => {
      btn.onclick = () => { arr.splice(parseInt(btn.dataset.i), 1); refresh(); };
    });
    hidden.value = JSON.stringify(arr);
  }

  const add = () => {
    const arr = getValues();
    const val = input.value.trim();
    if (val && !arr.includes(val)) { arr.push(val); refresh(); }
    input.value = '';
  };

  if (!wrap.dataset.wired) {
    input.addEventListener('keydown', (e) => {
      const arr = getValues();
      if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(); }
      if (e.key === 'Backspace' && !input.value && arr.length) { arr.pop(); refresh(); }
    });
    input.addEventListener('blur', add);
    wrap.addEventListener('click', () => input.focus());
    wrap.dataset.wired = '1';
  }

  refresh();
}

function renderTags() { wireTagInput('tagsInput', 'tagsDisplay', 'tags', 'fieldTags'); }
function renderTech() { wireTagInput('techInput',  'techDisplay',  'tech',  'fieldTech'); }

// ── Metrics ────────────────────────────────────────────────────────────────────
function renderMetrics() {
  const container = $('#metricsRows');
  container.innerHTML = '';
  S.metrics.forEach((m, i) => {
    const row = el('div', 'metric-row');
    row.innerHTML = `
      <input type="text" placeholder="Nøgletal (f.eks. +64%)" value="${esc(m.value)}" data-mi="${i}" data-field="value" />
      <input type="text" placeholder="Label (f.eks. Stigning i brugere)" value="${esc(m.label)}" data-mi="${i}" data-field="label" />
      <button type="button" class="metric-del" data-del="${i}" aria-label="Slet nøgletal">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6 6 18M6 6l12 12"/></svg>
      </button>
    `;
    container.appendChild(row);
  });
  container.querySelectorAll('input').forEach(inp => {
    inp.oninput = () => { S.metrics[inp.dataset.mi][inp.dataset.field] = inp.value; };
  });
  container.querySelectorAll('.metric-del').forEach(btn => {
    btn.onclick = () => { S.metrics.splice(parseInt(btn.dataset.del), 1); renderMetrics(); };
  });
}

// ── Logo preview ───────────────────────────────────────────────────────────────
function updateLogoPreview() {
  const url = $('#fieldClientLogo').value.trim();
  const preview = $('#logoPreview');
  if (url) {
    preview.hidden = false;
    preview.innerHTML = `<img src="${esc(url)}" alt="Logo preview" onerror="this.parentElement.hidden=true" style="max-height:48px;max-width:160px;object-fit:contain" />`;
  } else {
    preview.hidden = true;
  }
}

// ── Team rows ──────────────────────────────────────────────────────────────────
function renderTeamRows() {
  const container = $('#teamRows');
  const empty = $('#teamEmpty');
  container.innerHTML = '';
  empty.hidden = S.team.length > 0;
  S.team.forEach((t, i) => {
    const row = el('div', 'metric-row');
    row.innerHTML = `
      <input type="text" placeholder="Navn" value="${esc(t.name)}" data-ti="${i}" data-field="name" />
      <input type="text" placeholder="Rolle (f.eks. Tech Lead)" value="${esc(t.role)}" data-ti="${i}" data-field="role" />
      <button type="button" class="ico-btn danger" data-ti="${i}" aria-label="Fjern">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6 6 18M6 6l12 12"/></svg>
      </button>
    `;
    row.querySelectorAll('input').forEach(inp => {
      inp.oninput = () => { S.team[parseInt(inp.dataset.ti)][inp.dataset.field] = inp.value; };
    });
    row.querySelector('button').onclick = () => { S.team.splice(i, 1); renderTeamRows(); };
    container.appendChild(row);
  });
}

// ── Award rows ─────────────────────────────────────────────────────────────────
function renderAwardRows() {
  const container = $('#awardsRows');
  const empty = $('#awardsEmpty');
  container.innerHTML = '';
  empty.hidden = S.awards.length > 0;
  S.awards.forEach((a, i) => {
    const row = el('div', 'metric-row');
    row.innerHTML = `
      <input type="text" placeholder="Titel (f.eks. Site of the Day)" value="${esc(a.title)}" data-ai="${i}" data-field="title" />
      <input type="text" placeholder="Organisation (f.eks. Awwwards)" value="${esc(a.org || '')}" data-ai="${i}" data-field="org" />
      <button type="button" class="ico-btn danger" data-ai="${i}" aria-label="Fjern">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6 6 18M6 6l12 12"/></svg>
      </button>
    `;
    row.querySelectorAll('input').forEach(inp => {
      inp.oninput = () => { S.awards[parseInt(inp.dataset.ai)][inp.dataset.field] = inp.value; };
    });
    row.querySelector('button').onclick = () => { S.awards.splice(i, 1); renderAwardRows(); };
    container.appendChild(row);
  });
}

// ── Media manager ────────────────────────────────────────────────────────────
const MEDIA_ROLES = ['hero','gallery','feature','before','after','device-desktop','device-mobile','demo'];

function inferProvider(url) {
  const u = String(url || '');
  if (/youtube\.com|youtu\.be/i.test(u)) return 'youtube';
  if (/vimeo\.com/i.test(u)) return 'vimeo';
  if (/\.(mp4|webm)(\?|#|$)/i.test(u)) return 'mp4';
  return 'file';
}

function initMediaManager() {
  const mgr = $('#mediaManager');
  if (mgr.dataset.wired) return;
  mgr.dataset.wired = '1';

  const input = $('#mediaUploadInput');
  const drop  = $('#mediaDropzone');

  // File input change
  input.addEventListener('change', () => {
    handleUploadFiles(input.files);
    input.value = '';
  });

  // Drag & drop
  ['dragenter','dragover'].forEach(ev => drop.addEventListener(ev, (e) => {
    e.preventDefault(); e.stopPropagation();
    drop.classList.add('dragover');
  }));
  ['dragleave','dragend'].forEach(ev => drop.addEventListener(ev, (e) => {
    e.preventDefault(); e.stopPropagation();
    drop.classList.remove('dragover');
  }));
  drop.addEventListener('drop', (e) => {
    e.preventDefault(); e.stopPropagation();
    drop.classList.remove('dragover');
    if (e.dataTransfer && e.dataTransfer.files) handleUploadFiles(e.dataTransfer.files);
  });

  // Add embed
  const addEmbed = () => {
    const url = $('#embedUrlInput').value.trim();
    if (!url) return;
    const provider = inferProvider(url);
    if (provider !== 'youtube' && provider !== 'vimeo') {
      toast('Indsæt en gyldig YouTube- eller Vimeo-URL', 'error');
      return;
    }
    S.media.push({ type: 'embed', provider, url, role: 'gallery', caption: '', alt: '' });
    $('#embedUrlInput').value = '';
    renderMedia();
  };
  $('#addEmbedBtn').onclick = addEmbed;
  $('#embedUrlInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); addEmbed(); }
  });

  // Raw JSON escape hatch — sync editor ⇒ array on edit (when leaving textarea)
  $('#fieldMedia').addEventListener('change', () => syncMediaFromRaw());
}

async function handleUploadFiles(fileList) {
  const files = [...(fileList || [])];
  for (const file of files) {
    if (!/^(image|video)\//.test(file.type)) {
      toast(`"${file.name}" er ikke et billede eller en video`, 'error');
      continue;
    }
    try {
      const res = await api.upload(file);
      S.media.push({
        type: res.type === 'video' ? 'video' : 'image',
        url: res.url,
        role: 'gallery',
        caption: '',
        alt: '',
      });
      renderMedia();
      toast(`"${file.name}" uploadet`, 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
  }
}

// Sync raw JSON textarea back into S.media
function syncMediaFromRaw() {
  const raw = $('#fieldMedia').value.trim();
  if (!raw) { S.media = []; renderMedia(); return; }
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) throw new Error('Case media skal være et JSON array');
    S.media = parsed.filter(i => i && i.url).map(normalizeMediaItem);
    $('#fieldMedia').classList.remove('error');
    renderMedia();
  } catch (err) {
    $('#fieldMedia').classList.add('error');
    toast(err.message || 'Case media er ikke gyldig JSON', 'error');
  }
}

function normalizeMediaItem(item) {
  const type = item.type === 'video' ? 'video' : (item.type === 'embed' ? 'embed' : 'image');
  const url  = String(item.url);
  const out = {
    type,
    url,
    role:    MEDIA_ROLES.includes(item.role) ? item.role : 'gallery',
    caption: item.caption ? String(item.caption) : '',
    alt:     item.alt ? String(item.alt) : '',
  };
  if (item.provider) out.provider = String(item.provider);
  else if (type === 'embed') out.provider = inferProvider(url);
  if (item.poster) out.poster = String(item.poster);
  return out;
}

// Render media item rows + keep raw JSON in sync (array ⇒ editor)
function renderMedia() {
  const list = $('#mediaList');
  const empty = $('#mediaEmpty');
  if (!list) return;
  list.innerHTML = '';
  empty.hidden = S.media.length > 0;

  S.media.forEach((m, i) => {
    const provider = m.provider || inferProvider(m.url);
    const isVisual = m.type === 'image';
    const isVideo  = m.type === 'video';
    let previewHtml;
    if (isVisual) {
      previewHtml = `<img src="${esc(m.url)}" alt="" onerror="this.style.display='none';this.parentElement.classList.add('no-img')" />`;
    } else if (isVideo) {
      previewHtml = `<div class="media-badge mono">VIDEO</div>`;
    } else {
      previewHtml = `<div class="media-badge mono">${esc(provider.toUpperCase())}</div>`;
    }

    const row = el('div', 'media-item');
    row.innerHTML = `
      <div class="media-thumb">${previewHtml}</div>
      <div class="media-fields">
        <div class="media-fields-top">
          <span class="media-type mono">${esc(m.type)}</span>
          <select class="media-role" data-mi="${i}">
            ${MEDIA_ROLES.map(r => `<option value="${r}"${(m.role||'gallery')===r?' selected':''}>${r}</option>`).join('')}
          </select>
          <a class="media-url mono" href="${esc(m.url)}" target="_blank" rel="noopener" title="${esc(m.url)}">${esc(m.url)}</a>
        </div>
        <input type="text" class="media-caption" data-mi="${i}" placeholder="Billedtekst (caption)" value="${esc(m.caption || '')}" />
        <input type="text" class="media-alt" data-mi="${i}" placeholder="Alt-tekst (tilgængelighed)" value="${esc(m.alt || '')}" />
      </div>
      <div class="media-actions">
        <button type="button" class="ico-btn media-up" data-mi="${i}" title="Flyt op"${i===0?' disabled':''}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 15l-6-6-6 6"/></svg>
        </button>
        <button type="button" class="ico-btn media-down" data-mi="${i}" title="Flyt ned"${i===S.media.length-1?' disabled':''}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 9l6 6 6-6"/></svg>
        </button>
        <button type="button" class="ico-btn danger media-del" data-mi="${i}" title="Fjern">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6 6 18M6 6l12 12"/></svg>
        </button>
      </div>
    `;
    list.appendChild(row);
  });

  // Wire row controls
  list.querySelectorAll('.media-role').forEach(sel => {
    sel.onchange = () => { S.media[sel.dataset.mi].role = sel.value; writeMediaRaw(); };
  });
  list.querySelectorAll('.media-caption').forEach(inp => {
    inp.oninput = () => { S.media[inp.dataset.mi].caption = inp.value; writeMediaRaw(); };
  });
  list.querySelectorAll('.media-alt').forEach(inp => {
    inp.oninput = () => { S.media[inp.dataset.mi].alt = inp.value; writeMediaRaw(); };
  });
  list.querySelectorAll('.media-up').forEach(btn => {
    btn.onclick = () => { const i = +btn.dataset.mi; if (i>0) { [S.media[i-1],S.media[i]]=[S.media[i],S.media[i-1]]; renderMedia(); } };
  });
  list.querySelectorAll('.media-down').forEach(btn => {
    btn.onclick = () => { const i = +btn.dataset.mi; if (i<S.media.length-1) { [S.media[i+1],S.media[i]]=[S.media[i],S.media[i+1]]; renderMedia(); } };
  });
  list.querySelectorAll('.media-del').forEach(btn => {
    btn.onclick = () => { S.media.splice(+btn.dataset.mi, 1); renderMedia(); };
  });

  writeMediaRaw();
}

// Serialize S.media into the raw JSON escape-hatch textarea.
// Skip only while the user is actively typing in the raw field (avoid clobbering).
function writeMediaRaw() {
  const raw = $('#fieldMedia');
  if (!raw || document.activeElement === raw) return;
  raw.value = JSON.stringify(S.media, null, 2);
  raw.classList.remove('error');
}

// ── Blocks builder ─────────────────────────────────────────────────────────────
const BLOCK_TYPES = ['richtext','timeline','gallery','video','before_after','metrics','quote','embed'];
const BLOCK_LABELS = {
  richtext:'Rich text', timeline:'Tidslinje', gallery:'Galleri', video:'Video',
  before_after:'Før / efter', metrics:'Nøgletal', quote:'Citat', embed:'Embed',
};

function newBlock(type) {
  switch (type) {
    case 'timeline':     return { type, title:'', phases:[{ label:'', title:'', body:'', date:'' }] };
    case 'gallery':      return { type, title:'', layout:'grid', items:[] };
    case 'video':        return { type, title:'', items:[] };
    case 'before_after': return { type, title:'', before:{ url:'', label:'' }, after:{ url:'', label:'' } };
    case 'metrics':      return { type, title:'', items:[{ value:'', label:'' }] };
    case 'quote':        return { type, text:'', author:'', role:'' };
    case 'embed':        return { type, provider:'youtube', url:'', caption:'' };
    case 'richtext':
    default:             return { type:'richtext', eyebrow:'', title:'', body:'' };
  }
}

function initBlocksBuilder() {
  const b = $('#blocksBuilder');
  if (b.dataset.wired) return;
  b.dataset.wired = '1';
  $('#addBlockBtn').onclick = () => {
    S.blocks.push(newBlock($('#blockTypeSelect').value));
    renderBlocks();
  };
}

function renderBlocks() {
  const list = $('#blocksList');
  const empty = $('#blocksEmpty');
  if (!list) return;
  list.innerHTML = '';
  empty.hidden = S.blocks.length > 0;

  S.blocks.forEach((block, i) => {
    const card = el('div', 'block-card');
    card.innerHTML = `
      <div class="block-card-head">
        <span class="block-type mono">${esc(BLOCK_LABELS[block.type] || block.type)}</span>
        <div class="block-card-actions">
          <button type="button" class="ico-btn block-up" data-bi="${i}" title="Flyt op"${i===0?' disabled':''}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 15l-6-6-6 6"/></svg>
          </button>
          <button type="button" class="ico-btn block-down" data-bi="${i}" title="Flyt ned"${i===S.blocks.length-1?' disabled':''}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 9l6 6 6-6"/></svg>
          </button>
          <button type="button" class="ico-btn danger block-del" data-bi="${i}" title="Fjern blok">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6 6 18M6 6l12 12"/></svg>
          </button>
        </div>
      </div>
      <div class="block-card-body" data-bi="${i}"></div>
    `;
    list.appendChild(card);
    renderBlockBody(card.querySelector('.block-card-body'), block, i);
  });

  list.querySelectorAll('.block-up').forEach(btn => {
    btn.onclick = () => { const i=+btn.dataset.bi; if (i>0) { [S.blocks[i-1],S.blocks[i]]=[S.blocks[i],S.blocks[i-1]]; renderBlocks(); } };
  });
  list.querySelectorAll('.block-down').forEach(btn => {
    btn.onclick = () => { const i=+btn.dataset.bi; if (i<S.blocks.length-1) { [S.blocks[i+1],S.blocks[i]]=[S.blocks[i],S.blocks[i+1]]; renderBlocks(); } };
  });
  list.querySelectorAll('.block-del').forEach(btn => {
    btn.onclick = () => { S.blocks.splice(+btn.dataset.bi, 1); renderBlocks(); };
  });

  writeBlocksRaw();
}

// Per-type field inputs
function renderBlockBody(container, block, i) {
  const txt = (label, key, ph='') =>
    `<div class="bf"><label>${label}</label><input type="text" data-bk="${key}" value="${esc(block[key]||'')}" placeholder="${esc(ph)}" /></div>`;
  const area = (label, key, ph='') =>
    `<div class="bf"><label>${label}</label><textarea rows="3" data-bk="${key}" placeholder="${esc(ph)}">${esc(block[key]||'')}</textarea></div>`;

  let html = '';
  switch (block.type) {
    case 'richtext':
      html = txt('Eyebrow','eyebrow') + txt('Titel','title') + area('Brødtekst','body','Markdown-lite: **fed**, linjeskift');
      break;
    case 'quote':
      html = area('Citat','text') + txt('Forfatter','author') + txt('Rolle','role');
      break;
    case 'embed':
      html = `<div class="bf"><label>Provider</label><select data-bk="provider">
        <option value="youtube"${block.provider==='youtube'?' selected':''}>YouTube</option>
        <option value="vimeo"${block.provider==='vimeo'?' selected':''}>Vimeo</option>
      </select></div>` + txt('URL','url','https://…') + txt('Caption','caption');
      break;
    case 'before_after':
      html = txt('Titel','title')
        + `<div class="bf-row">
             <div class="bf"><label>Før URL</label><input type="text" data-bk2="before.url" value="${esc(block.before?.url||'')}" placeholder="https://…" /></div>
             <div class="bf"><label>Før label</label><input type="text" data-bk2="before.label" value="${esc(block.before?.label||'')}" /></div>
           </div>
           <div class="bf-row">
             <div class="bf"><label>Efter URL</label><input type="text" data-bk2="after.url" value="${esc(block.after?.url||'')}" placeholder="https://…" /></div>
             <div class="bf"><label>Efter label</label><input type="text" data-bk2="after.label" value="${esc(block.after?.label||'')}" /></div>
           </div>`;
      break;
    case 'timeline':
      html = txt('Titel','title') + renderPhases(block, i);
      break;
    case 'gallery':
      html = txt('Titel','title')
        + `<div class="bf"><label>Layout</label><select data-bk="layout">
             <option value="grid"${block.layout==='grid'?' selected':''}>Grid</option>
             <option value="masonry"${block.layout==='masonry'?' selected':''}>Masonry</option>
           </select></div>`
        + renderBlockItems(block, i, 'gallery');
      break;
    case 'video':
      html = txt('Titel','title') + renderBlockItems(block, i, 'video');
      break;
    case 'metrics':
      html = txt('Titel','title') + renderMetricItems(block, i);
      break;
    default:
      html = `<p class="bf-note mono">Ukendt bloktype: ${esc(block.type)}</p>`;
  }
  container.innerHTML = html;
  wireBlockBody(container, block, i);
}

function renderPhases(block, i) {
  const phases = Array.isArray(block.phases) ? block.phases : [];
  return `<div class="phases">
    ${phases.map((p, pi) => `
      <div class="phase-row" data-pi="${pi}">
        <div class="bf-row">
          <div class="bf"><label>Label</label><input type="text" data-pk="label" value="${esc(p.label||'')}" placeholder="Fase 01" /></div>
          <div class="bf"><label>Dato</label><input type="text" data-pk="date" value="${esc(p.date||'')}" placeholder="2026-01" /></div>
        </div>
        <div class="bf"><label>Titel</label><input type="text" data-pk="title" value="${esc(p.title||'')}" placeholder="Discovery" /></div>
        <div class="bf"><label>Tekst</label><textarea rows="2" data-pk="body">${esc(p.body||'')}</textarea></div>
        <button type="button" class="btn-ghost phase-del" data-pi="${pi}">Fjern fase</button>
      </div>
    `).join('')}
    <button type="button" class="btn-ghost btn-add phase-add">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 5v14M5 12h14"/></svg>
      Tilføj fase
    </button>
  </div>`;
}

function renderBlockItems(block, i, kind) {
  const items = Array.isArray(block.items) ? block.items : [];
  return `<div class="block-items">
    ${items.map((it, ii) => `
      <div class="block-item-row" data-ii="${ii}">
        <input type="text" data-ik="url" value="${esc(it.url||'')}" placeholder="${kind==='video'?'Video/embed-URL':'Billede-URL'}" />
        <input type="text" data-ik="caption" value="${esc(it.caption||'')}" placeholder="Caption" />
        <button type="button" class="ico-btn danger item-del" data-ii="${ii}" title="Fjern">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6 6 18M6 6l12 12"/></svg>
        </button>
      </div>
    `).join('')}
    <button type="button" class="btn-ghost btn-add item-add">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 5v14M5 12h14"/></svg>
      Tilføj ${kind==='video'?'video':'billede'}
    </button>
  </div>`;
}

function renderMetricItems(block, i) {
  const items = Array.isArray(block.items) ? block.items : [];
  return `<div class="block-items">
    ${items.map((it, ii) => `
      <div class="block-item-row" data-ii="${ii}">
        <input type="text" data-ik="value" value="${esc(it.value||'')}" placeholder="Værdi (+64%)" />
        <input type="text" data-ik="label" value="${esc(it.label||'')}" placeholder="Label" />
        <button type="button" class="ico-btn danger item-del" data-ii="${ii}" title="Fjern">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6 6 18M6 6l12 12"/></svg>
        </button>
      </div>
    `).join('')}
    <button type="button" class="btn-ghost btn-add item-add">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 5v14M5 12h14"/></svg>
      Tilføj nøgletal
    </button>
  </div>`;
}

function wireBlockBody(container, block, i) {
  // Simple top-level keys
  container.querySelectorAll('[data-bk]').forEach(inp => {
    inp.oninput = inp.onchange = () => { block[inp.dataset.bk] = inp.value; writeBlocksRaw(); };
  });
  // Nested dotted keys (before.url etc.)
  container.querySelectorAll('[data-bk2]').forEach(inp => {
    inp.oninput = () => {
      const [parent, child] = inp.dataset.bk2.split('.');
      if (!block[parent] || typeof block[parent] !== 'object') block[parent] = {};
      block[parent][child] = inp.value;
      writeBlocksRaw();
    };
  });

  // Timeline phases
  if (block.type === 'timeline') {
    if (!Array.isArray(block.phases)) block.phases = [];
    container.querySelectorAll('.phase-row').forEach(row => {
      const pi = +row.dataset.pi;
      row.querySelectorAll('[data-pk]').forEach(inp => {
        inp.oninput = () => { block.phases[pi][inp.dataset.pk] = inp.value; writeBlocksRaw(); };
      });
      row.querySelector('.phase-del').onclick = () => { block.phases.splice(pi,1); renderBlocks(); };
    });
    const add = container.querySelector('.phase-add');
    if (add) add.onclick = () => { block.phases.push({ label:'', title:'', body:'', date:'' }); renderBlocks(); };
  }

  // Gallery/video/metrics items
  if (block.type === 'gallery' || block.type === 'video' || block.type === 'metrics') {
    if (!Array.isArray(block.items)) block.items = [];
    container.querySelectorAll('.block-item-row').forEach(row => {
      const ii = +row.dataset.ii;
      row.querySelectorAll('[data-ik]').forEach(inp => {
        inp.oninput = () => { block.items[ii][inp.dataset.ik] = inp.value; writeBlocksRaw(); };
      });
      row.querySelector('.item-del').onclick = () => { block.items.splice(ii,1); renderBlocks(); };
    });
    const add = container.querySelector('.item-add');
    if (add) add.onclick = () => {
      if (block.type === 'metrics') block.items.push({ value:'', label:'' });
      else block.items.push({ type: block.type === 'video' ? 'video' : 'image', url:'', caption:'' });
      renderBlocks();
    };
  }
}

// Serialize blocks into the hidden field
function writeBlocksRaw() {
  const f = $('#fieldBlocks');
  if (f) f.value = JSON.stringify(S.blocks);
}

// Build the cleaned media array for the payload
function collectMedia() {
  // Pull any pending raw-JSON edits the user is mid-typing in the advanced panel
  const raw = $('#fieldMedia');
  if (raw && document.activeElement === raw) syncMediaFromRaw();
  return S.media.filter(m => m && m.url).map(normalizeMediaItem);
}

// ── Form submission ────────────────────────────────────────────────────────────
async function submitForm(status) {
  const titleEl = $('#fieldTitle');
  if (!titleEl.value.trim()) {
    titleEl.classList.add('error');
    titleEl.focus();
    toast('Titel er påkrævet', 'error');
    return;
  }
  titleEl.classList.remove('error');

  // Collect tags/tech from inputs (in case user typed without pressing Enter)
  [
    { wrapId: 'tagsInput', arr: S.tags },
    { wrapId: 'techInput',  arr: S.tech },
  ].forEach(({ wrapId, arr }) => {
    const val = $(`#${wrapId} .tag-text-input`).value.trim();
    if (val && !arr.includes(val)) arr.push(val);
    $(`#${wrapId} .tag-text-input`).value = '';
  });

  const payload = {
    title:              $('#fieldTitle').value.trim(),
    slug:               $('#fieldSlug').value.trim(),
    category:           $('#fieldCategory').value,
    description:        $('#fieldDescription').value.trim(),
    long_description:   $('#fieldLongDesc').value.trim(),
    challenge:          $('#fieldChallenge').value.trim(),
    approach:           $('#fieldApproach').value.trim(),
    tags:               [...S.tags],
    tech_stack:         [...S.tech],
    client:             $('#fieldClient').value.trim(),
    timeline:           $('#fieldTimeline').value.trim(),
    services:           $('#fieldServices').value.trim(),
    year:               parseInt($('#fieldYear').value) || new Date().getFullYear(),
    status,
    featured:           $('#fieldFeatured').checked,
    sort_order:         parseInt($('#fieldSortOrder').value) || 0,
    metrics:            S.metrics.filter(m => m.value || m.label),
    testimonial_text:   $('#fieldTestiText').value.trim(),
    testimonial_author: $('#fieldTestiAuthor').value.trim(),
    testimonial_role:   $('#fieldTestiRole').value.trim(),
    thumbnail_url:      $('#fieldThumb').value.trim(),
    case_url:           $('#fieldCaseUrl').value.trim(),
    media:              collectMedia(),
    blocks:             S.blocks.map(b => ({ ...b })),
    subtitle:           $('#fieldSubtitle').value.trim(),
    client_logo:        $('#fieldClientLogo').value.trim(),
    industry:           $('#fieldIndustry').value,
    deliverables:       $('#fieldDeliverables').value.trim(),
    role_scope:         $('#fieldRoleScope').value.trim(),
    results:            $('#fieldResults').value.trim(),
    og_image:           $('#fieldOgImage').value.trim(),
    team:               S.team.filter(t => t.name || t.role),
    awards:             S.awards.filter(a => a.title),
  };

  // Disable buttons
  const btns = $$('#formView button[type=submit], #formView .btn-primary, #formView .btn-outline');
  btns.forEach(b => b.disabled = true);

  try {
    const isEdit = !!S.editId;
    const result = isEdit
      ? await api.updateProject(S.editId, payload)
      : await api.createProject(payload);

    // Refresh cache
    S.projects = await api.getProjects();
    const badge = $('#projectCount');
    if (badge) badge.textContent = S.projects.length;

    toast(
      isEdit
        ? `"${result.title}" gemt${status === 'published' ? ' og publiceret' : ' som kladde'}`
        : `"${result.title}" oprettet${status === 'published' ? ' og publiceret' : ' som kladde'}`,
      'success'
    );
    navigate('projects');
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    btns.forEach(b => b.disabled = false);
  }
}

// ── Utilities ──────────────────────────────────────────────────────────────────
function debounce(fn, ms) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

$('#projectForm').addEventListener('submit', (e) => {
  e.preventDefault();
  submitForm('published');
});


// ── Blog posts ─────────────────────────────────────────────────────────────────
async function loadBlogPosts() {
  try {
    const [posts, cats] = await Promise.all([api.getBlogPosts(), api.getBlogCategories()]);
    S.blogPosts = posts;
    S.blogCategories = cats;
    const badge = $('#blogPostCount');
    if (badge) badge.textContent = posts.length || '';
    const catBadge = $('#blogCatCount');
    if (catBadge) catBadge.textContent = cats.length || '';
    renderFilteredBlogPosts();
  } catch (err) {
    toast(err.message, 'error');
  }
  const newBtn = $('#newBlogPostBtn');
  if (newBtn) newBtn.onclick = () => navigate('blogForm', { blogEditId: null });
  const search = $('#blogPostSearch');
  if (search && !search._bound) {
    search._bound = true;
    search.addEventListener('input', debounce(() => {
      S.blogFilterQuery = search.value.trim().toLowerCase();
      renderFilteredBlogPosts();
    }, 150));
  }
  const status = $('#blogStatusFilter');
  if (status && !status._bound) {
    status._bound = true;
    status.addEventListener('change', () => {
      S.blogFilterStatus = status.value;
      renderFilteredBlogPosts();
    });
  }
}

function renderFilteredBlogPosts() {
  const filtered = S.blogPosts.filter(p => {
    if (S.blogFilterStatus && p.status !== S.blogFilterStatus) return false;
    if (S.blogFilterQuery) {
      const blob = `${p.title} ${p.slug} ${p.excerpt || ''} ${p.author || ''}`.toLowerCase();
      if (!blob.includes(S.blogFilterQuery)) return false;
    }
    return true;
  });
  renderBlogPostsTable($('#blogPostsTable'), filtered);
}

function renderBlogPostsTable(container, posts) {
  if (!container) return;
  if (!posts.length) {
    container.innerHTML = '<div class="table-empty">Ingen indlæg fundet.</div>';
    return;
  }
  container.innerHTML = `
    <table class="data-table">
      <thead><tr>
        <th>Titel</th><th>Kategori</th><th>Status</th><th>Publiceret</th><th></th>
      </tr></thead>
      <tbody>
        ${posts.map(p => `
          <tr>
            <td>
              <div class="td-title">${esc(p.title)}</div>
              <div class="td-sub mono">/${esc(p.slug)}</div>
            </td>
            <td>${esc(p.category?.name || '—')}</td>
            <td><span class="badge badge-${p.status}">${p.status === 'published' ? 'Publiceret' : 'Kladde'}</span></td>
            <td class="mono">${esc((p.published_at || p.created_at || '').slice(0, 10))}</td>
            <td class="td-actions">
              <button class="icon-btn" data-blog-edit="${p.id}" title="Rediger">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4z"/></svg>
              </button>
              <button class="icon-btn" data-blog-status="${p.id}" data-next="${p.status === 'published' ? 'draft' : 'published'}" title="${p.status === 'published' ? 'Afpublicer' : 'Publicer'}">
                ${p.status === 'published'
                  ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M17 1l4 4-4 4M3 11V9a4 4 0 0 1 4-4h14M7 23l-4-4 4-4M21 13v2a4 4 0 0 1-4 4H3"/></svg>'
                  : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="10"/><path d="M10 8l6 4-6 4V8z"/></svg>'}
              </button>
              <button class="icon-btn danger" data-blog-del="${p.id}" title="Slet">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6M9 6V4h6v2"/></svg>
              </button>
            </td>
          </tr>`).join('')}
      </tbody>
    </table>`;

  container.querySelectorAll('[data-blog-edit]').forEach(btn => {
    btn.onclick = () => navigate('blogForm', { blogEditId: parseInt(btn.dataset.blogEdit, 10) });
  });
  container.querySelectorAll('[data-blog-status]').forEach(btn => {
    btn.onclick = async () => {
      try {
        await api.setBlogStatus(btn.dataset.blogStatus, btn.dataset.next);
        toast(btn.dataset.next === 'published' ? 'Indlæg publiceret' : 'Indlæg sat til kladde', 'success');
        loadBlogPosts();
      } catch (err) { toast(err.message, 'error'); }
    };
  });
  container.querySelectorAll('[data-blog-del]').forEach(btn => {
    btn.onclick = () => {
      const post = S.blogPosts.find(x => String(x.id) === btn.dataset.blogDel);
      S.deleteTarget = parseInt(btn.dataset.blogDel, 10);
      S.deleteKind = 'blogPost';
      showModal('Slet indlæg?', `Slet “${post?.title || ''}”? Handlingen kan ikke fortrydes.`, async () => {
        try {
          await api.deleteBlogPost(S.deleteTarget);
          toast('Indlæg slettet', 'success');
          loadBlogPosts();
        } catch (err) { toast(err.message, 'error'); }
      });
    };
  });
}

async function fillBlogCategorySelect(selectedId) {
  const sel = $('#blogFieldCategory');
  if (!sel) return;
  if (!S.blogCategories.length) {
    try { S.blogCategories = await api.getBlogCategories(); } catch (_) {}
  }
  sel.innerHTML = '<option value="">— Ingen —</option>' +
    S.blogCategories.map(c =>
      `<option value="${c.id}"${String(c.id) === String(selectedId || '') ? ' selected' : ''}>${esc(c.name)}</option>`
    ).join('');
}

async function loadBlogForm() {
  $('#blogFormBackBtn').onclick = () => navigate('blogPosts');
  $('#blogFormSaveDraft').onclick = () => submitBlogForm('draft');
  $('#blogFormPublish').onclick = () => submitBlogForm('published');
  $('#blogFormSaveDraft2').onclick = () => submitBlogForm('draft');
  $('#blogFormPublish2').onclick = () => submitBlogForm('published');

  const titleInput = $('#blogFieldTitle');
  const slugInput = $('#blogFieldSlug');
  if (titleInput && !titleInput._slugBound) {
    titleInput._slugBound = true;
    titleInput.addEventListener('input', () => {
      if (!S.blogEditId && slugInput && !slugInput.dataset.manual) {
        slugInput.value = slugify(titleInput.value);
      }
    });
    slugInput?.addEventListener('input', () => { slugInput.dataset.manual = '1'; });
  }

  $('#blogFieldSeoTitle')?.addEventListener('input', (e) => {
    const c = $('#seoTitleCount');
    if (c) { c.textContent = e.target.value.length; c.style.color = e.target.value.length > 60 ? 'red' : 'inherit'; }
  });
  $('#blogFieldSeoDesc')?.addEventListener('input', (e) => {
    const c = $('#seoDescCount');
    if (c) { c.textContent = e.target.value.length; c.style.color = e.target.value.length > 155 ? 'red' : 'inherit'; }
  });
  // reset
  $('#blogFieldId').value = '';
  $('#blogFieldTitle').value = '';
  $('#blogFieldSlug').value = '';
  if (slugInput) delete slugInput.dataset.manual;
  $('#blogFieldAuthor').value = '';
  $('#blogFieldCover').value = '';
  $('#blogFieldCoverAlt').value = '';
  $('#blogFieldExcerpt').value = '';
  $('#blogFieldSeoTitle').value = '';
  $('#blogFieldSeoDesc').value = '';
  $('#blogFieldBody').value = '';
  await fillBlogCategorySelect(null);

  if (S.blogEditId) {
    try {
      const p = await api.getBlogPost(S.blogEditId);
      $('#blogFieldId').value = p.id;
      $('#blogFieldTitle').value = p.title || '';
      $('#blogFieldSlug').value = p.slug || '';
      if (slugInput) slugInput.dataset.manual = '1';
      $('#blogFieldAuthor').value = p.author || '';
      $('#blogFieldCover').value = p.cover_image || '';
      $('#blogFieldCoverAlt').value = p.cover_alt || '';
      $('#blogFieldExcerpt').value = p.excerpt || '';
      $('#blogFieldSeoTitle').value = p.seo_title || '';
      $('#blogFieldSeoDesc').value = p.seo_description || '';
      $('#blogFieldBody').value = p.body || '';
      await fillBlogCategorySelect(p.category_id);
    } catch (err) {
      toast(err.message, 'error');
      navigate('blogPosts');
    }
  }
}

async function submitBlogForm(status) {
  const title = $('#blogFieldTitle').value.trim();
  if (!title) { toast('Titel er påkrævet', 'error'); return; }
  const categoryVal = $('#blogFieldCategory').value;
  const payload = {
    title,
    slug: $('#blogFieldSlug').value.trim(),
    excerpt: $('#blogFieldExcerpt').value.trim(),
    body: $('#blogFieldBody').value,
    cover_image: $('#blogFieldCover').value.trim(),
    cover_alt: $('#blogFieldCoverAlt').value.trim(),
    seo_title: $('#blogFieldSeoTitle').value.trim(),
    seo_description: $('#blogFieldSeoDesc').value.trim(),
    author: $('#blogFieldAuthor').value.trim(),
    category_id: categoryVal ? parseInt(categoryVal, 10) : null,
    status,
  };
  const btns = $$('#blogFormView button');
  btns.forEach(b => b.disabled = true);
  try {
    const isEdit = !!S.blogEditId;
    const result = isEdit
      ? await api.updateBlogPost(S.blogEditId, payload)
      : await api.createBlogPost(payload);
    toast(
      isEdit
        ? `"${result.title}" gemt${status === 'published' ? ' og publiceret' : ' som kladde'}`
        : `"${result.title}" oprettet${status === 'published' ? ' og publiceret' : ' som kladde'}`,
      'success'
    );
    navigate('blogPosts');
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    btns.forEach(b => b.disabled = false);
  }
}

// ── Blog categories ────────────────────────────────────────────────────────────
async function loadBlogCategories() {
  try {
    S.blogCategories = await api.getBlogCategories();
    const badge = $('#blogCatCount');
    if (badge) badge.textContent = S.blogCategories.length || '';
    renderBlogCatsTable();
  } catch (err) {
    toast(err.message, 'error');
  }
  const form = $('#blogCatForm');
  const newBtn = $('#newBlogCatBtn');
  if (newBtn) newBtn.onclick = () => {
    $('#blogCatFieldId').value = '';
    $('#blogCatFieldName').value = '';
    $('#blogCatFieldSlug').value = '';
    $('#blogCatFieldDesc').value = '';
    $('#blogCatFormTitle').textContent = 'Ny kategori';
    form.style.display = '';
  };
  const cancel = $('#blogCatCancel');
  if (cancel) cancel.onclick = () => { form.style.display = 'none'; };
  if (form && !form._bound) {
    form._bound = true;
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = $('#blogCatFieldName').value.trim();
      if (!name) { toast('Navn er påkrævet', 'error'); return; }
      const payload = {
        name,
        slug: $('#blogCatFieldSlug').value.trim(),
        description: $('#blogCatFieldDesc').value.trim(),
      };
      const id = $('#blogCatFieldId').value;
      try {
        if (id) await api.updateBlogCategory(id, payload);
        else await api.createBlogCategory(payload);
        toast(id ? 'Kategori opdateret' : 'Kategori oprettet', 'success');
        form.style.display = 'none';
        loadBlogCategories();
      } catch (err) { toast(err.message, 'error'); }
    });
    const nameInput = $('#blogCatFieldName');
    const slugInput = $('#blogCatFieldSlug');
    nameInput?.addEventListener('input', () => {
      if (!$('#blogCatFieldId').value && slugInput && !slugInput.dataset.manual) {
        slugInput.value = slugify(nameInput.value);
      }
    });
    slugInput?.addEventListener('input', () => { slugInput.dataset.manual = '1'; });
  }
}

function renderBlogCatsTable() {
  const container = $('#blogCatsTable');
  if (!container) return;
  const cats = S.blogCategories;
  if (!cats.length) {
    container.innerHTML = '<div class="table-empty">Ingen kategorier endnu.</div>';
    return;
  }
  container.innerHTML = `
    <table class="data-table">
      <thead><tr><th>Navn</th><th>Slug</th><th>Beskrivelse</th><th></th></tr></thead>
      <tbody>
        ${cats.map(c => `
          <tr>
            <td><div class="td-title">${esc(c.name)}</div></td>
            <td class="mono">/${esc(c.slug)}</td>
            <td>${esc(c.description || '—')}</td>
            <td class="td-actions">
              <button class="icon-btn" data-cat-edit="${c.id}" title="Rediger">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4z"/></svg>
              </button>
              <button class="icon-btn danger" data-cat-del="${c.id}" title="Slet">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6M9 6V4h6v2"/></svg>
              </button>
            </td>
          </tr>`).join('')}
      </tbody>
    </table>`;

  container.querySelectorAll('[data-cat-edit]').forEach(btn => {
    btn.onclick = () => {
      const c = S.blogCategories.find(x => String(x.id) === btn.dataset.catEdit);
      if (!c) return;
      $('#blogCatFieldId').value = c.id;
      $('#blogCatFieldName').value = c.name || '';
      $('#blogCatFieldSlug').value = c.slug || '';
      $('#blogCatFieldDesc').value = c.description || '';
      $('#blogCatFormTitle').textContent = 'Rediger kategori';
      $('#blogCatForm').style.display = '';
    };
  });
  container.querySelectorAll('[data-cat-del]').forEach(btn => {
    btn.onclick = () => {
      const c = S.blogCategories.find(x => String(x.id) === btn.dataset.catDel);
      S.deleteTarget = parseInt(btn.dataset.catDel, 10);
      S.deleteKind = 'blogCategory';
      showModal('Slet kategori?', `Slet “${c?.name || ''}”? Indlæg mister kun tilknytningen.`, async () => {
        try {
          await api.deleteBlogCategory(S.deleteTarget);
          toast('Kategori slettet', 'success');
          loadBlogCategories();
        } catch (err) { toast(err.message, 'error'); }
      });
    };
  });
}


// ── Pricing calculator ─────────────────────────────────────────────────────────
const PRICE_ICONS = [
  ['', 'Ingen'],
  ['site', 'Website'],
  ['app', 'Webapp'],
  ['mobile', 'Mobil'],
  ['ai', 'AI'],
  ['shop', 'Shop'],
  ['growth', 'Vækst'],
];

function blankOption(kind) {
  return kind === 'mult'
    ? { name: '', desc: '', meta: '', icon: '', mult: 1 }
    : { name: '', desc: '', meta: '', icon: '', cost: 0 };
}

function blankStep() {
  return {
    name: 'Nyt trin',
    question: '',
    help: '',
    kind: 'add',
    select: 'multi',
    optional: true,
    columns: 3,
    mapsTo: '',
    options: [blankOption('add')],
  };
}

async function loadPricing() {
  try {
    S.pricing = await api.getPricing();
    renderPricingEditor();
  } catch (err) {
    toast('Kunne ikke hente prisberegner: ' + err.message, 'error');
  }
}

function readPricingEditor() {
  const root = $('#pricingEditor');
  const field = (name) => root.querySelector(`[data-cfg="${name}"]`)?.value ?? '';
  const steps = [...root.querySelectorAll('[data-step-card]')].map((card) => {
    const kind = card.querySelector('[data-step="kind"]').value;
    return {
      name: card.querySelector('[data-step="name"]').value,
      question: card.querySelector('[data-step="question"]').value,
      help: card.querySelector('[data-step="help"]').value,
      kind,
      select: card.querySelector('[data-step="select"]').value,
      optional: card.querySelector('[data-step="optional"]').checked,
      columns: Number(card.querySelector('[data-step="columns"]').value),
      mapsTo: card.querySelector('[data-step="mapsTo"]').value,
      options: [...card.querySelectorAll('[data-opt-row]')].map((row) => {
        const opt = {
          name: row.querySelector('[data-opt="name"]').value,
          desc: row.querySelector('[data-opt="desc"]').value,
          meta: row.querySelector('[data-opt="meta"]').value,
          icon: row.querySelector('[data-opt="icon"]').value,
        };
        if (kind === 'mult') opt.mult = Number(row.querySelector('[data-opt="value"]').value);
        else opt.cost = Number(row.querySelector('[data-opt="value"]').value);
        return opt;
      }),
    };
  });
  return {
    currency: field('currency'),
    roundTo: Number(field('roundTo')),
    lowFactor: Number(field('lowFactor')),
    highFactor: Number(field('highFactor')),
    resultNote: field('resultNote'),
    offerTitle: field('offerTitle'),
    offerSub: field('offerSub'),
    offerButton: field('offerButton'),
    offerFoot: field('offerFoot'),
    successTitle: field('successTitle'),
    successBody: field('successBody'),
    disclaimer: field('disclaimer'),
    hiddenHint: field('hiddenHint'),
    steps,
  };
}

function renderPricingEditor() {
  const cfg = S.pricing;
  const root = $('#pricingEditor');
  if (!root || !cfg) return;
  const iconOptions = (selected) => PRICE_ICONS.map(([value, label]) =>
    `<option value="${value}"${selected === value ? ' selected' : ''}>${label}</option>`).join('');
  root.innerHTML = `
    <section class="price-card">
      <h3>Beregning</h3>
      <div class="field-row">
        <div class="field-group"><label>Valuta</label><input data-cfg="currency" value="${esc(cfg.currency)}" maxlength="6" /></div>
        <div class="field-group"><label>Afrund til</label><input data-cfg="roundTo" type="number" min="1" value="${esc(cfg.roundTo)}" /></div>
        <div class="field-group"><label>Nedre faktor</label><input data-cfg="lowFactor" type="number" min="0.5" max="1" step="0.01" value="${esc(cfg.lowFactor)}" /></div>
        <div class="field-group"><label>Øvre faktor</label><input data-cfg="highFactor" type="number" min="1" max="3" step="0.01" value="${esc(cfg.highFactor)}" /></div>
      </div>
      <p class="muted small">Intervallet er grundpris × faktorer ± tillæg, ganget med nedre og øvre faktor, og afrundet.</p>
    </section>
    <section class="price-card">
      <h3>Tekster på resultatsiden</h3>
      <div class="form-fields">
        <div class="field-group"><label>Note under intervallet</label><textarea data-cfg="resultNote" rows="2">${esc(cfg.resultNote)}</textarea></div>
        <div class="field-row">
          <div class="field-group"><label>Tilbudstitel</label><input data-cfg="offerTitle" value="${esc(cfg.offerTitle)}" /></div>
          <div class="field-group"><label>Knap</label><input data-cfg="offerButton" value="${esc(cfg.offerButton)}" /></div>
        </div>
        <div class="field-group"><label>Tilbudstekst</label><textarea data-cfg="offerSub" rows="2">${esc(cfg.offerSub)}</textarea></div>
        <div class="field-row">
          <div class="field-group"><label>Fodnote</label><input data-cfg="offerFoot" value="${esc(cfg.offerFoot)}" /></div>
          <div class="field-group"><label>Skjult estimat</label><input data-cfg="hiddenHint" value="${esc(cfg.hiddenHint)}" /></div>
        </div>
        <div class="field-row">
          <div class="field-group"><label>Tak-titel</label><input data-cfg="successTitle" value="${esc(cfg.successTitle)}" /></div>
          <div class="field-group"><label>Tak-tekst</label><input data-cfg="successBody" value="${esc(cfg.successBody)}" /></div>
        </div>
        <div class="field-group"><label>Disclaimer</label><textarea data-cfg="disclaimer" rows="2">${esc(cfg.disclaimer)}</textarea></div>
      </div>
    </section>
    <div id="pricingSteps">
      ${cfg.steps.map((step, index) => priceStepCard(step, index, iconOptions)).join('')}
    </div>
    <div class="lead-detail-actions">
      <button type="button" class="btn-outline" id="addPriceStep">Tilføj trin</button>
      <button type="button" class="btn-primary" id="savePriceStep">Gem prisberegner</button>
    </div>
  `;
  $('#savePriceStep').onclick = savePricingEditor;
  $('#addPriceStep').onclick = () => {
    S.pricing = readPricingEditor();
    S.pricing.steps.push(blankStep());
    renderPricingEditor();
  };
  root.querySelectorAll('[data-step-add]').forEach((btn) => {
    btn.onclick = () => {
      S.pricing = readPricingEditor();
      const i = Number(btn.dataset.stepAdd);
      S.pricing.steps[i].options.push(blankOption(S.pricing.steps[i].kind));
      renderPricingEditor();
    };
  });
  root.querySelectorAll('[data-step-remove]').forEach((btn) => {
    btn.onclick = () => {
      S.pricing = readPricingEditor();
      if (S.pricing.steps.length < 2) { toast('Der skal være mindst ét trin', 'error'); return; }
      S.pricing.steps.splice(Number(btn.dataset.stepRemove), 1);
      renderPricingEditor();
    };
  });
  root.querySelectorAll('[data-step-move]').forEach((btn) => {
    btn.onclick = () => {
      S.pricing = readPricingEditor();
      const i = Number(btn.dataset.stepMove);
      const dir = Number(btn.dataset.dir);
      const j = i + dir;
      if (j < 0 || j >= S.pricing.steps.length) return;
      const [row] = S.pricing.steps.splice(i, 1);
      S.pricing.steps.splice(j, 0, row);
      renderPricingEditor();
    };
  });
  root.querySelectorAll('[data-opt-remove]').forEach((btn) => {
    btn.onclick = () => {
      S.pricing = readPricingEditor();
      const step = S.pricing.steps[Number(btn.dataset.optRemove)];
      if (step.options.length < 2) { toast('Et trin skal have mindst ét valg', 'error'); return; }
      step.options.splice(Number(btn.dataset.optIndex), 1);
      renderPricingEditor();
    };
  });
  root.querySelectorAll('[data-step="kind"]').forEach((sel) => {
    sel.onchange = () => {
      S.pricing = readPricingEditor();
      const step = S.pricing.steps[Number(sel.dataset.kindIndex)];
      step.options = step.options.map((opt) => {
        if (step.kind === 'mult') return { name: opt.name, desc: opt.desc, meta: opt.meta, icon: opt.icon, mult: opt.mult || 1 };
        return { name: opt.name, desc: opt.desc, meta: opt.meta, icon: opt.icon, cost: opt.cost || 0 };
      });
      renderPricingEditor();
    };
  });
}

function priceStepCard(step, index, iconOptions) {
  const valueLabel = step.kind === 'mult' ? 'Faktor' : 'Pris';
  return `
    <section class="price-card" data-step-card>
      <div class="lead-detail-head">
        <h3>Trin ${index + 1}</h3>
        <div class="lead-detail-actions">
          <button type="button" class="btn-ghost" data-step-move="${index}" data-dir="-1">Op</button>
          <button type="button" class="btn-ghost" data-step-move="${index}" data-dir="1">Ned</button>
          <button type="button" class="btn-ghost" data-step-remove="${index}">Fjern trin</button>
        </div>
      </div>
      <div class="field-row">
        <div class="field-group"><label>Navn i menuen</label><input data-step="name" value="${esc(step.name)}" /></div>
        <div class="field-group"><label>Type</label>
          <select data-step="kind" data-kind-index="${index}">
            <option value="base"${step.kind === 'base' ? ' selected' : ''}>Grundpris</option>
            <option value="mult"${step.kind === 'mult' ? ' selected' : ''}>Faktor</option>
            <option value="add"${step.kind === 'add' ? ' selected' : ''}>Tillæg</option>
          </select>
        </div>
        <div class="field-group"><label>Valg</label>
          <select data-step="select">
            <option value="single"${step.select === 'single' ? ' selected' : ''}>Ét valg</option>
            <option value="multi"${step.select !== 'single' ? ' selected' : ''}>Flere valg</option>
          </select>
        </div>
        <div class="field-group"><label>Kolonner</label>
          <select data-step="columns">
            <option value="2"${Number(step.columns) === 2 ? ' selected' : ''}>2</option>
            <option value="3"${Number(step.columns) !== 2 ? ' selected' : ''}>3</option>
          </select>
        </div>
      </div>
      <div class="field-row">
        <div class="field-group"><label>Spørgsmål</label><input data-step="question" value="${esc(step.question)}" /></div>
        <div class="field-group"><label>Hjælpetekst</label><input data-step="help" value="${esc(step.help)}" /></div>
      </div>
      <div class="field-row">
        <div class="field-group"><label>Bruges som</label>
          <select data-step="mapsTo">
            <option value=""${!step.mapsTo ? ' selected' : ''}>Kun i beregningen</option>
            <option value="project_type"${step.mapsTo === 'project_type' ? ' selected' : ''}>Projekttype på henvendelsen</option>
            <option value="timeline"${step.mapsTo === 'timeline' ? ' selected' : ''}>Tidslinje på henvendelsen</option>
          </select>
        </div>
        <label class="price-check"><input type="checkbox" data-step="optional"${step.optional ? ' checked' : ''} /> Valgfrit trin</label>
      </div>
      <div class="price-options">
        ${step.options.map((opt, optIndex) => `
          <div class="price-opt" data-opt-row>
            <div class="field-group"><label>Valg</label><input data-opt="name" value="${esc(opt.name)}" /></div>
            <div class="field-group"><label>Beskrivelse</label><input data-opt="desc" value="${esc(opt.desc || '')}" /></div>
            <div class="field-group"><label>Etiket</label><input data-opt="meta" value="${esc(opt.meta || '')}" placeholder="fx fra €6.000" /></div>
            <div class="field-group"><label>${valueLabel}</label><input data-opt="value" type="number" step="${step.kind === 'mult' ? '0.05' : '100'}" value="${esc(step.kind === 'mult' ? opt.mult : opt.cost)}" /></div>
            <div class="field-group"><label>Ikon</label><select data-opt="icon">${iconOptions(opt.icon || '')}</select></div>
            <button type="button" class="btn-ghost" data-opt-remove="${index}" data-opt-index="${optIndex}">Fjern</button>
          </div>
        `).join('')}
      </div>
      <button type="button" class="btn-outline" data-step-add="${index}">Tilføj valg</button>
    </section>
  `;
}

async function savePricingEditor() {
  const payload = readPricingEditor();
  try {
    S.pricing = await api.savePricing(payload);
    renderPricingEditor();
    toast('Prisberegneren er gemt', 'success');
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function resetPricingEditor() {
  showModal('Nulstil prisberegner?', 'Standardtrin og priser lægges i editoren. De udgives først når du gemmer.', async () => {
    try {
      S.pricing = await api.pricingDefaults();
      renderPricingEditor();
      toast('Standard indlæst — tryk Gem for at udgive', 'info');
    } catch (err) { toast(err.message, 'error'); }
  }, 'Indlæs standard');
}

// ── Portfolio Views & Curated Collections Studio ──────────────────────────────
const EXP_VIEW_LABELS = {
  grid: 'Kortvisning (Grid)',
  showcase: 'Showcase (Cinema)',
  table: 'Spec-indeks (Tabel)',
  timeline: 'Tidslinje (År for år)',
  stack: 'Teknologi-matrix',
  collections: 'Samlinger-galleri',
};

const EXP_SORT_LABELS = {
  manual: 'Kurateret rækkefølge',
  year_desc: 'Nyeste år først',
  year_asc: 'Ældste år først',
  title_asc: 'Titel (A til Å)',
  updated_desc: 'Senest opdateret',
};

async function loadPortfolioStudio() {
  const root = $('#portfolioStudioRoot');
  if (!root) return;
  try {
    const [expRes, cols, projects] = await Promise.all([
      api.getExperience(),
      api.getCollections(),
      api.getProjects(),
    ]);
    S.experience = expRes.config;
    S.experienceRevision = expRes.revision;
    S.collections = cols;
    S.projects = projects;
    const colBadge = $('#collectionCount');
    if (colBadge) colBadge.textContent = cols.length || '';
    renderPortfolioStudio();
  } catch (err) {
    root.innerHTML = `<div class="table-empty">Kunne ikke indlæse: ${esc(err.message)}</div>`;
  }
}

function readExperienceFromDom() {
  const root = $('#portfolioStudioRoot');
  if (!root || !S.experience) return S.experience;
  const enabled_views = [...root.querySelectorAll('[data-exp-view]:checked')].map(cb => cb.value);
  const presets = [...root.querySelectorAll('[data-preset-row]')].map(row => ({
    label: row.querySelector('[data-pr="label"]').value.trim(),
    category: row.querySelector('[data-pr="category"]').value.trim(),
    industry: row.querySelector('[data-pr="industry"]').value.trim(),
    tags: row.querySelector('[data-pr="tags"]').value.split(',').map(s => s.trim()).filter(Boolean),
    view: row.querySelector('[data-pr="view"]').value,
  })).filter(p => p.label);

  return {
    enabled_views: enabled_views.length ? enabled_views : ['grid'],
    default_view: $('#expDefaultView')?.value || 'grid',
    default_sort: $('#expDefaultSort')?.value || 'manual',
    enable_compare: !!$('#expCompare')?.checked,
    enable_quicklook: !!$('#expQuicklook')?.checked,
    enable_command_palette: !!$('#expCmdPalette')?.checked,
    enable_industry_filter: !!$('#expIndustry')?.checked,
    enable_sort_control: !!$('#expSortCtrl')?.checked,
    enable_case_modes: !!$('#expCaseModes')?.checked,
    enable_feeds: !!$('#expFeeds')?.checked,
    spotlight_slug: $('#expSpotlightSlug')?.value || '',
    spotlight_label: $('#expSpotlightLabel')?.value.trim() || 'Fremhævet case',
    saved_presets: presets,
  };
}

function renderPortfolioStudio() {
  const root = $('#portfolioStudioRoot');
  if (!root || !S.experience) return;
  const cfg = S.experience;
  const pubProjects = S.projects.filter(p => p.status === 'published');
  const col = S.editingCollection;

  root.innerHTML = `
    <section class="price-card">
      <h3>1. Aktive visninger &amp; standardoplevelse på /arbejde.html</h3>
      <p class="muted small" style="margin-bottom:0.8rem">Vælg hvilke visningsformer besøgende kan skifte imellem, og hvad der vises som standard.</p>
      <div class="exp-toggle-grid">
        ${Object.entries(EXP_VIEW_LABELS).map(([key, label]) => `
          <label class="price-check">
            <input type="checkbox" data-exp-view value="${key}" ${cfg.enabled_views.includes(key) ? 'checked' : ''} />
            ${esc(label)}
          </label>
        `).join('')}
      </div>
      <div class="field-row">
        <div class="field-group">
          <label for="expDefaultView">Standardvisning</label>
          <select id="expDefaultView">
            ${Object.entries(EXP_VIEW_LABELS).map(([k, l]) => `<option value="${k}"${cfg.default_view === k ? ' selected' : ''}>${esc(l)}</option>`).join('')}
          </select>
        </div>
        <div class="field-group">
          <label for="expDefaultSort">Standardsortering</label>
          <select id="expDefaultSort">
            ${Object.entries(EXP_SORT_LABELS).map(([k, l]) => `<option value="${k}"${cfg.default_sort === k ? ' selected' : ''}>${esc(l)}</option>`).join('')}
          </select>
        </div>
        <div class="field-group">
          <label for="expSpotlightSlug">Spotlight-banner øverst på /arbejde.html</label>
          <select id="expSpotlightSlug">
            <option value="">Intet spotlight</option>
            ${pubProjects.map(p => `<option value="${esc(p.slug)}"${cfg.spotlight_slug === p.slug ? ' selected' : ''}>${esc(p.title)} (${p.year})</option>`).join('')}
          </select>
        </div>
        <div class="field-group">
          <label for="expSpotlightLabel">Spotlight-eyebrow</label>
          <input id="expSpotlightLabel" type="text" value="${esc(cfg.spotlight_label || 'Fremhævet case')}" />
        </div>
      </div>

      <h3 style="margin-top:1rem">2. Interaktive funktioner &amp; feeds</h3>
      <div class="exp-toggle-grid">
        <label class="price-check"><input type="checkbox" id="expQuicklook" ${cfg.enable_quicklook !== false ? 'checked' : ''} /> Hurtigvisning (slide-over skuffe)</label>
        <label class="price-check"><input type="checkbox" id="expCompare" ${cfg.enable_compare !== false ? 'checked' : ''} /> Side-om-side case-sammenligning</label>
        <label class="price-check"><input type="checkbox" id="expCmdPalette" ${cfg.enable_command_palette !== false ? 'checked' : ''} /> ⌘K Kommandopalette</label>
        <label class="price-check"><input type="checkbox" id="expIndustry" ${cfg.enable_industry_filter !== false ? 'checked' : ''} /> Branchefilter i toolbar</label>
        <label class="price-check"><input type="checkbox" id="expSortCtrl" ${cfg.enable_sort_control !== false ? 'checked' : ''} /> Sorteringsvælger for besøgende</label>
        <label class="price-check"><input type="checkbox" id="expCaseModes" ${cfg.enable_case_modes !== false ? 'checked' : ''} /> Læsetilstande &amp; PDF-print på case-sider</label>
        <label class="price-check"><input type="checkbox" id="expFeeds" ${cfg.enable_feeds !== false ? 'checked' : ''} /> Publicér /arbejde/feed.json &amp; /arbejde/rss.xml</label>
      </div>

      <div style="display:flex;justify-content:space-between;align-items:center;margin-top:1rem">
        <h3 style="margin:0">3. Hurtigfiltre / Presets (vises som genveje på /arbejde.html)</h3>
        <button type="button" class="btn-outline" id="addExpPresetBtn">+ Tilføj hurtigfilter</button>
      </div>
      <div class="price-options" style="margin-top:0.75rem">
        ${(cfg.saved_presets || []).map((pr, idx) => `
          <div class="price-opt" data-preset-row>
            <div class="field-group"><label>Label</label><input data-pr="label" value="${esc(pr.label || '')}" placeholder="AI i produktion" /></div>
            <div class="field-group"><label>Kategori</label><input data-pr="category" value="${esc(pr.category || '')}" placeholder="ai / saas" /></div>
            <div class="field-group"><label>Branche</label><input data-pr="industry" value="${esc(pr.industry || '')}" placeholder="FinTech" /></div>
            <div class="field-group"><label>Tags (kommasep.)</label><input data-pr="tags" value="${esc((pr.tags || []).join(', '))}" placeholder="Node.js, AI" /></div>
            <div class="field-group"><label>Visning</label>
              <select data-pr="view">
                <option value="">Uændret</option>
                ${Object.entries(EXP_VIEW_LABELS).map(([k, l]) => `<option value="${k}"${pr.view === k ? ' selected' : ''}>${esc(l)}</option>`).join('')}
              </select>
            </div>
            <button type="button" class="btn-ghost" data-preset-del="${idx}">Fjern</button>
          </div>
        `).join('') || '<div class="muted small">Ingen hurtigfiltre oprettet endnu.</div>'}
      </div>
    </section>

    <section class="price-card">
      <div class="lead-detail-head">
        <div>
          <h3>4. Kuraterede Samlinger (/arbejde/samling/&lt;slug&gt;)</h3>
          <p class="muted small">Saml beslægtede cases i tematiske playlister med egne delbare sider.</p>
        </div>
        <button type="button" class="btn-primary" id="newCollectionBtn">+ Ny samling</button>
      </div>

      ${col ? renderCollectionFormHtml(col) : ''}

      <div class="table-wrap" style="margin-top:0.9rem">
        ${S.collections.length ? `
          <table>
            <thead>
              <tr><th>Samling</th><th>Cases</th><th>Status</th><th>Link</th><th style="text-align:right">Handlinger</th></tr>
            </thead>
            <tbody>
              ${S.collections.map(c => `
                <tr>
                  <td>
                    <strong>${esc(c.title)}</strong>
                    ${c.badge ? `<span class="status-badge" style="margin-left:0.4rem">${esc(c.badge)}</span>` : ''}
                    <div class="muted small">${esc(c.subtitle || c.description || '')}</div>
                  </td>
                  <td>${c.project_count ?? (c.project_slugs || []).length}</td>
                  <td><span class="badge badge-${c.status}">${c.status === 'published' ? 'Publiceret' : 'Kladde'}</span></td>
                  <td><a href="/arbejde/samling/${esc(c.slug)}" target="_blank" rel="noopener" class="mono small">/arbejde/samling/${esc(c.slug)}</a></td>
                  <td class="td-actions">
                    <button type="button" class="btn-ghost" data-col-edit="${c.id}">Rediger</button>
                    <button type="button" class="btn-ghost" data-col-del="${c.id}" data-col-title="${esc(c.title)}">Slet</button>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        ` : '<div class="table-empty">Ingen samlinger oprettet endnu.</div>'}
      </div>
    </section>
  `;

  $('#addExpPresetBtn').onclick = () => {
    S.experience = readExperienceFromDom();
    S.experience.saved_presets = S.experience.saved_presets || [];
    if (S.experience.saved_presets.length >= 8) { toast('Højst 8 hurtigfiltre', 'error'); return; }
    S.experience.saved_presets.push({ label: 'Nyt filter', category: '', industry: '', tags: [], view: '' });
    renderPortfolioStudio();
  };
  root.querySelectorAll('[data-preset-del]').forEach(btn => {
    btn.onclick = () => {
      S.experience = readExperienceFromDom();
      S.experience.saved_presets.splice(Number(btn.dataset.presetDel), 1);
      renderPortfolioStudio();
    };
  });

  $('#newCollectionBtn').onclick = () => {
    S.experience = readExperienceFromDom();
    S.editingCollection = { id: null, title: '', slug: '', badge: 'Tema', subtitle: '', description: '', status: 'published', sort_order: 0, project_slugs: [] };
    renderPortfolioStudio();
  };
  root.querySelectorAll('[data-col-edit]').forEach(btn => {
    btn.onclick = () => {
      S.experience = readExperienceFromDom();
      const found = S.collections.find(c => c.id === Number(btn.dataset.colEdit));
      if (found) { S.editingCollection = structuredClone(found); renderPortfolioStudio(); }
    };
  });
  root.querySelectorAll('[data-col-del]').forEach(btn => {
    btn.onclick = () => {
      showModal(`Slet samlingen "${btn.dataset.colTitle}"?`, 'Selve projekterne slettes ikke.', async () => {
        try {
          await api.deleteCollection(btn.dataset.colDel);
          toast('Samling slettet', 'success');
          S.editingCollection = null;
          await loadPortfolioStudio();
        } catch (err) { toast(err.message, 'error'); }
      });
    };
  });

  if (col) wireCollectionForm();
}

function renderCollectionFormHtml(col) {
  const selected = new Set(col.project_slugs || []);
  return `
    <div class="lead-detail" style="margin-top:0.8rem">
      <div class="lead-detail-head">
        <h3>${col.id ? 'Rediger samling' : 'Ny samling'}</h3>
        <button type="button" class="btn-ghost" id="colFormCancel">Luk</button>
      </div>
      <div class="field-row">
        <div class="field-group"><label>Titel</label><input id="colTitle" value="${esc(col.title || '')}" placeholder="AI i produktion" /></div>
        <div class="field-group"><label>Slug (valgfri)</label><input id="colSlug" value="${esc(col.slug || '')}" placeholder="ai-i-produktion" /></div>
        <div class="field-group"><label>Badge</label><input id="colBadge" value="${esc(col.badge || '')}" placeholder="Tema" /></div>
        <div class="field-group"><label>Status</label>
          <select id="colStatus">
            <option value="published"${col.status !== 'draft' ? ' selected' : ''}>Publiceret</option>
            <option value="draft"${col.status === 'draft' ? ' selected' : ''}>Kladde</option>
          </select>
        </div>
      </div>
      <div class="field-row">
        <div class="field-group"><label>Undertitel</label><input id="colSubtitle" value="${esc(col.subtitle || '')}" /></div>
        <div class="field-group"><label>Sortering</label><input id="colOrder" type="number" value="${col.sort_order ?? 0}" /></div>
      </div>
      <div class="field-group" style="margin-bottom:0.8rem">
        <label>Beskrivelse (dansk, uden tankestreger)</label>
        <textarea id="colDesc" rows="2">${esc(col.description || '')}</textarea>
      </div>
      <div class="field-group" style="margin-bottom:0.8rem">
        <label>Vælg projekter i samlingen</label>
        <div class="col-proj-picker">
          ${S.projects.map(p => `
            <label class="price-check" style="min-height:32px">
              <input type="checkbox" data-col-proj value="${esc(p.slug)}" ${selected.has(p.slug) ? 'checked' : ''} />
              <span>${esc(p.title)} <span class="muted small">(${p.status === 'published' ? p.year : 'kladde'})</span></span>
            </label>
          `).join('') || '<span class="muted small">Opret projekter først.</span>'}
        </div>
      </div>
      <div class="lead-detail-actions">
        <button type="button" class="btn-primary" id="colFormSave">Gem samling</button>
      </div>
    </div>
  `;
}

function wireCollectionForm() {
  $('#colFormCancel').onclick = () => { S.editingCollection = null; renderPortfolioStudio(); };
  $('#colFormSave').onclick = async () => {
    const colPayload = {
      title: $('#colTitle').value.trim(),
      slug: $('#colSlug').value.trim() || undefined,
      new_slug: S.editingCollection.id && $('#colSlug').value.trim() ? $('#colSlug').value.trim() : undefined,
      badge: $('#colBadge').value.trim(),
      status: $('#colStatus').value,
      subtitle: $('#colSubtitle').value.trim(),
      sort_order: Number($('#colOrder').value) || 0,
      description: $('#colDesc').value.trim(),
      project_slugs: [...$$('[data-col-proj]:checked')].map(cb => cb.value),
    };
    try {
      if (S.editingCollection.id) await api.updateCollection(S.editingCollection.id, colPayload);
      else await api.createCollection(colPayload);
      toast('Samling gemt', 'success');
      S.editingCollection = null;
      await loadPortfolioStudio();
    } catch (err) { toast(err.message, 'error'); }
  };
}

async function saveExperienceEditor() {
  const patch = readExperienceFromDom();
  try {
    const res = await api.saveExperience({ patch, revision: S.experienceRevision });
    S.experience = res.config;
    S.experienceRevision = res.revision;
    renderPortfolioStudio();
    toast('Visningsoplevelsen er gemt og live', 'success');
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function resetExperienceEditor() {
  showModal('Nulstil visninger til standard?', 'Standardindstillinger indlæses i formularen. Tryk Gem visningsoplevelse for at udgive.', async () => {
    try {
      const res = await api.experienceDefaults();
      S.experience = res.config;
      renderPortfolioStudio();
      toast('Standard indlæst — tryk Gem for at udgive', 'info');
    } catch (err) { toast(err.message, 'error'); }
  }, 'Indlæs standard');
}

// ── Boot ───────────────────────────────────────────────────────────────────────
checkAuth();
