// Optional account: "Continue with Google", through Supabase. Keeps follows, saved sets and
// listening history on every device, and pools listening for recommendations later.
// Listening never needs an account. If config.js has no Supabase project, all of this stays hidden.

const CFG = window.Q_CONFIG || {};
let sb = null, user = null, saveTimer = null;
const listeners = new Set();
const emit = () => listeners.forEach((f) => f(user));

export const enabled = !!(CFG.supabaseUrl && CFG.supabaseAnonKey);
export const onUser = (f) => { listeners.add(f); return () => listeners.delete(f); };
export const currentUser = () => user;

async function client() {
  if (sb || !enabled) return sb;
  const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
  sb = createClient(CFG.supabaseUrl, CFG.supabaseAnonKey, {
    auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });
  sb.auth.onAuthStateChange((_e, session) => { user = session?.user || null; emit(); });
  const { data } = await sb.auth.getSession();
  user = data.session?.user || null;
  return sb;
}

export async function start() {
  if (!enabled) return null;
  try { await client(); } catch (e) { console.warn('sign-in unavailable', e); return null; }
  // Back from Google: return to the page the listener started from.
  const back = sessionStorage.getItem('q:back');
  if (back && user) { sessionStorage.removeItem('q:back'); if (location.hash !== back) location.hash = back; }
  emit();
  return user;
}

export async function signIn() {
  const c = await client();
  if (!c) return;
  sessionStorage.setItem('q:back', location.hash || '#home');
  await c.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname } });
}

export async function signOut() {
  const c = await client();
  await c?.auth.signOut();
  user = null; emit();
}

export async function deleteAccount() {
  const c = await client();
  if (!c || !user) return false;
  const { error } = await c.rpc('delete_me');
  if (error) throw error;
  await c.auth.signOut();
  user = null; emit();
  return true;
}

// ---------- state sync ----------
export async function load() {
  const c = await client();
  if (!c || !user) return null;
  const { data, error } = await c.from('user_state').select('follows,saved,history').eq('user_id', user.id).maybeSingle();
  if (error) { console.warn(error); return null; }
  return data || { follows: [], saved: [], history: [] };
}

// Union of what this phone has and what the account has; history keeps the longest listen per set.
export function merge(local, remote) {
  const hist = new Map();
  for (const h of [...(remote?.history || []), ...(local.history || [])]) {
    const o = hist.get(h.hid);
    if (!o || (h.secs || 0) > (o.secs || 0) || (h.t || 0) > (o.t || 0)) hist.set(h.hid, { ...o, ...h, secs: Math.max(h.secs || 0, o?.secs || 0), t: Math.max(h.t || 0, o?.t || 0) });
  }
  return {
    follows: [...new Set([...(remote?.follows || []), ...(local.follows || [])])],
    saved: [...new Set([...(remote?.saved || []), ...(local.saved || [])])],
    history: [...hist.values()].sort((a, b) => (b.t || 0) - (a.t || 0)).slice(0, 300)
  };
}

export function save(state) {
  if (!sb || !user) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    const { error } = await sb.from('user_state').upsert({ user_id: user.id, ...state, updated_at: new Date().toISOString() });
    if (error) console.warn('sync failed', error.message);
  }, 3000);
}

export async function adminStats() {
  const c = await client();
  if (!c || !user) return null;
  const { data, error } = await c.rpc('admin_stats');
  if (error) return { error: error.message };
  return data;
}
