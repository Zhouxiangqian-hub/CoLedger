import { API } from './api.js';

export const App = {
  state: {
    user: null, family: null, role: '', roleLabel: '', roleDescription: '', permissions: {},
    meta: null, view: 'dashboard', privacy: false, today: '', currentMonth: '',
    quoteMeta: { source: '', time: '', mode: 'snapshot' },
  },
  views: {},
  meta: {
    dashboard: { title: '财务概览' }, ledger: { title: '收支账本' },
    assets: { title: '资产与账户' }, pivot: { title: '资产透视' },
    plan: { title: '理财规划' }, family: { title: '家庭与权限' },
  },
  can(key) { return !!this.state.permissions[key]; },
  setAuth(payload) {
    this.state.user = payload.user;
    this.state.family = payload.family;
    this.state.role = payload.role;
    this.state.roleLabel = payload.role_label;
    this.state.roleDescription = payload.role_description || '';
    this.state.permissions = payload.permissions || {};
  },
  clearAuth() {
    this.navigation = null;
    document.querySelector('#mainContent')?.replaceChildren();
    this.state.user = null;
    this.state.family = null;
    this.state.role = '';
    this.state.roleLabel = '';
    this.state.permissions = {};
    this.state.meta = null;
    API.setToken('');
  },
  setPage(title, sub = '') {
    const t = document.getElementById('pageTitle');
    const s = document.getElementById('pageSub');
    t.textContent = title;
    s.textContent = sub;
    document.title = `${title} · 合账 CoLedger`;
  },
  setSync(text, offline = false) {
    const dot = document.getElementById('syncText');
    const line = dot ? dot.parentElement : null;
    if (dot) dot.textContent = text;
    if (line) line.classList.toggle('offline', !!offline);
  },
  setQuoteMeta(meta) {
    if (meta) this.state.quoteMeta = { ...this.state.quoteMeta, ...meta };
  },
  visibleViews() {
    const order = ['dashboard', 'ledger', 'assets', 'pivot', 'plan', 'family'];
    return order.filter(v => {
      if (v === 'dashboard') return this.can('view_reports');
      if (v === 'ledger') return this.can('view_ledger');
      if (v === 'assets') return this.can('view_reports');
      if (v === 'pivot') return this.can('view_reports');
      if (v === 'plan') return this.can('view_reports');
      return this.state.role !== 'kid';
    });
  },
  async go(view, intent = {}) {
    const visible = this.visibleViews();
    if (!visible.includes(view)) view = visible[0] || 'dashboard';
    this.state.view = view;
    const meta = this.meta[view] || { title: '', crumb: '', sub: '' };
    if (location.hash !== `#${view}`) history.pushState(null, '', `#${view}`);
    this.setPage(meta.title);
    document.querySelectorAll('#sideNav button, #mobileNav button').forEach(b => {
      const active = b.dataset.view === view;
      b.classList.toggle('active', active);
      if (active) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    document.getElementById('sidebar')?.classList.remove('open');
    document.getElementById('sidebarMask')?.classList.remove('show');
    const top = intent.restore ? window.scrollY : 0;
    const container = document.createElement('div');
    container.dataset.page = view;
    this.navigation = container;
    document.getElementById('mainContent').replaceChildren(container);
    window.scrollTo({top: 0, behavior: 'instant'});
    if (!this.views[view]) {
      container.innerHTML = `<div class="empty"><b>页面尚未加载</b><p>请刷新后重试。</p></div>`;
      return;
    }
    container.innerHTML = `<div class="page-loading"><i></i><span>正在整理数据…</span></div>`;
    try {
      await this.views[view](container, intent);
      if (!container.isConnected) return;
      if (intent.restore) window.scrollTo({top, behavior:'instant'});
      this.setSync('更新于 ' + new Date().toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'}));
    } catch (err) {
      console.error('[view]', view, err);
      if (err.status === 401 || !container.isConnected) return;
      this.setSync('刷新失败', true);
      container.innerHTML = `<div class="card page-error"><b>数据加载遇到问题</b><p>${escapeHtml(err.message || '未知错误')}</p><button class="btn primary" id="retryView">重新加载</button></div>`;
      document.getElementById('retryView')?.addEventListener('click', () => this.go(view));
    }
  },
  reloadView() {
    return this.go(this.state.view, {restore:true,panel:this.navigation?.dataset.selected});
  },
  async loadMeta() {
    this.state.meta = await API.get('/api/meta');
    this.state.today = this.state.meta.today;
    this.state.currentMonth = this.state.meta.current_month;
    return this.state.meta;
  },
};

function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
