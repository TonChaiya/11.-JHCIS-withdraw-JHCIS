const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
const cartSource = source.slice(source.indexOf('function isDraftLotExpired('), source.indexOf('function updateCartTotal('));

test('mixed manual and Excel draft entries display expired first, then sort by drug name', () => {
  const item = (drugname, lotno, dateexpire, extra = {}) => ({
    drugname, drugcode: lotno, lotno, dateexpire, quantityPacks: 1, packamount: 10, ...extra,
  });
  const cart = new Map([
    ['fresh-z', item('ยา ข', 'fresh-z', '2027-01-01')],
    ['expired-z', item('ยา ข', 'expired-z', '2026-11-01', { isExpired: true })],
    ['same-day', item('ยา ก', 'same-day', '2026-12-03')],
    ['expired-a', item('ยา ก', 'expired-a', '2026-11-02')],
  ]);
  const selectors = new Map([
    ['#outDate', { value: '2026-12-03' }], ['#cartCount', {}], ['#cartList', {}],
    ['#cartEmpty', { classList: { toggle() {} } }], ['#totalUnits', {}], ['#submitIssue', {}],
    ['#issueType', { value: '3' }],
  ]);
  vm.runInNewContext(cartSource + '\nrenderCart();', {
    state: { cart }, $: (key) => selectors.get(key),
    escapeHtml: (x) => String(x ?? ''), lotKey: (x) => x.lotno, renderStock() {},
  });
  const markup = selectors.get('#cartList').innerHTML;
  assert.deepEqual([...markup.matchAll(/data-remove="([^"]+)"/g)].map(x => x[1]),
    ['expired-a', 'expired-z', 'same-day', 'fresh-z']);
  assert.equal((markup.match(/class="draft-expired"/g) || []).length, 2);
  assert.deepEqual([...cart.keys()], ['fresh-z', 'expired-z', 'same-day', 'expired-a']);
  assert.equal(selectors.get('#totalUnits').textContent, '40');
  assert.equal(selectors.get('#submitIssue').disabled, false, 'badge does not block issuance');
});

test('draft checks expiry against the selected date rather than Excel metadata or today', () => {
  const expired = vm.runInNewContext(cartSource + '\nisDraftLotExpired');
  const lot = { dateexpire: '2026-11-01', isExpired: true };
  assert.equal(expired(lot, '2026-11-01'), false);
  assert.equal(expired(lot, '2026-10-30'), false);
  assert.equal(expired(lot, '2026-11-02'), true);
  assert.equal(expired({ dateexpire: '0000-00-00' }, '2026-11-02'), false);
});
