const state = { stock: [], cart: new Map(), lotMovements: new Map(), openMovements: new Set(), viewedIssue: null, pendingDelete: null, invcPreview: null };
const DRAFT_KEY = 'jhcis-drug-issue-draft-v1';
const $ = (selector) => document.querySelector(selector);
const now = new Date();
const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
$('#outDate').value = today;
$('#outDate').max = today;

function toast(message, error = false) {
  const el = $('#toast');
  el.textContent = message;
  el.className = `toast show${error ? ' error' : ''}`;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { el.className = 'toast'; }, 4200);
}

async function api(url, options = {}) {
  const isForm = options.body instanceof FormData;
  const response = await fetch(url, { ...options, headers: isForm ? (options.headers || {}) : { 'Content-Type': 'application/json', ...(options.headers || {}) } });
  const data = await response.json().catch(() => ({ ok: false, error: 'เซิร์ฟเวอร์ตอบกลับไม่ถูกต้อง' }));
  if (!response.ok || !data.ok) throw new Error(data.error || 'เกิดข้อผิดพลาด');
  return data;
}

function lotKey(row) {
  return [row.drugcode, row.dateexpire, row.lotno || '', row.packamount].join('|');
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>'"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[ch]));
}

function money(value) {
  return Number(value || 0).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
}

const ISSUE_TYPES = { '1': 'ให้ยืม', '2': 'ใช้คืน', '3': 'เข้าคลังยานอก' };

function updateIssueTypeUI() {
  const type = $('#issueType').value;
  $('#systemDestinationField').classList.toggle('hidden', type !== '3');
  const labels = {
    '1': ['ผู้ยืม / หน่วยงานที่รับยา', 'จะตัดจากคลังใหญ่เท่านั้น ไม่เข้าคลังนอก'],
    '2': ['ผู้ให้ยืม / หน่วยงานที่รับคืน', 'จะตัดจากคลังใหญ่เท่านั้น ไม่เข้าคลังนอก'],
    '3': ['เบิกไปคลังย่อย / หน่วยเบิกใด', 'สร้างใบรับเข้าคลังยานอกให้อัตโนมัติ'],
  };
  const text = labels[type] || ['ผู้รับ / หน่วยงาน', 'กรุณาเลือกประเภทการเบิก'];
  $('#companyNameLabel').textContent = text[0];
  $('#companyNameHelp').textContent = text[1];
  $('#submitIssue').textContent = type ? `ยืนยัน${ISSUE_TYPES[type]}` : 'ยืนยันเบิก';
  $('#submitIssue').disabled = state.cart.size === 0 || !type;
}

function movementTable(rows, type) {
  if (!rows.length) return `<div class="movement-empty">ไม่พบรายการ${type === 'IN' ? 'รับเข้า' : 'จ่ายออก'}</div>`;
  return `<div class="movement-table-wrap"><table class="movement-table"><thead><tr><th>วันที่</th><th>เอกสาร</th><th>จำนวน</th><th>ราคา/หน่วยใหญ่</th><th>มูลค่า</th><th>แหล่งที่มา / ผู้รับ</th></tr></thead><tbody>${rows.map((item) => `<tr><td>${escapeHtml(item.movementDate)}</td><td>#${escapeHtml(item.documentNo)}${item.realNo ? ` <small>${escapeHtml(item.realNo)}</small>` : ''}</td><td>${Number(item.quantityPacks).toLocaleString('th-TH')} ${escapeHtml(item.lotUnitName || 'หน่วยใหญ่')}</td><td>฿${money(item.unitPrice)}</td><td>฿${money(item.totalValue)}</td><td>${escapeHtml(item.sourceName || '-')}</td></tr>`).join('')}</tbody></table></div>`;
}

function renderMovements(key) {
  if (!state.openMovements.has(key)) return '';
  const data = state.lotMovements.get(key);
  if (!data) return '<div class="lot-movements"><div class="movement-loading">กำลังโหลดราคารับ–จ่าย…</div></div>';
  if (data.error) return `<div class="lot-movements"><div class="movement-error">${escapeHtml(data.error)}</div></div>`;
  const receivedQty = data.received.reduce((sum, item) => sum + item.quantityPacks, 0);
  const issuedQty = data.issued.reduce((sum, item) => sum + item.quantityPacks, 0);
  return `<div class="lot-movements">
    <div class="movement-summary"><span>รับรวม <strong>${receivedQty.toLocaleString('th-TH')}</strong> หน่วยใหญ่</span><span>จ่ายรวม <strong>${issuedQty.toLocaleString('th-TH')}</strong> หน่วยใหญ่</span><span>คงเหลือจากประวัติ <strong>${(receivedQty - issuedQty).toLocaleString('th-TH')}</strong></span></div>
    <section><h4>รับเข้า · ${data.received.length} รอบ</h4>${movementTable(data.received, 'IN')}</section>
    <section><h4>จ่ายออก · ${data.issued.length} รอบ</h4>${movementTable(data.issued, 'OUT')}</section>
  </div>`;
}

function renderStock() {
  const query = $('#searchInput').value.trim().toLowerCase();
  const rows = state.stock.filter((row) => !query || [row.drugname, row.drugcode, row.lotno].some((v) => String(v || '').toLowerCase().includes(query)));
  $('#stockCount').textContent = state.stock.length.toLocaleString('th-TH');
  $('#stockLoading').classList.toggle('hidden', rows.length > 0);
  $('#stockLoading').textContent = state.stock.length ? 'ไม่พบรายการที่ค้นหา' : 'ไม่มีรายการยาคงเหลือในคลังใหญ่';
  let activeCategory = null;
  $('#stockList').innerHTML = rows.map((row) => {
    const categoryHeading = row.category !== activeCategory
      ? `<div class="category-heading"><span>หมวดรหัส</span><strong>${escapeHtml(row.category)}</strong><small>${state.stock.filter((item) => item.category === row.category).length} ล็อต</small></div>`
      : '';
    activeCategory = row.category;
    const key = lotKey(row);
    const drugLots = state.stock.filter((item) => item.drugcode === row.drugcode);
    const lotPosition = drugLots.findIndex((item) => lotKey(item) === key) + 1;
    const selectedItem = state.cart.get(key);
    const selectedSameExpiry = [...state.cart.values()].find((item) => item.drugcode === row.drugcode
      && item.dateexpire === row.dateexpire && lotKey(item) !== key);
    const unavailable = Boolean(row.isBlocked || Number(row.availableRemain) <= 0);
    const disabledBySameExpiry = Boolean(!selectedItem && selectedSameExpiry);
    const disabled = unavailable || disabledBySameExpiry;
    const maxIssue = Number(row.availableRemain ?? row.remain);
    const statusTag = row.isBlocked ? '<em class="blocked-label">ถูกเบิกหมดแล้วภายหลัง</em>' : (row.isLimited ? `<em class="limited-label">เบิกย้อนหลังได้สูงสุด ${maxIssue.toLocaleString('th-TH')}</em>` : (lotPosition === 1 && drugLots.length > 1 ? '<em>แนะนำเบิกก่อน</em>' : ''));
    const balanceDetail = row.isHistorical ? `<span class="current-balance${row.isBlocked ? ' zero' : ''}">ปัจจุบัน ${Number(row.currentRemain).toLocaleString('th-TH')}</span>` : '';
    const actionMessage = row.isBlocked ? 'ต้องยกเลิกใบเบิกภายหลังก่อน' : (row.isLimited ? `เบิกได้ไม่เกิน ${maxIssue.toLocaleString('th-TH')}` : (selectedItem ? 'เลือกล็อตนี้แล้ว' : (disabledBySameExpiry ? 'มีล็อตวันหมดอายุเดียวกันในใบเบิกแล้ว' : 'กรอกมากกว่า 0 เพื่อเลือก')));
    return `${categoryHeading}<article class="stock-row${row.isBlocked ? ' blocked-lot' : (row.isLimited ? ' limited-lot' : '')}">
      <div class="drug-title"><strong>${escapeHtml(row.drugname)}</strong><small>${escapeHtml(row.drugcode)} · Lot ${escapeHtml(row.lotno || '-')} ${drugLots.length > 1 ? `· ล็อต ${lotPosition}/${drugLots.length}` : ''}</small>${statusTag}</div>
      <div class="stock-meta"><small>หมดอายุ</small><strong>${escapeHtml(row.dateexpire)}</strong></div>
      <div class="stock-meta"><small>${row.isHistorical ? 'คงเหลือ ณ วันที่เลือก' : 'คงเหลือ'}</small><strong>${Number(row.remain).toLocaleString('th-TH')} ${escapeHtml(row.lotunitname || row.lotunit || 'หน่วยใหญ่')}</strong>${balanceDetail}</div>
      <div class="stock-meta"><small>ขนาดบรรจุ</small><strong>${Number(row.packamount).toLocaleString('th-TH')} ${escapeHtml(row.packunitname || row.packunit || 'หน่วย')}</strong></div>
      <div class="stock-meta"><small>ราคาที่แสดง</small><strong>฿${money(row.lotprice)}</strong><button class="movement-toggle" type="button" data-movements="${escapeHtml(key)}">${state.openMovements.has(key) ? 'ซ่อนรับ–จ่าย' : 'ดูราคารับ–จ่าย'}</button></div>
      <div class="row-actions"><label>จำนวนเบิก<input type="number" min="0" max="${maxIssue}" value="${selectedItem ? selectedItem.quantityPacks : 0}" data-row-qty="${escapeHtml(key)}" ${disabled ? 'disabled' : ''}></label><span>${actionMessage}</span></div>
    </article>${renderMovements(key)}`;
  }).join('');
}

function isDraftLotExpired(item, outDate) {
  const expiry = String(item.dateexpire ?? '');
  return /^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$/.test(expiry)
    && !expiry.startsWith('0000-') && expiry < outDate;
}

function sortDraftItems(items, outDate) {
  const collator = new Intl.Collator('th', { numeric: true, sensitivity: 'base' });
  return [...items].sort((a, b) =>
    Number(isDraftLotExpired(b, outDate)) - Number(isDraftLotExpired(a, outDate))
    || collator.compare(a.drugname || a.drugcode || '', b.drugname || b.drugcode || '')
    || collator.compare(a.drugcode || '', b.drugcode || '')
    || String(a.dateexpire || '').localeCompare(String(b.dateexpire || ''))
    || collator.compare(a.lotno || '', b.lotno || ''));
}

function renderCart() {
  const outDate = $('#outDate').value || today;
  const items = sortDraftItems(state.cart.values(), outDate);
  $('#cartCount').textContent = items.length;
  $('#cartEmpty').classList.toggle('hidden', items.length > 0);
  $('#cartList').innerHTML = items.map((item) => `<div class="selected-item">
    <div><strong>${escapeHtml(item.drugname)}</strong><small>${escapeHtml(item.drugcode)} · Lot ${escapeHtml(item.lotno || '-')} · หมดอายุ ${escapeHtml(item.dateexpire)}${isDraftLotExpired(item, outDate) ? ' <span class="draft-expired">หมดอายุแล้ว</span>' : ''}</small></div>
    <strong class="selected-qty">${item.quantityPacks} ${escapeHtml(item.lotunitname || item.lotunit || 'หน่วยใหญ่')} → ${(item.quantityPacks * item.packamount).toLocaleString('th-TH')} ${escapeHtml(item.packunitname || item.packunit || 'หน่วยย่อย')}</strong>
    <label>หน่วยบรรจุ<input maxlength="30" value="${escapeHtml(item.packUnitInput)}" data-pack-unit="${escapeHtml(lotKey(item))}" required></label>
    <button type="button" data-remove="${escapeHtml(lotKey(item))}">ลบ</button>
  </div>`).join('');
  const total = items.reduce((sum, item) => sum + item.quantityPacks * item.packamount, 0);
  $('#totalUnits').textContent = total.toLocaleString('th-TH');
  $('#submitIssue').disabled = !items.length || !$('#issueType').value;
  renderStock();
}

function updateCartTotal() {
  const total = [...state.cart.values()].reduce((sum, item) => sum + item.quantityPacks * item.packamount, 0);
  $('#totalUnits').textContent = total.toLocaleString('th-TH');
}

function markDraftDirty() {
  $('#draftStatus').textContent = 'มีการแก้ไขที่ยังไม่บันทึกร่าง';
  $('#draftStatus').classList.add('dirty');
}

function draftData() {
  return {
    savedAt: new Date().toISOString(),
    outDate: $('#outDate').value,
    issueType: $('#issueType').value,
    realNo: $('#realNo').value,
    companyName: $('#companyName').value,
    remark: $('#remark').value,
    items: [...state.cart.values()].map((item) => ({
      drugCode: item.drugcode, dateExpire: item.dateexpire, lotNo: item.lotno,
      packAmount: item.packamount, packUnit: item.packUnitInput,
      quantityPacks: item.quantityPacks,
    })),
  };
}

function saveDraft() {
  const draft = draftData();
  localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  const time = new Date(draft.savedAt).toLocaleString('th-TH');
  $('#draftStatus').textContent = `บันทึกร่างแล้ว ${time}`;
  $('#draftStatus').classList.remove('dirty');
  toast('บันทึกร่างแล้ว — ยังไม่มีการเขียนฐาน JHCIS');
}

async function restoreDraft() {
  const raw = localStorage.getItem(DRAFT_KEY);
  if (!raw) {
    await loadStock();
    return;
  }
  try {
    const draft = JSON.parse(raw);
    $('#outDate').value = draft.outDate || today;
    $('#issueType').value = draft.issueType || '3';
    updateIssueTypeUI();
    $('#realNo').value = draft.realNo || '';
    $('#companyName').value = draft.companyName || '';
    $('#remark').value = draft.remark || '';
    await loadStock();
    state.cart.clear();
    for (const saved of draft.items || []) {
      const row = state.stock.find((item) => item.drugcode === saved.drugCode
        && item.dateexpire === saved.dateExpire
        && String(item.lotno || '') === String(saved.lotNo || '')
        && Number(item.packamount) === Number(saved.packAmount));
      if (!row || Number(saved.quantityPacks) <= 0 || Number(row.availableRemain ?? row.remain) <= 0) continue;
      if ([...state.cart.values()].some((item) => item.drugcode === row.drugcode && item.dateexpire === row.dateexpire)) continue;
      state.cart.set(lotKey(row), {
        ...row,
        packUnitInput: saved.packUnit || row.outerunitdefault || row.packunit || '',
      quantityPacks: Math.min(Number(saved.quantityPacks), Number(row.availableRemain ?? row.remain)),
      });
    }
    renderCart();
    renderStock();
    $('#draftStatus').textContent = `เปิดร่างที่บันทึก ${new Date(draft.savedAt).toLocaleString('th-TH')}`;
    $('#draftStatus').classList.remove('dirty');
  } catch (error) {
    localStorage.removeItem(DRAFT_KEY);
    await loadStock();
    toast('ร่างเดิมเปิดไม่ได้และถูกล้างแล้ว', true);
  }
}

async function loadStock() {
  $('#stockLoading').classList.remove('hidden');
  $('#stockLoading').textContent = 'กำลังโหลดรายการยา…';
  $('#stockList').innerHTML = '';
  try {
    const data = await api(`/api/stock?asOf=${encodeURIComponent($('#outDate').value || today)}`);
    state.stock = data.rows;
    renderStock();
  } catch (error) {
    $('#stockLoading').textContent = error.message;
    toast(error.message, true);
  }
}

async function loadNextDocument() {
  try {
    const { result } = await api('/api/next-document');
    $('#nextOutNo').textContent = `#${result.outNo}`;
  } catch (error) {
    $('#nextOutNo').textContent = '—';
  }
}

async function checkStatus() {
  const button = $('#statusButton');
  try {
    const data = await api('/api/status');
    button.className = 'connection ok';
    button.querySelector('span').textContent = `เชื่อมต่อ ${data.host}`;
  } catch (error) {
    button.className = 'connection fail';
    button.querySelector('span').textContent = 'ไม่ได้เชื่อมต่อ';
  }
}

function historyReceiptLabel(issue) {
  return issue.outtype === '3' ? (issue.receiveno ?? 'ไม่พบคู่ใบรับที่ยืนยันได้') : '-';
}

async function loadHistory() {
  const body = $('#historyBody');
  body.innerHTML = '<tr><td colspan="7">กำลังโหลด…</td></tr>';
  try {
    const data = await api('/api/issues');
    body.innerHTML = data.rows.length ? data.rows.map((row) => `<tr><td><button class="issue-detail-button" type="button" data-view-issue="${row.outno}" data-run-no="${row.runno}">#${row.outno} <span>ดูรายละเอียด</span></button></td><td>${escapeHtml(ISSUE_TYPES[row.outtype] || row.outtype)}</td><td>${escapeHtml(row.outdate)}</td><td>${escapeHtml(row.realno || '-')}</td><td>${row.itemCount}</td><td>${escapeHtml(historyReceiptLabel(row))}</td><td>${escapeHtml(row.remark || '-')}</td></tr>`).join('') : '<tr><td colspan="7">ยังไม่มีประวัติ</td></tr>';
  } catch (error) { body.innerHTML = `<tr><td colspan="7">${escapeHtml(error.message)}</td></tr>`; }
}

async function openIssueDetails(outNo, runNo) {
  const dialog = $('#issueDetailDialog');
  $('#issueDetailTitle').textContent = `ใบเบิก #${outNo}`;
  $('#issueDetailBody').innerHTML = '<div class="empty compact">กำลังโหลดรายการ…</div>';
  $('#deleteWholeIssue').classList.add('hidden');
  dialog.showModal();
  try {
    const { result } = await api(`/api/issues/${encodeURIComponent(outNo)}?runNo=${encodeURIComponent(runNo)}`);
    const h = result.header;
    state.viewedIssue = result;
    $('#deleteWholeIssue').classList.remove('hidden');
    const totalUnits = result.rows.reduce((sum, item) => sum + item.totalSmallUnits, 0);
    const totalValue = result.rows.reduce((sum, item) => sum + item.totalValue, 0);
    $('#issueDetailTitle').textContent = `ใบเบิก #${h.outno} · ${ISSUE_TYPES[h.outtype] || h.outtype}`;
    $('#issueDetailBody').innerHTML = `<div class="detail-meta"><div><small>วันที่เบิก</small><strong>${escapeHtml(h.outdate)}</strong></div><div><small>เลขที่จริง</small><strong>${escapeHtml(h.realno || '-')}</strong></div><div><small>ผู้รับ / ปลายทาง</small><strong>${escapeHtml(h.companyname || '-')}</strong></div><div><small>ใบรับคลังนอก</small><strong>${escapeHtml(historyReceiptLabel(h))}</strong></div></div>
      <div class="detail-table-wrap"><table class="detail-table"><thead><tr><th>รหัส / ชื่อยา</th><th>Lot / หมดอายุ</th><th>จำนวนเบิก</th><th>ขนาดบรรจุ</th><th>รวมหน่วยย่อย</th><th>ราคา/หน่วยใหญ่</th><th>มูลค่า</th><th></th></tr></thead><tbody>${result.rows.map((item) => `<tr><td><strong>${escapeHtml(item.drugcode)}</strong><small>${escapeHtml(item.drugname)}</small></td><td><strong>${escapeHtml(item.lotno || '-')}</strong><small>${escapeHtml(item.dateexpire)}</small></td><td>${item.lotamount.toLocaleString('th-TH')} ${escapeHtml(item.lotunitname)}</td><td>${item.packamount.toLocaleString('th-TH')} ${escapeHtml(item.packunitname)}</td><td>${item.totalSmallUnits.toLocaleString('th-TH')} ${escapeHtml(item.packunitname)}</td><td>฿${money(item.lotprice)}</td><td>฿${money(item.totalValue)}</td><td><button class="delete-item-button" type="button" data-delete-drug="${escapeHtml(item.drugcode)}" data-delete-expire="${escapeHtml(item.dateexpire)}" data-delete-name="${escapeHtml(item.drugname)}">ลบรายการ</button></td></tr>`).join('')}</tbody></table></div>
      <div class="detail-summary"><span>${result.rows.length.toLocaleString('th-TH')} รายการ</span><span>รวม ${totalUnits.toLocaleString('th-TH')} หน่วยย่อย</span><strong>มูลค่ารวม ฿${money(totalValue)}</strong></div>${h.remark ? `<div class="detail-remark"><strong>หมายเหตุ</strong> ${escapeHtml(h.remark)}</div>` : ''}`;
  } catch (error) {
    $('#issueDetailBody').innerHTML = `<div class="movement-error">${escapeHtml(error.message)}</div>`;
  }
}

function renderIssueDeletePreview(result, viewed) {
  const format = (value) => value.toLocaleString('th-TH', { maximumFractionDigits: 6 });
  const outNo = escapeHtml(viewed.header.outno);
  const hasReceipt = result.receiveItemCount > 0;
  const receiptLabel = result.receiveNo == null ? 'ใบรับคลังย่อยที่จับคู่ได้' : `ใบรับคลังย่อย #${escapeHtml(result.receiveNo)}`;
  const documents = result.willDeleteHeader
    ? `จะลบใบเบิก #${outNo} ทั้งใบ (${format(result.itemCount)} รายการ)${hasReceipt ? ` และลบ${receiptLabel} ทั้งใบ (${format(result.receiveItemCount)} รายการ)` : ''}`
    : `จะลบ ${format(result.itemCount)} รายการจากใบเบิก #${outNo}${hasReceipt ? ` และลบรายการรับที่ตรงกัน ${format(result.receiveItemCount)} รายการจาก${receiptLabel}` : ''}`;
  const drugNames = new Map(viewed.rows.map((row) => [row.drugcode, row.drugname]));
  const impact = hasReceipt ? `<ul>${result.outerImpact.map((row) => {
    const name = drugNames.get(row.drugCode);
    const drug = escapeHtml(name && name !== row.drugCode ? `${row.drugCode} ${name}` : row.drugCode);
    return `<li><strong>${drug}:</strong> คลังใหญ่ได้คืน ${format(row.removeAmount)} หน่วยย่อย · คลังย่อยคงเหลือจาก ${format(row.outerRemain)} เหลือ ${format(row.outerRemain - row.removeAmount)} หน่วยย่อย</li>`;
  }).join('')}</ul>` : '<p>ยอดจะคืนเข้าคลังใหญ่อัตโนมัติ ไม่เปลี่ยนยอดคลังย่อย</p>';
  const shortage = result.shortages.length ? '<div class="delete-warning"><strong>คำเตือน:</strong> การลบอาจทำให้ยอดคลังย่อยติดลบชั่วคราว แต่ระบบอนุญาตให้ลบได้ ยอดจะปรับเมื่อบันทึกใบเบิกใหม่</div>' : '';
  return `<p>${documents}</p>${impact}${shortage}`;
}

async function prepareIssueDelete(mode, item = null) {
  const viewed = state.viewedIssue;
  if (!viewed) return;
  const spec = { runNo: viewed.header.runno, mode };
  if (item) Object.assign(spec, { drugCode: item.drugCode, dateExpire: item.dateExpire, drugName: item.drugName });
  state.pendingDelete = spec;
  const dialog = $('#deleteIssueDialog');
  $('#deleteIssueTitle').textContent = mode === 'whole' ? `ลบใบเบิก #${viewed.header.outno} ทั้งใบ` : `ลบ ${item.drugName} จากใบเบิก #${viewed.header.outno}`;
  $('#deleteIssueBody').innerHTML = '<div class="empty compact">กำลังตรวจสอบยอดคลังใหญ่และคลังย่อย…</div>';
  $('#confirmDeleteIssue').disabled = true;
  dialog.showModal();
  try {
    const query = new URLSearchParams({ runNo: spec.runNo, mode: spec.mode });
    if (item) { query.set('drugCode', item.drugCode); query.set('dateExpire', item.dateExpire); }
    const { result } = await api(`/api/issues/${viewed.header.outno}/delete-check?${query}`);
    state.pendingDelete.check = result;
    $('#deleteIssueBody').innerHTML = renderIssueDeletePreview(result, viewed);
    $('#confirmDeleteIssue').disabled = !result.canDelete;
  } catch (error) {
    $('#deleteIssueBody').innerHTML = `<div class="delete-blocked">${escapeHtml(error.message)}</div>`;
  }
}

async function loadSettings() {
  try {
    const { settings } = await api('/api/settings');
    Object.entries(settings).forEach(([key, value]) => {
      const field = $(`[name="${key}"]`);
      if (field) field.value = value;
    });
  } catch (error) { toast(error.message, true); }
}

function settingsPayload() {
  return Object.fromEntries(new FormData($('#settingsForm')).entries());
}

function route() {
  const name = location.hash.slice(1) || 'stock';
  document.querySelectorAll('.page').forEach((el) => el.classList.add('hidden'));
  const page = $(`#${name}Page`) || $('#stockPage');
  page.classList.remove('hidden');
  document.querySelectorAll('[data-route]').forEach((el) => el.classList.toggle('active', el.dataset.route === name));
  if (name === 'history') loadHistory();
  if (name === 'settings') loadSettings();
}

$('#stockList').addEventListener('change', (event) => {
  const key = event.target.dataset.rowQty;
  if (!key) return;
  const row = state.stock.find((item) => lotKey(item) === key);
  const quantity = Math.max(0, Math.min(Number(row.availableRemain ?? row.remain), Number(event.target.value) || 0));
  const sameExpiryConflict = quantity > 0 && [...state.cart.values()].some((item) => item.drugcode === row.drugcode
    && item.dateexpire === row.dateexpire && lotKey(item) !== key);
  if (sameExpiryConflict) {
    event.target.value = 0;
    toast(`เลือกรหัสยา ${row.drugcode} หลายล็อตได้เมื่อวันหมดอายุต่างกันเท่านั้น`, true);
    renderStock();
    return;
  }
  event.target.value = quantity;
  if (quantity === 0) state.cart.delete(key);
  else state.cart.set(key, { ...row, packUnitInput: state.cart.get(key)?.packUnitInput || row.outerunitdefault || row.packunit || '', quantityPacks: quantity });
  renderCart();
  renderStock();
  markDraftDirty();
});
$('#stockList').addEventListener('click', async (event) => {
  const button = event.target.closest('[data-movements]');
  if (!button) return;
  const key = button.dataset.movements;
  if (state.openMovements.has(key)) {
    state.openMovements.delete(key);
    renderStock();
    return;
  }
  state.openMovements.add(key);
  renderStock();
  if (state.lotMovements.has(key)) return;
  const row = state.stock.find((item) => lotKey(item) === key);
  try {
    const query = new URLSearchParams({ drugCode: row.drugcode, lotNo: row.lotno || '', dateExpire: row.dateexpire, packAmount: row.packamount, asOf: $('#outDate').value || today });
    const { result } = await api(`/api/lot-movements?${query}`);
    state.lotMovements.set(key, result);
  } catch (error) {
    state.lotMovements.set(key, { error: error.message });
  }
  renderStock();
});
$('#cartList').addEventListener('click', (event) => {
  if (event.target.dataset.remove) { state.cart.delete(event.target.dataset.remove); renderCart(); renderStock(); markDraftDirty(); }
});
$('#cartList').addEventListener('input', (event) => {
  if (event.target.dataset.packUnit) {
    state.cart.get(event.target.dataset.packUnit).packUnitInput = event.target.value;
    markDraftDirty();
  }
});
$('#searchInput').addEventListener('input', renderStock);
$('#toggleCatalog').addEventListener('click', () => {
  const panel = $('#catalogPanel');
  const open = panel.classList.contains('hidden');
  panel.classList.toggle('hidden', !open);
  $('#toggleCatalog').setAttribute('aria-expanded', String(open));
  $('#toggleCatalog').textContent = open ? 'ซ่อนรายการคลังยา' : 'แสดงรายการคลังยา';
  if (open) $('#searchInput').focus();
});
$('#refreshStock').addEventListener('click', loadStock);
$('#refreshHistory').addEventListener('click', loadHistory);
$('#historyBody').addEventListener('click', (event) => {
  const button = event.target.closest('[data-view-issue]');
  if (button) openIssueDetails(button.dataset.viewIssue, button.dataset.runNo);
});
$('#deleteWholeIssue').addEventListener('click', () => prepareIssueDelete('whole'));
$('#issueDetailBody').addEventListener('click', (event) => {
  const button = event.target.closest('[data-delete-drug]');
  if (button) prepareIssueDelete('item', { drugCode: button.dataset.deleteDrug, dateExpire: button.dataset.deleteExpire, drugName: button.dataset.deleteName });
});
$('#cancelDeleteIssue').addEventListener('click', () => { $('#deleteIssueDialog').close(); state.pendingDelete = null; });
$('#confirmDeleteIssue').addEventListener('click', async () => {
  const pending = state.pendingDelete;
  const viewed = state.viewedIssue;
  if (!pending || !pending.check?.canDelete || !viewed) return;
  const button = $('#confirmDeleteIssue');
  button.disabled = true; button.textContent = 'กำลังลบ…';
  try {
    const payload = { runNo: pending.runNo, mode: pending.mode, drugCode: pending.drugCode, dateExpire: pending.dateExpire };
    const { result } = await api(`/api/issues/${viewed.header.outno}`, { method: 'DELETE', body: JSON.stringify(payload) });
    $('#deleteIssueDialog').close(); $('#issueDetailDialog').close();
    state.pendingDelete = null; state.viewedIssue = null;
    toast(result.deletedHeader ? `ลบใบเบิก #${result.outNo} และรายการคลังย่อยแล้ว` : `ลบ ${result.deletedItems} รายการแล้ว`);
    await Promise.all([loadHistory(), loadStock(), loadNextDocument()]);
  } catch (error) { toast(error.message, true); }
  finally { button.textContent = 'ยืนยันลบ'; button.disabled = false; }
});
$('#statusButton').addEventListener('click', checkStatus);
$('#issueType').addEventListener('change', () => { updateIssueTypeUI(); markDraftDirty(); });
$('#outDate').addEventListener('change', async () => {
  if (state.cart.size) {
    state.cart.clear();
    renderCart();
    toast('เปลี่ยนวันที่แล้ว ระบบล้างรายการเดิมและคำนวณยอดใหม่');
  }
  await loadStock();
  markDraftDirty();
});
$('#saveDraft').addEventListener('click', saveDraft);
$('#clearDraft').addEventListener('click', async () => {
  localStorage.removeItem(DRAFT_KEY);
  state.cart.clear();
  $('#realNo').value = '';
  $('#companyName').value = '';
  $('#remark').value = '';
  $('#issueType').value = '';
  updateIssueTypeUI();
  $('#outDate').value = today;
  $('#draftStatus').textContent = 'ยังไม่ได้บันทึกร่าง';
  $('#draftStatus').classList.remove('dirty');
  renderCart();
  await loadStock();
  toast('ล้างร่างแล้ว');
});
['realNo', 'companyName', 'remark'].forEach((id) => $(`#${id}`).addEventListener('input', markDraftDirty));

$('#issueForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const items = [...state.cart.values()];
  const issueType = $('#issueType').value;
  $('#confirmText').textContent = `${ISSUE_TYPES[issueType]} ${items.length} รายการ รวม ${$('#totalUnits').textContent} หน่วยย่อย ให้ ${$('#companyName').value} ใช่หรือไม่`;
  const dialog = $('#confirmDialog');
  dialog.showModal();
  if (await new Promise((resolve) => dialog.addEventListener('close', () => resolve(dialog.returnValue === 'confirm'), { once: true }))) {
    const button = $('#submitIssue');
    button.disabled = true; button.textContent = 'กำลังบันทึก…';
    try {
      const payload = {
        issueType, outDate: $('#outDate').value, realNo: $('#realNo').value,
        companyName: $('#companyName').value, remark: $('#remark').value,
        items: items.map((item) => ({ drugCode: item.drugcode, dateExpire: item.dateexpire, lotNo: item.lotno, packAmount: item.packamount, packUnit: item.packUnitInput, quantityPacks: item.quantityPacks })),
      };
      const { result } = await api('/api/issues', { method: 'POST', body: JSON.stringify(payload) });
      toast(result.issueType === '3' ? `บันทึกสำเร็จ ใบเบิก #${result.outNo} · ใบรับคลังนอก #${result.receiveNo}` : `บันทึกสำเร็จ ใบเบิก #${result.outNo} · ${ISSUE_TYPES[result.issueType]}`);
      localStorage.removeItem(DRAFT_KEY);
      $('#draftStatus').textContent = 'ยังไม่ได้บันทึกร่าง';
      $('#draftStatus').classList.remove('dirty');
      state.cart.clear(); renderCart(); event.target.reset(); $('#outDate').value = today; updateIssueTypeUI(); await Promise.all([loadStock(), loadNextDocument()]);
    } catch (error) { toast(error.message, true); }
    finally { updateIssueTypeUI(); }
  }
});

$('#testSettings').addEventListener('click', async () => {
  const button = $('#testSettings'); button.disabled = true; button.textContent = 'กำลังทดสอบ…';
  try {
    const { result } = await api('/api/settings/test', { method: 'POST', body: JSON.stringify(settingsPayload()) });
    toast(`เชื่อมต่อสำเร็จ JHCIS ${result.jhcis.version} และ Laragon ${result.mapping.database}`);
  }
  catch (error) { toast(error.message, true); }
  finally { button.disabled = false; button.textContent = 'ทดสอบการเชื่อมต่อ'; }
});

$('#settingsForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    const data = await api('/api/settings', { method: 'POST', body: JSON.stringify(settingsPayload()) });
    toast(data.restartRequired ? 'บันทึกแล้ว กรุณาปิดและเปิดเว็บใหม่เพื่อเปลี่ยน IP/พอร์ตเว็บ' : 'บันทึกและเชื่อมต่อสำเร็จ');
    await checkStatus(); await Promise.all([loadStock(), loadNextDocument()]);
  } catch (error) { toast(error.message, true); }
});

window.addEventListener('hashchange', route);
route(); checkStatus(); updateIssueTypeUI(); restoreDraft(); loadNextDocument();
