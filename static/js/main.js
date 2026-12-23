import { API } from './api.js';
import { App } from './store.js';
import { toast, hydrateIcons, icon, esc, closeModal } from './ui.js?v=20261232';
import { renderDashboard } from './views/dashboard.js?v=20261232';
import { renderLedger, quickEntry } from './views/ledger.js?v=20261232';
import { renderAssets } from './views/assets.js?v=20261232';
import { renderPivot } from './views/pivot.js?v=20261232';
import { renderPlan } from './views/plan.js?v=20261232';
import { renderFamily } from './views/family.js?v=20261232';

App.views = { dashboard: renderDashboard, ledger: renderLedger, assets: renderAssets, pivot: renderPivot, plan: renderPlan, family: renderFamily };

const SHORT = { dashboard: '全局', ledger: '记账', assets: '资产', pivot: '透视', plan: '规划', family: '家庭' };
const $ = s => document.querySelector(s);
const strongPassword = pw => pw.length >= 8 && /[a-z]/.test(pw) && /[A-Z]/.test(pw) && /\d/.test(pw);
let demoUsers = [];
let demoPassword = '';
let demoLoaded = false;

function finishBoot() {
  const boot = $('#loadingScreen');
  if (boot) boot.classList.add('done');
  setTimeout(() => boot?.remove(), 500);
}

function showAuthPane(pane) {
  const isLogin = pane === 'login';
  const loginPane = $('#loginPane'), registerPane = $('#registerPane');
  if (loginPane) loginPane.hidden = !isLogin;
  if (registerPane) registerPane.hidden = isLogin;
  const focusEl = isLogin ? $('#loginEmail') : $('#regFamily');
  if (focusEl) setTimeout(() => focusEl.focus(), 60);
}

function showLogin() {
  closeModalRoot();
  App.clearAuth();
  $('#shell').hidden = true;
  $('#loginScreen').hidden = false;
  document.title = '合账 CoLedger · 家庭财务管理';
  document.body.classList.remove('privacy');
  $('#loginForm').reset();
  $('#registerForm').reset();
  showAuthPane('login');
  hydrateIcons(document);
  loadDemoUsers();
  finishBoot();
  setTimeout(() => $('#loginEmail')?.focus(), 120);
}

function closeModalRoot() {
  const root = $('#modalRoot');
  root.querySelector('.confirm [data-cancel]')?.click();
  closeModal();
  if (root) root.innerHTML = '';
  document.body.style.overflow = '';
}

async function loadDemoUsers() {
  if (demoLoaded) return;
  try {
    const [data,setup] = await Promise.all([
      API.get('/api/auth/demo-users', { skipAuthEvent: true }),
      API.get('/api/auth/setup-status',{skipAuthEvent:true})
    ]);
    demoUsers = data.users || [];
    demoPassword = data.demo_password || '';
    const toRegisterWrap = $('#toRegisterWrap');
    if (toRegisterWrap) toRegisterWrap.hidden = !setup.allow_registration;
    if (!setup.allow_registration) $('#registerPane').hidden = true;
    demoLoaded = true;
    renderDemoUsers();
  } catch (err) {
    const box = $('#demoUsers');
    if (box) box.innerHTML = `<div class="card-note" style="grid-column:1/-1;padding:8px">演示账号暂不可用：${esc(err.message)}</div>`;
  }
}
function renderDemoUsers() {
  const box = $('#demoUsers');
  if (!box) return;
  const hasDemo = demoUsers.length > 0;
  const demoBox = box.closest('.demo-box');
  if (demoBox) demoBox.hidden = !hasDemo;
  const switchBtn = $('#menuSwitchBtn');
  if (switchBtn) switchBtn.hidden = !hasDemo;
  const legal = $('#loginLegal');
  if (legal) legal.textContent = hasDemo
    ? '示例账本仅供体验。记录真实收支，请先创建自己的家庭。'
    : '仅限受邀家庭成员登录使用。';
  if (!hasDemo) { box.innerHTML = ''; return; }
  box.innerHTML = demoUsers.map(u => `<button type="button" class="demo-user ${u.role}" data-email="${esc(u.email)}" title="${esc(u.role_description || '')}">
    <span class="avatar" style="background:${esc(u.avatar_color || '#4C7DFF')}">${esc((u.name || '?').slice(0, 1))}</span>
    <div><b>${esc(u.name)}</b><small>${esc(u.role_label)}</small></div>
  </button>`).join('');
  box.querySelectorAll('.demo-user').forEach(btn => {
    btn.addEventListener('click', async () => {
      const email = btn.dataset.email;
      const pw = demoPassword;
      const emailInput = $('#loginEmail');
      const pwInput = $('#loginPassword');
      if (emailInput) emailInput.value = email;
      if (pwInput) pwInput.value = pw;
      try { await doLogin(email, pw); } catch { /* shown inline */ }
    });
  });
}

async function doLogin(email, password) {
  const errBox = $('#loginError');
  if (errBox) { errBox.hidden = true; errBox.textContent = ''; }
  try {
    const data = await API.post('/api/auth/login', { email, password }, { skipAuthEvent: true });
    API.setToken(data.token);
    App.setAuth(data);
    await App.loadMeta();
    await enterShell(data.role === 'kid' ? 'ledger' : 'dashboard');
  } catch (err) {
    if (errBox) { errBox.hidden = false; errBox.textContent = err.message || '登录失败'; }
    throw err;
  }
}

async function doRegister(payload) {
  const errBox = $('#regError');
  if (errBox) { errBox.hidden = true; errBox.textContent = ''; }
  try {
    const data = await API.post('/api/auth/register', payload, { skipAuthEvent: true });
    API.setToken(data.token);
    App.setAuth(data);
    await App.loadMeta();
    await enterShell('dashboard');
    toast('家庭账本已创建，欢迎开始记录第一笔');
  } catch (err) {
    if (errBox) { errBox.hidden = false; errBox.textContent = err.message || '创建失败'; }
  }
}

async function enterShell(view) {
  $('#loginScreen').hidden = true;
  $('#shell').hidden = false;
  fillChrome();
  renderNav();
  updatePrivacyUI();
  hydrateIcons(document);
  finishBoot();
  history.replaceState(null, '', `#${view}`);
  await App.go(view || 'dashboard');
}

function fillChrome() {
  const { user, family, roleLabel } = App.state;
  if (!user || !family) return;
  const initial = (user.name || '?').slice(0, 1);
  const famInitial = (family.name || '家').replace(/[\s·\-]/g, '').slice(0, 1) || '家';
  const color = user.avatar_color || '#4C7DFF';
  const set = (sel, text) => { const el = $(sel); if (el) el.textContent = text; };
  set('#familyName', family.name);
  set('#familyMeta', `${family.base_currency} · ${roleLabel}`);
  set('#familyOval', famInitial);
  set('#crumbFamily', family.name);
  ['#sideAvatar', '#topAvatar', '#menuAvatar'].forEach(s => { const el = $(s); if (el) { el.textContent = initial; el.style.background = color; } });
  set('#sideUserName', user.name);
  set('#topUserName', user.name);
  set('#menuName', user.name);
  set('#menuEmail', user.email);
  set('#menuRoleDesc', App.state.roleDescription || roleLabel);
  set('#sideUserRole', roleLabel);
  set('#topUserRole', roleLabel);
  const lb = $('#logoutBtn'); if (lb) lb.innerHTML = icon('logout');
  const sc = $('#sideClose'); if (sc) sc.innerHTML = icon('close');
  const mb = $('#menuBtn'); if (mb) mb.innerHTML = icon('menu');
  updatePrivacyUI();
}
App.refreshChrome = fillChrome;

function renderNav() {
  const visible = App.visibleViews();
  document.querySelectorAll('#sideNav button').forEach(b => {
    b.querySelector('b').textContent = App.meta[b.dataset.view].title;
    b.hidden = !visible.includes(b.dataset.view);
    b.classList.toggle('active', b.dataset.view === App.state.view);
  });
  const mobile = $('#mobileNav');
  mobile.innerHTML = visible.map(v => {
    const b = document.querySelector(`#sideNav button[data-view="${v}"]`);
    const label = b ? b.querySelector('.nav-txt b')?.textContent : SHORT[v];
    return `<button data-view="${v}" class="${v === App.state.view ? 'active' : ''}" aria-label="${esc(label || v)}"><span class="nav-ico" data-icon="${v === 'dashboard' ? 'dashboard' : v}"></span><span>${esc(SHORT[v] || label)}</span></button>`;
  }).join('');
  mobile.querySelectorAll('button').forEach(b => b.addEventListener('click', () => App.go(b.dataset.view)));
  hydrateIcons(mobile);
  const quick = $('#quickAddBtn');
  if (quick) quick.hidden = !App.can('write_ledger');
  $('#menuFamilyBtn').hidden = !visible.includes('family');
}

function updatePrivacyUI() {
  const on = !!App.state.privacy;
  document.body.classList.toggle('privacy', on);
  const cover = $('#privacyCover'); if (cover) cover.hidden = true;
  const main = $('#mainContent'); if (main) main.hidden = false;
  const quick = $('#quickAddBtn'); if (quick) quick.hidden = !App.can('write_ledger');
  const sw = $('#privacySwitch');
  if (sw) sw.setAttribute('aria-checked', on ? 'true' : 'false');
  const btn = $('#privacyBtn');
  if (btn) {
    btn.innerHTML = icon(on ? 'eyeOff' : 'eye');
    btn.setAttribute('aria-pressed', String(on));
    btn.title = on ? '隐私模式：已隐藏金额数字，点击显示' : '隐私模式：只隐藏金额数字';
  }
}
function togglePrivacy() {
  App.state.privacy = !App.state.privacy;
  localStorage.setItem('coledger_privacy', App.state.privacy ? '1' : '0');
  updatePrivacyUI();
  $('#toastRoot').replaceChildren();
  toast(App.state.privacy ? '隐私模式已开启：仅隐藏金额数字，页面照常浏览' : '隐私模式已关闭：金额数字已显示', 'info', 2000);
}

function bindStatic() {
  document.querySelectorAll('#sideNav button').forEach(b => b.addEventListener('click', () => App.go(b.dataset.view)));
  $('#menuBtn')?.addEventListener('click', () => { $('#sidebar').classList.add('open'); $('#sidebarMask').classList.add('show'); });
  $('#sideClose')?.addEventListener('click', closeSidebar);
  $('#sidebarMask')?.addEventListener('click', closeSidebar);
  $('#privacySwitch')?.addEventListener('click', togglePrivacy);
  $('#privacyBtn')?.addEventListener('click', togglePrivacy);
  $('#reveal')?.addEventListener('click', togglePrivacy);
  $('#quickAddBtn').addEventListener('click', quickEntry);
  window.addEventListener('popstate', () => {
    if (App.state.user) { closeModalRoot(); App.go(location.hash.slice(1)); }
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') closeSidebar();
    if (e.key.toLowerCase() !== 'n' || e.ctrlKey || e.metaKey || e.altKey || e.isComposing || e.repeat ||
        e.target.closest('input,textarea,select,[contenteditable]') || $('#modalRoot').childElementCount) return;
    if (App.state.user && !$('#quickAddBtn').hidden) { e.preventDefault(); quickEntry(); }
  });
  $('#logoutBtn')?.addEventListener('click', () => logout());
  $('#menuLogoutBtn')?.addEventListener('click', () => logout());
  $('#menuSwitchBtn')?.addEventListener('click', () => { closeUserMenu(); logout(true); });
  $('#menuFamilyBtn')?.addEventListener('click', () => { closeUserMenu(); App.go('family'); });
  const menuBtn = $('#userMenuBtn'), menu = $('#userMenu');
  menuBtn?.addEventListener('click', e => {
    e.stopPropagation();
    const open = menu.hidden;
    menu.hidden = !open;
    menuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  });
  document.addEventListener('click', e => {
    if (menu && !menu.hidden && !menu.contains(e.target) && !menuBtn?.contains(e.target)) closeUserMenu();
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeUserMenu(); });
  window.addEventListener('coledger:unauthorized', () => {
    if ($('#shell') && !$('#shell').hidden) {
      showLogin();
      toast('登录状态已失效，请重新登录', 'info');
    }
  });
  // login / register switches
  $('#toRegisterBtn')?.addEventListener('click', () => showAuthPane('register'));
  $('#toLoginBtn')?.addEventListener('click', () => showAuthPane('login'));
  $('#loginForm')?.addEventListener('submit', async e => {
    e.preventDefault();
    const btn = e.submitter || e.target.querySelector('button[type=submit]');
    if (btn) { btn.disabled = true; btn.classList.add('loading'); }
    try {
      await doLogin($('#loginEmail').value.trim(), $('#loginPassword').value);
    } catch (err) { /* shown inline */ }
    finally { if (btn) { btn.disabled = false; btn.classList.remove('loading'); } }
  });
  $('#registerForm')?.addEventListener('submit', async e => {
    e.preventDefault();
    const errBox = $('#regError');
    if (errBox) { errBox.hidden = true; errBox.textContent = ''; }
    const password = $('#regPassword').value;
    if (!strongPassword(password)) {
      if (errBox) { errBox.hidden = false; errBox.textContent = '密码至少 8 位，且必须同时包含大写字母、小写字母和数字'; }
      $('#regPassword')?.focus();
      return;
    }
    const btn = e.submitter || e.target.querySelector('button[type=submit]');
    if (btn) { btn.disabled = true; btn.classList.add('loading'); }
    try {
      await doRegister({
        family_name: $('#regFamily').value.trim(),
        name: $('#regName').value.trim(),
        email: $('#regEmail').value.trim(),
        password,
      });
    } finally { if (btn) { btn.disabled = false; btn.classList.remove('loading'); } }
  });
}
function closeSidebar() { $('#sidebar')?.classList.remove('open'); $('#sidebarMask')?.classList.remove('show'); }
function closeUserMenu() { const m = $('#userMenu'); if (m) m.hidden = true; $('#userMenuBtn')?.setAttribute('aria-expanded', 'false'); }
function logout(switching = false) {
  closeUserMenu();
  showLogin();
  if (switching) toast('已切换演示身份，请选择新的角色', 'info', 2200);
  else toast('已退出登录', 'info', 1800);
}

async function init() {
  hydrateIcons(document);
  bindStatic();
  App.state.privacy = localStorage.getItem('coledger_privacy') === '1';
  if (API.token) {
    try {
      const me = await API.get('/api/auth/me', { skipAuthEvent: true });
      App.setAuth(me);
      await App.loadMeta();
      const view = location.hash.slice(1);
      await enterShell(App.visibleViews().includes(view) ? view : App.visibleViews()[0]);
      return;
    } catch (err) {
      API.setToken('');
    }
  }
  showLogin();
}

window.__coledger = { App, API };
init();
