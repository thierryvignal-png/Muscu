// Espace « Atom » : revenus et coûts mensuels (résultat net), deals transaction, deals location, deals location à venir, next steps (grands projets).
// Chaque deal a une valeur en € ; sans valeur propre, il prend la commission par défaut.
import { esc, uid, read, write, num, fr, today, cashCard } from './util.js';

export const KEY = 'atom.data.v1';
// {feeTx, feeLoc, deals: [{id, kind: 'rev'|'cost'|'tx'|'loc'|'locSoon'|'proj', name, amount|null}]}
// rev / cost : lignes mensuelles, modifiables directement (enregistrées à la frappe)
// (ancienne commission unique « defaultFee » : reprise pour les deux au premier chargement)
const load = () => {
  const d = read(KEY, { deals: [] });
  if (d.feeTx === undefined) d.feeTx = d.defaultFee ?? null;
  if (d.feeLoc === undefined) d.feeLoc = d.defaultFee ?? null;
  return d;
};
// Commission par défaut selon la rubrique : transaction, ou location (en cours et à venir)
const feeFor = (d, kind) => (kind === 'tx' ? d.feeTx : d.feeLoc);
const TX_MONTHS = 6; // total transaction encaissable sur 6 mois
const save = (d) => write(KEY, d);

const PL = [
  { kind: 'rev', title: '💸 Revenus mensuels', placeholder: 'Nouveau revenu' },
  { kind: 'cost', title: '🧾 Coûts mensuels', placeholder: 'Nouveau coût' },
];
const LISTS = [
  { kind: 'tx', title: '🏠 Deals transaction', placeholder: 'Nouveau deal' },
  { kind: 'loc', title: '🔑 Deals location', placeholder: 'Nouveau deal' },
  { kind: 'locSoon', title: '⏳ Deals location à venir', placeholder: 'Nouveau deal' },
  { kind: 'proj', title: '🚀 Next steps', placeholder: 'Nouveau grand projet', hint: 'Les prochains grands projets à mettre en place' },
];

let editing = null;
let undo = null; // dernier deal supprimé d'un geste (pour « Annuler »)
let pasting = null; // liste en cours de collage

const hasValue = (kind) => kind !== 'proj';
const euros = (v) => `${fr(v, v % 1 ? 2 : 0)} €`;
// Valeur d'un deal : la sienne, sinon la commission par défaut
const valueOf = (d, def) => (d.amount != null ? d.amount : def);

function row(d, def) {
  if (editing === d.id) {
    return `
      <li class="deal-row">
        <form data-form="atomDeal" class="deal-form">
          <input type="hidden" name="id" value="${d.id}">
          <input type="hidden" name="kind" value="${d.kind}">
          <input name="name" required value="${esc(d.name)}" autocomplete="off">
          ${hasValue(d.kind) ? `<input name="amount" inputmode="decimal" value="${d.amount ?? ''}" placeholder="Valeur € (vide = défaut${def != null ? ` : ${euros(def)}` : ''})" autocomplete="off">` : ''}
          <div class="deal-form-actions">
            <button class="primary">OK</button>
            <button type="button" data-action="atom-cancel">Annuler</button>
            <button type="button" class="danger" data-action="atom-delete" data-id="${d.id}">Supprimer</button>
          </div>
        </form>
      </li>`;
  }
  return `
    <li class="deal-row ${d.mine ? 'mine' : ''}" data-action="atom-edit" data-id="${d.id}">
      <div><b>${esc(d.name)}</b>${d.next ? `<small>→ ${esc(d.next)}</small>` : ''}</div>
      ${hasValue(d.kind) ? (() => {
        const v = valueOf(d, def);
        return v == null ? '<span class="hint">– €</span>' : `<span class="deal-value ${d.amount == null ? 'is-default' : ''}">${euros(v)}</span>`;
      })() : ''}
      ${hasValue(d.kind) ? `<button class="icon-btn deal-mine ${d.mine ? 'on' : ''}" data-action="atom-mine" data-id="${d.id}" aria-label="${d.mine ? 'À moi' : 'Marquer comme à moi'}">${d.mine ? '★' : '☆'}</button>` : ''}
      <button class="icon-btn deal-del" data-action="atom-quick-del" data-id="${d.id}" aria-label="Supprimer">✕</button>
    </li>`;
}

function listCard(data, { kind, title, placeholder, hint }) {
  const { deals } = data;
  const list = deals.filter((d) => d.kind === kind);
  const def = feeFor(data, kind);
  const total = list.reduce((s, d) => s + (valueOf(d, def) || 0), 0);
  return `
    <section class="card">
      <h2>${title} <small class="hint">${list.length || ''}</small></h2>
      ${hint ? `<p class="hint">${hint}</p>` : ''}
      ${hasValue(kind) && list.length && !data.deals.some((d) => d.mine) ? '<p class="hint">Touche ☆ pour marquer tes deals : ce sont eux qui s\'affichent sur Ma journée.</p>' : ''}
      ${undo?.deal.kind === kind ? `<button class="chip deal-undo" data-action="atom-undo">↩︎ Remettre « ${esc(undo.deal.name)} »</button>` : ''}
      ${list.length ? `<ul class="deal-list">${list.map((d) => row(d, def)).join('')}</ul>` : ''}
      ${hasValue(kind) && list.some((d) => d.mine) ? (() => { const m = list.filter((d) => d.mine); return `<div class="deal-total mine"><span>★ À moi · ${m.length} deal${m.length > 1 ? 's' : ''}</span><b>${euros(m.reduce((s, d) => s + (valueOf(d, def) || 0), 0))}</b></div>`; })() : ''}
      ${hasValue(kind) && list.length ? `<div class="deal-total${list.some((d) => d.mine) ? ' sub' : ''}"><span>Total · ${list.length} deal${list.length > 1 ? 's' : ''}</span><b>${euros(total)}</b></div>${kind === 'tx' ? `<div class="deal-total sub"><span>÷ ${TX_MONTHS} · encaissable par mois</span><b>${euros(Math.round(total / TX_MONTHS))}</b></div>` : ''}` : ''}
      <form data-form="atomDeal" class="deal-add">
        <input type="hidden" name="kind" value="${kind}">
        <input name="name" required placeholder="${placeholder}" autocomplete="off">
        <button class="primary" aria-label="Ajouter">＋</button>
      </form>
      ${pasting === kind ? `
        <form data-form="atomPaste" class="deal-paste">
          <input type="hidden" name="kind" value="${kind}">
          <textarea name="list" rows="6" placeholder="Un élément par ligne"></textarea>
          <div class="deal-form-actions two">
            <button class="primary">Ajouter la liste</button>
            <button type="button" data-action="atom-paste" data-kind="">Annuler</button>
          </div>
        </form>`
      : `<button class="chip paste-btn" data-action="atom-paste" data-kind="${kind}">📋 Coller une liste</button>`}
    </section>`;
}

// Carte « Mes deals Atom » pour Ma journée : chaque liste avec ses deals, leur montant et le total
export function todayCard() {
  const data = load();
  const groups = LISTS.filter((l) => hasValue(l.kind)).map((l) => {
    const def = feeFor(data, l.kind);
    const list = data.deals.filter((d) => d.kind === l.kind && d.mine).map((d) => ({ name: d.name, v: valueOf(d, def) || 0 }));
    return { ...l, list, total: list.reduce((s, x) => s + x.v, 0) };
  }).filter((g) => g.list.length);
  const all = groups.reduce((s, g) => s + g.total, 0);
  const n = groups.reduce((s, g) => s + g.list.length, 0);
  return `
    <section class="card day-deals">
      <div class="j-head"><h2>⚛️ Mes deals Atom ★</h2><button class="chip" data-action="space" data-space="atom">Atom ›</button></div>
      ${n ? `
        <div class="dd-total"><b>${euros(all)}</b><span>${n} deal${n > 1 ? 's' : ''} en cours</span></div>
        ${groups.map((g) => `
          <div class="dd-group">
            <div class="dd-head"><span>${g.title}</span><b>${euros(g.total)}</b></div>
            <ul class="dd-list">${g.list.map((x) => `<li><span>${esc(x.name)}</span><b>${euros(x.v)}</b></li>`).join('')}</ul>
          </div>`).join('')}`
        : '<p class="hint">Aucun deal marqué à toi : dans Atom, touche ☆ à côté de tes deals.</p>'}
    </section>`;
}

// Revenus / coûts : chaque ligne est directement modifiable (nom et montant)
const plTotal = (deals, kind) => deals.filter((d) => d.kind === kind).reduce((s, d) => s + (d.amount || 0), 0);

function plCard(data, { kind, title, placeholder }) {
  const list = data.deals.filter((d) => d.kind === kind);
  return `
    <section class="card">
      <h2>${title}</h2>
      ${list.map((d) => `
        <div class="fin-row pl">
          <input data-atom-line="name" data-id="${d.id}" value="${esc(d.name)}" autocomplete="off">
          <input data-atom-line="amount" data-id="${d.id}" inputmode="decimal" value="${d.amount ?? ''}" placeholder="€" autocomplete="off">
          <button type="button" class="icon-btn" data-action="atom-delete" data-id="${d.id}" aria-label="Supprimer">✕</button>
        </div>`).join('')}
      ${list.length ? `<div class="deal-total"><span>Total / mois</span><b data-atom-total="${kind}">${euros(plTotal(data.deals, kind))}</b></div>` : ''}
      <form data-form="atomDeal" class="deal-add with-amount">
        <input type="hidden" name="kind" value="${kind}">
        <input name="name" required placeholder="${placeholder}" autocomplete="off">
        <input name="amount" inputmode="decimal" placeholder="€" autocomplete="off">
        <button class="primary" aria-label="Ajouter">＋</button>
      </form>
    </section>`;
}

const netOf = (deals) => plTotal(deals, 'rev') - plTotal(deals, 'cost');
const netCard = (deals) => {
  const n = netOf(deals);
  return `
    <section class="card fin-net">
      <span>📊 Résultat net mensuel</span><b data-atom-net class="${n >= 0 ? 'good' : 'warn'}">${euros(n)}</b>
    </section>`;
};

// Enregistrement à la frappe + totaux et résultat mis à jour sans recharger l'écran
if (typeof document !== 'undefined') {
  document.addEventListener('input', (e) => {
    const field = e.target.dataset?.atomLine;
    if (!field) return;
    const d = load();
    const line = d.deals.find((x) => x.id === e.target.dataset.id);
    if (!line) return;
    if (field === 'name') { if (e.target.value.trim()) line.name = e.target.value.trim(); }
    else line.amount = num(e.target.value);
    linesToSim(d); // le simulateur suit les chiffres réels
    save(d);
    refreshPL(d);
    refreshSim(d);
  });
}
// Totaux, résultat et montants des lignes mis à jour sur place (le champ en cours de saisie n'est pas touché)
function refreshPL(d) {
  for (const { kind } of PL) {
    const t = document.querySelector(`[data-atom-total="${kind}"]`);
    if (t) t.textContent = euros(plTotal(d.deals, kind));
  }
  const net = document.querySelector('[data-atom-net]');
  if (net) {
    const n = netOf(d.deals);
    net.textContent = euros(n);
    net.className = n >= 0 ? 'good' : 'warn';
  }
  for (const x of d.deals) {
    const el = document.querySelector(`input[data-atom-line="amount"][data-id="${x.id}"]`);
    if (el && el !== document.activeElement) el.value = x.amount == null ? '' : fr(Math.round(x.amount));
  }
}

// ---------- Simulateur Atom (écran d'arrivée) ----------
// Chaque mois : N studios vendus × (commission − CAC) + plus-value immo + cash-flow des baux − coûts fixes.
// Une part des studios est prise à bail par Atom : chaque bail ajoute un cash-flow net mensuel, cumulatif (les lots s'empilent).
// Synchronisé avec les chiffres réels plus bas : Spita = studios × commission, Atom Living = baux × cash-flow,
// MDB = plus-value, CAC = studios × CAC ; coûts fixes = autres coûts, dont « Run » est la variable d'ajustement.
const HORIZON = 24; // mois simulés
const SIM = [
  { k: 'deals', label: 'Studios vendus / mois', min: 0, max: 20, step: 0.1, fmt: (v) => fr(v, v % 1 ? 1 : 0) },
  { k: 'fee', label: 'Commission / studio', min: 0, max: 15000, step: 100, fmt: (v) => `${fr(v)} €` },
  { k: 'cac', label: 'CAC / studio', min: 0, max: 5000, step: 50, fmt: (v) => `${fr(v)} €`, hint: "Coût d'acquisition d'un client" },
  { k: 'pct', label: '% pris à bail', min: 0, max: 100, step: 1, fmt: (v) => `${fr(v)} %` },
  { k: 'cf', label: 'Cash-flow net / bail / mois', min: 0, max: 500, step: 5, fmt: (v) => `${fr(v)} €` },
  { k: 'pv', label: 'Plus-value immo / mois', min: 0, max: 20000, step: 250, fmt: (v) => `${fr(v)} €`, hint: 'Opérations achat-revente' },
  { k: 'fixed', label: 'Coûts fixes / mois', min: 0, max: 150000, step: 500, fmt: (v) => `${fr(v)} €`, hint: 'La différence va sur « Run »' },
  { k: 'stock', label: 'Baux en portefeuille', min: 0, max: 200, step: 1, fmt: (v) => fr(Math.round(v)) },
];
const plSum = (d, kind) => d.deals.filter((x) => x.kind === kind).reduce((s, x) => s + (x.amount || 0), 0);
const simDefaults = (d) => ({ deals: 3, fee: d.feeTx || 8900, cac: 1000, pct: 30, cf: 150, pv: 0, fixed: plSum(d, 'cost'), stock: 0 });
const simOf = (d) => ({ ...simDefaults(d), ...(d.sim || {}) });
// Lignes réelles reliées au simulateur
const RE = { tx: /spita/i, rent: /atom\s*living/i, pv: /\bmd[bm]\b|plus.?value/i, run: /\brun\b/i, cac: /\bcac\b/i };
const NAMES = { tx: 'Spita', rent: 'Atom Living', pv: 'MDB', run: 'Run', cac: 'CAC' };
const KIND = { tx: 'rev', rent: 'rev', pv: 'rev', run: 'cost', cac: 'cost' };
const findLine = (d, k) => d.deals.find((x) => x.kind === KIND[k] && RE[k].test(x.name));
function lineOf(d, k) {
  let l = findLine(d, k);
  if (!l) { l = { id: uid(), kind: KIND[k], name: NAMES[k], amount: 0 }; d.deals.push(l); }
  return l;
}
const isLinked = (x) => (x.kind === 'rev' ? RE.tx.test(x.name) || RE.rent.test(x.name) || RE.pv.test(x.name) : RE.cac.test(x.name));
const otherFixed = (d) => d.deals.filter((x) => x.kind === 'cost' && !RE.run.test(x.name) && !RE.cac.test(x.name)).reduce((s, x) => s + (x.amount || 0), 0);
const extraRev = (d) => d.deals.filter((x) => x.kind === 'rev' && !isLinked(x)).reduce((s, x) => s + (x.amount || 0), 0);
// Simulateur → lignes
function simToLines(d) {
  const s = simOf(d);
  lineOf(d, 'tx').amount = Math.round(s.deals * s.fee);
  lineOf(d, 'rent').amount = Math.round(s.stock * s.cf);
  lineOf(d, 'pv').amount = Math.round(s.pv);
  lineOf(d, 'cac').amount = Math.round(s.deals * s.cac);
  const others = otherFixed(d);
  lineOf(d, 'run').amount = Math.max(0, Math.round(s.fixed - others));
  d.sim = { ...s, fixed: others + lineOf(d, 'run').amount };
}
// Lignes → simulateur
function linesToSim(d) {
  const s = simOf(d);
  const amt = (k) => findLine(d, k)?.amount;
  if (amt('tx') != null && s.fee) s.deals = amt('tx') / s.fee;
  if (amt('rent') != null && s.cf) s.stock = amt('rent') / s.cf;
  if (amt('pv') != null) s.pv = amt('pv');
  if (amt('cac') != null && s.deals) s.cac = amt('cac') / s.deals;
  s.fixed = d.deals.filter((x) => x.kind === 'cost' && !RE.cac.test(x.name)).reduce((t, x) => t + (x.amount || 0), 0);
  d.sim = s;
}
function refreshSim(d) {
  const s = simOf(d);
  for (const x of SIM) {
    const val = document.querySelector(`[data-asim-val="${x.k}"]`);
    if (val) val.textContent = x.fmt(s[x.k]);
    const r = document.querySelector(`input[data-asim-k="${x.k}"]`);
    if (r && r !== document.activeElement) {
      if (s[x.k] > Number(r.max)) r.max = s[x.k];
      r.value = s[x.k];
      r.style.setProperty('--fill', `${(((s[x.k] - r.min) / (r.max - r.min || 1)) * 100).toFixed(1)}%`);
    }
  }
  const box = document.querySelector('[data-asim-result]');
  if (box) box.innerHTML = simResult(d, s);
}
export function simCalc(s, extra = 0) {
  const months = [];
  for (let m = 1; m <= HORIZON; m++) {
    // ce mois-ci : les baux en portefeuille ; les nouveaux baux s'ajoutent les mois suivants
    const leases = s.stock + s.deals * (s.pct / 100) * (m - 1);
    const tx = s.deals * (s.fee - s.cac);
    const rent = leases * s.cf;
    const res = tx + s.pv + rent + extra - s.fixed;
    months.push({ m, leases, tx, rent, res });
  }
  const be = months.find((x) => x.res >= 0);
  // Mois de rentabilité sans aucune vente (seulement les baux) : baux nécessaires pour couvrir les coûts fixes
  const leasesNeeded = s.cf ? Math.ceil(Math.max(0, s.fixed - s.pv - extra) / s.cf) : null;
  return { months, first: months[0], m12: months[11], m24: months[23], be: be ? be.m : null, leasesNeeded };
}
const fillStyle = (min, max, v) => `--fill:${(((v - min) / (max - min || 1)) * 100).toFixed(1)}%`;
const eur = (v) => `${v < 0 ? '−' : ''}${fr(Math.abs(Math.round(v)))} €`;
const cls = (v) => (v > 0 ? 'good' : v < 0 ? 'warn' : '');
function simChart(r) {
  const W = 340, H = 150, T = 14, B = 118, L = 4, R = 336;
  const vals = r.months.map((x) => x.res);
  const lo = Math.min(0, ...vals), hi = Math.max(0, ...vals) || 1;
  const y = (v) => T + ((hi - v) / (hi - lo || 1)) * (B - T);
  const bw = (R - L) / HORIZON;
  const bars = r.months.map((x, i) => `<rect x="${(L + i * bw + 1).toFixed(1)}" y="${Math.min(y(x.res), y(0)).toFixed(1)}" width="${(bw - 2).toFixed(1)}" height="${Math.max(1, Math.abs(y(x.res) - y(0))).toFixed(1)}" rx="2" class="${x.res >= 0 ? 'as-pos' : 'as-neg'}"/>`).join('');
  const lbl = [1, 6, 12, 18, 24].map((m) => `<text x="${(L + (m - 0.5) * bw).toFixed(1)}" y="${B + 14}" text-anchor="middle" class="as-t">M${m}</text>`).join('');
  const be = r.be ? `<line x1="${(L + (r.be - 1) * bw).toFixed(1)}" x2="${(L + (r.be - 1) * bw).toFixed(1)}" y1="${T - 8}" y2="${B}" class="as-be"/><text x="${(L + (r.be - 1) * bw + 3).toFixed(1)}" y="${T - 1}" class="as-t strong">rentable M${r.be}</text>` : '';
  return `<svg class="as-chart" viewBox="0 0 ${W} ${H}"><line x1="${L}" x2="${R}" y1="${y(0).toFixed(1)}" y2="${y(0).toFixed(1)}" class="as-zero"/>${bars}${be}${lbl}</svg>`;
}
function simResult(d, s) {
  const r = simCalc(s, extraRev(d));
  const cell = (label, v, c = '') => `<div><span>${label}</span><b class="${c}">${v}</b></div>`;
  return `
    <span class="sim-k">Résultat mensuel Atom · ce mois-ci</span>
    <b class="sim-big ${cls(r.first.res)}">${eur(r.first.res)}</b>
    <div class="sim-line"><span>Dans 12 mois</span><b class="${cls(r.m12.res)}">${eur(r.m12.res)} / mois</b></div>
    <div class="sim-line"><span>Dans 24 mois</span><b class="${cls(r.m24.res)}">${eur(r.m24.res)} / mois</b></div>
    <div class="sim-res"><span>Résultat cumulé sur 12 mois</span><b class="${cls(r.months.slice(0, 12).reduce((a, x) => a + x.res, 0))}">${eur(r.months.slice(0, 12).reduce((a, x) => a + x.res, 0))}</b></div>
    ${simChart(r)}
    <div class="sim-grid">
      ${cell('Commissions nettes / mois', eur(r.first.tx))}
      ${cell('Baux pris / mois', fr(s.deals * (s.pct / 100), 1))}
      ${cell('Baux à 12 mois', fr(r.m12.leases, 0))}
      ${cell('Cash-flow baux à 12 mois', `${eur(r.m12.rent)}`)}
      ${cell('Rentable au', r.be ? `mois ${r.be}` : 'pas sur 24 mois', r.be ? 'good' : 'warn')}
      ${cell('Baux pour couvrir les coûts', r.leasesNeeded == null ? '–' : fr(r.leasesNeeded))}
    </div>`;
}
function simView(d) {
  const s = simOf(d);
  return `
    <section class="card sim-card" data-asim-result>${simResult(d, s)}</section>
    <section class="card sim-sliders">
      ${SIM.map((x) => {
        const v = s[x.k];
        const lo = Math.min(x.min, v), hi = Math.max(x.max, v);
        return `
        <div class="tester-row sim-row">
          <span>${x.label}</span>
          <button class="tester-val" data-action="atom-sim-edit" data-k="${x.k}" data-asim-val="${x.k}">${x.fmt(v)}</button>
          <input type="range" data-asim-k="${x.k}" min="${lo}" max="${hi}" step="${x.step}" value="${v}" style="${fillStyle(lo, hi, v)}">
          ${x.hint ? `<small class="hint">${x.hint}</small>` : ''}
        </div>`;
      }).join('')}
      <p class="hint">Touche un chiffre pour taper la valeur exacte. Tout reste enregistré sur ce téléphone.</p>
      <p class="hint">Relié aux chiffres réels plus bas : Spita = studios × commission, Atom Living = baux × cash-flow, MDB = plus-value, CAC = studios × CAC, coûts fixes = BPI + Partners + Staff + Run.</p>
    </section>`;
}
if (typeof document !== 'undefined') {
  document.addEventListener('input', (e) => {
    const k = e.target.dataset?.asimK;
    if (!k) return;
    const d = load();
    d.sim = { ...simOf(d), [k]: Number(e.target.value) };
    simToLines(d);
    save(d);
    e.target.style.setProperty('--fill', `${(((e.target.value - e.target.min) / (e.target.max - e.target.min || 1)) * 100).toFixed(1)}%`);
    refreshSim(d);
    refreshPL(d);
  });
}

export function view() {
  const data = load();
  linesToSim(data);
  if (!data.syncV1) { simToLines(data); data.syncV1 = true; }
  save(data);
  return `
    <header class="page-head"><h1>Atom</h1></header>
    ${simView(data)}
    <h2 class="section-title">💼 Chiffres réels</h2>
    ${cashCard(data.cash, 'atomCash')}
    ${PL.map((l) => plCard(data, l)).join('')}
    ${netCard(data.deals)}
    <section class="card">
      <h2>💶 Commission par défaut</h2>
      <form data-form="atomDefault" class="form">
        <label class="field"><span>🏠 Transaction (€)</span><input name="feeTx" inputmode="decimal" placeholder="ex : 8 900" value="${data.feeTx ?? ''}" autocomplete="off"></label>
        <label class="field"><span>🔑 Location (€)</span><input name="feeLoc" inputmode="decimal" placeholder="ex : 1 500" value="${data.feeLoc ?? ''}" autocomplete="off"></label>
        <button class="primary full">Enregistrer</button>
      </form>
      <p class="hint">Appliquée à tous les deals sans valeur propre (affichée en gris). Touche un deal pour lui donner une autre valeur.</p>
    </section>
    ${LISTS.map((l) => listCard(data, l)).join('')}
  `;
}

export const forms = {
  atomCash(f) {
    const d = load();
    d.cash = { amount: num(f.cash), date: today() };
    save(d);
    return 'Trésorerie mise à jour';
  },
  atomDefault(f) {
    const d = load();
    d.feeTx = num(f.feeTx);
    d.feeLoc = num(f.feeLoc);
    save(d);
    return 'Commissions par défaut enregistrées';
  },
  // Une ligne = un élément (numéros « 1. », « 2) », puces « - » et doublons ignorés)
  atomPaste(f) {
    const d = load();
    const norm = (s) => s.trim().toLowerCase();
    const names = String(f.list || '').split('\n')
      .map((l) => l.replace(/^\s*(\d+[.)-]?|[-•*])\s*/, '').trim())
      .filter(Boolean);
    let n = 0;
    for (const name of names) {
      if (d.deals.some((x) => x.kind === f.kind && norm(x.name) === norm(name))) continue;
      d.deals.push({ id: uid(), kind: f.kind, name });
      n++;
    }
    pasting = null;
    save(d);
    return `${n} ajouté${n > 1 ? 's' : ''}`;
  },
  atomDeal(f) {
    const name = (f.name || '').trim();
    if (!name) return false;
    const d = load();
    if (f.id) {
      const patch = { name };
      if (hasValue(f.kind)) patch.amount = num(f.amount);
      Object.assign(d.deals.find((x) => x.id === f.id) || {}, patch);
    } else d.deals.push({ id: uid(), kind: f.kind, name, amount: num(f.amount) });
    editing = null;
    save(d);
    return f.id ? 'Modifié' : 'Ajouté';
  },
};

export const actions = {
  'atom-sim-edit'(el) {
    const x = SIM.find((y) => y.k === el.dataset.k);
    const d = load();
    const s = simOf(d);
    const v = num(prompt(x.label, String(s[x.k]).replace('.', ',')));
    if (v == null) return false;
    d.sim = { ...s, [x.k]: v };
    simToLines(d);
    save(d);
  },
  'atom-paste'(el) { pasting = el.dataset.kind || null; },
  'atom-edit'(el) { editing = el.dataset.id; },
  'atom-cancel'() { editing = null; },
  // Suppression en un geste (sans confirmation), annulable avec « Remettre »
  'atom-mine'(el) {
    const d = load();
    const x = d.deals.find((y) => y.id === el.dataset.id);
    if (!x) return false;
    x.mine = !x.mine;
    save(d);
  },
  'atom-quick-del'(el) {
    const d = load();
    const i = d.deals.findIndex((x) => x.id === el.dataset.id);
    if (i < 0) return false;
    undo = { deal: d.deals[i], i };
    d.deals.splice(i, 1);
    editing = null;
    save(d);
  },
  'atom-undo'() {
    if (!undo) return false;
    const d = load();
    d.deals.splice(Math.min(undo.i, d.deals.length), 0, undo.deal);
    undo = null;
    save(d);
  },
  'atom-delete'(el) {
    if (!confirm('Supprimer cette ligne ?')) return false;
    const d = load();
    d.deals = d.deals.filter((x) => x.id !== el.dataset.id);
    editing = null;
    save(d);
  },
};
