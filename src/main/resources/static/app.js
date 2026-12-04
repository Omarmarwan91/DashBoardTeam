const S = {
  me: null,
  csrfToken: null,
  users: [],
  tasks: [],
  reminders: [],
  tab: 'home', // home | tasks | chat | reminders | team
  taskFilter: 'ALL',
  chatChannel: { type: 'GENERAL', id: null, title: '💬 شات التيم العام' },
  messages: [],
  stomp: null,
  sub: null
};

const $ = id => document.getElementById(id);
const isAdmin = () => S.me && S.me.role === 'ADMIN';

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
}

function toast(msg) {
  $('toast').innerHTML = `<span>${esc(msg)}</span>`;
  setTimeout(() => { $('toast').innerHTML = ''; }, 3000);
}

async function api(url, opts = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (S.csrfToken) headers['X-CSRF-TOKEN'] = S.csrfToken;

  const res = await fetch(url, { headers, ...opts });
  if (res.status === 401) {
    S.me = null;
    S.csrfToken = null;
    render();
    return null;
  }
  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  if (!res.ok) throw new Error(data.error || 'حدث خطأ');
  return data;
}

async function loadState(keepChat = true) {
  const data = await api('/api/state');
  if (!data || !data.authenticated) {
    S.me = null;
    render();
    return;
  }
  S.me = data.me;
  S.csrfToken = data.csrfToken;
  S.users = data.users || [];
  S.tasks = data.tasks || [];
  S.reminders = data.reminders || [];
  if (!keepChat || S.chatChannel.type === 'GENERAL') {
    S.messages = data.generalMessages || [];
  }
  connectWs();
  render();
  if (S.me.mustChangePassword) {
    openChangePasswordModal(true);
  }
}

function connectWs() {
  if (S.stomp && S.stomp.connected) return;
  const sock = new SockJS('/ws-chat');
  S.stomp = Stomp.over(sock);
  S.stomp.debug = null;
  S.stomp.connect({}, () => {
    S.stomp.subscribe('/topic/refresh', () => loadState(true));
    subscribeActiveChannel();
  });
}

function subscribeActiveChannel() {
  if (!S.stomp || !S.stomp.connected) return;
  if (S.sub) S.sub.unsubscribe();

  let topic = '/topic/general';
  if (S.chatChannel.type === 'TASK') {
    topic = `/topic/task.${S.chatChannel.id}`;
  } else if (S.chatChannel.type === 'PRIVATE') {
    const minId = Math.min(S.me.id, S.chatChannel.id);
    const maxId = Math.max(S.me.id, S.chatChannel.id);
    topic = `/topic/private.${minId}.${maxId}`;
  }

  S.sub = S.stomp.subscribe(topic, frame => {
    const msg = JSON.parse(frame.body);
    S.messages.push(msg);
    const box = document.querySelector('.msgs');
    if (box) {
      box.insertAdjacentHTML('beforeend', renderMsgBubble(msg));
      box.scrollTop = box.scrollHeight;
    } else {
      render();
    }
  });
}

async function switchChannel(type, id, title) {
  S.chatChannel = { type, id, title };
  if (type === 'GENERAL') {
    const data = await api('/api/state');
    S.messages = data ? data.generalMessages : [];
  } else if (type === 'TASK') {
    S.messages = await api(`/api/chat/task/${id}`) || [];
  } else if (type === 'PRIVATE') {
    S.messages = await api(`/api/chat/private/${id}`) || [];
  }
  subscribeActiveChannel();
  render();
  setTimeout(() => {
    const box = document.querySelector('.msgs');
    if (box) box.scrollTop = box.scrollHeight;
  }, 30);
}

function sendMsg(e) {
  e.preventDefault();
  const inp = $('msgInput');
  const content = inp.value.trim();
  if (!content || !S.stomp) return;
  S.stomp.send('/app/chat.send', {}, JSON.stringify({
    content,
    type: S.chatChannel.type,
    taskId: S.chatChannel.type === 'TASK' ? S.chatChannel.id : null,
    recipientId: S.chatChannel.type === 'PRIVATE' ? S.chatChannel.id : null
  }));
  inp.value = '';
}

function av(user, size = 34) {
  const letter = (user?.displayName || user?.username || '?')[0].toUpperCase();
  const bg = user?.color || '#6c5ce7';
  return `<span class="av" style="width:${size}px;height:${size}px;background:${bg};font-size:${Math.round(size * 0.42)}px">${esc(letter)}</span>`;
}

// --- SECURE LOGIN SCREEN (USERNAME + PASSWORD) ---
function renderLogin(err = '') {
  $('root').innerHTML = `
    <div class="auth">
      <div class="card">
        <div class="logo" style="text-align:center">🔐 TeamHub</div>
        <p class="mu" style="text-align:center;margin-top:0">تسجيل الدخول الآمن للتيم</p>
        ${err ? `<p class="er" style="text-align:center;background:rgba(239,68,68,.12);padding:8px;border-radius:8px">${esc(err)}</p>` : ''}
        <form onsubmit="handleLogin(event)">
          <label class="mu">اليوزر نيم (Username)</label>
          <input id="loginUser" placeholder="مثال: omar" required autofocus autocomplete="username">
          <label class="mu">الباسورد (Password)</label>
          <input id="loginPass" type="password" placeholder="••••••••" required autocomplete="current-password">
          <button class="btn big" type="submit">دخول آمن</button>
        </form>
      </div>
    </div>`;
}

async function handleLogin(e) {
  e.preventDefault();
  const username = $('loginUser').value.trim();
  const password = $('loginPass').value;
  try {
    const res = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password })
    });
    if (res) {
      S.csrfToken = res.csrfToken;
      await loadState(false);
    }
  } catch (err) {
    renderLogin(err.message);
  }
}

async function handleLogout() {
  await api('/api/auth/logout', { method: 'POST' });
  S.me = null;
  S.csrfToken = null;
  if (S.stomp) S.stomp.disconnect();
  renderLogin();
}

// --- CHANGE PASSWORD MODAL ---
function openChangePasswordModal(forced = false) {
  $('m2').innerHTML = `
    <div class="ov" ${forced ? '' : 'onclick="if(event.target===this)closeM2()"'}>
      <div class="md" style="max-width:440px">
        <div class="top">
          <h2>🔑 ${forced ? 'تغيير الباسورد المؤقت (إلزامي)' : 'تغيير الباسورد'}</h2>
          ${forced ? '' : '<button class="ghost sm" onclick="closeM2()">✕</button>'}
        </div>
        <p class="mu" style="margin-top:0">يجب أن يتكون الباسورد من 8 أحرف على الأقل ويشمل حرف كبير (A-Z) وحرف صغير (a-z) ورقم ورمز خاص (@#$!%*?&).</p>
        <form onsubmit="submitChangePassword(event)">
          <label class="mu">الباسورد الحالي</label>
          <input id="cpOld" type="password" required>
          <label class="mu">الباسورد الجديد القوي</label>
          <input id="cpNew" type="password" required oninput="checkPwStrength(this.value, 'cpMeter')">
          <div id="cpMeter" style="margin:4px 0 8px"></div>
          <label class="mu">تأكيد الباسورد الجديد</label>
          <input id="cpConfirm" type="password" required>
          <button class="btn big" type="submit">حفظ الباسورد الجديد</button>
        </form>
      </div>
    </div>`;
}

function closeM2() { $('m2').innerHTML = ''; }

function checkPwStrength(pw, elId) {
  let score = 0;
  if (pw.length >= 8) score++;
  if (/[A-Z]/.test(pw)) score++;
  if (/[a-z]/.test(pw)) score++;
  if (/\d/.test(pw)) score++;
  if (/[@$!%*?&#^()_+=\-]/.test(pw)) score++;
  const colors = ['#ef4444', '#ef4444', '#f59e0b', '#3b82f6', '#22c55e', '#22c55e'];
  const labels = ['ضعيف جداً', 'ضعيف', 'متوسط', 'جيد', 'قوي 🔒', 'ممتاز 🛡️'];
  const el = $(elId);
  if (el) {
    el.innerHTML = `<div class="bar"><i style="width:${score * 20}%;background:${colors[score]}"></i></div><small style="color:${colors[score]}">قوة الباسورد: ${labels[score]}</small>`;
  }
}

async function submitChangePassword(e) {
  e.preventDefault();
  const currentPassword = $('cpOld').value;
  const newPassword = $('cpNew').value;
  const confirm = $('cpConfirm').value;
  if (newPassword !== confirm) {
    toast('تأكيد الباسورد غير متطابق');
    return;
  }
  try {
    await api('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword })
    });
    S.me.mustChangePassword = false;
    closeM2();
    toast('تم تحديث الباسورد بنجاح 🔒');
  } catch (err) { toast(err.message); }
}

// --- MAIN LAYOUT ---
function render() {
  if (!S.me) {
    renderLogin();
    return;
  }

  const availCount = S.tasks.filter(t => t.status === 'AVAILABLE').length;
  const activeCount = S.tasks.filter(t => t.status === 'IN_PROGRESS').length;

  $('root').innerHTML = `
    <aside>
      <div class="logo">🔐 TeamHub</div>
      <nav>
        <a class="${S.tab === 'home' ? 'on' : ''}" onclick="setTab('home')">🏠 الرئيسية</a>
        <a class="${S.tab === 'tasks' ? 'on' : ''}" onclick="setTab('tasks')">
          📋 التاسكات ${availCount ? `<span class="bd">${availCount}</span>` : ''}
        </a>
        <a class="${S.tab === 'chat' ? 'on' : ''}" onclick="setTab('chat')">💬 الشاتات</a>
        <a class="${S.tab === 'reminders' ? 'on' : ''}" onclick="setTab('reminders')">
          ⏰ المواعيد ${S.reminders.length ? `<span class="bd">${S.reminders.length}</span>` : ''}
        </a>
        ${isAdmin() ? `<a class="${S.tab === 'team' ? 'on' : ''}" onclick="setTab('team')">👥 إدارة التيم</a>` : ''}
      </nav>
      <div class="me">
        ${av(S.me, 34)}
        <span class="grow">
          <b>${esc(S.me.displayName)}</b><br>
          <small>${esc(S.me.role)}</small>
        </span>
        <button class="ghost sm" onclick="openChangePasswordModal(false)" title="تغيير الباسورد">🔑</button>
        <button class="ghost sm d" onclick="handleLogout()" title="خروج">خروج</button>
      </div>
    </aside>
    <main>${renderMainContent(availCount, activeCount)}</main>
  `;

  setTimeout(() => {
    const box = document.querySelector('.msgs');
    if (box) box.scrollTop = box.scrollHeight;
  }, 20);
}

function setTab(tab) {
  S.tab = tab;
  if (tab === 'chat') {
    switchChannel(S.chatChannel.type, S.chatChannel.id, S.chatChannel.title);
    return;
  }
  render();
}

function renderMainContent(availCount, activeCount) {
  if (S.tab === 'tasks') return renderTasksPage();
  if (S.tab === 'chat') return renderChatPage();
  if (S.tab === 'reminders') return renderRemindersPage();
  if (S.tab === 'team' && isAdmin()) return renderTeamAdminPage();

  const doneCount = S.tasks.filter(t => t.status === 'COMPLETED').length;
  return `
    <div class="top">
      <div>
        <h1>أهلاً، ${esc(S.me.displayName)} 👋</h1>
        <small>متابعة التاسكات، الشات اللحظي، ومواعيد التيم</small>
      </div>
      ${isAdmin() ? `
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn" onclick="openNewTaskModal()">+ تاسك جديد</button>
          <button class="ghost" onclick="openNewReminderModal()">+ إضافة موعد / ديدلاين</button>
        </div>` : ''}
    </div>

    <div class="grid stats">
      <div class="st" style="--c:#6c5ce7"><small>تاسكات متاحة</small><b>${availCount}</b></div>
      <div class="st" style="--c:#22c55e"><small>شغالين عليها</small><b>${activeCount}</b></div>
      <div class="st" style="--c:#0984e3"><small>مكتملة</small><b>${doneCount}</b></div>
      <div class="st" style="--c:#ef4444"><small>مواعيد قادمة</small><b>${S.reminders.length}</b></div>
    </div>

    <div class="grid g2">
      <div class="card">
        <div class="top">
          <h2>📋 أحدث التاسكات</h2>
          <a class="mu" style="cursor:pointer" onclick="setTab('tasks')">عرض الكل ←</a>
        </div>
        ${S.tasks.length === 0 ? '<p class="mu">لا توجد تاسكات حالياً</p>' : S.tasks.slice(0, 6).map(renderTaskRow).join('')}
      </div>

      <div style="display:flex;flex-direction:column;gap:14px">
        <div class="card">
          <div class="top">
            <h2>⏰ أقرب المواعيد</h2>
            <a class="mu" style="cursor:pointer" onclick="setTab('reminders')">الكل ←</a>
          </div>
          ${S.reminders.length === 0 ? '<p class="mu">لا توجد مواعيد مسجلة</p>' : S.reminders.slice(0, 4).map(renderReminderRow).join('')}
        </div>

        <div class="card">
          <div class="top">
            <h2>👥 التيم (${S.users.length})</h2>
          </div>
          ${S.users.map(u => `
            <div class="row" onclick="${u.id !== S.me.id ? `openDirectChat(${u.id}, '${esc(u.displayName)}')` : ''}">
              ${av(u, 32)}
              <div class="grow">
                <b>${esc(u.displayName)}</b>
                <small style="display:block">${u.online ? '🟢 متصل الآن' : '⚪ غير متصل'}</small>
              </div>
              ${u.id !== S.me.id ? `<span class="chip" style="--c:#6c5ce7">شات خاص</span>` : `<span class="chip" style="--c:#22c55e">أنت</span>`}
            </div>
          `).join('')}
        </div>
      </div>
    </div>
  `;
}

// --- TASKS ---
function renderTasksPage() {
  const filtered = S.tasks.filter(t => S.taskFilter === 'ALL' || t.status === S.taskFilter);
  return `
    <div class="top">
      <div>
        <h1>📋 لوحة التاسكات</h1>
        <small>اختر تاسك متاح للانضمام أو افتح شات التاسكات الجارية</small>
      </div>
      ${isAdmin() ? `<button class="btn" onclick="openNewTaskModal()">+ تاسك جديد</button>` : ''}
    </div>

    <div class="tabs">
      <a class="${S.taskFilter === 'ALL' ? 'on' : ''}" onclick="S.taskFilter='ALL';render()">الكل (${S.tasks.length})</a>
      <a class="${S.taskFilter === 'AVAILABLE' ? 'on' : ''}" onclick="S.taskFilter='AVAILABLE';render()">متاحة (${S.tasks.filter(t=>t.status==='AVAILABLE').length})</a>
      <a class="${S.taskFilter === 'IN_PROGRESS' ? 'on' : ''}" onclick="S.taskFilter='IN_PROGRESS';render()">شغالين عليها (${S.tasks.filter(t=>t.status==='IN_PROGRESS').length})</a>
      <a class="${S.taskFilter === 'COMPLETED' ? 'on' : ''}" onclick="S.taskFilter='COMPLETED';render()">مكتملة (${S.tasks.filter(t=>t.status==='COMPLETED').length})</a>
    </div>

    <div class="grid g3">
      ${filtered.length === 0 ? '<div class="card mu">لا توجد تاسكات في هذا القسم</div>' : filtered.map(t => {
        const joined = (t.assignedUsers || []).some(u => u.id === S.me.id);
        const count = (t.assignedUsers || []).length;
        const pct = Math.min(100, Math.round((count / t.maxMembers) * 100));
        const stColor = t.status === 'AVAILABLE' ? '#6c5ce7' : (t.status === 'IN_PROGRESS' ? '#22c55e' : '#8e9acb');
        const stLabel = t.status === 'AVAILABLE' ? 'متاح' : (t.status === 'IN_PROGRESS' ? 'جاري العمل' : 'مكتمل');
        return `
          <div class="card" style="display:flex;flex-direction:column;gap:10px">
            <div class="top" style="margin:0">
              <span class="chip" style="--c:${stColor}">${stLabel}</span>
              <small>${count} / ${t.maxMembers} أعضاء</small>
            </div>
            <h2 style="margin:0">${esc(t.title)}</h2>
            <p class="mu" style="margin:0;flex:1">${esc(t.description)}</p>
            <div class="bar"><i style="width:${pct}%"></i></div>
            <div style="display:flex;gap:6px;flex-wrap:wrap">
              ${(t.assignedUsers || []).map(u => `<span class="chip" style="--c:${u.color || '#6c5ce7'}">${esc(u.displayName)}</span>`).join('')}
            </div>
            <div style="display:flex;gap:8px;margin-top:4px">
              <button class="btn sm grow" onclick="openTaskModal(${t.id})">التفاصيل والشات 💬</button>
              ${!joined && count < t.maxMembers && t.status !== 'COMPLETED' ? `<button class="ghost sm" onclick="joinTask(${t.id})">دخول</button>` : ''}
            </div>
          </div>`;
      }).join('')}
    </div>
  `;
}

function renderTaskRow(t) {
  const count = (t.assignedUsers || []).length;
  const stColor = t.status === 'AVAILABLE' ? '#6c5ce7' : (t.status === 'IN_PROGRESS' ? '#22c55e' : '#8e9acb');
  const stLabel = t.status === 'AVAILABLE' ? 'متاح' : (t.status === 'IN_PROGRESS' ? 'نشط' : 'مكتمل');
  return `
    <div class="row" onclick="openTaskModal(${t.id})">
      <div class="ic">📌</div>
      <div class="grow">
        <b>${esc(t.title)}</b>
        <div class="mu ell">${esc(t.description)}</div>
      </div>
      <span class="chip" style="--c:${stColor}">${stLabel} (${count}/${t.maxMembers})</span>
    </div>`;
}

async function openTaskModal(taskId) {
  const t = S.tasks.find(x => x.id === taskId);
  if (!t) return;
  const msgs = await api(`/api/chat/task/${taskId}`) || [];
  const joined = (t.assignedUsers || []).some(u => u.id === S.me.id);
  const count = (t.assignedUsers || []).length;

  $('m1').innerHTML = `
    <div class="ov" onclick="if(event.target===this)closeM1()">
      <div class="md">
        <div class="top">
          <h2>📌 ${esc(t.title)}</h2>
          <button class="ghost sm" onclick="closeM1()">✕ إغلاق</button>
        </div>
        <p class="mu">${esc(t.description)}</p>
        <div class="card" style="background:var(--c2);margin-bottom:12px">
          <b>🔑 طريقة الدخول للتاسك:</b>
          <div style="margin-top:6px">${esc(t.accessInstructions)}</div>
        </div>
        <div style="margin-bottom:12px">
          <small>المشاركون (${count}/${t.maxMembers}):</small>
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">
            ${count === 0 ? '<span class="mu">لم ينضم أحد بعد</span>' : t.assignedUsers.map(u => `<span class="chip" style="--c:${u.color || '#6c5ce7'}">${esc(u.displayName)}</span>`).join('')}
          </div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px">
          ${!joined && count < t.maxMembers && t.status !== 'COMPLETED' ? `<button class="btn" onclick="joinTask(${t.id}, true)">دخول التاسك</button>` : ''}
          ${joined ? `<button class="ghost d" onclick="leaveTask(${t.id})">خروج من التاسك</button>` : ''}
          ${isAdmin() && t.status !== 'COMPLETED' ? `<button class="ghost" onclick="completeTask(${t.id})">✓ تم إنجاز التاسك</button>` : ''}
          ${isAdmin() ? `<button class="ghost d" onclick="deleteTask(${t.id})">🗑️ حذف التاسك</button>` : ''}
          <button class="btn" style="background:#0984e3" onclick="closeM1();openTaskChat(${t.id}, '${esc(t.title)}')">فتح في شاشة الشات الكبيرة 💬</button>
        </div>
        <hr style="border:0;border-top:1px solid var(--bd);margin:12px 0">
        <h2>💬 شات مخصص لهذا التاسك (${msgs.length})</h2>
        <div class="msgs" id="modalTaskMsgs" style="max-height:220px;margin:8px 0">
          ${msgs.length === 0 ? '<small>ابدأ النقاش حول هذا التاسك...</small>' : msgs.map(renderMsgBubble).join('')}
        </div>
        <form class="send" onsubmit="sendModalTaskMsg(event, ${t.id})">
          <input id="modalTaskInput" placeholder="اكتب رسالة لتيم التاسك..." required autocomplete="off">
          <button class="btn" type="submit">إرسال</button>
        </form>
      </div>
    </div>`;
  const box = $('modalTaskMsgs');
  if (box) box.scrollTop = box.scrollHeight;
}

function closeM1() { $('m1').innerHTML = ''; }

async function sendModalTaskMsg(e, taskId) {
  e.preventDefault();
  const inp = $('modalTaskInput');
  const content = inp.value.trim();
  if (!content || !S.stomp) return;
  S.stomp.send('/app/chat.send', {}, JSON.stringify({
    content,
    type: 'TASK',
    taskId
  }));
  inp.value = '';
  setTimeout(() => openTaskModal(taskId), 150);
}

async function joinTask(id, reopen = false) {
  try {
    await api(`/api/tasks/${id}/join`, { method: 'POST' });
    toast('انضممت للتاسك بنجاح');
    await loadState(true);
    if (reopen) openTaskModal(id);
  } catch (e) { toast(e.message); }
}

async function leaveTask(id) {
  await api(`/api/tasks/${id}/leave`, { method: 'POST' });
  toast('تم الخروج من التاسك');
  closeM1();
  await loadState(true);
}

async function completeTask(id) {
  try {
    await api(`/api/tasks/${id}/complete`, { method: 'POST' });
    toast('تم أرشفة التاسك كمكتمل');
    closeM1();
    await loadState(true);
  } catch (e) { toast(e.message); }
}

async function deleteTask(id) {
  try {
    await api(`/api/tasks/${id}`, { method: 'DELETE' });
    toast('تم حذف التاسك');
    closeM1();
    await loadState(true);
  } catch (e) { toast(e.message); }
}

function openNewTaskModal() {
  if (!isAdmin()) return;
  $('m1').innerHTML = `
    <div class="ov" onclick="if(event.target===this)closeM1()">
      <div class="md">
        <div class="top"><h2>➕ إضافة تاسك جديد</h2><button class="ghost sm" onclick="closeM1()">✕</button></div>
        <form onsubmit="submitNewTask(event)">
          <label class="mu">عنوان التاسك</label>
          <input id="tTitle" required placeholder="مثال: مراجعة دفعة جديدة">
          <label class="mu">شرح بسيط للتاسك</label>
          <textarea id="tDesc" rows="3" required placeholder="تفاصيل سريعة عن المطلوب"></textarea>
          <label class="mu">طريقة الدخول / اللينك</label>
          <input id="tAccess" required placeholder="رابط أو خطوات الوصول للتاسك">
          <label class="mu">أقصى عدد أعضاء للتاسك</label>
          <input id="tMax" type="number" value="5" min="1" max="50" required>
          <button class="btn big" type="submit">نشر التاسك</button>
        </form>
      </div>
    </div>`;
}

async function submitNewTask(e) {
  e.preventDefault();
  try {
    await api('/api/tasks', {
      method: 'POST',
      body: JSON.stringify({
        title: $('tTitle').value,
        description: $('tDesc').value,
        accessInstructions: $('tAccess').value,
        maxMembers: $('tMax').value
      })
    });
    closeM1();
    toast('تم نشر التاسك بنجاح');
    await loadState(true);
  } catch (err) { toast(err.message); }
}

// --- UNIFIED CHAT ---
function renderChatPage() {
  return `
    <div class="top">
      <div><h1>💬 مركز الشاتات</h1><small>شات عام للتيم، شات مخصص لكل تاسك، وشاتات خاصة</small></div>
    </div>
    <div class="chatw">
      <div class="chl">
        <small style="padding:4px 8px">القنوات العامة</small>
        <a class="${S.chatChannel.type === 'GENERAL' ? 'on' : ''}"
           onclick="switchChannel('GENERAL', null, '💬 شات التيم العام')">💬 شات التيم العام</a>

        <small style="padding:8px 8px 4px">شاتات التاسكات (${S.tasks.length})</small>
        ${S.tasks.map(t => `
          <a class="${S.chatChannel.type === 'TASK' && S.chatChannel.id === t.id ? 'on' : ''}"
             onclick="switchChannel('TASK', ${t.id}, '📌 تاسك: ${esc(t.title)}')">📌 ${esc(t.title)}</a>
        `).join('')}

        <small style="padding:8px 8px 4px">شات خاص (Direct)</small>
        ${S.users.filter(u => u.id !== S.me.id).map(u => `
          <a class="${S.chatChannel.type === 'PRIVATE' && S.chatChannel.id === u.id ? 'on' : ''}"
             onclick="switchChannel('PRIVATE', ${u.id}, '🔒 خاص مع: ${esc(u.displayName)}')">
             ${u.online ? '🟢' : '⚪'} ${esc(u.displayName)}
          </a>
        `).join('')}
      </div>

      <div class="cb">
        <div class="top" style="border-bottom:1px solid var(--bd);padding-bottom:8px">
          <b>${esc(S.chatChannel.title)}</b>
          <small>${S.messages.length} رسالة</small>
        </div>
        <div class="msgs">
          ${S.messages.length === 0 ? '<p class="mu" style="margin:auto">لا توجد رسائل هنا بعد — ابدأ المحادثة!</p>' : S.messages.map(renderMsgBubble).join('')}
        </div>
        <form class="send" onsubmit="sendMsg(event)">
          <input id="msgInput" placeholder="اكتب رسالتك هنا..." required autocomplete="off">
          <button class="btn" type="submit">إرسال</button>
        </form>
      </div>
    </div>
  `;
}

function renderMsgBubble(m) {
  const isMe = m.senderId === S.me.id;
  return `
    <div class="m ${isMe ? 'me' : ''}">
      <small>${esc(m.senderName)} • ${esc(m.formattedTime || '')}</small>
      <div>${esc(m.content)}</div>
    </div>`;
}

function openDirectChat(userId, displayName) {
  S.tab = 'chat';
  switchChannel('PRIVATE', userId, `🔒 خاص مع: ${displayName}`);
}

function openTaskChat(taskId, title) {
  S.tab = 'chat';
  switchChannel('TASK', taskId, `📌 تاسك: ${title}`);
}

// --- REMINDERS ---
function renderRemindersPage() {
  return `
    <div class="top">
      <div><h1>⏰ الديدلاين ومواعيد الميتينج</h1><small>تنبيهات التيم والمواعيد المهمة</small></div>
      ${isAdmin() ? `<button class="btn" onclick="openNewReminderModal()">+ إضافة موعد / ديدلاين</button>` : ''}
    </div>
    <div class="card">
      ${S.reminders.length === 0 ? '<p class="mu">لا توجد مواعيد حالياً</p>' : S.reminders.map(renderReminderRow).join('')}
    </div>
  `;
}

function renderReminderRow(r) {
  const isDeadline = r.type === 'DEADLINE';
  const color = r.urgent ? '#ef4444' : (isDeadline ? '#e17055' : '#6c5ce7');
  const dt = (r.dueDateTime || '').replace('T', ' ');
  return `
    <div class="row">
      <div class="ic">${isDeadline ? '🔥' : '📅'}</div>
      <div class="grow">
        <b>${esc(r.title)}</b>
        <div class="mu">${esc(dt)} ${r.meetingLinkOrNote ? ' • ' + esc(r.meetingLinkOrNote) : ''}</div>
      </div>
      <span class="chip" style="--c:${color}">${isDeadline ? 'Deadline' : 'Meeting'}</span>
      ${isAdmin() ? `<button class="ghost sm d" onclick="deleteReminder(${r.id})">حذف</button>` : ''}
    </div>`;
}

function openNewReminderModal() {
  if (!isAdmin()) return;
  $('m1').innerHTML = `
    <div class="ov" onclick="if(event.target===this)closeM1()">
      <div class="md">
        <div class="top"><h2>⏰ إضافة موعد / ديدلاين</h2><button class="ghost sm" onclick="closeM1()">✕</button></div>
        <form onsubmit="submitReminder(event)">
          <label class="mu">العنوان</label>
          <input id="rTitle" required placeholder="مثال: تسليم التاسكات النهائية">
          <label class="mu">النوع</label>
          <select id="rType">
            <option value="DEADLINE">Deadline (موعد تسليم)</option>
            <option value="MEETING">Meeting (اجتماع)</option>
          </select>
          <label class="mu">التاريخ والوقت</label>
          <input id="rDate" type="datetime-local" required>
          <label class="mu">رابط الميتينج أو ملاحظة</label>
          <input id="rNote" placeholder="رابط Google Meet أو ملاحظة">
          <button class="btn big" type="submit">حفظ الموعد</button>
        </form>
      </div>
    </div>`;
}

async function submitReminder(e) {
  e.preventDefault();
  try {
    await api('/api/reminders', {
      method: 'POST',
      body: JSON.stringify({
        title: $('rTitle').value,
        type: $('rType').value,
        dueDateTime: $('rDate').value,
        meetingLinkOrNote: $('rNote').value
      })
    });
    closeM1();
    toast('تم إضافة الموعد بنجاح');
    await loadState(true);
  } catch (err) { toast(err.message); }
}

async function deleteReminder(id) {
  try {
    await api(`/api/reminders/${id}`, { method: 'DELETE' });
    toast('تم حذف الموعد');
    await loadState(true);
  } catch (err) { toast(err.message); }
}

// --- ADMIN TEAM MANAGEMENT ---
function renderTeamAdminPage() {
  return `
    <div class="top">
      <div><h1>👥 إدارة أعضاء التيم</h1><small>إنشاء حسابات محمية بباسورد قوي (BCrypt) وإدارة الصلاحيات</small></div>
    </div>
    <div class="card" style="margin-bottom:14px">
      <h2>➕ إضافة عضو جديد</h2>
      <form onsubmit="submitNewUser(event)" style="display:flex;flex-direction:column;gap:8px">
        <div class="grid g3" style="margin:0">
          <input id="uUsername" placeholder="اليوزر نيم (إنجليزي بدون مسافات)" required>
          <input id="uDisplay" placeholder="الاسم الظاهر في الشات (اختياري)">
          <select id="uRole">
            <option value="MEMBER">Member</option>
            <option value="ADMIN">Admin</option>
          </select>
        </div>
        <div>
          <input id="uPassword" type="password" placeholder="باسورد قوي (8+ أحرف: حرف كبير + صغير + رقم + رمز خاص)" required oninput="checkPwStrength(this.value, 'newUserPwMeter')">
          <div id="newUserPwMeter"></div>
        </div>
        <button class="btn" type="submit" style="align-self:flex-start">إنشاء الحساب المشفر 🔒</button>
      </form>
    </div>

    <div class="card">
      <h2>قائمة الأعضاء (${S.users.length})</h2>
      ${S.users.map(u => `
        <div class="row">
          ${av(u, 36)}
          <div class="grow">
            <b>${esc(u.displayName)}</b> <small>(@${esc(u.username)})</small>
            <div class="mu">${u.active ? '✅ حساب مفعل' : '⛔ حساب موقوف'}</div>
          </div>
          <span class="chip" style="--c:${u.role === 'ADMIN' ? '#6c5ce7' : '#22c55e'}">${u.role}</span>
          <button class="ghost sm" onclick="openResetPwModal(${u.id}, '${esc(u.username)}')">تعيين باسورد</button>
          ${u.id !== S.me.id ? `
            <button class="ghost sm ${u.active ? 'd' : ''}" onclick="toggleUser(${u.id})">
              ${u.active ? 'إيقاف الحساب' : 'تفعيل الحساب'}
            </button>` : ''}
        </div>
      `).join('')}
    </div>
  `;
}

async function submitNewUser(e) {
  e.preventDefault();
  try {
    await api('/api/admin/users', {
      method: 'POST',
      body: JSON.stringify({
        username: $('uUsername').value,
        displayName: $('uDisplay').value,
        role: $('uRole').value,
        password: $('uPassword').value
      })
    });
    toast('تم إنشاء الحساب المشفر بنجاح 🔒');
    await loadState(true);
  } catch (err) { toast(err.message); }
}

function openResetPwModal(userId, username) {
  $('m1').innerHTML = `
    <div class="ov" onclick="if(event.target===this)closeM1()">
      <div class="md" style="max-width:420px">
        <div class="top"><h2>🔑 إعادة تعيين باسورد: ${esc(username)}</h2><button class="ghost sm" onclick="closeM1()">✕</button></div>
        <form onsubmit="submitResetPw(event, ${userId})">
          <label class="mu">الباسورد الجديد القوي</label>
          <input id="rstPw" type="password" required oninput="checkPwStrength(this.value, 'rstPwMeter')">
          <div id="rstPwMeter" style="margin-bottom:8px"></div>
          <button class="btn big" type="submit">حفظ الباسورد</button>
        </form>
      </div>
    </div>`;
}

async function submitResetPw(e, userId) {
  e.preventDefault();
  try {
    await api(`/api/admin/users/${userId}/reset-password`, {
      method: 'POST',
      body: JSON.stringify({ password: $('rstPw').value })
    });
    closeM1();
    toast('تم تحديث باسورد العضو بنجاح');
  } catch (err) { toast(err.message); }
}

async function toggleUser(id) {
  try {
    await api(`/api/admin/users/${id}/toggle`, { method: 'POST' });
    toast('تم تحديث حالة الحساب');
    await loadState(true);
  } catch (err) { toast(err.message); }
}

// Start
loadState(false);
