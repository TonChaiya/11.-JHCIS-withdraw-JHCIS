const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { calculateBalanceRow, normalizeFilters, rowMatchesFilters } = require('../lib/outer-balance-report');

function sampleRow() {
  return {
    drugCode: 'P100', drugName: 'ยาทดสอบ', drugType: '01', drugFlag: '1', unitName: 'เม็ด', startAmount: 10,
    opening: { received: 5, visit: 2, vaccine: 0, fp: 0, pregnancy: 0, loanNet: -1 },
    period: { received: 8, visit: 3, vaccine: 1, fp: 0, pregnancy: 0, loanNet: 2 },
    current: { received: 15, visit: 6, vaccine: 1, fp: 0, pregnancy: 0, loanNet: 1 },
  };
}

test('calculates opening, period closing, and current outer-store balances', () => {
  const row = calculateBalanceRow(sampleRow());
  assert.equal(row.openingBalance, 12);
  assert.equal(row.received, 8);
  assert.equal(row.serviceIssued, 4);
  assert.equal(row.loanNet, 2);
  assert.equal(row.closingBalance, 18);
  assert.equal(row.currentBalance, 19);
  assert.equal(row.hasMovement, true);
});

test('normalizes selectable report filters and clips start to the outer-store cutoff', () => {
  const result = normalizeFilters({
    startDate: '2026-09-01', endDate: '2026-11-30', drugTypes: '01,04,10,11,01',
    drugFlag: 'all', balanceStatus: 'negative', movementStatus: 'active',
  }, '2026-10-01');
  assert.deepEqual(result.drugTypes, ['01', '04', '10', '11']);
  assert.equal(result.startDate, '2026-10-01');
  assert.equal(result.drugFlag, 'all');
  assert.equal(result.balanceStatus, 'negative');
  assert.equal(result.movementStatus, 'active');
  assert.throws(() => normalizeFilters({ startDate: '2026-11-01', endDate: '2026-11-30', drugTypes: '' }, '2026-10-01'));
});

test('filters report rows by balance and movement status', () => {
  const positive = { closingBalance: 5, hasMovement: true };
  const zero = { closingBalance: 0, hasMovement: false };
  const negative = { closingBalance: -1, hasMovement: true };
  assert.equal(rowMatchesFilters(positive, { balanceStatus: 'positive', movementStatus: 'all' }), true);
  assert.equal(rowMatchesFilters(zero, { balanceStatus: 'zero', movementStatus: 'none' }), true);
  assert.equal(rowMatchesFilters(negative, { balanceStatus: 'negative', movementStatus: 'active' }), true);
  assert.equal(rowMatchesFilters(positive, { balanceStatus: 'negative', movementStatus: 'all' }), false);
});

test('outer balance report module is read-only', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'lib', 'outer-balance-report.js'), 'utf8');
  const mutations = [...source.matchAll(/\b(INSERT\s+INTO|UPDATE|DELETE\s+FROM|REPLACE\s+INTO|TRUNCATE)\b/gi)];
  assert.deepEqual(mutations, []);
});

test('outer balance page waits for completed filters and an explicit search', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  const source = fs.readFileSync(path.join(__dirname, '..', 'public', 'outer-balance-report.js'), 'utf8');
  assert.match(html, /id="outerBalanceMonth" required><option value="">/);
  assert.match(html, /id="outerBalanceBuddhistYear"[^>]+required/);
  assert.match(html, /id="loadOuterBalance"[^>]+disabled/);
  const typeMarkup = html.match(/id="outerBalanceDrugTypes"[\s\S]*?<\/div>\s*<\/details>/)?.[0] || '';
  assert.ok(typeMarkup);
  assert.doesNotMatch(typeMarkup, /\bchecked\b/);
  assert.equal((source.match(/loadOuterBalanceReport\(\)/g) || []).length, 2);
  assert.match(source, /\$\('#outerBalanceMonth'\)\.value = '';/);
  assert.match(source, /\$\('#outerBalanceBuddhistYear'\)\.value = '';/);
});
