// Pure calendar arithmetic. Inputs are immutable, money is signed integer cents,
// rates are integer basis points. There is no clock, network or persistence here.
const DAY = 86_400_000;
const intervals = { monthly: 1, quarterly: 3, yearly: 12 };
const iso = time => new Date(time).toISOString().slice(0, 10);
const invalid = message => { throw Object.assign(new RangeError(message), { status: 400 }); };
const checked = n => Number.isSafeInteger(n) ? n : invalid('金额超出可精确计算的整数分范围。');
const total = (rows, getter) => rows.reduce((sum, row) => checked(sum + getter(row)), 0);
const integer = (n, min, max, label) => Number.isSafeInteger(n) && n >= min && n <= max ? n : invalid(label + '无效。');
const positive = (n, label) => integer(n, 0, Number.MAX_SAFE_INTEGER, label);
export const dayShift = (date, days) => iso(Date.parse(date) + days * DAY);
export const validDay = date => typeof date === 'string' && /^(?!0000)\d{4}-\d\d-\d\d$/u.test(date) &&
  Number.isFinite(Date.parse(date)) && iso(Date.parse(date)) === date;
export const monthShift = (month, by) => {
  const date = new Date(month + '-01T00:00:00Z');
  date.setUTCMonth(date.getUTCMonth() + by);
  return date.toISOString().slice(0, 7);
};
const monthIndex = month => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7));
export const endOfMonth = month => dayShift(monthShift(month, 1) + '-01', -1);
const boundedDate = (month, day, last) => month + '-' +
  String(Math.min(integer(day, 1, 31, '发生日'), last)).padStart(2, '0');
export const dateInMonth = (month, day) => boundedDate(month, day, Number(endOfMonth(month).slice(-2)));
const shiftDate = (date, by) => dateInMonth(monthShift(date.slice(0, 7), by), Number(date.slice(-2)));
const earlier = (a, b) => a < b ? a : b;

// Round money once, ties away from zero. Products never pass through binary fractions.
export function scaledCents(value, numerator, denominator) {
  const product = BigInt(checked(value)) * BigInt(checked(numerator));
  const divisor = BigInt(integer(denominator, 1, Number.MAX_SAFE_INTEGER, '分母'));
  return checked(Number((product + (product < 0n ? -1n : 1n) * (divisor / 2n)) / divisor));
}

export function cashInMonth(month, items) {
  const rows = [];
  for (const item of items) {
    const row = item.versions?.findLast(v => v.effectiveMonth <= month) ?? item;
    if (row.active === false || row.active === 0) continue;
    if (row.kind === 'one_time') {
      if ((row.targetMonth ?? row.dueDate?.slice(0, 7)) !== month) continue;
    } else {
      const distance = monthIndex(month) - monthIndex(row.startMonth);
      if (distance < 0 || (row.endMonth && month > row.endMonth) || distance % intervals[row.frequency] !== 0) continue;
    }
    rows.push(row);
  }
  return rows;
}

export function occurrences(month, items, settlements = []) {
  const matched = new Map(settlements.filter(row => row.month === month).map(row => [row.itemId, row]));
  const last = Number(endOfMonth(month).slice(-2));
  return cashInMonth(month, items).map(row => {
    const { id, name, direction, amountCents, account, kind, frequency, essential, adjustable, formsAsset } = row;
    const date = kind === 'one_time' ? row.dueDate : row.dueDay ? boundedDate(month, row.dueDay, last) : null;
    if (kind === 'one_time' && date && (!validDay(date) || !date.startsWith(month))) invalid('收付款日期与计划月份不符。');
    positive(amountCents, '计划金额');
    const settlement = matched.get(id) ?? null;
    return { itemId: id, name, direction, amountCents, account: account || null, kind, frequency, month,
      date: date || null, dueDay: row.dueDay ?? null, essential: Boolean(essential || row.repaysPrincipal), repaysPrincipal: Boolean(row.repaysPrincipal),
      adjustable: Boolean(adjustable && !essential && !formsAsset && !row.repaysPrincipal &&
        !row.subscription && kind === 'recurring' && direction === 'expense'),
      formsAsset: Boolean(formsAsset), subscription: Boolean(row.subscription), fulfilled: Boolean(settlement), settlement };
  });
}

export function budgetBurn({ month, through, coverage, limitCents, actualCents, variableCents, remainingCents }) {
  const days = Number(endOfMonth(month).slice(-2));
  const elapsed = through?.startsWith(month + '-') ? Number(through.slice(-2)) : 0;
  const dates = coverage?.coveredDates && new Set(coverage.coveredDates);
  const continuous = Boolean(elapsed && coverage?.coveredThrough >= through &&
    (!dates || Array.from({ length: elapsed }, (_, i) => dateInMonth(month, i + 1)).every(d => dates.has(d))));
  const reason = actualCents == null || !elapsed ? '尚无可比的实际收支' :
    elapsed < 7 ? '连续覆盖不足 7 天，暂停变动外推' :
    !continuous ? '账单覆盖断档或账户范围不完整，暂停变动外推' : null;
  const remainingVariableCents = reason ? null : scaledCents(Math.max(0, checked(variableCents)), days - elapsed, elapsed);
  const projectedCents = reason ? null : checked(actualCents + remainingCents + remainingVariableCents);
  const rate = n => limitCents > 0 && n != null && n >= 0 ? n / limitCents : null;
  return { month, through, elapsed, days, timeRate: elapsed / days, actualCents, limitCents, usedRate: rate(actualCents),
    budgetState: limitCents == null ? 'unset' : limitCents === 0 ? 'zero' : 'set',
    variableCents, remainingCents, remainingVariableCents, projectedCents, projectedRate: rate(projectedCents), reason };
}

const scenarioKeys = {
  incomeCents: [0, 1_000_000_000_000], cutBps: [0, 10000], annualBps: [-10000, 10000],
  extraFixedCents: [0, 1_000_000_000_000], extraVariableCents: [0, 1_000_000_000_000],
  fixedDay: [1, 31], payDay: [1, 31], delayDays: [0, 365], pauseMonths: [0, 60],
  investmentLossBps: [0, 10000], foreignLossBps: [0, 10000], cryptoLossBps: [0, 10000],
  emergencyCents: [0, 1_000_000_000_000],
  replaceFixedId: [1, Number.MAX_SAFE_INTEGER],
};
function accountName(text) {
  if (typeof text !== 'string' || !text.trim() || text.length > 120 || /[\u0000-\u001f]/u.test(text)) invalid('请选择有效的收付款账户。');
  return text.trim();
}
export function scenarioFields(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) invalid('情景参数无效。');
  const result = {};
  for (const [field, bounds] of Object.entries(scenarioKeys)) {
    if (input[field] != null) result[field] = integer(input[field], ...bounds, '情景金额、日期或比例');
  }
  for (const key of ['account', 'incomeAccount']) if (input[key]) result[key] = accountName(input[key]);
  if (input.purchase != null) {
    const { date, amountCents, account, formsAsset = false } = input.purchase;
    if (!validDay(date) || typeof formsAsset !== 'boolean') invalid('一次性计划的日期或资产标记无效。');
    result.purchase = { date, amountCents: positive(amountCents, '一次性计划金额'), account: accountName(account), formsAsset };
  }
  return result;
}

export const cityTiers = Object.freeze({
  low: Object.freeze({ extraFixedCents: 50000, extraVariableCents: 20000 }),
  middle: Object.freeze({ extraFixedCents: 100000, extraVariableCents: 50000 }),
  high: Object.freeze({ extraFixedCents: 200000, extraVariableCents: 100000 }),
});

const editableRent = event => event.direction === 'expense' && event.frequency === 'monthly' &&
  !event.fulfilled && !event.formsAsset && !event.repaysPrincipal && !event.adjustable && !event.subscription;

export function fixedChoices(facts) {
  const choices = new Map();
  const through = dayShift(facts.asOf, 90);
  for (let month = facts.asOf.slice(0, 7); month <= through.slice(0, 7); month = monthShift(month, 1)) {
    for (const e of occurrences(month, facts.events, facts.settlements)) {
      if (editableRent(e) && e.date > facts.asOf && e.date <= through && !choices.has(e.itemId)) choices.set(e.itemId, e);
    }
  }
  return [...choices.values()];
}

export function templateScenario(key, facts) {
  const account = facts.accounts.find(row => row.access === 'instant')?.account;
  const date = dayShift(facts.asOf, 1);
  const purchase = (amountCents, formsAsset) => account ? { date, amountCents, formsAsset, account } : null;
  const templates = {
    onboarding: { delayDays: 15, purchase: purchase(200_000, true), extraFixedCents: 0 },
    relocate: { ...cityTiers.middle },
    travel: { purchase: purchase(300_000, false) },
    interruption: { pauseMonths: 3 },
  };
  if (!Object.hasOwn(templates, key)) invalid('未知的人生情景模板。');
  return { ...templates[key], ...(account && { account }) };
}

function replacePay(events, scenario, month, start, account) {
  if (scenario.incomeCents == null) return;
  const pay = events.filter(e => e.direction === 'income' && e.frequency === 'monthly');
  if (!pay.length) {
    const date = dateInMonth(month, scenario.payDay ?? 15);
    if (date >= start && scenario.incomeCents) events.push({ name: '模拟月收入', account: scenario.incomeAccount || account,
      date, month, direction: 'income', amountCents: scenario.incomeCents, frequency: 'monthly' });
    return;
  }
  // Preserve separate payroll dates. Completed paychecks are facts, never paid twice.
  const pending = pay.filter(e => !e.fulfilled && e.date >= start);
  const left = Math.max(0, scenario.incomeCents - total(pay.filter(e => e.fulfilled),
    e => e.settlement.actualCents ?? e.amountCents));
  const weight = total(pending, e => e.amountCents);
  if (!weight) return;
  // Allocate with the highest averages method. Each paycheck is monotone
  // as the solver increases monthly income, even across 3+ accounts.
  const weights = pending.map(e => BigInt(e.amountCents));
  const parts = weights.map(w => Number(w * BigInt(left) / BigInt(weight)));
  for (let extra = left - total(parts, x => x); extra > 0; extra--) {
    let winner = 0;
    for (let i = 1; i < parts.length; i++) {
      if (weights[i] * BigInt(parts[winner] + 1) > weights[winner] * BigInt(parts[i] + 1)) winner = i;
    }
    parts[winner]++;
  }
  pending.forEach((event, i) => { event.amountCents = parts[i]; });
}

function schedule(facts, scenario, start, end, account) {
  const rows = [];
  const missing = new Map();
  let delayed = false;
  let replaced = false;
  const through = dayShift(start, 89);
  const pauseUntil = shiftDate(start, scenario.pauseMonths ?? 0);
  for (let month = facts.asOf.slice(0, 7); month <= end.slice(0, 7); month = monthShift(month, 1)) {
    const last = endOfMonth(month);
    const events = occurrences(month, facts.events, facts.settlements);
    if (last >= start) replacePay(events, scenario, month, start, account);
    if (scenario.replaceFixedId) {
      const original = events.find(e => e.itemId === scenario.replaceFixedId && editableRent(e) && e.date >= start);
      if (original) {
        const date = scenario.fixedDay ? dateInMonth(month, scenario.fixedDay) : original.date;
        // No trial may rewrite a paid or overdue obligation. When the new
        // due day is already past, this month's original remains in force.
        if (date >= start) {
          original.date = date;
          original.account = scenario.account || original.account;
          original.amountCents = scenario.extraFixedCents ?? original.amountCents;
          original.replacement = true;
          if (date <= through) replaced = true;
        }
      }
    }
    for (const [field, name, adjustable] of [['extraFixedCents', '新增月固定支出', false], ['extraVariableCents', '新增月日常支出', true]]) {
      if (!scenario[field] || (field === 'extraFixedCents' && scenario.replaceFixedId)) continue;
      const date = dateInMonth(month, scenario.fixedDay ?? 1);
      if (date >= start) events.push({ name, month, direction: 'expense', frequency: 'monthly',
        amountCents: scenario[field], account: scenario.account || account, date, adjustable });
    }
    if (scenario.delayDays && !delayed) events.sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    for (const event of events) {
      if (event.fulfilled || event.date > end || (!event.amountCents && !event.replacement)) continue;
      const income = event.direction === 'income';
      if (!event.date) {
        if (last < start) continue;
        const reason = event.name + '缺少具体收付款日';
        if (!missing.has(reason)) missing.set(reason, month);
        // Show undated expenses conservatively. An undated credit cannot fund a debit.
        if (income) continue;
        event.undated = true;
        event.date = month + '-01';
      }
      if (event.date < start) {
        if (income || last < start) continue;
        event.overdueDate = event.date;
        event.date = start;
      }
      if (income && !delayed && scenario.delayDays && event.frequency === 'monthly') {
        delayed = true;
        event.originalDate = event.date;
        event.date = dayShift(event.date, scenario.delayDays);
      }
      if (event.date > end || (income && event.date < pauseUntil)) continue;
      if (!income && event.adjustable && scenario.cutBps) {
        event.amountCents = scaledCents(event.amountCents, 10000 - scenario.cutBps, 10000);
      }
      if (event.amountCents || event.replacement) rows.push(event);
    }
  }
  if (scenario.replaceFixedId && !replaced) missing.set('90 天内没有可替换的月固定扣款，请重选计划', start.slice(0, 7));
  if (scenario.purchase?.amountCents) {
    if (scenario.purchase.date < start) invalid('一次性计划须在基准日之后。');
    if (scenario.purchase.date <= end) rows.push({ ...scenario.purchase, direction: 'expense', name: '一次性重大计划', kind: 'one_time' });
  }
  rows.sort((a, b) => a.date.localeCompare(b.date) || Number(a.direction === 'income') - Number(b.direction === 'income'));
  return { rows, missing };
}

export function availableCash(accounts) {
  const immediate = accounts.filter(a => a.access === 'instant');
  if (!immediate.length || immediate.some(row => row.status !== 'verified' || row.balanceCents == null)) return null;
  return total(immediate, row => row.balanceCents);
}

function exposure(holding) {
  if (holding.assetClass === 'crypto') return 'crypto';
  if (holding.assetClass === 'foreign_currency') return 'foreign';
  return ['money_market', 'fixed_income', 'equity'].includes(holding.assetClass) ? 'investment' : null;
}

function portfolioAtStart(facts, scenario) {
  const exposures = [];
  let principal = 0;
  for (const row of facts.holdings ?? []) {
    const type = exposure(row);
    if (!type || row.includeInNetWorth === false) continue;
    const amountCents = positive(row.marketValueCents, '持仓市值');
    const lossCents = scaledCents(amountCents, scenario[type + 'LossBps'] ?? 0, 10000);
    if (type === 'investment') principal = checked(principal + amountCents - lossCents);
    exposures.push({ name: row.name, type, amountCents, lossCents });
  }
  return { exposures: exposures.sort((a, b) => b.amountCents - a.amountCents), principal,
    lossCents: total(exposures, row => row.lossCents) };
}

function requirements(facts, scenario, scheduled, through) {
  const immediate = facts.accounts.filter(row => row.access === 'instant');
  const missing = new Set(facts.missing ?? []);
  for (const [reason, month] of scheduled.missing) if (month <= through.slice(0, 7)) missing.add(reason);
  if (!immediate.length) missing.add('缺少可即时支付的账户');
  const walletLabel = name => ['支付宝', '支付宝余额', '余额宝'].includes(name) ? '支付宝' :
    ['微信', '微信支付', '微信零钱', '零钱通'].includes(name) ? '微信' : name;
  for (const row of immediate) {
    if (row.status !== 'verified' || row.balanceCents == null) missing.add(walletLabel(row.account) + '的期初余额未核实');
  }
  if (scenario.emergencyCents == null && facts.emergencyCents == null) missing.add('未设置应急金底线，请填写应急金月数和基准月支出');
  const first = scheduled.rows.filter(row => row.date <= through);
  if (!first.some(row => row.direction === 'expense' && row.essential)) missing.add('未来 90 天必要支出尚未建模');
  for (const row of first) {
    const target = facts.accounts.find(a => a.account === row.account);
    if (!row.account) missing.add(row.name + '未指定收付款账户');
    else if (!target || target.balanceCents == null || target.status !== 'verified') missing.add(walletLabel(row.account) + '的期初余额未核实');
  }
  return [...missing];
}

function debitWarnings(date, accounts, debits) {
  const warnings = [];
  const donors = accounts.filter(a => a.access === 'instant' && a.status === 'verified' && a.lowCents > 0)
    .map(a => ({ account: a.account, available: a.lowCents })).sort((a, b) => b.available - a.available);
  for (const [account, amount] of debits) {
    const row = accounts.find(a => a.account === account);
    const blocked = row && row.access !== 'instant';
    const gapCents = blocked ? amount : row?.lowCents < 0 ? -row.lowCents : 0;
    if (!gapCents) continue;
    let left = gapCents;
    const transfers = [];
    for (const donor of donors) {
      if (donor.account === account || !donor.available || !left) continue;
      const amountCents = Math.min(donor.available, left);
      transfers.push({ account: donor.account, amountCents });
      donor.available -= amountCents;
      left -= amountCents;
    }
    warnings.push({ date, account, gapCents, blocked: Boolean(blocked), transfers, uncoveredCents: left });
  }
  return warnings;
}

function newPeriod(month) {
  return { month, incomeCents: 0, outflowCents: 0, liquidIncomeCents: 0, liquidOutflowCents: 0, expenseCents: 0, investmentGainCents: 0,
    variableCents: 0, fixedCents: 0, oneTimeCents: 0, addedAssetCents: 0, principalPaidCents: 0, lowCents: null };
}

// The first 90 days and the following month ends share a single running
// balance. After day 90 only event dates and month closes need evaluation.
export function projectFuture(facts, adjustments = {}, months = 12, { includeCommitments = false } = {}) {
  if (!validDay(facts.asOf) || facts.asOf >= '9994-01-01') invalid('基准日无效。');
  integer(months, 1, 60, '推演月数');
  const scenario = scenarioFields(adjustments);
  const start = dayShift(facts.asOf, 1);
  const through = dayShift(facts.asOf, 90);
  const lastMonth = monthShift(start.slice(0, 7), months - 1);
  const end = lastMonth >= through.slice(0, 7) ? endOfMonth(lastMonth) : through;
  const accounts = facts.accounts.map(({ account, access, balanceCents, status }) =>
    ({ account, access, status, balanceCents: balanceCents == null ? null : checked(balanceCents) }));
  const byAccount = new Map(accounts.map(row => [row.account, row]));
  if (byAccount.size !== accounts.length) invalid('账户不能重复。');
  const instant = accounts.filter(row => row.access === 'instant');
  const scheduled = schedule(facts, scenario, start, end, instant[0]?.account);
  const missing = requirements(facts, scenario, scheduled, through);
  const reliable = !missing.length;
  const horizonMissing = [...new Set([...missing, ...requirements(facts, scenario, scheduled, end)])];
  const openingCents = total(instant, row => row.balanceCents ?? 0);
  const emergencyCents = positive(scenario.emergencyCents ?? facts.emergencyCents ?? 0, '应急金底线');
  const reservedCents = total((facts.goals ?? []).filter(g => g.kind === 'reserved_pool'), g => positive(g.allocatedCents, '专款预留'));
  const reserveCents = checked(emergencyCents + reservedCents);
  const { lossCents, exposures, principal } = portfolioAtStart(facts, scenario);
  let investmentCents = principal;
  let cashCents = openingCents;
  let netWorthCents = facts.netWorthCents == null ? null : checked(facts.netWorthCents - lossCents);
  let yearSurplusCents = facts.yearSurplusCents ?? null;
  const days = [];
  const monthly = [];
  const calendar = new Map();
  for (const event of scheduled.rows) {
    if (!calendar.has(event.date)) calendar.set(event.date, []);
    calendar.get(event.date).push(event);
  }
  const dates = new Set(Array.from({ length: 90 }, (_, i) => dayShift(start, i)));
  const closingDates = new Set();
  for (const date of calendar.keys()) dates.add(date);
  for (let month = start.slice(0, 7); month <= end.slice(0, 7); month = monthShift(month, 1)) {
    const last = endOfMonth(month);
    if (last <= end) {
      dates.add(last);
      closingDates.add(last);
    }
  }
  let period;
  let previousYear = facts.asOf.slice(0, 4);
  for (const date of [...dates].sort()) {
    const month = date.slice(0, 7);
    if (period?.month !== month) period = { ...newPeriod(month), openingCents: cashCents };
    if (date.slice(0, 4) !== previousYear) yearSurplusCents = 0;
    previousYear = date.slice(0, 4);
    const events = calendar.get(date) ?? [];
    const debits = new Map();
    const initialCents = cashCents;
    let lowCents = cashCents;
    let incomeCents = 0;
    let outflowCents = 0;
    let liquidIncomeCents = 0;
    let liquidOutflowCents = 0;
    for (const row of accounts) row.lowCents = row.balanceCents;
    for (const event of events) {
      if (includeCommitments) {
        const { itemId, name, account, amountCents, direction, adjustable, formsAsset, kind } = event;
        (period.commitments ??= []).push({ itemId: itemId ?? null, name, date, account: account ?? null, amountCents,
          direction, adjustable: Boolean(adjustable), formsAsset: Boolean(formsAsset), repaysPrincipal: Boolean(event.repaysPrincipal), kind: kind ?? 'recurring' });
      }
      const income = event.direction === 'income';
      const signed = income ? event.amountCents : -event.amountCents;
      const account = byAccount.get(event.account);
      if (account?.balanceCents != null) {
        account.balanceCents = checked(account.balanceCents + signed);
        account.lowCents = Math.min(account.lowCents, account.balanceCents);
      }
      // An unspecified debit is a known commitment, an unspecified credit
      // never improves capacity. Both block a reliable spending allowance.
      if (account?.access === 'instant' || (!account && !income)) {
        cashCents = checked(cashCents + signed);
        if (income) liquidIncomeCents = checked(liquidIncomeCents + signed);
        else liquidOutflowCents = checked(liquidOutflowCents - signed);
      }
      lowCents = Math.min(lowCents, cashCents);
      if (income) {
        incomeCents = checked(incomeCents + signed);
        period.incomeCents = checked(period.incomeCents + signed);
      } else {
        if (account) debits.set(account.account, checked((debits.get(account.account) ?? 0) - signed));
        outflowCents = checked(outflowCents - signed);
        period.outflowCents = checked(period.outflowCents - signed);
        if (event.formsAsset) period.addedAssetCents = checked(period.addedAssetCents - signed);
        else if (event.repaysPrincipal) period.principalPaidCents = checked(period.principalPaidCents - signed);
        else {
          period.expenseCents = checked(period.expenseCents - signed);
          const field = event.kind === 'one_time' ? 'oneTimeCents' : event.adjustable ? 'variableCents' : 'fixedCents';
          period[field] = checked(period[field] - signed);
        }
      }
      if (!event.formsAsset && !event.repaysPrincipal) {
        if (netWorthCents != null) netWorthCents = checked(netWorthCents + signed);
        if (yearSurplusCents != null) yearSurplusCents = checked(yearSurplusCents + signed);
      }
    }
    period.lowCents = Math.min(period.lowCents ?? lowCents, lowCents);
    period.liquidIncomeCents = checked(period.liquidIncomeCents + liquidIncomeCents);
    period.liquidOutflowCents = checked(period.liquidOutflowCents + liquidOutflowCents);
    const closing = closingDates.has(date);
    if (closing && scenario.annualBps) {
      // A partial first month earns only its remaining calendar-day fraction.
      const length = Number(date.slice(-2));
      const heldDays = month === start.slice(0, 7) ? length - Number(start.slice(-2)) + 1 : length;
      const gain = scaledCents(investmentCents, scenario.annualBps * heldDays, 120000 * length);
      period.investmentGainCents = gain;
      investmentCents = checked(investmentCents + gain);
      if (netWorthCents != null) netWorthCents = checked(netWorthCents + gain);
    }
    const balances = { date, cashCents, netWorthCents, investmentCents, yearSurplusCents };
    const warnings = debitWarnings(date, accounts, debits);
    const accountGapCents = total(warnings, w => w.gapCents);
    const paymentGapCents = Math.max(0, -lowCents, accountGapCents);
    if (paymentGapCents && !period.firstDefault) period.firstDefault = { date, gapCents: paymentGapCents };
    if (lowCents < reserveCents && !period.firstReserveDate) period.firstReserveDate = date;
    if (reservedCents && lowCents < reservedCents && !period.firstPoolDate) period.firstPoolDate = date;
    if (date <= through) days.push({ ...balances, initialCents, lowCents, incomeCents, outflowCents, liquidIncomeCents, liquidOutflowCents, events,
      accounts: accounts.map(a => ({ ...a })), warnings, reserveCents, paymentGapCents,
      totalGapCents: Math.max(0, -lowCents), reserveGapCents: Math.max(0, checked(reserveCents - lowCents)) });
    if (closing) monthly.push({ ...period, ...balances, surplusCents: checked(period.incomeCents - period.expenseCents) });
  }
  const lowest = days.reduce((a, b) => b.lowCents < a.lowCents ? b : a);
  const risk = days.find(d => d.paymentGapCents || d.reserveGapCents);
  const firstDefault = days.find(d => d.paymentGapCents);
  const firstReserve = days.find(d => d.reserveGapCents);
  const firstPool = days.find(d => reservedCents > 0 && d.lowCents < reservedCents);
  const maxGap = days.reduce((a, b) => b.paymentGapCents > a.paymentGapCents ? b : a);
  const point = (d, gap) => d ? { date: d.date, gapCents: d[gap] } : null;
  return { asOf: facts.asOf, start, through, openingCents, openingVerified: availableCash(facts.accounts) != null,
    emergencyCents, emergencyKnown: scenario.emergencyCents != null || facts.emergencyCents != null, reservedCents, reserveCents,
    reliable, missing, horizonMissing, scenario, days, monthly, lowestCents: lowest.lowCents, lowestDate: lowest.date,
    firstRiskDate: risk?.date ?? null, firstDefault: point(firstDefault, 'paymentGapCents'),
    maximumDefault: maxGap.paymentGapCents ? point(maxGap, 'paymentGapCents') : null,
    firstReserve: point(firstReserve, 'reserveGapCents'), firstPoolDate: firstPool?.date ?? null,
    reserveGapCents: lowest.reserveGapCents,
    safeCents: !reliable ? null : firstDefault ? 0 : Math.max(0, lowest.lowCents - reserveCents),
    lossCents, exposures, shockedNetWorthCents: facts.netWorthCents == null ? null : facts.netWorthCents - lossCents };
}

// Compatibility view for the 12-month financial plan. A receipt in a frozen
// account changes wealth, but must not appear as a receipt of usable money.
export function forecastFromPath(path) {
  const valid = !path.horizonMissing.length;
  const lowest = path.monthly.reduce((a, b) => b.lowCents < a.lowCents ? b : a);
  const first = path.monthly.find(p => p.firstDefault)?.firstDefault;
  const expensesModeled = path.monthly.some(p => p.outflowCents > 0);
  return { basis: 'daily', baseMonth: path.asOf.slice(0, 7), asOf: path.asOf,
    startingLiquidCents: path.openingVerified ? path.openingCents : null,
    startingBalanceStatus: path.openingVerified ? 'verified' : 'unverified',
    emergencyTargetCents: path.emergencyKnown ? path.reserveCents : null, expensesModeled, pending: !valid,
    notice: !expensesModeled ? '未来支出尚未建模' : valid ? null : path.horizonMissing.join('、'),
    lowestLiquidMonth: valid ? lowest.month : null, lowestLiquidCents: valid ? lowest.lowCents : null,
    firstShortfallMonth: valid && first ? first.date.slice(0, 7) : null, firstShortfallDate: valid && first ? first.date : null,
    freelyAvailableCents: path.safeCents,
    months: path.monthly.map(p => ({ month: p.month, inflowCents: p.liquidIncomeCents, outflowCents: p.liquidOutflowCents,
      netCents: checked(p.liquidIncomeCents - p.liquidOutflowCents), endingLiquidCents: valid ? p.cashCents : null,
      emergencyDeltaCents: valid ? checked(p.cashCents - path.reserveCents) : null,
      hasShortfall: valid ? Boolean(p.firstDefault) : null, belowEmergency: valid ? p.lowCents < path.reserveCents : null })) };
}

function goalAmount(goal, facts, path, point) {
  if (goal.kind === 'milestone') {
    if (goal.metric === 'surplus') {
      // A dated annual goal belongs to the target year, even when last
      // year's closing surplus already exceeded the new target.
      if (goal.targetDate && point.date.slice(0, 4) < goal.targetDate.slice(0, 4)) return 0;
      return point.yearSurplusCents;
    }
    return facts.netWorthReliable === false ? null : point.netWorthCents;
  }
  // A possible future allocation, not an actual reservation. Only new cash
  // above both the opening balance and the floor can fill unallocated goals.
  const available = Math.max(0, point.cashCents - Math.max(path.openingCents, path.reserveCents));
  let ahead = 0;
  for (const other of facts.goals ?? []) {
    if (other.id === goal.id) break;
    if (other.kind === 'reserved_pool') ahead = checked(ahead + Math.max(0, other.targetCents - other.allocatedCents));
  }
  return checked(goal.allocatedCents + Math.max(0, available - ahead));
}

export function goalProgress(goal, facts, path) {
  const opening = { date: path.asOf, cashCents: path.openingCents, netWorthCents: path.shockedNetWorthCents, yearSurplusCents: facts.yearSurplusCents };
  const actualCents = goalAmount(goal, facts, path, opening) ?? null;
  if (actualCents != null && actualCents >= goal.targetCents) return { actualCents, date: path.asOf, month: path.asOf.slice(0, 7), status: 'achieved' };
  if (!path.reliable || actualCents == null) return { actualCents, status: 'unknown' };
  const achieved = point => (!goal.targetDate || point.date <= goal.targetDate) &&
    goalAmount(goal, facts, path, point) >= goal.targetCents;
  const day = path.days.find(achieved);
  if (path.firstDefault && (!day || day.date >= path.firstDefault.date)) return { actualCents, status: 'unknown' };
  if (day) return { actualCents, date: day.date, month: day.date.slice(0, 7), status: 'daily' };
  if (path.horizonMissing.length) return { actualCents, status: 'unknown' };
  const close = path.monthly.find(p => p.date > path.through && achieved(p));
  if (path.monthly.some(p => p.firstDefault && (!close || p.date <= close.date))) return { actualCents, status: 'unknown' };
  return close ? { actualCents, month: close.month, status: 'monthly' } : { actualCents, status: 'unreached' };
}

export function compareGoals(facts, baseline, scenario) {
  return (facts.goals ?? []).map(goal => {
    const before = goalProgress(goal, facts, baseline);
    const after = goalProgress(goal, facts, scenario);
    const daysEarlier = before.date && after.date ? (Date.parse(before.date) - Date.parse(after.date)) / DAY : null;
    const monthsEarlier = daysEarlier == null && before.month && after.month ? monthIndex(before.month) - monthIndex(after.month) : null;
    return { ...goal, before, after, daysEarlier, monthsEarlier };
  });
}

// Every candidate re-enters the exact path. Feasibility is monotone in a
// fixed debit, a postponed purchase, or one monthly income assumption.
export function reverseSolve(facts, request, current = {}) {
  const base = scenarioFields(current);
  const { kind, account, targetDate, targetCents, metric = 'cash' } = request;
  if (request.emergencyCents != null) base.emergencyCents = positive(request.emergencyCents, '保留金额');
  if (request.emergencyMonths != null) {
    if (!(facts.emergencyBaseCents > 0)) invalid('请先设置每月应急支出基准。');
    base.emergencyCents = checked(facts.emergencyBaseCents * integer(request.emergencyMonths, 0, 120, '安全月数'));
  }
  if (kind === 'rent' || kind === 'purchase') {
    if (!facts.accounts.some(a => a.account === account && a.access === 'instant')) invalid('请选择可即时支付的账户。');
  }
  if (kind === 'rent') {
    base.account = account;
    if (request.replaceFixedId != null) {
      if (!fixedChoices(facts).some(e => e.itemId === request.replaceFixedId)) invalid('请选择待发生的月固定支出。');
      base.replaceFixedId = request.replaceFixedId;
    } else if (Object.hasOwn(request, 'replaceFixedId')) delete base.replaceFixedId;
    base.fixedDay = integer(request.day ?? 1, 1, 31, '扣款日');
    base.extraFixedCents = 0;
  } else if (kind === 'purchase') {
    delete base.purchase;
    integer(request.amountCents, 1, Number.MAX_SAFE_INTEGER, '购买金额');
  } else if (kind === 'income') {
    positive(targetCents, '目标金额');
    if (!validDay(targetDate) || targetDate <= facts.asOf || targetDate > dayShift(facts.asOf, 90)) invalid('请选择未来 90 天内的目标日。');
    if (!['cash', 'netWorth', 'surplus'].includes(metric)) invalid('目标类型无效。');
    if (account) base.incomeAccount = account;
    if (request.day != null) base.payDay = integer(request.day, 1, 31, '发薪日');
  } else invalid('未知的求解类型。');
  const simulate = scenario => projectFuture(facts, scenario, 3);
  const reference = simulate(base);
  if (!reference.reliable) return { kind, status: 'unknown', reasons: reference.missing };
  const unsettled = { kind, status: 'infeasible', reasons: ['推演期内没有同时满足支付与安全底线的方案'] };
  const passes = p => p.reliable && !p.firstDefault && !p.firstReserve;
  const solved = (path, value) => ({ kind, status: 'solved', scenario: path.scenario, value,
    lowestCents: path.lowestCents, reserveCents: path.reserveCents, date: kind === 'purchase' ? value : path.lowestDate });
  if (kind === 'purchase') {
    const attempt = days => simulate({ ...base, purchase: { amountCents: request.amountCents, account,
      formsAsset: request.formsAsset ?? false, date: dayShift(facts.asOf, days) } });
    if (!passes(attempt(90))) return unsettled;
    let lo = 1, hi = 90;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (passes(attempt(mid))) hi = mid;
      else lo = mid + 1;
    }
    return solved(attempt(lo), dayShift(facts.asOf, lo));
  }
  const cap = 1_000_000_000_000;
  if (kind === 'rent') {
    if (!passes(reference)) return unsettled;
    const attempt = n => simulate({ ...base, extraFixedCents: n });
    let lo = 0, hi = Math.min(cap, Math.max(...reference.days.map(d => d.cashCents)));
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (passes(attempt(mid))) lo = mid;
      else hi = mid - 1;
    }
    if (lo === cap) return { kind, status: 'unknown', reasons: ['可承担金额超出求解上限'] };
    return solved(attempt(lo), lo);
  }
  const field = { cash: 'cashCents', netWorth: 'netWorthCents', surplus: 'yearSurplusCents' }[metric];
  const amountAtTarget = path => path.days.find(row => row.date === targetDate)[field];
  if (amountAtTarget(reference) == null || (metric === 'netWorth' && facts.netWorthReliable === false)) {
    return { kind, status: 'unknown', reasons: ['缺少可比的目标基准'] };
  }
  const attempt = n => simulate({ ...base, incomeCents: n });
  const meets = path => passes(path) && amountAtTarget(path) >= targetCents;
  let lo = 0, hi = Math.min(cap, Math.max(1, targetCents, reference.reserveCents));
  while (hi < cap && !meets(attempt(hi))) hi = Math.min(hi * 2, cap);
  if (!meets(attempt(hi))) return unsettled;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (meets(attempt(mid))) hi = mid;
    else lo = mid + 1;
  }
  return solved(attempt(lo), lo);
}

export function stressTest(facts, shocks, current = {}) {
  const scenario = { ...scenarioFields(current), ...scenarioFields(shocks) };
  const path = projectFuture(facts, scenario, Math.min(60, Math.max(4, (scenario.pauseMonths ?? 0) + 1)));
  const firstDefault = path.monthly.find(p => p.firstDefault)?.firstDefault ?? null;
  const through = path.monthly.at(-1).date;
  const reliable = !path.horizonMissing.length;
  const lastSafe = firstDefault ? dayShift(firstDefault.date, -1) : through;
  return { path, through, reliable, survivalDays: reliable ? (Date.parse(lastSafe) - Date.parse(path.asOf)) / DAY : null,
    atLeast: reliable && !firstDefault, firstReserveDate: path.monthly.find(p => p.firstReserveDate)?.firstReserveDate ?? null,
    firstPoolDate: path.monthly.find(p => p.firstPoolDate)?.firstPoolDate ?? null,
    firstDefault, lossCents: path.lossCents, worthKnown: facts.netWorthCents != null && facts.netWorthReliable !== false,
    drawdownRate: facts.netWorthCents > 0 && facts.netWorthReliable !== false ? path.lossCents / facts.netWorthCents : null,
    exposures: path.exposures.map(row => ({ ...row, share: facts.netWorthCents > 0 && facts.netWorthReliable !== false ? row.amountCents / facts.netWorthCents : null })) };
}

export function reviewPeriod(history, throughMonth, count, decisions = []) {
  if (![6, 12].includes(count)) invalid('请选择半年或年度。');
  const indexed = new Map(history.map(point => [point.month, point]));
  const months = Array.from({ length: count }, (_, i) => {
    const month = monthShift(throughMonth, i - count + 1);
    return indexed.get(month) ?? { month, status: 'missing' };
  });
  const observed = months.filter(p => p.status !== 'missing');
  const complete = observed.filter(p => p.status === 'complete');
  const missing = months.filter(p => p.status === 'missing').map(p => p.month);
  const purchaseCount = total(observed, p => p.purchaseCount);
  const hours = Array.from({ length: 24 }, (_, i) => total(observed, p => p.hours[i]));
  const timedCount = total(hours, n => n);
  const bands = [0, 0, 0, 0];
  hours.forEach((count, h) => { bands[h < 5 || h >= 22 ? 3 : h < 11 ? 0 : h < 17 ? 1 : 2] += count; });
  const ratings = observed.flatMap(p => p.ratings);
  const satisfaction = ['great_value', 'satisfied', 'neutral', 'regret'].map(key => {
    const rows = ratings.filter(r => r.satisfaction === key);
    return { key, count: rows.length, amountCents: total(rows, r => r.amountCents), rows };
  });
  const merchants = new Map();
  for (const p of observed) for (const item of p.merchants) {
    if (!merchants.has(item.name)) merchants.set(item.name, { name: item.name, amountCents: 0, count: 0 });
    const row = merchants.get(item.name);
    row.amountCents = checked(row.amountCents + item.amountCents);
    row.count += item.count;
  }
  const adjacent = [];
  for (let i = 1; i < months.length; i++) {
    const a = months[i - 1], b = months[i];
    if (a.status !== 'complete' || b.status !== 'complete') continue;
    const lateRate = row => {
      const timed = total(row.hours, n => n);
      return timed >= 7 ? total([...row.hours.slice(0, 5), ...row.hours.slice(22)], n => n) / timed : null;
    };
    const previousLate = lateRate(a), currentLate = lateRate(b);
    adjacent.push({ start: a.month, end: b.month, countChange: b.purchaseCount - a.purchaseCount,
      expenseChangeCents: checked(b.expenseCents - a.expenseCents),
      nightShareChange: previousLate == null || currentLate == null ? null : currentLate - previousLate });
  }
  const milestoneHistory = new Map();
  for (const point of months) for (const goal of point.milestones ?? []) {
    milestoneHistory.set(goal.id, { ...goal, month: point.month,
      firstObserved: milestoneHistory.get(goal.id)?.firstObserved ?? (goal.achieved ? point.month : null) });
  }
  return { months, observed: observed.map(p => p.month), complete: complete.map(p => p.month), missing,
    surplusCents: observed.length ? total(observed, p => p.surplusCents) : null,
    purchaseCount, timedCount, timedRate: purchaseCount ? timedCount / purchaseCount : null,
    clock: timedCount >= 24 ? hours : bands, satisfaction, ratedCount: ratings.length,
    merchants: [...merchants.values()].filter(r => r.amountCents > 0).sort((a, b) => b.amountCents - a.amountCents).slice(0, 10),
    events: observed.flatMap(p => p.events), milestones: [...milestoneHistory.values()], changes: adjacent,
    decisions: decisions.flatMap(d => d.review.filter(r => r.actual && r.month >= months[0].month && r.month <= throughMonth)
      .map(r => ({ title: d.title, month: r.month, status: r.status, expenseDeltaCents: r.expenseDeltaCents,
        cashDeltaCents: r.cashDeltaCents, netWorthDeltaCents: r.netWorthDeltaCents, provisional: r.provisional }))) };
}
