/**
 * MULMUL CONTROL ROOM — Frontend
 * Replace API_URL with your Apps Script Web App deployment URL.
 */

const CONFIG = {
  API_URL: 'https://script.google.com/macros/s/AKfycby2PugufjkBfd18ekYmyCzbaEwd9hxjvl3Hkk2o9UhSxN4GiQSFc3zVWl3Yxo7s4dmQ/exec',
  CACHE_TTL_MS: 60_000,    // 1 min client cache
  CURRENCY: '₹'
};

const cache = new Map();

// ============================================================================
//  FORMATTERS
// ============================================================================
const fmt = {
  inr: n => CONFIG.CURRENCY + new Intl.NumberFormat('en-IN').format(Math.round(n)),
  cr:  n => CONFIG.CURRENCY + (n / 1e7).toFixed(2) + ' Cr',
  lakh: n => CONFIG.CURRENCY + (n / 1e5).toFixed(2) + ' L',
  smartMoney: n => n >= 1e7 ? fmt.cr(n) : n >= 1e5 ? fmt.lakh(n) : fmt.inr(n),
  n: n => new Intl.NumberFormat('en-IN').format(Math.round(n)),
  pct: n => (n >= 0 ? '+' : '') + n.toFixed(1) + '%',
  date: s => new Date(s).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })
};

const stars = r => '★'.repeat(Math.round(r)) + '☆'.repeat(5 - Math.round(r));

// ============================================================================
//  STATE
// ============================================================================
let state = { view: 'overview', from: '', to: '', chart: null };

function getRange() {
  return { from: document.getElementById('from').value, to: document.getElementById('to').value };
}

function setDefaultDates() {
  const now = new Date();
  const first = new Date(now.getFullYear(), now.getMonth(), 1);
  document.getElementById('from').value = first.toISOString().slice(0, 10);
  document.getElementById('to').value = now.toISOString().slice(0, 10);
}

// ============================================================================
//  API
// ============================================================================
async function api(view, from, to) {
  const key = `${view}|${from}|${to}`;
  const cached = cache.get(key);
  if (cached && Date.now() - cached.ts < CONFIG.CACHE_TTL_MS) return cached.data;

  const url = `${CONFIG.API_URL}?view=${view}&from=${from}&to=${to}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const data = await res.json();
  if (data.error) throw new Error(data.error);
  cache.set(key, { ts: Date.now(), data });
  return data;
}

// ============================================================================
//  LOAD
// ============================================================================
async function load(view) {
  state.view = view;
  document.querySelectorAll('#tabs button').forEach(b =>
    b.classList.toggle('active', b.dataset.view === view));

  if (state.chart) { state.chart.destroy(); state.chart = null; }

  document.getElementById('content').innerHTML =
    '<div class="loading"><div class="spinner"></div><div>Loading…</div></div>';

  const { from, to } = getRange();
  state.from = from; state.to = to;

  try {
    const data = await api(view, from, to);
    render[view](data);
    loadSyncStatus();
  } catch (err) {
    document.getElementById('content').innerHTML =
      `<div class="error"><strong>Connection error</strong><br>${err.message}<br><br>` +
      `Check: (1) API_URL in app.js, (2) Apps Script deployment "Who has access: Anyone", ` +
      `(3) Script Properties are set.</div>`;
  }
}

async function loadSyncStatus() {
  try {
    const { from, to } = getRange();
    const data = await api('sync_status', from, to);
    const sources = data.sources || {};
    const html = Object.entries(sources).map(([k, v]) => {
      const cls = v.healthy ? 'ok' : (v.ageMinutes < 1440 ? 'stale' : 'error');
      const label = k.replace(/_/g, ' ');
      const age = v.ageMinutes < 60 ? `${v.ageMinutes}m` : `${Math.floor(v.ageMinutes/60)}h`;
      return `<span class="sync-pill ${cls}">● ${label} · ${age}</span>`;
    }).join('');
    document.getElementById('sync-status').innerHTML = html;
  } catch (e) { /* silent */ }
}

// ============================================================================
//  RENDERERS
// ============================================================================
const render = {};

render.overview = function(d) {
  const pctTarget = Math.round(d.pctOfTarget || 0);
  const pctGoal = Math.round(d.pctOfGoal || 0);

  document.getElementById('content').innerHTML = `
    <div class="kpi-hero">
      <div class="kpi-label">MTD · Target ${fmt.cr(d.targetMTD)} · Goal ${fmt.cr(d.goalMTD)}</div>
      <div class="kpi-value">${fmt.smartMoney(d.mtdRevenue)}</div>
      <div class="kpi-bar"><div style="width:${Math.min(pctTarget, 100)}%"></div></div>
      <div class="kpi-pct"><span>${pctTarget}% of target</span><span>${pctGoal}% of goal</span></div>
    </div>

    <div class="grid-2">
      <div class="card">
        <div class="card-label">Orders</div>
        <div class="card-value">${fmt.n(d.mtdOrders)}</div>
      </div>
      <div class="card">
        <div class="card-label">AOV</div>
        <div class="card-value">${fmt.inr(d.aov)}</div>
      </div>
      <div class="card">
        <div class="card-label">Crash-free</div>
        <div class="card-value">${d.crashFree.toFixed(2)}%</div>
      </div>
      <div class="card">
        <div class="card-label">Rating</div>
        <div class="card-value">${d.rating ? d.rating.toFixed(2) : '—'}</div>
      </div>
    </div>

    <div class="card">
      <div class="card-label">Revenue trend · 30 days</div>
      <div class="chart-wrap"><canvas id="trend-chart" aria-label="Daily revenue last 30 days"></canvas></div>
    </div>

    <div class="card">
      <div class="card-label">In-app funnel · period</div>
      ${funnelRow('App opened',     d.funnel.opened,    100,                   '#d4a574')}
      ${funnelRow('Product viewed', d.funnel.viewed,    d.funnel.viewedPct,    '#60a5fa')}
      ${funnelRow('Size selected',  d.funnel.sized,     d.funnel.sizedPct,     d.funnel.sizedPct < 35 ? '#f87171' : '#3b82f6')}
      ${funnelRow('Added to cart',  d.funnel.atc,       d.funnel.atcPct,       '#2563eb')}
      ${funnelRow('Checkout',       d.funnel.checkout,  d.funnel.checkoutPct,  '#1d4ed8')}
      ${funnelRow('Purchased',      d.funnel.purchased, d.funnel.purchasedPct, '#1e3a8a')}
    </div>
  `;

  // Trend chart
  if (d.trend && d.trend.length) {
    const ctx = document.getElementById('trend-chart');
    state.chart = new Chart(ctx, {
      type: 'line',
      data: {
        labels: d.trend.map(t => t.date.slice(5)),
        datasets: [{
          data: d.trend.map(t => t.value),
          borderColor: '#d4a574',
          backgroundColor: 'rgba(212, 165, 116, 0.08)',
          borderWidth: 2,
          tension: 0.35,
          fill: true,
          pointRadius: 0,
          pointHoverRadius: 4
        }]
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          y: { ticks: { color: '#6b7280', font: { size: 10 }, callback: v => '₹' + (v/1e5).toFixed(1) + 'L' }, grid: { color: 'rgba(255,255,255,0.04)' } },
          x: { ticks: { color: '#6b7280', font: { size: 10 }, maxTicksLimit: 8 }, grid: { display: false } }
        }
      }
    });
  }
};

render.funnels = function(d) {
  if (!d.platforms || !d.platforms.length) {
    document.getElementById('content').innerHTML = '<div class="alert info">No funnel data yet. Run syncFirebaseFunnels() in Apps Script.</div>';
    return;
  }

  const html = d.platforms.map(p => `
    <div class="card">
      <div class="card-label">${p.platform.toUpperCase()} · ${fmt.n(p.opened)} sessions</div>
      ${funnelRow('App opened',     p.opened,    100,             '#d4a574')}
      ${funnelRow('Product viewed', p.viewed,    p.viewedPct,     '#60a5fa')}
      ${funnelRow('Size selected',  p.sized,     p.sizedPct,      p.sizedPct < 35 ? '#f87171' : '#3b82f6')}
      ${funnelRow('Added to cart',  p.atc,       p.atcPct,        '#2563eb')}
      ${funnelRow('Checkout',       p.checkout,  p.checkoutPct,   '#1d4ed8')}
      ${funnelRow('Purchased',      p.purchased, p.purchasedPct,  '#1e3a8a')}
      ${p.sizeDropoff > 50 ? `<div class="alert danger"><strong>Size-select drop: ${p.sizeDropoff}%</strong> — check if size filter is working on ${p.platform.toUpperCase()}</div>` : ''}
    </div>
  `).join('');

  document.getElementById('content').innerHTML = html;
};

render.retention = function(d) {
  if (!d.cohorts || !d.cohorts.length) {
    document.getElementById('content').innerHTML = '<div class="alert info">No retention data yet. Run syncFirebaseRetention() in Apps Script.</div>';
    return;
  }

  const shade = pct => {
    if (pct >= 50) return { bg: '#1e3a8a', col: '#fff' };
    if (pct >= 35) return { bg: '#2563eb', col: '#fff' };
    if (pct >= 22) return { bg: '#60a5fa', col: '#000' };
    if (pct >= 12) return { bg: '#93c5fd', col: '#000' };
    if (pct > 0)   return { bg: '#dbeafe', col: '#000' };
    return { bg: 'transparent', col: '#6b7280' };
  };

  const rows = d.cohorts.map(c => {
    const cells = c.retention.slice(0, 9).map((r, i) => {
      if (i === 0) return `<td class="base">${fmt.n(r.users)}</td>`;
      const s = shade(r.pct);
      return r.users ? `<td style="background:${s.bg};color:${s.col}">${r.pct.toFixed(0)}%</td>` : '<td></td>';
    }).join('');
    return `<tr><td>${c.cohort}</td>${cells}</tr>`;
  }).join('');

  document.getElementById('content').innerHTML = `
    <div class="card">
      <div class="card-label">Cohort retention · by install week</div>
      <table class="cohort-table" style="margin-top:10px">
        <thead>
          <tr>
            <th>Cohort</th>
            <th>W0</th><th>W1</th><th>W2</th><th>W3</th><th>W4</th><th>W5</th><th>W6</th><th>W7</th><th>W8</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
    <div class="alert info">Darker = higher retention. Festive cohorts (Oct, Nov) typically hold significantly better than summer.</div>
  `;
};

render.platforms = function(d) {
  if (!d.platforms || !d.platforms.length) {
    document.getElementById('content').innerHTML = '<div class="alert info">No platform metrics yet. Run syncPlayMetrics() and syncAppStoreMetrics() in Apps Script.</div>';
    return;
  }

  const html = d.platforms.map(p => `
    <div class="card">
      <div class="card-label">
        <span class="platform-tag ${p.platform}">${p.platform.toUpperCase()}</span>
      </div>
      <div class="grid-2" style="margin-top:10px">
        <div><div class="card-label">Installs</div><div class="card-value">${fmt.n(p.installs)}</div></div>
        <div><div class="card-label">Uninstalls</div><div class="card-value">${fmt.n(p.uninstalls)}</div></div>
        <div><div class="card-label">Net retention</div><div class="card-value">${p.retention.toFixed(1)}%</div></div>
        <div><div class="card-label">Rating</div><div class="card-value">${p.rating ? p.rating.toFixed(2) : '—'} <span style="font-size:11px;color:var(--muted)">(${p.ratingCount})</span></div></div>
        <div><div class="card-label">Crashes</div><div class="card-value">${fmt.n(p.crashes)}</div></div>
        <div><div class="card-label">Crash-free</div><div class="card-value">${p.crashFree.toFixed(2)}%</div></div>
      </div>
    </div>
  `).join('');

  document.getElementById('content').innerHTML = html;
};

render.reviews = function(d) {
  const dist = d.breakdown || { five:0, four:0, three:0, two:0, one:0 };
  const total = d.total || 0;
  const bar = (count, color) => `<div style="background:${color};height:6px;width:${total ? (count/total*100) : 0}%;border-radius:3px"></div>`;

  document.getElementById('content').innerHTML = `
    <div class="kpi-hero" style="text-align:center">
      <div class="kpi-label">Average rating · period</div>
      <div class="kpi-value">${d.avgRating ? d.avgRating.toFixed(2) : '—'}</div>
      <div style="color:var(--accent);font-size:20px;letter-spacing:4px">${stars(d.avgRating || 0)}</div>
      <div class="kpi-pct"><span>${fmt.n(d.total)} reviews</span></div>
    </div>

    <div class="card">
      <div class="card-label">Distribution</div>
      <div style="display:grid;grid-template-columns:30px 1fr 50px;gap:8px;align-items:center;margin-top:10px;font-size:12px">
        <span>5★</span>${bar(dist.five,  '#4ade80')}<span style="text-align:right;color:var(--muted)">${dist.five}</span>
        <span>4★</span>${bar(dist.four,  '#84cc16')}<span style="text-align:right;color:var(--muted)">${dist.four}</span>
        <span>3★</span>${bar(dist.three, '#fbbf24')}<span style="text-align:right;color:var(--muted)">${dist.three}</span>
        <span>2★</span>${bar(dist.two,   '#fb923c')}<span style="text-align:right;color:var(--muted)">${dist.two}</span>
        <span>1★</span>${bar(dist.one,   '#f87171')}<span style="text-align:right;color:var(--muted)">${dist.one}</span>
      </div>
    </div>

    ${d.flagged && d.flagged.length ? `
      <div class="section-title">⚠ Flagged · low rating mentioning size/filter/checkout/crash</div>
      ${d.flagged.map(reviewCard).join('')}
    ` : ''}

    <div class="section-title">Recent</div>
    ${(d.recent || []).map(reviewCard).join('')}
  `;
};

render.app_health = function(d) {
  const daily = d.daily || [];
  if (!daily.length) {
    document.getElementById('content').innerHTML = '<div class="alert info">No app health data yet.</div>';
    return;
  }

  document.getElementById('content').innerHTML = `
    <div class="card">
      <div class="card-label">Crash-free sessions · daily</div>
      <div class="chart-wrap"><canvas id="health-chart" aria-label="Crash-free sessions trend"></canvas></div>
    </div>
    <div class="card">
      <div class="card-label">Recent days</div>
      <table class="data-table">
        <thead><tr><th>Date</th><th>iOS crash-free</th><th>Android crash-free</th></tr></thead>
        <tbody>
          ${daily.slice(-10).reverse().map(r => `
            <tr>
              <td>${fmt.date(r.date)}</td>
              <td style="color:${r.ios && r.ios.crashFree < 99 ? 'var(--danger)' : 'var(--text)'}">${r.ios ? r.ios.crashFree.toFixed(2) + '%' : '—'}</td>
              <td style="color:${r.android && r.android.crashFree < 99 ? 'var(--danger)' : 'var(--text)'}">${r.android ? r.android.crashFree.toFixed(2) + '%' : '—'}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;

  const ctx = document.getElementById('health-chart');
  state.chart = new Chart(ctx, {
    type: 'line',
    data: {
      labels: daily.map(d => d.date.slice(5)),
      datasets: [
        { label: 'iOS', data: daily.map(d => d.ios ? d.ios.crashFree : null), borderColor: '#60a5fa', backgroundColor: 'transparent', borderWidth: 2, tension: 0.3, pointRadius: 0 },
        { label: 'Android', data: daily.map(d => d.android ? d.android.crashFree : null), borderColor: '#4ade80', backgroundColor: 'transparent', borderWidth: 2, tension: 0.3, pointRadius: 0 }
      ]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { labels: { color: '#9ca3af', font: { size: 11 } } } },
      scales: {
        y: { min: 98, max: 100, ticks: { color: '#6b7280', font: { size: 10 }, callback: v => v + '%' }, grid: { color: 'rgba(255,255,255,0.04)' } },
        x: { ticks: { color: '#6b7280', font: { size: 10 } }, grid: { display: false } }
      }
    }
  });
};

render.compare = function(d) {
  const c = d.current, p = d.previous, deltas = d.deltas;
  const arrow = n => n > 0 ? '↑' : n < 0 ? '↓' : '–';
  const cls = n => n > 0 ? 'up' : n < 0 ? 'down' : 'flat';

  document.getElementById('content').innerHTML = `
    <div class="card">
      <div class="card-label">Period over period</div>
      <table class="data-table" style="margin-top:10px">
        <thead><tr><th>Metric</th><th>Current</th><th>Previous</th><th>Δ</th></tr></thead>
        <tbody>
          <tr><td>Revenue</td><td>${fmt.smartMoney(c.mtdRevenue)}</td><td>${fmt.smartMoney(p.mtdRevenue)}</td><td class="card-delta ${cls(deltas.revenue)}">${arrow(deltas.revenue)} ${fmt.pct(deltas.revenue)}</td></tr>
          <tr><td>Orders</td><td>${fmt.n(c.mtdOrders)}</td><td>${fmt.n(p.mtdOrders)}</td><td class="card-delta ${cls(deltas.orders)}">${arrow(deltas.orders)} ${fmt.pct(deltas.orders)}</td></tr>
          <tr><td>AOV</td><td>${fmt.inr(c.aov)}</td><td>${fmt.inr(p.aov)}</td><td class="card-delta ${cls(deltas.aov)}">${arrow(deltas.aov)} ${fmt.pct(deltas.aov)}</td></tr>
          <tr><td>Purchases (app)</td><td>${fmt.n(c.funnel.purchased)}</td><td>${fmt.n(p.funnel.purchased)}</td><td class="card-delta ${cls(deltas.purchased)}">${arrow(deltas.purchased)} ${fmt.pct(deltas.purchased)}</td></tr>
        </tbody>
      </table>
    </div>
  `;
};

// ============================================================================
//  PARTIALS
// ============================================================================
function funnelRow(label, count, pct, color) {
  return `
    <div class="funnel-row">
      <div class="funnel-label">${label}</div>
      <div class="funnel-bar"><div style="width:${Math.min(pct, 100)}%;background:${color}"></div></div>
      <div class="funnel-num">${fmt.n(count)} <span class="pct">${pct.toFixed(1)}%</span></div>
    </div>
  `;
}

function reviewCard(r) {
  const text = r.text || r.body || '';
  return `
    <div class="review-card">
      <div class="review-head">
        <span><span class="platform-tag ${r.platform}">${(r.platform || '').toUpperCase()}</span> ${fmt.date(r.date)}</span>
        <span class="review-stars">${stars(r.rating)}</span>
      </div>
      ${r.title ? `<div class="review-title">${escapeHtml(r.title)}</div>` : ''}
      <div class="review-text">${escapeHtml(text)}</div>
    </div>
  `;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

// ============================================================================
//  WIRE UP
// ============================================================================
document.querySelectorAll('#tabs button').forEach(b =>
  b.addEventListener('click', () => load(b.dataset.view)));

document.getElementById('refresh').addEventListener('click', () => {
  cache.clear();
  load(state.view);
});

['from', 'to'].forEach(id =>
  document.getElementById(id).addEventListener('change', () => {
    cache.clear();
    load(state.view);
  }));

document.getElementById('theme-toggle').addEventListener('click', () => {
  document.body.classList.toggle('light');
  const isLight = document.body.classList.contains('light');
  document.querySelector('meta[name="theme-color"]').setAttribute('content', isLight ? '#faf8f5' : '#080b0f');
  localStorage.setItem('theme', isLight ? 'light' : 'dark');
});

if (localStorage.getItem('theme') === 'light') document.body.classList.add('light');

// Install prompt for iOS
if (/iPhone|iPad/.test(navigator.userAgent) && !window.matchMedia('(display-mode: standalone)').matches) {
  setTimeout(() => {
    document.getElementById('install-prompt').hidden = false;
  }, 3000);
  document.getElementById('install-dismiss').addEventListener('click', () => {
    document.getElementById('install-prompt').hidden = true;
  });
}

// Auto-refresh overview every 60s
setInterval(() => {
  if (state.view === 'overview' && !document.hidden) {
    cache.clear();
    load('overview');
  }
}, 60_000);

// Bootstrap
setDefaultDates();
load('overview');
