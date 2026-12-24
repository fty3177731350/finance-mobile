import { h, signalIcon } from './charts.js';
import { cashInMonth, compareGoals, dayShift, fixedChoices, reviewPeriod } from './future-engine.js';

// All content, including merchant/goal names and notes, goes through the
// existing safe chart tree. It renders as text nodes on both clients.
const currency = new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' });
const money = n => n == null ? '待核实' : currency.format(n / 100);
const signed = n => n == null ? '待核实' : (n > 0 ? '+' : '') + money(n);
const pct = n => n == null ? '—' : (100 * n).toFixed(1) + '%';
const yuan = n => n == null ? '' : (n / 100).toFixed(2);
const dayLabel = date => date.slice(5).replace('-', ' 月 ') + ' 日';
const stateText = { verified: '已核实', estimated: '推算', unverified: '待核实' };
const accessText = { instant: '可即时支付', transfer: '需调拨', deferred: '不可即时赎回', frozen: '冻结' };
const frequency = { monthly: '每月', quarterly: '每季度', yearly: '每年' };
const ratingText = { great_value: '超值', satisfied: '满意', neutral: '正常', regret: '后悔' };
const pane = (...children) => h('section', { class: 'ft-pane' }, ...children);
const row = (...children) => h('div', { class: 'ft-row' }, ...children);
const stack = (...children) => h('div', { class: 'ft-stack' }, ...children);
const strong = (text, tone = '') => h('strong', { class: tone }, text);
const hint = (text, tone = '') => h('p', { class: 'ft-note ' + tone }, text);
const heading = (text, extra) => h('div', { class: 'ft-title' }, h('h3', {}, text), extra);
const action = (label, key, value = '', extra = {}) => h('button', { type: 'button', class: 'ft-button',
  'data-future-action': key, 'data-value': value, ...extra }, label);
const submit = label => h('button', { type: 'submit', class: 'ft-button ft-primary' }, label);
const input = (label, name, value = '', options = {}) => h('label', { class: 'ft-field' }, label,
  h('input', { name, value, autocomplete: 'off', ...options }));
const select = (label, name, choices, selected, options = {}) => h('label', { class: 'ft-field' }, label,
  h('select', { name, autocomplete: 'off', ...options }, choices.map(([value, label]) =>
    h('option', { value, selected: String(selected) === String(value) }, label))));
const toggle = (label, name, active = false) => h('label', { class: 'ft-check' },
  h('input', { type: 'checkbox', name, checked: active, autocomplete: 'off' }), label);
const fields = (...children) => h('div', { class: 'ft-fields' }, children);
const form = (kind, ...children) => h('form', { 'data-future-form': kind, autocomplete: 'off', class: 'ft-form' }, children);
const hidden = (name, value) => h('input', { type: 'hidden', name, value });
const detail = (text, ...children) => h('details', { class: 'ft-detail' }, h('summary', {}, text), children);
const metrics = entries => h('dl', { class: 'ft-measures' }, entries.map(([label, value, tone]) =>
  h('div', {}, h('dt', {}, label), h('dd', { class: tone }, value))));
const table = (head, body) => h('div', { class: 'ft-table', tabindex: '0' }, h('table', {},
  h('thead', {}, h('tr', {}, head.map(name => h('th', { scope: 'col' }, name)))),
  h('tbody', {}, body.map(cells => h('tr', {}, cells.map(cell => h('td', {}, cell)))))));
const months = n => n + ' 个月';
const list = items => h('ul', { class: 'ft-list' }, items.map(item => h('li', {}, item)));
const amountOptions = { inputmode: 'decimal', required: true, maxlength: 14 };
const countOptions = (min, max) => ({ type: 'number', min, max, step: 1, required: true });
const optionalAmount = { inputmode: 'decimal', maxlength: 14 };
const immediate = facts => facts.accounts.filter(a => a.access === 'instant').map(a => [a.account, a.account]);
const line = (name, value, tone) => row(h('span', {}, name), strong(value, tone));
const meter = (rate, label, tone) => h('progress', { class: 'ft-meter ' + tone, max: 100,
  value: rate == null ? 0 : Math.min(100, Math.max(0, rate * 100)), 'aria-label': label,
  'aria-valuetext': rate == null ? '暂无可用比例' : pct(rate) });
const trio = (label, caption, rate, tone) => h('span', { class: 'ft-burn-row' },
  h('span', {}, label, strong(caption, tone)), meter(rate, label, tone));

export const futureTabs = { liquidity: '90 天资金日历', goals: '目标资金池', scenario: '人生沙盘与反向求解',
  stress: '黑天鹅压力测试', radar: '订阅雷达', archive: '人生决策档案' };

export function futureHeader(period, path, { compact = false, privacy = false, simulated = false, manual = false } = {}) {
  if (privacy) return hint('账本内容已遮罩。');
  if (!period) return hint('这个月尚无可用的预测基准。');
  const burn = compact && !manual && period.recentBurn ? period.recentBurn : period.burn;
  const { reliable, safeCents, firstReserve, firstDefault, lowestCents, lowestDate, reserveGapCents } = path;
  const paymentFirst = firstDefault && firstDefault.date === path.firstRiskDate;
  const badge = burn.limitCents == null ? '未设置预算' : burn.limitCents === 0 ? '预算为零' : '预算 ' + money(burn.limitCents);
  const usage = (cents, rate) => cents == null ? '待核实' : money(cents) + (rate == null ? '' : ' · ' + pct(rate));
  const burnCard = h('section', { class: 'ft-pane ft-burn', 'data-burn': true },
    heading('三层预算燃尽', h('span', {}, badge)),
    compact && hint(burn.month !== period.month ? burn.month + ' · 最近有效收支月' : '账目截至 ' + burn.through),
    h('button', { type: 'button', class: 'ft-jump', 'data-open-future': compact ? 'budget' : null,
      'data-burn-month': compact ? burn.month : null,
      'data-anchor-key': 'future-budget', 'data-future-action': compact ? null : 'burn' },
      trio('时间进度', burn.elapsed + ' / ' + burn.days + ' 天 · ' + pct(burn.timeRate), burn.timeRate, 'ft-blue'),
      trio('实际预算占用', usage(burn.actualCents, burn.usedRate), burn.usedRate, burn.usedRate > 1 ? 'ft-loss' : 'ft-good'),
      trio('月底预计支出', burn.projectedCents == null ? '暂停外推' : usage(burn.projectedCents, burn.projectedRate),
        burn.projectedRate, burn.projectedRate > 1 ? 'ft-loss' : 'ft-warn')),
    hint('剩余确定 ' + money(burn.remainingCents) + ' · ' + (burn.reason ?? '剩余变动估计 ' + money(burn.remainingVariableCents))),
    burn.actualCents < 0 && hint('本月净退款，暂不计算占用率。'),
    !compact && detail('查看预计支出口径', hint('个人净负担 + 剩余确定支出 + 剩余变动估计。已履行的计划从剩余承诺和变动节奏中扣除。'),
      line('变动节奏样本净额', money(burn.variableCents)), hint('时间截至 ' + burn.through + '。试算情景不会覆盖本月账本预算。')));
  const jump = (key, ...children) => h('button', { type: 'button', class: 'ft-jump', 'data-anchor-key': 'future-' + key,
    'data-open-future': compact ? key : null, 'data-future-action': compact ? null : 'jump', 'data-value': key }, ...children);
  const safety = h('section', { class: 'ft-pane ft-safety', 'data-water': true },
    heading(simulated ? '情景 · 安全额外支出' : '安全额外支出', h('span', {}, '基准 ' + path.asOf)),
    jump('safe', strong(reliable ? money(safeCents) : '暂无法可靠估计', 'ft-large ' + (reliable ? 'ft-good' : 'ft-warn')), signalIcon('arrow')),
    jump('low', h('span', {}, '90 天最低水位'), strong(reliable ? money(lowestCents) + ' · ' + dayLabel(lowestDate) : '待核实', lowestCents < 0 ? 'ft-loss' : 'ft-blue')),
    jump('risk', h('span', {}, '最近风险'), strong(!reliable ? '查看缺失前提' : paymentFirst ?
      dayLabel(firstDefault.date) + ' 首次支付缺口 ' + money(firstDefault.gapCents) : firstReserve ?
        dayLabel(firstReserve.date) + ' 跌破安全垫' : '已建模范围内无缺口', !reliable ? 'ft-warn' : paymentFirst ? 'ft-loss' : firstReserve ? 'ft-warn' : 'ft-good')),
    reliable && firstDefault && !paymentFirst && jump('default', strong(dayLabel(firstDefault.date) + ' 首次支付缺口 ' + money(firstDefault.gapCents), 'ft-loss')),
    reliable && reserveGapCents > 0 && hint(dayLabel(lowestDate) + ' 最大安全垫缺口 ' + money(reserveGapCents), 'ft-warn'),
    !reliable && (compact ? hint(path.missing[0]) : list(path.missing)),
    !compact && hint(path.emergencyKnown ? '底线 ' + money(path.reserveCents) + ' = 应急金 ' + money(path.emergencyCents) + ' + 专款 ' + money(path.reservedCents) :
      '应急金底线尚未设定 · 已预留专款 ' + money(path.reservedCents)),
    !compact && period.historical && hint('历史月份回看，结果仅对应所选基准日。', 'ft-warn'));
  return h('div', { class: 'future-ui ft-head' + (compact ? ' ft-compact' : '') }, safety, burnCard);
}

function waterline(path, selected) {
  const { days, reserveCents } = path;
  const min = Math.min(0, path.lowestCents);
  const max = Math.max(min + 1, reserveCents, ...days.map(d => d.cashCents));
  const y = value => Math.round(174 - 158 * (value - min) / (max - min));
  const x = i => 8 + 8 * i;
  const points = (field, rows) => rows.map((d, i) => x(i) + ',' + y(d[field])).join(' ');
  const index = days.indexOf(selected);
  const guide = (amount, kind) => h('line', { class: kind, x1: 4, x2: 724, y1: y(amount), y2: y(amount) });
  return h('div', { class: 'ft-path' },
    row(strong('日终余额', 'ft-blue'), strong('日内最低', 'ft-good'), strong(path.emergencyKnown ? '安全底线' : '已锁专款', 'ft-warn')),
    h('svg', { class: 'ft-waterline', viewBox: '0 0 728 188', preserveAspectRatio: 'none', role: 'img',
      'aria-label': '90 天资金水位。' + path.lowestDate + ' 最低 ' + money(path.lowestCents) },
      guide(0, 'ft-zero'), guide(reserveCents, 'ft-threshold'),
      h('polyline', { points: points('cashCents', days), class: 'ft-close' }),
      h('polyline', { points: points('lowCents', days), class: 'ft-low' }),
      h('line', { class: 'ft-cursor', x1: x(index), x2: x(index), y1: 6, y2: 182 }),
      days.map((d, i) => (d.paymentGapCents || d.reserveGapCents || i === index) ?
        h('circle', { cx: x(i), cy: y(d.lowCents), r: i === index ? 6 : 3,
          class: d.paymentGapCents ? 'ft-breach' : d.reserveGapCents ? 'ft-caution' : 'ft-selected' }) : null)),
    row(h('span', {}, dayLabel(path.start)), strong(dayLabel(selected.date)), h('span', {}, dayLabel(path.through))));
}

function dayDetail(day, reliable) {
  return h('section', { class: 'ft-day-detail', 'data-selected-date': day.date },
    heading(day.date, strong(day.paymentGapCents ? '支付缺口' : day.reserveGapCents ? '安全垫不足' : reliable ? '按计划可支付' : '试算待核实',
      day.paymentGapCents ? 'ft-loss' : day.reserveGapCents || !reliable ? 'ft-warn' : 'ft-good')),
    metrics([['日初', money(day.initialCents)], ['日内最低', money(day.lowCents), 'ft-blue'], ['日终余额', money(day.cashCents)]]),
    day.paymentGapCents > 0 && hint('支付缺口 ' + money(day.paymentGapCents) + '，其中总流动资金缺口 ' + money(day.totalGapCents), 'ft-loss'),
    day.reserveGapCents > 0 && hint('距离安全底线还差 ' + money(day.reserveGapCents), 'ft-warn'),
    day.warnings.map(w => hint(w.account + (w.blocked ? '不可直接扣款，需改用即时账户支付 ' : '余额不足，扣款前需补足 ') +
      money(w.gapCents) + (w.transfers.length ? '。' + w.transfers.map(t => (w.blocked ? '可使用 ' : '建议从 ') + t.account +
        (w.blocked ? ' 支付 ' : ' 调拨 ') + money(t.amountCents)).join('，') : '') +
        (w.uncoveredCents ? '。可用账户仍差 ' + money(w.uncoveredCents) : '') + '。', 'ft-loss')),
    day.events.length ? day.events.map(e => line(e.name + ' · ' + (e.account ?? '未指定账户') +
      (e.replacement ? ' · 已替换原金额' : '') +
      (e.undated ? ' · 日期待补' : e.overdueDate ? ' · ' + e.overdueDate + ' 待匹配' : e.originalDate ? ' · 延期到账' : '') +
      (e.formsAsset ? ' · 转为资产' : e.repaysPrincipal ? ' · 偿还本金' : ''), signed(e.direction === 'income' ? e.amountCents : -e.amountCents),
      e.direction === 'income' ? 'ft-good' : 'ft-loss')) : hint('这一天没有待发生的收付款。'),
    table(['账户', '可支付性', '日内最低', '日终'], day.accounts.map(a => [a.account, accessText[a.access], money(a.lowCents), money(a.balanceCents)])));
}

export function calendarView(period, path, state, desktop) {
  const { days } = path;
  const selected = days.find(d => d.date === state.date) ?? days.find(d => d.date === path.firstRiskDate) ?? days[0];
  const months = [...new Set(days.map(d => d.date.slice(0, 7)))];
  const month = selected.date.slice(0, 7);
  const start = days.find(d => d.date.startsWith(month)).date;
  const blanks = (new Date(start + 'T00:00:00Z').getUTCDay() + 6) % 7;
  return stack(pane(heading('90 天资金水位', action('定位最低点', 'jump', 'low')),
    hint('同日先扣款再到账。需调拨、冻结及不能即时赎回的资金不计入安全额。'),
    !path.reliable && hint('以下仅列已知余额与计划的条件试算。未指定账户的扣款按总额扣减，未注明日期的收入不计入。', 'ft-warn'),
    waterline(path, selected),
    h('div', { class: 'ft-calendar' }, h('div', {},
      h('div', { class: 'ft-tabs' }, months.map(m => action(m, 'date', days.find(d => d.date.startsWith(m)).date,
        { 'aria-pressed': String(month === m) }))),
      h('div', { class: 'ft-days' }, [...'一二三四五六日'].map(d => h('span', {}, d)),
        Array.from({ length: blanks }, () => h('span', { 'aria-hidden': 'true' })),
        days.map(d => action([String(Number(d.date.slice(-2))), h('span', {}, d.paymentGapCents ? '缺' : d.reserveGapCents ? '低' :
          d.incomeCents && d.outflowCents ? '±' : d.incomeCents ? '+' : d.outflowCents ? '−' : '')],
        'date', d.date, { hidden: !d.date.startsWith(month), 'data-future-day': d.date, 'aria-pressed': String(d.date === selected.date),
          'aria-label': d.date + ' 日内最低 ' + money(d.lowCents) + (d.paymentGapCents ? ' 有支付缺口' : ''),
          class: 'ft-day ' + (d.paymentGapCents ? 'ft-danger-day' : d.reserveGapCents ? 'ft-warn-day' : d.events.length ? 'ft-event-day' : '') }))),
      hint('缺 · 支付缺口　低 · 安全垫不足　± · 同日收付')),
    dayDetail(selected, path.reliable))),
    paymentSettings(period, desktop), fulfillment(period, desktop));
}

function paymentSettings(period, desktop) {
  const { facts } = period;
  return pane(heading('可支付账户', desktop && action('编辑资金计划', 'planning')),
    hint(desktop ? '核对基准日结束时的可用余额。留空只修改可支付性，余额核实仅用于资金推演，不改写历史对账凭证。' :
      '只读快照。账户状态和余额请在电脑端核实。'),
    !facts.accounts.length && hint('先在「资产」登记并核实一个支付账户。'),
    facts.accounts.map(a => {
      const caption = a.account + ' · ' + accessText[a.access] + ' · ' + money(a.balanceCents) + ' · ' + stateText[a.status];
      return desktop ? detail(caption, form('access', hidden('account', a.account),
        fields(select('可支付性', 'access', Object.entries(accessText).filter(([key]) => a.liquid || ['frozen', 'deferred'].includes(key)), a.access),
          input(facts.asOf + ' 当日核实余额（元）', 'balance', '', optionalAmount)),
        submit('保存账户设置'))) : hint(caption);
    }));
}

function fulfillment(period, desktop) {
  return pane(heading('本月计划履行'),
    hint('同月同账户、名称和金额相符、日期相差最多 3 天且唯一时自动匹配。已履行项目不再扣款。'),
    !period.commitments.length && hint('本月未登记计划。'),
    period.commitments.map(e => {
      const actual = e.settlement;
      const label = e.name + ' · ' + (e.date ?? '日期待补') + ' · ' + money(e.amountCents);
      const matching = desktop && period.candidates.filter(r => (r.amountCents < 0) === (e.direction === 'expense') &&
        (r.paymentType === 'personal' || (r.paymentType === 'investmentPurchase' && e.formsAsset) || (r.paymentType === 'repayment' && e.repaysPrincipal)) &&
        (!e.account || r.account === e.account) && !period.commitments.some(other => other.settlement?.rowId === r.id));
      return detail(label + (actual ? ' · 已履行' : ' · 待匹配'), hint(e.account || '收付账户待补'),
        actual && hint((actual.method === 'manual' ? '人工' : '自动') + '匹配流水 #' + actual.rowId + ' · ' + actual.date + ' · ' + money(actual.actualCents)),
        desktop && (actual ? action('撤销匹配', 'undo-match', e.itemId) : matching.length ?
          form('settle', hidden('itemId', e.itemId), select('确认当期已履行的整笔交易', 'rowId',
            [['', '选择实际交易'], ...matching.map(r => [r.id, '#' + r.id + ' · ' + r.date + ' · ' + r.description + ' · ' + money(r.amountCents)])],
            '', { required: true }), submit('确认履行匹配')) : hint('没有同账户、同方向的可选交易。')));
    }));
}

const targetLabel = point => point.status === 'achieved' ? '基准日已达成' : point.status === 'unknown' ? '前提不足' :
  point.status === 'unreached' ? '推演期内未达成' : point.date ?? point.month;
function paceText(goal) {
  const n = goal.daysEarlier ?? goal.monthsEarlier;
  if (n == null) return '两条路径未同时确定达成时间';
  const unit = goal.daysEarlier == null ? ' 个月' : ' 天';
  return n === 0 ? '达成时间不变' : (n > 0 ? '提前 ' : '延后 ') + Math.abs(n) + unit;
}
function goalForm(goal = {}) {
  const kinds = [['reserved_pool', '真实预留型专款池'], ['netWorth', '净资产里程碑'], ['surplus', '年度累计结余里程碑']];
  const kind = goal.kind === 'milestone' ? goal.metric : 'reserved_pool';
  return form('goal', hidden('id', goal.id ?? ''),
    fields(input('目标名称', 'name', goal.name, { required: true, maxlength: 120 }),
      select('衡量口径', 'kind', kinds, kind, { disabled: Boolean(goal.id) }),
      input('目标金额（元）', 'target', yuan(goal.targetCents), amountOptions),
      input('实际预留（元）', 'allocated', yuan(goal.allocatedCents ?? 0), { ...optionalAmount, disabled: kind !== 'reserved_pool' }),
      input('目标日期（选填）', 'targetDate', goal.targetDate ?? '', { type: 'date' })),
    submit(goal.id ? '更新资金目标' : '建立资金目标'));
}

export function goalsView(period, baseline, path, canEdit) {
  const goals = compareGoals(period.facts, baseline, path);
  const capacity = baseline.openingVerified ? baseline.openingCents : null;
  const free = capacity == null ? null : capacity - baseline.reservedCents;
  return pane(heading('专款与里程碑', strong('已锁定 ' + money(path.reservedCents), 'ft-warn')),
    line('可即时支付的已核实现金', money(capacity)),
    free == null ? hint('核实所有即时支付账户后，才可增加预留。', 'ft-warn') :
      free < 0 ? hint('现有现金比已预留专款少 ' + money(-free) + '，请核实余额或调低预留。', 'ft-loss') :
      line('尚未分配给专款池', money(free)),
    hint('应急金另计。专款池彼此排他，里程碑只计进度。达到目标的日期按新增现金在安全底线以上、依建池顺序分配试算，不会自动转账。'),
    goals.map(g => h('section', { class: 'ft-goal' },
      heading(g.name, strong(g.kind === 'reserved_pool' ? '真实预留' : g.metric === 'surplus' ? '年度累计结余' : '净资产里程碑', 'ft-blue')),
      line('当前进度', money(g.before.actualCents) + ' / ' + money(g.targetCents)),
      meter(g.before.actualCents == null ? null : g.before.actualCents / g.targetCents, g.name, 'ft-good'),
      g.targetDate && hint('计划期限 ' + g.targetDate),
      metrics([['基准路径', targetLabel(g.before)], ['试算路径', targetLabel(g.after)], ['达成变化', paceText(g)]]),
      canEdit && detail('修改目标或调整预留', goalForm(g)))),
    !goals.length && hint('尚未建立资金目标。'),
    canEdit ? detail('新增目标或资金池', goalForm()) : hint('请在电脑端当前月份编辑预留和目标。年度结余需自年初连续覆盖。'));
}

function slider(name, label, value, min, max, step, suffix) {
  const id = 'ft-' + name;
  return h('label', { class: 'ft-slider', for: id }, h('span', {}, label,
    h('output', { 'data-value-for': name, for: id }, sliderText(name, value))),
    h('input', { id, name, type: 'range', min, max, value, step, autocomplete: 'off', 'data-slider': name }),
    h('span', { class: 'ft-limits' }, String(min / 100) + suffix, h('span', {}, String(max / 100) + suffix)));
}
export const sliderText = (name, value) => name.endsWith('Bps') ? (value / 100).toFixed(2) + '%' : money(value);
const templateNames = { onboarding: '首份工作入职过渡', relocate: '换城生活', travel: '大件或旅行', interruption: '收入中断缓冲期' };
const templateHints = {
  onboarding: '首笔发薪延后 15 天，预设 2,000 元押金。可改金额、日期或改为搬家消费。',
  relocate: '以下为试算示例，默认在原计划上增加每月房租和日常开销。选择替换已有月支出后，房租按新总额计算。',
  travel: '预设一次性投入 3,000 元，可改成形成资产的购置并查看目标变化。',
  interruption: '从基准日次日起，连续 3 个月暂停收入。可调整中断月数。',
};

function replaceChoice(facts, scenario) {
  const choices = fixedChoices(facts);
  return choices.length ? select('月固定支出处理', 'replaceFixedId', [['', '新增一笔月固定支出'],
    ...choices.map(e => [e.itemId, '替换「' + e.name + '」' + money(e.amountCents)])], scenario.replaceFixedId ?? '') : null;
}

function solverForm(facts, path, state) {
  const accounts = immediate(facts);
  const kind = state.solveKind ?? 'rent';
  const s = state.scenario;
  const account = kind === 'purchase' ? s.purchase?.account : kind === 'income' ? s.incomeAccount : s.account;
  return pane(heading('反向求解'), hint('以当前情景为起点，逐分重跑 90 天。保留专款后，再满足指定安全垫。'),
    h('div', { class: 'ft-tabs' }, [['rent', '最高可承受月租'], ['purchase', '最早安全购买日'], ['income', '最低月收入']].map(([v, caption]) =>
      action(caption, 'solve-kind', v, { 'aria-pressed': String(kind === v) }))),
    form('solve', fields(
      select(kind === 'income' ? '无工资计划时收款账户' : '付款账户', 'account', accounts, account ?? accounts[0]?.[0], { required: true }),
      kind === 'rent' && replaceChoice(facts, s),
      select('安全垫口径', 'reserveType', [['amount', '指定金额（元）'], ['months', '指定月数']], 'amount'),
      input('保留金额或月数', 'reserve', path.emergencyKnown ? yuan(path.emergencyCents) : '', amountOptions),
      kind !== 'purchase' && input(kind === 'rent' ? '每月扣款日' : '无计划时发薪日', 'day',
        kind === 'rent' ? s.fixedDay ?? 1 : s.payDay ?? 15, countOptions(1, 31)),
      kind === 'purchase' && input('购买金额（元）', 'purchase', yuan(s.purchase?.amountCents), amountOptions),
      kind === 'purchase' && toggle('形成资产', 'formsAsset', s.purchase?.formsAsset),
      kind === 'income' && [select('目标口径', 'metric', [['cash', '可用现金'], ['netWorth', '净资产'], ['surplus', '年度累计结余']], 'cash'),
        input('目标金额（元）', 'target', '', amountOptions),
        input('目标日期', 'date', path.through, { type: 'date', min: path.start, max: path.through, required: true })]),
      hint(kind === 'rent' ? '求解选定扣款日可承受的最高月支出。可替换已有月租，避免新旧租金双算。已履行和到期未匹配的项目保留原状。' :
        kind === 'purchase' ? '替换沙盘的一次性投入，并检查购买后所有扣款。' : '替换月度工资假设，沿用已有计划的发薪日。'),
      submit('计算可行边界')),
    h('div', { 'data-solver-results': true, 'aria-live': 'polite' }, solverResult(state.solved)));
}

export function solverResult(result) {
  if (!result) return null;
  if (result.status !== 'solved') return hint(result.reasons.join(' · '), 'ft-warn');
  return stack(line(({ rent: result.scenario.replaceFixedId ? '替换后的最高月租' : '最高新增月租', purchase: '最早安全购买日', income: '最低月收入' })[result.kind],
    result.kind === 'purchase' ? result.value : money(result.value), 'ft-good'),
    hint('校验后最低水位 ' + money(result.lowestCents) + ' · 底线 ' + money(result.reserveCents)),
    action('带入资金日历核验', 'verify', '', { class: 'ft-button ft-primary' }));
}

export function scenarioResults(period, baseline, path, state) {
  const liquid = amount => money(path.openingVerified ? amount : null);
  const wealth = amount => money(period.facts.netWorthReliable ? amount : null);
  const first = path.monthly[0];
  const last = path.monthly.at(-1);
  const goals = compareGoals(period.facts, baseline, path);
  const endNote = !path.horizonMissing.length ? '底线含全部已预留专款，投资收益只计净资产。' :
    '资料不足，余额和结余仅作条件试算。' + path.horizonMissing.join('、');
  return stack(heading('与基准方案对照'), hint(endNote),
    table(['指标', '原计划', '当前情景'], [
      ['安全额外支出', money(baseline.safeCents), money(path.safeCents)],
      ['90 天最低水位', liquid(baseline.lowestCents), liquid(path.lowestCents)],
      ['首次扣款缺口', baseline.firstDefault?.date ?? (baseline.reliable ? '未见' : '待核实'), path.firstDefault?.date ?? (path.reliable ? '未见' : '待核实')],
      [last.month + ' 期末现金', liquid(baseline.monthly.at(-1).cashCents), liquid(last.cashCents)],
      [last.month + ' 净资产', wealth(baseline.monthly.at(-1).netWorthCents), wealth(last.netWorthCents)],
    ]),
    metrics([['首期收入', money(first.incomeCents)], ['首期个人支出', money(first.expenseCents)],
      ['首期结余', signed(first.surplusCents), first.surplusCents < 0 ? 'ft-loss' : 'ft-good']]),
    hint('首期 ' + path.start + ' 至 ' + first.date + '。第 90 日 ' + path.through + ' 现金 ' + liquid(path.days[89].cashCents) + '。'),
    goals.map(goal => line(goal.name + ' · ' + targetLabel(goal.after), paceText(goal))),
    row(action((state.showMonths ? '收起' : '展开') + '逐月预测 · ' + state.years + ' 年', 'months', '',
      { 'aria-expanded': String(Boolean(state.showMonths)) }), action('在资金日历检查情景', 'verify-scenario')),
    state.showMonths && table(['月份', '收入', '个人支出', '结余', '期末现金', '净资产'],
      path.monthly.map(m => [m.month, money(m.incomeCents), money(m.expenseCents), money(m.surplusCents), liquid(m.cashCents), wealth(m.netWorthCents)])));
}

export function scenarioView(period, baseline, path, state, desktop) {
  const facts = period.facts;
  const accounts = immediate(facts);
  const s = state.scenario;
  const payments = cashInMonth(path.start.slice(0, 7), facts.events);
  const income = s.incomeCents ?? payments.filter(e => e.direction === 'income' && e.frequency === 'monthly')
    .reduce((n, e) => n + e.amountCents, 0);
  const purchase = s.purchase?.amountCents ?? 0;
  return stack(pane(heading('人生沙盘', action('恢复基准', 'reset')),
    hint('只改当前试算。月收入替换原月度工资，结余由收支推导。可调整日常支出才参与压减。'),
    h('div', { class: 'ft-tabs' }, Object.entries(templateNames).map(([key, label]) =>
      action(label, 'template', key, { 'aria-pressed': String(state.template === key) }))),
    state.template && hint(templateHints[state.template], 'ft-blue'),
    state.template === 'relocate' && h('div', { class: 'ft-tabs', role: 'group', 'aria-label': '房租与日常成本示例（元）' },
      [['low', '房租 500 · 日常 200'], ['middle', '房租 1,000 · 日常 500'], ['high', '房租 2,000 · 日常 1,000']]
        .map(([key, name]) => action(name, 'tier', key, { 'aria-pressed': String(state.tier === key) }))),
    h('div', { class: 'ft-split' },
      h('div', { class: 'ft-controls', 'data-scenario-inputs': true },
        slider('incomeCents', '每月预期收入', income, 0, Math.max(3000000, income * 2), 1, ' 元'),
        slider('cutBps', '非必要日常支出压减', s.cutBps ?? 0, 0, 10000, 100, '%'),
        slider('annualBps', '投资预期年化收益率', s.annualBps ?? 0, -5000, 5000, 25, '%'),
        slider('purchaseCents', '一次性重大计划', purchase, 0, Math.max(5000000, purchase * 2), 1, ' 元'),
        fields(input('发生日', 'purchaseDate', s.purchase?.date ?? path.start, { min: path.start, max: path.monthly.at(-1).date, type: 'date' }),
          select('一次性付款账户', 'account', accounts, s.purchase?.account ?? accounts[0]?.[0]),
          toggle('等额形成资产，如可退押金', 'formsAsset', s.purchase?.formsAsset)),
        detail('精确金额、发薪与生活成本', fields(
          replaceChoice(facts, s),
          input('月收入（元，空白沿用原计划）', 'exactIncome', yuan(s.incomeCents), optionalAmount),
          input('一次性金额（元）', 'exactPurchase', yuan(purchase), optionalAmount),
          input('延后首笔月薪（天）', 'delayDays', s.delayDays ?? 0, countOptions(0, 365)),
          input('收入中断（月）', 'pauseMonths', s.pauseMonths ?? 0, countOptions(0, 60)),
          input('新增或替换后的月固定支出（元）', 'extraFixed', yuan(s.extraFixedCents ?? 0), optionalAmount),
          input('新增月日常支出（元）', 'extraVariable', yuan(s.extraVariableCents ?? 0), optionalAmount),
          select('月固定与新增日常扣款账户', 'fixedAccount', accounts, s.account ?? accounts[0]?.[0]),
          input('月支出扣款日', 'fixedDay', s.fixedDay ?? 1, countOptions(1, 31)),
          input('无工资计划时发薪日', 'payDay', s.payDay ?? 15, countOptions(1, 31)),
          select('无计划时收款账户', 'incomeAccount', accounts, s.incomeAccount ?? accounts[0]?.[0])))),
      h('div', { class: 'ft-results' },
        h('div', { class: 'ft-tabs' }, [1, 3, 5].map(n => action(n + ' 年', 'years', n, { 'aria-pressed': String(n === state.years) }))),
        h('div', { 'data-scenario-results': true, 'aria-live': 'polite' }, scenarioResults(period, baseline, path, state))))),
    solverForm(facts, path, state), desktop && decisionForm(state), !desktop && hint('所有滑块和求解结果仅在解锁期间有效，不会写入快照。'));
}
function decisionForm(state) {
  return pane(heading('保存这次决策'),
    hint('冻结当前试算及备选方案。反向求解完成后，请先带入日历核验，再保存。'),
    form('decision', fields(input('标题', 'title', '', { required: true, maxlength: 120 }),
      input('场景类别', 'category', templateNames[state.template] ?? state.label ?? '自定义情景', { required: true, maxlength: 80 }),
      select('冻结自然月数', 'months', [1, 2, 3, 4, 5, 6].map(n => [n, months(n)]), 6)),
      input('备选方案对比摘要', 'alternatives', '', { required: true, maxlength: 1000 }),
      input('最终决策', 'decision', '', { required: true, maxlength: 500 }),
      input('决策理由', 'reason', '', { required: true, maxlength: 1500 }),
      submit('存入人生决策档案')));
}

export function stressResults(result) {
  const { path } = result;
  const failure = result.firstDefault;
  const notSeen = result.reliable ? '推演期内未见' : '待核实';
  return stack(heading('组合冲击结果'),
    metrics([['活期可撑', result.survivalDays == null ? '暂无法可靠估计' : (result.atLeast ? '至少 ' : '') + result.survivalDays + ' 天'],
      ['起始净资产损失', money(result.lossCents), 'ft-loss'], ['净资产回撤', pct(result.drawdownRate), 'ft-loss']]),
    hint('压力观察期 ' + path.start + ' 至 ' + result.through + '。资金日历显示前 90 天。'),
    !result.reliable && list(path.horizonMissing),
    line('开始动用安全垫', result.firstReserveDate ?? notSeen, 'ft-warn'),
    line('开始动用专款池', path.reservedCents ? result.firstPoolDate ?? notSeen : '未预留', 'ft-warn'),
    line('首次支付缺口', failure ? failure.date + ' · ' + money(failure.gapCents) + (failure.date > path.through ? '（90 天后）' : '') : notSeen, failure ? 'ft-loss' : ''),
    hint('先动用应急金，再触及已锁定专款。生存天数以首次无法按时付款前的完整天数计算。'),
    path.exposures.length ? table(['敞口', '占净资产', '回撤损失'], result.exposures.map(e =>
      [e.name, (e.share >= .25 ? '高敞口 · ' : '') + pct(e.share), money(e.lossCents)])) : hint('尚无独立计入净资产的可施压持仓。'),
    detail('查看压力期月末结果', table(['月份', '最低水位', '月末现金', '净资产'], path.monthly.map(m =>
      [m.month, money(path.openingVerified ? m.lowCents : null), money(path.openingVerified ? m.cashCents : null),
        money(result.worthKnown ? m.netWorthCents : null)]))),
    action('将压力情景带入日历', 'verify-stress'));
}

export function stressView(result, state) {
  const s = state.shocks;
  return pane(heading('黑天鹅压力测试'), hint('在当前试算上叠加收入中断与一次性回撤。单项占净资产达到 25% 时提示高敞口。'),
    h('div', { class: 'ft-split' },
      h('div', { class: 'ft-controls', 'data-stress-inputs': true },
        input('连续中断收入（月）', 'pauseMonths', s.pauseMonths, countOptions(0, 60)),
        slider('investmentLossBps', '投资与理财回撤', s.investmentLossBps, 0, 10000, 100, '%'),
        slider('foreignLossBps', '外币资产回撤', s.foreignLossBps, 0, 10000, 100, '%'),
        slider('cryptoLossBps', '虚拟资产回撤', s.cryptoLossBps, 0, 10000, 100, '%'),
        hint('USDT 等虚拟资产仅支持手动估值与自定义压力测试，不视为美元等值法币。')),
      h('div', { class: 'ft-results', 'data-stress-results': true, 'aria-live': 'polite' }, stressResults(result))));
}

export function radarView(period, bundle, desktop) {
  return stack(pane(heading('订阅雷达', strong(period.radar.length + ' 条候选', 'ft-blue')),
    hint('按标准商户和有效交易识别月度、季度、年度扣费。确认前不会进入资金日历。'),
    !period.radar.length && hint('当前证据不足，或候选已经处理。'),
    period.radar.map(r => h('section', { class: 'ft-goal' },
      heading(r.name, strong(money(r.amountCents), 'ft-warn')), line(frequency[r.frequency] + ' · ' + r.account, '预计 ' + r.nextDate),
      hint('置信度' + r.confidence + ' · ' + r.reason),
      detail('查看扣费证据', table(['流水编号', '日期', '金额'], r.evidence.map(e => ['#' + e.id, e.date, money(e.amountCents)]))),
      r.nextDate <= bundle.today ? hint('这是历史候选。请在当前月份核对最新扣费记录。') :
      desktop ? row(action('确认纳入未来计划', 'confirm', r.id, { class: 'ft-button ft-primary' }), action('忽略候选', 'ignore', r.id)) :
        hint('请在电脑端确认或忽略。')))),
    bundle.ignored.length > 0 && pane(heading('已忽略候选'), bundle.ignored.map(r =>
      row(h('span', {}, r.name + ' · ' + frequency[r.frequency]), desktop && action('撤销忽略', 'restore', r.id)))));
}

function balanceSummary(row) {
  if (row.cashDeltaCents != null) return '期末现金偏差 ' + signed(row.cashDeltaCents);
  if (row.netWorthDeltaCents != null) return '净资产偏差 ' + signed(row.netWorthDeltaCents);
  return '原预测缺余额依据';
}

export function archiveView(bundle, state, desktop) {
  return stack(pane(heading('人生决策档案', strong(bundle.decisions.length + ' 项')),
    hint('保留决策当时的方案与预测。偏差按实际减预测计算，缺月留空，资料不完整的月份只作暂计。'),
    desktop ? action('前往沙盘推演并存档', 'tab', 'scenario') : hint('档案只读，复盘笔记和校准请在电脑端操作。')),
    bundle.decisions.map(d => {
      const a = d.assumptions;
      const latest = d.review.findLast(r => r.actual);
      return pane(heading(d.title, h('span', {}, d.category)),
        hint('基准 ' + d.asOf + ' · 规划 ' + (d.version.effectiveMonth ?? '未版本化') +
          (d.version.trial ? ' · 按现行目标试算' : '') + ' · 保存于 ' + d.createdAt.slice(0, 10)),
        line('最终决策', d.decision), hint(d.reason),
        latest?.status === 'balances' ? line(latest.month + ' · 仅余额可比', balanceSummary(latest)) :
        latest ? line(latest.month + ' 支出偏差' + (latest.provisional ? '（暂计）' : ''), signed(latest.expenseDeltaCents),
          latest.expenseDeltaCents > 0 ? 'ft-loss' : 'ft-good') : hint('暂无可对照的实际月份。'),
        detail('当时的备选与假设', hint(d.alternatives),
          metrics([['月均收入', money(a.incomeCents)], ['月均固定支出', money(a.fixedCents)], ['月均变动支出', money(a.variableCents)],
            ['安全底线', money(a.reserveCents)], ['一次性投入', money(a.purchaseCents)]]),
          line('原计划安全额外支出', money(d.comparison.baseline.safeCents)),
          line('选定方案安全额外支出', money(d.comparison.selected.safeCents)),
          d.comparison.selected.through && table(['推演至 ' + d.comparison.selected.through, '原计划', '选定方案'], [
            ['期末现金', money(d.comparison.baseline.cashCents), money(d.comparison.selected.cashCents)],
            ['净资产', money(d.comparison.baseline.netWorthCents), money(d.comparison.selected.netWorthCents)]]),
          a.scenario.purchase && line(a.scenario.purchase.date + ' · ' + a.scenario.purchase.account,
            a.scenario.purchase.formsAsset ? '等额形成资产' : '一次性消费'),
          line('非必要支出压减', pct((a.scenario.cutBps ?? 0) / 10000)),
          line('投资年化假设', pct((a.scenario.annualBps ?? 0) / 10000)),
          a.scenario.pauseMonths > 0 && line('收入中断', months(a.scenario.pauseMonths)),
          a.scenario.delayDays > 0 && line('首笔月薪延后', a.scenario.delayDays + ' 天'),
          d.comparison.selected.missing.length > 0 && list(d.comparison.selected.missing),
          table(['预测月份', '个人支出', '个人结余', '期末现金', '净资产'], d.months.map(m =>
            [m.month, money(m.expenseCents), money(m.surplusCents), money(m.cashCents), money(m.netWorthCents)])),
          d.months.some(m => m.commitments?.length) && detail('冻结的逐项收付计划', table(['日期', '项目', '账户', '计划收付'],
            d.months.flatMap(m => (m.commitments ?? []).map(e => [e.date, e.name + (e.formsAsset ? ' · 形成资产' : e.repaysPrincipal ? ' · 偿还本金' : ''), e.account ?? '未指定',
              signed(e.direction === 'income' ? e.amountCents : -e.amountCents)]))))),
        detail('逐月偏差与校准', d.review.map(r => r.actual ? h('div', { class: 'ft-goal' },
          heading(r.month + (r.status === 'balances' ? ' · 仅余额可比' : r.provisional ? ' · 暂计' : ' · 已覆盖')),
          table(['项目', '实际', '偏差'], [['支出', 'expense'], ['结余', 'surplus'], ['期末现金', 'cash'], ['净资产', 'netWorth']].map(([label, field]) =>
            [label, money(r.actual[field + 'Cents']), signed(r[field + 'DeltaCents'])])),
          r.status !== 'balances' && line('已匹配的固定及一次性偏差', signed(r.fixedDeltaCents)),
          r.status !== 'balances' && line('日常及未匹配偏差', signed(r.variableDeltaCents)),
          r.compared?.length > 0 && table(['已匹配项目', '当时预测', '实际发生', '偏差'], r.compared.map(c => [
            c.name + ' · #' + c.rowId, money(c.predictedCents), money(c.actualCents), signed(c.deltaCents)])),
          list(r.findings), hint(r.suggestion),
          desktop && r.calibration && action('一键带入新情景', 'calibrate', d.id + '/' + r.month)) :
          hint(r.month + (r.status === 'missing' ? ' · 缺资料' : ' · 等待实际数据')))),
        detail('个人复盘笔记 · ' + d.notes.length, d.notes.map(n => hint(n.createdAt.slice(0, 10) + ' · ' + n.note)),
          desktop && form('note', hidden('id', d.id), input('新增笔记', 'note', '', { required: true, maxlength: 1500 }), submit('追加复盘笔记'))));
    }));
}

function clockView(report) {
  const hours = report.clock.length === 24;
  const labels = hours ? report.clock.map((_, i) => i + ' 时') : ['早 05–11', '午 11–17', '晚 17–22', '深夜 22–05'];
  const top = Math.max(1, ...report.clock);
  return pane(heading('消费生物钟', strong(pct(report.timedRate), 'ft-blue')),
    hint('含真实付款时刻的样本占比 · ' + report.timedCount + ' / ' + report.purchaseCount + ' 笔。剔除缺时刻和零点占位。'),
    report.timedCount ? h('div', { class: 'ft-clock' }, report.clock.map((n, i) => h('div', {},
      row(h('span', {}, labels[i]), strong(n + ' 笔')), meter(n / top, labels[i] + ' · ' + n + ' 笔', 'ft-blue')))) : hint('没有可用的真实付款时刻。'),
    hint(hours ? '按 24 小时展示，条长相对于最高频的小时。' : '有效样本少于 24 笔，改按四时段展示。'));
}
function ratingView(report) {
  return pane(heading('消费满意度', strong(report.ratedCount + ' 笔已标记')),
    hint('只统计主动打标的原始消费，金额按付款额。未标记 ' + (report.purchaseCount - report.ratedCount) + ' 笔。'),
    report.satisfaction.filter(r => r.count > 0).map(r => detail(ratingText[r.key] + ' · ' + r.count + ' 笔 · ' + money(r.amountCents),
      table(['日期与流水', '分类', '付款', '动机'], r.rows.map(x => [x.date + ' #' + x.id, x.category, money(x.amountCents), x.motive || '未记录'])))));
}
function scopeView(report, state) {
  const names = entries => entries.length ? entries.join('、') : '无';
  return pane(heading(report.months[0].month + ' 至 ' + report.months.at(-1).month), h('div', { class: 'ft-tabs' },
    [6, 12].map(n => action(n === 6 ? '半年' : '年度', 'duration', n, { 'aria-pressed': String(state.duration === n) }))),
    hint('有效月份 ' + names(report.observed)), hint('其中完整覆盖 ' + names(report.complete)),
    hint('缺失月份 ' + names(report.missing), report.missing.length ? 'ft-warn' : ''));
}

// Put each point at its actual calendar offset. Lines require two adjacent
// complete observations. Tentative data stays visible as a hollow marker.
function trendLine(label, rows, format) {
  const valid = rows.filter(r => Number.isFinite(r.value));
  if (!valid.length) return hint(label + '暂时没有可比较的数据。');
  const min = Math.min(0, ...valid.map(r => r.value));
  const max = Math.max(min + 1, 0, ...valid.map(r => r.value));
  const x = i => 12 + 576 * i / (rows.length - 1);
  const y = n => 134 - (n - min) / (max - min) * 122;
  const summary = valid.map(r => r.month + ' ' + format(r.value) + (r.partial ? '（暂计）' : '')).join('，');
  return h('figure', { class: 'ft-trend' },
    h('figcaption', {}, strong(label, 'ft-blue'), h('span', {}, '最高 ' + format(Math.max(...valid.map(r => r.value))))),
    h('svg', { class: 'ft-trend-plot', viewBox: '0 0 600 146', role: 'img', 'aria-label': label + '，' + summary },
      h('line', { class: 'ft-axis', x1: 4, x2: 596, y1: y(0), y2: y(0) }),
      rows.map((r, i) => {
        if (!Number.isFinite(r.value)) return null;
        const prior = rows[i - 1];
        const join = !r.partial && Number.isFinite(prior?.value) && !prior.partial;
        return [
          join && h('line', { class: 'ft-trend-link', x1: x(i - 1), y1: y(prior.value), x2: x(i), y2: y(r.value) }),
          h('circle', { class: r.partial ? 'ft-trend-open' : 'ft-trend-dot', cx: x(i), cy: y(r.value), r: 5,
            'data-observed-month': r.month }, h('title', {}, r.month + ' · ' + format(r.value))),
        ];
      })),
    h('div', { class: 'ft-ticks' }, rows.map(r => h('span', {}, Number(r.month.slice(-2)) + '月'))),
    hint('实点为完整记录，空心点为暂计。无资料的月份不连线。'));
}

export function insightsView(bundle, month, state, desktop) {
  const report = reviewPeriod(bundle.history, month, state.duration, bundle.decisions);
  const categories = new Map(report.months.flatMap(p => (p.categories ?? []).map(r => [r.category, r.group])));
  const groups = [...new Set([...categories.values(), ...bundle.groups.map(g => g.group)])];
  const group = groups.includes(state.trendGroup) ? state.trendGroup : groups[0];
  const byShare = state.trendMetric === 'share';
  const points = report.months.map(p => {
    const item = p.structure?.find(s => s.group === group);
    const observedZero = !item && p.status === 'complete';
    const value = byShare ? item?.share ?? (observedZero && p.expenseCents > 0 ? 0 : null) :
      item?.amountCents ?? (observedZero ? 0 : null);
    return { month: p.month, value, partial: p.status === 'partial' };
  });
  return stack(scopeView(report, state), pane(heading('长期投入结构'), hint('按个人净负担汇总，分组仅用于观察。空白月份不补零，暂计月份单列。'),
    group && fields(select('观察分组', 'trendGroup', groups.map(g => [g, g]), group, { 'data-trend-group': true }),
      h('div', { class: 'ft-tabs' }, action('金额趋势', 'trend', 'amount', { 'aria-pressed': String(!byShare) }),
        action('占比趋势', 'trend', 'share', { 'aria-pressed': String(byShare) }))),
    group && trendLine(group + (byShare ? ' · 占比' : ' · 金额'), points, byShare ? pct : money),
    detail('逐月查看各组金额与占比', report.months.map(p => p.status === 'missing' ? hint(p.month + ' · 缺资料', 'ft-break') :
      h('section', { class: 'ft-structure' }, row(strong(p.month + (p.status === 'partial' ? ' · 暂计' : '')), strong(money(p.expenseCents))),
        p.structure.map(g => h('div', {}, line(g.group, money(g.amountCents) + ' · ' + pct(g.share)),
          meter(g.share, g.group, 'ft-blue')))))),
    desktop && categories.size > 0 ? detail('自定义分类和分组', hint('可改为自命名分组，留空恢复默认。'),
      form('groups', fields([...categories].map(([category, group], index) =>
        input(category, 'category' + index, group, { 'data-group-category': category, maxlength: 60, list: 'ft-group-options' }))),
        h('datalist', { id: 'ft-group-options' }, [...new Set([...groups, '生活保障', '即时享受', '能力成长'])].map(value => h('option', { value }))),
        submit('保存投入分组'))) : !desktop && hint('自定义分组由电脑端设置。')),
    clockView(report), ratingView(report));
}

export function periodReviewView(bundle, month, state) {
  const r = reviewPeriod(bundle.history, month, state.duration, bundle.decisions);
  const valid = r.months.filter(p => p.status !== 'missing');
  return stack(scopeView(r, state), pane(heading('个人财务回顾', strong(state.duration === 6 ? '半年' : '年度', 'ft-blue')),
    line('已记录月份累计个人结余', money(r.surplusCents), r.surplusCents < 0 ? 'ft-loss' : 'ft-good'),
    hint('累计含暂计月份，缺月不参与。净资产只列有余额依据的月份，沿用估值请在资产页核对。'),
    trendLine('净资产演变', r.months.map(p => ({ month: p.month, value: p.completeBalances ? p.netWorthCents : null, partial: !p.ended })), money),
    table(['月份', '个人支出', '结余', '净资产'], r.months.map(p => p.status === 'missing' ?
      [p.month, '缺资料', '—', p.completeBalances ? money(p.netWorthCents) : '—'] : [p.month + (p.status === 'partial' ? ' · 暂计' : ''), money(p.expenseCents), money(p.surplusCents),
        p.completeBalances ? money(p.netWorthCents) : '待核实']))),
    pane(heading('商户与重大事件'),
      r.merchants.length ? table(['TOP 商户', '消费笔数', '净负担'], r.merchants.map(m => [m.name, m.count, money(m.amountCents)])) : hint('暂无可归并商户。'),
      r.events.length ? r.events.map(e => line(e.date + ' · ' + e.title, money(e.amountCents))) : hint('未记录重大财务事件。')),
    pane(heading('行为变化'), r.changes.length ? r.changes.map(c => line(c.start + ' → ' + c.end,
      (c.countChange > 0 ? '+' : '') + c.countChange + ' 笔 · ' + signed(c.expenseChangeCents) +
        (c.nightShareChange == null ? '' : ' · 深夜占比 ' + (c.nightShareChange > 0 ? '+' : '') +
          (c.nightShareChange * 100).toFixed(1) + ' 个百分点'))) :
      hint('没有相邻且覆盖完整的月份，暂不判断习惯变化。'),
      hint('共 ' + r.purchaseCount + ' 笔消费，有效时刻 ' + pct(r.timedRate) + '，显式评价 ' + r.ratedCount + ' 笔。'),
      hint('深夜占比只比较相邻且各有至少 7 笔真实时刻的完整月份，分母为有时刻的消费笔数。')),
    pane(heading('目标兑现与决策复盘'),
      r.milestones.length ? r.milestones.map(g => line(g.name, g.achieved == null ? '资料不足' : g.achieved ?
        '已达成 · 首次观察 ' + g.firstObserved : money(g.actualCents) + ' / ' + money(g.targetCents))) : hint('这段时间没有可核实的目标进度。'),
      r.decisions.length ? r.decisions.map(d => line(d.month + ' · ' + d.title, d.status === 'balances' ?
        balanceSummary(d) + ' · 仅余额可比' : '支出偏差 ' + signed(d.expenseDeltaCents) + (d.provisional ? ' · 暂计' : ''))) :
        hint('没有可与实际月份对照的决策档案。')),
    valid.length > 0 && ratingView(r));
}
