const main = document.querySelector('#main');
const nav = document.querySelector('#navigation');
const logout = document.querySelector('#logout');
const sessionKey = 'sixt.world.session';
let session = null;
try { session = JSON.parse(localStorage.getItem(sessionKey)); } catch { localStorage.removeItem(sessionKey); }
let user = null;
let refreshPending = null;
let view = null;
let cleanup = null;

function save(tokens) {
  session = tokens;
  if (tokens) localStorage.setItem(sessionKey, JSON.stringify(tokens));
  else localStorage.removeItem(sessionKey);
}

async function send(path, method, body, access, signal) {
  const headers = new Headers();
  if (body !== undefined) headers.set('Content-Type', 'application/json');
  if (access) headers.set('Authorization', 'Bearer ' + access);
  const response = await fetch(path, {method, headers, signal, body:body === undefined ? undefined : JSON.stringify(body)});
  if (response.status === 204) return null;
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = typeof data.detail === 'string' ? data.detail : data.detail?.message;
    const fields = data.fields?.map(f => f.field.replace(/^body\./,'')).join(', ');
    const err = new Error((detail || response.statusText) + (fields ? ' (' + fields + ')' : ''));
    err.status = response.status;
    err.detail = data.detail;
    throw err;
  }
  return data;
}

async function api(path, options = {}) {
  const {method='GET',body,signal} = options;
  if (!path.startsWith('/') || path.startsWith('//') || path.includes('\\')) throw new Error('Invalid API path');
  const previous = session;
  try { return await send(path, method, body, previous?.access_token, signal); }
  catch (e) {
    if (e.status !== 401 || !previous || !session) throw e;
    if (previous === session) {
      refreshPending ??= send('/auth/refresh','POST',{refresh_token:previous.refresh_token}).then(tokens => {
        if (session === previous) save(tokens);
      }).catch(error => {
        if (error.status === 401 && session === previous) { save(null); user=null; render(); }
        throw error;
      }).finally(() => { refreshPending = null; });
      await refreshPending;
    }
    if (!session) throw e;
    return send(path,method,body,session.access_token,signal);
  }
}

function go(page, params={}) {
  const query = new URLSearchParams();
  for (const [key,value] of Object.entries(params)) if (value != null) query.set(key,value);
  const hash = '#' + page + (query.size ? '?' + query : '');
  if (location.hash === hash) render(); else location.hash = hash;
}

function auth() {
  main.replaceChildren(document.querySelector('#auth').content.cloneNode(true));
  const form = main.querySelector('form');
  const toggle = main.querySelector('#switch-auth');
  const submit = main.querySelector('#submit-account');
  const problem = main.querySelector('#auth-error');
  let registering = false;
  toggle.onclick = () => {
    registering = !registering;
    main.querySelector('#auth-heading').textContent = submit.textContent = registering ? 'Create account' : 'Sign in';
    main.querySelector('#auth-note').textContent = registering ? 'Choose a password with at least 12 characters.' : 'Sign in to your traveler account to plan a trip.';
    toggle.textContent = registering ? 'I already have an account' : 'Create a traveler account';
    form.elements.password.autocomplete = registering ? 'new-password' : 'current-password';
    form.elements.password.minLength = registering ? 12 : 1;
    problem.textContent = '';
  };
  form.onsubmit = async event => {
    event.preventDefault(); submit.disabled = toggle.disabled = true; problem.textContent = '';
    try {
      const body = Object.fromEntries(new FormData(form));
      if (registering) await send('/auth/register','POST',body);
      save(await send('/auth/login','POST',body));
      form.reset(); user = await api('/users/me'); await render();
    } catch(e) { problem.textContent = e.message; }
    finally { submit.disabled = toggle.disabled = false; }
  };
}

const modules = {explorer:'explorer',rentals:'rentals',community:'social',rewards:'social',avatar:'social'};
async function render() {
  view?.abort(); cleanup?.(); cleanup = null;
  const current = view = new AbortController();
  nav.hidden = logout.hidden = !user;
  if (!user) { auth(); return; }
  if (new URLSearchParams(location.search).get('returnTo') === 'original') { location.replace('/'); return; }
  const [route,query] = location.hash.slice(1).split('?');
  const page = Object.hasOwn(modules,route) ? route : 'explorer';
  for(const link of nav.children) {
    if(link.hash === '#' + page) link.setAttribute('aria-current','page'); else link.removeAttribute('aria-current');
  }
  const root = document.createElement('div'); main.replaceChildren(root);
  root.textContent = 'Loading…';
  try {
    const module = await import('./' + modules[page] + '.js');
    if(current.signal.aborted) return;
    root.replaceChildren();
    const done = await module.mount(root,{user,page,params:Object.fromEntries(new URLSearchParams(query)),go,
      signal:current.signal,api:(path,options={})=>api(path,{signal:current.signal,...options})});
    if(typeof done === 'function') {
      if(current.signal.aborted) done(); else cleanup = done;
    }
  } catch(e) {
    if(current.signal.aborted) return;
    root.className='load-state'; root.textContent=e.message+' ';
    const retry=document.createElement('button'); retry.textContent='Try again'; retry.onclick=render; root.append(retry);
  }
}

logout.onclick=async () => {
  logout.disabled=true;
  try { await api('/auth/logout',{method:'POST'}); save(null); user=null; await render(); }
  catch(e) { if(user) window.alert(e.message); }
  finally { logout.disabled=false; }
};
window.addEventListener('hashchange',render);
if (session) {
  try { user = await api('/users/me'); }
  catch(e) { if(e.status === 401) save(null); }
}
await render();
