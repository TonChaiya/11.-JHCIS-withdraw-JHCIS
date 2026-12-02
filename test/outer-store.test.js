const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('node:vm');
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
    drugType: '11', disposalDate: '2026-08-13', realNo: 'PUBLIC-1', remark: 'สนับสนุนงานสาธารณะ',
    items: [{ drugCode: 'SUP0003', amount: 2 }, { drugCode: 'SUP0004', amount: 1 }],
  });
  assert.equal(value.items.length, 2);
  assert.equal(value.items[0].amount, 2);
});

test('rejects duplicate, zero, and fractional disposal amounts', () => {
  assert.throws(() => validateDisposalRequest({ drugType: '11', remark: 'ทดสอบ', items: [
    { drugCode: 'SUP0003', amount: 1 }, { drugCode: 'SUP0003', amount: 1 },
  ] }), /ซ้ำ/);
  assert.throws(() => validateDisposalRequest({ drugType: '11', remark: 'ทดสอบ', items: [{ drugCode: 'SUP0003', amount: 0 }] }), /จำนวนจำหน่าย/);
  assert.throws(() => validateDisposalRequest({ drugType: '11', remark: 'ทดสอบ', items: [{ drugCode: 'SUP0003', amount: 1.5 }] }), /จำนวนจำหน่าย/);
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

test('scoped opening balances drive report, trace and pre-disposal validation', async () => {
  const source = fs.readFileSync(path.join(__dirname, '../lib/outer-store.js'), 'utf8');
  const fixtures = [
    ['MISSING', '22222', 100], ['NULL', '11111', null], ['ZERO', '11111', 0],
    ['PLUS', '11111', 4], ['MINUS', '11111', -3], ['PLUS', '22222', 100],
  ];
  const codes = [...new Set(fixtures.map(([code]) => code))];
  const date = '2026-08-13';
  const inserts = [];
  const calls = [];
  const categoryOf = code => ['01', '03', '04', '10'].includes(code) ? code : '11';
  let category03Active = false;
  let writeLocked = false;
  const db = { end: async () => {}, async query(sql, args = []) {
    calls.push([sql, Array.from(args)]);
    if (sql.includes('FROM office')) return [[{ daydrugstore: date }]];
    if (sql.includes('LEFT JOIN cdrugremain')) {
      assert.match(sql, /ON r\.pcucode=\? AND r\.drugcode=c\.drugcode/);
      const trace = sql.includes('LIMIT 1');
      assert.equal(args.at(-1), '1');
      assert.match(sql, /c\.drugtype=\? AND c\.drugflag=\?/);
      return [[...codes, '01', '03', '04', '10', 'INACTIVE'].filter(code =>
        code !== 'INACTIVE' && (code !== '03' || category03Active)
        && categoryOf(code) === args.at(-2) && (!trace || args[1] === code)).map(code => {
        const base = fixtures.find(([drug, pcu]) => drug === code && pcu === args[0]);
        return { drugcode: code, drugname: code, drugtype: categoryOf(code), startAmount: base?.[2] ?? 0, openingBalanceMissing: base || !codes.includes(code) ? 0 : 1 };
      })];
    }
    if (sql.includes('GROUP BY c.drugcode')) {
      assert.match(sql, /source\.pcucode=\? AND c\.drugtype=\? AND c\.drugflag=\?/);
      assert.deepEqual(Array.from(args).slice(-3), ['11111', args.at(-2), '1']);
      const matchingCodes = args.at(-2) === '11' ? codes : [args.at(-2)];
      return [sql.includes('FROM drugstorereceivedetail')
        ? matchingCodes.map(drugcode => ({ drugcode, opening: 0, period: 10, current: 10 })) : []];
    }
    if (sql.includes('FROM drugstorereceivedetail')) return [[{ date, amount: 10 }]];
    if (sql.includes('GET_LOCK')) return [[{ acquired: 1 }]];
    if (sql === 'LOCK TABLES drugstoretoloan WRITE') { writeLocked = true; return []; }
    if (sql === 'UNLOCK TABLES') { writeLocked = false; return []; }
    if (sql.includes('MAX(loanno)')) { assert.ok(writeLocked); return [[{ loanno: 42 }]]; }
    if (sql.includes('INSERT INTO drugstoretoloan')) {
      assert.ok(writeLocked); inserts.push(...args[0]); return [{ affectedRows: args[0].length }];
    }
    if (/^\s*SELECT/.test(sql)) return [[]];
    assert.fail(sql);
  } };
  const mod = { exports: {} };
  vm.runInNewContext(source, { module: mod, require: () => ({ connect: async () => db }) });
  const app = mod.exports;
  const settings = { pcuCode: '11111' };
  const range = { drugType: '11', startDate: date, endDate: date };
  const report = await app.getOuterStoreReport(settings, range);
  for (const [code, base, missing] of [['MISSING', 0, true], ['NULL', 0, false],
    ['ZERO', 0, false], ['PLUS', 4, false], ['MINUS', -3, false]]) {
    const row = report.rows.find(item => item.drugCode === code);
    assert.equal(row.openingBalanceMissing, missing);
    assert.equal(row.openingBalance, base);
    assert.equal(row.closingBalance, base + 10);
    assert.equal(row.currentBalance, base + 10);
    assert.equal(row.availableToDispose, missing ? 0 : base + 10);
    const trace = await app.getOuterStoreTrace(settings, code, range);
    assert.deepEqual(trace.row, row);
    assert.equal(trace.events.at(-1).runningBalance, row.closingBalance);
    const opening = trace.events.find(event => event.type === 'OPENING');
    assert.equal(opening?.amount, base || undefined);
    if (opening) assert.equal(opening.detail, 'cdrugremain.remain');
  }
  const dispose = (drugCode, amount) => app.disposeOuterStore(settings, {
    drugType: '11', disposalDate: date, remark: 'fixture', items: [{ drugCode, amount }],
  });
  await assert.rejects(dispose('MISSING', 1), /ไม่พบข้อมูลยอดตั้งต้น/);
  await assert.rejects(dispose('MINUS', 8), /ไม่เกิน/);
  const post = (drugType, items) => app.disposeOuterStore(settings, { drugType, items, disposalDate: date, remark: 'fixture' });
  for (const drugType of [undefined, '02', 'all', '01,11', ['11'], ['01', '11'], 11]) {
    const count = calls.length;
    await assert.rejects(app.getOuterStoreReport(settings, { ...range, drugType }), /เพียงหนึ่ง/);
    await assert.rejects(app.getOuterStoreTrace(settings, 'PLUS', { ...range, drugType }), /เพียงหนึ่ง/);
    await assert.rejects(post(drugType, [{ drugCode: 'PLUS', amount: 1 }]), /เพียงหนึ่ง/);
    assert.equal(calls.length, count);
  }
  for (const bad of ['04', 'INACTIVE']) {
    await assert.rejects(app.getOuterStoreTrace(settings, bad, range), /เปิดใช้งานในประเภท/);
    await assert.rejects(post('11', [{ drugCode: 'PLUS', amount: 1 }, { drugCode: bad, amount: 1 }]), /เปิดใช้งานในประเภท/);
  }
  assert.equal(inserts.length, 0);
  calls.length = 0;
  await dispose('PLUS', 14);
  const writes = JSON.parse(JSON.stringify(inserts));
  assert.deepEqual(writes, [['11111', 42, 'PLUS', '3', '42', date, 14, null, 'fixture']]);
  assert.deepEqual(calls.filter(([sql]) => /LOCK|MAX\(loanno\)/.test(sql)), [
    ['SELECT GET_LOCK(?,10) acquired', ['jhcis_outer_disposal_11111']],
    ['LOCK TABLES drugstoretoloan WRITE', []],
    ['SELECT COALESCE(MAX(loanno),0)+1 loanno FROM drugstoretoloan WHERE pcucode=?', ['11111']],
    ['UNLOCK TABLES', []],
    ['SELECT RELEASE_LOCK(?)', ['jhcis_outer_disposal_11111']],
  ]);
  assert.ok(calls.findIndex(([sql]) => sql.includes('GROUP BY c.drugcode')) < calls.findIndex(([sql]) => sql.startsWith('LOCK TABLES')));
  assert.match(calls.find(([sql]) => sql.includes('INSERT INTO'))[0], /\(pcucode,loanno,drugcode,loantype,loannoreal,datetoloan,amount,loanhospital,remark\)/);
  for (const drugType of ['01', '03', '04', '10']) {
    const input = { ...range, drugType };
    const result = await app.getOuterStoreReport(settings, input);
    assert.equal(result.filters.drugType, drugType);
    if (drugType === '03') { assert.equal(result.rows.length, 0); continue; }
    assert.deepEqual(Array.from(result.rows, row => row.drugCode), [drugType]);
    assert.equal(result.rows[0].drugType, drugType);
    assert.equal((await app.getOuterStoreTrace(settings, drugType, input)).row.closingBalance, 10);
    await post(drugType, [{ drugCode: drugType, amount: 1 }]);
    assert.equal(inserts.at(-1)[3], '3');
  }
  category03Active = true;
  assert.equal((await app.getOuterStoreTrace(settings, '03', { ...range, drugType: '03' })).row.closingBalance, 10);
  await post('03', [{ drugCode: '03', amount: 1 }]);
  assert.equal(inserts.at(-1)[2], '03');
});
