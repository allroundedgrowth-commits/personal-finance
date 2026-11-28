(() => {
  const CONFIG_KEY = 'finance-pro-supabase-config-v1';
  const SESSION_KEY = 'finance-pro-supabase-session-v1';
  const OWNER_KEY = 'finance-pro-supabase-owner-v1';
  const BASELINE_PREFIX = 'finance-pro-sync-baseline-v1:';
  const RECORD_COLLECTIONS = new Set(['income', 'expenses', 'budgets', 'goals', 'debts', 'investments', 'bills', 'documents']);

  let status = { message: 'Cloud sync is optional. Your data continues to save on this device.', kind: 'info' };
  let config = readJson(CONFIG_KEY, null);
  let session = readJson(SESSION_KEY, null);
  let signedInUser = null;
  let showConfigForm = !config;
  let pendingConflict = null;
  let syncTimer = 0;
  let syncInProgress = false;
  let applyingRemoteState = false;
  let stateRevision = 0;

  function readJson(key, fallback) {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    try {
      return JSON.parse(raw);
    } catch (error) {
      localStorage.removeItem(key);
      status = { message: 'A damaged local sync setting was cleared. Please configure sync again.', kind: 'warning' };
      return fallback;
    }
  }

  function writeJson(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (error) {
      throw new Error('Browser storage is full or unavailable. Export a backup and free some space.');
    }
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, character => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[character]);
  }

  function isSecureOrigin() {
    return location.protocol === 'https:' ||
      location.hostname === 'localhost' ||
      location.hostname === '127.0.0.1';
  }

  function renderPanel() {
    const pwa = window.FinancePWA;
    const configMarkup = !config || showConfigForm
      ? `<form id="sync-config-form" class="form-grid">
          <div class="form-group full"><label for="sync-project-url">Supabase project URL</label><input class="input" id="sync-project-url" name="projectUrl" type="url" placeholder="https://your-project.supabase.co" value="${escapeHtml(config?.projectUrl||'')}" required></div>
          <div class="form-group full"><label for="sync-publishable-key">Publishable / anon key</label><input class="input" id="sync-publishable-key" name="anonKey" type="password" autocomplete="off" placeholder="sb_publishable_… or legacy anon key" ${config?'':'required'}></div>
          <div class="form-group full"><span class="form-hint">Use only a Supabase publishable/anon key—never a service-role key. This public key is stored on this device; Row Level Security protects user records.</span></div>
          <div class="form-group full"><button class="btn btn-primary" type="submit">${config?'Update connection':'Save connection'}</button>${config?'<button class="btn btn-secondary" type="button" data-action="cancel-sync-config">Cancel</button>':''}</div>
        </form>`
      : `<div class="setting-row"><div class="setting-label"><strong>Supabase project</strong><span>${escapeHtml(new URL(config.projectUrl).host)} · settings saved on this device</span></div><button class="btn btn-secondary btn-sm" data-action="edit-sync-config">Edit</button></div>`;

    const authMarkup = session
      ? `<div class="setting-row"><div class="setting-label"><strong>Signed in${signedInUser?.email?' as '+escapeHtml(signedInUser.email):''}</strong><span>Changes sync when online. Offline edits stay local until the next connection.</span></div><span class="tag success">Account linked</span></div>
         <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px"><button class="btn btn-primary" data-action="sync-now">Sync now</button><button class="btn btn-secondary" data-action="sync-signout">Sign out</button></div>`
      : `<form id="sync-email-form" style="margin-top:16px"><div class="form-group"><label for="sync-email">Email for your magic link</label><input class="input" id="sync-email" name="email" type="email" autocomplete="email" required placeholder="you@example.com"></div><button class="btn btn-primary" type="submit" ${config?'':'disabled'}>Send sign-in link</button></form>
         <p class="form-hint" style="margin-top:8px">Open the link on this device. Supabase must allow this app URL in its Auth redirect settings.</p>`;

    const conflictMarkup = pendingConflict
      ? `<div class="card card-pad" role="alert" style="margin-top:14px;border-color:var(--warning)"><h3 style="margin:0 0 6px">Changes conflict across devices</h3><p class="muted" style="font-size:13px">We found ${pendingConflict.count} overlapping change${pendingConflict.count===1?'':'s'}. Nothing was overwritten. Choose which version to keep for those fields; non-conflicting edits will still be merged.</p><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-secondary" data-action="resolve-sync-conflict" data-choice="device">Keep this device's conflicting values</button><button class="btn btn-primary" data-action="resolve-sync-conflict" data-choice="cloud">Keep cloud's conflicting values</button></div></div>`
      : '';

    const installText = pwa?.canInstall
      ? '<button class="btn btn-secondary" data-action="install-app">Install app</button>'
      : pwa?.status === 'installed'
        ? '<span class="tag success">Installed</span>'
        : '<span class="form-hint">To install, use your browser menu’s “Install app” or “Add to Home Screen” option.</span>';
    const secureNote = isSecureOrigin()
      ? ''
      : '<p class="tag warning" style="margin-top:12px">Sign-in and PWA installation require HTTPS or localhost. Opening this file directly still supports local offline use.</p>';

    return `<div class="section-head"><div><h2>Cloud sync</h2><p>Keep this device usable offline and sync your workspace across your signed-in devices.</p></div>${icon('refresh','icon-lg')}</div>
      <p class="muted" style="font-size:13px">Cloud sync is opt-in. When you sign in, financial records and notes in this workspace are sent to your configured Supabase project. Your local copy remains available if you go offline.</p>
      ${secureNote}
      ${configMarkup}
      ${config?`<div style="margin-top:16px">${authMarkup}</div>`:''}
      <div id="sync-status" class="tag ${escapeHtml(status.kind)}" role="status" aria-live="polite" style="margin-top:14px">${escapeHtml(status.message)}</div>
      ${conflictMarkup}
      <div class="setting-row" style="margin-top:16px"><div class="setting-label"><strong>Installable app</strong><span>Install for a standalone window and cached offline app shell.</span></div>${installText}</div>`;
  }

  function updateStatus(message, kind='info') {
    status = { message, kind };
    const statusNode = document.getElementById('sync-status');
    if (statusNode) {
      statusNode.textContent = message;
      statusNode.className = `tag ${kind}`;
    }
  }

  function refreshPanel() {
    const panel = document.getElementById('settings-panel');
    if (panel && document.querySelector('[data-settings-tab="sync"].active')) {
      panel.innerHTML = renderPanel();
    }
  }

  function configError(message) {
    const error = new Error(message);
    error.status = 400;
    return error;
  }

  function normalizedProjectUrl(value) {
    let url;
    try {
      url = new URL(value.trim());
    } catch (error) {
      throw configError('Enter a valid Supabase project URL.');
    }
    if (!['https:', 'http:'].includes(url.protocol) ||
        (url.protocol === 'http:' && !['localhost', '127.0.0.1'].includes(url.hostname)) ||
        url.username || url.password || url.search || url.hash) {
      throw configError('Use an HTTPS Supabase project URL (HTTP is allowed only on localhost).');
    }
    return url.origin;
  }

  async function responseJson(response) {
    const text = await response.text();
    let payload = null;
    if (text) {
      try {
        payload = JSON.parse(text);
      } catch (error) {
        payload = { message: text };
      }
    }
    if (!response.ok) {
      const message = payload?.msg || payload?.message || payload?.error_description || payload?.error || `Supabase request failed (${response.status}).`;
      const failure = new Error(message);
      failure.status = response.status;
      throw failure;
    }
    return payload;
  }

  function apiUrl(path) {
    if (!config) throw configError('Save your Supabase project URL and publishable/anon key first.');
    return `${config.projectUrl}${path}`;
  }

  function saveSession(nextSession) {
    session = nextSession;
    writeJson(SESSION_KEY, session);
  }

  function clearSession() {
    session = null;
    signedInUser = null;
    localStorage.removeItem(SESSION_KEY);
  }

  async function refreshSession() {
    if (!session?.refresh_token) throw new Error('Your sign-in has expired. Request a new magic link.');
    const response = await fetch(apiUrl('/auth/v1/token?grant_type=refresh_token'), {
      method: 'POST',
      headers: { apikey: config.anonKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: session.refresh_token })
    });
    let payload;
    try {
      payload = await responseJson(response);
    } catch (error) {
      if (error.status === 400 || error.status === 401) clearSession();
      throw error;
    }
    saveSession({
      access_token: payload.access_token,
      refresh_token: payload.refresh_token,
      expires_at: Math.floor(Date.now()/1000) + Number(payload.expires_in || 3600)
    });
  }

  async function currentSession() {
    if (!session?.access_token) throw new Error('Sign in with your email magic link to sync.');
    if (Number(session.expires_at || 0) <= Math.floor(Date.now()/1000) + 60) {
      await refreshSession();
    }
    return session;
  }

  async function authenticatedRequest(path, options={}) {
    let current = await currentSession();
    const send = value => fetch(apiUrl(path), {
      ...options,
      headers: {
        apikey: config.anonKey,
        Authorization: `Bearer ${value.access_token}`,
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(options.headers || {})
      }
    });
    let response = await send(current);
    if (response.status === 401) {
      await refreshSession();
      current = session;
      response = await send(current);
    }
    return responseJson(response);
  }

  async function fetchCurrentUser() {
    return authenticatedRequest('/auth/v1/user');
  }

  function canonicalData(value) {
    const copy = JSON.parse(JSON.stringify(value));
    ['currentView', '_query', 'lastSaved', 'lastExportAt', 'lastAutoBackupMonth'].forEach(key => delete copy[key]);
    return copy;
  }

  function stableStringify(value) {
    if (value === undefined) return 'undefined';
    if (value === null || typeof value !== 'object') return JSON.stringify(value);
    if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
  }

  function equal(left, right) {
    return stableStringify(left) === stableStringify(right);
  }

  function cloneValue(value) {
    return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  }

  function mergeRecordArrays(base, local, cloud, path, conflicts, choice) {
    const byId = list => new Map((list || []).filter(item => item && item.id !== undefined).map(item => [String(item.id), item]));
    const baseMap = byId(base), localMap = byId(local), cloudMap = byId(cloud);
    const ids = [...new Set([...(local||[]), ...(cloud||[]), ...(base||[])].filter(item => item && item.id !== undefined).map(item => String(item.id)))];
    const merged = [];
    ids.forEach(id => {
      const item = mergeValue(baseMap.get(id), localMap.get(id), cloudMap.get(id), `${path}.${id}`, conflicts, choice);
      if (item !== undefined) merged.push(item);
    });
    return merged;
  }

  function mergeValue(base, local, cloud, path, conflicts, choice) {
    if (equal(local, cloud)) return cloneValue(local);
    if (equal(local, base)) return cloneValue(cloud);
    if (equal(cloud, base)) return cloneValue(local);

    if (RECORD_COLLECTIONS.has(path) && Array.isArray(local) && Array.isArray(cloud)) {
      return mergeRecordArrays(base, local, cloud, path, conflicts, choice);
    }
    if (local && cloud && !Array.isArray(local) && !Array.isArray(cloud) &&
        typeof local === 'object' && typeof cloud === 'object') {
      const result = {};
      const keys = new Set([
        ...Object.keys(base && typeof base === 'object' ? base : {}),
        ...Object.keys(local),
        ...Object.keys(cloud)
      ]);
      keys.forEach(key => {
        const value = mergeValue(base?.[key], local[key], cloud[key], path ? `${path}.${key}` : key, conflicts, choice);
        if (value !== undefined) result[key] = value;
      });
      return result;
    }

    conflicts.push(path || 'workspace');
    return cloneValue(choice === 'cloud' ? cloud : local);
  }

  function baselineKey(userId) {
    return `${BASELINE_PREFIX}${userId}`;
  }

  function normalizedSnapshot(data) {
    return canonicalData(normalizeState(data));
  }

  function saveBaseline(userId, row) {
    writeJson(baselineKey(userId), { data: normalizedSnapshot(row.data), updated_at: row.updated_at });
    localStorage.setItem(OWNER_KEY, userId);
  }

  function applyCloudState(data) {
    const currentView = state.currentView;
    const next = Object.assign({}, data, { currentView, homeViewVersion: 1 });
    applyingRemoteState = true;
    try {
      state = normalizeState(next);
      saveState();
      render();
    } finally {
      applyingRemoteState = false;
    }
  }

  async function fetchRemoteRow(userId) {
    const query = new URLSearchParams({ select: 'user_id,data,updated_at', user_id: `eq.${userId}` });
    const rows = await authenticatedRequest(`/rest/v1/finance_sync?${query.toString()}`);
    return rows[0] || null;
  }

  async function insertRemoteRow(userId, data) {
    const rows = await authenticatedRequest('/rest/v1/finance_sync', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ user_id: userId, data, updated_at: new Date().toISOString() })
    });
    return Array.isArray(rows) ? rows[0] : null;
  }

  async function updateRemoteRow(userId, expectedTimestamp, data) {
    const query = new URLSearchParams({
      user_id: `eq.${userId}`,
      updated_at: `eq.${expectedTimestamp}`
    });
    let updatedAt = new Date().toISOString();
    if (updatedAt === expectedTimestamp) updatedAt = new Date(Date.now()+1).toISOString();
    const rows = await authenticatedRequest(`/rest/v1/finance_sync?${query.toString()}`, {
      method: 'PATCH',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ data, updated_at: updatedAt })
    });
    return Array.isArray(rows) && rows.length ? rows[0] : null;
  }

  async function syncRound(user, choice, attempt=0) {
    const ownerId = localStorage.getItem(OWNER_KEY);
    if (ownerId && ownerId !== user.id) {
      updateStatus('This browser is linked to a different Supabase account. Export a backup and use the same account to avoid mixing financial records.', 'warning');
      return;
    }

    const localData = normalizedSnapshot(state);
    let row = await fetchRemoteRow(user.id);
    if (!row) {
      try {
        row = await insertRemoteRow(user.id, localData);
      } catch (error) {
        if (error.status === 409 && attempt < 3) return syncRound(user, choice, attempt+1);
        throw error;
      }
      if (!row) throw new Error('Supabase did not return the saved sync record.');
      saveBaseline(user.id, row);
      updateStatus(`Synced ${new Date(row.updated_at).toLocaleString()}.`, 'success');
      return;
    }

    const savedBaseline = readJson(baselineKey(user.id), null);
    const base = savedBaseline ? normalizedSnapshot(savedBaseline.data) : normalizedSnapshot(emptyState());
    const cloudData = normalizedSnapshot(row.data);
    const conflicts = [];
    const merged = mergeValue(base, localData, cloudData, '', conflicts, choice);
    const mergedData = normalizedSnapshot(merged);

    if (conflicts.length && !choice) {
      pendingConflict = { count: conflicts.length };
      updateStatus('Sync paused to protect overlapping edits. Choose which version to keep below.', 'warning');
      refreshPanel();
      return;
    }

    pendingConflict = null;
    if (!equal(mergedData, localData)) applyCloudState(mergedData);

    if (equal(mergedData, cloudData)) {
      saveBaseline(user.id, row);
      updateStatus(`Synced ${new Date(row.updated_at).toLocaleString()}.`, 'success');
      refreshPanel();
      return;
    }

    const updated = await updateRemoteRow(user.id, row.updated_at, mergedData);
    if (!updated) {
      if (attempt < 3) return syncRound(user, choice, attempt+1);
      throw new Error('Another device updated the account repeatedly. Try Sync now again.');
    }
    saveBaseline(user.id, updated);
    updateStatus(`Merged and synced ${new Date(updated.updated_at).toLocaleString()}.`, 'success');
    refreshPanel();
  }

  async function syncNow(choice) {
    if (syncInProgress || !session) return;
    if (!config) {
      updateStatus('Configure Supabase before signing in.', 'warning');
      return;
    }
    if (!isSecureOrigin()) {
      updateStatus('Sync requires HTTPS or localhost. Serve the app securely; file:// pages cannot authenticate.', 'warning');
      return;
    }
    if (!navigator.onLine) {
      updateStatus('Offline — changes are saved locally and will sync after reconnecting.', 'warning');
      return;
    }
    syncInProgress = true;
    const revisionAtStart = stateRevision;
    updateStatus('Checking your account and syncing changes…', 'info');
    try {
      signedInUser = await fetchCurrentUser();
      await syncRound(signedInUser, choice);
    } catch (error) {
      updateStatus(`Sync failed: ${error.message}`, 'danger');
    } finally {
      syncInProgress = false;
      refreshPanel();
      if (stateRevision !== revisionAtStart && session) scheduleSync();
    }
  }

  function scheduleSync() {
    if (!session || applyingRemoteState) return;
    if (!navigator.onLine) {
      updateStatus('Offline — changes are saved locally and will sync after reconnecting.', 'warning');
      return;
    }
    window.clearTimeout(syncTimer);
    syncTimer = window.setTimeout(() => { void syncNow(); }, 900);
  }

  async function requestMagicLink(email) {
    if (!config) throw new Error('Save your Supabase project settings first.');
    if (!isSecureOrigin()) throw new Error('Magic-link sign-in requires HTTPS or localhost.');
    const endpoint = new URL('/auth/v1/otp', config.projectUrl);
    endpoint.searchParams.set('redirect_to', new URL(location.pathname, location.origin).href);
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { apikey: config.anonKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, create_user: true })
    });
    await responseJson(response);
    updateStatus('Magic link requested. Check your email, then open the link on this device.', 'success');
  }

  function processMagicLink() {
    const parameters = new URLSearchParams(location.hash.slice(1));
    const error = parameters.get('error_description') || parameters.get('error');
    if (error) {
      history.replaceState(null, document.title, location.pathname + location.search);
      updateStatus(`Sign-in link failed: ${error}`, 'danger');
      return false;
    }
    const accessToken = parameters.get('access_token');
    const refreshToken = parameters.get('refresh_token');
    if (!accessToken || !refreshToken) return false;
    const expiresIn = Number(parameters.get('expires_in') || 3600);
    saveSession({
      access_token: accessToken,
      refresh_token: refreshToken,
      expires_at: Number(parameters.get('expires_at')) || Math.floor(Date.now()/1000) + expiresIn
    });
    history.replaceState(null, document.title, location.pathname + location.search);
    updateStatus('Email verified. Connecting your account…', 'success');
    return true;
  }

  async function signOut() {
    const oldSession = session;
    let revokeError = null;
    if (oldSession && config && navigator.onLine) {
      try {
        await authenticatedRequest('/auth/v1/logout', { method: 'POST' });
      } catch (error) {
        revokeError = error;
      }
    }
    clearSession();
    pendingConflict = null;
    updateStatus(revokeError
      ? `Signed out on this device, but Supabase could not revoke the remote session: ${revokeError.message}`
      : 'Signed out. Your local workspace remains on this device.', revokeError?'warning':'info');
    refreshPanel();
  }

  async function handleConfigSubmit(form) {
    const projectUrl = normalizedProjectUrl(form.elements.projectUrl.value);
    const anonKey = form.elements.anonKey.value.trim() || config?.anonKey;
    if (!anonKey || /\s/.test(anonKey)) throw configError('Enter a valid publishable/anon key.');
    const changed = !config || config.projectUrl !== projectUrl || config.anonKey !== anonKey;
    config = { projectUrl, anonKey };
    writeJson(CONFIG_KEY, config);
    showConfigForm = false;
    if (changed) clearSession();
    updateStatus('Connection saved on this device. Sign in to enable sync.', 'success');
    refreshPanel();
  }

  async function handleSubmit(event) {
    if (event.target.id === 'sync-config-form') {
      event.preventDefault();
      try {
        await handleConfigSubmit(event.target);
      } catch (error) {
        updateStatus(error.message, 'danger');
      }
    }
    if (event.target.id === 'sync-email-form') {
      event.preventDefault();
      const email = event.target.elements.email.value.trim();
      try {
        await requestMagicLink(email);
      } catch (error) {
        updateStatus(`Could not send magic link: ${error.message}`, 'danger');
      }
    }
  }

  function handleClick(event) {
    const action = event.target.closest('[data-action]')?.dataset.action;
    if (action === 'edit-sync-config') {
      showConfigForm = true;
      refreshPanel();
    }
    if (action === 'cancel-sync-config') {
      showConfigForm = false;
      refreshPanel();
    }
    if (action === 'sync-now') void syncNow();
    if (action === 'sync-signout') void signOut();
    if (action === 'resolve-sync-conflict') {
      const choice = event.target.closest('[data-choice]')?.dataset.choice;
      if (choice === 'device' || choice === 'cloud') {
        pendingConflict = null;
        void syncNow(choice);
      }
    }
    if (action === 'install-app') {
      window.FinancePWA.install().then(result => {
        updateStatus(result.outcome === 'accepted' ? 'App installed.' : 'Installation was dismissed.', result.outcome === 'accepted'?'success':'info');
        refreshPanel();
      }).catch(error => updateStatus(`Could not install app: ${error.message}`, 'warning'));
    }
  }

  function handleMagicLinkCallback() {
    if (!processMagicLink()) return;
    void syncNow();
  }

  const originalSaveState = saveState;
  saveState = function() {
    originalSaveState();
    if (!applyingRemoteState) {
      stateRevision++;
      scheduleSync();
    }
  };

  document.addEventListener('submit', handleSubmit);
  document.addEventListener('click', handleClick);
  document.addEventListener('finance-pwa-status-change', refreshPanel);
  window.addEventListener('online', () => { if (session) void syncNow(); });
  window.addEventListener('offline', () => {
    if (session) updateStatus('Offline — changes are saved locally and will sync after reconnecting.', 'warning');
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && session && navigator.onLine) void syncNow();
  });

  window.FinanceSync = { renderPanel, syncNow };
  handleMagicLinkCallback();
  if (session && !location.hash) void syncNow();
})();
