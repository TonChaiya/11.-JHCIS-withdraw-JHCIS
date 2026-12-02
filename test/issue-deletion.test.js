const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('deletion preview and locked recheck use only scoped opening balances; shortages stay advisory', async () => {
  const source = fs.readFileSync(path.join(__dirname, '../lib/jhcis.js'), 'utf8');
  const fixtures = [['MISSING', '22222', 100], ['NULL', '11111', null], ['ZERO', '11111', 0],
    ['PLUS', '11111', 4], ['MINUS', '11111', -3], ['MINUS', '22222', 100]];
  const codes = [...new Set(fixtures.map(([code]) => code))];
  const details = codes.map(drugcode => ({ drugcode, lotno: 'L', dateexpire: '2027-01-01' }));
  const calls = [];
  let lock = '';
  let audits = 0;
  const db = { end: async () => {}, async query(sql, args = []) {
    calls.push(sql);
    if (sql.startsWith('LOCK TABLES')) { lock = sql; return []; }
    if (sql === 'UNLOCK TABLES') { lock = ''; return []; }
    if (sql.includes('COUNT(*)')) return [[{ count: 0 }]];
    if (sql.startsWith('DELETE')) { assert.ok(lock); return []; }
    if (sql.includes('SELECT * FROM drugrepositoryout WHERE')) return [[{ outtype: '3' }]];
    if (sql.includes('SELECT * FROM drugrepositoryoutdetail')) return [details];
    if (sql.includes('SELECT * FROM drugstorereceive WHERE')) return [[{ receiveno: 9 }]];
    if (sql.includes('SELECT * FROM drugstorereceivedetail')) return [details.map(row => ({
      ...row, expiredate: row.dateexpire, receiveno: 9, amount: 5,
    }))];
    if (sql.includes('FROM office')) return [[{ daydrugstore: '2026-08-01' }]];
    if (sql.includes('FROM cdrugremain')) {
      assert.match(sql, /FROM cdrugremain WHERE pcucode=\? AND drugcode IN/);
      assert.equal(args[0], '11111');
      if (lock) assert.match(lock, /\bcdrugremain READ\b/);
      return [fixtures.filter(([drug, pcu]) => pcu === args[0] && args.slice(1).includes(drug))
        .map(([drugcode, , amount]) => ({ drugcode, amount: amount ?? 0 }))];
    }
    if (sql.includes('FROM drugstorereceivedetail')) return [codes.map(drugcode => ({ drugcode, amount: 5 }))];
    if (/^\s*SELECT/.test(sql)) return [[]];
    assert.fail(sql);
  } };
  const mod = { exports: {} };
  const fakeFs = { mkdirSync() {}, appendFileSync() { audits++; } };
  vm.runInNewContext(source, { module: mod, __dirname: path.join(__dirname, '../lib'),
    require: id => id === 'mysql2/promise' ? { createConnection: async () => db } : id === 'fs' ? fakeFs : require(id) });
  const settings = { pcuCode: '11111' };
  const app = mod.exports;
  const plain = value => JSON.parse(JSON.stringify(value));
  const preview = await app.checkIssueDeletion(settings, 1, { runNo: 1 });
  assert.equal(preview.canDelete, true);
  assert.deepEqual(plain(preview.outerImpact.map(row => [row.drugCode, row.outerRemain, row.removeAmount])),
    [['MISSING', 5, 5], ['NULL', 5, 5], ['ZERO', 5, 5], ['PLUS', 9, 5], ['MINUS', 2, 5]]);
  assert.deepEqual(plain(preview.shortages), [{ drugCode: 'MINUS', outerRemain: 2, removeAmount: 5 }]);
  calls.length = 0;
  const dry = await app.deleteIssue(settings, 1, { runNo: 1, dryRun: true });
  assert.equal(dry.checkedOuterItems, 5);
  assert.match(calls[0], /^LOCK TABLES .*cdrugremain READ/);
  assert.ok(calls.some(sql => sql.includes('FROM cdrugremain')));
  assert.equal(calls.at(-1), 'UNLOCK TABLES');
  assert.equal(audits, 0);
  assert.ok(!calls.some(sql => sql.startsWith('DELETE')));
  const result = await app.deleteIssue(settings, 1, {
    runNo: 1, mode: 'item', drugCode: 'MINUS', dateExpire: '2027-01-01',
  });
  assert.equal(result.deletedOuterItems, 1);
  assert.equal(audits, 1);
});
