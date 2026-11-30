const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const {
  calculateOuterRow,
  validateDisposalRequest,
  validateReportRange,
} = require('../lib/outer-store');

test('calculates opening, period, current, and safe disposal balances', () => {
  const row = calculateOuterRow({
    drugCode: 'SUP0001', drugName: 'Supply', unitName: 'ชิ้น', startAmount: 10,
    opening: { received: 5, visit: 2, vaccine: 0, fp: 0, pregnancy: 0, loan: 1 },
    period: { received: 4, visit: 3, vaccine: 0, fp: 0, pregnancy: 0, loan: 2 },
    current: { received: 10, visit: 8, vaccine: 0, fp: 0, pregnancy: 0, loan: 5 },
  });
  assert.equal(row.openingBalance, 12);
  assert.equal(row.closingBalance, 11);
  assert.equal(row.currentBalance, 7);
  assert.equal(row.availableToDispose, 7);
});

test('validates a disposal with unique positive integer amounts', () => {
  const value = validateDisposalRequest({
    disposalDate: '2026-08-13', realNo: 'PUBLIC-1', remark: 'สนับสนุนงานสาธารณะ',
    items: [{ drugCode: 'SUP0003', amount: 2 }, { drugCode: 'SUP0004', amount: 1 }],
  });
  assert.equal(value.items.length, 2);
  assert.equal(value.items[0].amount, 2);
});

test('rejects duplicate, zero, and fractional disposal amounts', () => {
  assert.throws(() => validateDisposalRequest({ remark: 'ทดสอบ', items: [
    { drugCode: 'SUP0003', amount: 1 }, { drugCode: 'SUP0003', amount: 1 },
  ] }), /ซ้ำ/);
  assert.throws(() => validateDisposalRequest({ remark: 'ทดสอบ', items: [{ drugCode: 'SUP0003', amount: 0 }] }), /จำนวนจำหน่าย/);
  assert.throws(() => validateDisposalRequest({ remark: 'ทดสอบ', items: [{ drugCode: 'SUP0003', amount: 1.5 }] }), /จำนวนจำหน่าย/);
});

test('validates report range and clips it to the outer-store cutoff', () => {
  const currentBangkokDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date());
  assert.deepEqual(
    validateReportRange({ startDate: '2010-01-01', endDate: '2026-08-13' }, '2014-10-01'),
    { startDate: '2014-10-01', endDate: '2026-08-13', cutoff: '2014-10-01', today: currentBangkokDate },
  );
  assert.throws(() => validateReportRange({ startDate: '2026-08-14', endDate: '2026-08-13' }, '2014-10-01'), /วันที่เริ่มต้น/);
});

test('outer-store module mutates only drugstoretoloan', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'lib', 'outer-store.js'), 'utf8');
  const mutations = [...source.matchAll(/\b(INSERT\s+INTO|UPDATE|DELETE\s+FROM|REPLACE\s+INTO)\s+`?([a-z0-9_]+)/gi)]
    .map((match) => match[2].toLowerCase());
  assert.deepEqual([...new Set(mutations)], ['drugstoretoloan']);
});
