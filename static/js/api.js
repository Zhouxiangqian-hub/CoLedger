const TOKEN_KEY = 'coledger_token';

export const API = {
  token: localStorage.getItem(TOKEN_KEY) || '',
  setToken(token) {
    this.token = token || '';
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  },
  async request(method, path, body, options = {}) {
    const headers = { Accept: 'application/json', ...(options.headers || {}) };
    if (this.token) headers.Authorization = `Bearer ${this.token}`;
    let payload;
    if (body !== undefined && body !== null) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    let res;
    try {
      res = await fetch(path, { method, headers, body: payload });
    } catch (err) {
      const e = new Error('无法连接服务，请确认本地服务已启动');
      e.status = 0;
      e.network = true;
      throw e;
    }
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (e) { data = { detail: text }; }
    if (!res.ok) {
      if (res.status === 401 && !options.skipAuthEvent) {
        window.dispatchEvent(new CustomEvent('coledger:unauthorized'));
      }
      const detail = data && (data.detail || data.error || data.message);
      const err = new Error(typeof detail === 'string' ? detail : `请求失败（${res.status}）`);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  },
  get(path, options) { return this.request('GET', path, null, options); },
  post(path, body, options) { return this.request('POST', path, body || {}, options); },
  patch(path, body, options) { return this.request('PATCH', path, body || {}, options); },
  put(path, body, options) { return this.request('PUT', path, body || {}, options); },
  del(path, options) { return this.request('DELETE', path, null, options); },
};

export function qs(params) {
  const sp = new URLSearchParams();
  Object.entries(params || {}).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') sp.set(k, v);
  });
  const s = sp.toString();
  return s ? `?${s}` : '';
}
