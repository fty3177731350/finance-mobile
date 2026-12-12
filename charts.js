// Shared, dependency-free SVG charts for the desktop ledger and the encrypted mobile PWA.
// Every chart is described as a plain node tree and serialised either to markup (desktop
// innerHTML) or to DOM nodes (mobile). Geometry is expressed only with SVG attributes and
// colours only with CSS classes: no style attributes, inline scripts or event attributes.
// In privacy mode every chart returns the same data-independent placeholder.

import { assetClassLabels } from './finance-views.js';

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

export function trendChart(trends, { amount = defaultAmount, privacy = false, limit = MAX_SLOTS } = {}) {
  const title = '多月收支趋势';
  if (privacy) return maskedChart(title);
  const rows = (Array.isArray(trends) ? trends : []).filter(row => row && /^\d{4}-\d{2}$/u.test(row.month))
    .slice().sort((a, b) => a.month.localeCompare(b.month)).slice(-clamp(limit, 1, MAX_SLOTS));
  const usable = rows.filter(row => finite(row.incomeCents) || finite(row.expenseCents) || finite(row.netCents));
  if (!usable.length) return emptyChart('trend', title, '有入账记录后即可查看多月收支趋势。');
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
    subtitle: first === last ? first : `${first} 至 ${last}`,
    body: plot({ width, height, low, high, months: rows.map(row => row.month), svgChildren: children,
      label: `近 ${rows.length} 个月收入、支出与收支结余` }),
    legend: [['income', '收入'], ['expense', '支出'], ['net', '收支结余']],
    note: rows.length === 1 ? '目前仅有 1 个月数据，积累更多月份后可对比趋势。' : null,
  });
}

// ---------------------------------------------------------------------------
// 1b. Net worth trend (area + line)

export function netWorthChart(trends, { amount = defaultAmount, privacy = false, limit = MAX_SLOTS } = {}) {
  const title = '净资产走势';
  if (privacy) return maskedChart(title);
  const rows = (Array.isArray(trends) ? trends : []).filter(row => row && /^\d{4}-\d{2}$/u.test(row.month))
    .slice().sort((a, b) => a.month.localeCompare(b.month)).slice(-clamp(limit, 1, MAX_SLOTS));
  const values = rows.map(row => row.netWorthCents);
  const known = values.filter(finite);
  if (!known.length) return emptyChart('networth', title, '核实账户余额后即可查看净资产走势。');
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
  const previous = values.slice(0, latestIndex).findLast(finite);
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

export function categoryShareChart(categories, { amount = defaultAmount, privacy = false, type = 'expense', limit = 6, title } = {}) {
  const heading = title ?? (type === 'income' ? '收入来源占比' : '支出大类占比');
  if (privacy) return maskedChart(heading);
  const key = `${type}Cents`;
  const items = (Array.isArray(categories) ? categories : []).map(row => ({ name: row?.name || '未分类', cents: row?.[key] }))
    .filter(row => finite(row.cents) && row.cents > 0).sort((a, b) => b.cents - a.cents || a.name.localeCompare(b.name, 'zh-CN'));
  const total = items.reduce((sum, row) => sum + row.cents, 0);
  if (!total) return emptyChart('share', heading, type === 'income' ? '本月暂无收入记录。' : '本月暂无支出记录。');
  const shown = items.slice(0, Math.max(1, limit));
  const rest = items.slice(shown.length);
  if (rest.length) shown.push({ name: `其他 ${rest.length} 类`, cents: rest.reduce((sum, row) => sum + row.cents, 0), rest: true });
  return frame('share', heading, {
    subtitle: `合计 ${amount(total)}`,
    body: h('ol', { class: 'chart-rows' }, shown.map((row, index) => {
      const share = row.cents / total;
      const barWidth = round(share * 100);
      const tiny = share > 0 && barWidth === 0;
      return h('li', { class: 'chart-row' },
        h('div', { class: 'chart-row-head' }, h('span', { class: 'chart-row-name' }, row.name,
          tiny ? h('span', { class: 'badge' }, '极小占比') : null),
        h('span', { class: 'chart-row-value' }, `${amount(row.cents)} · ${pct(share)}`)),
        track(barWidth > 0 ? h('rect', { class: `track-fill tone-${row.rest ? 'rest' : index % 6}`, x: 0, y: 0, width: barWidth, height: 10, rx: 4 }) : null,
          `${row.name} 占比 ${pct(share)}`));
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

export function bridgeWaterfall(bridge, { amount = defaultAmount, privacy = false } = {}) {
  const title = '净资产变动解释';
  if (privacy) return maskedChart(title);
  if (!bridge) return emptyChart('waterfall', title, '本月暂无净资产变动数据。');
  if (!finite(bridge.openingCents) || !finite(bridge.closingCents)) {
    return emptyChart('waterfall', title, '上月末或所选日净资产待核实，补齐余额后显示瀑布图。');
  }
  const steps = [
    ['当期收支结余', bridge.operatingSurplusCents, true], ['未实现估值变动', bridge.unrealizedCents, true],
    ['历史更正与修订', bridge.historyCents], ['核实覆盖范围变化', bridge.coverageCents],
    ['跨月期初调整', bridge.carryAdjustmentCents ?? 0], ['未解释差额', bridge.residualCents, true],
  ].filter(([, value, always]) => finite(value) && (always || value !== 0));
  let running = bridge.openingCents;
  const rows = [{ label: '上月末净资产', start: null, end: running, kind: 'total' }];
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
  const months = (Array.isArray(forecast?.months) ? forecast.months : []).filter(row => row && /^\d{4}-\d{2}$/u.test(row.month)).slice(0, MAX_SLOTS);
  if (!months.length) return emptyChart('forecast', title, '暂无可预测的月份。');
  const pending = forecast.startingBalanceStatus === 'partial' || !finite(forecast.startingLiquidCents);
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
      subtitle: `${labels[0]} 至 ${labels.at(-1)} · 起点待核实`,
      body: plot({ width, height, low, high, months: labels, svgChildren: children, label: '未来 12 个月预计月度净现金流' }),
      legend: [['income', '预计净流入'], ['expense', '预计净流出']],
      note: forecast.startingBalanceStatus === 'partial' ? '起点仅含部分已核实账户，暂按月度净现金流展示；核实全部流动账户后显示资金走势。' :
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
  const note = shortfall ? `首次资金缺口 ${shortfall.month}，请提前安排资金。` :
    below ? `有 ${below} 个月低于应急金目标${hasMissing ? '（另有部分月份资料不足）' : ''}。` :
    target == null ? (hasMissing ? '部分预测月份资料不足，且尚未设定应急金目标。' : '尚未设定应急金目标。') :
    !completeHorizon || unknownTargetStatus ? '预测资料不足，尚无法确认未来 12 个月均满足应急金目标。' :
    '未来 12 个月均不低于应急金目标。';
  return frame('forecast', title, {
    subtitle: lowest ? `最低 ${lowest.month} · ${amount(lowest.endingLiquidCents)}` : null,
    body: plot({ width, height, low, high, months: labels, svgChildren: children, highlight: lowest?.month, label: '未来 12 个月预计期末流动资金' }),
    legend: [['forecast', '预计期末流动资金'], ...(target != null ? [['emergency', `应急金目标 ${amount(target)}`]] : [])],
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
    h('figcaption', { class: 'chart-head' }, h('span', { class: 'chart-title' }, title)),
    h('div', { class: 'health-grid' }, tiles.map(tile => h('article', { class: `health-tile tone-${tile.tone}` },
      ring(tile.progress, tile.tone, `${tile.name} ${tile.value}`),
      h('div', { class: 'health-copy' }, h('span', { class: 'health-name' }, tile.name),
        h('strong', { class: 'health-value' }, tile.value), h('span', { class: 'health-sub' }, tile.sub), tile.delta)))));
}
