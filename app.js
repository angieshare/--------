/**
 * 錢跡 · 個人記帳工具 - 主程式 app.js
 * ─────────────────────────────────────────
 * 依賴：config.js、Chart.js、Google Identity Services
 */

/* ════════════════════════════════════════
   全域狀態
════════════════════════════════════════ */
let accessToken = null;
let allRecords  = [];   // { id, date, type, category, amount, description, payment }
let fieldData   = {};   // { types:[], categories:[], payments:[] }
let chartRefs   = {};   // Chart.js 實例暫存
let currentType = '支出';

/* ════════════════════════════════════════
   Google OAuth
════════════════════════════════════════ */
function handleLogin() {
  if (!CONFIG.CLIENT_ID || CONFIG.CLIENT_ID === 'YOUR_GOOGLE_OAUTH_CLIENT_ID_HERE') {
    showToast('⚠️ 請先在 config.js 填入 CLIENT_ID');
    return;
  }

  const client = google.accounts.oauth2.initTokenClient({
    client_id: CONFIG.CLIENT_ID,
    scope: CONFIG.SCOPES,
    callback: async (resp) => {
      if (resp.error) { showToast('登入失敗：' + resp.error); return; }
      accessToken = resp.access_token;
      await onLoginSuccess();
    },
  });
  client.requestAccessToken();
}

async function onLoginSuccess() {
  // 取得使用者資訊
  try {
    const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` }
    });
    const user = await res.json();
    document.getElementById('user-avatar').src = user.picture || '';
    document.getElementById('user-name').textContent = user.name || user.email || '';
  } catch(e) {}

  showScreen('app');
  showLoading(true);
  await loadFieldData();
  await loadRecords();
  showLoading(false);

  initMonthSelects();
  initForm();
  renderOverview();
  switchTab('overview');
}

function handleLogout() {
  accessToken = null;
  allRecords = [];
  fieldData = {};
  destroyAllCharts();
  showScreen('login');
}

/* ════════════════════════════════════════
   Google Sheets API
════════════════════════════════════════ */
async function sheetsGet(range) {
  const url = `${CONFIG.API_BASE}/${CONFIG.SPREADSHEET_ID}/values/${encodeURIComponent(range)}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` }
  });
  if (!res.ok) throw new Error(`Sheets API error: ${res.status}`);
  const data = await res.json();
  return data.values || [];
}

async function sheetsAppend(range, values) {
  const url = `${CONFIG.API_BASE}/${CONFIG.SPREADSHEET_ID}/values/${encodeURIComponent(range)}:append?valueInputOption=USER_ENTERED`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ values }),
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error?.message || `Sheets append error: ${res.status}`);
  }
  return await res.json();
}

/* ════════════════════════════════════════
   載入資料
════════════════════════════════════════ */
async function loadFieldData() {
  try {
    const rows = await sheetsGet(`${CONFIG.SHEET_FIELDS}!A2:C20`);
    const types      = ['支出', '收入'];
    const categories = [];
    const payments   = [];

    rows.forEach(row => {
      if (row[1] && !categories.includes(row[1])) categories.push(row[1]);
      if (row[2] && !payments.includes(row[2]))   payments.push(row[2]);
    });

    fieldData = { types, categories, payments };
  } catch (e) {
    showToast('載入欄位表失敗：' + e.message);
    // fallback 預設值
    fieldData = {
      types:      ['支出', '收入'],
      categories: ['餐飲食品','交通運輸','居家生活','休閒娛樂','學習成長','醫療保健','購物服飾','其他雜項'],
      payments:   ['現金 (Cash)','信用卡 (Credit Card)','簽帳金融卡 (Debit Card / ATM 轉帳)','電子支付 (LINE Pay, Apple Pay, 街口支付)','電子票證 (悠遊卡, 一卡通)'],
    };
  }
}

async function loadRecords() {
  try {
    const rows = await sheetsGet(`${CONFIG.SHEET_RECORDS}!A2:G1000`);
    allRecords = rows
      .filter(r => r.length >= 5 && r[0])
      .map(r => ({
        id:          r[0] || '',
        date:        r[1] || '',
        type:        r[2] || '',
        category:    r[3] || '',
        amount:      parseFloat(r[4]) || 0,
        description: r[5] || '',
        payment:     r[6] || '',
      }));
  } catch (e) {
    showToast('載入記帳紀錄失敗：' + e.message);
  }
}

/* ════════════════════════════════════════
   表單
════════════════════════════════════════ */
function initForm() {
  // 預設日期為今天
  const today = new Date().toISOString().split('T')[0];
  document.getElementById('f-date').value = today;

  populateSelect('f-category', fieldData.categories);
  populateSelect('f-payment',  fieldData.payments);
}

function populateSelect(id, options) {
  const sel = document.getElementById(id);
  sel.innerHTML = options.map(o => `<option value="${o}">${o}</option>`).join('');
}

function selectType(type) {
  currentType = type;
  document.querySelectorAll('.type-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.type === type);
  });
}

function resetForm() {
  const today = new Date().toISOString().split('T')[0];
  document.getElementById('f-date').value = today;
  document.getElementById('f-amount').value = '';
  document.getElementById('f-description').value = '';
  selectType('支出');
  hideMessage();
}

async function submitRecord() {
  const date        = document.getElementById('f-date').value;
  const type        = currentType;
  const category    = document.getElementById('f-category').value;
  const amount      = parseFloat(document.getElementById('f-amount').value);
  const description = document.getElementById('f-description').value.trim();
  const payment     = document.getElementById('f-payment').value;

  // 驗證
  if (!date)         { showFormMessage('請選擇日期', 'error'); return; }
  if (!amount || amount <= 0) { showFormMessage('請輸入有效金額', 'error'); return; }

  const btn = document.querySelector('.btn-primary');
  btn.disabled = true;
  document.getElementById('submit-text').textContent = '儲存中…';

  try {
    const id = Date.now().toString();
    const row = [[id, date, type, category, amount, description, payment]];
    await sheetsAppend(`${CONFIG.SHEET_RECORDS}!A:G`, row);

    // 本地也新增一筆
    allRecords.push({ id, date, type, category, amount, description, payment });
    allRecords.sort((a, b) => b.date.localeCompare(a.date));

    showFormMessage('✓ 已成功記錄到 Google 試算表！', 'success');
    showToast('記帳成功 ✓');
    resetForm();

    // 更新月份選單
    initMonthSelects();
  } catch (e) {
    showFormMessage('儲存失敗：' + e.message, 'error');
  } finally {
    btn.disabled = false;
    document.getElementById('submit-text').textContent = '記錄這筆帳';
  }
}

function showFormMessage(msg, type) {
  const el = document.getElementById('form-message');
  el.textContent = msg;
  el.className = `form-message ${type}`;
}
function hideMessage() {
  const el = document.getElementById('form-message');
  el.className = 'form-message hidden';
}

/* ════════════════════════════════════════
   月份選單
════════════════════════════════════════ */
function getAvailableMonths() {
  const months = new Set();
  allRecords.forEach(r => {
    if (r.date && r.date.length >= 7) months.add(r.date.substring(0, 7));
  });
  // 加入今天的月份
  months.add(new Date().toISOString().substring(0, 7));
  return Array.from(months).sort().reverse();
}

function initMonthSelects() {
  const months = getAvailableMonths();
  const makeOptions = () => months.map((m, i) =>
    `<option value="${m}"${i === 0 ? ' selected' : ''}>${m}</option>`
  ).join('');

  ['overview-month-select','category-month-select','records-month-select'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    const current = el.value;
    el.innerHTML = makeOptions();
    if (months.includes(current)) el.value = current;
  });

  // 更新 category filter
  const catFilter = document.getElementById('records-category-filter');
  if (catFilter) {
    catFilter.innerHTML = '<option value="">全部分類</option>' +
      fieldData.categories.map(c => `<option value="${c}">${c}</option>`).join('');
  }
}

function getSelectedMonth(selectId) {
  return document.getElementById(selectId)?.value || new Date().toISOString().substring(0, 7);
}

function filterByMonth(month) {
  return allRecords.filter(r => r.date && r.date.startsWith(month));
}

/* ════════════════════════════════════════
   Tab 切換
════════════════════════════════════════ */
function switchTab(name) {
  document.querySelectorAll('.nav-item').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
  document.querySelectorAll('.tab-content').forEach(s => s.classList.toggle('active', s.id === `tab-${name}`));

  switch (name) {
    case 'overview':  renderOverview();  break;
    case 'category':  renderCategory();  break;
    case 'monthly':   renderMonthly();   break;
    case 'records':   renderRecords();   break;
  }
}

/* ════════════════════════════════════════
   本月總覽
════════════════════════════════════════ */
function renderOverview() {
  const month   = getSelectedMonth('overview-month-select');
  const records = filterByMonth(month);

  const income  = records.filter(r => r.type === '收入').reduce((s, r) => s + r.amount, 0);
  const expense = records.filter(r => r.type === '支出').reduce((s, r) => s + r.amount, 0);
  const balance = income - expense;

  document.getElementById('stat-income').textContent  = formatMoney(income);
  document.getElementById('stat-expense').textContent = formatMoney(expense);
  document.getElementById('stat-balance').textContent = formatMoney(balance);
  document.getElementById('stat-income-count').textContent  = `${records.filter(r=>r.type==='收入').length} 筆`;
  document.getElementById('stat-expense-count').textContent = `${records.filter(r=>r.type==='支出').length} 筆`;

  const label = document.getElementById('overview-month-label');
  if (label) label.textContent = month + ' 資料概況';

  // Pie
  renderExpensePie('chart-overview-pie', records);
  // Bar trend (近 6 個月)
  renderMonthlyTrendChart('chart-overview-bar', 6);
}

/* ════════════════════════════════════════
   分類統計
════════════════════════════════════════ */
function renderCategory() {
  const month   = getSelectedMonth('category-month-select');
  const records = filterByMonth(month).filter(r => r.type === '支出');

  const catMap = {};
  records.forEach(r => {
    catMap[r.category] = (catMap[r.category] || 0) + r.amount;
  });
  const total = Object.values(catMap).reduce((s, v) => s + v, 0);
  const sorted = Object.entries(catMap).sort((a, b) => b[1] - a[1]);

  // Pie
  renderExpensePie('chart-category-pie', filterByMonth(month));

  // Horizontal bar
  destroyChart('chart-category-bar');
  const ctx = document.getElementById('chart-category-bar').getContext('2d');
  chartRefs['chart-category-bar'] = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: sorted.map(s => s[0]),
      datasets: [{
        data: sorted.map(s => s[1]),
        backgroundColor: CHART_COLORS.slice(0, sorted.length),
        borderRadius: 6,
        borderSkipped: false,
      }]
    },
    options: {
      indexAxis: 'y',
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        x: { ticks: { color: '#8b8fa8', callback: v => '$' + v.toLocaleString() }, grid: { color: 'rgba(255,255,255,0.04)' }, border: { color: 'transparent' } },
        y: { ticks: { color: '#8b8fa8' }, grid: { display: false }, border: { color: 'transparent' } },
      }
    }
  });

  // Table
  const tbody = document.getElementById('category-table-body');
  if (sorted.length === 0) {
    tbody.innerHTML = `<tr><td colspan="4" style="color:var(--text-muted);text-align:center;padding:24px">這個月沒有支出紀錄</td></tr>`;
  } else {
    tbody.innerHTML = sorted.map(([cat, amt]) => `
      <tr>
        <td>${cat}</td>
        <td>${records.filter(r=>r.category===cat).length} 筆</td>
        <td class="amount-expense">${formatMoney(amt)}</td>
        <td style="color:var(--text-muted)">${total > 0 ? ((amt/total)*100).toFixed(1) : 0}%</td>
      </tr>
    `).join('');
  }
}

/* ════════════════════════════════════════
   月度報表
════════════════════════════════════════ */
function renderMonthly() {
  renderMonthlyTrendChart('chart-monthly-trend', 12);

  const months = getAvailableMonths().slice().reverse(); // oldest first
  const tbody  = document.getElementById('monthly-table-body');

  if (months.length === 0) {
    tbody.innerHTML = `<tr><td colspan="4" style="color:var(--text-muted);text-align:center;padding:24px">尚無資料</td></tr>`;
    return;
  }

  tbody.innerHTML = months.slice().reverse().map(m => {
    const recs    = filterByMonth(m);
    const income  = recs.filter(r=>r.type==='收入').reduce((s,r)=>s+r.amount,0);
    const expense = recs.filter(r=>r.type==='支出').reduce((s,r)=>s+r.amount,0);
    const bal     = income - expense;
    return `
      <tr>
        <td>${m}</td>
        <td class="positive">${formatMoney(income)}</td>
        <td class="negative">${formatMoney(expense)}</td>
        <td class="${bal>=0?'positive':'negative'}">${formatMoney(bal)}</td>
      </tr>
    `;
  }).join('');
}

function renderMonthlyTrendChart(canvasId, monthsCount) {
  const allMonths = getAvailableMonths().slice().reverse(); // oldest first
  const months = allMonths.slice(-monthsCount);

  destroyChart(canvasId);
  const ctx = document.getElementById(canvasId).getContext('2d');
  chartRefs[canvasId] = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: months,
      datasets: [
        {
          label: '收入',
          data: months.map(m => filterByMonth(m).filter(r=>r.type==='收入').reduce((s,r)=>s+r.amount,0)),
          backgroundColor: 'rgba(74,222,128,0.7)',
          borderRadius: 6,
          borderSkipped: false,
        },
        {
          label: '支出',
          data: months.map(m => filterByMonth(m).filter(r=>r.type==='支出').reduce((s,r)=>s+r.amount,0)),
          backgroundColor: 'rgba(248,113,113,0.7)',
          borderRadius: 6,
          borderSkipped: false,
        },
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { labels: { color: '#8b8fa8', font: { family: "'Noto Sans TC'" } } },
      },
      scales: {
        x: { ticks: { color: '#8b8fa8' }, grid: { color: 'rgba(255,255,255,0.04)' }, border: { color: 'transparent' } },
        y: { ticks: { color: '#8b8fa8', callback: v => '$' + v.toLocaleString() }, grid: { color: 'rgba(255,255,255,0.04)' }, border: { color: 'transparent' } },
      }
    }
  });
}

/* ════════════════════════════════════════
   交易紀錄
════════════════════════════════════════ */
function renderRecords() {
  const month    = getSelectedMonth('records-month-select');
  const search   = document.getElementById('records-search')?.value.toLowerCase() || '';
  const typeF    = document.getElementById('records-type-filter')?.value || '';
  const categoryF = document.getElementById('records-category-filter')?.value || '';

  let records = filterByMonth(month);
  if (typeF)     records = records.filter(r => r.type === typeF);
  if (categoryF) records = records.filter(r => r.category === categoryF);
  if (search)    records = records.filter(r => r.description.toLowerCase().includes(search) || r.category.toLowerCase().includes(search));

  // Sort by date desc
  records = records.slice().sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));

  const tbody = document.getElementById('records-table-body');
  const empty = document.getElementById('records-empty');

  if (records.length === 0) {
    tbody.innerHTML = '';
    empty.classList.remove('hidden');
    return;
  }
  empty.classList.add('hidden');

  tbody.innerHTML = records.map(r => `
    <tr>
      <td style="color:var(--text-secondary)">${r.date}</td>
      <td><span class="badge badge-${r.type==='收入'?'income':'expense'}">${r.type}</span></td>
      <td>${r.category}</td>
      <td title="${r.description}">${r.description}</td>
      <td style="color:var(--text-muted);font-size:12px">${r.payment}</td>
      <td class="amount-${r.type==='收入'?'income':'expense'}">${r.type==='收入'?'+':'-'}${formatMoney(r.amount)}</td>
    </tr>
  `).join('');
}

/* ════════════════════════════════════════
   Chart helpers
════════════════════════════════════════ */
const CHART_COLORS = [
  '#c9a84c','#60a5fa','#4ade80','#f87171','#a78bfa',
  '#fb923c','#34d399','#f472b6','#38bdf8','#facc15',
];

function renderExpensePie(canvasId, records) {
  const expenses = records.filter(r => r.type === '支出');
  const catMap   = {};
  expenses.forEach(r => { catMap[r.category] = (catMap[r.category] || 0) + r.amount; });
  const entries  = Object.entries(catMap).sort((a, b) => b[1] - a[1]);

  destroyChart(canvasId);
  const ctx = document.getElementById(canvasId).getContext('2d');
  if (entries.length === 0) {
    chartRefs[canvasId] = new Chart(ctx, {
      type: 'doughnut',
      data: { labels: ['無資料'], datasets: [{ data: [1], backgroundColor: ['#252840'] }] },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } }
    });
    return;
  }

  chartRefs[canvasId] = new Chart(ctx, {
    type: 'doughnut',
    data: {
      labels: entries.map(e => e[0]),
      datasets: [{
        data: entries.map(e => e[1]),
        backgroundColor: CHART_COLORS.slice(0, entries.length),
        borderWidth: 2,
        borderColor: '#161820',
        hoverOffset: 8,
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: '60%',
      plugins: {
        legend: {
          position: 'bottom',
          labels: {
            color: '#8b8fa8',
            padding: 12,
            font: { size: 11, family: "'Noto Sans TC'" },
            usePointStyle: true,
            pointStyleWidth: 8,
          }
        },
        tooltip: {
          callbacks: {
            label: ctx => ` ${ctx.label}: ${formatMoney(ctx.raw)}`
          }
        }
      }
    }
  });
}

function destroyChart(id) {
  if (chartRefs[id]) { chartRefs[id].destroy(); delete chartRefs[id]; }
}
function destroyAllCharts() {
  Object.keys(chartRefs).forEach(destroyChart);
}

/* ════════════════════════════════════════
   UI 工具
════════════════════════════════════════ */
function showScreen(name) {
  document.getElementById('login-screen').classList.toggle('active', name === 'login');
  document.getElementById('app-screen').classList.toggle('active', name === 'app');
}

function showLoading(show) {
  document.getElementById('loading-overlay').classList.toggle('hidden', !show);
}

let toastTimer;
function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 3000);
}

function formatMoney(n) {
  if (n === undefined || n === null) return '$0';
  return '$' + Math.abs(n).toLocaleString('zh-TW');
}
