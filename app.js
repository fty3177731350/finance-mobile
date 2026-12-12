import { decryptVault, MODES } from './vault.js';
import { assetClassLabels, forecastView, planningSections, researchSections, trendTable } from './finance-views.js';
import { comparisonBases, comparisonDrill, comparisonMetrics, comparisonValue, comparisonView, coverageLabel } from './comparison-views.js';
import { asOfAtDate, balanceSections, bridgeSections, cashStatementSections, healthSections, transferFields, varianceSections } from './management-views.js';
import { allocationChart, bridgeWaterfall, budgetChart, categoryShareChart, chartElement, forecastChart, healthCard, netWorthChart, spendingStructureChart, trendChart } from './charts.js';

const money = new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' });
const dateTime = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' });
const typeNames = { all: '全部类型', expense: '支出', income: '收入', transfer: '转账' };
const statusNames = { pending: '待核实', confirmed: '已核对并保留原账', corrected: '已修正' };
const balanceNames = { verified: '已核实', estimated: '推算', unverified: '待核实' };
const reportNames = { income: '收支报告', balance: '资产负债表', cashFlow: '现金流分析', management: '健康与计划偏差' };
const pageNames = { overview: '概览', categories: '分类', wallet: '月结', reports: '月度报表', planning: '规划', transactions: '明细' };
const revisionNames = { edit: '修正', exclude: '排除', undo: '撤销', delete: '删除' };
const sourceNames = { manual: '手工补录', bank: '银行 PDF', wechat: '微信支付 PDF' };
const classificationNames = { manual: '人工确认', bee: '蜜蜂原分类', merchant: '商户规则', original: '原始分类' };
const offsetNames = { refund: '退款', aa: 'AA 回款', reimbursement: '报销' };
const txType = row => row.kind === 'transfer' ? 'transfer' : row.amountCents < 0 ? 'expense' : 'income';
const effectiveCategory = row => row.categoryParent && !row.categoryChild && row.kind !== 'transfer' ?
  `${row.categoryParent}·未细分` : row.category || '未分类';
export const displayAmount = (cents, privacy) => cents == null ? '待核实' : privacy ? '¥••••' : money.format(cents / 100);
const displayRatio = (value, privacy) => value == null ? '—' : privacy ? '••••' : `${(value * 100).toFixed(1)}%`;

export function createVaultState(decrypt = decryptVault) {
  let snapshot = null;
  let rowsById = new Map();
  let epoch = 0;
  const state = {
    month: '', page: 'overview', report: 'income', privacy: false, type: 'all', category: -1, query: '',
    basis: 'net', metric: 'amountCents', drill: null,
    get snapshot() { return snapshot; },
    get current() { return snapshot?.months.find(item => item.month === state.month) ?? null; },
    async unlock(envelope, secret) {
      const attempt = ++epoch;
      const decoded = await decrypt(await envelope, secret);
      if (attempt !== epoch) return false;
      snapshot = decoded;
      rowsById = new Map(decoded.months.flatMap(month => month.transactions.map(row => [row.id, row])));
      state.setMonth(decoded.months[0].month);
      return true;
    },
    lock() {
      epoch++;
      snapshot = null;
      rowsById.clear();
      state.month = '';
      state.page = 'overview';
      state.report = 'income';
      state.clearFilters();
    },
    clearFilters() { Object.assign(state, { type: 'all', category: -1, query: '', drill: null }); },
    setMonth(month) {
      if (!snapshot?.months.some(item => item.month === month)) return;
      state.month = month;
      state.clearFilters();
    },
    setPrivacy(value) { state.privacy = value; if (value) state.query = ''; },
    rowById(id) { return rowsById.get(id); },
    filterCategory(type, index) { Object.assign(state, { type, category: index, drill: null, page: 'transactions', query: '' }); },
    openDrill(drill, anchor = null) { state.drill = { ...drill, fromPage: state.page, anchor }; state.page = 'transactions'; },
    closeDrill() { const anchor = state.drill?.anchor ?? null; state.page = state.drill.fromPage; state.drill = null; return anchor; },
    rowsForPeriod(period) { return period.transactionIds.map(id => rowsById.get(id)).filter(Boolean); },
    transactions() {
      const month = state.current;
      if (!month) return [];
      if (state.drill) return state.drill.periods.flatMap(state.rowsForPeriod);
      const term = state.query.trim().toLowerCase();
      return month.transactions.filter(row => (state.type === 'all' || txType(row) === state.type) &&
        (state.category === -1 || (!row.excluded && row.kind !== 'transfer' && row.category === month.categories[state.category]?.name)) &&
        (state.privacy || !term || [row.description, row.account, row.toAccount, row.category, row.originalCategory,
          ...(row.tags ?? []), row.merchant, row.reference,
          row.original.filename, row.original.raw].some(value => String(value ?? '').toLowerCase().includes(term))));
    },
  };
  return state;
}

export function detailFields(row, privacy) {
  const amount = value => displayAmount(value, privacy);
  const fields = [['类型', typeNames[txType(row)]], ['金额', amount(row.amountCents)]];
  if (!privacy) fields.push(['日期', row.time || row.date], ['账户', row.account], ['转入账户', row.toAccount],
    ['最终分类', effectiveCategory(row)], ['归类依据', classificationNames[row.classificationBasis]],
    ['原始分类', row.classificationBasis ? row.originalCategory || '未填写' : row.originalCategory],
    ['项目标签', row.tags?.join('、')],
    ['暂停冲抵原因', row.inactiveExpenseOffset?.reason],
    ['净消费冲抵', row.expenseOffset && [offsetNames[row.expenseOffset.kind], row.expenseOffset.category].filter(Boolean).join(' · ')],
    ['摘要或备注', row.description], ['交易编号', row.reference], ['币种', row.currency || '原始币种待核实']);
  return fields.filter(([, value]) => value);
}

export function sourceFields(source, privacy) {
  const fields = [['来源', sourceNames[source.phaseKind] ?? (source.source === 'bank' ? '银行参考流水' : '记账文件')],
    ['原始金额', displayAmount(source.amountCents, privacy)]];
  if (!privacy) fields.push(['文件', source.filename], ['导入时间', dateTime.format(new Date(source.importedAt))],
    ['账户', source.account], ['导入批次', `#${source.batchId}`], ['PDF 页码', source.page], ['来源行', String(source.line)],
    ['交易方式', source.payment], ['商户单号', source.merchant], ['凭证指纹', source.pdfHash],
    ['审核批次', source.reviewedBatchCode], ['审核状态', source.reviewedStatus === 'posted' ? '已按审核批次入账' : null],
    ['原始列', source.headers.join(' · ')], ['原始内容', source.raw]);
  return fields.filter(([, value]) => value);
}

export function reportSections(reports, tab, privacy) {
  const amount = cents => displayAmount(cents, privacy);
  const ratio = value => displayRatio(value, privacy);
  const account = (label, index) => privacy ? `账户 ${index + 1}` : label;
  const { income, balance, cashFlow } = reports;
  const accounts = (rows, cash = false) => rows.map((row, index) => ({
    title: account(row.account, index),
    fields: cash ? [['期初', amount(row.openingCents)], ['本月变动', amount(row.changeCents)],
      ['计算期末', amount(row.calculatedClosingCents)], ['已核实期末', amount(row.closingStatus === 'verified' ? row.closingCents : null)],
      ['期末差额', amount(row.differenceCents)]] :
      [['期初', `${amount(row.openingCents)} · ${balanceNames[row.openingStatus]}`],
        ['期末', `${amount(row.closingCents)} · ${row.balanceRole === 'channel_only' ? '仅记账渠道' : balanceNames[row.closingStatus]}`],
        ...(row.assetClass ? [['资产大类', assetClassLabels[row.assetClass]]] : [])],
    note: [row.statusNote, privacy ? '' : row.note].filter(Boolean).join(' '),
  }));
  const groupedAccounts = (side, rows) => balance.groups ? balance.groups.filter(group => group.side === side).map((group, index) => ({
    title: privacy ? `账户组 ${index + 1}` : group.parentGroup,
    fields: [['已核实余额', amount(group.verifiedCents)], ['待核实或推算', `${group.pendingCount} 个账户`]],
    children: accounts(group.children),
  })) : accounts(rows);
  if (tab === 'balance') return [
    { title: '已核实合计', fields: [['资产', amount(balance.verifiedAssetCents)], ['负债', amount(balance.verifiedLiabilityCents)],
      ['净资产', amount(balance.verifiedNetAssetsCents)], ...(balance.groups ? [['已核实流动资产', amount(balance.verifiedLiquidAssetCents)],
        ['独立持仓', amount(balance.independentHoldingCents)], ['综合资产', amount(balance.totalAssetsCents)], ['综合净资产', amount(balance.netWorthCents)]] : [])], note: balance.note },
    { title: '资产', children: groupedAccounts('asset', balance.assets) },
    { title: '负债', children: groupedAccounts('liability', balance.liabilities) },
    ...(balance.byAssetClass ? [{ title: '账户大类分布', fields: balance.byAssetClass.map(row => [assetClassLabels[row.assetClass], amount(row.verifiedCents)]) }] : []),
    { title: '待核实账户', note: balance.pending.length ? privacy ? `${balance.pending.length} 个账户` :
      balance.pending.map(row => `${row.account}（${balanceNames[row.status]}）`).join('、') : '无已列账户待核实' },
  ];
  if (tab === 'cashFlow') {
    const { transfers } = cashFlow;
    return [{ title: '现金流', fields: [['流入', amount(cashFlow.inflowCents)], ['流出', amount(cashFlow.outflowCents)],
      ['日常净现金流', amount(cashFlow.dailyNetCashFlowCents ?? cashFlow.netCents)], ['现金总净变动', amount(cashFlow.netCents)]] },
    { title: '账户间划转', fields: [...transferFields(transfers, { amount, privacy }), ['流水笔数', transfers.count], ['账户转入', `${transfers.inCount} 笔 · ${amount(transfers.inCents)}`],
      ['转出', `${transfers.outCount} 笔 · ${amount(transfers.outCents)}`], ['对方账户待补', transfers.unresolvedCount],
      ['方向待核实', transfers.unknownDirectionCount ?? 0]] },
    { title: '余额勾稽', children: accounts(cashFlow.reconciliation, true) }];
  }
  const groups = (list, title) => list.map((item, index) => ({
    title: privacy ? `${title} ${index + 1}` : item.name,
    fields: [['收入', amount(item.incomeCents)], ['收入占比', ratio(item.incomeShare)], ['支出', amount(item.expenseCents)],
      ['支出占比', ratio(item.expenseShare)]],
  }));
  return [{ title: '本月收支', fields: [['收入', amount(income.incomeCents)], ['支出', amount(income.expenseCents)],
    ['净结余', amount(income.netCents)], ['结余率', ratio(income.savingsRate)]] },
  { title: '按分类', children: groups(income.categories, '分类') }, { title: '按账户', children: groups(income.accounts, '账户') }];
}

export function mobilePlanningSections(month, privacy) {
  if (!month.planning) return [];
  return planningSections(month.planning, month.portfolio, { privacy,
    amount: value => displayAmount(value, privacy), ratio: value => displayRatio(value, privacy) });
}

export function mobileResearchSections(snapshot, privacy) {
  return researchSections(snapshot, { privacy, amount: value => displayAmount(value, privacy) });
}

export function mobileForecast(month, items, privacy) {
  if (!month.planning?.forecast) return null;
  return forecastView(month.planning.forecast, items, { privacy, amount: value => displayAmount(value, privacy) });
}

const updateInterval = 30_000;
const updateFailed = '检查更新失败，请稍后重试';
const checkedTime = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });

export function mountMobileUpdates({ button, status, state, passphraseInput, isUnlocking }, { window, document, navigator } = globalThis) {
  const serviceWorker = navigator.serviceWorker;
  let controller = serviceWorker?.controller;
  const hadController = Boolean(controller);
  let registration;
  let check;
  let lastCheck = -Infinity;
  let updateReady = false;
  let reloading = false;

  function showOfflineStatus() {
    if (updateReady || check?.manual) return;
    status.textContent = serviceWorker?.controller ? (navigator.onLine ? '离线文件已就绪' : '离线使用中') :
      '离线文件尚未就绪';
  }

  function reload(automatic = false) {
    if (reloading) return;
    if (controller) {
      const key = `pfa_mobile_sw_reload:${controller.scriptURL}`;
      try {
        const now = Date.now();
        const lastReload = window.sessionStorage.getItem(key);
        if (automatic && lastReload !== null && now - Number(lastReload) < updateInterval) return;
        window.sessionStorage.setItem(key, String(now));
      } catch {
        if (automatic) return;
      }
    }
    reloading = true;
    window.location.reload();
  }

  function finishCheck(message) {
    if (!check) return;
    const { manual, worker, timer } = check;
    check = null;
    window.clearTimeout(timer);
    worker?.removeEventListener('statechange', onWorkerStateChange);
    if (!manual || updateReady) return;
    button.disabled = false;
    button.textContent = '检查更新';
    if (message) status.textContent = message;
  }

  function onControllerChange() {
    const next = serviceWorker.controller;
    if (!next || next === controller) return;
    const replacing = Boolean(controller);
    controller = next;
    if (replacing) {
      updateReady = true;
      button.textContent = '更新版本';
      button.classList.add('has-update');
      button.disabled = false;
      status.textContent = '发现新版，点击更新';
      if (!state.snapshot && !isUnlocking() && !passphraseInput.value) reload(true);
    }
    finishCheck();
    showOfflineStatus();
  }

  function onWorkerStateChange() {
    const worker = check?.worker;
    if (!worker) return;
    if (worker.state === 'redundant') {
      finishCheck(updateFailed);
    } else if (worker.state === 'installed' && registration.waiting === worker && check.requestedActivation !== worker) {
      check.requestedActivation = worker;
      try { worker.postMessage({ type: 'SKIP_WAITING' }); } catch { finishCheck(updateFailed); }
    } else if (worker.state === 'activated') {
      onControllerChange();
    }
  }

  function watchUpdate() {
    if (!check) return;
    const worker = registration.installing ?? registration.waiting ?? (registration.active !== check.active ? registration.active : null);
    if (worker && worker !== controller && worker !== check.worker) {
      check.worker?.removeEventListener('statechange', onWorkerStateChange);
      check.worker = worker;
      worker.addEventListener('statechange', onWorkerStateChange);
    }
    onWorkerStateChange();
  }

  async function checkForUpdate(manual = false) {
    if (reloading) return;
    if (updateReady) {
      if (manual) reload();
      return;
    }
    if (!navigator.onLine || !registration) {
      if (!manual) return;
      if (!navigator.onLine) status.textContent = '当前离线，联网后可检查更新';
      else if (serviceWorker) status.textContent = '离线更新未就绪，请稍后重试';
      else {
        status.textContent = '正在刷新页面…';
        reload();
      }
      return;
    }
    if (manual) {
      button.disabled = true;
      button.textContent = '检查中…';
      status.textContent = '正在检查更新…';
    }
    if (check) {
      if (manual) check.manual = true;
      return;
    }
    const now = Date.now();
    if (!manual && now - lastCheck < updateInterval) return;
    lastCheck = now;

    const attempt = { manual, active: registration.active, timer: window.setTimeout(() => finishCheck(updateFailed), 60_000) };
    check = attempt;
    try {
      const updated = registration.update();
      watchUpdate();
      await updated;
    } catch {
      if (check === attempt) finishCheck(updateFailed);
      return;
    }
    if (check !== attempt) return;
    onControllerChange();
    watchUpdate();
    if (check === attempt && !attempt.worker) {
      finishCheck(attempt.manual ? `已是云端最新版（${checkedTime.format(Date.now())} 已检查）` : undefined);
    }
  }

  button.addEventListener('click', () => checkForUpdate(true));
  window.addEventListener('online', showOfflineStatus);
  window.addEventListener('offline', showOfflineStatus);
  if (!serviceWorker) return showOfflineStatus();

  serviceWorker.addEventListener('controllerchange', onControllerChange);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') checkForUpdate();
  });
  window.addEventListener('pageshow', event => {
    if (event.persisted) checkForUpdate();
  });
  return serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then(result => {
    registration = result;
    registration.addEventListener('updatefound', watchUpdate);
    showOfflineStatus();
    if (hadController && document.visibilityState === 'visible') checkForUpdate();
  }, showOfflineStatus);
}

function mount() {
  const $ = selector => document.querySelector(selector);
  const state = createVaultState();
  const view = $('#view');
  const vaultForm = $('#unlock');
  const passphraseInput = $('#passphrase');
  const feedback = $('#unlock-feedback');
  const detail = $('#detail');
  const detailContent = $('#detail-content');
  const monthPicker = $('#month');
  const nav = $('#nav');
  const expanded = new Set();
  let asOfDate;

  function el(tag, label, className) {
    const node = document.createElement(tag);
    if (label != null) node.textContent = String(label);
    if (className) node.className = className;
    return node;
  }

  function button(label, action, className = 'control') {
    const node = el('button', label, className);
    node.type = 'button';
    node.addEventListener('click', action);
    return node;
  }

  function fields(entries, className) {
    const list = el('dl', null, className);
    for (const [title, value] of entries) {
      const pair = el('div');
      pair.append(el('dt', title), el('dd', value));
      list.append(pair);
    }
    return list;
  }

  const amount = cents => displayAmount(cents, state.privacy);
  const categoryName = (category, index) => state.privacy ? `分类 ${index + 1}` : category.name || '未分类';

  function table({ headers, rows }) {
    const wrapper = el('div', null, 'table-scroll');
    const grid = el('table');
    const head = el('thead');
    const scope = el('tr');
    for (const label of headers) {
      const cell = el('th', label);
      cell.scope = 'col';
      scope.append(cell);
    }
    head.append(scope);
    const body = el('tbody');
    for (const row of rows) {
      const line = el('tr');
      for (const value of row) line.append(el('td', value));
      body.append(line);
    }
    grid.append(head, body);
    wrapper.append(grid);
    return wrapper;
  }

  function appendChart(node, host = view) {
    if (node) host.append(chartElement(node, document));
  }

  function overview(month) {
    const { summary } = month;
    view.append(el('h2', '本月概览'));
    if (month.comparison) {
      renderComparison(month, 'overview');
    } else {
      const hero = el('div', null, 'net');
      hero.append(fields([['本月收支结余', amount(summary.netCents)]]));
      view.append(hero, fields([['收入', amount(summary.incomeCents)], ['支出', amount(summary.expenseCents)],
        ['日常净现金流', amount(month.reports?.cashFlow?.dailyNetCashFlowCents ?? month.reports?.cashFlow?.netCents)],
        ['收支笔数', `${summary.recordCount} 笔`]], 'summary'));
    }
    if (month.reports?.management?.health) {
      appendChart(healthCard(month.reports.management.health, { privacy: state.privacy }));
    }
    const trendsList = state.snapshot.trends ?? [];
    if (trendsList.length && !state.privacy) {
      const box = el('details', null, 'group');
      box.append(el('summary', '多月收支与净资产趋势'));
      appendChart(trendChart(trendsList, { amount, privacy: state.privacy, limit: 6 }), box);
      appendChart(netWorthChart(trendsList, { amount, privacy: state.privacy, limit: 6 }), box);
      view.append(box);
    }
    const checklist = month.closeChecklist ?? month.reports?.closeChecklist;
    if (checklist) {
      const status = { balanced: '已对平', pending: '有待办', empty: '待补资料' };
      const card = el('section', null, 'group');
      card.append(el('h3', `本月还差什么 · ${status[checklist.status]}`));
      if (!state.privacy) {
        card.append(el('p', checklist.nextAction, 'quiet'));
        const hints = el('ul', null, 'notes');
        for (const row of checklist.groups) hints.append(el('li', `${row.parentGroup} · ${row.nextAction}`));
        card.append(hints);
      }
      if (checklist.crossSourceDuplicateCount) card.append(button(
        `查看 ${checklist.crossSourceDuplicateCount} 对跨来源疑似重复`, () => {
          state.clearFilters();
          state.page = 'transactions';
          render(true);
        }));
      view.append(card);
    }
    const transfers = transferFields(summary.transfers ?? month.reports?.cashFlow?.transfers, { amount, privacy: state.privacy });
    if (transfers.length) {
      const box = el('details', null, 'group');
      box.append(el('summary', '账户间划转'), fields(transfers, 'summary'));
      view.append(box);
    }
    const reminders = el('ul', null, 'notes');
    if (state.privacy) {
      if (summary.pendingCount) reminders.append(el('li', `有 ${summary.pendingCount} 项差异待核对`));
      reminders.append(el('li', '详细核对提示已隐藏'));
    } else {
      for (const note of month.unverified) reminders.append(el('li', note));
    }
    if (reminders.childNodes.length) {
      const box = el('details', null, 'group');
      box.append(el('summary', '核对提示'), reminders);
      view.append(box);
    }
    if (month.comparison) return;
    const trends = trendTable(state.snapshot.trends, { amount, privacy: state.privacy, ratio: value => displayRatio(value, state.privacy) });
    if (trends.rows.length) {
      const section = el('details', null, 'group');
      section.append(el('summary', '多月趋势明细表'), table(trends));
      view.append(section);
    }
  }

  function categories(month) {
    view.append(el('h2', '收支分类'));
    const hasGeneric = !state.privacy && month.transactions.some(row => !row.excluded && row.kind !== 'transfer' &&
      row.amountCents < 0 && row.classificationBasis === 'original' && !row.categoryChild);
    if (hasGeneric) {
      view.append(el('p', '含银行或支付渠道原账笼统分类，可在电脑桌面端（Finance.cmd personal）的「月度报表 → 待归类商户」按商户一键归入蜜蜂分类后重新同步。', 'quiet'));
    }
    if (!state.privacy && month.reports?.income?.categoryHierarchy?.length) {
      appendChart(categoryShareChart(month.reports.income.categoryHierarchy, { amount, privacy: state.privacy, title: '一级支出大类占比' }));
    }
    if (month.comparison) { renderComparison(month, 'categories'); return; }
    for (const type of ['expense', 'income']) {
      const section = el('section', null, 'group');
      const list = el('ul', null, 'rows');
      const sum = month.summary[`${type}Cents`];
      const ranked = month.categories.map((category, index) => ({ index, category,
        cents: category[`${type}Cents`], count: category[`${type}Count`] }))
        .filter(item => item.count).sort((a, b) => b.cents - a.cents);
      for (const { category, index, cents, count } of ranked) {
        const name = categoryName(category, index);
        const action = button(null, () => { state.filterCategory(type, index); render(true); }, 'row-action');
        const row = el('span', null, 'split');
        row.append(el('strong', name), el('span', amount(cents), 'figure'));
        action.append(row, el('small', `${count} 笔${state.privacy || !sum ? '' : ` · ${(100 * cents / sum).toFixed(1)}%`}`));
        if (!state.privacy && sum) {
          const bar = el('progress');
          bar.max = sum;
          bar.value = cents;
          bar.setAttribute('aria-label', `${name}占比`);
          action.append(bar);
        }
        const item = el('li');
        item.append(action);
        list.append(item);
      }
      section.append(el('h3', typeNames[type]), ranked.length ? list : el('p', '本月暂无记录。', 'quiet'));
      view.append(section);
    }
  }

  function renderComparison(month, scope) {
    const model = comparisonView(month.comparison, state.basis, state.metric, state.privacy);
    if (!model) return;
    if (scope === 'overview') view.append(el('h3', '选定月与上月'));
    const choices = el('div', null, 'report-tabs');
    for (const [basis, label] of Object.entries(comparisonBases)) {
      const action = button(label, () => {
        state.basis = basis;
        render();
        view.querySelector('.report-tabs [data-basis][aria-pressed="true"]')?.focus();
      });
      action.dataset.basis = basis;
      action.setAttribute('aria-pressed', String(basis === state.basis));
      choices.append(action);
    }
    const metric = el('select', null, 'comparison-metric');
    metric.setAttribute('aria-label', '支出对比指标');
    for (const [id, label] of Object.entries(comparisonMetrics)) {
      metric.append(new Option(id === 'share' && state.basis === 'original' ? '占原账支出' : label, id));
    }
    metric.value = state.metric;
    metric.addEventListener('change', () => {
      state.metric = metric.value;
      render();
      view.querySelector('.comparison-metric')?.focus();
    });
    choices.append(metric);
    view.append(choices);
    const coverage = el('ul', null, 'comparison-periods');
    for (const period of model.periods) coverage.append(el('li', `${period.month} · ${period.coverage}`));
    view.append(coverage);

    function rowPanel(row, nested = false, parentAnchorKey = row.key) {
      const anchorKey = parentAnchorKey || row.key;
      const drillTo = drill => {
        state.openDrill(drill, { key: anchorKey, scrollY: typeof window !== 'undefined' ? window.scrollY : 0 });
        render(true);
      };
      const metrics = el('div', null, 'comparison-values');
      const cells = [...row.cells, { ...row.delta, label: row.sameDays ? `同期前 ${row.sameDays} 日差额` : '较上月差额' }];
      for (const { value, label, drill, duplicates, coverage } of cells) {
        const target = button(null, () => drillTo(drill), 'control metric-cell');
        target.setAttribute('aria-label', `${row.label} · ${label} · ${value}${duplicates ? ' · 有跨来源疑似重复' : ''}`);
        target.append(el('small', label), el('strong', value));
        if (coverage) target.append(el('small', coverage));
        if (duplicates) target.append(el('small', '疑似重复', 'duplicate-mark'));
        metrics.append(target);
      }
      const body = el('div', null, 'comparison-row-body');
      body.append(metrics);
      if (row.comparisonNote) body.append(el('p', row.comparisonNote, 'quiet comparison-note'));
      if (row.qty) body.append(el('p', row.qty, 'quiet comparison-note'));
      if (row.effects) body.append(el('p', row.effects, 'quiet comparison-note'));
      if (row.average) body.append(el('p', row.average, 'quiet comparison-note'));
      const hasSummary = row.children.length || (!nested && row.kind === 'expense');
      if (!hasSummary) {
        const item = el('article', null, 'comparison-leaf');
        item.dataset.anchorKey = row.key;
        const heading = el('h4');
        if (nested) heading.append(button(row.label, () => drillTo(row.cells[0].drill), 'comparison-child-link'));
        else heading.textContent = row.label;
        item.append(heading, body);
        return item;
      }
      const item = el('details', null, 'comparison-category');
      item.dataset.anchorKey = row.key;
      const title = el('summary', null, 'comparison-category-title');
      const figures = el('span', row.summary, 'figure');
      if (row.cells[0].duplicates) figures.append(el('small', '疑似重复', 'comparison-summary-mark duplicate-mark'));
      title.append(el('strong', row.label), figures);
      item.open = expanded.has(row.key);
      item.addEventListener('toggle', () => item.open ? expanded.add(row.key) : expanded.delete(row.key));
      for (const child of row.children) body.append(rowPanel(child, true, row.key));
      item.append(title, body);
      return item;
    }

    const byPrefix = prefix => model.rows.filter(row => row.key.startsWith(prefix));
    const spending = byPrefix('expense:');
    const offsets = byPrefix('offset:');
    const tags = byPrefix('tag:');
    const traits = model.rows.find(row => row.key === 'consumption')?.children ?? [];
    const summaries = model.rows.filter(row => !/^(?:expense|offset|tag|trait):/u.test(row.key));
    function appendGroup(title, rows, note) {
      if (!rows.length) return;
      const group = el('section', null, 'group comparison-group');
      if (title) group.append(el('h3', title));
      if (note) group.append(el('p', note, 'quiet comparison-note'));
      for (const row of rows) group.append(rowPanel(row));
      view.append(group);
    }
    if (scope !== 'categories') appendGroup(null, scope === 'reports' ? summaries.filter(row => row.kind !== 'balance') : summaries);
    appendGroup('支出大类', spending);
    if (!spending.length && scope === 'categories') view.append(el('p', '本期暂无已列支出分类。', 'quiet'));
    if (scope !== 'overview') {
      renderIncomeCategories(month);
      if (scope === 'categories') appendGroup('消费结构', traits);
      appendGroup('项目标签', tags);
      appendGroup('退款、AA 回款和报销', offsets, state.basis === 'net' ?
        '已分配款项冲抵对应支出。待分配款项单列。' : '按原账记录流入；展开可查看冲抵分类。');
    }
  }

  function renderIncomeCategories(month) {
    const key = state.basis === 'net' ? 'disposable-income' : 'total-income';
    const context = month.comparison.modes[state.basis]?.rows.find(row => row.key === key)?.cells[month.month];
    if (!context?.transactionIds.length) return;
    const rows = state.rowsForPeriod(context);
    const groupBy = (items, keyFor) => {
      const groups = new Map();
      for (const row of items) {
        const key = keyFor(row);
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(row);
      }
      return [...groups].map(([name, entries]) => ({ name, rows: entries,
        cents: entries.reduce((sum, row) => sum + row.amountCents, 0) })).sort((a, b) =>
        b.cents - a.cents || a.name.localeCompare(b.name, 'zh-CN'));
    };
    const summary = entry => [
      comparisonValue(entry.cents, 'amountCents'), comparisonValue(entry.rows.length, 'count'),
      context.amountCents > 0 ? comparisonValue(entry.cents / context.amountCents, 'share') : '',
    ].filter(Boolean).join(' · ');
    const open = (label, rows, anchorKey) => {
      const ids = new Set(rows.map(row => row.id));
      const duplicateCount = (month.crossSourceDuplicates ?? []).filter(pair => ids.has(pair.left.id) || ids.has(pair.right.id)).length;
      state.openDrill(comparisonDrill(label, [[month.month, { ...context,
        accounts: [...new Set(rows.map(row => row.account).filter(Boolean))], transactionIds: [...ids], duplicateCount,
      }]]), { key: anchorKey, scrollY: typeof window !== 'undefined' ? window.scrollY : 0 });
      render(true);
    };
    const panel = el('section', null, 'group comparison-group');
    panel.append(el('h3', state.basis === 'net' ? '可支配收入分类' : '原账收入分类'));
    for (const parent of groupBy(rows, row => row.categoryParent || row.category || '未分类')) {
      const token = `income:${parent.name}`;
      const item = el('details', null, 'comparison-category');
      item.dataset.anchorKey = token;
      const title = el('summary', null, 'comparison-category-title');
      title.append(el('strong', parent.name), el('span', summary(parent), 'figure'));
      item.open = expanded.has(token);
      item.addEventListener('toggle', () => item.open ? expanded.add(token) : expanded.delete(token));
      const body = el('div', null, 'comparison-row-body');
      body.append(button('查看一级明细', () => open(parent.name, parent.rows, token)));
      for (const child of groupBy(parent.rows, row => row.categoryChild ?? `${parent.name}·未细分`)) {
        const action = button(null, () => open(child.name, child.rows, token), 'row-action split');
        action.append(el('strong', child.name), el('span', summary(child), 'figure'));
        body.append(action);
      }
      item.append(title, body);
      panel.append(item);
    }
    view.append(panel);
  }

  function wallet(month) {
    const close = month.walletClose;
    view.append(el('h2', '账户月结'));
    const alipaySection = el('section', null, 'group');
    alipaySection.append(el('h3', '支付宝账户组'));
    const shownWallet = new Set();
    function walletRow(name, status, opening, closing, difference) {
      shownWallet.add(name);
      const entry = el('article', null, 'wallet-row');
      entry.append(el('h3', name), el('p', status, 'quiet'), fields([
        ['期初', amount(opening)], ['期末', amount(closing)], ['月结核对差额', amount(difference)],
      ], 'summary wallet-values'));
      alipaySection.append(entry);
    }
    walletRow('余额宝', close ? '已核实月结' : month.walletOpeningCents != null ? '期初沿用上月月结，期末待核实' : '待核实',
      close?.openingCents ?? month.walletOpeningCents, close?.closingCents, close?.differenceCents);
    const balanceStatus = { official_proof: '余额凭证已核实', calculated_from_csv: '根据已核实期初与流水推算，独立余额差额待核实' };
    walletRow('支付宝余额', Object.hasOwn(balanceStatus, close?.balanceBasis) ? balanceStatus[close.balanceBasis] : '待核实',
      close?.balanceOpeningCents, close?.balanceClosingCents);
    if (close?.scope === 'alipay' && close.combinedOpeningCents != null && close.combinedClosingCents != null) {
      walletRow('支付宝余额与余额宝合计', '其他资产及负债待核实', close.combinedOpeningCents, close.combinedClosingCents);
    }
    view.append(alipaySection);
    const reconciled = month.reports?.cashFlow?.reconciliation ?? [];
    if (reconciled.length) {
      const grouped = new Map();
      for (const row of reconciled) {
        const groupName = row.parentGroup || row.account;
        if (!grouped.has(groupName)) grouped.set(groupName, []);
        grouped.get(groupName).push(row);
      }
      let groupIndex = 0;
      for (const [groupName, rows] of grouped) {
        const otherRows = rows.filter(row => !shownWallet.has(row.account));
        if (!otherRows.length) continue;
        groupIndex++;
        const section = el('section', null, 'group');
        section.append(el('h3', state.privacy ? `账户组 ${groupIndex}` : groupName));
        otherRows.forEach((row, index) => {
          const isChannel = row.balanceRole === 'channel_only';
          const statusLabel = isChannel ? '仅记账渠道' : (balanceNames[row.closingStatus] ?? '待核实');
          const account = el('details', null, 'account-status');
          account.open = !isChannel && row.closingStatus === 'verified';
          account.append(el('summary', `${state.privacy ? `账户 ${index + 1}` : row.account} · ${statusLabel}`));
          if (isChannel) {
            account.append(fields([['本月渠道净额', amount(row.changeCents)]], 'summary'),
              el('p', '仅记账渠道（资金由绑定银行卡或零钱结算，余额在对应资金账户核实）。', 'quiet'));
          } else {
            account.append(fields([
              ['期初', `${amount(row.openingCents)} · ${balanceNames[row.openingStatus] ?? '待核实'}`],
              ['本月变动', amount(row.changeCents)],
              ['计算期末', amount(row.calculatedClosingCents)],
              ['期末余额', `${amount(row.closingCents)} · ${statusLabel}`],
              ['月结核对差额', amount(row.differenceCents)],
            ], 'summary'));
            const note = [row.statusNote, state.privacy ? '' : row.note].filter(Boolean).join(' ');
            if (note) account.append(el('p', note, 'quiet'));
          }
          section.append(account);
        });
        view.append(section);
      }
    } else if (month.accounts.length) {
      view.append(el('h3', '账单涉及的账户'));
      month.accounts.forEach((name, index) => {
        const account = el('details', null, 'account-status');
        account.append(el('summary', `${state.privacy ? `账户 ${index + 1}` : name} · 待核实`),
          fields([['期初', '待核实'], ['期末', '待核实'], ['月结核对差额', '待核实']], 'summary'));
        view.append(account);
      });
    }
    if (close && !state.privacy) view.append(el('p', `月结来源 ${close.sourceName}`, 'quiet'));
    if (month.evidence.length && !state.privacy) {
      const list = el('ul', null, 'notes');
      for (const item of month.evidence) list.append(el('li', `${item.filename} · ${item.sourceLabel}`));
      view.append(el('h3', '对账凭证'), list);
    }
  }

  function showDetail(row) {
    detailContent.replaceChildren(fields(detailFields(row, state.privacy), 'detail-fields'), el('h3', '原始导入记录'),
      fields(sourceFields(row.original, state.privacy), 'detail-fields'));
    const offsetSource = state.rowById(row.expenseOffset?.expenseId);
    if (offsetSource && !state.privacy) detailContent.append(button('查看关联原支出', () => showDetail(offsetSource)));
    if (row.revisions?.length) {
      const trail = el('section', null, 'correction');
      trail.append(el('h3', '修订记录'));
      for (const revision of row.revisions) {
        trail.append(el('p', state.privacy ? revisionNames[revision.action] :
          `${revisionNames[revision.action]} · ${dateTime.format(new Date(revision.createdAt))} · ${revision.reason}`));
      }
      detailContent.append(trail);
    }
    for (const correction of row.corrections) {
      const box = el('section', null, 'correction');
      box.append(el('h3', correction.title), fields([['核对状态', statusNames[correction.status]],
        ['差异金额', amount(correction.adjustmentCents)]], 'detail-fields'));
      if (!state.privacy) {
        if (correction.note) box.append(el('p', correction.note));
        if (correction.resolvedAt) box.append(el('p', dateTime.format(new Date(correction.resolvedAt)), 'quiet'));
        for (const source of correction.sources) {
          const origin = el('details');
          origin.append(el('summary', `${source.filename} · 第 ${source.line} 行`), fields(sourceFields(source, false), 'detail-fields'));
          box.append(origin);
        }
      }
      detailContent.append(box);
    }
    if (!detail.open) detail.showModal();
  }

  function reports(month) {
    view.append(el('h2', reportNames[state.report]));
    if (!month.reports) { view.append(el('p', '请重新导出账本以查看三表。', 'quiet')); return; }
    const controls = el('div', null, 'report-tabs');
    for (const [key, label] of Object.entries(reportNames).filter(([key]) => key !== 'management' || month.reports.management)) {
      const control = button(label, () => { state.report = key; render(); view.querySelector('[aria-pressed="true"]')?.focus(); });
      control.setAttribute('aria-pressed', String(key === state.report));
      controls.append(control);
    }
    view.append(controls);
    const management = month.reports.management;
    const options = { amount, privacy: state.privacy };
    if (state.report === 'management' && management) {
      appendChart(healthCard(management.health, { privacy: state.privacy }));
      appendChart(spendingStructureChart(management.health?.spending, { amount, privacy: state.privacy }));
      renderSections([...healthSections(management.health, options).slice(2), ...varianceSections(management.variance, options)]);
      return;
    }
    if (state.report === 'balance' && management) {
      const monthEnd = management.asOfBalance.dates.selected;
      const bar = el('div', null, 'report-tabs');
      const label = el('label', '截至日 ');
      const picker = el('input');
      picker.type = 'date';
      picker.min = `${month.month}-01`;
      picker.max = monthEnd;
      picker.value = asOfDate ?? monthEnd;
      picker.addEventListener('change', () => { if (picker.value && picker.validity.valid) { asOfDate = picker.value; render(); } });
      label.append(picker);
      bar.append(label, button('本月最新时点', () => { asOfDate = management.latestDate; render(); }));
      view.append(bar);
      const { balance, bridge } = asOfAtDate(management, asOfDate);
      appendChart(bridgeWaterfall(bridge, { amount, privacy: state.privacy }));
      renderSections(balanceSections(balance, options));
      const bridgeDetail = el('details', null, 'group');
      bridgeDetail.append(el('summary', '净资产变动解释明细'));
      view.append(bridgeDetail);
      renderSections(bridgeSections(bridge, options), bridgeDetail);
      const legacy = el('details', null, 'group');
      legacy.append(el('summary', '月末已核实余额与账户明细'));
      view.append(legacy);
      renderSections(reportSections(month.reports, state.report, state.privacy), legacy);
      return;
    }
    if (state.report === 'cashFlow' && month.reports.cashFlow.statement) {
      renderSections(cashStatementSections(month.reports.cashFlow.statement, options));
    }
    if (state.report === 'income' && month.comparison) {
      renderComparison(month, 'reports');
      const accounts = reportSections(month.reports, state.report, state.privacy).at(-1);
      renderSections([{ ...accounts, title: '按账户（原账）' }]);
      return;
    }
    renderSections(reportSections(month.reports, state.report, state.privacy));
  }

  function renderSections(sections, host = view) {
    function rowDetails(item) {
      const row = el('details', null, 'account-status');
      row.append(el('summary', item.title));
      if (item.table) row.append(table(item.table));
      if (item.fields) row.append(fields(item.fields, 'summary'));
      if (item.note) row.append(el('p', item.note, 'quiet'));
      for (const child of item.children ?? []) row.append(rowDetails(child));
      return row;
    }
    for (const section of sections) {
      const panel = el('section', null, 'group');
      panel.append(el('h3', section.title));
      if (section.table) panel.append(table(section.table));
      if (section.fields) panel.append(fields(section.fields, 'summary'));
      if (section.note) panel.append(el('p', section.note, 'quiet'));
      for (const item of section.drills ?? []) panel.append(button(item.label, () => {
        const ids = new Set(item.ids);
        const periods = item.basis === 'current' ? [state.month] : item.months;
        const refs = state.snapshot.months.filter(month => periods.includes(month.month)).map(month => {
          const rows = month.transactions.filter(row => ids.has(row.id));
          const coverage = month.comparison?.months?.find(entry => entry.month === month.month);
          return [month.month, {
            status: coverage?.status, cutoffDate: coverage?.cutoffDate ?? null,
            transactionIds: rows.map(row => row.id), accounts: [...new Set(rows.map(row => row.account))],
          }];
        });
        state.openDrill(comparisonDrill(item.label, refs));
        render(true);
      }));
      for (const item of section.children ?? []) panel.append(rowDetails(item));
      if (section.children && !section.children.length) panel.append(el('p', '本月暂无记录。', 'quiet'));
      host.append(panel);
    }
  }

  let planningTab = 'plan';
  function planning(month) {
    view.append(el('h2', '财务规划'));
    view.append(el('p', '手机端为离线只读看板：预算、储蓄率、应急金、持仓与投研标的请在电脑桌面端（Finance.cmd personal）设置后重新同步。', 'quiet'));
    const controls = el('div', null, 'report-tabs');
    for (const [key, label] of [['plan', '规划'], ['holdings', '资产与持仓'], ['research', '投研']]) {
      const control = button(label, () => { planningTab = key; render(); view.querySelector('[aria-pressed="true"]')?.focus(); });
      control.setAttribute('aria-pressed', String(planningTab === key));
      controls.append(control);
    }
    view.append(controls);
    if (planningTab === 'research') {
      const sections = mobileResearchSections(state.snapshot.research, state.privacy);
      if (sections.length) renderSections(sections);
      else view.append(el('p', '请重新导出账本以查看投资研究。', 'quiet'));
      return;
    }
    const sections = mobilePlanningSections(month, state.privacy);
    if (planningTab === 'holdings') {
      const visible = sections.slice(4);
      if (visible.length) renderSections(visible);
      else view.append(el('p', '请重新导出账本以查看资产与持仓。', 'quiet'));
      return;
    }
    if (month.planning) {
      appendChart(budgetChart(month.planning.budget, { amount, privacy: state.privacy }));
      appendChart(allocationChart(month.planning.allocation, { privacy: state.privacy, labels: assetClassLabels }));
    }
    const forecast = mobileForecast(month, state.snapshot.plannedCashItems, state.privacy);
    if (month.planning?.forecast) {
      appendChart(forecastChart(month.planning.forecast, { amount, privacy: state.privacy }));
    }
    if (forecast) {
      const box = el('section', null, 'group');
      box.append(el('h3', '应急金与 12 个月资金要点'), fields(forecast.fields, 'summary'));
      const detailTable = el('details', null, 'account-status');
      detailTable.append(el('summary', '逐月预测明细表'), table(forecast));
      box.append(detailTable);
      view.append(box);
      renderSections([{ title: '资金计划', children: forecast.items }]);
    }
    if (sections.length) {
      const detailPlans = el('details', null, 'group');
      detailPlans.append(el('summary', '预算、储蓄率、应急金与资产配置明细'));
      renderSections(sections.slice(0, 4), detailPlans);
      view.append(detailPlans);
    } else view.append(el('p', '请重新导出账本以查看财务规划和持仓。', 'quiet'));
    renderSections([...healthSections(month.reports?.management?.health, { amount, privacy: state.privacy }).slice(2),
      ...varianceSections(month.reports?.management?.variance, { amount, privacy: state.privacy })]);
  }

  function transactions(month) {
    if (state.drill) { drillPage(); return; }
    const rules = state.snapshot.merchantRules ?? [];
    if (!state.privacy && rules.length) renderSections([{ title: '已保存商户规则',
      children: rules.map(rule => ({ title: rule.merchant, fields: [['目标分类', rule.category],
        ['影响笔数', rule.count], ['方式', rule.mode === 'auto' ? '自动归类' : '建议']] })) }]);
    const duplicates = month.crossSourceDuplicates ?? month.reports?.crossSourceDuplicates;
    if (duplicates?.length) {
      const rows = duplicates.map((pair, index) => ({
        title: `疑似重复 ${index + 1} · ${amount(pair.amountCents)}`,
        fields: [pair.left, pair.right].map((side, sideIndex) => [`记录 ${sideIndex + 1}`, state.privacy ? '••••' :
          [side.date, side.sourceLabel, side.account, side.description, side.filename].filter(Boolean).join(' · ')]),
      }));
      renderSections([{ title: '跨来源疑似重复',
        note: '手机端为只读查看；请在电脑桌面端「月度报表 → 交易与凭证」点击「排除」或「确认是两笔独立交易」，保存后重新同步即可消除。',
        children: rows }]);
    }
    const controls = el('div', null, 'filter');
    const filters = el('div', null, 'filter-row');
    const type = el('select');
    type.setAttribute('aria-label', '交易类型');
    for (const [key, label] of Object.entries(typeNames)) type.append(new Option(label, key));
    type.value = state.type;
    type.addEventListener('change', () => { state.type = type.value; state.category = -1; render(); view.querySelector('select')?.focus(); });
    const category = el('select');
    category.setAttribute('aria-label', '交易分类');
    category.append(new Option('全部分类', '-1'));
    month.categories.forEach((item, index) => category.append(new Option(categoryName(item, index), String(index))));
    category.value = String(state.category);
    category.disabled = state.type === 'transfer';
    category.addEventListener('change', () => { state.category = Number(category.value); populate(); });
    filters.append(type, category);
    const list = el('ul', null, 'rows transactions');
    const result = el('p', null, 'quiet');
    result.setAttribute('role', 'status');
    if (!state.privacy) {
      const search = el('input');
      search.type = 'search';
      search.setAttribute('aria-label', '搜索交易');
      search.autocomplete = 'off';
      search.placeholder = '搜索摘要、账户或编号';
      search.value = state.query;
      search.addEventListener('input', () => { state.query = search.value; populate(); });
      controls.append(search);
    }
    controls.append(filters);
    view.append(el('h2', '交易明细'), controls, result, list);
    if (!state.privacy && month.pdfStatements?.length) {
      const originals = el('details', null, 'account-status');
      originals.append(el('summary', 'PDF 原始凭证索引'));
      for (const file of month.pdfStatements) originals.append(el('p',
        `${file.filename} · ${file.account || '微信渠道'} · ${file.startDate} 至 ${file.endDate}`, 'quiet'));
      view.append(originals);
    }
    populate();

    function populate() {
      const matching = state.transactions();
      result.textContent = matching.length ? `${matching.length} 笔交易` : '没有符合条件的交易。';
      list.replaceChildren();
      const fragment = document.createDocumentFragment();
      const ids = new Set((duplicates ?? []).flatMap(pair => [pair.left.id, pair.right.id]));
      for (const row of matching) fragment.append(transactionItem(row, ids));
      list.append(fragment);
    }
  }

  function transactionItem(row, duplicateIds) {
    const type = typeNames[txType(row)];
    const action = button(null, () => showDetail(row), 'row-action');
    const head = el('span', null, 'split');
    head.append(el('strong', row.description || type), el('span', amount(row.amountCents), 'figure'));
    const marks = [row.manual ? '补录' : '', row.referenceOnly ? '仅对账参考' : row.excluded ? '已排除' : row.phaseAction === 'edit' ? '已修正' : '',
      duplicateIds.has(row.id) ? '疑似重复' : ''];
    const sub = [row.date, row.account, row.toAccount, effectiveCategory(row), type, ...marks].filter(Boolean).join(' · ');
    action.append(head, el('small', sub));
    const item = el('li');
    item.append(action);
    return item;
  }

  function drillPage() {
    const drill = state.drill;
    const backLabel = `返回${pageNames[drill.fromPage] ?? '上一页'}`;
    view.append(el('h2', drill.label), button(backLabel, () => { const anchor = state.closeDrill(); render(false, anchor); }));
    for (const period of drill.periods) {
      const group = el('section', null, 'group drill-period');
      group.append(el('h3', period.month), el('p', coverageLabel(period), 'quiet'));
      if (period.accounts.length) group.append(el('p', `账户 ${period.accounts.join('、')}`, 'quiet'));
      const monthly = state.snapshot.months.find(item => item.month === period.month);
      const rows = state.rowsForPeriod(period);
      const refs = new Set(period.transactionIds);
      const pairs = (monthly?.crossSourceDuplicates ?? []).filter(pair => refs.has(pair.left.id) || refs.has(pair.right.id));
      const duplicateIds = new Set(pairs.flatMap(pair => [pair.left.id, pair.right.id]));
      if (period.duplicateCount) {
        const warning = el('details', null, 'duplicate-mark account-status');
        warning.append(el('summary', `有 ${period.duplicateCount} 对跨来源疑似重复`));
        for (const { left, right } of pairs) for (const side of [left, right]) {
          const related = state.rowById(side.id);
          const label = [side.date, side.sourceLabel, side.account, side.description].filter(Boolean).join(' · ');
          warning.append(related ? button(label, () => showDetail(related), 'row-action') : el('p', label, 'quiet'));
        }
        group.append(warning);
      }
      for (const balance of period.balances) group.append(fields([
        ['账户', balance.account], ['期末余额', amount(balance.closingCents)], ['状态', balanceNames[balance.closingStatus]],
      ], 'summary'));
      for (const holding of period.holdings) group.append(fields([
        ['持仓', holding.name], ['期末估值', amount(holding.marketValueCents)], ['估值日期', holding.valuationDate],
      ], 'summary'));
      if (rows.length) {
        const list = el('ul', null, 'rows transactions');
        list.append(...rows.map(row => transactionItem(row, duplicateIds)));
        group.append(list);
      } else if (!period.balances.length && !period.holdings.length) {
        const notes = { missing: '本期缺少可回查资料。', partial: '已提供资料中无匹配交易，完整月份仍待核实。', complete: '本期无匹配交易。' };
        group.append(el('p', notes[period.status], 'quiet'));
      }
      view.append(group);
    }
  }

  function clearDetail() {
    if (detail.open) detail.close();
    detailContent.replaceChildren();
  }

  function render(moveFocus = false, restoreAnchor = null) {
    const ready = Boolean(state.snapshot);
    $('#locked').hidden = ready;
    $('#unlocked').hidden = !ready;
    nav.hidden = !ready || state.privacy;
    const status = $('#snapshot-status');
    status.hidden = !ready || state.privacy;
    status.textContent = status.hidden ? '' : `${MODES[state.snapshot.mode]} · 快照 ${dateTime.format(new Date(state.snapshot.generatedAt))}`;
    view.replaceChildren();
    if (!ready) { monthPicker.replaceChildren(); return; }
    const privacy = $('#privacy');
    privacy.textContent = state.privacy ? '退出隐私模式' : '隐私模式';
    privacy.setAttribute('aria-pressed', String(state.privacy));
    monthPicker.hidden = state.privacy;
    if (state.privacy) {
      monthPicker.replaceChildren();
      view.append(el('h2', '隐私模式已开启'), el('p', '账本内容已遮罩。', 'quiet'));
      return;
    }
    if (!monthPicker.options.length) {
      monthPicker.replaceChildren(...state.snapshot.months.map(item => new Option(item.month, item.month)));
    }
    monthPicker.value = state.month;
    for (const link of nav.querySelectorAll('button')) {
      if (link.dataset.page === state.page) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
    ({ overview, categories, wallet, reports, planning, transactions })[state.page](state.current);
    if (restoreAnchor) {
      const target = restoreAnchor.key ? [...view.querySelectorAll('[data-anchor-key]')].find(node => node.dataset.anchorKey === restoreAnchor.key) : null;
      if (target) {
        const focusTarget = target.querySelector('summary, h4 button, h4') ?? target;
        if (focusTarget === target) target.tabIndex = -1;
        focusTarget.focus?.({ preventScroll: true });
        target.scrollIntoView?.({ block: 'center', behavior: 'instant' });
      } else if (Number.isFinite(restoreAnchor.scrollY)) {
        window.scrollTo?.(0, restoreAnchor.scrollY);
      }
    } else if (moveFocus) {
      const heading = view.querySelector('h2');
      heading.tabIndex = -1;
      heading.focus();
      window.scrollTo(0, 0);
    }
  }

  const fetchVault = async () => {
    const response = await fetch('./vault.enc.json', { cache: 'no-store' });
    if (!response.ok) throw new Error();
    return response.json();
  };
  let busy = false;
  vaultForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy) return;
    const submit = vaultForm.querySelector('button');
    const secret = passphraseInput.value;
    passphraseInput.value = '';
    if (!globalThis.crypto?.subtle) { feedback.textContent = '请通过 HTTPS 或本机预览打开手机站。'; return; }
    busy = true;
    submit.disabled = true;
    feedback.textContent = '正在解锁…';
    try {
      if (!await state.unlock(fetchVault(), secret)) { feedback.textContent = ''; return; }
      feedback.textContent = '';
      render(true);
    } catch {
      feedback.textContent = '无法解锁。请检查口令，或重新获取完整的手机站发布包。';
      passphraseInput.focus();
    } finally {
      busy = false;
      submit.disabled = false;
    }
  });
  monthPicker.addEventListener('change', () => { clearDetail(); expanded.clear(); asOfDate = undefined; state.setMonth(monthPicker.value); render(); });
  $('#privacy').addEventListener('click', () => { clearDetail(); state.setPrivacy(!state.privacy); render(); });
  $('#lock').addEventListener('click', () => { lock(); passphraseInput.focus(); });
  function lock() {
    state.lock();
    asOfDate = undefined;
    expanded.clear();
    clearDetail();
    vaultForm.reset();
    feedback.textContent = '';
    render();
  }
  detail.addEventListener('close', () => { if (!detail.open) detailContent.replaceChildren(); });
  window.addEventListener('pagehide', lock);
  for (const link of nav.querySelectorAll('button')) link.addEventListener('click', () => {
    if (state.drill) state.clearFilters();
    state.page = link.dataset.page;
    render(true);
  });

  const themeToggle = $('#theme-toggle');
  if (themeToggle) {
    const order = ['auto', 'light', 'dark'];
    const labels = { auto: '自动', light: '浅色', dark: '深色' };
    const applyTheme = mode => {
      const valid = order.includes(mode) ? mode : 'auto';
      if (valid === 'auto') delete document.documentElement.dataset.theme;
      else document.documentElement.dataset.theme = valid;
      themeToggle.textContent = labels[valid];
      try { localStorage.setItem('pfa_mobile_theme', valid); } catch {}
    };
    let saved = 'auto';
    try { saved = localStorage.getItem('pfa_mobile_theme') || 'auto'; } catch {}
    applyTheme(saved);
    themeToggle.addEventListener('click', () => {
      const current = document.documentElement.dataset.theme || 'auto';
      applyTheme(order[(order.indexOf(current) + 1) % order.length]);
    });
  }

  mountMobileUpdates({ button: $('#check-update'), status: $('#offline'), state, passphraseInput, isUnlocking: () => busy });
}

if (typeof document !== 'undefined') mount();
