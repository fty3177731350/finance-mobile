export const assetClassLabels = {
  cash: '活期现金', money_market: '货币基金 / 类现金', bank_deposit: '银行存款', fixed_income: '稳健固收',
  equity: '权益投资', foreign_currency: '外币资产', crypto: '虚拟货币', other_asset: '其他资产', credit_liability: '短期信用负债',
  loan_liability: '中长期负债', other_liability: '其他负债',
};

export function adjacentMonth(month, offset) {
  if (!/^(?!0000)\d{4}-(0[1-9]|1[0-2])$/u.test(month)) return null;
  const index = Number(month.slice(0, 4)) * 12 + Number(month.slice(5)) - 1 + offset;
  if (!Number.isInteger(index) || index < 12 || index >= 10000 * 12) return null;
  return `${String(Math.floor(index / 12)).padStart(4, '0')}-${String(index % 12 + 1).padStart(2, '0')}`;
}

export function overviewFlow(overview, manual = false) {
  return (!manual && overview?.recentFlow) || overview?.flow;
}

export function overviewDrill(overview, key, manual = false) {
  const flow = overviewFlow(overview, manual);
  const labels = { income: '个人收入', expense: '个人净支出', surplus: '个人净结余', budget: '预算占用明细' };
  if (!flow || !Object.hasOwn(labels, key)) return null;
  const ids = key === 'income' ? flow.incomeTransactionIds : key === 'surplus' ?
    [...flow.incomeTransactionIds, ...flow.expenseTransactionIds] : flow.expenseTransactionIds;
  return { label: labels[key], month: flow.month, cell: { ...flow.coverage, transactionIds: ids } };
}

export function savingsDifference(savings, format) {
  if (savings.differenceCents == null) return savings.targetCents == null && savings.targetRate != null ?
    '收入非正，比例目标不适用' : null;
  const value = savings.differenceCents;
  return value === 0 ? '与目标相同' : (value > 0 ? '高于目标 ' : '低于目标 ') + format(Math.abs(value));
}

export function costSummary(row, money, ratio) {
  const items = row.holdings ?? [row];
  const reference = items.some(item => item.fxAttribution && item.actualCnyCostCents == null);
  const unknown = items.some(item => item.fxAttribution && item.actualCnyCostCents == null && item.foreignCost == null);
  const title = row.holdings ? (reference ? '参考总成本' : '总成本') : reference ? '参考折算成本' : '人民币成本';
  const gain = row.marketValueCents - row.costCents;
  return [[title, unknown ? '待补' : money(row.costCents)], [row.holdings ? '总市值' : '人民币市值', money(row.marketValueCents)],
    [reference ? '参考浮动盈亏' : '浮动盈亏', unknown ? '—' : money(gain)],
    [reference ? '参考收益率' : '收益率', unknown ? '—' : ratio(row.costCents ? gain / row.costCents : null)]];
}

export function fxDisclosure(row) {
  if (!row.currency || row.currency === 'CNY') return null;
  if (row.fxAttribution?.known) return row.costBasisSource === 'cost_fx_rate' ? '按取得时汇率确认人民币成本。' : '按实际人民币取得成本核算。';
  if (row.actualCnyCostCents != null) return '缺少原币成本，汇兑损益暂未单列。';
  return '人民币历史成本待补（汇兑损益暂未单列）。' + (row.foreignCost == null ? '市值按参考汇率折算。' :
    '参考人民币成本按当前参考汇率折算，汇兑损益暂未单列。');
}

export function fxFields(row, amount = cents => '¥' + (cents / 100).toFixed(2)) {
  const fx = row.fxAttribution;
  const signed = value => (value > 0 ? '+' : '') + amount(value);
  if (!fx) return [];
  const details = [];
  if (row.fxRateDate) details.push(['汇率日期', row.fxRateDate]);
  if (row.fxRateSource) details.push(['汇率来源', row.fxRateSource]);
  if (row.costFxRate) details.push(['取得汇率', row.costFxRate]);
  if (row.actualCnyCostCents != null) details.push(['人民币历史成本', amount(row.actualCnyCostCents)]);
  if (fx.nativeGain != null && fx.nativeGainCnyCents != null) details.push(['原币投资收益',
    (Number(fx.nativeGain) > 0 ? '+' : '') + fx.nativeGain + ' ' + row.currency + ' · 折合 ' + signed(fx.nativeGainCnyCents)]);
  if (fx.fxGainCents != null) details.push(['汇兑损益影响', signed(fx.fxGainCents)]);
  if (fx.combinedGainCents != null) details.push(['人民币综合盈亏', signed(fx.combinedGainCents)]);
  return details;
}

export function holdingQuoteFields(row, privacy = false) {
  if (privacy) return ['平台或机构', '估值币种', '原币市值', '原币成本', '参考单价', '人民币折算汇率'].map(label => [label, '••••']);
  const currency = row.currency ?? 'CNY';
  return [...(row.platform ? [['平台或机构', row.platform]] : []), ['估值币种', currency],
    ...(row.foreignMarketValue != null ? [['原币市值', `${row.foreignMarketValue} ${currency}`]] : []),
    ...(row.foreignCost != null ? [['原币成本', `${row.foreignCost} ${currency}`]] : []),
    ...(row.unitPrice != null ? [['参考单价', `${row.unitPrice} ${currency}`]] : []),
    ...(row.fxRate != null ? [['人民币折算汇率', `1 ${currency} = ${row.fxRate} CNY`]] : []),
    ...fxFields(row), ...(fxDisclosure(row) ? [['折算口径', fxDisclosure(row)]] : [])];
}

export const researchMarkets = { cn_etf: 'A 股 / ETF', cn_fund: '场外基金', global_equity: '美股 / 港股', bond_cash: '固收 / 货基', other: '其他' };
export const researchStatuses = { watching: '观察中', researching: '深入研究', holding: '已持有', paused: '暂缓', archived: '归档' };
export const researchStances = { bullish: '看好', neutral: '中性观察', cautious: '谨慎回避' };
export const reviewLabels = { overdue: '已逾期', due: '今日到期', upcoming: '临近复盘' };
const percent = (value, privacy) => value == null ? '—' : privacy ? '••••' : `${value.toFixed(2)}%`;

export function trendTable(trends, { amount, ratio, privacy = false }) {
  const months = value => value == null ? '—' : privacy ? '••••' : value.toFixed(2);
  const observed = value => value == null ? '缺资料' : amount(value);
  return {
    headers: ['月份', '收入', '支出', '收支结余', '日常净现金流', '结余率', '已核实总资产', '独立持仓市值',
      '综合总资产', '已核实总负债', '综合净资产', '已核实流动资产', '应急金覆盖月数'],
    rows: (trends ?? []).map(row => [row.month, observed(row.incomeCents), observed(row.expenseCents), observed(row.netCents),
      observed(row.dailyNetCashFlowCents), ratio(row.savingsRate), amount(row.verifiedAssetCents), amount(row.independentHoldingCents),
      amount(row.totalAssetsCents), amount(row.verifiedLiabilityCents), observed(row.netWorthCents), amount(row.verifiedLiquidAssetCents),
      months(row.emergencyCoverageMonths)]),
  };
}

export const cashFrequencies = { monthly: '每月', quarterly: '每季', yearly: '每年' };

export function forecastView(forecast, items, { amount, privacy = false }) {
  const money = value => privacy ? '••••' : value == null ? '待核实' : amount(value);
  const pending = forecast.pending || forecast.startingBalanceStatus === 'partial' || forecast.startingLiquidCents == null;
  const daily = forecast.basis === 'daily';
  const unmodeled = forecast.expensesModeled === false || forecast.expensesModeled == null && !items?.length;
  const initial = forecast.startingBalanceStatus === 'partial' && !privacy ? amount(forecast.startingLiquidCents) + '（部分账户已核实）' : money(forecast.startingLiquidCents);
  return {
    fields: [['起始月份', forecast.baseMonth], ['起始已核实流动资产', initial],
      [daily ? '安全底线（含已锁定专款）' : '应急金目标', money(forecast.emergencyTargetCents)],
      [daily ? '最低日内流动资金' : '最低流动资金', pending || privacy || unmodeled ? money(null) : `${forecast.lowestLiquidMonth} · ${money(forecast.lowestLiquidCents)}`],
      ['首次资金缺口', privacy ? '••••' : unmodeled ? '未来支出尚未建模' : pending ? '待核实' :
        forecast.firstShortfallDate ?? forecast.firstShortfallMonth ?? '已录入计划内未见缺口'],
      [daily ? '90 天安全额外支出' : '留足应急金后当前可自由支配金额', money(forecast.freelyAvailableCents)]],
    headers: ['月份', '预计流入', '预计流出', '净变动', '预计期末流动资金', daily ? '月末距安全底线' : '较应急金目标差额', '资金状态'],
    rows: forecast.months.map(row => [row.month, money(row.inflowCents), money(row.outflowCents), money(row.netCents),
      money(unmodeled || pending ? null : row.endingLiquidCents), money(unmodeled || pending ? null : row.emergencyDeltaCents),
      privacy ? '••••' : unmodeled ? '未来支出尚未建模' : pending ? '待核实' : row.hasShortfall ? '资金缺口' :
        daily ? (row.belowEmergency ? '日内低于安全底线' : '满足安全底线') :
        row.belowEmergency ? '低于应急金目标' : row.belowEmergency === null ? '应急金目标待设' : '达到应急金目标']),
    items: (items ?? []).map((row, index) => ({
      id: row.id, title: privacy ? `计划项 ${index + 1}` : row.name, note: privacy ? '' : row.note,
      fields: [['方向', row.direction === 'income' ? '收入' : '支出'], ['金额', money(row.amountCents)],
        ['时间', row.kind === 'one_time' ? row.targetMonth :
          `${cashFrequencies[row.frequency]} · ${row.startMonth}${row.endMonth ? ' 至 ' + row.endMonth : ' 起'}`],
          ['状态', row.active ? '启用' : '停用'],
          ...(!privacy && row.account ? [['收付账户', row.account]] : []),
          ...(!privacy && (row.dueDate || row.dueDay) ? [['收付款日', row.dueDate || '当期 ' + row.dueDay + ' 日']] : []),
          ...(row.formsAsset ? [['去向', '形成资产']] : []), ...(row.adjustable ? [['支出属性', '可压减的日常支出']] : []),
          ...(row.repaysPrincipal ? [['去向', '偿还本金']] : []),
        ...(row.essential || row.subscription ? [['标签', [row.essential ? '必要支出' : '', row.subscription ? '订阅' : ''].filter(Boolean).join(' · ')]] : [])],
    })),
  };
}

export function researchContextFields(context, { amount, privacy = false }) {
  if (!context) return [];
  const { holding, colab } = context;
  const text = value => value == null ? '—' : privacy ? '••••' : value;
  const money = value => value == null ? '—' : privacy ? '••••' : amount(value);
  return [
    ['账本月份', text(context.month)], ['已核实流动资产', money(context.verifiedLiquidAssetCents)],
    ['应急金覆盖月数', text(context.emergencyCoverageMonths?.toFixed(2))],
    ...(holding ? [['持仓估值日期', text(holding.valuationDate)], ['持仓成本', money(holding.costCents)],
      ['持仓市值', money(holding.marketValueCents)], ['持仓收益率', percent(holding.returnRate == null ? null : 100 * holding.returnRate, privacy)]] : []),
    ...(colab ? [['Colab 行情日期', text(colab.asOfDate)], ['Colab 参考单价', colab.referencePriceDecimal ? text('¥' + colab.referencePriceDecimal) : money(colab.referencePriceCents)],
      ['Colab 年化收益', percent(colab.cagrPct, privacy)], ['Colab 最大回撤', percent(colab.maxDrawdownPct, privacy)],
      ['PE 分位', percent(colab.pePercentile, privacy)], ['PB 分位', percent(colab.pbPercentile, privacy)]] : []),
  ];
}

export function researchMetricFields(row, { amount, privacy = false, portfolio = false }) {
  const pct = value => percent(value, privacy);
  if (!row) return [];
  return [
    ...(!portfolio ? [['行情日期', privacy ? '••••' : row.asOfDate], ['人民币参考单价', privacy ? '••••' : row.referencePriceDecimal ? '¥' + row.referencePriceDecimal : row.referencePriceCents == null ? '—' : amount(row.referencePriceCents)]] : []),
    ['年化收益', pct(row.cagrPct)], ['年化波动', pct(row.volatilityPct)],
    ['最大回撤', pct(row.maxDrawdownPct)], ['夏普比率', row.sharpeRatio == null ? '—' : privacy ? '••••' : row.sharpeRatio.toFixed(2)],
    ...(!portfolio ? [['近一年收益', pct(row.oneYearReturnPct)], ['PE 分位', pct(row.pePercentile)],
      ['PB 分位', pct(row.pbPercentile)], ['股息率', pct(row.dividendYieldPct)]] : []),
  ];
}

export function researchRunSections(run, privacy = false) {
  if (!run) return [];
  const quantiles = row => [['P10', percent(row.p10Pct, privacy)], ['P50', percent(row.p50Pct, privacy)], ['P90', percent(row.p90Pct, privacy)]];
  return [
    { title: '组合回测', fields: researchMetricFields(run.portfolioSummary, { privacy, portfolio: true }),
      note: run.portfolioSummary ? '' : '本批次缺少可用组合回测。' },
    ...(run.monteCarlo ? [{ title: '一年期蒙特卡洛', fields: [['模拟次数', privacy ? '••••' : String(run.monteCarlo.runs)],
      ...quantiles(run.monteCarlo)], children: run.monteCarlo.dca ?
      [{ title: '等额月度定投情景', fields: quantiles(run.monteCarlo.dca) }] : [] }] : []),
  ];
}

export function researchItemFields(row, privacy = false) {
  return [
    ['市场', researchMarkets[row.market]], ['资产大类', assetClassLabels[row.assetClass]], ['状态', researchStatuses[row.status]],
    ['核心逻辑', privacy ? '••••' : row.thesis || '—'], ['风险与退出条件', privacy ? '••••' : row.risks || '—'],
    ['目标估值区间', privacy ? '••••' : row.targetRange || '—'],
  ];
}

export function researchReferenceFields(row, amount, privacy = false) {
  const { referenceValuation: reference, holding } = row;
  return reference && holding ? [
    ['已核实市值', amount(holding.marketValueCents)], ['当前估值日期', privacy ? '••••' : holding.valuationDate],
    ['参考市值', amount(reference.referenceValueCents)], ['参考差额', amount(reference.differenceCents)],
  ] : [];
}

export function researchSections(snapshot, { amount, privacy = false }) {
  const run = snapshot?.latestRun;
  if (!snapshot) return [];
  const now = new Date();
  const today = now.toLocaleDateString('sv-SE');
  now.setDate(now.getDate() + 14);
  const deadline = now.toLocaleDateString('sv-SE');
  const reminders = snapshot.items.flatMap(item => item.notes.filter(note => note.reviewDate && note.reviewDate <= deadline)
    .map(note => ({ item, note }))).sort((a, b) => a.note.reviewDate.localeCompare(b.note.reviewDate));
  const noteSection = (note, title = note.title) => ({
    title: privacy ? '研究笔记' : title,
    fields: [['日期', privacy ? '••••' : note.noteDate], ['立场', privacy ? '••••' : researchStances[note.stance]],
      ...(note.reviewDate ? [['复盘日期', privacy ? '••••' : note.reviewDate]] : [])],
    note: privacy ? '' : note.summary,
    children: note.contextSnapshot ? [{ title: '保存时的财务与估值', fields: researchContextFields(note.contextSnapshot, { amount, privacy }) }] : [],
  });
  return [
    ...(reminders.length ? [{ title: '笔记复盘提醒', children: reminders.map(({ item, note }) => {
      const status = note.reviewDate < today ? 'overdue' : note.reviewDate === today ? 'due' : 'upcoming';
      return noteSection(note, `${reviewLabels[status]} · ${item.name} · ${note.title}`);
    }) }] : []),
    ...(run ? [{ title: '最新 Colab 批次', fields: [['批次日期', privacy ? '••••' : run.runDate], ['数据来源', privacy ? '••••' : run.dataSource]],
      note: privacy ? '' : run.note, children: researchRunSections(run, privacy) }] : []),
    { title: '研究标的', children: snapshot.items.map((row, index) => ({
      title: privacy ? `标的 ${index + 1}` : `${row.name} · ${row.symbol}`,
      fields: researchItemFields(row, privacy),
      children: [
        ...(row.latestMetric ? [{ title: '最新量化体检', fields: researchMetricFields(row.latestMetric, { amount, privacy }),
          note: privacy ? '' : row.latestMetric.signalSummary }] : []),
        ...(row.referenceValuation ? [{ title: '参考估值', fields: researchReferenceFields(row, amount, privacy) }] : []),
        ...row.notes.map(note => noteSection(note)),
      ],
    })), note: snapshot.items.length ? '' : '暂无研究标的。' },
  ];
}

export function planningSections(diagnostics, portfolio, { amount, ratio, privacy = false }) {
  const { budget, savings, emergency, allocation } = diagnostics;
  const money = value => value == null ? '—' : amount(value);
  const months = value => value == null ? '—' : privacy ? '••••' : `${Number(value.toFixed(2))} 个月`;
  const budgetFields = value => [
    ['预算上限', money(value.limitCents)], ['已支出', money(value.spentCents)], ['消耗率', ratio(value.usageRate)],
    value.overBudgetCents > 0 ? ['超支', money(value.overBudgetCents)] : ['剩余', money(value.remainingCents)],
  ];
  const basis = emergency.basis === 'custom' ? '自定义月支出' : emergency.basis === 'recent_expenses' ?
    `月均样本 ${emergency.basisMonths.length} 个月（${emergency.basisMonths.join('、')}）${emergency.sampleStatus === 'estimated' ? ' · 暂估' : ''}` : '近 3 个月暂无支出记录';
  const pending = emergency.pendingAccounts.length;
  const coverageNote = pending ? `有 ${pending} 个流动账户待核实或仅有推算余额，当前覆盖月数暂未计入这些账户。${privacy ? '' : ` ${emergency.pendingAccounts.join('、')}`}` : '';
  const targetNote = ['个人净负担口径', diagnostics.targetLabel].filter(Boolean).join(' · ');
  const sections = [
    { title: '月度预算', note: targetNote, fields: budgetFields(budget), children: budget.categories.map((row, index) => ({
      title: `${privacy ? `分类 ${index + 1}` : row.category}${row.overBudgetCents > 0 ? ' · 超支' : ''}`, fields: budgetFields(row),
    })) },
    { title: '储蓄率', note: targetNote, fields: [['实际结余率', ratio(savings.actualRate)], ['目标储蓄率', ratio(savings.targetRate)],
      ['实际结余', money(savings.actualCents)], ['目标储蓄额', money(savings.targetCents)], ['较目标差额', money(savings.differenceCents)]] },
    { title: '应急金', fields: [['已核实流动资产', emergency.liquidCents == null ? '待核实' : amount(emergency.liquidCents)], ['基准月支出', money(emergency.baseCents)],
      ['基准来源', basis], ['可覆盖', emergency.coverageMonths == null ? '待核实' : months(emergency.coverageMonths)], ['目标覆盖', months(emergency.targetMonths)],
      ['应急金目标', money(emergency.targetCents)], emergency.surplusCents > 0 ? ['富余', money(emergency.surplusCents)] : ['缺口', money(emergency.gapCents)]],
    note: coverageNote },
    { title: '资产配置', fields: [['综合资产', money(allocation.totalAssetsCents)]], children: allocation.rows.map(row => ({
      title: assetClassLabels[row.assetClass], fields: [['已核实账户资产', money(row.verifiedAccountCents)],
        ['独立持仓', money(row.holdingCents)], ['实际占比', ratio(row.actualRate)], ['目标占比', ratio(row.targetRate)],
        ['偏离（百分点）', row.deviationRate == null ? '—' : privacy ? '••••' : (100 * row.deviationRate).toFixed(2)], ['参考调仓额', money(row.rebalanceCents)]],
    })) },
  ];
  if (portfolio) sections.push({ title: '资产与持仓', fields: [...costSummary(portfolio, money, ratio), ['持仓占比合计', ratio(portfolio.weight)]],
  children: portfolio.holdings.map((row, index) => ({
    title: privacy ? `持仓 ${index + 1}` : [row.name, row.code].filter(Boolean).join(' · '),
    fields: [['资产大类', assetClassLabels[row.assetClass]], ['入表口径', row.includeInNetWorth ? '独立计入' : '仅统计持仓盈亏'],
      ['估值日期', privacy ? '••••' : row.valuationDate], ...(privacy || row.units !== '0' || row.assetClass !== 'foreign_currency' ?
        [['份额', privacy ? '••••' : row.units]] : []), ...holdingQuoteFields(row, privacy),
      ...costSummary(row, money, ratio), ['持仓占比', ratio(row.weight)],
      ...(!privacy && row.account ? [['关联账户', row.account]] : [])],
    note: privacy ? '' : row.note,
  })) });
  return sections;
}

// The category chart, list and statement links all resolve against the same
// effective, selected-month rows. Use the posted date even after a revision.
export function transactionMoment(row) {
  const clock = /(?:^|[T\s])([01]?\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?/u.exec(row.time ?? '');
  return clock ? `${row.date} ${clock[1].padStart(2, '0')}:${clock[2]}${clock[3] ? ':' + clock[3] : ''}` : row.date;
}

export function chronological(rows) {
  return [...rows].sort((a, b) => transactionMoment(a).localeCompare(transactionMoment(b)) || a.id - b.id);
}

const effectiveEntries = data => (data.transactions ?? []).filter(row => !row.excluded && !row.referenceOnly &&
  row.kind !== 'transfer' && row.date?.slice(0, 7) === data.month);
const primaryName = row => row.categoryParent || row.category?.split('/')[0].trim() || '未分类';

export function primaryCategories(data, type = 'expense') {
  const groups = new Map();
  for (const row of effectiveEntries(data)) {
    if ((row.amountCents < 0) !== (type === 'expense')) continue;
    const seen = new Set();
    for (const part of row.splits?.length ? row.splits : [row]) {
      const name = primaryName(part);
      if (!groups.has(name)) groups.set(name, { name, amountCents: 0, count: 0, transactionIds: [] });
      const item = groups.get(name);
      item.amountCents += Math.abs(part.amountCents);
      if (seen.has(name)) continue;
      seen.add(name);
      item.count++;
      item.transactionIds.push(row.id);
    }
  }
  const total = [...groups.values()].reduce((sum, item) => sum + item.amountCents, 0);
  return [...groups.values()].sort((a, b) => b.amountCents - a.amountCents || a.name.localeCompare(b.name, 'zh-CN'))
    .map(item => ({ ...item, [type + 'Cents']: item.amountCents, share: total ? item.amountCents / total : null,
      avgCents: Math.round(item.amountCents / item.count) }));
}

export const traitLabels = { essential: '刚性必要', discretionary: '弹性可选', unclassified: '属性待补' };

export function selectedTransactions(data, selection, privacy = false) {
  if (privacy) return null;
  const [kind, key] = selection.split(':');
  if (kind === 'day' && /^\d{4}-\d{2}-\d{2}$/u.test(key) && key.startsWith(data.month + '-')) {
    const rows = (data.transactions ?? []).filter(row => row.date === key && !row.excluded && !row.referenceOnly);
    return { label: key + ' · 当日流水', rows: chronological(rows) };
  }
  const impact = data.reports?.lifeImpact;
  const entries = effectiveEntries(data);
  let target;
  if (kind === 'expense' || kind === 'income') target = primaryCategories(data, kind)[Number(key)];
  if (kind === 'netExpense') target = data.reports?.spending?.net?.categories[Number(key)];
  if (kind === 'cluster') target = impact?.clusters.find(item => item.key === key);
  if (kind === 'trait') target = impact?.stats.traits.find(item => item.key === key);
  if (kind === 'day' && key === 'focus') {
    const day = impact?.stats.daily?.focus;
    if (day) target = { label: day.date + ' · 当日支出', transactionIds: day.transactionIds };
  }
  if (kind === 'peak') target = { label: '本月最大单笔', transactionIds: [impact?.stats.peakId] };
  if (kind === 'channel') {
    const account = data.reports?.income.accounts[Number(key)]?.name;
    target = { name: account, transactionIds: entries.filter(row => row.account === account).map(row => row.id) };
  }
  if (!target) return null;
  const ids = new Set(target.transactionIds);
  const rows = chronological(entries.filter(row => ids.has(row.id)));
  if (!rows.length) return null;
  return { label: target.name ?? target.label ?? traitLabels[key], rows };
}

export function coreAssets(data, latestPortfolio, privacy = false) {
  if (privacy) return null;
  const balance = data.reports?.balance ?? {};
  const portfolio = data.portfolio ?? data.reports?.portfolio;
  const visible = source => (source?.holdings ?? []).filter(item => !item.archivedAt && !item.walletBalance);
  // The selected portfolio was already resolved by holdingsAtDate on the ledger.
  // The current portfolio may only appear in a separate reference section.
  const month = data.month ?? data.reports?.coverage?.month;
  const holdings = visible(portfolio).filter(row => !month || row.valuationDate?.slice(0, 7) <= month);
  const latest = visible(latestPortfolio);
  const latestDate = latest.map(row => row.valuationDate).filter(Boolean).sort().at(-1);
  const reference = month && latestDate?.slice(0, 7) > month ? { date: latestDate, holdings: latest } : null;
  const banks = (balance.assets ?? []).filter(item => item.assetClass === 'bank_deposit' && item.balanceRole === 'tracked');
  const liabilities = (balance.liabilities ?? []).filter(item => item.balanceRole !== 'channel_only');
  const groups = [
    { key: 'bank', label: '银行卡与银行理财', kinds: ['money_market', 'fixed_income', 'equity', 'other_asset'], rows: banks.map(row =>
      ({ name: row.account, status: row.closingStatus, cents: row.closingCents,
        includedCents: row.closingStatus === 'verified' ? row.closingCents : 0, included: row.closingStatus === 'verified', parts: [] })) },
    { key: 'foreign', label: '虚拟 Visa 卡与外币资产', kinds: ['foreign_currency'], rows: [] },
    { key: 'crypto', label: '虚拟货币', kinds: ['crypto'], rows: [] },
  ];
  for (const item of holdings) {
    const missingCost = item.fxAttribution && item.actualCnyCostCents == null && item.foreignCost == null;
    const group = groups.find(row => row.kinds.includes(item.assetClass));
    if (!group) continue;
    const included = item.includeInNetWorth !== false;
    const bankMatch = group.key === 'bank' && included ?
      group.rows.find(row => row.parts && (row.name === item.platform || row.name === item.account)) : null;
    if (bankMatch && Number.isFinite(item.marketValueCents)) {
      if (!bankMatch.parts.length && Number.isFinite(bankMatch.cents)) bankMatch.parts.push({ name: '活期', cents: bankMatch.cents });
      bankMatch.parts.push({ name: item.code || item.name, cents: item.marketValueCents });
      bankMatch.cents = (Number.isFinite(bankMatch.cents) ? bankMatch.cents : 0) + item.marketValueCents;
      bankMatch.includedCents = (bankMatch.includedCents ?? 0) + item.marketValueCents;
      bankMatch.included = true;
      bankMatch.date = item.valuationDate;
      if (bankMatch.status !== 'verified') bankMatch.status = 'valued';
      if (Number.isFinite(item.profitCents) && !missingCost) {
        bankMatch.profitCents = (bankMatch.profitCents ?? 0) + item.profitCents;
        bankMatch.returnRate = item.returnRate;
      }
      continue;
    }
    group.rows.push({ name: item.name, platform: item.platform, status: 'valued', cents: item.marketValueCents,
      includedCents: included ? item.marketValueCents : 0,
      included, date: item.valuationDate, fxNote: fxDisclosure(item), fxFields: fxFields(item),
      referenceProfit: Boolean(item.fxAttribution && item.actualCnyCostCents == null),
      native: item.foreignMarketValue != null && item.currency && item.currency !== 'CNY' ?
        `${item.foreignMarketValue} ${item.currency}` : null, profitCents: missingCost ? null : item.profitCents, returnRate: missingCost ? null : item.returnRate });
  }
  for (const group of groups) {
    const included = group.rows.filter(row => row.included && Number.isFinite(row.includedCents ?? row.cents));
    group.cents = included.length ? included.reduce((sum, row) => sum + (row.includedCents ?? row.cents), 0) : null;
  }
  return { month, groups: groups.filter(group => group.rows.length), liabilities, reference,
    totalCents: groups.some(group => group.cents != null) ? groups.reduce((sum, group) => sum + (group.cents ?? 0), 0) : null };
}

export const reviewTags = Object.freeze({ essential: '必要', discretionary: '可选', impulsive: '冲动',
  great_value: '超值', satisfied: '满意', neutral: '一般', regret: '后悔' });

export function reviewText(review) {
  return [reviewTags[review?.necessity], reviewTags[review?.satisfaction], review?.motive].filter(Boolean).join(' · ');
}

export function transactionSearchText(row) {
  return [row.description, row.account, row.toAccount, row.category, row.originalCategory, ...(row.tags ?? []),
    row.merchant, row.canonicalMerchant, row.reference, row.original?.filename ?? row.filename, row.original?.raw ?? row.raw,
    reviewText(row.review), row.financialEvent?.title, ...(row.splits ?? []).map(part => part.category)]
    .filter(Boolean).join('\n').normalize('NFKC').toLowerCase();
}

export function matchesTransaction(row, filters) {
  const { type, category, account, trait, reviewTag, startDate, endDate, minCents, maxCents, query } = filters;
  const kind = row.kind === 'transfer' ? 'transfer' : row.amountCents < 0 ? 'expense' : 'income';
  const value = Math.abs(row.amountCents);
  if (type && type !== 'all' && type !== kind) return false;
  if (account && ![row.account, row.toAccount].includes(account)) return false;
  if (category && ![row.category, row.categoryParent, ...(row.splits ?? []).flatMap(part =>
    [part.category, part.category.split(' / ')[0]])].includes(category)) return false;
  if (trait && !(row.splitTraits?.length ? row.splitTraits : [row.categoryTrait]).some(item => (item ?? 'unclassified') === trait)) return false;
  if (startDate && row.date < startDate || endDate && row.date > endDate) return false;
  if (minCents != null && value < minCents || maxCents != null && value > maxCents) return false;
  if (reviewTag && ![row.review?.necessity, row.review?.satisfaction, row.review?.motive].includes(reviewTag)) return false;
  return !query?.trim() || transactionSearchText(row).includes(query.trim().normalize('NFKC').toLowerCase());
}

export function merchantRanking(transactions, privacy = false) {
  if (privacy) return [];
  const groups = new Map();
  for (const row of chronological(transactions)) {
    if (row.excluded || row.referenceOnly || row.kind === 'transfer' || !row.netExpenseCents) continue;
    const merchant = row.canonicalMerchant || '商户不明';
    const key = merchant.normalize('NFKC').toLowerCase();
    if (!groups.has(key)) groups.set(key, { merchant, count: 0, grossCents: 0, netCents: 0, refundCents: 0,
      recoveryCents: 0, transactionIds: [], months: new Map(), aliases: new Set() });
    const item = groups.get(key);
    const month = row.date.slice(0, 7);
    item.transactionIds.push(row.id);
    item.netCents += row.netExpenseCents;
    item.months.set(month, (item.months.get(month) ?? 0) + row.netExpenseCents);
    if (row.amountCents < 0) {
      item.count++;
      item.grossCents -= row.amountCents;
      if (row.merchant) item.aliases.add(row.merchant);
    } else {
      item.recoveryCents += row.amountCents;
      if (row.expenseOffset?.kind === 'refund') item.refundCents += row.amountCents;
    }
  }
  return [...groups.values()].map(({ months, aliases, ...item }) => ({ ...item, aliases: [...aliases],
    averageCents: item.count ? Math.round(item.netCents / item.count) : null,
    months: [...months].map(([month, amountCents]) => ({ month, amountCents })) }))
    .sort((a, b) => b.netCents - a.netCents || b.count - a.count || a.merchant.localeCompare(b.merchant, 'zh-CN'));
}
