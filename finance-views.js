export const assetClassLabels = {
  cash: '活期现金', money_market: '货币基金 / 类现金', bank_deposit: '银行存款', fixed_income: '稳健固收',
  equity: '权益投资', other_asset: '其他资产', credit_liability: '短期信用负债',
  loan_liability: '中长期负债', other_liability: '其他负债',
};

export function planningSections(diagnostics, portfolio, { amount, ratio, privacy = false }) {
  const { budget, savings, emergency, allocation } = diagnostics;
  const money = value => value == null ? '—' : amount(value);
  const months = value => value == null ? '—' : privacy ? '••••' : `${Number(value.toFixed(2))} 个月`;
  const budgetFields = value => [
    ['预算上限', money(value.limitCents)], ['已支出', money(value.spentCents)], ['消耗率', ratio(value.usageRate)],
    value.overBudgetCents > 0 ? ['超支', money(value.overBudgetCents)] : ['剩余', money(value.remainingCents)],
  ];
  const basis = emergency.basis === 'custom' ? '自定义月支出' : emergency.basis === 'recent_expenses' ?
    `近 3 个月有支出月份的平均值（${emergency.basisMonths.join('、')}）` : '近 3 个月暂无支出记录';
  const pending = emergency.pendingAccounts.length;
  const coverageNote = pending ? `有 ${pending} 个流动账户待核实或仅有推算余额，当前覆盖月数暂未计入这些账户。${privacy ? '' : ` ${emergency.pendingAccounts.join('、')}`}` : '';
  const sections = [
    { title: '月度预算', fields: budgetFields(budget), children: budget.categories.map((row, index) => ({
      title: `${privacy ? `分类 ${index + 1}` : row.category}${row.overBudgetCents > 0 ? ' · 超支' : ''}`, fields: budgetFields(row),
    })) },
    { title: '储蓄率', fields: [['实际结余率', ratio(savings.actualRate)], ['目标储蓄率', ratio(savings.targetRate)],
      ['实际结余', money(savings.actualCents)], ['目标储蓄额', money(savings.targetCents)], ['较目标差额', money(savings.differenceCents)]] },
    { title: '应急金', fields: [['已核实流动资产', money(emergency.liquidCents)], ['基准月支出', money(emergency.baseCents)],
      ['基准来源', basis], ['可覆盖', months(emergency.coverageMonths)], ['目标覆盖', months(emergency.targetMonths)],
      ['应急金目标', money(emergency.targetCents)], emergency.surplusCents > 0 ? ['富余', money(emergency.surplusCents)] : ['缺口', money(emergency.gapCents)]],
    note: coverageNote },
    { title: '资产配置', fields: [['综合资产', money(allocation.totalAssetsCents)]], children: allocation.rows.map(row => ({
      title: assetClassLabels[row.assetClass], fields: [['已核实账户资产', money(row.verifiedAccountCents)],
        ['独立持仓', money(row.holdingCents)], ['实际占比', ratio(row.actualRate)], ['目标占比', ratio(row.targetRate)],
        ['偏离（百分点）', row.deviationRate == null ? '—' : privacy ? '••••' : (100 * row.deviationRate).toFixed(2)], ['参考调仓额', money(row.rebalanceCents)]],
    })) },
  ];
  if (portfolio) sections.push({ title: '投资持仓', fields: [['总成本', money(portfolio.costCents)], ['总市值', money(portfolio.marketValueCents)],
    ['浮动盈亏', money(portfolio.profitCents)], ['收益率', ratio(portfolio.returnRate)], ['持仓占比合计', ratio(portfolio.weight)]],
  children: portfolio.holdings.map((row, index) => ({
    title: privacy ? `持仓 ${index + 1}` : [row.name, row.code].filter(Boolean).join(' · '),
    fields: [['资产大类', assetClassLabels[row.assetClass]], ['入表口径', row.includeInNetWorth ? '独立计入' : '仅统计持仓盈亏'],
      ['估值日期', row.valuationDate], ['份额', privacy ? '••••' : row.units], ['成本', money(row.costCents)], ['市值', money(row.marketValueCents)],
      ['浮动盈亏', money(row.profitCents)], ['收益率', ratio(row.returnRate)], ['持仓占比', ratio(row.weight)],
      ...(!privacy && row.account ? [['关联账户', row.account]] : [])],
    note: privacy ? '' : row.note,
  })) });
  return sections;
}
