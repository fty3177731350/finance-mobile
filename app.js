import { decryptVault, MODES } from './vault.js';
import { createFutureState, jumpDate, mountFuture, releaseFutureState } from './future-panel.js';
import { futureHeader } from './future-views.js';
import { adjacentMonth, assetClassLabels, chronological, forecastView, overviewDrill, planningSections,
  matchesTransaction, merchantRanking, researchSections, reviewTags, reviewText, selectedTransactions, transactionMoment } from './finance-views.js';
import { comparisonDrill, coverageLabel } from './comparison-views.js';
import { asOfAtDate, balanceSections, bridgeSections, cashStatementSections, statementTone, transferFields } from './management-views.js';
import { attributionPanel, bridgeWaterfall, cashFlowPanel, categoryPanel, chartElement, coreAssetsPanel, impactPanel, impactTeaser, incomePanel, merchantPanel, spendingCalendar,
  netWorthChart, overviewEvidence, overviewPanel, personalPlanPanel, signalIcon, transactionLine, trendChart, walletPanel } from './charts.js';

const money = new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' });
const dateTime = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' });
const typeNames = { all: '全部类型', expense: '支出', income: '收入', transfer: '转账' };
const statusNames = { pending: '待核实', confirmed: '已核对并保留原账', corrected: '已修正' };
const balanceNames = { verified: '已核实', estimated: '推算', unverified: '待核实' };
const reportNames = { impact: '消费风铃', attribution: '跨月归因', income: '收支与现金流', balance: '资产负债' };
const analysisNames = { impact: reportNames.impact, attribution: reportNames.attribution, calendar: '消费日历',
  merchants: '商户穿透', insights: '投入结构与生物钟', yearReview: '半年与年度回顾', income: '三张报表' };
export const mobileHubs = { overview: '总览', flow: '账流', analysis: '分析', assets: '资产', future: '未来' };
const pageNames = { ...mobileHubs, transactions: '全部流水' };
const flowNames = { categories: '分类占比', calendar: '消费日历', merchants: '商户榜', transactions: '全部流水' };
const emptySearch = () => ({ scope: 'month', includeExcluded: '', category: '', startDate: '', endDate: '', minCents: null, maxCents: null, reviewTag: '' });
const revisionNames = { edit: '修正', exclude: '排除', undo: '撤销', delete: '删除' };
const sourceNames = { manual: '手工补录', bank: '银行 PDF', wechat: '微信支付 PDF' };
const classificationNames = { manual: '人工确认', bee: '蜜蜂原分类', merchant: '商户规则', original: '原始分类' };
const offsetNames = { refund: '退款', aa: 'AA 回款', reimbursement: '报销', receivable: '应收回款' };
const txType = row => row.kind === 'transfer' ? 'transfer' : row.amountCents < 0 ? 'expense' : 'income';
const effectiveCategory = row => row.categoryParent && !row.categoryChild && row.kind !== 'transfer' ?
  `${row.categoryParent}·未细分` : row.category || '未分类';
export const displayAmount = (cents, privacy) => cents == null ? '待核实' : privacy ? '¥••••' : money.format(cents / 100);
const displayRatio = (value, privacy) => value == null ? '—' : privacy ? '••••' : `${(value * 100).toFixed(1)}%`;

export function createVaultState(decrypt = decryptVault) {
  let snapshot = null;
  let simulation = null;
  function discard() {
    releaseFutureState(simulation);
    simulation = null;
  }
  let rowsById = new Map();
  const filters = new Map();
  let epoch = 0;
  const state = {
    month: '', page: 'overview', report: 'income', privacy: false, type: 'all', category: -1, query: '',
    basis: 'net', metric: 'amountCents', drill: null, manualMonth: false,
    flow: 'categories', asset: 'core', merchantScope: 'month', search: emptySearch(),
    selectHub(key) {
      if (!Object.hasOwn(mobileHubs, key)) return;
      state.drill = null;
      state.page = key;
      if (key === 'analysis') state.report = 'impact';
    },
    merchantRows() {
      if (!snapshot || state.privacy) return [];
      const rows = state.merchantScope === 'all' ? [...rowsById.values()] : state.current?.transactions ?? [];
      return merchantRanking(rows);
    },
    get snapshot() { return snapshot; },
    get simulation() { return simulation; },
    beginSimulation() {
      if (!snapshot || state.privacy) return null;
      return simulation ??= createFutureState();
    },
    get current() { return snapshot?.months.find(item => item.month === state.month) ?? null; },
    async unlock(envelope, secret) {
      const attempt = ++epoch;
      const vault = await envelope;
      if (attempt !== epoch) return false;
      const decoded = await decrypt(vault, secret);
      if (attempt !== epoch) return false;
      snapshot = decoded;
      rowsById = new Map(decoded.months.flatMap(month => month.transactions.map(row => [row.id, row])));
      state.setMonth(decoded.months[0].month, false);
      return true;
    },
    lock() {
      epoch++;
      discard();
      snapshot = null;
      rowsById.clear();
      filters.clear();
      Object.assign(state, { month: '', page: 'overview', report: 'income', privacy: false,
        manualMonth: false, basis: 'net', metric: 'amountCents', flow: 'categories', asset: 'core', merchantScope: 'month' });
      state.clearFilters();
    },
    clearFilters() { Object.assign(state, { type: 'all', category: -1, query: '', drill: null, search: emptySearch() }); },
    setMonth(month, manual = true) {
      if (!snapshot || !adjacentMonth(month, 0)) return;
      discard();
      if (state.month) filters.set(state.month, { type: state.type, category: state.category, query: state.query, search: { ...state.search } });
      if (state.drill) state.closeDrill();
      state.month = month;
      state.manualMonth = manual;
      state.clearFilters();
      Object.assign(state, filters.get(month));
    },
    setPrivacy(value) {
      discard();
      state.privacy = value;
      if (value) { state.query = ''; state.search = emptySearch(); filters.clear(); }
    },
    rowById(id) { return rowsById.get(id); },
    filterCategory(type, index) { Object.assign(state, { type, category: index, drill: null, page: 'transactions', query: '' }); },
    openDrill(drill, anchor = null) { state.drill = { ...drill, fromPage: state.page, anchor }; state.page = 'transactions'; },
    closeDrill() { const anchor = state.drill?.anchor ?? null; state.page = state.drill.fromPage; state.drill = null; return anchor; },
    rowsForPeriod(period) { return period.transactionIds.map(id => rowsById.get(id)).filter(Boolean); },
    transactions() {
      const month = state.current;
      if (!month) return [];
      if (state.drill) return state.drill.periods.flatMap(state.rowsForPeriod);
      const source = state.search.scope === 'all' ? [...rowsById.values()] : month.transactions;
      const filters = { ...state.search, type: state.type, query: state.privacy ? '' : state.query };
      return source.filter(row => (state.search.includeExcluded === '1' || (!row.excluded && !row.referenceOnly)) &&
        (state.category === -1 || (!row.excluded && row.kind !== 'transfer' &&
        row.category === month.categories[state.category]?.name)) && matchesTransaction(row, filters));
    },
  };
  return state;
}

export function detailFields(row, privacy) {
  const amount = value => displayAmount(value, privacy);
  const fields = [['类型', typeNames[txType(row)]], ['金额', amount(row.amountCents)]];
  if (!privacy) fields.push(['日期', transactionMoment(row)], ['账户', row.account], ['转入账户', row.toAccount],
    ['标准商户', row.canonicalMerchant], ['事后复盘', reviewText(row.review)], ['复盘时间', row.review?.reviewedAt],
    ['拆分明细', row.splits?.map(part => part.category + ' ' + amount(part.amountCents)).join(' · ')],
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
  if (privacy) return [{ title: '账本内容已遮罩', fields: [['金额', '¥••••']] }];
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

export function mountPrivacyShield({ mask, lock }, { window, document } = globalThis) {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || document.visibilityState === 'hidden') mask();
  });
  window.addEventListener('blur', mask);
  window.addEventListener('pagehide', lock);
}

export function mountMobileUpdates({ button, status, state, passphraseInput, isUnlocking, beforeReload = () => state.lock?.() }, { window, document, navigator } = globalThis) {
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
    beforeReload();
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
  let asOfDate;
  let overviewReturn;
  let disposeFuture;
  let inactivity;
  let idleUntil = 0;

  function expireSession() {
    if (!state.snapshot || !idleUntil || Date.now() < idleUntil) return false;
    lock();
    return true;
  }
  function resetInactivity() {
    if (expireSession() || !state.snapshot || state.privacy) return;
    clearTimeout(inactivity);
    idleUntil = Date.now() + 5 * 60_000;
    inactivity = setTimeout(lock, 5 * 60_000);
    inactivity.unref?.();
  }
  for (const event of ['pointerdown', 'keydown', 'input', 'touchstart', 'scroll']) {
    document.addEventListener(event, resetInactivity, { passive: true, capture: true });
  }
  // A suspended browser can postpone timers until the first foreground event.
  window.addEventListener('pageshow', expireSession);
  window.addEventListener('focus', expireSession);
  document.addEventListener('visibilitychange', expireSession);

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
      const tone = statementTone(title, value);
      pair.append(el('dt', title), el('dd', value, tone + (title === '金额' ? ' figure' : '')));
      list.append(pair);
    }
    return list;
  }

  const amount = cents => displayAmount(cents, state.privacy);
  

  function table({ headers, rows }) {
    const wrapper = el('div', null, 'table-scroll');
    const grid = el('table', null, headers[0] === '活动' ? 'cash-statement' : headers.length === 2 ? 'point-totals' : '');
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
      row.forEach((value, index) => line.append(el('td', value, index ? statementTone(headers[index] + row[0], value) : '')));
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
    const report = month.reports ?? {};
    const summary = month.summary;
    const checklist = month.closeChecklist ?? report.closeChecklist;
    view.append(el('h2', '本月总览', 'sr-only'));
    const pending = report.inbox;
    if (pending?.count) {
      const jump = button('待处理 ' + pending.count + ' 项 · ' + pending.first.title, () => {
        const rows = chronological(state.rowsForPeriod(pending.first));
        if (rows.length) return openRows(pending.first.title, rows, 'pending');
        if (pending.first.kind === 'balance') { state.selectHub('assets'); state.asset = 'wallet'; render(true); }
        else {
          const card = view.querySelector('[data-checklist]');
          if (card) { card.open = true; card.querySelector('summary').focus(); }
        }
      }, 'pending-jump control');
      jump.dataset.anchorKey = 'pending';
      view.append(jump);
    }
    if (pending?.close?.completed) view.append(el('p', '本月核对已完成 · ' + dateTime.format(new Date(pending.close.completedAt)), 'quiet'));
    const period = state.snapshot.future?.periods.find(p => p.month === month.month);
    appendChart(overviewPanel(month.overview, { amount, manual: state.manualMonth, today: new Date(),
      prediction: period && futureHeader(period, period.summary, { compact: true, manual: state.manualMonth }) }));
    appendChart(impactTeaser(report.lifeImpact));
    const trends = (state.snapshot.trends ?? []).filter(row => row.month <= month.month);
    if (trends.length > 1) {
      const box = el('details', null, 'group');
      box.append(el('summary', '收支与净资产趋势'));
      appendChart(trendChart(trends, { amount, limit: 6 }), box);
      appendChart(netWorthChart(trends, { amount, limit: 6 }), box);
      view.append(box);
    }
    if (checklist) {
      const card = el('details', null, 'group');
      card.dataset.checklist = '';
      card.append(el('summary', '月结清单'), el('p', checklist.nextAction, 'quiet'));
      const hints = el('ul', null, 'notes');
      for (const row of checklist.groups) hints.append(el('li', `${row.parentGroup} · ${row.nextAction}`));
      card.append(hints);
      if (checklist.crossSourceDuplicateCount) card.append(button(
        `查看 ${checklist.crossSourceDuplicateCount} 对跨来源疑似重复`, () => {
          state.clearFilters();
          state.page = 'flow';
          state.flow = 'transactions';
          render(true);
        }));
      view.append(card);
    }
    const transfers = transferFields(summary.transfers ?? report.cashFlow?.transfers, { amount });
    if (transfers.length || month.unverified?.length) {
      const box = el('details', null, 'group');
      box.append(el('summary', '划转与核对提示'));
      if (transfers.length) box.append(fields(transfers, 'summary'));
      const reminders = el('ul', null, 'notes');
      for (const text of month.unverified ?? []) reminders.append(el('li', text));
      box.append(reminders);
      view.append(box);
    }
  }

  function switcher(choices, active, onSelect, label, icons = false) {
    const controls = el('div', null, icons ? 'report-tabs' : Object.keys(choices).length > 2 ? 'segment-tabs flow-tabs' : 'segment-tabs');
    controls.setAttribute('role', 'group');
    controls.setAttribute('aria-label', label);
    for (const [key, caption] of Object.entries(choices)) {
      const control = button(null, () => {
        onSelect(key);
        render();
        view.querySelector(`[data-tab="${key}"]`)?.focus({ preventScroll: true });
      });
      control.dataset.tab = key;
      control.setAttribute('aria-pressed', String(key === active));
      if (icons) appendChart(signalIcon(key), control);
      control.append(el('span', caption));
      controls.append(control);
    }
    view.append(controls);
  }

  let categoryType = 'expense';
  function categories(month) {
    view.append(el('h2', '收支分类'));
    switcher({ expense: '支出去向', income: '收入来源' }, categoryType, key => { categoryType = key; }, '收支方向');
    appendChart(categoryPanel(month, { amount, type: categoryType, basis: 'net' }));
    if (categoryType === 'expense' && month.transactions.some(row => !row.excluded && row.kind !== 'transfer' &&
        row.amountCents < 0 && row.classificationBasis === 'original' && !row.categoryChild)) {
      view.append(el('p', '分类过宽时，可在电脑端「账本 → 交易与商户规则」调整后重新同步。', 'quiet'));
    }
  }

  function wallet(month) {
    view.append(el('h2', '账户月结'));
    const reconciled = month.reports?.cashFlow?.reconciliation ?? [];
    const legacy = { verifiedLiquidAssetCents: month.reports?.balance?.verifiedLiquidAssetCents,
      cards: reconciled.filter(row => row.balanceRole === 'tracked' && row.liquid && row.closingCents != null)
        .map(row => ({ ...row, title: row.account, kind: 'bank' })) };
    appendChart(walletPanel(month.reports?.wallet ?? legacy, { amount }));
    if (month.evidence?.length || month.walletClose?.sourceName) {
      const sources = el('details', null, 'group');
      sources.append(el('summary', '查看对账凭证'));
      if (month.walletClose?.sourceName) sources.append(el('p', month.walletClose.sourceName, 'quiet'));
      for (const item of month.evidence ?? []) sources.append(el('p', `${item.filename} · ${item.sourceLabel}`, 'quiet'));
      view.append(sources);
    }
  }

  function openRows(label, rows, key) {
    const byMonth = new Map();
    for (const row of chronological(rows)) {
      const month = row.date.slice(0, 7);
      if (!byMonth.has(month)) byMonth.set(month, []);
      byMonth.get(month).push(row.id);
    }
    const periods = [...byMonth].map(([month, transactionIds]) => {
      const entry = state.snapshot.months.find(item => item.month === month);
      return [month, { ...entry?.reports?.coverage, accounts: [], transactionIds }];
    });
    state.openDrill({ ...comparisonDrill(label, periods), flat: true }, { key, scrollY: window.scrollY });
    render(true);
  }

  function openSelection(pick) {
    const month = state.current;
    const [kind, key] = pick.dataset.pick.split(':');
    if (kind === 'merchant' || kind === 'attribution') {
      const row = kind === 'merchant' ? state.merchantRows()[Number(key)] :
        month.comparison?.attribution?.components.find(item => item.key === key);
      if (row) openRows(row.merchant ?? row.label, state.rowsForPeriod(row), pick.dataset.anchorKey);
      return;
    }
    const target = selectedTransactions(month, pick.dataset.pick, state.privacy);
    if (!target) return;
    const coverage = month.comparison?.months?.find(row => row.month === month.month);
    const ids = new Set(target.rows.map(row => row.id));
    const duplicates = (month.crossSourceDuplicates ?? []).filter(pair => ids.has(pair.left.id) || ids.has(pair.right.id));
    const drill = comparisonDrill(target.label, [[month.month, { status: coverage?.status ?? 'partial',
      cutoffDate: coverage?.cutoffDate, transactionIds: [...ids], duplicateCount: duplicates.length }]]);
    state.openDrill({ ...drill, flat: true }, { key: pick.dataset.anchorKey, scrollY: window.scrollY });
    render(true);
  }

  function openOverview(target) {
    const overview = state.current?.overview;
    if (!overview) return;
    const key = target.dataset.overview;
    const anchor = { key: target.dataset.anchorKey, scrollY: window.scrollY };
    if (key === 'latest') return selectMonth(overview.latestActiveMonth);
    if (key === 'assets' || key === 'cash') {
      $('#detail-title').textContent = key === 'assets' ? '净资产依据' : '现金核实依据';
      detailContent.replaceChildren();
      appendChart(overviewEvidence(overview, key, { amount }), detailContent);
      detail.showModal();
      return;
    }
    const action = overview.action;
    if (key === 'action') {
      if (action.kind === 'checklist') {
        const checklist = view.querySelector('[data-checklist]');
        if (checklist) { checklist.open = true; checklist.querySelector('summary').focus(); }
        return;
      }
      if (action.kind === 'impact' || action.kind === 'balance') {
        overviewReturn = { anchor, report: state.report };
        state.page = 'analysis';
        state.report = action.kind;
        render(true);
        return;
      }
    }
    const spec = key === 'action' ? { month: overview.month, label: action.text, cell: { ...overview.flow.coverage,
      transactionIds: action.transactionIds.filter(id => state.rowById(id)), duplicateCount: action.kind === 'duplicate' ? 1 : 0 } } :
      overviewDrill(overview, key, state.manualMonth);
    if (!spec) return;
    const rows = chronological(state.rowsForPeriod(spec.cell));
    const drill = comparisonDrill(spec.label, [[spec.month, { ...spec.cell, transactionIds: rows.map(row => row.id) }]]);
    state.openDrill({ ...drill, flat: true, issue: key === 'action' && action.kind === 'issue' ? action : null }, anchor);
    render(true);
  }

  view.addEventListener('click', event => {
    if (!state.snapshot || state.privacy) return;
    const target = event.target.closest('button');
    if (!target) return;
    if (target.dataset.openFuture) {
      const destination = target.dataset.burnMonth || state.month;
      const period = state.snapshot.future?.periods.find(p => p.month === destination);
      if (!period) return;
      overviewReturn = { anchor: { key: target.dataset.anchorKey, scrollY: window.scrollY }, report: state.report,
        month: state.month, manual: state.manualMonth };
      if (destination !== state.month) state.setMonth(destination);
      state.selectHub('future');
      const draft = state.beginSimulation();
      Object.assign(draft, createFutureState(), { date: jumpDate(period.summary, target.dataset.openFuture) });
      render(true);
      if (target.dataset.openFuture === 'budget') {
        const explanation = view.querySelector('[data-burn] details');
        if (explanation) explanation.open = true;
      } else view.querySelector('[data-selected-date]')?.scrollIntoView?.({ block: 'center' });
      return;
    }
    if (target.dataset.overview) return openOverview(target);
    if (target.hasAttribute('data-open-impact')) {
      overviewReturn = { anchor: { key: 'teaser', scrollY: window.scrollY }, report: state.report };
      state.page = 'analysis';
      state.report = 'impact';
      render(true);
    } else if (target.dataset.pick) openSelection(target);
    else if (target.dataset.transaction) {
      const row = state.rowById(Number(target.dataset.transaction));
      if (row) showDetail(row);
    }
  });

  function showDetail(row) {
    $('#detail-title').textContent = '交易详情';
    detailContent.replaceChildren(fields(detailFields(row, state.privacy), 'detail-fields'), el('h3', '原始导入记录'),
      fields(sourceFields(row.original, state.privacy), 'detail-fields'));
    if (row.financialEvent && !state.privacy) {
      const section = el('section', null, 'correction');
      section.append(el('h3', '数字与来源解释'), el('p', row.financialEvent.title));
      for (const source of row.financialEvent.sources) {
        const sourceRow = state.rowById(source.rowId);
        const role = source.role === 'primary' ? '主记录' : source.role === 'evidence' ? '仅作佐证' : offsetNames[source.kind];
        const text = [role, source.date, source.description, amount(source.amountCents)].join(' · ');
        section.append(sourceRow && sourceRow.id !== row.id ? button(text, () => showDetail(sourceRow), 'row-action') : el('p', text));
      }
      detailContent.append(section);
    }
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
    view.append(el('h2', reportNames[state.report] ?? analysisNames[state.report] ?? '现金流量表', 'sr-only'));
    if (!month.reports) { view.append(el('p', '请重新导出账本以查看三表。', 'quiet')); return; }
    const statements = ['income', 'balance', 'cashFlow'].includes(state.report);
    switcher(analysisNames, statements ? 'income' : state.report, key => { state.report = key; }, '月度报表', true);
    if (statements) switcher({ statementIncome: '收支表', balance: '资产负债表', cashFlow: '现金流量表' },
      state.report === 'income' ? 'statementIncome' : state.report, key => { state.report = key === 'statementIncome' ? 'income' : key; }, '三张报表');
    if (state.report === 'calendar') return appendChart(spendingCalendar(month, { amount }));
    if (state.report === 'merchants') {
      switcher({ month: '当前月', all: '全部月份' }, state.merchantScope, key => { state.merchantScope = key; }, '商户范围');
      return appendChart(merchantPanel(state.merchantRows(), { amount }));
    }
    if (['insights', 'yearReview'].includes(state.report)) return futurePanel(state.report);
    const management = month.reports.management;
    const options = { amount, privacy: state.privacy, baseline: month.reports.isBaseline };
    if (state.report === 'cashFlow') {
      if (month.reports.cashFlow?.statement) {
        appendChart(cashFlowPanel(month.reports.cashFlow, options));
        renderSections(cashStatementSections(month.reports.cashFlow.statement, options));
      }
      return renderSections(reportSections(month.reports, 'cashFlow', false));
    }
    if (state.report === 'attribution') {
      appendChart(attributionPanel(month.comparison?.attribution, options));
      return;
    }
    if (state.report === 'impact') {
      appendChart(impactPanel(month.reports.lifeImpact, options));
      return;
    }
    if (state.report === 'income') {
      switcher({ net: '个人净负担', original: '原账口径' }, state.basis, key => { state.basis = key; }, '统计口径');
      appendChart(incomePanel(month, { ...options, basis: state.basis }));
      const net = month.reports.spending?.net;
      if (net) {
        const box = el('details', null, 'group');
        box.append(el('summary', '净消费与回款'), fields([['可支配收入', amount(net.disposableIncomeCents)],
          ['个人净消费', amount(net.expenseCents)], ['结余', amount(net.netCents)]], 'summary'));
        for (const item of [...net.offsets.filter(row => row.count), ...net.tags]) {
          box.append(button(`${item.name} · ${amount(item.amountCents)}`, () => {
            const coverage = month.comparison?.months?.find(row => row.month === month.month);
            const rows = chronological(state.rowsForPeriod(item));
            const drill = comparisonDrill(item.name, [[month.month, { ...coverage, transactionIds: rows.map(row => row.id) }]]);
            state.openDrill({ ...drill, flat: true }, { scrollY: window.scrollY, netOpen: true });
            render(true);
          }, 'row-action'));
        }
        box.dataset.netDetails = '';
        view.append(box);
      }
      if (month.reports.cashFlow?.statement) {
        appendChart(cashFlowPanel(month.reports.cashFlow, options));
        const detail = el('details', null, 'group');
        detail.append(el('summary', '现金流量表与账户勾稽'));
        view.append(detail);
        renderSections(cashStatementSections(month.reports.cashFlow.statement, options), detail);
        renderSections(reportSections(month.reports, 'cashFlow', false).slice(1), detail);
      }
      return;
    }
    if (state.report === 'balance' && management) {
      const monthEnd = management.asOfBalance.dates.selected;
      const bar = el('div', null, 'as-of-bar');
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
      appendChart(bridgeWaterfall(bridge, options));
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

  function flowPage(month) {
    view.append(el('h2', '账流', 'sr-only'));
    switcher(flowNames, state.flow, key => { state.flow = key; }, '账流视图');
    if (state.flow === 'categories') return categories(month);
    if (state.flow === 'calendar') return appendChart(spendingCalendar(month, { amount }));
    if (state.flow === 'merchants') {
      switcher({ month: '当前月', all: '全部月份' }, state.merchantScope, key => { state.merchantScope = key; }, '商户范围');
      appendChart(merchantPanel(state.merchantRows(), { amount }));
      return;
    }
    transactions(month);
  }

  function assets(month) {
    view.append(el('h2', '资产', 'sr-only'));
    switcher({ core: '核心资产与负债', wallet: '账户月结' }, state.asset, key => { state.asset = key; }, '资产视图');
    if (state.asset === 'wallet') wallet(month);
    else appendChart(coreAssetsPanel(month, state.snapshot.latestPortfolio, { amount }));
  }

  function futurePanel(tab) {
    const draft = state.beginSimulation();
    if (!draft) return;
    if (tab) draft.tab = tab;
    else if (['insights', 'yearReview'].includes(draft.tab)) draft.tab = 'liquidity';
    const host = el('div', null, 'ft-host');
    view.append(host);
    disposeFuture = mountFuture(host, { bundle: state.snapshot.future, month: state.month, state: draft, navigate: () => render(false) });
  }

  function planning(month) {
    view.append(el('h2', '未来决策', 'sr-only'));
    futurePanel();
    const plan = el('details', null, 'group');
    plan.append(el('summary', '我的规划与目标进度'));
    appendChart(personalPlanPanel(month, { amount }), plan);
    view.append(plan, el('p', '手机端为离线只读看板。试算只在解锁期间有效，5 分钟无操作将自动锁定。请在电脑端编辑规划。', 'quiet'));
  }

  function transactions(month) {
    if (state.drill) { drillPage(); return; }
    const controls = el('div', null, 'filter flow-filter');
    const filters = el('div', null, 'filter-row');
    const list = el('ul', null, 'rows transactions');
    const result = el('p', null, 'quiet');
    result.setAttribute('role', 'status');
    const search = el('input');
    search.type = 'search';
    search.setAttribute('aria-label', '搜索交易');
    search.autocomplete = 'off';
    search.placeholder = '搜索商户、账户、摘要或编号';
    search.value = state.query;
    search.addEventListener('input', () => { state.query = search.value; populate(); });
    controls.append(search);
    function select(label, values, value, change) {
      const control = el('select');
      control.setAttribute('aria-label', label);
      for (const [key, text] of values) control.append(new Option(text, key));
      control.value = value;
      control.addEventListener('change', () => { change(control.value); populate(); });
      filters.append(control);
      return control;
    }
    select('查询范围', [['month', '当前月'], ['all', '全部月份']], state.search.scope, key => {
      state.search.scope = key;
      state.search.category = '';
      state.category = -1;
      render();
    });
    select('交易类型', Object.entries(typeNames), state.type, key => { state.type = key; state.category = -1; });
    const periods = state.search.scope === 'all' ? state.snapshot.months : [month];
    const categories = [...new Set(periods.flatMap(period => period.transactions.flatMap(row =>
      [row.category, row.categoryParent, ...(row.splits ?? []).flatMap(part => [part.category, part.category.split(' / ')[0]])])))].filter(Boolean)
      .sort((a, b) => a.localeCompare(b, 'zh-CN'));
    select('交易分类', [['', '全部分类'], ...categories.map(name => [name, name])], state.search.category, key => {
      state.search.category = key; state.category = -1;
    });
    select('复盘标签', [['', '全部复盘标签'], ...Object.entries(reviewTags)], state.search.reviewTag, key => { state.search.reviewTag = key; });
    select('统计范围', [['', '有效流水'], ['1', '含已排除与参考']], state.search.includeExcluded, key => { state.search.includeExcluded = key; });
    function range(key, label, date = false) {
      const field = el('label', label);
      const input = el('input');
      const value = state.search[key];
      input.type = date ? 'date' : 'text';
      input.autocomplete = 'off';
      if (!date) input.inputMode = 'decimal';
      input.value = date ? value : value == null ? '' : (value / 100).toFixed(2);
      input.addEventListener('input', () => {
        const raw = input.value.trim();
        state.search[key] = date ? raw : !raw ? null : /^\d+(?:\.\d{0,2})?$/u.test(raw) ? Math.round(Number(raw) * 100) : NaN;
        populate();
      });
      field.append(input);
      filters.append(field);
    }
    range('startDate', '起始日期', true);
    range('endDate', '结束日期', true);
    range('minCents', '最低金额（元）');
    range('maxCents', '最高金额（元）');
    const reset = button('清空筛选', () => { state.clearFilters(); render(); });
    controls.append(filters, reset);
    const more = button('再显示 60 笔', () => { limit += 60; populate(false); });
    view.append(controls, result, list, more);
    const duplicates = periods.flatMap(item => item.crossSourceDuplicates ?? []);
    if (duplicates.length) {
      renderSections([{ title: '跨来源疑似重复', note: '在电脑端「账本 → 待处理」核对。', children:
        duplicates.map((pair, index) => ({ title: '疑似重复 ' + (index + 1) + ' · ' + amount(pair.amountCents),
          fields: [pair.left, pair.right].map((side, i) => ['记录 ' + (i + 1),
            [side.date, side.sourceLabel, side.account, side.description, side.filename].filter(Boolean).join(' · ')]) })) }]);
    }
    const rules = state.snapshot.merchantRules ?? [];
    if (rules.length) renderSections([{ title: '已保存商户规则', children: rules.map(rule => ({ title: rule.merchant,
      fields: [['目标分类', rule.category], ['影响笔数', rule.count], ['方式', rule.mode === 'auto' ? '自动归类' : '建议']] })) }]);
    if (month.pdfStatements?.length) {
      const originals = el('details', null, 'account-status');
      originals.append(el('summary', 'PDF 原始凭证索引'));
      for (const file of month.pdfStatements) originals.append(el('p',
        `${file.filename} · ${file.account || '微信渠道'} · ${file.startDate} 至 ${file.endDate}`, 'quiet'));
      view.append(originals);
    }
    let limit = 60;
    const duplicateIds = new Set(duplicates.flatMap(pair => [pair.left.id, pair.right.id]));
    populate();
    function populate(reset = true) {
      if (reset) limit = 60;
      const { startDate, endDate, minCents, maxCents } = state.search;
      const invalid = startDate && endDate && startDate > endDate || [minCents, maxCents].some(n => n != null && !Number.isSafeInteger(n)) ||
        minCents != null && maxCents != null && minCents > maxCents;
      const matching = invalid ? [] : state.transactions();
      result.textContent = invalid ? '请检查日期和金额范围，金额最多两位小数。' : matching.length ?
        matching.length + ' 笔交易 · 超值 ' + matching.filter(row => row.review?.satisfaction === 'great_value').length +
        ' 笔 · 后悔 ' + matching.filter(row => row.review?.satisfaction === 'regret').length + ' 笔' : '没有符合条件的交易。';
      list.replaceChildren();
      const fragment = document.createDocumentFragment();
      for (const row of matching.slice(0, limit)) fragment.append(transactionItem(row, duplicateIds));
      list.append(fragment);
      more.hidden = matching.length <= limit;
    }
  }

  function transactionItem(row, duplicateIds) {
    return chartElement(transactionLine(row, { amount, privacy: state.privacy, flagged: duplicateIds.has(row.id) }));
  }

  function drillPage() {
    const drill = state.drill;
    const backLabel = `返回${pageNames[drill.fromPage] ?? '上一页'}`;
    const top = el('div', null, 'drill-heading');
    top.append(button(backLabel, () => { const anchor = state.closeDrill(); render(false, anchor); }), el('h2', drill.label));
    view.append(top);
    if (drill.issue) {
      view.append(el('p', drill.issue.detail + ' 请在电脑端「差异核对」处理。', 'quiet'));
      for (const row of drill.issue.evidence) view.append(fields([['来源', row.source], ['日期', row.date],
        ['摘要', row.description], ['金额', amount(row.amountCents)]], 'summary'));
    }
    for (const period of drill.periods) {
      const group = el('section', null, 'group drill-period');
      if (drill.flat) group.append(el('p', `${period.month} · ${coverageLabel(period)} · ${period.transactionIds.length} 笔 · 按时间先后排列`, 'quiet'));
      else group.append(el('h3', period.month), el('p', coverageLabel(period), 'quiet'));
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
      } else if (!period.balances.length && !period.holdings.length && !drill.issue) {
        const notes = { missing: '本期缺少可回查资料。', partial: '已提供资料中无匹配交易，完整月份仍待核实。', complete: '本期无匹配交易。' };
        group.append(el('p', notes[period.status], 'quiet'));
      }
      view.append(group);
    }
  }

  function clearDetail() {
    if (detail.open) detail.close();
    $('#detail-title').textContent = '交易详情';
    detailContent.replaceChildren();
  }

  function returnToOverview() {
    const origin = overviewReturn;
    overviewReturn = null;
    if (origin.month && origin.month !== state.month) state.setMonth(origin.month, origin.manual);
    state.page = 'overview';
    state.report = origin.report;
    render(false, origin.anchor);
  }

  function render(moveFocus = false, restoreAnchor = null) {
    disposeFuture?.();
    disposeFuture = null;
    const ready = Boolean(state.snapshot);
    $('#locked').hidden = ready;
    $('#unlocked').hidden = !ready;
    $('#ledger-controls').hidden = !ready;
    nav.hidden = !ready || state.privacy;
    const status = $('#snapshot-status');
    status.hidden = !ready || state.privacy;
    status.textContent = status.hidden ? '' : `${MODES[state.snapshot.mode]} · 快照 ${dateTime.format(new Date(state.snapshot.generatedAt))}`;
    view.replaceChildren();
    const privacy = $('#privacy');
    privacy.textContent = state.privacy ? '退出隐私模式' : '隐私';
    privacy.setAttribute('aria-pressed', String(state.privacy));
    const coverage = $('#coverage-status');
    coverage.hidden = $('#month-wrap').hidden = !ready || state.privacy;
    if (!ready || state.privacy) {
      coverage.textContent = '';
      monthPicker.replaceChildren();
      nav.querySelector('[aria-current]')?.removeAttribute('aria-current');
      if (!ready) return;
      view.append(el('h2', '隐私模式已开启'), el('p', '账本内容已遮罩。', 'quiet'));
      return;
    }
    const month = state.current;
    const flow = month?.overview?.flow;
    const assetDate = month?.overview?.assets.date;
    const scope = flow?.coverage ?? month?.reports?.coverage;
    coverage.textContent = '收支' + coverageLabel(scope) +
      (scope?.status === 'complete' && scope.cutoffDate ? ' · 截至 ' + scope.cutoffDate : '') +
      (assetDate ? ' · 资产 ' + assetDate : '');
    const months = [...new Set([state.month, ...state.snapshot.months.map(item => item.month)])].sort().reverse();
    monthPicker.replaceChildren(...months.map(key => new Option(key, key)));
    monthPicker.value = state.month;
    $('#month-prev').disabled = !adjacentMonth(state.month, -1);
    $('#month-next').disabled = !adjacentMonth(state.month, 1);
    for (const link of nav.querySelectorAll('button')) {
      if (link.dataset.page === (state.drill?.fromPage ?? state.page)) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
    if (overviewReturn && ['analysis', 'future'].includes(state.page)) view.append(button('返回概览', returnToOverview, 'control overview-return'));
    if (month) ({ overview, flow: flowPage, analysis: reports, assets, future: planning, transactions })[state.page](month);
    else {
      const latest = state.snapshot.months[0].overview?.latestActiveMonth ?? state.snapshot.months[0].month;
      view.append(el('h2', state.month + ' · 缺资料'), el('p', '该月不在本次快照范围内。', 'quiet'),
        button('返回 ' + latest, () => selectMonth(latest)));
      if (state.page === 'assets') appendChart(coreAssetsPanel({ month: state.month }, state.snapshot.latestPortfolio, { amount }));
    }
    if (restoreAnchor) {
      if (restoreAnchor.netOpen && view.querySelector('[data-net-details]')) view.querySelector('[data-net-details]').open = true;
      const target = restoreAnchor.key ? [...view.querySelectorAll('[data-anchor-key]')].find(node => node.dataset.anchorKey === restoreAnchor.key) : null;
      target?.focus?.({ preventScroll: true });
      if (Number.isFinite(restoreAnchor.scrollY)) window.scrollTo?.(0, restoreAnchor.scrollY);
      else target?.scrollIntoView?.({ block: 'center', behavior: 'instant' });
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
  let unlockVersion = 0;
  vaultForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy) return;
    const submit = vaultForm.querySelector('button');
    const secret = passphraseInput.value;
    passphraseInput.value = '';
    if (!globalThis.crypto?.subtle) { feedback.textContent = '请通过 HTTPS 或本机预览打开手机站。'; return; }
    busy = true;
    const version = ++unlockVersion;
    submit.disabled = true;
    feedback.textContent = '正在解锁…';
    try {
      if (!await state.unlock(fetchVault(), secret) || version !== unlockVersion) return;
      feedback.textContent = '';
      resetInactivity();
      render(true);
    } catch {
      if (version !== unlockVersion) return;
      feedback.textContent = '无法解锁。请检查口令，或重新获取完整的手机站发布包。';
      passphraseInput.focus();
    } finally {
      if (version === unlockVersion) { busy = false; submit.disabled = false; }
    }
  });
  function selectMonth(month) {
    if (!month || state.privacy || !state.snapshot) return;
    clearDetail();
    asOfDate = undefined;
    overviewReturn = null;
    state.setMonth(month);
    render();
    window.scrollTo(0, 0);
  }
  monthPicker.addEventListener('change', () => selectMonth(monthPicker.value));
  $('#month-prev').addEventListener('click', () => selectMonth(adjacentMonth(state.month, -1)));
  $('#month-next').addEventListener('click', () => selectMonth(adjacentMonth(state.month, 1)));
  $('#privacy').addEventListener('click', () => {
    if (expireSession() || !state.snapshot) return;
    clearDetail();
    state.setPrivacy(!state.privacy);
    resetInactivity();
    render();
  });
  $('#lock').addEventListener('click', () => { lock(); passphraseInput.focus(); });
  function lock() {
    clearTimeout(inactivity);
    idleUntil = 0;
    unlockVersion++;
    busy = false;
    vaultForm.querySelector('button').disabled = false;
    state.lock();
    overviewReturn = null;
    asOfDate = undefined;
    categoryType = 'expense';
    clearDetail();
    vaultForm.reset();
    passphraseInput.value = '';
    feedback.textContent = '';
    render();
  }
  detail.addEventListener('close', () => { if (!detail.open) detailContent.replaceChildren(); });
  mountPrivacyShield({ lock, mask() {
    if (busy) return lock();
    if (!state.snapshot || state.privacy) return;
    clearDetail();
    state.setPrivacy(true);
    render();
  } });
  for (const link of nav.querySelectorAll('button')) link.addEventListener('click', () => {
    if (!state.snapshot || state.privacy) return;
    if (state.drill && state.drill.fromPage === link.dataset.page) return render(false, state.closeDrill());
    if (overviewReturn && link.dataset.page === 'overview') return returnToOverview();
    overviewReturn = null;
    state.drill = null;
    state.selectHub(link.dataset.page);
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
      document.querySelectorAll('meta[name="theme-color"]').forEach(node => { node.content = valid === 'light' ? '#f4f8fb' : '#04070b'; });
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

  mountMobileUpdates({ button: $('#check-update'), status: $('#offline'), state, passphraseInput, isUnlocking: () => busy, beforeReload: lock });
}

if (typeof document !== 'undefined') mount();
