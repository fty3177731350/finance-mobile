const money = new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' });
const signed = (value, format) => value > 0 ? `+${format(value)}` : format(value);

export const comparisonMetrics = Object.freeze({ amountCents: '金额', count: '笔数', averageCents: '单笔均额', share: '占个人净消费' });
export const comparisonBases = Object.freeze({ net: '个人净负担口径', original: '原账口径' });

function ratio(value) {
  if (value && Number((Math.abs(value) * 100).toFixed(1)) === 0) return value > 0 ? '<0.1%' : '>−0.1%';
  return `${(value * 100).toFixed(1)}%`;
}

export function comparisonValue(value, metric, withSign = false) {
  if (value == null) return '—';
  const format = {
    amountCents: cents => cents === 0 ? '¥0' : money.format(cents / 100),
    averageCents: cents => cents === 0 ? '¥0' : money.format(cents / 100),
    count: count => `${Number(count.toFixed(2))} 笔`,
    share: ratio,
    pp: points => `${points.toFixed(1)} pp`,
  }[metric];
  return withSign ? signed(value, format) : format(value);
}

export function coverageLabel(cell) {
  if (!cell || cell.status === 'missing') return '缺资料';
  if (cell.status === 'complete') return '完整覆盖';
  if (cell.coveredThrough && cell.coveredThrough !== cell.cutoffDate) {
    return `部分覆盖 · 连续覆盖至 ${Number(cell.coveredThrough.slice(-2))} 日` + (cell.cutoffDate ? ' · 最晚记录 ' + cell.cutoffDate : '');
  }
  if (cell.status === 'partial') return cell.cutoffDate ? `部分覆盖 · 截至 ${cell.cutoffDate}` : '部分覆盖';
  return '待核实';
}

function metricValue(cell, metric) {
  if (!cell || cell.status === 'missing' || (cell.status === 'partial' && cell[metric] == null &&
      !cell.transactionIds?.length && cell.count == null)) return '缺资料';
  return comparisonValue(cell[metric], metric);
}

function deltaValue(change, metric) {
  if (!change || [change.current, change.previous].some(cell => !cell || cell.status === 'missing')) return '缺资料';
  const value = change[metric];
  if (value == null) return [change.current, change.previous].some(cell => metricValue(cell, metric) === '缺资料') ? '缺资料' : '—';
  if (metric === 'share') return comparisonValue(change.percentagePoints ?? change.sharePoints ?? value * 100, 'pp', true);
  if (change.baseZeros?.[metric] || (value !== 0 && change.previous[metric] === 0)) {
    return `本月新增 ${comparisonValue(value, metric)}`;
  }
  const rate = change.rates?.[metric];
  return [comparisonValue(value, metric, true), rate == null ? '' : comparisonValue(rate, 'share', true)].filter(Boolean).join(' · ');
}

export function comparisonDrill(label, periods) {
  return { label, periods: periods.filter(([, cell]) => cell).map(([month, cell]) => ({
    month, status: cell.status, cutoffDate: cell.cutoffDate, coveredThrough: cell.coveredThrough, accounts: cell.accounts ?? [],
    transactionIds: cell.transactionIds ?? [], duplicateCount: cell.duplicateCount ?? 0,
    balances: cell.balances ?? [], holdings: cell.holdings ?? [],
  })) };
}

export function comparisonView(comparison, basis, selectedMetric, privacy) {
  if (!comparison || privacy) return null;
  const { throughMonth, previousMonth, months } = comparison;
  const baseline = comparison.isBaseline ?? (months.find(item => item.month === previousMonth)?.status === 'missing' &&
    !months.some(item => item.month < throughMonth && item.status !== 'missing'));
  const periods = baseline || !previousMonth ? [throughMonth] : [throughMonth, previousMonth];
  const rows = comparison.modes[basis]?.rows ?? [];
  function project(row) {
    const spending = row.kind === 'expense' || row.kind === 'tag';
    const metric = row.kind === 'ratio' ? 'share' : spending ? selectedMetric : 'amountCents';
    const cells = periods.map(month => row.cells[month]);
    const [current] = cells;
    const change = baseline ? null : row.change;
    const value = (cell, selected) => {
      const text = row.kind === 'ratio' && cell?.share == null && cell?.value != null ?
        metricValue({ ...cell, share: cell.value }, selected) : metricValue(cell, selected);
      return baseline && text === '缺资料' ? '—' : text;
    };
    const paired = [change?.current, change?.previous].map((cell, index) => cell ?? cells[index]);
    const changes = row.kind === 'ratio' && change ? { ...change, current: paired[0], previous: paired[1],
      share: change.share ?? change.value } : change;
    const qty = spending ? [
      change?.count == null ? '' : `笔数 ${comparisonValue(change.count, 'count', true)}`,
      change?.averageCents == null ? '' : `单笔均额 ${comparisonValue(change.averageCents, 'averageCents', true)}`,
    ].filter(Boolean).join(' · ') : '';
    const effects = spending && change?.quantityEffectCents != null && change?.unitAmountEffectCents != null ?
      `笔数变化影响 ${comparisonValue(change.quantityEffectCents, 'amountCents', true)} · 单笔金额变化影响 ${comparisonValue(change.unitAmountEffectCents, 'amountCents', true)}` : '';
    const average = row.kind === 'ratio' ? row.average3?.share ?? row.average3?.value : row.average3?.[metric];
    return {
      key: row.key, label: row.label, kind: row.kind,
      summary: spending ? [value(current, 'amountCents'), value(current, 'count'),
        value(current, 'share')].filter((part, index) => index === 0 || (part !== '—' && part !== '缺资料')).join(' · ') : value(current, metric),
      cells: cells.map((cell, index) => ({ value: value(cell, metric), duplicates: cell?.duplicateCount ?? 0,
        coverage: cell?.status === 'partial' ? coverageLabel(cell) : '',
        label: periods[index], drill: comparisonDrill(row.label, [[periods[index], cell]]) })),
      delta: baseline ? null : {
        value: deltaValue(changes, metric), duplicates: paired.some(cell => cell?.duplicateCount > 0),
        drill: comparisonDrill(row.label, periods.map((month, index) => [month, paired[index]])),
      },
      sameDays: change?.sameDays ?? null,
      comparisonNote: [change?.sampleOnly && '按可见流水', change?.sameAccountScope === false && '账户范围不同'].filter(Boolean).join(' · '),
      qty, effects, average: baseline || average == null ? '' :
        `${row.average3.method === 'ending' ? '窗口期末值' : '近 3 个月均值'} ${comparisonValue(average, metric)}`,
      children: (row.children ?? []).map(project),
    };
  }
  return {
    baseline, periods: periods.map(month => ({ month, coverage: baseline ? '首月基准记录' : coverageLabel(months.find(item => item.month === month)) })),
    rows: rows.map(project),
  };
}
