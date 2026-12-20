import { assetClassLabels, fxDisclosure } from './finance-views.js';

const sectionNames = { currentAssets: '流动资产', investmentAssets: '投资资产', otherAssets: '其他资产',
  shortTermLiabilities: '短期负债', longTermLiabilities: '长期负债', netWorth: '净资产' };
const sourceNames = { manual: '人工核实', bank: '银行凭证', wallet: '钱包月结', ledger: '按后续流水推算', valuation: '持仓估值记录' };
const statusNames = { verified: '已核实', estimated: '推算或沿用估值', unverified: '待核实' };
const referenceColumns = [['selected', '截至所选日'], ['previousMonth', '上月末'], ['previousYear', '上年末'], ['changeCents', '较上月末变动']];
const activityNames = { daily: '日常活动', investment: '投资活动', financing: '筹资活动', internalAndPending: '内部划转与待分类',
  investmentPurchase: '申购与投资付款', investmentSale: '赎回与收回本金', investmentIncome: '已收到的投资收益与利息',
  borrowing: '借款到账', repayment: '偿还借款或信用卡本金', interestPaid: '利息支出', internal: '现金范围内互转', pending: '待分类或待核实' };
const hintNames = { possible_timing: '邻月有等额记录，可能提前或顺延', unplanned: '计划外收付', above_income: '实际流入高于计划',
  below_income: '实际流入低于计划', over_expense: '实际流出高于计划', below_expense: '实际流出低于计划' };
const masked = [{ title: '隐私模式已开启', note: '账本内容已遮罩。' }];
const pct = value => value == null ? '—' : `${(100 * value).toFixed(1)}%`;
const pointChange = value => value == null ? '—' : `${value > 0 ? '+' : ''}${(100 * value).toFixed(1)} 个百分点`;
const months = value => value == null ? '待核实' : `${value.toFixed(2)} 个月`;

export function transferFields(transfers, { amount, privacy = false }) {
  if (privacy || !transfers || transfers.singleSidedCents == null) return [];
  return [['单边划转总额', amount(transfers.singleSidedCents)], ['现金范围内内部划转抵销额', amount(transfers.internalCashCents)],
    ['划转净额（已知方向）', amount(transfers.netCents)], ['未配对划转额', amount(transfers.unpairedCents)]];
}

export function asOfAtDate(management, date) {
  if (!management?.asOfBalance) return null;
  const { asOfBalance: balance, netWorthBridge: bridge, asOfPoints } = management;
  const monthEnd = balance.dates.selected;
  if (!date || !asOfPoints || date.slice(0, 7) !== monthEnd.slice(0, 7) || date >= monthEnd) return { balance, bridge };
  const key = Object.keys(asOfPoints).filter(point => point <= date).sort().at(-1);
  if (!key) return { balance, bridge };
  const match = asOfPoints[key];
  return { ...match, balance: { ...match.balance, dates: { ...match.balance.dates, selected: date } } };
}

export function balanceSections(balance, { amount, privacy = false, baseline = false }) {
  if (privacy) return masked;
  if (!balance) return [];
  const { dates, sections, totals } = balance;
  const columns = baseline ? referenceColumns.slice(0, 1) : referenceColumns;
  const asOf = date => baseline && date === dates.previousMonth ? '本月期初' : date;
  const fields = (row, value = item => item) => columns.map(([key, label]) => [label, amount(value(row[key], key))]);
  const details = row => ({ title: row.name, fields: fields(row, (value, key) => key === 'changeCents' ? value : value?.amountCents),
    children: columns.slice(0, 3).filter(([key]) => row[key]).map(([key, title]) => {
      const p = row[key];
      const { anchor, lastVerified } = p;
      return { title, fields: [['取值日期', asOf(p.asOfDate) ?? '待核实'], ['核实状态', statusNames[p.status]],
        ['来源依据', sourceNames[p.source] ?? '待补余额依据'],
        ...(p.assetClass ? [['资产大类', assetClassLabels[p.assetClass]]] : []),
        ...(p.foreignMarketValue != null ? [['原币市值', `${p.foreignMarketValue} ${p.currency}`]] : []),
        ...(p.fxRate ? [['参考汇率', `1 ${p.currency} = ${p.fxRate} CNY`], ['折算口径', fxDisclosure(p)]] : []),
        ...(p.side === 'liability' ? [['到期日', p.maturityDate ?? '待补，暂按短期列示']] : []),
        ...(anchor ? [['余额依据', `${sourceNames[anchor.source]} · ${asOf(anchor.asOfDate)} · ${amount(anchor.amountCents)}${anchor.basis === 'opening' ? '（次月期初）' : ''}`]] : []),
        ...(anchor?.filename ? [['凭证文件', anchor.filename]] : []),
        ...(lastVerified && p.status === 'estimated' ? [['上次核实额', `${amount(lastVerified.amountCents)} · ${asOf(lastVerified.asOfDate)}`]] : []),
        ...(p.status === 'estimated' && p.kind === 'account' ? [['后续流水净变动', amount(p.ledgerDeltaCents)], ['按流水推算额', amount(p.amountCents)]] : []),
        ...(p.projectedFromVerifiedCents != null ? [['从上次核实额推算', amount(p.projectedFromVerifiedCents)]] : []),
        ...(p.unknownDirectionCount ? [['方向待核', `${p.unknownDirectionCount} 笔`]] : [])],
      note: p.note || anchor?.note || '' };
    }) });
  const dateLabel = (key, label) => dates[key] ? `${label} ${dates[key]}` : label;
  const rows = [
    ...sections.slice(0, -1).map(section => [sectionNames[section.key], ...fields(section).map(([, value]) => value)]),
    ...[['资产合计', 'assetCents'], ['负债合计', 'liabilityCents'], ['净资产', 'netWorthCents'],
      ['已核实资产', 'verifiedAssetCents'], ['已核实负债', 'verifiedLiabilityCents'], ['已核实净资产', 'verifiedNetWorthCents']]
      .map(([label, key]) => {
        const current = totals.selected[key];
        if (baseline) return [label, amount(current)];
        const last = totals.previousMonth[key];
        return [label, ...[current, last, totals.previousYear[key], current == null || last == null ? null : current - last].map(amount)];
      }),
  ];
  const hasLiabilities = sections.some(section => section.key.endsWith('Liabilities') &&
    section.groups.some(group => group.children.some(child => child.selected)));
  return [{ title: '时点资产负债表', table: { headers: ['项目', ...columns.map(([key, label]) => dateLabel(key, label))], rows },
    note: (hasLiabilities ? '' : '负债尚未登记。') + `截至所选日有 ${totals.selected.estimatedCount} 项为推算或沿用估值，${totals.selected.unverifiedCount} 项待补金额。资产和负债合计包含已有金额的项目。`,
    children: sections.filter(section => section.groups.length).map(section => ({ title: sectionNames[section.key],
      children: section.groups.flatMap(group => group.name == null ? group.children.map(details) :
        [{ title: group.name, fields: fields(group), children: group.children.map(details) }]) })) }];
}

export function bridgeSections(bridge, { amount, privacy = false, baseline = false }) {
  if (privacy) return masked;
  if (!bridge) return [];
  const { openingCents, operatingSurplusCents, effectiveSurplusCents, unrealizedCents, historyCents, coverageCents, residualCents, closingCents } = bridge;
  return [{ title: '净资产变动解释表', fields: [[baseline ? '本月期初净资产' : '上月末净资产', amount(openingCents)], ['当期收支结余（更正前）', amount(operatingSurplusCents)],
    ['未实现估值变动', amount(unrealizedCents)], ['历史更正与修订影响', amount(historyCents)], ['核实覆盖范围变化', amount(coverageCents)],
    ['跨月期初调整', amount(bridge.carryAdjustmentCents ?? 0)], ['裁定后期初净资产', amount(bridge.adjustedOpeningCents)],
    ['未解释差额', amount(residualCents)], ['截至所选日净资产', amount(closingCents)]],
  note: `更正后当期收支结余为 ${amount(effectiveSurplusCents)}。持仓份额或成本变化、余额证据差异及无法确认归因的变动留在未解释差额。`,
  children: [['估值变动明细', bridge.unrealized], ['核实覆盖变化明细', bridge.coverage], ['交易更正明细', bridge.history ?? []],
    ['过往更正结转影响', bridge.historicalCarry ?? []], ['跨月期初调整明细', bridge.carryAdjustments ?? []]]
    .filter(([, rows]) => rows.length).map(([title, rows]) => ({ title,
      fields: rows.map(row => [row.name ?? [row.date, row.account, row.description].filter(Boolean).join(' · '), row.priorClosingCents == null ? amount(row.amountCents) :
        '上月期末 ' + amount(row.priorClosingCents) + ' · 本月期初 ' + amount(row.openingCents) + ' · 差额 ' + amount(row.amountCents)]) })) }];
}

export function cashStatementSections(statement, { amount, privacy = false }) {
  if (privacy) return masked;
  if (!statement) return [];
  const { sections, openingCents, calculatedClosingCents, verifiedClosingCents, differenceCents } = statement;
  const channels = statement.channelAccounts?.join('、');
  const note = `参与余额勾稽的现金账户：${statement.accounts.join('、') || '暂无'}。${channels ? `含现金支付渠道：${channels}。` : ''}`;
  const trackedUnknownDirectionCount = statement.trackedUnknownDirectionCount ?? statement.unknownDirectionCount;
  const headings = ['活动', '现金流入', '现金流出', '净额'];
  const figures = row => [row.inflowCents, row.outflowCents, row.netCents].map(amount);
  const excludedReasons = {
    non_cash: '不属于流动现金范围的资产账户。',
    liability: '信用或负债账户（消费时不计入现金流出，还款时计入筹资活动）',
  };
  const excluded = (statement.excludedAccounts ?? []).map(row => ({
    title: `${row.account} · ${row.count} 笔`,
    fields: [['渠道/账户流入', amount(row.inflowCents)], ['渠道/账户流出', amount(row.outflowCents)]],
    note: excludedReasons[row.reason] ?? '未纳入流动现金范围',
  }));
  return [{ title: '个人管理口径现金流量表', note,
    table: { headers: headings, rows: sections.map(row => [activityNames[row.key], ...figures(row)]) },
    fields: [['日常净现金流', amount(sections.find(row => row.key === 'daily')?.netCents)], ['现金总净变动', amount(statement.netCents)], ['期初可用现金', amount(openingCents)], ['推算期末可用现金', amount(calculatedClosingCents)],
      ['独立核实的期末现金', amount(verifiedClosingCents)], ['勾稽差额（核实减推算）', amount(differenceCents)]],
    children: [...sections.map(section => ({ title: activityNames[section.key], children: section.items.map(item => ({
      title: item.key === 'internal' ? `${activityNames[item.key]} · ${amount(statement.internalTransferCents)}` : activityNames[item.key],
      fields: [['流入', amount(item.inflowCents)], ['流出', amount(item.outflowCents)], ['净额', amount(item.netCents)]],
      children: item.rows.map(row => ({ title: `${row.date} · ${[row.account, row.toAccount].filter(Boolean).join(' → ')}`,
        fields: [[row.amountCents == null ? '方向待核金额' : item.key === 'internal' ? '单边金额' : '现金变动', amount(row.grossCents ?? row.amountCents)]],
        note: [row.category, row.description].filter(Boolean).join(' · ') })),
    })) })), ...(excluded.length ? [{ title: '未纳入现金范围的流水（非现金/负债）', children: excluded }] : []),
    ...(statement.openingMissingAccounts.length || statement.openingEstimatedAccounts.length || statement.closingUnverifiedAccounts.length || trackedUnknownDirectionCount ?
      [{ title: '勾稽待核', fields: [['缺期初余额', statement.openingMissingAccounts.join('、') || '无'],
        ['期初余额为推算', statement.openingEstimatedAccounts.join('、') || '无'],
        ['缺独立期末依据', statement.closingUnverifiedAccounts.join('、') || '无'],
        ['方向待核流水（未计入推算）', `${trackedUnknownDirectionCount} 笔`]] }] : [])] }];
}

export function healthSections(health, { amount, privacy = false }) {
  if (privacy) return masked;
  if (!health) return [];
  const { spending, ratios: { savings, essential, emergency, investment } } = health;
  const spendRows = (label, row) => [label, amount(row.essentialCents), amount(row.discretionaryCents), amount(row.unassignedCents), pct(row.essentialRate)];
  return [{ title: '个人财务健康四维比率', children: [
    { title: `储蓄率 · ${pct(savings.actualRate)}`, fields: [['目标储蓄率', pct(savings.targetRate)], ['较上月', pointChange(savings.changeRate)]] },
    { title: `刚性支出占比 · ${pct(essential.actualRate)}`, fields: [['近三月占比', pct(essential.averageRate)], ['最低月生存线', amount(essential.minimumMonthlyCents)]] },
    { title: `应急金覆盖 · ${months(emergency.totalCoverageMonths)}`, fields: [['按总月均支出', months(emergency.totalCoverageMonths)],
      ['按刚性保底支出', months(emergency.essentialCoverageMonths)], ['目标覆盖', months(emergency.targetMonths)], ['已核实现金储备', amount(emergency.liquidCents)]],
    note: emergency.pendingCount ? `${emergency.pendingCount} 个现金账户待核实或为推算，覆盖月数仅按已核实余额计算。` : '' },
    { title: `生息／投资资产占比 · ${pct(investment.actualRate)}`, fields: [['目标占比', pct(investment.targetRate)], ['较上月', pointChange(investment.changeRate)]],
      note: '按货币基金、固收和权益资产占总资产计算。' },
  ] }, { title: '刚性与弹性消费结构', table: { headers: ['期间', '刚性必要', '弹性可选', '属性待补', '刚性占比'],
    rows: [spendRows('当月', spending.current), spendRows('近三月月均', spending.monthlyAverage)] },
  note: spending.sampleMonths.length ? `月均样本 ${spending.sampleMonths.length} 个月（${spending.sampleMonths.join('、')}）${spending.sampleStatus === 'estimated' ? ' · 暂估' : ''}。已归入原消费的退款和回款冲减支出。` : '缺少可计算月均支出的流水。' },
  { title: '订阅和小额支出趋势', table: { headers: ['项目', '当月', '近三月月均', '折合年化'],
    rows: [['订阅服务', spending.subscriptions], ['饮品、烟草及零食小额消费', spending.smallSpending]]
      .map(([name, row]) => [name, ...[row.currentCents, row.monthlyAverageCents, row.annualizedCents].map(amount)]) },
  drills: [['subscriptions', '订阅服务', spending.subscriptions], ['smallSpending', '高频小额', spending.smallSpending]]
    .flatMap(([key, label, row]) => [['current', '当月构成', row.currentTransactionIds], ['annual', '年化样本构成', row.transactionIds]]
      .filter(([, , ids]) => ids?.length).map(([basis, title, ids]) => ({ key, basis, ids, label: label + ' · ' + title, months: spending.sampleMonths }))),
  note: `高频小额仅含标记为弹性且单笔不超过 ${amount(spending.smallSpending.thresholdCents)} 的上述分类。当月共 ${spending.smallSpending.count} 笔。年化为月均乘以十二。` }];
}

export function varianceSections(report, { amount, privacy = false }) {
  if (privacy) return masked;
  if (!report) return [];
  const { planned, actual, variance, hints, reserve } = report;
  return [{ title: '资金计划执行情况', table: { headers: ['项目', '计划', '实际已入账', '偏差（实际减计划）'],
    rows: [['inflowCents', '流入'], ['outflowCents', '流出'], ['netCents', '净额']]
      .map(([key, label]) => [label, ...[planned[key], actual[key], variance[key]].map(amount)]) },
  note: report.cashAccountCount ? '实际额沿用现金流量表中方向已知的收付，覆盖现金账户和现金支付渠道，包含投资与筹资。' :
    '暂无纳入统计的现金账户或支付渠道，实际收付覆盖待确认。',
  children: [{ title: '收支差异原因', fields: hints.length ? hints.map(({ direction, kind, monthCandidates }) =>
    [direction === 'income' ? '流入' : '流出', [hintNames[kind], ...monthCandidates].join(' · ')]) : [['偏差', '已入账净额与计划一致']],
    ...(report.unknownDirectionCount ? { note: `${report.unknownDirectionCount} 笔方向待核，暂未进入实际额。` } : {}) },
  { title: '应急储备变化', fields: [['应急储备目标', amount(reserve.targetCents)], ['距目标差额', amount(reserve.gapCents)],
    ['可比账户余额连续减少', `${reserve.consecutiveDeclines} 个月`],
    ['同一核实范围持续低于目标', `${reserve.consecutiveBelowTarget} 个月`],
    ...reserve.observations.map(row => [row.month, amount(row.liquidCents)])] },
  { title: '本月计划', fields: report.plannedItems.map(row => [row.name, amount(row.direction === 'income' ? row.amountCents : -row.amountCents)]) }] }];
}

// Presentation only. Do not infer a balance or a zero from an unknown field.
export function statementTone(label, value) {
  if (value == null || /待核实|^—$/u.test(value)) return 'faint';
  if (!/[¥￥]/u.test(value)) return '';
  const minus = /[−-][¥￥]/u.test(value);
  if (/差额/u.test(label)) return /^[¥￥]0(?:\.00)?$/u.test(value) ? 'gain' : 'amber';
  if (/流出|支出|负债|转出/u.test(label)) return 'loss';
  if (/净额|净资产|结余|净变动|净现金流|变动|金额/u.test(label)) return minus ? 'loss' : 'gain';
  if (/流入|收入|转入/u.test(label)) return 'gain';
  return /资产|现金|余额|期末|期初/u.test(label) ? 'ice' : '';
}

export function desktopManagementSections(sections, enc) {
  const fields = rows => !rows?.length ? '' : `<dl class="phase-metrics">${rows.map(([label, value]) =>
    `<div><dt>${enc(label)}</dt><dd class="${statementTone(label, value)}">${enc(value)}</dd></div>`).join('')}</dl>`;
  const table = model => !model ? '' : `<div class="phase-scroll"><table class="phase-table"><thead><tr>${model.headers.map(label =>
    `<th scope="col">${enc(label)}</th>`).join('')}</tr></thead><tbody>${model.rows.map(row => `<tr>${row.map((value, index) =>
    index ? `<td class="${statementTone(model.headers[index] + row[0], value)}">${enc(value)}</td>` : `<th scope="row">${enc(value)}</th>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  const contents = model => table(model.table) + fields(model.fields) + (model.note ? `<p class="muted">${enc(model.note)}</p>` : '') +
    (model.drills ?? []).map(item => `<button type="button" class="button secondary" data-phase="health-drill:${item.key}/${item.basis}">${enc(item.label)}</button>`).join('') +
    (model.children ?? []).map(row => `<details class="finance-detail"><summary>${enc(row.title)}</summary>${contents(row)}</details>`).join('');
  return sections.map(section => `<section class="management-report"><h3>${enc(section.title)}</h3>${contents(section)}</section>`).join('');
}
