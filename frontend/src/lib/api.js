const baseUrl = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');
let refreshRequest;

const RETRYABLE_STATUSES = new Set([408, 425, 429, 502, 503, 504, 520, 521, 522, 523, 524]);

export function clearSession() {
  for (const key of ['token', 'refresh_token', 'user', 'ht_role', 'ht_current_view']) {
    localStorage.removeItem(key);
  }
}

/**
 * Sends an HTTP request with automatic retry and exponential backoff on transient
 * network drops, empty-body proxy resets (ECONNRESET -> 500 empty), or gateway 502/503/504
 * responses so users never have to click a second or third time.
 */
async function send(path, options = {}, { maxRetries = 3, baseDelayMs = 180, timeoutMs = 15000 } = {}) {
  let lastError;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(`${baseUrl}${path}`, {
        ...options,
        signal: options.signal || controller.signal
      });
      clearTimeout(timeout);

      if (attempt < maxRetries) {
        if (RETRYABLE_STATUSES.has(response.status)) {
          const delay = baseDelayMs * Math.pow(2, attempt);
          await new Promise((r) => setTimeout(r, delay));
          continue;
        }
        // Detect Vite http-proxy ECONNRESET (which returns HTTP 500 with an empty text/plain body)
        if (response.status >= 500) {
          const textPreview = await response.clone().text().catch(() => '');
          if (!textPreview.trim()) {
            const delay = baseDelayMs * Math.pow(2, attempt);
            await new Promise((r) => setTimeout(r, delay));
            continue;
          }
        }
      }

      return response;
    } catch (err) {
      clearTimeout(timeout);
      lastError = err;
      if (options.signal?.aborted || err?.name === 'AbortError') {
        throw err;
      }
      if (attempt < maxRetries) {
        const delay = baseDelayMs * Math.pow(2, attempt);
        await new Promise((r) => setTimeout(r, delay));
        continue;
      }
      throw err;
    }
  }
  throw lastError;
}

async function refreshSession() {
  const refreshToken = localStorage.getItem('refresh_token');
  if (!refreshToken) return 'invalid';
  try {
    const response = await send('/api/components/Login/refresh', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
    });
    if (!response.ok) return response.status === 401 ? 'invalid' : 'unavailable';
    const { session } = await response.json();
    if (localStorage.getItem('refresh_token') !== refreshToken) return 'invalid';
    localStorage.setItem('token', session.access_token);
    localStorage.setItem('refresh_token', session.refresh_token);
    return 'ok';
  } catch {
    return 'unavailable';
  }
}

// Keep the standard Response interface while handling auth, timeouts and errors
// consistently for all screens. Failed requests never masquerade as success.
export async function apiFetch(path, options = {}) {
  const { timeoutMs = 15000, maxRetries = 3, ...fetchOptions } = options;
  const isPublic = /^\/api\/(health(\?|$)|components\/(Login|Register)(\/|$))/.test(path);
  const headers = new Headers(fetchOptions.headers);
  if (typeof fetchOptions.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const token = localStorage.getItem('token');
  if (token && !isPublic) headers.set('Authorization', `Bearer ${token}`);
  let response;
  try {
    response = await send(path, { ...fetchOptions, headers }, { maxRetries, timeoutMs });
    if (response.status === 401 && !isPublic) {
      let refreshResult;
      if (localStorage.getItem('token') && localStorage.getItem('token') !== token) {
        refreshResult = 'ok';
      } else {
        refreshRequest ||= refreshSession().finally(() => { refreshRequest = undefined; });
        refreshResult = await refreshRequest;
      }
      if (refreshResult === 'unavailable') throw new Error('Session refresh unavailable');
      if (refreshResult === 'ok') {
        headers.set('Authorization', `Bearer ${localStorage.getItem('token')}`);
        response = await send(path, { ...fetchOptions, headers }, { maxRetries, timeoutMs });
      }
      if (response.status === 401) {
        clearSession();
        window.dispatchEvent(new Event('auth-expired'));
      }
    }
  } catch (error) {
    response = new Response(JSON.stringify({ error: error.name === 'AbortError'
      ? 'Yêu cầu quá thời gian. Vui lòng thử lại.' : 'Không thể kết nối máy chủ. Vui lòng thử lại.' }), {
      status: 503, headers: { 'Content-Type': 'application/json' },
    });
  }
  if (response && response.status !== 204 && response.status !== 304) {
    const rawText = await response.clone().text().catch(() => '');
    let isValidJson = false;
    if (rawText.trim()) {
      try {
        JSON.parse(rawText);
        isValidJson = true;
      } catch {
        isValidJson = false;
      }
    }
    if (!isValidJson) {
      const fallbackBody = response.ok
        ? {}
        : { error: rawText.trim() || 'Kết nối máy chủ tạm thời gián đoạn. Vui lòng thử lại.' };
      response = new Response(JSON.stringify(fallbackBody), {
        status: response.status === 500 && !rawText.trim() ? 503 : response.status,
        statusText: response.statusText,
        headers: { 'Content-Type': 'application/json' }
      });
    }
  }
  if (!response.ok) {
    const data = await response.clone().json().catch(() => ({}));
    window.dispatchEvent(new CustomEvent('api-error', { detail: data.error || 'Yêu cầu không thành công.' }));
  }
  return response;
}
