(() => {
  'use strict';
  const base = location.protocol === 'file:' ? 'http://localhost:8000' : location.origin;
  const key = 'sixt.world.session';
  let refreshing = null;
  let redirecting = false;
  function tokens() {
    try { return JSON.parse(localStorage.getItem(key)); }
    catch { localStorage.removeItem(key); return null; }
  }
  function login() { redirecting = true; location.assign(base + '/application?returnTo=original'); }
  async function send(path, options, token) {
    const headers = new Headers();
    if (token) headers.set('Authorization', 'Bearer ' + token);
    if (options.body !== undefined) headers.set('Content-Type', 'application/json');
    const response = await fetch(base + path, {
      method: options.method || 'GET', headers, signal: options.signal,
      body: options.body === undefined ? undefined : JSON.stringify(options.body)
    });
    if (response.status === 204) return null;
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(typeof result.detail === 'string' ? result.detail : result.detail?.message || response.statusText);
      error.status = response.status; error.detail = result.detail; throw error;
    }
    return result;
  }
  async function api(path, options = {}) {
    if (!path.startsWith('/') || path.startsWith('//') || path.includes('\\')) throw new Error('Invalid API path');
    const current = tokens();
    try { return await send(path, options, current?.access_token); }
    catch (error) {
      if (error.status !== 401) throw error;
      if (!current?.refresh_token) { login(); throw error; }
      const renew = async () => {
        const latest = tokens();
        if (latest?.access_token !== current.access_token) return latest;
        const next = await send('/auth/refresh', {method:'POST',body:{refresh_token:current.refresh_token}});
        localStorage.setItem(key, JSON.stringify(next));
        return next;
      };
      refreshing ??= (navigator.locks ? navigator.locks.request('sixt-refresh', renew) : renew())
        .catch(e => {if(e.status === 401) {localStorage.removeItem(key);login();} throw e;})
        .finally(() => {refreshing=null;});
      const next = await refreshing;
      if (!next) throw error;
      return send(path, options, next.access_token);
    }
  }
  async function ensureAuth() {
    if (location.protocol === 'file:') {
      redirecting = true;
      location.assign(base + '/');
      throw new Error('Opening the connected frontend.');
    }
    if (!tokens()?.access_token) { login(); throw new Error('Sign in to your traveler account.'); }
    return api('/users/me');
  }
  window.OriginalAPI = {base,api,ensureAuth,login,get redirecting(){return redirecting;}};
})();
