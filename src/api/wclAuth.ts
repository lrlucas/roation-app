/**
 * Acceso a WarcraftLogs.
 *
 * - `user`: cada visitante entra con su cuenta (OAuth Authorization Code + PKCE).
 *   No hay ningún secreto en el navegador y cada uno gasta su propio límite de
 *   consultas. Es el único modo posible en producción.
 * - `dev`: solo con `npm run dev` y sin `VITE_WCL_PUBLIC_CLIENT_ID`. El proxy de
 *   Vite añade las credenciales del `.env` en el servidor (ver vite.config.ts).
 */

const WCL = 'https://www.warcraftlogs.com';
const CLIENT_ID = (import.meta.env.VITE_WCL_PUBLIC_CLIENT_ID as string | undefined)?.trim() ?? '';

export const authMode: 'dev' | 'user' = import.meta.env.DEV && !CLIENT_ID ? 'dev' : 'user';

export const API_URL = authMode === 'dev' ? '/wcl-api/v2/client' : `${WCL}/api/v2/user`;
const TOKEN_URL = authMode === 'dev' ? '/wcl-oauth/token' : `${WCL}/oauth/token`;

const TOKEN_KEY = 'wcl_token';
const PENDING_KEY = 'wcl_login';

interface StoredToken {
  accessToken: string;
  expiresAt: number;
}

let token: StoredToken | null = authMode === 'user' ? readStoredToken() : null;
const listeners = new Set<() => void>();

function readStoredToken(): StoredToken | null {
  try {
    const stored = JSON.parse(localStorage.getItem(TOKEN_KEY) ?? 'null') as StoredToken | null;
    return stored?.accessToken && stored.expiresAt > Date.now() ? stored : null;
  } catch {
    return null;
  }
}

function setToken(next: StoredToken | null) {
  token = next;
  if (authMode === 'user') {
    if (next) localStorage.setItem(TOKEN_KEY, JSON.stringify(next));
    else localStorage.removeItem(TOKEN_KEY);
  }
  listeners.forEach(notify => notify());
}

async function requestToken(params: Record<string, string>): Promise<StoredToken> {
  const resp = await fetch(TOKEN_URL, { method: 'POST', body: new URLSearchParams(params) });
  if (!resp.ok) {
    throw new Error(`WarcraftLogs rechazó el acceso (${resp.status}): ${await resp.text().catch(() => '')}`);
  }
  const json = await resp.json() as { access_token: string; expires_in: number };
  // Caduca un minuto antes para no usar un token a punto de vencer.
  return { accessToken: json.access_token, expiresAt: Date.now() + (json.expires_in - 60) * 1000 };
}

// ── Sesión ───────────────────────────────────────────────────────────────────

export const isLoggedIn = () => authMode === 'dev' || token !== null;

export function subscribeAuth(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export const logout = () => setToken(null);

export async function getAccessToken(): Promise<string> {
  if (token && token.expiresAt > Date.now()) return token.accessToken;
  if (authMode === 'user') {
    logout();
    throw new Error('Tu sesión de WarcraftLogs terminó. Vuelve a entrar.');
  }
  setToken(await requestToken({ grant_type: 'client_credentials' }));
  return token!.accessToken;
}

// ── Login (PKCE) ─────────────────────────────────────────────────────────────

/** Debe coincidir letra por letra con la registrada en el cliente de WCL. */
const redirectUri = () => `${window.location.origin}/`;

const base64Url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

const randomString = () => base64Url(crypto.getRandomValues(new Uint8Array(32)));

export async function startLogin(): Promise<void> {
  if (!CLIENT_ID) throw new Error('Falta configurar VITE_WCL_PUBLIC_CLIENT_ID.');

  const state = randomString();
  const verifier = randomString();
  const challenge = base64Url(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))),
  );
  sessionStorage.setItem(PENDING_KEY, JSON.stringify({ state, verifier }));

  window.location.assign(`${WCL}/oauth/authorize?${new URLSearchParams({
    response_type: 'code',
    client_id: CLIENT_ID,
    redirect_uri: redirectUri(),
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  })}`);
}

/**
 * Si la URL es la vuelta del login, lo completa. Devuelve un mensaje de error o
 * null. Se llama una sola vez, antes de montar React: el código es de un uso.
 */
export async function finishLogin(): Promise<string | null> {
  const query = new URLSearchParams(window.location.search);
  const code = query.get('code');
  const denied = query.get('error');
  if (authMode === 'dev' || (!code && !denied)) return null;

  const pending = JSON.parse(sessionStorage.getItem(PENDING_KEY) ?? 'null') as
    { state: string; verifier: string } | null;
  sessionStorage.removeItem(PENDING_KEY);
  window.history.replaceState(null, '', window.location.pathname);

  // Sin un login iniciado aquí, o con otro `state`, la respuesta no es nuestra.
  if (!pending || pending.state !== query.get('state')) {
    return 'El inicio de sesión no se pudo verificar. Inténtalo de nuevo.';
  }
  if (!code) return 'WarcraftLogs no autorizó el acceso.';

  try {
    setToken(await requestToken({
      grant_type: 'authorization_code',
      client_id: CLIENT_ID,
      redirect_uri: redirectUri(),
      code_verifier: pending.verifier,
      code,
    }));
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : 'No se pudo iniciar sesión.';
  }
}
