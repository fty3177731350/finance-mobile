// Shared, dependency-free SVG charts for the desktop ledger and the encrypted mobile PWA.
// Every chart is described as a plain node tree and serialised either to markup (desktop
// innerHTML) or to DOM nodes (mobile). Geometry is expressed only with SVG attributes and
// colours only with CSS classes: no style attributes, inline scripts or event attributes.
// In privacy mode every chart returns the same data-independent placeholder.

import { assetClassLabels, coreAssets, overviewFlow, primaryCategories, reviewText, savingsDifference, traitLabels, transactionMoment } from './finance-views.js';
import { coverageLabel } from './comparison-views.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const currency = new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' });
const defaultAmount = cents => cents == null ? '待核实' : currency.format(cents / 100);
const finite = value => typeof value === 'number' && Number.isFinite(value);
const round = value => Math.round(value * 100) / 100;
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const pct = (value, digits = 1) => {
  if (!finite(value)) return '—';
  const scaled = value * 100;
  if (value !== 0 && Number(Math.abs(scaled).toFixed(digits)) === 0) {
    const unit = (10 ** -digits).toFixed(digits);
    return value > 0 ? `<${unit}%` : `>−${unit}%`;
  }
  return `${scaled.toFixed(digits)}%`;
};
const points = value => finite(value) ? `${value > 0 ? '+' : value < 0 ? '−' : '±'}${Math.abs(value * 100).toFixed(1)} 个百分点` : '';
const monthLabel = month => /^\d{4}-\d{2}/u.test(month ?? '') ? `${Number(month.slice(5, 7))}月` : String(month ?? '');
const MASK_NOTE = '隐私模式已开启，图表已隐藏。';
const MAX_SLOTS = 12;

// ---------------------------------------------------------------------------
// Node tree, markup and DOM serialisation

export function h(tag, attrs = {}, ...children) {
  return { tag, attrs: attrs ?? {}, children: children.flat(Infinity).filter(child => child != null && child !== false && child !== '') };
}

const forbiddenAttribute = name => /^(?:style|on.*|href|xlink:href|src)$/iu.test(name);
const escapeText = value => String(value).replace(/[&<>]/gu, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[char]);
const escapeAttribute = value => String(value).replace(/[&<>"']/gu, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

function attributes(node) {
  return Object.entries(node.attrs).filter(([, value]) => value != null && value !== false).map(([name, value]) => {
    if (forbiddenAttribute(name) || !/^[a-z][a-z0-9:-]*$/iu.test(name)) throw new Error(`图表不允许使用属性 ${name}`);
    return [name, value === true ? '' : String(value)];
  });
}

export function chartMarkup(node) {
  if (node == null || node === false) return '';
  if (typeof node === 'string' || typeof node === 'number') return escapeText(node);
  const attrs = attributes(node).map(([name, value]) => ` ${name}="${escapeAttribute(value)}"`).join('');
  return `<${node.tag}${attrs}>${node.children.map(chartMarkup).join('')}</${node.tag}>`;
}

export function chartElement(node, doc = globalThis.document, inSvg = false) {
  if (typeof node === 'string' || typeof node === 'number') return doc.createTextNode(String(node));
  const svg = inSvg || node.tag === 'svg';
  const element = svg ? doc.createElementNS(SVG_NS, node.tag) : doc.createElement(node.tag);
  for (const [name, value] of attributes(node)) element.setAttribute(name, value);
  for (const child of node.children) element.append(chartElement(child, doc, svg));
  return element;
}

// ---------------------------------------------------------------------------
// Shared building blocks

export function compactAmount(cents) {
  if (!finite(cents)) return '—';
  const yuan = cents / 100;
  const size = Math.abs(yuan);
  const sign = yuan < 0 ? '-' : '';
  const trim = value => (value >= 100 ? value.toFixed(0) : value.toFixed(1)).replace(/\.0$/u, '');
  if (size >= 1e8) return `${sign}¥${trim(size / 1e8)}亿`;
  if (size >= 1e4) return `${sign}¥${trim(size / 1e4)}万`;
  return `${sign}¥${Math.round(size).toLocaleString('zh-CN')}`;
}

function signedAmount(cents, amount) {
  if (!finite(cents)) return amount(null);
  const text = amount(Math.abs(cents));
  return cents > 0 ? `+${text}` : cents < 0 ? `−${text}` : text;
}

function frame(kind, title, { subtitle, body, legend, note, label } = {}) {
  return h('figure', { class: `chart chart-${kind}`, 'aria-label': label ?? title },
    h('figcaption', { class: 'chart-head' }, h('span', { class: 'chart-title' }, title),
      subtitle ? h('span', { class: 'chart-subtitle' }, subtitle) : null),
    body, legend?.length ? h('ul', { class: 'chart-legend' }, legend.map(([tone, text]) =>
      h('li', {}, h('span', { class: `chart-swatch swatch-${tone}`, 'aria-hidden': 'true' }), text))) : null,
    note ? h('p', { class: 'chart-note' }, note) : null);
}

export function maskedChart(title) {
  return h('figure', { class: 'chart chart-masked', 'aria-label': title },
    h('figcaption', { class: 'chart-head' }, h('span', { class: 'chart-title' }, title)),
    h('p', { class: 'chart-placeholder' }, MASK_NOTE));
}

function emptyChart(kind, title, message) {
  return h('figure', { class: `chart chart-${kind} chart-empty`, 'aria-label': title },
    h('figcaption', { class: 'chart-head' }, h('span', { class: 'chart-title' }, title)),
    h('p', { class: 'chart-placeholder' }, message));
}

function scale(low, high, top, bottom) {
  const span = high - low || 1;
  return value => round(top + (high - value) / span * (bottom - top));
}

function domain(values, { includeZero = true, pad = 0.08 } = {}) {
  const numbers = values.filter(finite);
  let low = Math.min(...numbers, ...(includeZero ? [0] : []));
  let high = Math.max(...numbers, ...(includeZero ? [0] : []));
  if (!numbers.length) [low, high] = [0, 1];
  if (low === high) {
    const spread = Math.abs(high) || 100;
    low -= includeZero && low >= 0 ? 0 : spread * 0.5;
    high += spread * 0.5;
  }
  const extra = (high - low) * pad;
  return [low < 0 || !includeZero ? low - extra : low, high + extra];
}

function plot({ width, height, label, low, high, months, svgChildren, highlight }) {
  const mid = Math.round((low + high) / 2);
  const grid = [
    line(0, 6, width, 6, 'chart-gridline'),
    line(0, height / 2, width, height / 2, 'chart-gridline'),
    line(0, height - 6, width, height - 6, 'chart-gridline'),
  ];
  return h('div', { class: 'chart-plot' },
    h('div', { class: 'chart-y', 'aria-hidden': 'true' },
      h('span', {}, compactAmount(high)), h('span', {}, compactAmount(mid)), h('span', {}, compactAmount(low))),
    h('svg', { class: 'chart-svg', viewBox: `0 0 ${width} ${height}`, preserveAspectRatio: 'none', role: 'img', 'aria-label': label,
      focusable: 'false' }, [...grid, ...svgChildren]),
    h('span', { class: 'chart-corner', 'aria-hidden': 'true' }),
    h('ol', { class: `chart-x cols-${months.length}`, 'aria-hidden': 'true' }, months.map(month =>
      h('li', { class: month === highlight ? 'is-highlight' : null, title: month }, monthLabel(month)))));
}

const line = (x1, y1, x2, y2, className) => h('line', { x1: round(x1), y1: round(y1), x2: round(x2), y2: round(y2), class: className,
  'vector-effect': 'non-scaling-stroke' });
const dot = (x, y, className, title) => h('path', { d: `M${round(x)} ${round(y)}h0`, class: `chart-dot ${className ?? ''}`.trim(),
  'vector-effect': 'non-scaling-stroke' }, title ? h('title', {}, title) : null);

function polylineSegments(series, x, y) {
  const segments = [];
  let current = [];
  series.forEach((value, index) => {
    if (finite(value)) current.push([x(index), y(value)]);
    else if (current.length) { segments.push(current); current = []; }
  });
  if (current.length) segments.push(current);
  return segments;
}

const pathOf = segment => segment.map(([px, py], index) => `${index ? 'L' : 'M'}${round(px)} ${round(py)}`).join('');

// Horizontal track used by share, budget, allocation and waterfall rows.
function track(children, label, { width = 100, height = 10 } = {}) {
  return h('svg', { class: 'chart-track', viewBox: `0 0 ${width} ${height}`, preserveAspectRatio: 'none', role: 'img',
    'aria-label': label, focusable: 'false' },
  h('rect', { class: 'track-bg', x: 0, y: 0, width, height, rx: Math.min(height / 2, 4) }), children);
}

// ---------------------------------------------------------------------------
// 1. Multi-month income / expense bars with the monthly balance line

// Retain a calendar slot even for older snapshots which omit entire months.
function trendMonths(trends, limit) {
  const index = month => Number(month.slice(0, 4)) * 12 + Number(month.slice(5)) - 1;
  const months = new Map((Array.isArray(trends) ? trends : []).filter(row => /^\d{4}-(0[1-9]|1[0-2])$/u.test(row?.month))
    .map(row => [index(row.month), row]));
  if (!months.size) return [];
  const last = Math.max(...months.keys());
  const start = Math.max(Math.min(...months.keys()), last - clamp(limit, 1, MAX_SLOTS) + 1);
  return Array.from({ length: last - start + 1 }, (_, i) => {
    const n = start + i;
    return months.get(n) ?? { month: `${String(Math.floor(n / 12)).padStart(4, '0')}-${String(n % 12 + 1).padStart(2, '0')}`, status: 'missing' };
  });
}

export function trendChart(trends, { amount = defaultAmount, privacy = false, limit = MAX_SLOTS } = {}) {
  const title = '多月收支趋势';
  if (privacy) return maskedChart(title);
  const rows = trendMonths(trends, limit).map(row => row.status === 'missing' ? { month: row.month } : row);
  const usable = rows.filter(row => finite(row.incomeCents) || finite(row.expenseCents) || finite(row.netCents));
  if (!usable.length) return emptyChart('trend', title, '收支资料缺失，有入账记录后即可查看趋势。');
  const slot = 48;
  const slots = Math.max(rows.length, 4);
  const width = slots * slot;
  const height = 160;
  const [low, high] = domain(rows.flatMap(row => [row.incomeCents, row.expenseCents, row.netCents]));
  const y = scale(low, high, 6, height - 6);
  const zero = y(0);
  const step = width / rows.length;
  const centre = index => (index + 0.5) * step;
  const barWidth = Math.min(13, Math.max(7, round(step * 0.24)));
  const gap = 2;
  const bar = (value, x, tone, text) => finite(value) && value !== 0 ? h('rect', {
    class: `chart-bar bar-${tone}`, x: round(x), width: barWidth, y: Math.min(y(value), zero), height: Math.max(round(Math.abs(y(value) - zero)), 1), rx: 2,
  }, h('title', {}, text)) : null;
  const children = [line(0, zero, width, zero, 'chart-zero')];
  rows.forEach((row, index) => {
    const cx = centre(index);
    children.push(bar(row.incomeCents, cx - barWidth - gap / 2, 'income', `${row.month} 收入 ${amount(row.incomeCents)}`),
      bar(row.expenseCents, cx + gap / 2, 'expense', `${row.month} 支出 ${amount(row.expenseCents)}`));
  });
  const net = rows.map(row => row.netCents);
  for (const segment of polylineSegments(net, centre, y)) {
    if (segment.length > 1) children.push(h('path', { class: 'chart-line line-net', d: pathOf(segment), 'vector-effect': 'non-scaling-stroke' }));
  }
  net.forEach((value, index) => { if (finite(value)) children.push(dot(centre(index), y(value), 'dot-net', `${rows[index].month} 收支结余 ${amount(value)}`)); });
  const first = rows[0].month;
  const last = rows.at(-1).month;
  return frame('trend', title, {
    subtitle: (first === last ? first : `${first} 至 ${last}`) + (usable.some(row => row.basis === 'net') ? ' · 个人净负担' : ''),
    body: plot({ width, height, low, high, months: rows.map(row => row.month), svgChildren: children,
      label: `近 ${rows.length} 个月收入、支出与收支结余` }),
    legend: [['income', '收入'], ['expense', '支出'], ['net', '收支结余']],
    note: [rows.length === 1 && '目前仅有 1 个月数据，积累更多月份后可对比趋势。',
      ...rows.filter(row => !finite(row.netCents) || row.expenseCents === 0 && row.status === 'complete')
        .map(row => `${row.month} ${finite(row.netCents) ? '支出 ' + amount(0) : '缺资料'}`)].filter(Boolean).join(' · '),
  });
}

// ---------------------------------------------------------------------------
// 1b. Net worth trend (area + line)

export function netWorthChart(trends, { amount = defaultAmount, privacy = false, limit = MAX_SLOTS } = {}) {
  const title = '净资产走势';
  if (privacy) return maskedChart(title);
  const rows = trendMonths(trends, limit);
  const values = rows.map(row => (row.assetStatus ?? row.status) === 'missing' ? null : row.netWorthCents);
  const known = values.filter(finite);
  if (!known.length) return emptyChart('networth', title, '净资产缺资料，核实账户余额后即可查看净资产走势。');
  const slot = 48;
  const width = Math.max(rows.length, 4) * slot;
  const height = 140;
  const [low, high] = domain(values, { includeZero: false, pad: 0.12 });
  const y = scale(low, high, 8, height - 6);
  const step = width / rows.length;
  const centre = index => (index + 0.5) * step;
  const children = [];
  if (low < 0 && high > 0) children.push(line(0, y(0), width, y(0), 'chart-zero'));
  for (const segment of polylineSegments(values, centre, y)) {
    if (segment.length > 1) {
      children.push(h('path', { class: 'chart-area area-networth', d: `${pathOf(segment)}L${segment.at(-1)[0]} ${height}L${segment[0][0]} ${height}Z` }),
        h('path', { class: 'chart-line line-networth', d: pathOf(segment), 'vector-effect': 'non-scaling-stroke' }));
    }
  }
  values.forEach((value, index) => { if (finite(value)) children.push(dot(centre(index), y(value), 'dot-networth', `${rows[index].month} 综合净资产 ${amount(value)}`)); });
  const latestIndex = values.findLastIndex(finite);
  const previous = values[latestIndex - 1];
  const change = finite(previous) ? values[latestIndex] - previous : null;
  return frame('networth', title, {
    subtitle: `${rows[latestIndex].month} · ${amount(values[latestIndex])}${finite(change) ? ` · 较上期 ${signedAmount(change, amount)}` : ''}`,
    body: plot({ width, height, low, high, months: rows.map(row => row.month), svgChildren: children, highlight: rows[latestIndex].month,
      label: `近 ${rows.length} 个月综合净资产` }),
    legend: [['networth', '综合净资产（含独立持仓）']],
    note: known.length < values.length ? '部分月份净资产待核实，折线在缺失月份处断开。' : known.length === 1 ? '目前仅有 1 个月净资产数据。' : null,
  });
}

// ---------------------------------------------------------------------------
// 2. Category share bars, essential / discretionary split and budget usage

export function categoryShareChart(categories, { amount = defaultAmount, privacy = false, type = 'expense', title } = {}) {
  const heading = title ?? (type === 'income' ? '收入来源占比' : '支出去向');
  if (privacy) return maskedChart(heading);
  const key = `${type}Cents`;
  const items = (Array.isArray(categories) ? categories : []).map(row => ({ name: row?.name || '未分类', cents: row?.[key] }))
    .filter(row => finite(row.cents) && row.cents > 0).sort((a, b) => b.cents - a.cents || a.name.localeCompare(b.name, 'zh-CN'));
  const total = items.reduce((sum, row) => sum + row.cents, 0);
  if (!total) return emptyChart('share', heading, type === 'income' ? '本月暂无收入记录。' : '本月暂无支出记录。');
  return frame('share', heading, {
    subtitle: `合计 ${amount(total)}`,
    body: h('ol', { class: 'chart-rows' }, items.map((row, index) => {
      const share = row.cents / total;
      const barWidth = round(share * 100);
      const tiny = share > 0 && barWidth === 0;
      return h('li', { class: 'chart-row' },
        h('button', { type: 'button', class: 'category-hit', 'data-pick': `${type}:${index}`, 'data-anchor-key': `chart:${type}:${index}` },
        h('span', { class: 'chart-row-head' }, h('span', { class: 'chart-row-name' }, row.name,
          tiny ? h('span', { class: 'badge' }, '极小占比') : null),
        h('span', { class: 'chart-row-value' }, `${amount(row.cents)} · ${pct(share)}`)),
        track(barWidth > 0 ? h('rect', { class: `track-fill tone-${index % 6}`, x: 0, y: 0, width: barWidth, height: 10, rx: 4 }) : null,
          `${row.name} 占比 ${pct(share)}`)));
    })),
  });
}

export function spendingStructureChart(spending, { amount = defaultAmount, privacy = false } = {}) {
  const title = '刚性与弹性消费结构';
  if (privacy) return maskedChart(title);
  const periods = [['当月', spending?.current], ['近三月月均', spending?.monthlyAverage]].filter(([, row]) => row);
  const parts = [['essential', '刚性必要', 'essentialCents'], ['discretionary', '弹性可选', 'discretionaryCents'], ['unassigned', '属性待补', 'unassignedCents']];
  const rows = periods.map(([label, row]) => ({ label, values: parts.map(([tone, name, key]) => ({ tone, name, cents: finite(row[key]) ? Math.max(row[key], 0) : 0 })) }))
    .map(row => ({ ...row, total: row.values.reduce((sum, part) => sum + part.cents, 0) })).filter(row => row.total > 0);
  if (!rows.length) return emptyChart('structure', title, '本月暂无可拆分的消费记录。');
  return frame('structure', title, {
    body: h('ol', { class: 'chart-rows' }, rows.map(row => {
      let x = 0;
      const essential = row.values[0].cents / row.total;
      return h('li', { class: 'chart-row' },
        h('div', { class: 'chart-row-head' }, h('span', { class: 'chart-row-name' }, row.label),
          h('span', { class: 'chart-row-value' }, `刚性 ${pct(essential)} · ${amount(row.total)}`)),
        track(row.values.filter(part => part.cents > 0).map(part => {
          const width = part.cents / row.total * 100;
          const barWidth = round(width);
          const rect = barWidth > 0 ? h('rect', { class: `track-fill fill-${part.tone}`, x: round(x), y: 0, width: barWidth, height: 10 },
            h('title', {}, `${part.name} ${amount(part.cents)} · ${pct(part.cents / row.total)}`)) : null;
          x += width;
          return rect;
        }), `${row.label}刚性必要占 ${pct(essential)}`),
        h('ul', { class: 'chart-split' }, row.values.map(part => {
          const share = part.cents / row.total;
          return h('li', {},
            h('span', { class: `chart-swatch swatch-${part.tone}`, 'aria-hidden': 'true' }),
            `${part.name} ${amount(part.cents)}${part.cents > 0 ? ` · ${pct(share)}` : ''}`,
            part.cents > 0 && round(share * 100) === 0 ? h('span', { class: 'badge' }, '极小占比') : null);
        })));
    })),
    note: spending?.sampleStatus === 'estimated' ? '近三月月均样本为暂估。' : null,
  });
}

export function budgetChart(budget, { amount = defaultAmount, privacy = false, limit = 8 } = {}) {
  const title = '预算消耗进度';
  if (privacy) return maskedChart(title);
  if (budget && budget.spentCents === null) return emptyChart('budget', title, '本月收支缺资料，预算占用待核实。');
  const isOver = row => {
    const spent = finite(row.spentCents) ? row.spentCents : 0;
    return (finite(row.overBudgetCents) && row.overBudgetCents > 0) || spent > row.limitCents;
  };
  const overAmount = row => {
    if (finite(row.overBudgetCents)) return Math.max(row.overBudgetCents, 0);
    const spent = finite(row.spentCents) ? row.spentCents : 0;
    return Math.max(0, spent - row.limitCents);
  };
  const rankUsage = row => {
    if (row.limitCents === 0) return isOver(row) ? Number.POSITIVE_INFINITY : 0;
    const spent = finite(row.spentCents) ? row.spentCents : 0;
    return finite(row.usageRate) ? row.usageRate : spent / row.limitCents;
  };
  const totalRow = finite(budget?.limitCents) && budget.limitCents >= 0 ? [{ name: '月度总预算', ...budget, total: true }] : [];
  const allCategories = (Array.isArray(budget?.categories) ? budget.categories : [])
    .filter(row => finite(row?.limitCents) && row.limitCents >= 0)
    .map(row => ({ name: row.category || '未分类', ...row }));
  const overCount = allCategories.filter(isOver).length;
  const shownCategories = allCategories.slice().sort((a, b) => {
    const ua = rankUsage(a);
    const ub = rankUsage(b);
    if (ua !== ub) return ub > ua ? 1 : -1;
    return (overAmount(b) - overAmount(a)) || ((b.spentCents ?? 0) - (a.spentCents ?? 0)) || a.name.localeCompare(b.name, 'zh-CN');
  }).slice(0, limit);
  const rows = [...totalRow, ...shownCategories];
  if (!rows.length) return emptyChart('budget', title, '在财务规划中设置预算后，即可查看消耗进度。');
  const totalSubtitle = rows[0].total ? (rows[0].limitCents === 0 ?
    (isOver(rows[0]) ? '总预算已超支' : '总预算 ¥0') : `已用 ${pct(rows[0].usageRate)}`) : null;
  return frame('budget', title, {
    subtitle: overCount ? `${overCount} 个分类超支` : totalSubtitle,
    body: h('ol', { class: 'chart-rows' }, rows.map(row => {
      const zeroLimit = row.limitCents === 0;
      const spent = finite(row.spentCents) ? row.spentCents : 0;
      const usage = zeroLimit ? null : (finite(row.usageRate) ? row.usageRate : spent / row.limitCents);
      const over = isOver(row);
      const overCents = overAmount(row);
      const tone = over ? 'over' : (finite(usage) && usage >= 0.85) ? 'warn' : 'ok';
      const span = zeroLimit ? 1 : Math.max(1, usage);
      const fill = zeroLimit ? (over ? 100 : 0) : clamp(usage / span * 100, 0, 100);
      const barWidth = round(fill);
      const limitX = round(100 / span);
      const usageText = zeroLimit ? '不适用' : pct(usage);
      return h('li', { class: `chart-row${row.total ? ' is-total' : ''}` },
        h('div', { class: 'chart-row-head' }, h('span', { class: 'chart-row-name' }, row.name,
          over ? h('span', { class: 'badge badge-over' }, '超支') : null),
        h('span', { class: 'chart-row-value' }, `${amount(spent)} / ${amount(row.limitCents)} · ${usageText}`)),
        track([barWidth > 0 ? h('rect', { class: `track-fill fill-budget-${tone}`, x: 0, y: 0, width: barWidth, height: 10, rx: 4 }) : null,
          over && !zeroLimit ? line(limitX, 0, limitX, 10, 'track-limit') : null],
        `${row.name}预算使用率 ${usageText}`),
        over && overCents > 0 ? h('p', { class: 'chart-row-note tone-bad' }, `超出 ${amount(overCents)}`) :
          finite(row.remainingCents) ? h('p', { class: 'chart-row-note' }, `剩余 ${amount(row.remainingCents)}`) : null);
    })),
    note: allCategories.length > shownCategories.length ? `已展示消耗最高的 ${shownCategories.length} 个分类（共 ${allCategories.length} 个预算分类）。` : null,
  });
}

// ---------------------------------------------------------------------------
// 3. Net worth bridge waterfall (horizontal so every label stays legible on a phone)

export function bridgeWaterfall(bridge, { amount = defaultAmount, privacy = false, baseline = false } = {}) {
  const title = '净资产变动解释';
  if (privacy) return maskedChart(title);
  if (!bridge) return emptyChart('waterfall', title, '本月暂无净资产变动数据。');
  if (!finite(bridge.openingCents) || !finite(bridge.closingCents)) {
    return emptyChart('waterfall', title, baseline ? '本月期初或所选日净资产待核实，补齐余额后显示变动。' : '上月末或所选日净资产待核实，补齐余额后显示瀑布图。');
  }
  const steps = [
    ['当期收支结余', bridge.operatingSurplusCents, true], ['未实现估值变动', bridge.unrealizedCents, true],
    ['历史更正与修订', bridge.historyCents], ['核实覆盖范围变化', bridge.coverageCents],
    ['跨月期初调整', bridge.carryAdjustmentCents ?? 0], ['未解释差额', bridge.residualCents, true],
  ].filter(([, value, always]) => finite(value) && (always || value !== 0));
  let running = bridge.openingCents;
  const rows = [{ label: baseline ? '本月期初净资产' : '上月末净资产', start: null, end: running, kind: 'total' }];
  for (const [label, value] of steps) {
    rows.push({ label, start: running, end: running + value, value, kind: value > 0 ? 'up' : value < 0 ? 'down' : 'flat' });
    running += value;
  }
  rows.push({ label: '截至所选日净资产', start: null, end: bridge.closingCents, kind: 'total' });
  const ends = rows.flatMap(row => [row.start, row.end]).filter(finite);
  let low = Math.min(...ends);
  let high = Math.max(...ends);
  const span = high - low || Math.abs(high) || 100;
  if (low > 0 && low <= span * 3) low = 0;
  if (high < 0 && -high <= span * 3) high = 0;
  const truncated = low > 0 || high < 0;
  const pad = (high - low || span) * 0.04;
  const [from, to] = [low - (low === 0 ? 0 : pad), high + (high === 0 ? 0 : pad)];
  const width = 1000;
  const x = value => round((value - from) / (to - from || 1) * width);
  const base = clamp(0, from, to);
  return frame('waterfall', title, {
    subtitle: `${amount(bridge.openingCents)} → ${amount(bridge.closingCents)}`,
    body: h('ol', { class: 'chart-rows waterfall-rows' }, rows.map(row => {
      const [a, b] = row.kind === 'total' ? [truncated ? from : base, row.end] : [row.start, row.end];
      const left = Math.min(x(a), x(b));
      const size = Math.max(Math.abs(x(b) - x(a)), 3);
      return h('li', { class: `chart-row waterfall-${row.kind}` },
        h('div', { class: 'chart-row-head' }, h('span', { class: 'chart-row-name' }, row.label),
          h('span', { class: 'chart-row-value' }, row.kind === 'total' ? amount(row.end) : signedAmount(row.value, amount))),
        track([h('rect', { class: `track-fill step-${row.kind}`, x: round(Math.min(left, width - size)), y: 1, width: round(size), height: 10, rx: 2 }),
          row.kind !== 'total' ? line(x(row.end), 0, x(row.end), 12, 'track-guide') : null],
        `${row.label} ${row.kind === 'total' ? amount(row.end) : signedAmount(row.value, amount)}`, { width, height: 12 }));
    })),
    note: [truncated ? `总额柱自 ${compactAmount(from)} 起绘制，以便看清各项变动。` : '',
      finite(bridge.effectiveSurplusCents) && bridge.effectiveSurplusCents !== bridge.operatingSurplusCents ?
        `更正后当期收支结余为 ${amount(bridge.effectiveSurplusCents)}。` : ''].filter(Boolean).join(' ') || null,
  });
}

// ---------------------------------------------------------------------------
// 4. Asset allocation: actual vs target share

export function allocationChart(allocation, { privacy = false, labels = assetClassLabels } = {}) {
  const title = '资产配置：实际与目标';
  if (privacy) return maskedChart(title);
  const rows = (Array.isArray(allocation?.rows) ? allocation.rows : []).filter(row => finite(row?.actualRate) || finite(row?.targetRate));
  if (!rows.length || rows.every(row => !finite(row.actualRate) && !finite(row.targetRate))) {
    return emptyChart('allocation', title, '核实资产余额或设置目标占比后，即可对比资产配置。');
  }
  const hasTarget = rows.some(row => finite(row.targetRate));
  return frame('allocation', title, {
    body: h('ol', { class: 'chart-rows' }, rows.map((row, index) => {
      const actual = finite(row.actualRate) ? clamp(row.actualRate, 0, 1) : 0;
      const target = finite(row.targetRate) ? clamp(row.targetRate, 0, 1) : null;
      const deviation = finite(row.deviationRate) ? row.deviationRate : target == null || !finite(row.actualRate) ? null : row.actualRate - target;
      const tone = deviation == null ? 'neutral' : Math.abs(deviation) < 0.05 ? 'good' : 'warn';
      const label = labels[row.assetClass] ?? assetClassLabels[row.assetClass] ?? row.assetClass ?? `资产 ${index + 1}`;
      return h('li', { class: 'chart-row' },
        h('div', { class: 'chart-row-head' }, h('span', { class: 'chart-row-name' }, label),
          h('span', { class: 'chart-row-value' }, `实际 ${pct(row.actualRate)}${target == null ? '' : ` · 目标 ${pct(target)}`}`)),
        track([h('rect', { class: `track-fill tone-${index % 6}`, x: 0, y: 1, width: round(actual * 100), height: 10, rx: 4 }),
          target == null ? null : line(target * 100, 0, target * 100, 12, 'track-target')],
        `${label} 实际 ${pct(row.actualRate)}${target == null ? '' : `，目标 ${pct(target)}`}`, { height: 12 }),
        deviation == null ? null : h('p', { class: `chart-row-note tone-${tone}` }, `偏离 ${points(deviation)}`));
    })),
    legend: hasTarget ? [['allocation', '实际占比'], ['target', '目标占比刻度']] : [['allocation', '实际占比']],
    note: hasTarget ? null : '尚未设置资产目标占比。',
  });
}

// ---------------------------------------------------------------------------
// 5. 12-month liquidity forecast with the emergency fund line

export function forecastChart(forecast, { amount = defaultAmount, privacy = false } = {}) {
  const title = '未来 12 个月流动资金预测';
  if (privacy) return maskedChart(title);
  if (forecast?.expensesModeled === false) return emptyChart('forecast', title, '未来支出尚未建模，暂无法判断资金缺口。');
  const months = (Array.isArray(forecast?.months) ? forecast.months : []).filter(row => row && /^\d{4}-\d{2}$/u.test(row.month)).slice(0, MAX_SLOTS);
  if (!months.length) return emptyChart('forecast', title, '暂无可预测的月份。');
  const pending = forecast.pending || forecast.startingBalanceStatus === 'partial' || !finite(forecast.startingLiquidCents);
  const slot = 40;
  const width = months.length * slot;
  const height = 160;
  const centre = index => index * slot + slot / 2;
  const labels = months.map(row => row.month);
  if (pending) {
    const net = months.map(row => row.netCents);
    const [low, high] = domain(net);
    const y = scale(low, high, 6, height - 6);
    const zero = y(0);
    const children = [line(0, zero, width, zero, 'chart-zero')];
    months.forEach((row, index) => {
      if (!finite(row.netCents) || row.netCents === 0) return;
      children.push(h('rect', { class: `chart-bar bar-${row.netCents >= 0 ? 'income' : 'expense'}`, x: index * slot + 11, width: 18,
        y: Math.min(y(row.netCents), zero), height: Math.max(round(Math.abs(y(row.netCents) - zero)), 0.5), rx: 2 },
      h('title', {}, `${row.month} 预计净变动 ${signedAmount(row.netCents, amount)}`)));
    });
    return frame('forecast', title, {
      subtitle: `${labels[0]} 至 ${labels.at(-1)} · ${forecast.pending ? '前提待补' : '起点待核实'}`,
      body: plot({ width, height, low, high, months: labels, svgChildren: children, label: '未来 12 个月预计月度净现金流' }),
      legend: [['income', '预计净流入'], ['expense', '预计净流出']],
      note: forecast.pending ? forecast.notice : forecast.startingBalanceStatus === 'partial' ? '起点仅含部分已核实账户，暂按月度净现金流展示；核实全部流动账户后显示资金走势。' :
        '起点流动资产待核实，暂按月度净现金流展示；核实余额后显示资金走势与应急金红线。',
    });
  }
  const ending = months.map(row => row.endingLiquidCents);
  const target = finite(forecast.emergencyTargetCents) ? forecast.emergencyTargetCents : null;
  const [low, high] = domain([...ending, forecast.startingLiquidCents, target]);
  const y = scale(low, high, 8, height - 6);
  const children = [];
  if (low < 0) children.push(line(0, y(0), width, y(0), 'chart-zero'));
  for (const segment of polylineSegments(ending, centre, y)) {
    if (segment.length > 1) {
      children.push(h('path', { class: 'chart-area area-forecast', d: `${pathOf(segment)}L${segment.at(-1)[0]} ${height}L${segment[0][0]} ${height}Z` }),
        h('path', { class: 'chart-line line-forecast', d: pathOf(segment), 'vector-effect': 'non-scaling-stroke' }));
    }
  }
  if (target != null) children.push(line(0, y(target), width, y(target), 'chart-emergency'));
  let lowestIndex = -1;
  ending.forEach((value, index) => { if (finite(value) && (lowestIndex < 0 || value < ending[lowestIndex])) lowestIndex = index; });
  if (lowestIndex >= 0) children.push(line(centre(lowestIndex), 0, centre(lowestIndex), height, 'chart-guide'));
  months.forEach((row, index) => {
    if (!finite(row.endingLiquidCents)) return;
    const tone = row.hasShortfall || row.endingLiquidCents < 0 ? 'is-shortfall' : row.belowEmergency ? 'is-below' : '';
    children.push(dot(centre(index), y(row.endingLiquidCents), `dot-forecast ${tone}`.trim(), `${row.month} 预计期末 ${amount(row.endingLiquidCents)}`));
  });
  const lowest = lowestIndex >= 0 ? months[lowestIndex] : null;
  const hasMissing = months.some(row => !finite(row.endingLiquidCents));
  const completeHorizon = !hasMissing && months.length === MAX_SLOTS;
  const shortfall = months.find(row => row.hasShortfall === true || (finite(row.endingLiquidCents) && row.endingLiquidCents < 0));
  const below = months.filter(row => row.belowEmergency === true || (target != null && finite(row.endingLiquidCents) && row.endingLiquidCents < target)).length;
  const unknownTargetStatus = target != null && months.some(row => !finite(row.endingLiquidCents) || row.belowEmergency === null);
  const note = shortfall ? `首次资金缺口 ${forecast.firstShortfallDate ?? shortfall.month}，请提前安排资金。` :
    forecast.basis === 'daily' ? (below ? `有 ${below} 个月日内低于安全底线。` : '在已录入的计划内，预计日内水位均符合安全底线。') :
    below ? `有 ${below} 个月低于应急金目标${hasMissing ? '（另有部分月份资料不足）' : ''}。` :
    target == null ? (hasMissing ? '部分预测月份资料不足，且尚未设定应急金目标。' : '尚未设定应急金目标。') :
    !completeHorizon || unknownTargetStatus ? '预测资料不足，尚无法确认未来 12 个月均满足应急金目标。' :
    '未来 12 个月均不低于应急金目标。';
  return frame('forecast', title, {
    subtitle: lowest ? `${forecast.basis === 'daily' ? '月末最低' : '最低'} ${lowest.month} · ${amount(lowest.endingLiquidCents)}` : null,
    body: plot({ width, height, low, high, months: labels, svgChildren: children, highlight: lowest?.month, label: '未来 12 个月预计期末流动资金' }),
    legend: [['forecast', '预计期末流动资金'], ...(target != null ? [['emergency', `${forecast.basis === 'daily' ? '安全底线' : '应急金目标'} ${amount(target)}`]] : [])],
    note,
  });
}

// ---------------------------------------------------------------------------
// 6. Four-dimension financial health tiles

function ring(progress, tone, label) {
  const value = finite(progress) ? round(clamp(progress, 0, 1) * 100) : 0;
  return h('svg', { class: `health-ring tone-${tone}`, viewBox: '0 0 36 36', role: 'img', 'aria-label': label, focusable: 'false' },
    h('circle', { class: 'ring-track', cx: 18, cy: 18, r: 15.9155 }),
    value > 0 ? h('circle', { class: 'ring-value', cx: 18, cy: 18, r: 15.9155, 'stroke-dasharray': `${value} ${round(100 - value)}`,
      transform: 'rotate(-90 18 18)' }) : null);
}

export function healthCard(health, { privacy = false } = {}) {
  const title = '财务健康四维比率';
  if (privacy) return maskedChart(title);
  const ratios = health?.ratios;
  if (!ratios || typeof ratios !== 'object') return emptyChart('health', title, '有入账记录和已核实余额后即可计算健康比率。');
  const safe = value => value && typeof value === 'object' ? value : {};
  const savings = safe(ratios.savings);
  const essential = safe(ratios.essential);
  const emergency = safe(ratios.emergency);
  const investment = safe(ratios.investment);
  const months = value => finite(value) ? `${value.toFixed(1)} 个月` : '待核实';
  const delta = (value, label, inverse = false) => finite(value) && value !== 0 ? h('span', {
    class: `health-delta ${(value > 0) !== inverse ? 'is-up' : 'is-down'}`,
  }, `${value > 0 ? '▲' : '▼'} ${label} ${points(value)}`) : finite(value) ? h('span', { class: 'health-delta' }, `${label}持平`) : null;
  const versus = (actual, target) => finite(actual) && finite(target) && target > 0 ? actual / target : finite(actual) ? actual : null;
  const toneOf = (actual, target) => !finite(actual) ? 'pending' : actual < 0 ? 'bad' : finite(target) ? (actual >= target ? 'good' : 'warn') : 'neutral';
  const tiles = [
    { name: '储蓄率', value: pct(savings.actualRate), progress: versus(savings.actualRate, savings.targetRate),
      tone: toneOf(savings.actualRate, savings.targetRate), sub: finite(savings.targetRate) ? `目标 ${pct(savings.targetRate)}` : '未设目标',
      delta: delta(savings.changeRate, '较上月') },
    { name: '刚性支出占比', value: pct(essential.actualRate), progress: essential.actualRate,
      tone: finite(essential.actualRate) ? 'neutral' : 'pending', sub: finite(essential.averageRate) ? `近三月 ${pct(essential.averageRate)}` : '近三月待补',
      delta: finite(essential.actualRate) && finite(essential.averageRate) ? delta(essential.actualRate - essential.averageRate, '较近三月', true) : null },
    { name: '应急金覆盖', value: months(emergency.totalCoverageMonths),
      progress: finite(emergency.totalCoverageMonths) && finite(emergency.targetMonths) && emergency.targetMonths > 0 ?
        emergency.totalCoverageMonths / emergency.targetMonths : null,
      tone: !finite(emergency.totalCoverageMonths) ? 'pending' : finite(emergency.targetMonths) ?
        (emergency.totalCoverageMonths >= emergency.targetMonths ? 'good' : 'warn') : 'neutral',
      sub: finite(emergency.targetMonths) ? `目标 ${emergency.targetMonths.toFixed(1)} 个月` : '未设目标',
      delta: emergency.pendingCount ? h('span', { class: 'badge badge-pending' }, `${emergency.pendingCount} 个账户待核实`) : null },
    { name: '生息／投资资产占比', value: pct(investment.actualRate), progress: versus(investment.actualRate, investment.targetRate),
      tone: toneOf(investment.actualRate, investment.targetRate), sub: finite(investment.targetRate) ? `目标 ${pct(investment.targetRate)}` : '未设目标',
      delta: delta(investment.changeRate, '较上月') },
  ];
  return h('figure', { class: 'chart chart-health', 'aria-label': title },
    h('figcaption', { class: 'chart-head' }, h('span', { class: 'chart-title' }, title),
      health.targetLabel && span('signal-label', '个人净负担 · ' + health.targetLabel)),
    h('div', { class: 'health-grid' }, tiles.map(tile => h('article', { class: `health-tile tone-${tile.tone}` },
      ring(tile.progress, tile.tone, `${tile.name} ${tile.value}`),
      h('div', { class: 'health-copy' }, h('span', { class: 'health-name' }, tile.name),
        h('strong', { class: 'health-value' }, tile.value), h('span', { class: 'health-sub' }, tile.sub), tile.delta)))));
}

// The two clients share these semantic controls and the same safe renderer.
// Ledger strings only become text nodes. Actions contain known keys or indexes.
const span = (className, ...text) => h('span', { class: className }, text);
const strong = (className, text) => h('strong', { class: className }, text);
const note = text => h('p', { class: 'signal-note' }, text);
const title = (label, suffix) => h('div', { class: 'signal-heading' }, h('h3', {}, label), suffix);
const direction = value => value == null ? 'faint' : value < 0 ? 'loss' : 'gain';
const amountTone = (cents, color, amount) => strong(`signal-number ${finite(cents) ? color : 'faint'}`, amount(cents));
const valuePair = (label, value, tone = '') => span('signal-pair', span('signal-label', label), strong(`signal-number ${tone}`, value));
const clickRow = (className, key, ...body) => h('button', { type: 'button', class: className, 'data-pick': key,
  'data-anchor-key': 'list:' + key }, body);
const covered = report => report?.isBaseline ? span('signal-pill', '首月基准记录') : null;
const pane = (className, ...children) => h('section', { class: 'signal-pane ' + className }, children);
const maskedPanel = () => h('div', { class: 'chart-masked signal-masked', 'aria-hidden': 'true' }, span('mask-line'), span('mask-line'));
const icons = {
  calendar: 'M4.5 6.5a2 2 0 0 1 2-2h11a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2v-11z M4.5 10h15 M8.5 3v3.5 M15.5 3v3.5 M8.5 13.5h2 M13.5 13.5h2.5 M8.5 16.5h2',
  merchants: 'M3.5 10l2-5.5h13l2 5.5 M3.5 10q2 3.8 4.8 0 3.7 3.8 7.4 0 2.8 3.8 4.8 0 M5.5 13v6.5h13V13 M10 19.5v-4.5h4v4.5',
  insights: 'M12 3.5a8.5 8.5 0 1 0 8.5 8.5H12V3.5z M15 3.5v5.5h5.5a5.5 5.5 0 0 0-5.5-5.5z',
  yearReview: 'M5.5 4h10l3 3v12.5a1.5 1.5 0 0 1-1.5 1.5H7a1.5 1.5 0 0 1-1.5-1.5V4z M8.5 9.5h4 M8.5 13.5h7 M8.5 17h5',
  attribution: 'M3.5 19.5h17 M5.5 16.5v-5h3.5v5 M10.2 9.5h3.6v4h-3.6z M15 4.5h3.5v5H15z',
  income: 'M4.5 5.5a1.5 1.5 0 0 1 1.5-1.5h12a1.5 1.5 0 0 1 1.5 1.5v13a1.5 1.5 0 0 1-1.5 1.5H6a1.5 1.5 0 0 1-1.5-1.5v-13z M8 14l2.8-3.5 2.7 2 3-4.5 M8 17h8',
  balance: 'M12 3.5v17 M5.5 20.5h13 M3.5 7.5l8.5-3 8.5 3 M5.5 7.5l-2.5 7.2q2.7 2.8 5.4 0L5.5 7.5 M18.5 7.5l-2.7 7.2q2.7 2.8 5.4 0l-2.7-7.2',
  cashFlow: 'M4 7.5h15.5l-3.8-3.8 M20 16.5H4.5l3.8 3.8 M4 11.5h5.5 M14.5 12.5H20',
  impact: 'M4.5 6.5h15 M12 2.5v4 M7.5 6.5v7.5 M12 6.5v11.5 M16.5 6.5v5 M5.5 14h4 M10 18h4 M14.5 11.5h4 M12 18v3.5',
  arrow: 'M5 12h14m-5.5-5.5L19 12l-5.5 5.5',
  bank: 'M3.5 8.5 12 4l8.5 4.5H3.5z M6.5 11.5v6 M12 11.5v6 M17.5 11.5v6 M3.5 20h17',
  wallet: 'M19.5 7.5H4.5V5.8l12.5-2v3.7 M4.5 7.5v10.5a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5V7.5 M19.5 11.5h-4.5v3.6h4.5',
  fund: 'M12 20.5v-10 M12 15Q3 14 3.5 5.5q7.5 0 8.5 9.5 M12 11.5q.5-8.5 8.5-7.5-.5 7.5-8.5 7.5',
  less: 'M6 6l12 12M7 18h11V7',
  more: 'M6 18 18 6M7 6h11v11',
};
export function signalIcon(key) {
  return h('svg', { class: 'signal-icon', viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false' },
    h('path', { d: icons[key] }));
}

function ribbon(parts, label) {
  const total = parts.reduce((sum, [, value]) => sum + (value > 0 ? value : 0), 0);
  let x = 0;
  return track(parts.filter(([, value]) => value > 0).map(([tone, value]) => {
    const width = value / total * 100;
    const part = h('rect', { class: `signal-fill ${tone}`, x, y: 0, width, height: 10 });
    x += width;
    return part;
  }), label);
}

function meter(value, max, tone, label) {
  if (!finite(value) || !finite(max)) return null;
  const filled = max === 0 ? (value > 0 ? 100 : 0) : clamp(value / max * 100, 0, 100);
  return track(filled ? h('rect', { class: `signal-fill ${tone}`, x: 0, y: 0, width: filled, height: 10, rx: 3 }) : null, label);
}

function savingsGauge(rate) {
  const tone = direction(rate);
  const fraction = finite(rate) ? clamp(rate, 0, 1) : 0;
  const arc = 'M18 64A42 42 0 1 1 102 64';
  const reading = pct(rate);
  if (reading.length > 7) return span('extended-rate ' + tone, span('signal-label', '结余率'), strong('', reading));
  return span('savings-gauge ' + tone + (reading.length > 5 ? ' compact-rate' : ''),
    h('svg', { viewBox: '0 0 120 104', 'aria-hidden': 'true' },
      Array.from({ length: 31 }, (_, i) => h('path', { d: i % 5 ? 'M60 12v3' : 'M60 8v7', class: 'gauge-tick',
        transform: `rotate(${(i - 15) * 6} 60 64)` })),
      h('path', { class: 'gauge-base', d: arc, pathLength: 100 }),
      fraction ? h('path', { class: 'gauge-arc', d: arc, pathLength: 100, 'stroke-dasharray': `${round(fraction * 100)} 100` }) : null),
    strong('gauge-reading', reading), span('signal-label', '结余率'));
}

const overviewButton = (key, className, ...children) => h('button', { class: 'overview-button ' + className,
  type: 'button', 'data-overview': key, 'data-anchor-key': 'overview:' + key }, children);

export function overviewPanel(overview, { amount = defaultAmount, manual = false, privacy = false, today, prediction } = {}) {
  if (privacy) return maskedPanel();
  if (!overview) return pane('overview-empty', note('请同步新版快照以查看概览。'));
  const { assets, cash, action, month, latestActiveMonth } = overview;
  const flow = overviewFlow(overview, manual);
  const { budget, progress, coverage, available } = flow;
  const isRecent = flow.month !== month;
  const pending = cash.pendingAccounts;
  const budgetTone = controlTone(budget.spentCents, budget.limitCents);
  const optional = value => finite(value) ? amount(value) : '缺资料';
  const currentStatus = { balanced: '已对平', pending: '有待核对', empty: '待补资料' }[overview.reconciliationStatus];
  const target = available && savingsDifference(flow.savings, amount);
  // An offline snapshot can outlive its build date. Only the calendar moves.
  const calendarMonth = today && `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
  const elapsed = !today ? progress.elapsed : flow.month < calendarMonth ? progress.days :
    flow.month === calendarMonth ? today.getDate() : 0;
  const progressLabel = `${elapsed} / ${progress.days} 天 · ${pct(elapsed / progress.days)}`;
  const covered = coverageLabel(coverage) + (coverage.status === 'complete' && coverage.cutoffDate ? ' · 截至 ' + coverage.cutoffDate : '');
  const pendingLabel = pending.length ? `待核实 ${pending.length} 个账户 · ${pending.slice(0, 2).join('、')}${pending.length > 2 ? '等' : ''}` :
    cash.date ? '已登记现金账户均已核实' : '暂无已核实现金账户';
  const assetNotes = [!assets.liabilityRegistered && '负债尚未登记',
    assets.estimatedCount && `${assets.estimatedCount} 项推算或沿用估值`, assets.unverifiedCount && `${assets.unverifiedCount} 项金额待补`].filter(Boolean);
  return h('div', { class: 'overview-command', 'data-enter': true },
    prediction,
    pane('overview-assets asset-hero',
      overviewButton('assets', 'overview-figure', span('signal-heading', strong('hero-label', '已登记净资产'), signalIcon('arrow')),
        strong('hero-value ' + direction(assets.netWorthCents), amount(assets.netWorthCents)),
        span('signal-label', assets.date ? `截至 ${assets.date}` : '暂无估值日期', assetNotes.length ? ' · ' + assetNotes.join(' · ') : '')),
      overviewButton('cash', 'overview-cash', span('signal-spread', strong('hero-label', '已核实可用现金'), amountTone(cash.verifiedCents, 'ice', amount)),
        span('signal-label', cash.date ? `核实于 ${cash.date} · ` : '', pendingLabel))),
    pane('overview-flow',
      h('div', { class: 'signal-heading' }, h('h3', {}, `${flow.month} · 个人净结余`),
        isRecent && span('signal-pill ice', '最近有效收支月')),
      span('signal-label', covered), available ? [
        overviewButton('surplus', 'overview-figure', strong('hero-value ' + direction(flow.netCents), amount(flow.netCents)),
          span('signal-spread', span('signal-label', '个人净负担口径'), strong('signal-number', '储蓄率 ' + pct(flow.savingsRate)))),
        h('div', { class: 'overview-pair' },
          overviewButton('income', '', valuePair('个人收入', amount(flow.incomeCents), 'gain')),
          overviewButton('expense', '', valuePair('个人净支出', amount(flow.expenseCents), 'loss'))),
        target && note(flow.targetLabel + ' · ' + target),
      ] : note('本月暂无有效收支记录，结余与储蓄率暂不计算。'),
      latestActiveMonth && latestActiveMonth !== month && overviewButton('latest', 'overview-jump',
        (isRecent ? '查看 ' : '返回最近收支月 ') + latestActiveMonth, signalIcon('arrow'))),
    prediction ? null : pane('overview-budget', title('预算占用', span('signal-label', flow.month + ' · ' + flow.targetLabel)),
      overviewButton('budget', 'budget-detail', span('signal-spread', span('signal-label', '个人净负担'),
        strong('signal-number ' + budgetTone, !available ? '缺资料' : budget.limitCents == null ? '未设预算' :
          budget.limitCents === 0 ? '零预算' : pct(budget.usageRate))),
        meter(budget.spentCents, budget.limitCents, budgetTone, '实际预算占用 ' + pct(budget.usageRate)),
        span('signal-spread', span('signal-label', optional(budget.spentCents), finite(budget.limitCents) && ' / ' + amount(budget.limitCents)),
          finite(budget.remainingCents) && strong(budgetTone, budget.overBudgetCents > 0 ? '超出 ' + amount(budget.overBudgetCents) :
            '剩余 ' + amount(budget.remainingCents)))),
      h('div', { class: 'overview-time' }, span('signal-spread', span('signal-label', '日历进度'), strong('', progressLabel)),
        meter(elapsed, progress.days, 'ice', '日历进度 ' + progressLabel))),
    pane('overview-focus', prediction && overviewButton('budget', 'overview-jump', '查阅预算占用流水', signalIcon('arrow')),
      overviewButton('action', 'overview-action',
      span('signal-heading', strong('hero-label', action.kind === 'impact' ? '消费风铃' : '优先核对'), signalIcon('arrow')),
      strong('action-text', action.text),
      span('signal-label', [month, currentStatus, action.signal, action.sameDays && `对比前 ${action.sameDays} 天`].filter(Boolean).join(' · ')))));
}

export function overviewEvidence(overview, key, { amount = defaultAmount, privacy = false } = {}) {
  if (privacy) return maskedPanel();
  const { assets, cash } = overview;
  const sources = { manual: '人工核实', bank: '银行凭证', wallet: '钱包月结', valuation: '持仓估值', ledger: '按账本推算' };
  const status = { verified: '已核实', estimated: '推算或沿用估值', unverified: '待核实' };
  const item = (name, cents, caption) => h('div', { class: 'asset-line' },
    span('asset-copy', strong('', name), span('signal-label', caption)), amountTone(cents, '', amount));
  if (key === 'cash') return pane('overview-evidence', title('已核实可用现金', amount(cash.verifiedCents)),
    cash.date && note('核实于 ' + cash.date), cash.verified.map(row => item(row.account, row.amountCents, sources[row.source])),
    !cash.verified.length && note('未取得同一日期的已核实余额。'),
    cash.pendingAccounts.length > 0 && note('当前待核实账户 · ' + cash.pendingAccounts.join('、')));
  return pane('overview-evidence', title('已登记净资产', amount(assets.netWorthCents)),
    assets.date && note('截至 ' + assets.date),
    assets.evidence.map(row => item(row.name, row.amountCents,
      [row.side === 'liability' ? '负债' : '资产', row.asOfDate, sources[row.source], status[row.status],
        row.parts?.length > 1 && '含 ' + row.parts.map(p => p.name + ' ' + amount(p.amountCents)).join(' + ')].filter(Boolean).join(' · '))),
    !assets.liabilityRegistered && note('负债尚未登记'), !assets.evidence.length && note('本月尚无资产依据。'));
}

export function monthHero(report, { amount = defaultAmount, privacy = false, status, incomeOnly = false, basis = 'original' } = {}) {
  if (privacy) return maskedPanel();
  const personal = basis === 'net' && report.spending?.net;
  const { incomeCents, expenseCents, netCents, savingsRate } = personal || report.income;
  if (report.coverage?.status !== 'complete' && report.income.recordCount === 0) {
    return pane('month-hero', title('本月收支', '缺资料'), note('本月尚无有效收支记录。'));
  }
  const cash = report.cashFlow?.dailyNetCashFlowCents;
  const net = amount(netCents);
  const state = { balanced: '已对平', pending: '有待核对', empty: '待补记录' }[status];
  return h('section', { class: 'signal-pane month-hero ' + (netCents < 0 ? 'deficit' : 'surplus'), 'data-enter': true },
    h('div', { class: 'signal-heading' }, span('hero-label', personal ? '个人净负担口径 · 结余' : '原账口径 · 本月收支结余'), span('signal-tags', covered(report),
      state && span(`signal-pill ${status === 'balanced' ? 'gain' : 'amber'}`, state))),
    h('div', { class: 'hero-main' },
      h('div', { class: 'hero-total' }, strong(`hero-value ${direction(netCents)}${net.length > 13 ? ' wide-total' : ''}`, net),
        !incomeOnly && span('cash-link', '日常净现金流 ', strong(direction(cash), amount(cash)))),
      savingsGauge(incomeCents > 0 ? savingsRate ?? netCents / incomeCents : null)),
    h('div', { class: 'signal-spread' }, valuePair('本月收入', amount(incomeCents), 'gain'), valuePair('本月支出', amount(expenseCents), 'loss')),
    ribbon([['gain', incomeCents], ['loss', expenseCents]], `收入 ${amount(incomeCents)}，支出 ${amount(expenseCents)}`));
}

const traitTones = { essential: 'ice', discretionary: 'amber', unclassified: 'faint' };
function traitBar(traits, amount) {
  return ribbon(traits.map(item => [traitTones[item.key], item.amountCents]),
    traits.map(item => traitLabels[item.key] + ' ' + amount(item.amountCents)).join('，'));
}

export function overviewStrip(report, { amount = defaultAmount, privacy = false } = {}) {
  if (privacy) return maskedPanel();
  const { netWorthCents, verifiedLiquidAssetCents } = report.balance ?? {};
  const traits = report.lifeImpact?.stats.traits ?? [];
  return pane('snapshot-strip',
    h('div', { class: 'signal-spread' }, valuePair('综合净资产', amount(netWorthCents), direction(netWorthCents)),
      valuePair('已核实活期', amount(verifiedLiquidAssetCents), 'ice')),
    traits.some(row => row.count) && h('div', { class: 'mini-structure' },
      h('div', { class: 'signal-spread' }, traits.filter(row => row.count || row.key !== 'unclassified')
        .map(row => span('trait-tag ' + traitTones[row.key], traitLabels[row.key], ' ', strong('', amount(row.amountCents))))),
      traitBar(traits, amount)));
}

// When no shared cut-off is known, only compare two actually observed values.
// Leave the accounting matrix and missing/unknown cells untouched.
function shownChange(change) {
  if (!change || change.amountCents != null || change.sameDays) return change;
  const { current, previous } = change;
  if (![current, previous].every(cell => cell?.status !== 'missing' && finite(cell?.amountCents))) return null;
  const amountCents = current.amountCents - previous.amountCents;
  return { ...change, amountCents, observedOnly: true, rates: {
    amountCents: previous.amountCents ? amountCents / Math.abs(previous.amountCents) : null,
  } };
}

export function monthlyChange(comparison, { privacy = false, amount = defaultAmount, basis = 'original' } = {}) {
  if (privacy) return maskedPanel();
  if (!comparison || comparison.isBaseline || !comparison.previousMonth) return null;
  const rows = (comparison.modes[basis] ?? comparison.modes.original).rows.map(row => ({ key: row.key, change: shownChange(row.change) }));
  const cells = [[basis === 'net' ? 'disposable-income' : 'total-income', '收入'], ['consumption', '支出'], ['surplus', '结余']].flatMap(([key, label]) => {
    const change = rows.find(row => row.key === key)?.change;
    const delta = change?.amountCents;
    if (delta == null) return [];
    return [h('div', { class: 'change-line' }, span('', label), span('faint', amount(change.previous.amountCents)),
      strong(direction(key === 'consumption' ? -delta : delta), signedAmount(delta, amount)),
      span('signal-label', change.previous.amountCents === 0 && delta ? '本月新增' : delta === 0 ? '持平' : pct(change.rates?.amountCents)))];
  });
  const sample = rows.find(row => row.change?.sameDays)?.change;
  if (!cells.length) return null;
  return pane('month-change', title('与上月对比', span('signal-label', comparison.previousMonth)),
    h('div', { class: 'change-line signal-label' }, '项目', span('', '上月金额'), span('', '增减额'), span('', '变化')),
    cells, rows.some(row => row.change?.observedOnly) && note('仅对比两月已记录的金额，账单覆盖范围可能不同。'),
    sample && note([`按两月前 ${sample.sameDays} 天比较`, sample.sampleOnly && '仅含可见流水',
      sample.sameAccountScope === false && '账户范围不同'].filter(Boolean).join(' · ')));
}

export function categoryPanel(data, { privacy = false, amount = defaultAmount, type = 'expense', comparison, basis = 'original' } = {}) {
  if (privacy) return maskedPanel();
  comparison ??= data.comparison;
  const expense = type === 'expense';
  const net = expense && basis === 'net' && data.reports?.spending?.net;
  const rows = net ? net.categories.map(row => ({ ...row, netExpenseCents: row.amountCents, avgCents: row.averageCents })) :
    primaryCategories(data, type);
  const pick = net ? 'netExpense' : type;
  const changes = new Map((comparison?.modes[net ? 'net' : 'original'].rows ?? []).map(row => [row.key, row.change]));
  return h('div', { class: 'category-layout' },
    categoryShareChart(rows, { amount, type: pick, title: net ? '个人净支出占比' : expense ? '支出占比' : '收入占比' }),
    net && rows.some(row => row.amountCents < 0) && note('上图仅列净支出为正的分类。回款超过支出的分类见下方明细。'),
    pane('category-list', title(expense ? '支出明细' : '收入明细', covered(data.reports)),
      !rows.length && note('本月还没有相应的流水。'),
      rows.map((row, index) => {
        const change = expense && !comparison?.isBaseline ? shownChange(changes.get('expense:' + row.name)) : null;
        return clickRow('primary-item', `${pick}:${index}`, span(`category-marker tone-${index % 6}`),
          span('category-copy', strong('', row.name),
            span('signal-label', `${row.count} 笔 · ${pct(row.share)} · 均笔 ${amount(row.avgCents)}`),
            change?.amountCents != null ? span('signal-label', change.sameDays ? `前 ${change.sameDays} 天较上月同期 ` :
              change.observedOnly ? '按已记流水较上月 ' : '较上月 ',
              strong(direction(-change.amountCents), signedAmount(change.amountCents, amount))) : null),
          amountTone(row.amountCents, expense ? 'loss' : 'gain', amount), signalIcon('arrow'));
      })));
}

export function transactionLine(row, { privacy = false, amount = defaultAmount, flagged = false } = {}) {
  if (privacy) return maskedPanel();
  const transfer = row.kind === 'transfer';
  const marks = [row.manual && '补录', row.referenceOnly ? '仅对账参考' : row.excluded ? '已排除' : row.phaseAction === 'edit' && '已修正',
    flagged && '疑似重复', reviewText(row.review), row.splits?.length && '已拆分'].filter(Boolean);
  return h('li', {}, h('button', { type: 'button', class: 'transaction-line', 'data-transaction': row.id },
    span('transaction-copy', span('transaction-time', transactionMoment(row)),
      strong('', row.description || row.merchant || row.category || '流水记录'),
      span('signal-label', [row.merchant && !row.description?.includes(row.merchant) && row.description && row.merchant,
        row.account, row.toAccount, row.category, ...marks].filter(Boolean).join(' · '))),
    amountTone(row.amountCents, transfer ? 'ice' : direction(row.amountCents), amount)));
}

export function walletPanel(wallet, { amount = defaultAmount, privacy = false } = {}) {
  if (privacy) return maskedPanel();
  const cards = wallet?.cards ?? [];
  return h('div', { class: 'wallet-layout' },
    pane('wallet-total', span('hero-label', '本月已核实活期总额'),
      strong('hero-value gain', amount(wallet?.verifiedLiquidAssetCents)),
      note('仅汇总已核实的活期账户，推算金额单独标注。')),
    !cards.length && note('本月还没有登记活期余额。可在电脑端核实账户期末金额。'),
    h('div', { class: 'wallet-cards' }, cards.map(card => {
      const verified = card.closingStatus === 'verified';
      const opening = amount(card.openingCents);
      const change = signedAmount(card.changeCents, amount);
      const difference = amount(card.differenceCents);
      const wide = [opening, change, difference].some(value => value.length > 11);
      return h('article', { class: 'signal-pane wallet-item ' + card.kind },
        h('div', { class: 'wallet-top' }, span('wallet-symbol', signalIcon(card.kind)),
          h('h3', {}, card.title), span('signal-pill ' + (verified ? 'gain' : 'amber'), verified ? '已核实' :
            card.closingStatus === 'estimated' ? '推算' : '待核实')),
        h('div', { class: 'wallet-balance' }, span('signal-label', '期末余额'), amountTone(card.closingCents, verified ? 'gain' : 'amber', amount)),
        h('div', { class: wide ? 'wallet-stats wide-figures' : 'wallet-stats' }, valuePair('期初', opening),
          valuePair('本月变动', change, direction(card.changeCents)),
          valuePair('核对差额', difference, !finite(card.differenceCents) ? 'faint' : card.differenceCents ? 'loss' : 'gain')),
        card.additional?.map(extra => note(`${extra.account} · ${extra.closingStatus === 'verified' ? '已核实' : '推算'} ${amount(extra.closingCents)}`)));
    })));
}

export function cashFlowPanel(cash, { amount = defaultAmount, privacy = false } = {}) {
  if (privacy) return maskedPanel();
  const { inflowCents, outflowCents, dailyNetCashFlowCents, netCents } = cash;
  return pane('cash-hero',
    h('div', { class: 'signal-heading' }, span('hero-label', '现金总净变动'), span('signal-pill ice', '按实际收付')),
    strong('hero-value ' + direction(netCents), amount(netCents)),
    span('cash-link', '日常净现金流 ', strong(direction(dailyNetCashFlowCents), amount(dailyNetCashFlowCents))),
    h('div', { class: 'signal-spread' }, valuePair('现金流入', amount(inflowCents), 'gain'), valuePair('现金流出', amount(outflowCents), 'loss')),
    ribbon([['gain', inflowCents], ['loss', outflowCents]], `现金流入 ${amount(inflowCents)}，现金流出 ${amount(outflowCents)}`));
}

export function incomePanel(data, { amount = defaultAmount, privacy = false, comparison, basis = 'net' } = {}) {
  if (privacy) return maskedPanel();
  comparison ??= data.comparison;
  const report = data.reports;
  const stats = report.lifeImpact?.stats;
  const peak = data.transactions.find(row => row.id === stats?.peakId);
  const traits = stats?.traits ?? [];
  const channels = report.income.accounts ?? [];
  return h('div', { class: 'income-layout' },
    monthHero(report, { amount, incomeOnly: true, basis }),
    monthlyChange(comparison, { amount, basis }),
    pane('structure-detail', title('刚性必要与弹性可选', span('signal-label', '按实际付款')),
      !stats?.count ? note('本月暂无可拆分的支出。') : [traitBar(traits, amount), traits.filter(row => row.count).map(row =>
        clickRow('trait-row', 'trait:' + row.key, span('trait-tag ' + traitTones[row.key], traitLabels[row.key]),
          span('signal-label', `${row.count} 笔 · ${pct(row.amountCents / stats.amountCents)}`),
          amountTone(row.amountCents, traitTones[row.key], amount), signalIcon('arrow')))]),
    stats?.count ? pane('rhythm-panel', title('消费节奏与单笔特征', span('signal-label', `${stats.count} 笔`)),
      h('div', { class: 'signal-spread' }, [['周一至周五', stats.weekday], ['周末', stats.weekend]].map(([label, block]) =>
        valuePair(`${label} · ${block.count} 笔`, amount(block.amountCents), label === '周末' ? 'amber' : 'ice'))),
      ribbon([['ice', stats.weekday.amountCents], ['amber', stats.weekend.amountCents]], '工作日和周末支出'),
      h('div', { class: 'signal-spread' }, span('signal-label', '平均每笔'), amountTone(stats.avgCents, 'ice', amount)),
      peak ? clickRow('peak-row', 'peak:0', span('transaction-copy', span('signal-label', '最大单笔 · ' + transactionMoment(peak)),
        strong('', peak.description || peak.merchant || peak.category)), amountTone(-peak.amountCents, 'loss', amount), signalIcon('arrow')) : null) : null,
    channels.length ? pane('channel-panel', title('收支渠道构成', span('signal-label', '原账口径 · 不含划转')),
      h('div', { class: 'channel-row signal-label' }, span('', '渠道'), span('gain', '本月收入'), span('loss', '本月支出')),
      channels.map((row, index) => clickRow('channel-row', `channel:${index}`, span('', row.name),
        amountTone(row.incomeCents, row.incomeCents ? 'gain' : 'faint', amount),
        amountTone(row.expenseCents, row.expenseCents ? 'loss' : 'faint', amount), signalIcon('arrow')))) : null);
}

function chimeMark() {
  return h('svg', { viewBox: '0 0 104 108', class: 'chime-mark', 'aria-hidden': 'true' },
    h('path', { class: 'chime-orbit', d: 'M13 72A43 43 0 1 1 86 80 M8 63A48 48 0 0 0 68 100' }),
    h('path', { class: 'chime-stem', d: 'M22 30 Q52 5 82 30Z M52 17V9' }),
    [30, 42, 52, 62, 74].map((x, i) => {
      const stop = [53, 66, 83, 61, 49][i];
      return h('g', { class: 'chime-drop' }, line(x, 31, x, stop, 'chime-string'),
        h('path', { class: 'chime-tube', d: `M${x} ${stop - 10}v15` }),
        h('circle', { cx: x, cy: stop + 11, r: 2, class: 'chime-bead' }));
    }));
}

export function impactTeaser(impact, { privacy = false } = {}) {
  if (privacy) return maskedPanel();
  const lead = impact?.clusters.find(row => row.key === impact.dominant);
  return h('button', { type: 'button', class: 'impact-teaser signal-pane', 'data-open-impact': true, 'data-anchor-key': 'teaser' },
    span('teaser-content', span('signal-heading', strong('violet', '本月消费风铃'), signalIcon('arrow')),
      strong('teaser-verdict', impact?.verdict ?? '同步最新账本后，查看生活节奏。'),
      lead && span('signal-tags', span('signal-pill violet', lead.label), span('signal-label', lead.comparison.label))),
    chimeMark());
}

const dimensionTones = ['loss', 'amber', 'violet', 'ice', 'amber'];
function radar(items) {
  const polar = (i, distance) => {
    const angle = i * Math.PI * 2 / items.length - Math.PI / 2;
    return [round(120 + distance * Math.cos(angle)), round(116 + distance * Math.sin(angle))];
  };
  const polygon = (radius, className) => h('polygon', { class: className,
    points: items.map((row, i) => polar(i, radius(row)).join(',')).join(' ') });
  const distance = item => .84 * (item.score ?? 0);
  return h('figure', { class: 'impact-radar', 'aria-label': '五维消费信号' },
    h('svg', { viewBox: '0 0 240 226', 'aria-hidden': 'true' },
      [21, 42, 63, 84].map(radius => polygon(() => radius, 'radar-shell')),
      items.map((_, i) => line(120, 116, ...polar(i, 84), 'radar-axis')),
      polygon(distance, 'radar-signal'),
      items.map((row, i) => {
        const [cx, cy] = polar(i, distance(row));
        const [x, y] = polar(i, 102);
        return h('g', { class: dimensionTones[i] },
          row.score == null ? null : h('circle', { cx, cy, r: 3.4, class: 'radar-point' }),
          h('text', { x, y, class: 'radar-label' }, row.tag));
      })),
    h('figcaption', {}, items.map((row, i) => h('div', { class: 'radar-stat ' + dimensionTones[i] },
      span('', row.tag), meter(row.score, 100, dimensionTones[i], row.tag), strong('', row.score ?? '—')))));
}

function clusterCard(item, amount) {
  const change = item.comparison;
  const positive = ['falling', 'cleared', 'lower'].includes(change.key) && item.key !== 'growth';
  const tone = item.key === 'growth' ? 'ice' : positive ? 'gain' : ['rising', 'upgrade'].includes(change.key) ? 'loss' : 'amber';
  const signal = change.delta;
  const total = amount(item.amountCents);
  const facts = [span('signal-heading', strong('', item.label), span('signal-pill ' + tone, change.label)),
    span(total.length > 11 ? 'cluster-stats wide-figures' : 'cluster-stats', valuePair('金额', total, tone), valuePair('频次', `${item.count} 笔`),
      valuePair('平均单笔', item.avgCents == null ? '—' : amount(item.avgCents))),
    signal ? [change.sameDays && span('cluster-previous', `本月前 ${change.sameDays} 天 `, amount(change.current.amountCents), ' · ', change.current.count, ' 笔'),
      span('cluster-previous', change.sameDays ? '上月同期 ' : '上月 ', amount(item.previous.amountCents), ' · ', item.previous.count, ' 笔 · 单笔 ',
      item.previous.avgCents == null ? '—' : amount(item.previous.avgCents)),
    span('cluster-previous ' + tone, '变化 ', signedAmount(signal.amountCents, amount), ' · ', signal.count > 0 ? '+' : '', signal.count, ' 笔 · 单笔 ',
      signal.avgCents == null ? '—' : signedAmount(signal.avgCents, amount))] :
      span('cluster-previous', finite(item.cadenceDays) ? `平均每 ${item.cadenceDays.toFixed(1)} 天一次 · 按此节奏一年约 ${amount(item.annualCents)} / ${item.annualCount} 次` :
        '覆盖不全，仅展示已记录支出。'),
    span('cluster-insight', item.insight, item.count ? signalIcon('arrow') : null)];
  return item.count ? clickRow('cluster-card', 'cluster:' + item.key, facts) : h('article', { class: 'cluster-card' }, facts);
}

function dayRhythm(daily, amount) {
  if (!daily?.focus) return null;
  const { series, focus } = daily;
  const peak = Math.max(1, ...series.map(row => row.count));
  return clickRow('day-rhythm', 'day:focus',
    span('signal-heading', strong('', '每天付了几次'), span('signal-label', '紫色为连环消费日')),
    h('svg', { viewBox: `0 0 ${series.length * 10} 72`, class: 'day-stems', 'aria-hidden': 'true' },
      series.map(row => {
        const x = row.day * 10 - 5;
        const y = 60 - Math.round(50 * row.count / peak);
        return h('g', { class: row.chain ? 'violet' : row.count ? 'ice' : 'faint' },
          row.count ? line(x, 60, x, y, 'day-stem') : null,
          h('circle', { cx: x, cy: y, r: row.count ? 2.7 : 1, class: 'day-end' }),
          row.day === focus.day ? h('circle', { cx: x, cy: y, r: 4.5, class: 'day-focus' }) : null);
      })),
    span('signal-spread axis-days', '1 日', span('', '15 日'), span('', series.length + ' 日')),
    span('day-caption', strong(focus.chain ? 'violet' : 'ice', `回看 ${focus.day} 日`),
      span('', `${focus.count} 笔 · ${amount(focus.amountCents)}`), signalIcon('arrow')));
}

export function impactPanel(impact, { amount = defaultAmount, privacy = false } = {}) {
  if (privacy) return maskedPanel();
  if (!impact) return pane('impact-empty', note('请在电脑端同步新版加密快照后查看本月信号。'));
  const { dimensions, stats, clusters, experiments } = impact;
  const label = impact.mode === 'baseline' ? '首月行为基线' : impact.mode === 'comparison' ? `对比 ${impact.previousMonth}` : '本月独立观察';
  return h('div', { class: 'impact-layout' },
    pane('impact-hero', title('本月风铃判词', span('signal-pill violet', label)),
      impact.coveredThrough && impact.coveredThrough !== impact.cutoffDate && note(`连续覆盖至 ${Number(impact.coveredThrough.slice(-2))} 日，之后的记录仅计入本月明细。`),
      impact.sameDays && note(`仅比较两月前 ${impact.sameDays} 天${impact.sampleOnly ? '的可见流水，覆盖不全' : ''}。`),
      h('p', { class: 'impact-verdict' }, impact.verdict),
      stats.count ? radar(dimensions) : chimeMark(),
      stats.count ? note(`${stats.count} 笔支出中，${stats.timedCount} 笔有具体时刻。${impact.partial ? '按可见记录观察，覆盖不全可能影响比较和年化。' : ''}`) : null),
    experiments.length ? pane('impact-experiments', dayRhythm(stats.daily, amount), title('下月微调实验', span('signal-label', '选一项就好')),
      h('ol', {}, experiments.map(text => h('li', {}, text)))) : null,
    clusters.length ? pane('cluster-panel', title('习惯与触发', span('signal-label', '点开查看流水')),
      h('div', { class: 'cluster-list' }, clusters.map(item => clusterCard(item, amount)))) : null,
    dimensions.length ? pane('impact-lenses', title('五个生活切面'),
      dimensions.map((row, index) => h('article', { class: 'impact-lens' },
        h('h4', { class: dimensionTones[index] }, row.label), strong('', row.highlight), note(row.text)))) : null,
    h('details', { class: 'signal-pane impact-method' }, h('summary', {}, '这些信号怎么算？'),
      note('只分析本月已入账支出，按分类、摘要、标签、商户和付款时刻识别。退款不抵减购买次数，划转和已排除记录不参与。各组可能重叠，不能直接相加。'),
      note('同一天至少两笔、涉及两类即时消费才算连环。午后从 14 时起，傍晚从 18 时起，深夜为 22 时至次日 4 时 59 分。未知时间不参与时段判断。'),
      note('雷达上的 0–100 是账单信号的相对强度，各轴单独解读。成长轴越高表示投入占比越大，其他轴越高表示相关消费越集中。'),
      note('身体按烟草购买日占消费日的比例、烟草笔数占比、甜食与快餐金额占比分别加权 40%、20%、40%。节律按深夜笔数占比、午后和傍晚提神饮品比例加权 40%、35%、25%，没有具体时刻时留空。'),
      note('注意力看即时消费金额占比和连环日占比，各占一半。碎片度看 50 元以内可选消费笔数占比和可选支出金额占比，权重分别为 60%、40%。日历图优先标出触发类型较多的连环日，再看付款笔数。'),
      note('首月间隔按当月自然日数除以笔数，年化按当月记录乘 12，仅作情景估算。付款不代表实际摄入或作息，这些观察无法诊断健康或心理状态。')));
}

function controlTone(actual, target) {
  if (!finite(actual) || !finite(target)) return 'faint';
  return actual > target ? 'loss' : target > 0 && actual >= target * .8 ? 'amber' : 'gain';
}

function planAction(item, less, amount, historical) {
  const { title: label, category, targetCents: target, actualCents: actual } = item;
  const tracked = finite(actual) && finite(target);
  const tone = less ? controlTone(actual, target) : tracked && actual >= target ? 'gain' : 'ice';
  const difference = tracked ? Math.abs(target - actual) : null;
  const status = !tracked ? null : historical ? (actual === target ? '试算与目标相同' :
    (actual > target ? '试算高于' : '试算低于') + (less ? '上限 ' : '目标 ') + amount(difference)) : less ? actual > target ? '已超出 ' + amount(difference) :
    actual === target ? '已达上限' : '还可花 ' + amount(difference) : actual >= target ? '本月目标已达到' :
    '离目标还差 ' + amount(difference);
  return h('article', { class: 'plan-action' },
    h('div', { class: 'signal-heading' }, strong('', label), category && span('signal-pill', category)),
    item.note && note(item.note),
    h('div', { class: 'signal-spread' },
      finite(actual) ? valuePair('本月已花', amount(actual), tone) : span('signal-label', category ? '本月缺资料' : '未关联分类，按自己记录跟进'),
      finite(target) ? valuePair(less ? '每月上限' : '目标投入', amount(target)) : null),
    tracked && meter(actual, target, tone, `${label} · ${status}`),
    status && span(`action-status ${tone}`, status));
}

export function personalPlanPanel(data, { amount = defaultAmount, privacy = false, desktop = false } = {}) {
  if (privacy) return maskedPanel();
  const plan = data.planning ?? data.reports?.planning;
  if (!plan) return pane('plan-empty', note('请先从电脑端同步含规划的账本。'));
  const { personal = {}, savings, emergency, budget } = plan;
  const target = personal.monthlySavingsGoalCents ?? savings.targetCents;
  const actual = savings.actualCents;
  const limit = budget.limitCents;
  const tone = controlTone(budget.spentCents, limit);
  const suggestions = new Map();
  if (!personal.spendLess?.length) {
    for (const row of data.transactions ?? []) {
      if (row.excluded || row.referenceOnly || row.kind === 'transfer' || row.amountCents >= 0 || row.categoryTrait !== 'discretionary') continue;
      const name = row.categoryParent || row.category?.split('/')[0].trim();
      if (!name) continue;
      const entry = suggestions.get(name) ?? { name, count: 0, cents: 0 };
      entry.count++;
      entry.cents -= row.amountCents;
      suggestions.set(name, entry);
    }
  }
  function actions(less) {
    const items = (less ? personal.spendLess : personal.spendMore) ?? [];
    const cues = [...suggestions.values()].sort((a, b) => b.count - a.count || b.cents - a.cents).slice(0, 3);
    return pane('actions ' + (less ? 'less' : 'more'),
      h('h3', { class: less ? 'amber' : 'ice' }, signalIcon(less ? 'less' : 'more'), less ? '要少花的钱' : '要多花的钱'),
      items.length ? items.map(item => planAction(item, less, amount, plan.targetLabel === '按现行目标试算')) : [
        less && cues.length ? [note('可以先回看这些常买的可选项目'), cues.map(entry => h('div', { class: 'cue-row' },
          strong('', entry.name), span('signal-label', `${entry.count} 笔`), amountTone(entry.cents, 'amber', amount)))] :
          note(less ? '先选一项想减少的日常开销，给它一个月度上限。' : '选一件值得多投入的事，留出时间或预算，月底回看它带来的改变。'),
        note(desktop ? '在下方编辑规划，关联分类后会显示本月进度。' :
          `在电脑端「未来」录入你想${less ? '少花' : '多花'}的项目，完成同步后在这里查看。`),
      ]);
  }
  const reserve = emergency.coverageMonths;
  const difference = savingsDifference(savings, amount);
  return h('div', { class: 'personal-plan' },
    note(['个人净负担口径', plan.targetLabel, plan.effectiveMonth && plan.effectiveMonth + ' 起生效', plan.forecast?.notice].filter(Boolean).join(' · ')),
    title('短期行动清单', span('signal-pill ice', personal.shortTermHorizon || '未来 1–3 个月')),
    h('div', { class: 'action-columns' }, actions(true), actions(false)),
    pane('goals', title('长期结余目标'), personal.longTermNote && h('p', { class: 'plan-declaration' }, personal.longTermNote),
      span('hero-label', '每月目标结余'), strong('hero-value gain', finite(target) ? amount(target) : savings.targetRate == null ? '尚未设定' : '不适用'),
      personal.monthlySavingsGoalCents == null && finite(target) && note(`按目标储蓄率 ${pct(savings.targetRate)} 计算`),
      h('div', { class: 'signal-spread' }, span('', '本月实际结余'), finite(actual) ? amountTone(actual, direction(actual), amount) : '缺资料'),
      h('div', { class: 'signal-spread' }, span('', '储蓄率'), strong('', pct(savings.actualRate))),
      meter(actual, target, direction(actual), '本月结余进度'),
      finite(actual) && difference && note(difference),
      h('div', { class: 'goal-row' }, title('月度总支出预算', finite(limit) ? amountTone(limit, 'ice', amount) : span('signal-label', '未设预算')),
        meter(budget.spentCents, limit, tone, '本月总预算进度'),
        h('div', { class: 'signal-spread' }, span('signal-label', finite(budget.spentCents) ? '已用 ' + amount(budget.spentCents) : '缺资料'),
          finite(limit) && finite(budget.spentCents) && strong(tone, budget.spentCents > limit ? '超出 ' + amount(budget.spentCents - limit) : '剩余 ' + amount(limit - budget.spentCents)))),
      h('div', { class: 'goal-row' }, title('应急安全垫', strong('ice', finite(reserve) ? `可覆盖 ${reserve.toFixed(1)} 个月` : '待核实')),
        meter(reserve, emergency.targetMonths, 'ice', '应急金覆盖月数'),
        note(finite(reserve) ? `以已核实活期 ${amount(emergency.liquidCents)} 和每月支出 ${amount(emergency.baseCents)} 估算。` :
          '核实活期余额并设置每月支出，或积累支出记录后即可估算。'))));
}

export function coreAssetsPanel(data, latestPortfolio, { amount = defaultAmount, privacy = false } = {}) {
  if (privacy) return maskedPanel();
  const { month, groups, totalCents, liabilities, reference } = coreAssets(data, latestPortfolio);
  const tones = { bank: 'gain', foreign: 'ice', crypto: 'violet' };
  const statuses = { verified: '已核实', estimated: '推算 · 未计入', unverified: '待核实 · 未计入' };
  const assetList = groups => h('div', { class: 'asset-list' }, groups.map(group => pane('asset-section', title(group.label,
    group.cents != null && amountTone(group.cents, tones[group.key], amount)), group.rows.map(row =>
    h('article', { class: 'asset-line' }, h('div', { class: 'asset-copy' }, strong('', row.name),
      span('signal-label', [row.platform && row.platform !== row.name && row.platform, row.date, statuses[row.status],
        row.status === 'valued' && !row.included && '仅跟踪 · 未计入',
        row.parts?.length > 1 && '含 ' + row.parts.map(p => p.name + ' ' + amount(p.cents)).join(' + ')].filter(Boolean).join(' · ')),
      row.fxNote && span('signal-label', row.fxNote),
      row.fxFields?.map(([label, value]) => span('signal-label fx-field', label + ' ' + value))),
    h('div', { class: 'asset-numbers' }, row.native && strong(tones[group.key], row.native), amountTone(row.cents, '', amount),
      finite(row.profitCents) ? span(direction(row.profitCents), row.referenceProfit ? '参考浮盈亏 ' : '浮盈亏 ', signedAmount(row.profitCents, amount),
        finite(row.returnRate) ? ' · ' + pct(row.returnRate) : '') : null))))));
  return h('div', { class: 'core-assets' },
    pane('asset-hero', title('核心资产总览', month && span('signal-pill ice', month + ' 月末口径')),
      strong('hero-value gain', amount(totalCents)),
      totalCents > 0 ? ribbon(groups.map(group => [tones[group.key], group.cents]), '核心资产构成') : null,
      h('div', { class: 'asset-legend' }, groups.filter(group => group.cents != null).map(group =>
        span('trait-tag ' + tones[group.key], { bank: '银行与理财', foreign: '外币', crypto: '虚拟货币' }[group.key],
          totalCents > 0 ? ' ' + pct(group.cents / totalCents) : ''))),
      note('合计仅含所选月已核实银行卡和截至该月末独立计入的持仓。')),
    !groups.length && note('所选月暂无可列示的银行卡余额或持仓估值。'),
    assetList(groups),
    pane('liabilities', title('负债'), liabilities.length ? liabilities.map(row => h('div', { class: 'asset-line' },
      span('asset-copy', strong('', row.account), span('signal-label', [row.maturityDate && '到期 ' + row.maturityDate,
        row.closingStatus === 'estimated' ? '推算' : row.closingStatus === 'verified' ? '已核实' : '待核实'].filter(Boolean).join(' · '))),
      amountTone(row.closingCents, 'loss', amount))) : strong('faint', '负债尚未登记')),
    reference && h('section', { class: 'asset-reference' },
      h('h3', {}, `当前最新持仓（独立参考 · 截至 ${reference.date}）`),
      note(`各项按最近估值列示，不计入 ${month} 的历史合计。`),
      assetList(coreAssets({ portfolio: reference }).groups)),
    note('日常零钱（支付宝余额宝、微信）单独在「月结」页查看。'));
}

export function calendarDays(data) {
  const { month, reports = {} } = data;
  const first = new Date(month + '-01T00:00:00Z');
  const last = new Date(first);
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  const coverage = reports.coverage ?? data.coverage ?? {};
  const covered = new Set(coverage.coveredDates ?? []);
  const chainDates = new Set((reports.lifeImpact ?? data.lifeImpact)?.stats?.chainDates ?? []);
  const transactions = new Map();
  for (const row of data.transactions ?? []) {
    if (row.excluded || row.referenceOnly || row.kind === 'transfer' || !row.date?.startsWith(month + '-')) continue;
    const net = row.netExpenseCents ?? (row.amountCents < 0 || row.expenseOffset ? -row.amountCents : 0);
    const totals = transactions.get(row.date) ?? { spentCents: 0, recoveryCents: 0 };
    if (net > 0) totals.spentCents += net;
    else totals.recoveryCents -= net;
    transactions.set(row.date, totals);
  }
  const sorted = [...transactions.values()].map(row => row.spentCents).filter(Boolean).sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const median = !sorted.length ? 0 : sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  return Array.from({ length: last.getUTCDate() }, (_, i) => {
    const date = month + '-' + String(i + 1).padStart(2, '0');
    const { spentCents = 0, recoveryCents = 0 } = transactions.get(date) ?? {};
    const verified = coverage.status === 'complete' || covered.has(date) || date <= coverage.coveredThrough;
    const level = !spentCents ? verified ? 'zero' : 'missing' : spentCents < 5000 ? 'low' : spentCents < 20000 ? 'medium' : 'high';
    return { date, day: i + 1, level, verified, spentCents, recoveryCents, netCents: spentCents - recoveryCents,
      chain: chainDates.has(date), exceptional: spentCents >= 100000 || (spentCents >= 20000 && spentCents >= median * 3) };
  });
}

export function spendingCalendar(data, { amount = defaultAmount, privacy = false } = {}) {
  if (privacy) return maskedPanel();
  const days = calendarDays(data);
  const blank = (new Date(data.month + '-01T00:00:00Z').getUTCDay() + 6) % 7;
  const labels = { missing: '未覆盖', zero: '零支出', low: '低', medium: '中', high: '高' };
  const total = days.reduce((sum, day) => sum + day.netCents, 0);
  const observed = days.some(day => day.verified || day.spentCents || day.recoveryCents);
  const basis = days.every(day => day.verified) ? '个人净支出 ' : '已记录净支出 ';
  return pane('spending-calendar', title('消费日历', span('signal-label', data.month + ' · ' + (observed ? basis + amount(total) : '暂无支出覆盖'))),
    h('div', { class: 'calendar-matrix', role: 'group', 'aria-label': '按日查看流水' },
      [...'一二三四五六日'].map(text => span('calendar-weekday', '周' + text)),
      Array.from({ length: blank }, () => h('span', { 'aria-hidden': 'true' })),
      days.map(day => {
        const label = [day.date, labels[day.level], day.spentCents ? '消费 ' + amount(day.spentCents) : '',
          day.recoveryCents ? '回款 ' + amount(day.recoveryCents) : '', day.chain && '连环消费', day.exceptional && '异常高额',
          !day.verified && '覆盖待核实'].filter(Boolean).join(' · ');
        return h('button', { type: 'button', class: 'calendar-cell level-' + day.level + (day.chain ? ' chain-day' : '') +
          (day.exceptional ? ' exceptional-day' : ''), 'aria-label': label, title: label,
          'data-pick': 'day:' + day.date, 'data-anchor-key': 'day:' + day.date },
          span('calendar-number', String(day.day)),
          span('calendar-tone', day.level === 'missing' ? '—' : day.level === 'zero' ? '0' : labels[day.level]),
          span('calendar-sum', day.spentCents ? amount(day.spentCents) : day.level === 'missing' ? '未覆盖' : '零支出'),
          (day.chain || day.exceptional || day.recoveryCents > 0) && span('calendar-flags',
            [day.chain && '连', day.exceptional && '!', day.recoveryCents > 0 && '退'].filter(Boolean).join(' ')));
      })),
    h('div', { class: 'calendar-legend' }, Object.entries(labels).map(([key, label]) =>
      span('calendar-key level-' + key, label)), span('signal-label', '连 · 连环消费　! · 异常高额　退 · 有回款')),
    note('每日按消费发生额分档，低于 50 元为低，满 200 元为高。单日满 1,000 元，或满 200 元且达到消费日中位数的 3 倍，标为高额。'),
    note('月度净额已扣除有效回款。未覆盖日仍可查看已有流水。'));
}

export function merchantPanel(rows, { amount = defaultAmount, privacy = false } = {}) {
  if (privacy) return maskedPanel();
  return pane('merchant-board', title('商户累计榜', span('signal-label', '按个人净负担排序')),
    !rows.length && note('当前范围还没有消费记录。'),
    rows.map((row, index) => clickRow('merchant-rank', 'merchant:' + index,
      span('merchant-place', String(index + 1).padStart(2, '0')),
      span('merchant-main', strong('', row.merchant), span('signal-label', row.count + ' 笔 · 均笔 ' +
        (row.averageCents == null ? '—' : amount(row.averageCents)) + ' · 退款 ' + amount(row.refundCents) +
        (row.recoveryCents !== row.refundCents ? ' · 其他回款 ' + amount(row.recoveryCents - row.refundCents) : '')),
      span('merchant-trend', row.months.map(entry => span('signal-label', entry.month + ' ' + amount(entry.amountCents))))),
      amountTone(row.netCents, row.netCents < 0 ? 'gain' : 'loss', amount), signalIcon('arrow'))),
    note('笔数按原支出计算，均笔为净支出除以消费笔数。跨月回款按到账月抵减原商户支出。'));
}

export function attributionPanel(data, { amount = defaultAmount, privacy = false } = {}) {
  if (privacy) return maskedPanel();
  if (!data?.available) return pane('attribution', title('跨月变化归因'), note('相邻月份缺少可比资料，暂不计算变化。'));
  const max = Math.max(1, ...data.components.map(row => Math.abs(row.amountCents)));
  return pane('attribution', title('跨月变化归因', span('signal-label', data.currentMonth + ' 对比 ' + data.previousMonth)),
    span('signal-label', data.sameDays ? '仅比较两月前 ' + data.sameDays + ' 天' : '完整自然月'),
    data.sampleOnly && note('仅按已提供流水比较，覆盖或账户范围不完整。'),
    h('div', { class: 'signal-spread attribution-total' }, strong('', '本期净消费变化'),
      strong('hero-value ' + direction(-data.deltaCents), signedAmount(data.deltaCents, amount))),
    note('本期 ' + amount(data.currentCents) + ' · 上期 ' + amount(data.previousCents)),
    h('div', { class: 'attribution-rows' }, data.components.map(row => {
      const width = round(Math.abs(row.amountCents) / max * 49);
      const tone = direction(-row.amountCents);
      return h('button', { class: 'attribution-line', type: 'button', 'data-pick': 'attribution:' + row.key,
        'data-anchor-key': 'attribution:' + row.key, disabled: !row.transactionIds.length },
        span('attribution-label', strong('', row.label), span('signal-label', row.transactionIds.length + ' 笔可回查')),
        h('svg', { class: 'delta-bar', viewBox: '0 0 100 12', preserveAspectRatio: 'none', 'aria-hidden': 'true' },
          h('line', { x1: 50, x2: 50, y1: 0, y2: 12, class: 'delta-axis' }),
          width > 0 && h('rect', { x: row.amountCents < 0 ? 50 - width : 50, y: 3, width, height: 6, rx: 1, class: 'signal-fill ' + tone })),
        strong('signal-number ' + tone, signedAmount(row.amountCents, amount)));
    })),
    note('日常消费按上期均笔金额分解频次影响，其余差额计入单笔金额影响。上期无日常消费时，增量归入频次。'),
    note('一次性大额按单笔满 1,000 元且另一期间无同商户消费，或达到门槛并明确标记一次性识别。范围变化单列账户增减和资金性质调整。'));
}
