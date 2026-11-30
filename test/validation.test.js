const test = require('node:test');
const assert = require('node:assert/strict');
const { drugCodeCategory, validateRequest } = require('../lib/jhcis');
const { normalize } = require('../lib/config');

test('accepts a valid issue request', () => {
  const value = validateRequest({
    outDate: '2026-08-06',
    items: [{ drugCode: 'P001', dateExpire: '2027-01-01', lotNo: 'L1', packAmount: 100, packUnit: 'เม็ด', quantityPacks: 2 }],
  });
  assert.equal(value.items[0].quantityPacks, 2);
});

test('allows one drug across lots when expiry dates differ', () => {
  const value = validateRequest({ items: [
    { drugCode: 'P001', dateExpire: '2027-01-01', lotNo: 'L1', packAmount: 100, packUnit: 'เม็ด', quantityPacks: 1 },
    { drugCode: 'P001', dateExpire: '2028-01-01', lotNo: 'L2', packAmount: 100, packUnit: 'เม็ด', quantityPacks: 1 },
    { drugCode: 'P001', dateExpire: '2029-01-01', lotNo: 'L3', packAmount: 100, packUnit: 'เม็ด', quantityPacks: 1 },
  ] });
  assert.equal(value.items.length, 3);
});

test('rejects multiple lots of one drug with the same expiry date', () => {
  assert.throws(() => validateRequest({ items: [
    { drugCode: 'P001', dateExpire: '2027-01-01', lotNo: 'L1', packAmount: 100, packUnit: 'เม็ด', quantityPacks: 1 },
    { drugCode: 'P001', dateExpire: '2027-01-01', lotNo: 'L2', packAmount: 100, packUnit: 'เม็ด', quantityPacks: 1 },
  ] }), /หลายล็อตที่หมดอายุ/);
});

test('rejects zero or fractional pack quantities', () => {
  assert.throws(() => validateRequest({ items: [
    { drugCode: 'P001', dateExpire: '2027-01-01', lotNo: 'L1', packAmount: 100, packUnit: 'เม็ด', quantityPacks: 0 },
  ] }), /จำนวนเบิก/);
});

test('rejects a future issue date', () => {
  assert.throws(() => validateRequest({
    outDate: '2999-01-01',
    items: [{ drugCode: 'P001', dateExpire: '2027-01-01', lotNo: 'L1', packAmount: 100, packUnit: 'เม็ด', quantityPacks: 1 }],
  }), /วันในอนาคต/);
});

test('requires an outer-store unit', () => {
  assert.throws(() => validateRequest({
    outDate: '2026-08-06',
    items: [{ drugCode: 'P001', dateExpire: '2027-01-01', lotNo: 'L1', packAmount: 100, quantityPacks: 1 }],
  }), /หน่วยคลังย่อย/);
});

test('extracts the leading drug-code category', () => {
  assert.equal(drugCodeCategory('SUP0052'), 'SUP');
  assert.equal(drugCodeCategory('P88'), 'P');
  assert.equal(drugCodeCategory('1234'), '0-9/อื่นๆ');
});

test('accepts the three JHCIS issue types', () => {
  for (const issueType of ['1', '2', '3']) {
    const value = validateRequest({
      issueType,
      outDate: '2026-08-06',
      items: [{ drugCode: 'P001', dateExpire: '2027-01-01', lotNo: 'L1', packAmount: 100, packUnit: 'เม็ด', quantityPacks: 1 }],
    });
    assert.equal(value.issueType, issueType);
  }
});

test('rejects an unknown issue type', () => {
  assert.throws(() => validateRequest({
    issueType: '9',
    outDate: '2026-08-06',
    items: [{ drugCode: 'P001', dateExpire: '2027-01-01', lotNo: 'L1', packAmount: 100, packUnit: 'เม็ด', quantityPacks: 1 }],
  }), /ประเภทการเบิก/);
});

test('rejects jhcisdb as the Laragon mapping database', () => {
  assert.throws(() => normalize({ mappingDatabase: 'jhcisdb' }), /ห้ามใช้ jhcisdb/);
});

test('rejects a mapping connection that points to the JHCIS server', () => {
  assert.throws(() => normalize({ host: 'localhost', port: 3333, mappingHost: '127.0.0.1', mappingPort: 3333 }), /คนละพอร์ต\/เซิร์ฟเวอร์/);
});
