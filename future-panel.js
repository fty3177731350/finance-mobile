import { chartElement, h } from './charts.js';
import { cityTiers, fixedChoices, projectFuture, reverseSolve, scenarioFields, stressTest, templateScenario } from './future-engine.js';
import { archiveView, calendarView, futureHeader, futureTabs, goalsView, insightsView, periodReviewView, radarView,
  scenarioResults, scenarioView, sliderText, solverResult, stressResults, stressView } from './future-views.js';

export function createFutureState() {
  return { tab: 'liquidity', date: null, years: 1, duration: 6, scenario: {}, template: null, solved: null,
    solveKind: 'rent', label: null, shocks: { pauseMonths: 3, investmentLossBps: 5000, foreignLossBps: 5000, cryptoLossBps: 5000 } };
}

export function releaseFutureState(state) {
  if (!state) return;
  // These are private copies, never references into the decrypted snapshot.
  for (const object of [state.scenario?.purchase, state.scenario, state.solved?.scenario?.purchase,
    state.solved?.scenario, state.solved, state.shocks, state.decisionDraft]) {
    if (object) for (const key of Object.keys(object)) delete object[key];
  }
  for (const key of Object.keys(state)) delete state[key];
}

export function jumpDate(summary, key) {
  if (key === 'default') return summary.firstDefault?.date;
  if (key === 'risk') return summary.firstRiskDate ?? summary.lowestDate;
  return key === 'budget' ? summary.start : summary.lowestDate;
}

const fail = message => { throw new Error(message); };
function cents(text) {
  const match = /^(\d{1,11})(?:\.(\d{1,2}))?$/u.exec(String(text).trim());
  if (!match) fail('请填写非负金额，最多两位小数。');
  return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
}
const field = (host, name) => host.querySelector('[name="' + name + '"]');
const val = (host, name) => field(host, name)?.value ?? '';
const flag = (host, name) => Boolean(field(host, name)?.checked);
const value = (host, name) => Number(val(host, name));
const optional = text => text.trim() === '' ? null : cents(text);
function put(host, tree) {
  for (const item of host.querySelectorAll('input')) {
    item.value = '';
    item.checked = false;
    item.removeAttribute('value');
    item.removeAttribute('checked');
  }
  for (const item of host.querySelectorAll('output')) item.textContent = '';
  for (const item of host.querySelectorAll('select')) item.replaceChildren();
  host.replaceChildren(...(tree ? [chartElement(tree)] : []));
}
const solveNames = { rent: '最高新增月租', purchase: '最早安全购买日', income: '最低月收入' };

function solverInput(form, kind) {
  const buffer = val(form, 'reserve');
  const byMonth = val(form, 'reserveType') === 'months';
  if (byMonth && !/^\d+$/u.test(buffer)) fail('请填写整数月数。');
  return { kind, account: val(form, 'account'), day: value(form, 'day'),
    ...(kind === 'rent' && { replaceFixedId: value(form, 'replaceFixedId') || null }),
    ...(byMonth ? { emergencyMonths: Number(buffer) } : { emergencyCents: cents(buffer) }),
    ...(kind === 'purchase' && { amountCents: cents(val(form, 'purchase')), formsAsset: flag(form, 'formsAsset') }),
    ...(kind === 'income' && { targetCents: cents(val(form, 'target')), targetDate: val(form, 'date'), metric: val(form, 'metric') }) };
}

function scenarioInput(host, changed, state) {
  const next = { ...state.scenario };
  if (changed === 'incomeCents') field(host, 'exactIncome').value = (value(host, 'incomeCents') / 100).toFixed(2);
  if (changed === 'purchaseCents') field(host, 'exactPurchase').value = (value(host, 'purchaseCents') / 100).toFixed(2);
  for (const [key, name] of [['incomeCents', 'exactIncome'], ['purchaseCents', 'exactPurchase']]) {
    const amount = optional(val(host, name));
    if (key === 'incomeCents') next.incomeCents = amount;
    else if (amount) next.purchase = { account: val(host, 'account'), amountCents: amount,
      formsAsset: flag(host, 'formsAsset'), date: val(host, 'purchaseDate') };
    else delete next.purchase;
    if (changed === name && amount != null) {
      const slider = field(host, key);
      if (Number(slider.max ?? slider.getAttribute('max')) < amount) slider.max = String(amount);
      slider.value = String(amount);
      host.querySelector('[data-value-for="' + key + '"]').textContent = sliderText(key, amount);
    }
  }
  for (const key of ['annualBps', 'cutBps', 'delayDays', 'pauseMonths', 'fixedDay', 'payDay']) next[key] = value(host, key);
  next.account = val(host, 'fixedAccount');
  next.replaceFixedId = value(host, 'replaceFixedId') || null;
  next.incomeAccount = val(host, 'incomeAccount');
  next.extraFixedCents = optional(val(host, 'extraFixed')) ?? 0;
  next.extraVariableCents = optional(val(host, 'extraVariable')) ?? 0;
  return scenarioFields(next);
}

function readMutation(kind, form, period, state) {
  const text = key => val(form, key);
  const number = key => value(form, key);
  if (kind === 'goal') {
    const metric = text('kind');
    return { id: number('id') || undefined, name: text('name'), kind: metric === 'reserved_pool' ? metric : 'milestone',
      metric, targetCents: cents(text('target')), allocatedCents: metric === 'reserved_pool' ? optional(text('allocated')) ?? 0 : 0,
      targetDate: text('targetDate') || null };
  }
  if (kind === 'access') {
    const account = text('account');
    const row = period.facts.accounts.find(r => r.account === account);
    return { account, access: text('access'), asOf: period.facts.asOf, balanceCents: optional(text('balance')), evidence: row.evidence };
  }
  if (kind === 'settle') return { itemId: number('itemId'), rowId: number('rowId') };
  if (kind === 'groups') return { groups: [...form.querySelectorAll('[data-group-category]')].map(n =>
    ({ category: n.dataset.groupCategory, group: n.value })) };
  if (kind === 'decision') return { title: text('title'), category: text('category'), months: number('months'), years: state.years,
    decision: text('decision'), reason: text('reason'), alternatives: text('alternatives'), fingerprint: period.fingerprint,
    scenario: scenarioFields(state.scenario) };
  if (kind === 'note') return { id: number('id'), note: text('note') };
  fail('操作无效。');
}

// The host belongs to one render. Disposing it severs references even when
// an old element or a pending desktop write outlives the visible page.
export function mountFuture(host, context) {
  let { bundle, month, state, navigate, commit } = context;
  const desktop = typeof commit === 'function';
  let period = bundle?.periods.find(p => p.month === month);
  let baseline, path;
  let invalidScenario = false;
  let invalidStress = false;
  context = null;
  function live() { return Boolean(state && host.isConnected); }
  function error(message = '') {
    if (!live()) return;
    const area = host.querySelector('[data-ft-notice]');
    if (!area) return;
    area.hidden = !message;
    area.textContent = message;
    if (message) area.scrollIntoView?.({ block: 'nearest' });
  }
  // Preserve typed reasoning across same-page controls and calendar
  // verification. A draft never enters a mobile snapshot or browser storage.
  function rememberDecision() {
    if (!desktop) return;
    const form = host.querySelector('[data-future-form="decision"]');
    if (!form) return;
    const draft = {};
    for (const name of ['title', 'category', 'months', 'alternatives', 'decision', 'reason']) {
      const input = field(form, name);
      if (name !== 'category' || input.value !== input.getAttribute('value')) draft[name] = input.value;
    }
    state.decisionDraft = draft;
  }
  function goto(tab, date = null) {
    if (tab === 'liquidity' && state.tab === 'scenario') rememberDecision();
    state.date = date;
    if (state.tab === tab) render();
    else {
      state.tab = tab;
      navigate(tab);
    }
  }
  function changeScenario(scenario, label) {
    Object.assign(state, { scenario: scenarioFields(scenario), label, template: null, tier: null, solved: null });
    invalidScenario = false;
  }
  function header() {
    const simulated = Object.keys(state.scenario).length > 0;
    return h('div', {}, simulated && h('div', { class: 'ft-row ft-simulation' },
      h('strong', {}, (state.label || '临时情景') + ' · 仅在内存中试算'),
      desktop && state.tab === 'liquidity' && h('button', { type: 'button', class: 'ft-button', 'data-future-action': 'archive-draft' }, '存入人生决策档案'),
      h('button', { type: 'button', class: 'ft-button', 'data-future-action': 'reset' }, '恢复基准')),
    futureHeader(period, path, { simulated }));
  }
  function render() {
    if (!live()) return;
    const { tab } = state;
    const notice = h('p', { class: 'ft-note ft-loss', role: 'alert', hidden: true, 'data-ft-notice': true });
    const empty = h('p', { class: 'ft-note' }, '这个月还没有可用的预测资料，请选择已记录的月份。');
    invalidScenario = false;
    invalidStress = false;
    if (tab === 'insights' || tab === 'yearReview') {
      put(host, h('div', { class: 'future-ui' }, notice, !bundle ? empty : tab === 'insights' ?
        insightsView(bundle, month, state, desktop) : periodReviewView(bundle, month, state)));
      return;
    }
    if (!period) {
      put(host, h('div', { class: 'future-ui' }, notice, empty));
      return;
    }
    baseline = projectFuture(period.facts, {}, state.years * 12);
    path = Object.keys(state.scenario).length ? projectFuture(period.facts, state.scenario, state.years * 12) : baseline;
    const views = {
      liquidity: () => calendarView(period, path, state, desktop),
      goals: () => goalsView(period, baseline, path, desktop && bundle.today === period.facts.asOf),
      scenario: () => scenarioView(period, baseline, path, state, desktop),
      stress: () => stressView(stressTest(period.facts, state.shocks, state.scenario), state),
      radar: () => radarView(period, bundle, desktop),
      archive: () => archiveView(bundle, state, desktop),
    };
    if (tab === 'scenario') rememberDecision();
    put(host, h('div', { class: 'future-ui' }, notice,
      h('div', { 'data-future-head': true }, header()),
      !desktop && h('div', { class: 'ft-tabs ft-nav', role: 'group', 'aria-label': '未来工作台' },
        Object.entries(futureTabs).map(([key, label]) => h('button', { type: 'button', class: 'ft-button',
          'data-future-action': 'tab', 'data-value': key, 'aria-pressed': String(tab === key) }, label))),
      views[tab]?.() ?? empty));
    if (desktop && state.decisionDraft && tab === 'scenario') {
      const form = host.querySelector('[data-future-form="decision"]');
      for (const [name, text] of Object.entries(state.decisionDraft)) field(form, name).value = text;
    }
    if (state.focusDecision && tab === 'scenario') {
      delete state.focusDecision;
      const title = host.querySelector('[data-future-form="decision"] [name="title"]');
      title?.focus?.({ preventScroll: true });
      title?.scrollIntoView?.({ block: 'center' });
    }
  }

  async function save(button, kind, input) {
    if (!commit || button.disabled || !live()) return;
    button.disabled = true;
    try {
      await commit(kind, { month, ...input });
    } finally {
      if (live()) button.disabled = false;
    }
  }
  async function click(event) {
    const button = event.target.closest('[data-future-action]');
    if (!button || !live()) return;
    const { futureAction: key, value: item } = button.dataset;
    try {
      error();
      if (key === 'tab') return goto(item);
      if (key === 'archive-draft' && desktop) {
        state.focusDecision = true;
        return goto('scenario');
      }
      if (key === 'planning') return navigate('planning');
      if (key === 'months') {
        state.showMonths = !state.showMonths;
        put(host.querySelector('[data-scenario-results]'), scenarioResults(period, baseline, path, state));
        host.querySelector('[data-future-action="months"]')?.focus?.({ preventScroll: true });
        return;
      }
      if (key === 'burn') {
        const info = host.querySelector('[data-burn] details');
        if (info) info.open = !info.open;
        return;
      }
      if (key === 'jump' || key === 'date') {
        const date = key === 'date' ? item : jumpDate(path, item);
        goto('liquidity', date);
        if (live()) {
          const target = host.querySelector('[data-future-day="' + date + '"]');
          target?.focus?.({ preventScroll: true });
          if (key === 'jump') target?.scrollIntoView?.({ block: 'center' });
        }
        return;
      }
      if (key === 'reset') changeScenario({}, null);
      else if (key === 'template') {
        changeScenario(templateScenario(item, period.facts), '人生情景');
        state.template = item;
        if (item === 'relocate') state.tier = 'middle';
      } else if (key === 'tier' && Object.hasOwn(cityTiers, item)) {
        changeScenario({ ...state.scenario, ...cityTiers[item] }, '换城生活');
        state.template = 'relocate';
        state.tier = item;
      } else if (key === 'duration') state.duration = Number(item);
      else if (key === 'trend') state.trendMetric = item;
      else if (key === 'years') {
        if (state.scenario.purchase?.date > projectFuture(period.facts, {}, Number(item) * 12).monthly.at(-1).date) {
          fail('已有一次性计划超出所选区间，请先调整发生日或金额。');
        }
        state.years = Number(item);
      }
      else if (key === 'solve-kind') { state.solveKind = item; state.solved = null; }
      else if (key === 'verify' && state.solved?.status === 'solved') {
        const result = state.solved;
        changeScenario(result.scenario, result.kind === 'rent' && result.scenario.replaceFixedId ? '替换后的最高月租' : solveNames[result.kind]);
        return goto('liquidity', result.date);
      } else if (key === 'verify-scenario') {
        if (invalidScenario) fail('请先修正输入的情景参数。');
        return goto('liquidity', path.firstRiskDate || path.lowestDate);
      } else if (key === 'verify-stress') {
        if (invalidStress) fail('请先修正压力测试参数。');
        changeScenario({ ...state.scenario, ...state.shocks }, '组合压力测试');
        const stressPath = projectFuture(period.facts, state.scenario, 3);
        return goto('liquidity', stressPath.firstDefault?.date ?? stressPath.firstRiskDate ?? stressPath.lowestDate);
      } else if (key === 'calibrate') {
        const [id, target] = item.split('/');
        const calibration = bundle.decisions.find(d => d.id === Number(id))?.review.find(r => r.month === target)?.calibration;
        if (!calibration) fail('本月暂无法校准。');
        changeScenario(calibration, '复盘校准');
        return goto('scenario');
      } else if (key === 'undo-match') {
        const actual = period.commitments.find(e => e.itemId === Number(item))?.settlement;
        return await save(button, 'settle', { rowId: actual.rowId, itemId: Number(item), undo: true });
      } else if (['confirm', 'ignore', 'restore'].includes(key)) {
        const candidate = period.radar.find(r => r.id === item);
        return await save(button, 'radar', { action: key, id: item, confirm: key === 'confirm',
          nextDate: candidate?.nextDate, amountCents: candidate?.amountCents, evidenceId: candidate?.evidenceId });
      } else return;
      render();
    } catch (e) { error(e.message); }
  }

  async function submit(event) {
    event.preventDefault();
    const form = event.target;
    if (!live() || !form.dataset.futureForm) return;
    const kind = form.dataset.futureForm;
    try {
      error();
      if (kind === 'solve' || kind === 'decision') {
        if (invalidScenario) fail('请先修正输入的情景参数。');
        if (kind === 'solve') {
          const request = solverInput(form, state.solveKind);
          state.solved = reverseSolve(period.facts, request, state.scenario);
          put(host.querySelector('[data-solver-results]'), solverResult(state.solved));
          return;
        }
      }
      if (desktop) {
        const input = readMutation(kind, form, period, state);
        if (kind === 'decision') delete state.decisionDraft;
        await save(form.querySelector('[type="submit"]'), kind, input);
      }
    } catch (e) { error(e.message); }
  }

  function input(event) {
    if (!live()) return;
    const control = event.target;
    const fieldName = control.name;
    const scenario = control.closest('[data-scenario-inputs]');
    const stress = control.closest('[data-stress-inputs]');
    const form = control.form;
    if (fieldName === 'replaceFixedId' && (scenario || form?.dataset.futureForm === 'solve')) {
      const original = fixedChoices(period.facts).find(e => e.itemId === Number(control.value));
      if (original) {
        field(scenario || form, scenario ? 'fixedDay' : 'day').value = String(original.dueDay);
        const account = field(scenario || form, scenario ? 'fixedAccount' : 'account');
        if (period.facts.accounts.some(a => a.account === original.account && a.access === 'instant')) account.value = original.account;
        if (scenario && !value(scenario, 'extraFixed')) field(scenario, 'extraFixed').value = (original.amountCents / 100).toFixed(2);
      }
    }
    if (form?.dataset.futureForm === 'goal' && fieldName === 'kind') field(form, 'allocated').disabled = control.value !== 'reserved_pool';
    if (form?.dataset.futureForm === 'solve') {
      state.solved = null;
      host.querySelector('[data-solver-results]').replaceChildren();
      if (fieldName === 'reserveType') field(form, 'reserve').value = control.value === 'months' ? '1' :
        path.emergencyKnown ? (path.emergencyCents / 100).toFixed(2) : '';
    }
    if (!scenario && !stress) return;
    try {
      error();
      if (control.dataset.slider) {
        host.querySelector('[data-value-for="' + fieldName + '"]').textContent = sliderText(fieldName, Number(control.value));
      }
      if (scenario) {
        state.solved = null;
        host.querySelector('[data-solver-results]').replaceChildren();
        const next = scenarioInput(scenario, fieldName, state);
        if (next.purchase?.date > baseline.monthly.at(-1).date) fail('请把一次性投入安排在所选推演期内。');
        const projection = projectFuture(period.facts, next, state.years * 12);
        state.scenario = next;
        path = projection;
        const solver = host.querySelector('[data-future-form="solve"]');
        if (state.solveKind === 'rent' && solver && ['replaceFixedId', 'fixedDay', 'fixedAccount'].includes(fieldName)) {
          const replace = field(solver, 'replaceFixedId');
          if (replace) replace.value = String(next.replaceFixedId ?? '');
          field(solver, 'account').value = next.account ?? '';
          field(solver, 'day').value = String(next.fixedDay ?? 1);
        }
        if (fieldName === 'extraFixed' || fieldName === 'extraVariable') {
          state.tier = null;
          for (const b of host.querySelectorAll('[data-future-action="tier"]')) b.setAttribute('aria-pressed', 'false');
        }
        put(host.querySelector('[data-future-head]'), header());
        put(host.querySelector('[data-scenario-results]'), scenarioResults(period, baseline, path, state));
        invalidScenario = false;
      } else {
        if (fieldName === 'pauseMonths' && !control.value.trim()) fail('请填写收入中断月数。');
        const shocks = scenarioFields({ ...state.shocks, [fieldName]: Number(control.value) });
        const result = stressTest(period.facts, shocks, state.scenario);
        state.shocks = shocks;
        put(host.querySelector('[data-stress-results]'), stressResults(result));
        invalidStress = false;
      }
    } catch (e) {
      if (scenario) invalidScenario = true;
      if (stress) {
        invalidStress = true;
        put(host.querySelector('[data-stress-results]'), h('p', { class: 'ft-note ft-warn' }, '修正参数后重新计算。'));
      }
      error(e.message);
    }
  }
  host.addEventListener('click', click);
  host.addEventListener('submit', submit);
  host.addEventListener('input', input);
  host.addEventListener('change', event => {
    if (live() && event.target.hasAttribute('data-trend-group')) {
      state.trendGroup = event.target.value;
      render();
      host.querySelector('[data-trend-group]')?.focus?.({ preventScroll: true });
      return;
    }
    if (event.target.tagName === 'SELECT' || event.target.type === 'date' || event.target.type === 'checkbox') input(event);
  });
  render();
  return () => {
    put(host, null);
    state = bundle = period = path = baseline = commit = navigate = month = null;
  };
}
