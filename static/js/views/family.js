import { API } from '../api.js';
import { App } from '../store.js';
import {
  esc, money, dateTime, icon, emptyState, toast, openModal, confirmDialog, hydrateIcons, setBtnLoading, downloadJSON,
} from '../ui.js?v=20261232';

const ROLE_BADGE = { owner: 'green', admin: 'gold', member: 'blue', kid: 'violet', advisor: 'grey' };
const ROLE_DESC = {
  owner: '创建并拥有家庭，拥有全部权限',
  admin: '管理账户、资产、预算与成员邀请，不可变更户主',
  member: '记自己的账、查看家庭汇总、参与目标与预算',
  kid: '财商模式：仅个人零花账户与自己的流水',
  advisor: '只读查看授权报表与投资数据，不能记账或修改',
};
const ROLE_SHORT = { owner: '户主', admin: '管理员', member: '成员', kid: '子女', advisor: '顾问' };
const ACTION_ICON = { transaction: '记', account: '账', holding: '投', goal: '标', member: '人', ai: 'AI', quotes: '行', class: '类', budget: '预', family: '家', seed: '初' };

function memberCard(m, canManageMembers, canManageRoles) {
  const isOwner = m.role === 'owner';
  const isSelf = m.id === App.state.user.id;
  const canEdit = canManageRoles && !isOwner;
  const canRemove = canManageMembers && !isOwner && !isSelf && !(App.state.role === 'admin' && m.role === 'admin');
  return `<div class="member-card">
    <span class="avatar" style="background:${esc(m.avatar_color || '#4C7DFF')}">${esc((m.name || '?').slice(0, 1))}</span>
    <div class="member-info">
      <b>${esc(m.name)} ${isSelf ? '<span class="badge grey" style="padding:0 5px;font-size:9px;margin-left:3px">我</span>' : ''}</b>
      <small>${esc(m.email)}</small>
      <div class="tags"><span class="badge ${ROLE_BADGE[m.role] || 'grey'}">${esc(m.role_label)}</span>${isOwner ? '<span class="badge green">唯一</span>' : ''}${m.role === 'advisor' ? '<span class="badge grey">只读</span>' : ''}</div>
      <div class="card-note" style="margin-top:6px;line-height:1.55">${esc(ROLE_DESC[m.role] || '')}</div>
    </div>
    <div class="member-actions">
      ${canEdit ? `<button class="icon-btn sm" data-member-edit="${m.membership_id}" aria-label="编辑成员" title="编辑成员">${icon('edit')}</button>` : ''}
      ${canRemove ? `<button class="icon-btn sm" data-member-del="${m.membership_id}" aria-label="移除成员" title="移除成员">${icon('trash')}</button>` : ''}
    </div>
  </div>`;
}

function openMemberModal(member = null, roles = []) {
  const isEdit = !!member;
  const availableRoles = isEdit
    ? roles.filter(r => r.key !== 'owner')
    : roles.filter(r => r.key !== 'owner' && (App.state.role === 'owner' || r.key !== 'admin'));
  const currentRole = member?.role || 'member';
  const fields = `
    <div class="two">
      <div class="field"><label>称呼</label><input class="input" name="name" maxlength="30" value="${esc(member?.name || '')}" placeholder="例如：苏敏" required /></div>
      <div class="field"><label>角色</label><select class="select" name="role">${availableRoles.map(r => `<option value="${r.key}" ${r.key === currentRole ? 'selected' : ''}>${esc(r.label)} · ${esc(r.description)}</option>`).join('')}</select></div>
    </div>
    <div class="field"><label>邮箱${isEdit ? '（不可修改）' : ''}</label><input class="input" name="email" type="email" value="${esc(member?.email || '')}" placeholder="name@example.com" ${isEdit ? 'disabled' : ''} required /></div>
    ${isEdit ? '' : `<div class="field"><label>初始密码</label><input class="input" name="password" type="password" minlength="8" placeholder="至少 8 位，含大小写字母和数字" required /><div class="form-hint">当前版本一个账号仅支持一个家庭；请使用尚未注册的新邮箱邀请成员。</div></div>`}
    <div class="field"><label>头像颜色</label><div style="display:flex;gap:7px;flex-wrap:wrap" id="memberColors">${(App.state.meta.member_colors || ['#4C7DFF', '#FFB547', '#22C7B8', '#9B8CFF', '#FF6B8B', '#38BDF8']).map(c => `<button type="button" class="color-dot" data-color="${c}" style="width:28px;height:28px;border-radius:50%;background:${c};border:2px solid ${(member?.avatar_color || '#4C7DFF') === c ? 'var(--ink)' : 'transparent'}" aria-label="选择颜色 ${c}"></button>`).join('')}</div></div>
    <div class="form-hint" style="line-height:1.7">角色决定功能权限；私密账户仍严格仅归属人本人可见，管理员和户主也无法查看其他成员的私房钱明细。</div>
    <div class="form-error" id="memberError" hidden></div>`;
  openModal({
    title: isEdit ? '编辑成员' : '添加家庭成员',
    subtitle: isEdit ? '调整成员称呼、角色与头像颜色；户主身份不可在此变更。' : '添加后，成员可用邮箱与初始密码登录；也可以把演示账号密码告诉对方。',
    body: `<form class="form" id="memberForm">${fields}</form>`,
    footer: `<button class="btn" data-close type="button">取消</button><button class="btn primary" id="memberSaveBtn" type="button">${isEdit ? '保存修改' : '添加成员'}</button>`,
    onMount(root, api) {
      let color = member?.avatar_color || '#4C7DFF';
      root.querySelectorAll('.color-dot').forEach(b => b.addEventListener('click', () => {
        color = b.dataset.color;
        root.querySelectorAll('.color-dot').forEach(x => x.style.border = `2px solid ${x === b ? 'var(--ink)' : 'transparent'}`);
      }));
      const err = root.querySelector('#memberError');
      const showErr = msg => { err.hidden = false; err.textContent = msg; };
      root.querySelector('#memberSaveBtn').addEventListener('click', async e => {
        const f = root.querySelector('#memberForm'); const fd = new FormData(f);
        const name = String(fd.get('name') || '').trim(), role = fd.get('role'), email = String(fd.get('email') || '').trim(), password = String(fd.get('password') || '');
        if (!name) return showErr('请输入称呼');
        if (!isEdit && !email) return showErr('请输入邮箱');
        if (!isEdit && !(password.length >= 8 && /[a-z]/.test(password) && /[A-Z]/.test(password) && /\d/.test(password))) return showErr('初始密码至少 8 位，且必须同时包含大写字母、小写字母和数字');
        const btn = e.currentTarget; setBtnLoading(btn, true);
        try {
          if (isEdit) await API.patch(`/api/family/members/${member.membership_id}`, { role, name, avatar_color: color });
          else await API.post('/api/family/members', { name, email, password, role, avatar_color: color });
          toast(isEdit ? '成员信息已更新' : `已添加成员「${name}」`);
          api.close(true);
          await App.reloadView();
        } catch (e2) { showErr(e2.message || '保存失败'); setBtnLoading(btn, false); }
      });
    },
  });
}

export async function renderFamily(container) {
  const canMembers = App.can('manage_members'), canRoles = App.can('manage_roles'), canFamily = App.can('manage_family');
  const canAudit = App.can('view_audit'), canExport = App.can('export_data');
  const [data, audit] = await Promise.all([
    API.get('/api/family'),
    canAudit ? API.get('/api/audit?limit=60').catch(() => ({ logs: [] })) : Promise.resolve({ logs: [] }),
  ]);
  const fam = data.family, members = data.members || [], roles = data.roles || [], logs = audit.logs || [];
  const owners = members.filter(m => m.role === 'owner').length;
  if (!container.isConnected) return;
  App.setPage('家庭与权限', `${members.length} 位成员 · ${fam.name}`);

  const html = `
  <div class="grid">
    <article class="card span-7 fade-up">
      <div class="card-head">
        <div><div class="card-title">家庭成员</div><div class="card-sub">${members.length} 位成员 · 当前身份「${esc(App.state.roleLabel)}」· 私密账户仅本人可见</div></div>
        <div class="page-actions">${canMembers ? `<button class="btn sm primary" id="addMemberBtn">${icon('userPlus')} 添加成员</button>` : ''}</div>
      </div>
      <div class="member-grid">${members.map(m => memberCard(m, canMembers, canRoles)).join('')}</div>
      <div class="insight" style="margin-top:12px"><span class="mk">↳</span><span>三层权限：<b>角色</b>决定能做什么，<b>数据范围</b>决定能看哪些账户，<b>字段脱敏</b>决定敏感信息是否展示。后端强制校验，前端只做展示裁剪；私房钱只进“其他（保密）”桶，不出明细。</span></div>
    </article>

    <article class="card span-5 fade-up d1">
      <div class="card-head"><div><div class="card-title">家庭设置</div><div class="card-sub">${canFamily ? '户主 / 管理员可修改；影响净资产真实口径与展示' : '仅户主与财务管理员可修改家庭设置'}</div></div></div>
      <form class="form" id="familyForm">
        <div class="family-settings">
          <div class="field"><label>家庭名称</label><input class="input" id="famName" maxlength="60" value="${esc(fam.name)}" ${canFamily ? '' : 'disabled'} /></div>
          <div class="field"><label>通胀率 CPI（%）</label><input class="input" id="famCpi" inputmode="decimal" value="${Number(fam.cpi_rate ?? 2.6)}" ${canFamily ? '' : 'disabled'} /></div>
        </div>
        <div class="form-hint">CPI 用于把名义净资产折算为「真实购买力」，并计算财富瀑布中的通胀侵蚀项。基准币种 ${esc(fam.base_currency)}。</div>
        ${canFamily ? `<div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end"><button type="button" class="btn" id="exportBtn">${icon('download')} 导出家庭数据 JSON</button><button type="submit" class="btn primary">保存家庭设置</button></div>` : `${canExport ? `<div style="display:flex;justify-content:flex-end"><button type="button" class="btn" id="exportBtn">${icon('download')} 导出可见家庭数据 JSON</button></div>` : ''}`}
      </form>
      <div class="kpi-label" style="margin:16px 0 8px">角色速查</div>
      <div style="display:flex;flex-direction:column;gap:8px">${roles.map(r => `<div style="display:flex;gap:9px;align-items:flex-start;font-size:11.5px;line-height:1.6"><span class="badge ${ROLE_BADGE[r.key] || 'grey'}" style="flex:none;margin-top:1px">${esc(r.label)}</span><span style="color:var(--muted)">${esc(r.description)}</span></div>`).join('')}</div>
    </article>

    <article class="card span-7 fade-up">
      <div class="card-head"><div><div class="card-title">权限矩阵</div><div class="card-sub">功能权限与数据范围一览 · 后端接口逐项校验</div></div><span class="badge grey">v1 · 三层模型</span></div>
      <div class="table-wrap"><table class="table matrix"><thead><tr><th>能力</th><th>户主</th><th>管理员</th><th>成员</th><th>子女</th><th>顾问</th></tr></thead><tbody>${(data.permission_matrix || []).map(row => `<tr><td>${esc(row.capability)}</td>${['owner', 'admin', 'member', 'kid', 'advisor'].map(k => { const v = row[k]; return `<td class="${v === '✓' ? 'yes' : v === '—' ? 'no' : ''}">${esc(v)}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div>
    </article>

    <article class="card span-5 fade-up d1">
      <div class="card-head"><div class="card-title">操作记录</div>${canAudit ? `<span class="card-note">最近 ${logs.length} 条</span>` : ''}</div>
      ${canAudit ? (logs.length ? `<div class="audit-list" style="max-height:392px;overflow-y:auto;padding-right:3px">${logs.map(l => `<div class="audit-row"><span class="a-ico">${esc(ACTION_ICON[(l.action || '').split('.')[0]] || '记')}</span><div class="a-main"><b>${esc(l.summary)}</b><small>${esc(l.actor_name || '系统')} · ${esc(dateTime(l.created_at))} · ${esc(l.action)}</small></div></div>`).join('')}</div>` : emptyState('还没有审计记录', '记账、改账户、调配置、采纳方案等关键操作会留痕在这里。', 'shield')) : `<div class="insight gold"><span class="mk">↳</span><span>当前身份「${esc(App.state.roleLabel)}」无权查看审计日志。审计日志仅户主与财务管理员可见。</span></div>`}
    </article>
  </div>`;

  container.innerHTML = html;
  hydrateIcons(container);

  container.querySelector('#addMemberBtn')?.addEventListener('click', () => openMemberModal(null, roles));
  container.querySelectorAll('[data-member-edit]').forEach(b => b.addEventListener('click', () => {
    const m = members.find(x => x.membership_id === Number(b.dataset.memberEdit)); if (m) openMemberModal(m, roles);
  }));
  container.querySelectorAll('[data-member-del]').forEach(b => b.addEventListener('click', async () => {
    const m = members.find(x => x.membership_id === Number(b.dataset.memberDel)); if (!m) return;
    const ok = await confirmDialog({ title: '移除家庭成员？', message: `将把「${esc(m.name)}」从家庭中移除，对方将无法再访问这个家庭账本。其名下若有私密账户，需先由本人处理；共享账户会转由户主接管。`, confirmText: '确认移除', danger: true });
    if (!ok) return;
    try { await API.del(`/api/family/members/${m.membership_id}`); toast(`已移除成员「${m.name}」`); await App.reloadView(); }
    catch (err) { toast(err.message || '移除失败', 'error', 4500); }
  }));
  container.querySelector('#familyForm')?.addEventListener('submit', async e => {
    e.preventDefault(); if (!canFamily) return;
    const name = container.querySelector('#famName').value.trim(); const cpi = Number(container.querySelector('#famCpi').value);
    if (!name) { toast('家庭名称不能为空', 'error'); return; }
    if (!Number.isFinite(cpi) || cpi < 0 || cpi > 20) { toast('CPI 应在 0–20% 之间', 'error'); return; }
    try {
      await API.patch('/api/family', { name, cpi_rate: cpi });
      if (App.state.family) { App.state.family.name = name; App.state.family.cpi_rate = cpi; }
      App.refreshChrome?.();
      toast('家庭设置已保存');
      await App.reloadView();
    }
    catch (err) { toast(err.message || '保存失败', 'error'); }
  });
  container.querySelector('#exportBtn')?.addEventListener('click', async e => {
    const btn = e.currentTarget; setBtnLoading(btn, true, '正在导出…');
    try {
      const payload = await API.get('/api/family/export');
      downloadJSON(`coledger-export-${payload.exported_at || App.state.today}.json`, payload);
      toast('已导出可见家庭数据（JSON）');
      setBtnLoading(btn, false);
    } catch (err) { toast(err.message || '导出失败', 'error'); setBtnLoading(btn, false); }
  });
}
