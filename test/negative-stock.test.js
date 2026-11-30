const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { ACTIVE_DRUG_TYPES, applyMovement, normalizeAsOf, normalizePeriod } = require('../lib/negative-stock');

test('negative stock includes only the requested active drug types', () => {
  assert.deepEqual(ACTIVE_DRUG_TYPES, ['01', '04', '10']);
});

test('tracks the start of the current negative streak and clears it after recovery', () => {
  const row = { balance: 2, negativeSince: null };
  applyMovement(row, { date: '2026-08-01', kind: 'visit', amount: -3 });
  assert.equal(row.balance, -1);
  assert.equal(row.negativeSince, '2026-08-01');
  applyMovement(row, { date: '2026-08-02', kind: 'received', amount: 2 });
  assert.equal(row.balance, 1);
  assert.equal(row.negativeSince, null);
  applyMovement(row, { date: '2026-08-05', kind: 'visit', amount: -4 });
  assert.equal(row.negativeSince, '2026-08-05');
});

test('validates the report date', () => {
  assert.equal(normalizeAsOf('2026-08-13'), '2026-08-13');
  assert.throws(() => normalizeAsOf('13/08/2026'));
  assert.throws(() => normalizeAsOf('2026-02-31'));
});

test('uses the first day of the selected month as the default opening boundary', () => {
  assert.deepEqual(normalizePeriod({ endDate: '2026-08-13' }, '2014-10-01'), {
    startDate: '2026-08-01', endDate: '2026-08-13', cutoff: '2014-10-01',
  });
  assert.deepEqual(normalizePeriod({ startDate: '2010-01-01', endDate: '2026-08-13' }, '2014-10-01'), {
    startDate: '2014-10-01', endDate: '2026-08-13', cutoff: '2014-10-01',
  });
  assert.throws(() => normalizePeriod({ startDate: '2026-08-14', endDate: '2026-08-13' }));
});

test('negative-stock report module contains no database mutation statement', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'lib', 'negative-stock.js'), 'utf8');
  const mutations = [...source.matchAll(/\b(INSERT\s+INTO|UPDATE|DELETE\s+FROM|REPLACE\s+INTO|TRUNCATE)\b/gi)];
  assert.deepEqual(mutations, []);
});
