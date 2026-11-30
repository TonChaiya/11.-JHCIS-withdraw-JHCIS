const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { analyzeMovements, lotKey, validateLotFilters } = require('../lib/issue-anomalies');
const { calculateLotAvailability, normalizeCorrectionSpec } = require('../lib/lot-correction');

const lot = {
  drugcode: 'P214', drugname: 'ยาทดสอบ', dateexpire: '2027-12-31',
  lotno: '23135', packamount: 1, lotunit: 'ขวด',
};

test('finds a later-created backdated issue that exceeds the safe historical quantity', () => {
  const received = [{ ...lot, movementDate: '2026-07-01', quantity: 10 }];
  const issued = [
    { ...lot, movementDate: '2026-08-10', quantity: 8, runno: 1, outno: 211 },
    { ...lot, movementDate: '2026-08-01', quantity: 5, runno: 2, outno: 215 },
  ];
  const result = analyzeMovements(received, issued);

  assert.equal(result.summary.backdatedRows, 1);
  assert.equal(result.summary.backdatedDocuments, 1);
  assert.equal(result.summary.negativeLots, 1);
  assert.equal(result.backdatedRows[0].safeQuantity, 2);
  assert.equal(result.backdatedRows[0].excessQuantity, 3);
  assert.equal(result.negativeLots[0].currentBalance, -3);
});

test('does not flag a backdated issue when its quantity remains within the safe balance', () => {
  const received = [{ ...lot, movementDate: '2026-07-01', quantity: 10 }];
  const issued = [
    { ...lot, movementDate: '2026-08-10', quantity: 4, runno: 1, outno: 211 },
    { ...lot, movementDate: '2026-08-01', quantity: 5, runno: 2, outno: 215 },
  ];
  const result = analyzeMovements(received, issued);
  assert.equal(result.summary.backdatedRows, 0);
  assert.equal(result.summary.negativeLots, 0);
});

test('normalizes physical lot keys and validates timeline filters', () => {
  assert.equal(lotKey({ ...lot, lotno: ' 23135 ' }), 'P214|2027-12-31|23135|1');
  assert.deepEqual(validateLotFilters({ drugCode: ' P214 ', dateExpire: '2027-12-31', lotNo: ' 23135 ', packAmount: '1' }), {
    drugCode: 'P214', dateExpire: '2027-12-31', lotNo: '23135', packAmount: 1,
  });
  assert.throws(() => validateLotFilters({ drugCode: 'P214', dateExpire: '31/12/2027', packAmount: 1 }));
});

test('issue-anomaly report module contains no database mutation statement', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'lib', 'issue-anomalies.js'), 'utf8');
  const mutations = [...source.matchAll(/\b(INSERT\s+INTO|UPDATE|DELETE\s+FROM|REPLACE\s+INTO|TRUNCATE)\b/gi)];
  assert.deepEqual(mutations, []);
});

test('lot correction offers the minimum of historical and current destination balance', () => {
  const received = [
    { date: '2026-07-31', quantity: 2 },
    { date: '2026-08-10', quantity: 3 },
  ];
  const issued = [{ date: '2026-08-02', quantity: 1 }];
  assert.deepEqual(calculateLotAvailability(received, issued, '2026-08-07'), {
    totalReceived: 5, totalIssued: 1, balanceAtIssue: 1, currentBalance: 4, available: 1,
  });
});

test('lot correction requires a different target lot and an audit reason', () => {
  const input = { outNo: 201, runNo: 201, drugCode: 'P98', dateExpire: '2028-12-16', sourceLotNo: 'F690070', packAmount: 500 };
  assert.equal(normalizeCorrectionSpec(input).sourceLotNo, 'F690070');
  assert.throws(() => normalizeCorrectionSpec({ ...input, targetLotNo: 'F690070', reason: 'ตรวจแล้วถูกต้อง' }, true));
  assert.throws(() => normalizeCorrectionSpec({ ...input, targetLotNo: 'F690070.', reason: 'สั้น' }, true));
  assert.equal(normalizeCorrectionSpec({ ...input, targetLotNo: 'F690070.', reason: 'ตรวจสอบใบรับแล้ว' }, true).targetLotNo, 'F690070.');
});

test('lot correction mutates only issue detail and its paired outer-store receive detail', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'lib', 'lot-correction.js'), 'utf8');
  const updatedTables = [...source.matchAll(/\bUPDATE\s+([a-z0-9_]+)/gi)].map((match) => match[1].toLowerCase());
  assert.deepEqual([...new Set(updatedTables)].sort(), ['drugrepositoryoutdetail', 'drugstorereceivedetail']);
  assert.deepEqual([...source.matchAll(/\b(INSERT\s+INTO|DELETE\s+FROM|REPLACE\s+INTO|TRUNCATE)\b/gi)], []);
});
