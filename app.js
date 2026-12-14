const KEY = 'tayari-v1';
const ALLOWED_NEXT_PAGES = new Set(['dashboard.html', 'checklist.html', 'staff.html', 'setup.html', 'subscribe.html']);
const ALLOWED_DOC_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);
const MAX_DOC_BYTES = 10 * 1024 * 1024;
const pageParams = new URLSearchParams(location.search);
const nextTarget = ALLOWED_NEXT_PAGES.has(pageParams.get('next')) ? pageParams.get('next') : '';

let activeUserId = null;
let eateryId = null;
let cloudTimer = null;
let loadVersion = 0;
let saveQueue = Promise.resolve();
let catalogPromise = null;
let requirementCatalog = [];
let state = createEmptyState();
let recoveryMode = pageParams.get('mode') === 'recovery';

const $ = id => document.getElementById(id);
function createEmptyState() {
  return { d: {}, staff: [], actions: {}, iss: {}, docs: {}, help: [], x: {}, eatery: {} };
}
function normalizeState(saved = {}) {
  return {
    d: saved.d || {},
    staff: saved.staff || saved.x?.staff || [],
    actions: saved.actions || saved.x?.act || {},
    iss: saved.iss || saved.x?.iss || {},
    docs: saved.docs || {},
    help: saved.help || [],
    x: saved.x || {},
    eatery: saved.eatery || {}
  };
}
function errorMessage(error) { return error instanceof Error ? error.message : error?.message || 'Please try again.'; }
function setSyncStatus(message, isError = false) {
  ['syncMessage', 'authSaveStatus'].forEach(id => {
    const element = $(id);
    if (element) {
      element.textContent = message;
      element.classList.toggle('is-error', isError);
    }
  });
}
function setAuthMessage(message, type = 'info') {
  const el = $('authMessage');
  if (!el) return;
  el.textContent = message;
  el.classList.toggle('is-error', type === 'error');
  el.classList.toggle('is-success', type === 'success');
}
function readLocal(userId) {
  if (!userId) return {};
  try { return JSON.parse(localStorage.getItem(`${KEY}:${userId}`) || '{}'); }
  catch (error) { setSyncStatus(`Unable to read this account's browser cache: ${errorMessage(error)}`, true); return {}; }
}
function writeLocal() {
  if (!activeUserId) return;
  try { localStorage.setItem(`${KEY}:${activeUserId}`, JSON.stringify(state)); }
  catch (error) { setSyncStatus(`Unable to save the browser cache: ${errorMessage(error)}`, true); }
}
function hasLegacyLocal() {
  try { return localStorage.getItem(KEY) !== null; }
  catch (error) { setSyncStatus(`Unable to check for older browser data: ${errorMessage(error)}`, true); return false; }
}
function readLegacyLocal() {
  try {
    const saved = localStorage.getItem(KEY);
    return saved ? JSON.parse(saved) : null;
  } catch (error) {
    setSyncStatus(`Unable to read older browser data: ${errorMessage(error)}`, true);
    return null;
  }
}
function hydrateLocal() {
  const eatery = state.eatery || {};
  if ($('eateryForm')) $('eateryForm').reset();
  ['name', 'area', 'floor', 'phone', 'staff', 'type', 'seats'].forEach(id => {
    const element = $(id);
    if (element && eatery[id] != null) element.value = eatery[id];
  });
  if ($('alc')) $('alc').checked = !!eatery.alc;
  if ($('mus')) $('mus').checked = !!eatery.mus;
  if ($('tra')) $('tra').checked = !!eatery.tra;
}
function rememberEatery() {
  if (!$('eateryForm')) return state.eatery || {};
  const eatery = {
    name: $('name')?.value || '',
    area: $('area')?.value || '',
    floor: $('floor')?.value || '',
    phone: $('phone')?.value || '',
    staff: $('staff')?.value || '4',
    type: $('type')?.value || 'Restaurant',
    seats: $('seats')?.value || '1',
    alc: $('alc')?.checked || false,
    mus: $('mus')?.checked || false,
    tra: $('tra')?.checked || false
  };
  state.eatery = eatery;
  writeLocal();
  return eatery;
}
function catalog() {
  const eatery = state.eatery || {};
  return requirementCatalog
    .filter(item => item.id !== 'liq' || eatery.alc)
    .filter(item => item.id !== 'music' || eatery.mus)
    .filter(item => item.id !== 'tour' || eatery.tra);
}
function loadCatalog() {
  if (!catalogPromise) {
    catalogPromise = (async () => {
      const { data, error } = await tayariClient
        .from('requirement_catalog')
        .select('code,name,office,applies_to,validity,source_url,fee_text,tick_when_done,sort_order')
        .order('sort_order');
      if (error) throw error;
      if (!data?.length) throw new Error('The requirement catalog is empty.');
      requirementCatalog = data.map(item => ({
        id: item.code,
        name: item.name,
        office: item.office,
        applies_to: item.applies_to,
        validity: item.validity || 'Confirm',
        source_url: item.source_url || '',
        fee: item.fee_text || 'Confirm fee',
        tick_when_done: item.tick_when_done
      }));
    })().catch(error => {
      catalogPromise = null;
      throw error;
    });
  }
  return catalogPromise;
}
function dateDaysLeft(value) {
  if (!value) return null;
  return Math.round((new Date(value + 'T00:00') - new Date(new Date().toDateString())) / 86400000);
}
function requirementStatus(item) {
  const value = state.d[item.id];
  if (item.tick_when_done) return value === 'true' ? { status: 'ok', label: 'Ready', days: null } : { status: 'gap', label: 'Missing', days: null };
  if (!value) return { status: 'gap', label: 'Missing', days: null };
  const days = dateDaysLeft(value);
  if (days < 0) return { status: 'gap', label: 'Expired', days };
  if (days <= 30) return { status: 'soon', label: days === 0 ? 'Expires today' : days === 1 ? '1 day left' : `${days} days left`, days };
  return { status: 'ok', label: 'Ready', days };
}
function formatShortDate(value) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat('en-KE', { dateStyle: 'medium' }).format(date);
}

async function persistEatery(showStatus) {
  await loadCatalog();
  const sessionResult = await tayariClient.auth.getSession();
  if (sessionResult.error) throw sessionResult.error;
  const session = sessionResult.data.session;
  if (!session) { setSyncStatus('Sign in to sync this eatery to your account.', true); return false; }
  if (activeUserId !== session.user.id) {
    activeUserId = session.user.id;
    state = normalizeState(readLocal(activeUserId));
    hydrateLocal();
  }
  const eatery = rememberEatery();
  const requirements = catalog().map(item => {
    const status = requirementStatus(item);
    return {
      requirement_code: item.id,
      expiry_date: item.tick_when_done ? null : (state.d[item.id] || null),
      issued_date: state.iss[item.id] || null,
      is_done: status.status === 'ok'
    };
  });
  const { data, error } = await tayariClient.rpc('save_vendor_workspace', {
    p_display_name: eatery.name || session.user.email || null,
    p_phone: eatery.phone || null,
    p_eatery: {
      name: eatery.name || '',
      subcounty: eatery.area || '',
      seat_band: Number(eatery.seats),
      business_type: eatery.type || 'Restaurant',
      floor_area: eatery.floor ? Number(eatery.floor) : null,
      owner_phone: eatery.phone || null,
      food_handlers: Number(eatery.staff) || 4,
      serves_alcohol: eatery.alc,
      plays_music: eatery.mus,
      needs_tourism_licence: eatery.tra
    },
    p_requirements: requirements,
    p_staff: state.staff.map(person => ({
      name: person.name,
      role: person.role,
      certificate_expiry: person.expiry || null
    }))
  });
  if (error) throw error;
  eateryId = data;
  if (showStatus) setSyncStatus('Business profile saved and synced.');
  return true;
}
function saveEatery(showStatus = true) {
  const operation = saveQueue.then(() => persistEatery(showStatus));
  saveQueue = operation.then(() => undefined, error => { setSyncStatus(`Sync failed: ${errorMessage(error)}`, true); });
  return operation.then(result => result, error => { setSyncStatus(`Sync failed: ${errorMessage(error)}`, true); return false; });
}
function queueSave() {
  clearTimeout(cloudTimer);
  cloudTimer = setTimeout(() => { saveEatery(false); }, 500);
}
function updateLegacyImportNotice(show) {
  const notice = $('legacyImportNotice');
  if (notice) notice.hidden = !show;
}

async function refreshAccountSubscriptionSummary(session) {
  const badge = $('authSubStatus');
  const primary = $('authPrimaryCta');
  try {
    const [{ data: hasAccess }, { data: latestRows }] = await Promise.all([
      tayariClient.rpc('has_active_tayari_subscription'),
      tayariClient
        .from('subscription_payments')
        .select('status, expires_at')
        .eq('owner_id', session.user.id)
        .order('submitted_at', { ascending: false })
        .limit(1)
    ]);
    const latest = latestRows?.[0];
    if (hasAccess) {
      const exp = latest?.expires_at ? formatShortDate(latest.expires_at) : 'active';
      if (badge) {
        badge.textContent = `Workspace active · Through ${exp}`;
        badge.className = 'payment-badge verified';
      }
      if (primary) {
        primary.textContent = nextTarget && nextTarget !== 'subscribe.html' ? 'Continue to workspace →' : 'Open dashboard →';
        primary.href = nextTarget || 'dashboard.html';
      }
      return true;
    }
    if (latest?.status === 'pending') {
      if (badge) {
        badge.textContent = 'Payment awaiting review';
        badge.className = 'payment-badge pending';
      }
      if (primary) {
        primary.textContent = 'View payment status →';
        primary.href = 'subscribe.html#activate';
      }
    } else if (latest?.status === 'rejected') {
      if (badge) {
        badge.textContent = 'Last payment rejected';
        badge.className = 'payment-badge rejected';
      }
      if (primary) {
        primary.textContent = 'Resubmit payment →';
        primary.href = 'subscribe.html#activate';
      }
    } else {
      if (badge) {
        badge.textContent = 'Subscription inactive';
        badge.className = 'payment-badge';
      }
      if (primary) {
        primary.textContent = 'Activate workspace →';
        primary.href = 'subscribe.html#activate';
      }
    }
    return false;
  } catch {
    return false;
  }
}

async function loadCloud() {
  const version = ++loadVersion;
  await loadCatalog();
  const sessionResult = await tayariClient.auth.getSession();
  if (sessionResult.error) throw sessionResult.error;
  if (version !== loadVersion) return;
  const session = sessionResult.data.session;
  updateAccountNav(session);
  if (!session) {
    activeUserId = null;
    eateryId = null;
    state = createEmptyState();
    hydrateLocal();
    renderPage();
    updateLegacyImportNotice(false);
    if (recoveryMode && $('authSignedOut')) {
      setAuthMessage('Your password reset link is missing or expired. Switch to Sign in and request a new reset email.', 'error');
    }
    return;
  }

  const userId = session.user.id;
  const cached = readLocal(userId);
  if (activeUserId !== userId) {
    activeUserId = userId;
    eateryId = null;
    state = normalizeState(cached);
    hydrateLocal();
  }

  const hasSub = await refreshAccountSubscriptionSummary(session);
  if (version !== loadVersion) return;

  if (!hasSub && document.body.dataset.page !== 'account') {
    renderPage();
    return;
  }

  const [eateryResult, helpResult] = await Promise.all([
    tayariClient.from('eateries').select('*').eq('owner_id', userId).maybeSingle(),
    tayariClient.from('help_requests').select('id,service,details,status,created_at').eq('owner_id', userId).order('created_at', { ascending: false })
  ]);
  if (version !== loadVersion) return;
  if (eateryResult.error) throw eateryResult.error;
  state.help = helpResult.data || [];

  if (!eateryResult.data) {
    updateLegacyImportNotice(!!$('legacyImportNotice') && !Object.keys(cached).length && hasLegacyLocal());
    renderPage();
    return;
  }

  const eatery = eateryResult.data;
  const [requirements, staff, docs, actions] = await Promise.all([
    tayariClient.from('eatery_requirements').select('*').eq('eatery_id', eatery.id),
    tayariClient.from('staff_members').select('*').eq('eatery_id', eatery.id).order('created_at'),
    tayariClient.from('eatery_documents').select('id,requirement_code,storage_path,mime_type,file_name,created_at').eq('eatery_id', eatery.id).order('created_at', { ascending: false }),
    tayariClient.from('fix_actions').select('requirement_code,assigned_to,due_date,estimated_cost,is_done').eq('eatery_id', eatery.id)
  ]);
  if (version !== loadVersion) return;
  if (requirements.error) throw requirements.error;
  if (staff.error) throw staff.error;
  eateryId = eatery.id;
  state.eatery = {
    name: eatery.name || '',
    area: eatery.subcounty || '',
    floor: eatery.floor_area ?? '',
    phone: eatery.owner_phone || '',
    staff: String(eatery.food_handlers || 4),
    type: eatery.business_type || 'Restaurant',
    seats: String(eatery.seat_band),
    alc: !!eatery.serves_alcohol,
    mus: !!eatery.plays_music,
    tra: !!eatery.needs_tourism_licence
  };
  state.d = {};
  state.iss = {};
  requirements.data.forEach(item => {
    state.d[item.requirement_code] = item.is_done ? 'true' : (item.expiry_date || '');
    state.iss[item.requirement_code] = item.issued_date || '';
  });
  state.staff = staff.data.map(person => ({
    name: person.name,
    role: person.role,
    expiry: person.certificate_expiry || ''
  }));
  state.docs = {};
  (docs.data || []).forEach(doc => {
    if (!state.docs[doc.requirement_code]) state.docs[doc.requirement_code] = [];
    state.docs[doc.requirement_code].push(doc);
  });
  state.actions = {};
  (actions.data || []).forEach(act => {
    state.actions[act.requirement_code] = {
      assigned_to: act.assigned_to || '',
      due_date: act.due_date || '',
      estimated_cost: act.estimated_cost ?? '',
      is_done: !!act.is_done
    };
  });
  writeLocal();
  hydrateLocal();
  renderPage();
  updateLegacyImportNotice(false);
}

function updateAccountNav(session) {
  document.querySelectorAll('.account-link').forEach(link => {
    const labelEl = link.querySelector('.account-link-label') || link;
    if (session) {
      labelEl.textContent = 'My account';
      link.classList.add('is-authenticated');
    } else {
      labelEl.textContent = link.dataset.signedOutLabel || 'Login / Register';
      link.classList.remove('is-authenticated');
    }
  });
  document.querySelectorAll('.workspace-nav-link').forEach(el => {
    el.hidden = !session;
  });
  if ($('authSignedOut') && $('authSignedIn')) {
    $('authSignedOut').hidden = !!session && !recoveryMode;
    $('authSignedIn').hidden = !session || recoveryMode;
    if (session) $('authUser').textContent = session.user.email || 'Vendor account';
  }
}

function renderDashboard() {
  if (!$('dashboardScore')) return;
  const items = catalog().map(item => ({ ...item, ...requirementStatus(item) }));
  const good = items.filter(i => i.status === 'ok').length;
  const score = items.length ? Math.round(good / items.length * 100) : 0;
  $('dashboardScore').textContent = score + '%';
  const ring = document.querySelector('.score-ring.large');
  if (ring) ring.style.background = `conic-gradient(var(--accent) 0 ${score}%, rgba(255,255,255,.1) ${score}% 100%)`;
  $('readinessLabel').textContent = score >= 90 ? 'Inspection ready' : score >= 60 ? 'Nearly ready' : 'Getting started';
  $('readinessCounts').textContent = `${good} ready · ${items.filter(i => i.status === 'soon').length} due soon · ${items.filter(i => i.status === 'gap').length} missing`;

  const eatery = rememberEatery();
  if (eatery.name) $('dashboardTitle').textContent = `${eatery.name} readiness.`;

  const docsCount = items.filter(i => (state.docs[i.id] || []).length > 0).length;
  if ($('kpiDocs')) $('kpiDocs').textContent = `${docsCount} / ${items.length}`;
  if ($('kpiStaff')) {
    const targetStaff = Number(eatery.staff) || 4;
    $('kpiStaff').textContent = `${state.staff.length} / ${targetStaff} logged`;
  }
  if ($('kpiBudget')) {
    const totalCost = items.reduce((sum, item) => {
      const cost = Number(state.actions[item.id]?.estimated_cost || 0);
      return item.status !== 'ok' && !Number.isNaN(cost) ? sum + cost : sum;
    }, 0);
    $('kpiBudget').textContent = totalCost > 0 ? `KSh ${totalCost.toLocaleString('en-KE')}` : 'KSh 0';
  }

  const dated = items.filter(i => i.status === 'soon' || (i.status === 'gap' && i.days !== null)).sort((a, b) => (a.days ?? 999) - (b.days ?? 999)).slice(0, 4);
  $('deadlineList').innerHTML = dated.length
    ? dated.map(i => `<div class="item-small"><span>${escapeHtml(i.name)}</span><strong>${escapeHtml(i.label)}</strong></div>`).join('')
    : '<p class="muted">No expiry dates added yet.</p>';

  const priority = items.filter(i => i.status !== 'ok').slice(0, 6);
  $('priorityList').innerHTML = priority.length
    ? priority.map(i => {
      const act = state.actions[i.id];
      const actMeta = act?.assigned_to || act?.due_date
        ? ` · Assigned: ${escapeHtml(act.assigned_to || 'Unassigned')}${act.due_date ? ` (due ${escapeHtml(act.due_date)})` : ''}`
        : '';
      return `<article class="priority-item"><div><strong>${escapeHtml(i.name)}</strong><small>${escapeHtml(i.office)} · ${i.status === 'soon' ? escapeHtml(i.label) : 'Action needed'}${actMeta}</small></div><span class="status-text ${i.status}">${escapeHtml(i.label)}</span></article>`;
    }).join('')
    : '<article class="priority-item"><div><strong>Nothing urgent</strong><small>Your current requirements are ready.</small></div><span class="status-text ok">Ready</span></article>';

  renderHelpRequests();
}

function renderHelpRequests() {
  const list = $('helpRequestList');
  if (!list) return;
  if (!state.help.length) {
    list.innerHTML = '<p class="muted">No support requests submitted yet.</p>';
    return;
  }
  list.innerHTML = state.help.map(req => `
    <article class="help-ticket">
      <div class="help-ticket-head">
        <strong>${escapeHtml(req.service)}</strong>
        <span class="payment-badge ${req.status === 'closed' ? 'verified' : req.status === 'contacted' ? 'pending' : ''}">${escapeHtml(req.status)}</span>
      </div>
      ${req.details ? `<p>${escapeHtml(req.details)}</p>` : ''}
      <small class="muted">${escapeHtml(formatShortDate(req.created_at))}</small>
    </article>
  `).join('');
}

function renderChecklist(filter = 'all') {
  if (!$('checklistList')) return;
  let items = catalog().map(item => ({ ...item, ...requirementStatus(item) }));
  if (filter !== 'all') items = items.filter(i => i.status === filter);
  $('checklistList').innerHTML = items.length ? items.map(i => {
    const docs = state.docs[i.id] || [];
    const act = state.actions[i.id] || {};
    const docHtml = docs.map(doc => `
      <div class="doc-chip">
        <span>${escapeHtml(doc.file_name || 'Document')}</span>
        <div class="doc-chip-actions">
          <button type="button" class="doc-action" data-doc-view="${escapeHtml(doc.storage_path)}">View</button>
          <button type="button" class="doc-action danger" data-doc-del="${escapeHtml(doc.id)}" data-doc-path="${escapeHtml(doc.storage_path)}" data-doc-code="${escapeHtml(i.id)}">Delete</button>
        </div>
      </div>
    `).join('');

    return `
      <article class="requirement-card left-${i.status}" data-item="${i.id}">
        <div>
          <strong>${escapeHtml(i.name)}</strong>
          <small class="muted">${escapeHtml(i.office)} · ${escapeHtml(i.applies_to)} · Validity: ${escapeHtml(i.validity)} · ${escapeHtml(i.fee)}</small>
          ${i.source_url ? `<a class="text-link req-source-link" href="${escapeHtml(i.source_url)}" target="_blank" rel="noopener">Official reference ↗</a>` : ''}
        </div>
        <span class="status-text ${i.status}">${escapeHtml(i.label)}</span>
        <div class="requirement-meta">
          ${i.tick_when_done
            ? `<label class="check-row"><input type="checkbox" data-tick="${escapeHtml(i.id)}" ${state.d[i.id] === 'true' ? 'checked' : ''}> Mark as set up</label>`
            : `<label>Issued date <input type="date" data-issued="${escapeHtml(i.id)}" value="${escapeHtml(state.iss[i.id] || '')}"></label>
               <label>Expiry date <input type="date" data-date="${escapeHtml(i.id)}" value="${state.d[i.id] && state.d[i.id] !== 'true' ? escapeHtml(state.d[i.id]) : ''}"></label>`}
        </div>
        <div class="requirement-vault">
          <div class="vault-header">
            <span>Supporting documents (${docs.length})</span>
            <label class="upload-pill">
              <input type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" data-upload-code="${escapeHtml(i.id)}" hidden>
              <span>+ Upload proof</span>
            </label>
          </div>
          ${docs.length ? `<div class="doc-chip-list">${docHtml}</div>` : '<p class="muted vault-empty">Attach PDF permit or certificate photo (max 10MB).</p>'}
        </div>
        <details class="action-plan">
          <summary>Action plan ${act.assigned_to || act.due_date ? `(${escapeHtml(act.assigned_to || 'Assigned')}${act.due_date ? ` · ${escapeHtml(act.due_date)}` : ''})` : ''}</summary>
          <div class="action-plan-grid">
            <label>Assigned to<input type="text" data-act-owner="${escapeHtml(i.id)}" value="${escapeHtml(act.assigned_to || '')}" placeholder="e.g. Manager"></label>
            <label>Target date<input type="date" data-act-due="${escapeHtml(i.id)}" value="${escapeHtml(act.due_date || '')}"></label>
            <label>Est. cost (KSh)<input type="number" min="0" data-act-cost="${escapeHtml(i.id)}" value="${escapeHtml(act.estimated_cost ?? '')}" placeholder="e.g. 2000"></label>
            <button type="button" class="button button-small button-secondary" data-save-action="${escapeHtml(i.id)}">Save action</button>
          </div>
        </details>
      </article>`;
  }).join('') : '<p class="muted">No requirements in this view.</p>';
}

function renderStaff() {
  if (!$('staffList')) return;
  const summaryEl = $('staffSummary');
  if (summaryEl) {
    const expiredCount = state.staff.filter(p => p.expiry && dateDaysLeft(p.expiry) < 0).length;
    summaryEl.textContent = `${state.staff.length} recorded${expiredCount ? ` · ${expiredCount} expired` : ''}`;
  }
  $('staffList').innerHTML = state.staff.length ? state.staff.map((p, index) => {
    const days = dateDaysLeft(p.expiry);
    const statusClass = !p.expiry ? 'muted' : days < 0 ? 'gap' : days <= 30 ? 'soon' : 'ok';
    const statusLabel = !p.expiry ? 'No date' : days < 0 ? 'Expired' : days <= 30 ? `${days}d left` : 'Valid';
    return `<article class="priority-item"><div><strong>${escapeHtml(p.name)}</strong><small>${escapeHtml(p.role)} · ${p.expiry || 'No expiry date'}</small></div><div class="staff-item-actions"><span class="status-text ${statusClass}">${statusLabel}</span><button class="button button-secondary button-small" type="button" data-remove="${index}">Remove</button></div></article>`;
  }).join('') : '<p class="muted">No staff members recorded yet.</p>';
}
function escapeHtml(value) { const div = document.createElement('div'); div.textContent = value == null ? '' : String(value); return div.innerHTML; }
function renderPage() {
  rememberEatery();
  renderDashboard(); renderChecklist(document.querySelector('.filter.active')?.dataset.filter || 'all'); renderStaff();
}

async function ensureEateryId() {
  if (eateryId) return eateryId;
  await persistEatery(false);
  if (!eateryId) throw new Error('Save your business profile first before attaching documents or actions.');
  return eateryId;
}

if ($('eateryForm')) {
  $('eateryForm').addEventListener('input', () => { rememberEatery(); queueSave(); });
  $('eateryForm').addEventListener('submit', event => {
    event.preventDefault();
    saveEatery(true);
  });
}
if ($('saveEatery')) $('saveEatery').addEventListener('click', () => { saveEatery(true); });

if ($('checklistList')) {
  $('checklistList').addEventListener('change', async e => {
    if (e.target.dataset.date) {
      state.d[e.target.dataset.date] = e.target.value || '';
      writeLocal(); queueSave();
      renderChecklist(document.querySelector('.filter.active')?.dataset.filter || 'all');
      renderDashboard();
      return;
    }
    if (e.target.dataset.issued) {
      state.iss[e.target.dataset.issued] = e.target.value || '';
      writeLocal(); queueSave();
      return;
    }
    if (e.target.dataset.tick) {
      state.d[e.target.dataset.tick] = e.target.checked ? 'true' : '';
      writeLocal(); queueSave();
      renderChecklist(document.querySelector('.filter.active')?.dataset.filter || 'all');
      renderDashboard();
      return;
    }
    if (e.target.dataset.uploadCode) {
      const code = e.target.dataset.uploadCode;
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      if (!ALLOWED_DOC_TYPES.has(file.type)) {
        setSyncStatus('Only PDF, JPG, PNG or WebP files are allowed.', true);
        return;
      }
      if (file.size > MAX_DOC_BYTES) {
        setSyncStatus('File exceeds the 10MB storage limit.', true);
        return;
      }
      setSyncStatus(`Uploading ${file.name}…`);
      try {
        const currentEateryId = await ensureEateryId();
        const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
        const path = `${activeUserId}/${currentEateryId}/${code}/${Date.now()}_${safeName}`;
        const { error: uploadError } = await tayariClient.storage.from('tayari-documents').upload(path, file, { contentType: file.type, upsert: false });
        if (uploadError) throw uploadError;
        const { data: docRow, error: insertError } = await tayariClient
          .from('eatery_documents')
          .insert({ eatery_id: currentEateryId, requirement_code: code, storage_path: path, mime_type: file.type, file_name: file.name })
          .select('id,requirement_code,storage_path,mime_type,file_name,created_at')
          .single();
        if (insertError) throw insertError;
        if (!state.docs[code]) state.docs[code] = [];
        state.docs[code].unshift(docRow);
        writeLocal();
        renderChecklist(document.querySelector('.filter.active')?.dataset.filter || 'all');
        renderDashboard();
        setSyncStatus(`${file.name} uploaded to your document vault.`);
      } catch (error) {
        setSyncStatus(`Upload failed: ${errorMessage(error)}`, true);
      }
    }
  });

  $('checklistList').addEventListener('click', async e => {
    const viewBtn = e.target.closest('[data-doc-view]');
    if (viewBtn) {
      setSyncStatus('Opening document…');
      try {
        const { data, error } = await tayariClient.storage.from('tayari-documents').createSignedUrl(viewBtn.dataset.docView, 300);
        if (error) throw error;
        window.open(data.signedUrl, '_blank', 'noopener,noreferrer');
        setSyncStatus('Document link opened.');
      } catch (error) {
        setSyncStatus(`Unable to open document: ${errorMessage(error)}`, true);
      }
      return;
    }

    const delBtn = e.target.closest('[data-doc-del]');
    if (delBtn) {
      if (!window.confirm('Remove this supporting document?')) return;
      const { docDel: id, docPath: path, docCode: code } = delBtn.dataset;
      setSyncStatus('Removing document…');
      try {
        await tayariClient.storage.from('tayari-documents').remove([path]);
        const { error } = await tayariClient.from('eatery_documents').delete().eq('id', id);
        if (error) throw error;
        state.docs[code] = (state.docs[code] || []).filter(d => d.id !== id);
        writeLocal();
        renderChecklist(document.querySelector('.filter.active')?.dataset.filter || 'all');
        renderDashboard();
        setSyncStatus('Document removed.');
      } catch (error) {
        setSyncStatus(`Unable to remove document: ${errorMessage(error)}`, true);
      }
      return;
    }

    const saveActBtn = e.target.closest('[data-save-action]');
    if (saveActBtn) {
      const code = saveActBtn.dataset.saveAction;
      const card = saveActBtn.closest('[data-item]');
      const assigned_to = card.querySelector(`[data-act-owner="${code}"]`)?.value.trim() || null;
      const due_date = card.querySelector(`[data-act-due="${code}"]`)?.value || null;
      const costRaw = card.querySelector(`[data-act-cost="${code}"]`)?.value;
      const estimated_cost = costRaw !== '' && costRaw != null ? Number(costRaw) : null;
      saveActBtn.disabled = true;
      setSyncStatus('Saving action plan…');
      try {
        const currentEateryId = await ensureEateryId();
        const { error } = await tayariClient.from('fix_actions').upsert({
          eatery_id: currentEateryId,
          requirement_code: code,
          assigned_to,
          due_date,
          estimated_cost,
          is_done: false
        }, { onConflict: 'eatery_id,requirement_code' });
        if (error) throw error;
        state.actions[code] = { assigned_to: assigned_to || '', due_date: due_date || '', estimated_cost: estimated_cost ?? '', is_done: false };
        writeLocal();
        renderDashboard();
        setSyncStatus('Action plan saved.');
      } catch (error) {
        setSyncStatus(`Unable to save action plan: ${errorMessage(error)}`, true);
      } finally {
        saveActBtn.disabled = false;
      }
    }
  });

  document.querySelectorAll('.filter').forEach(button => button.addEventListener('click', () => {
    document.querySelectorAll('.filter').forEach(b => b.classList.remove('active'));
    button.classList.add('active');
    renderChecklist(button.dataset.filter);
  }));
}

if ($('helpRequestForm')) {
  $('helpRequestForm').addEventListener('submit', async e => {
    e.preventDefault();
    const form = e.target;
    const submitBtn = form.querySelector('button[type="submit"]');
    const statusEl = $('helpRequestStatus');
    submitBtn.disabled = true;
    if (statusEl) { statusEl.textContent = 'Submitting support request…'; statusEl.classList.remove('is-error'); }
    try {
      const { data: { session } } = await tayariClient.auth.getSession();
      if (!session) throw new Error('Sign in required.');
      const service = $('helpService').value;
      const details = $('helpDetails').value.trim() || null;
      const { data, error } = await tayariClient
        .from('help_requests')
        .insert({ owner_id: session.user.id, eatery_id: eateryId, service, details })
        .select('id,service,details,status,created_at')
        .single();
      if (error) throw error;
      state.help.unshift(data);
      writeLocal();
      form.reset();
      renderHelpRequests();
      if (statusEl) statusEl.textContent = 'Support request logged. Our team will review it shortly.';
    } catch (error) {
      if (statusEl) { statusEl.textContent = `Unable to submit request: ${errorMessage(error)}`; statusEl.classList.add('is-error'); }
    } finally {
      submitBtn.disabled = false;
    }
  });
}

if ($('staffForm')) {
  $('staffForm').addEventListener('submit', e => {
    e.preventDefault();
    state.staff.push({
      name: $('staffName').value.trim(),
      role: $('staffRole').value.trim(),
      expiry: $('staffExpiry').value
    });
    writeLocal(); queueSave(); e.target.reset(); renderStaff(); renderDashboard();
  });
  $('staffList').addEventListener('click', e => {
    const removeBtn = e.target.closest('[data-remove]');
    if (removeBtn) {
      state.staff.splice(+removeBtn.dataset.remove, 1);
      writeLocal(); queueSave(); renderStaff(); renderDashboard();
    }
  });
}

let authMode = 'signin';
function setAuthMode(mode) {
  authMode = mode;
  const isRecovery = mode === 'reset';
  const isSignup = mode === 'signup';
  if ($('authTabs')) $('authTabs').hidden = isRecovery;
  $('showSignIn')?.classList.toggle('active', mode === 'signin');
  $('showSignIn')?.setAttribute('aria-selected', String(mode === 'signin'));
  $('showSignUp')?.classList.toggle('active', isSignup);
  $('showSignUp')?.setAttribute('aria-selected', String(isSignup));
  if ($('nameField')) $('nameField').hidden = !isSignup;
  if ($('emailField')) $('emailField').hidden = isRecovery;
  if ($('confirmField')) $('confirmField').hidden = mode === 'signin';
  if ($('authForgotPassword')) $('authForgotPassword').hidden = mode !== 'signin';
  if ($('backToSignIn')) $('backToSignIn').hidden = !isRecovery;
  if ($('authName')) $('authName').required = isSignup;
  if ($('authEmail')) $('authEmail').required = !isRecovery;
  if ($('authPasswordConfirm')) $('authPasswordConfirm').required = mode !== 'signin';
  if ($('authPassword')) {
    $('authPassword').autocomplete = mode === 'signin' ? 'current-password' : 'new-password';
    $('authPassword').minLength = mode === 'signin' ? 0 : 12;
    $('authPassword').placeholder = mode === 'signin' ? 'Enter your password' : 'At least 12 characters';
  }
  const submitLabel = $('authSubmitLabel');
  if (submitLabel) {
    submitLabel.textContent = isSignup ? 'Create account' : isRecovery ? 'Update password' : 'Sign in';
  } else if ($('authSubmit')) {
    $('authSubmit').textContent = isSignup ? 'Create account →' : isRecovery ? 'Update password →' : 'Sign in →';
  }
  setAuthMessage('');
}
setAuthMode(recoveryMode ? 'reset' : 'signin');
$('showSignIn')?.addEventListener('click', () => setAuthMode('signin'));
$('showSignUp')?.addEventListener('click', () => setAuthMode('signup'));
$('backToSignIn')?.addEventListener('click', () => {
  recoveryMode = false;
  history.replaceState(null, '', location.pathname);
  setAuthMode('signin');
});

$('authForgotPassword')?.addEventListener('click', async () => {
  const email = $('authEmail').value.trim();
  if (!email) {
    setAuthMessage('Enter your email address first, then click Forgot your password.', 'error');
    $('authEmail').focus();
    return;
  }
  const button = $('authForgotPassword');
  button.disabled = true;
  setAuthMessage('Requesting a password reset…');
  try {
    const redirectTo = new URL('account.html?mode=recovery', location.href).href;
    const { error } = await tayariClient.auth.resetPasswordForEmail(email, { redirectTo });
    if (error) throw error;
    setAuthMessage('If an account exists for this address, a password reset link has been sent.', 'success');
  } catch (error) {
    setAuthMessage(`Unable to request a password reset: ${errorMessage(error)}`, 'error');
  } finally {
    button.disabled = false;
  }
});

$('authForm')?.addEventListener('submit', async e => {
  e.preventDefault();
  const email = $('authEmail').value.trim();
  const password = $('authPassword').value;
  const submit = $('authSubmit');
  submit.disabled = true;
  setAuthMessage(authMode === 'signup' ? 'Creating your account…' : authMode === 'reset' ? 'Updating your password…' : 'Signing in…');
  try {
    if (authMode === 'signup' || authMode === 'reset') {
      if (password !== $('authPasswordConfirm').value) {
        setAuthMessage('Passwords do not match.', 'error');
        return;
      }
      if (password.length < 12) {
        setAuthMessage('Use at least 12 characters for your password.', 'error');
        return;
      }
      if (authMode === 'reset') {
        const { data: { session: recSession } } = await tayariClient.auth.getSession();
        if (!recSession) {
          setAuthMessage('Your password reset session is missing or expired. Return to Sign in and request a new reset link.', 'error');
          return;
        }
        const { error } = await tayariClient.auth.updateUser({ password });
        if (error) throw error;
        recoveryMode = false;
        history.replaceState(null, '', location.pathname);
        setAuthMode('signin');
        if ($('authSaveStatus')) $('authSaveStatus').textContent = 'Password updated successfully.';
        await loadCloud();
      } else {
        const accountUrl = new URL('account.html', location.href).href;
        const { data, error } = await tayariClient.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: accountUrl, data: { full_name: $('authName').value.trim(), role: 'vendor' } }
        });
        if (error) {
          const msg = error.message.toLowerCase().includes('rate limit')
            ? 'Too many confirmation emails have been requested. Please wait a while before trying again.'
            : error.message;
          setAuthMessage(msg, 'error');
          return;
        }
        if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
          setAuthMessage('An account with this email already exists. Switch to Sign in or reset your password.', 'error');
          return;
        }
        if (data.session) {
          setAuthMessage('Account created. Your workspace is ready.', 'success');
          await loadCloud();
        } else {
          setAuthMessage('Account created. Check your email and confirm the verification link before signing in.', 'success');
        }
      }
    } else {
      const { error } = await tayariClient.auth.signInWithPassword({ email, password });
      if (error) {
        const msg = error.message === 'Email not confirmed'
          ? 'Please confirm the verification email before signing in.'
          : error.message;
        setAuthMessage(msg, 'error');
      } else {
        setAuthMessage('Signed in.', 'success');
        await loadCloud();
        if (nextTarget) {
          const { data: hasAccess } = await tayariClient.rpc('has_active_tayari_subscription');
          if (hasAccess || nextTarget === 'subscribe.html') {
            location.href = nextTarget;
          }
        }
      }
    }
  } catch (error) {
    setAuthMessage(`Unable to complete account request: ${errorMessage(error)}`, 'error');
  } finally {
    submit.disabled = false;
  }
});

$('authSignOut')?.addEventListener('click', async () => {
  try {
    const { error } = await tayariClient.auth.signOut();
    if (error) throw error;
    location.reload();
  } catch (error) { setSyncStatus(`Unable to sign out: ${errorMessage(error)}`, true); }
});

$('importLegacyData')?.addEventListener('click', async () => {
  const { data: { session }, error } = await tayariClient.auth.getSession();
  if (error) { setSyncStatus(`Unable to check your account: ${errorMessage(error)}`, true); return; }
  if (!session) { setSyncStatus('Sign in before importing browser data.', true); return; }
  if (!window.confirm('Import the older data saved in this browser into the currently signed-in account? Only continue if that data belongs to you.')) return;
  const saved = readLegacyLocal();
  if (!saved) { setSyncStatus('No older browser data was found.', true); return; }
  activeUserId = session.user.id;
  state = normalizeState(saved);
  writeLocal();
  hydrateLocal();
  renderPage();
  updateLegacyImportNotice(false);
  setSyncStatus('Older browser data is now saved to this account on this device. Save your profile after subscription access is active to sync it to your account.');
});

let initialCloudLoaded = false;
tayariClient.auth.onAuthStateChange((event, session) => {
  if (event === 'PASSWORD_RECOVERY') {
    recoveryMode = true;
    setAuthMode('reset');
  }
  updateAccountNav(session);
  if (event === 'SIGNED_OUT') {
    activeUserId = null;
    eateryId = null;
    state = createEmptyState();
    updateLegacyImportNotice(false);
    renderPage();
    return;
  }
  if (event === 'INITIAL_SESSION') return;
  if (session && (event === 'SIGNED_IN' || event === 'USER_UPDATED')) {
    loadCloud().catch(error => setSyncStatus(`Unable to load account data: ${errorMessage(error)}`, true));
  }
});

if (!initialCloudLoaded) {
  initialCloudLoaded = true;
  loadCatalog().then(() => renderPage()).catch(error => setSyncStatus(`Unable to load requirements: ${errorMessage(error)}`, true));
  loadCloud().catch(error => setSyncStatus(`Unable to load account data: ${errorMessage(error)}`, true));
}
