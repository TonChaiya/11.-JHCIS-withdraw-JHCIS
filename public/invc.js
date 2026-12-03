const INVC_STATUS = {
  READY: ['พร้อมเบิก', 'ready'],
  UNMAPPED: ['ไม่พบรหัสจับคู่', 'blocked'],
  INACTIVE_DRUG: ['รหัสยาปิดใช้งาน', 'blocked'],
  INVALID_QTY: ['จำนวนไม่ถูกต้อง', 'blocked'],
  NOT_DIVISIBLE: ['จำนวนไม่ลงกล่อง', 'warning'],
  NO_STOCK: ['ไม่มีล็อตพร้อมจ่าย', 'blocked'],
  INSUFFICIENT_STOCK: ['สต็อกไม่พอ', 'blocked'],
  PACK_DATA_CONFLICT: ['ขนาดบรรจุขัดแย้ง', 'blocked'],
  SAME_EXPIRY_LOT_CONFLICT: ['ล็อตวันหมดอายุซ้ำ', 'blocked'],
};

function calculateInvcItem(item) {
  const quantity = Number(item.qtySmall);
  if (!Number.isInteger(quantity) || quantity <= 0) {
    return { ...item, qtySmall: quantity, allocations: [], status: 'INVALID_QTY', message: 'QTY_DISP รวมต้องเป็นจำนวนเต็มมากกว่า 0' };
  }
  if (!item.mapping) return { ...item, allocations: [], status: 'UNMAPPED', message: `ไม่พบ mapping ของ ${(item.workingCodes || []).join(', ')}` };
  if (String(item.mapping.mapActive) !== '1' || String(item.mapping.drugflag) !== '1') return { ...item, allocations: [], status: 'INACTIVE_DRUG', message: `${item.mapping.drugcode} ถูกปิดใช้งาน` };
  if (!Number.isInteger(Number(item.packAmount)) || Number(item.packAmount) <= 0 || !item.eligibleLots?.length) return item;
  const packAmount = Number(item.packAmount);
  if (quantity % packAmount !== 0) {
    return {
      ...item, qtySmall: quantity, allocations: [], status: 'NOT_DIVISIBLE',
      suggestedLower: Math.floor(quantity / packAmount) * packAmount,
      suggestedUpper: Math.ceil(quantity / packAmount) * packAmount,
      message: `${quantity.toLocaleString('th-TH')} หารขนาดบรรจุ ${packAmount.toLocaleString('th-TH')} ไม่ลงตัว`,
    };
  }
  const packsRequired = quantity / packAmount;
  const byExpiry = new Map();
  item.eligibleLots.forEach((lot) => {
    const existing = byExpiry.get(lot.dateexpire);
    if (!existing || Number(lot.availableRemain) > Number(existing.availableRemain)) byExpiry.set(lot.dateexpire, lot);
  });
  const lots = [...byExpiry.values()].sort((a, b) => String(a.dateexpire).localeCompare(String(b.dateexpire)) || String(a.lotno || '').localeCompare(String(b.lotno || ''), 'th', { numeric: true }));
  const usableCapacity = lots.reduce((sum, lot) => sum + Number(lot.availableRemain), 0);
  const totalCapacity = item.eligibleLots.reduce((sum, lot) => sum + Number(lot.availableRemain), 0);
  if (usableCapacity < packsRequired) {
    const collision = totalCapacity >= packsRequired;
    return {
      ...item, qtySmall: quantity, packsRequired, allocations: [],
      status: collision ? 'SAME_EXPIRY_LOT_CONFLICT' : 'INSUFFICIENT_STOCK',
      availablePacks: usableCapacity,
      availableSmall: usableCapacity * packAmount,
      message: collision ? 'ต้องใช้หลายล็อตที่หมดอายุวันเดียวกัน' : `มีเพียง ${(usableCapacity * packAmount).toLocaleString('th-TH')} หน่วยย่อย`,
    };
  }
  let remaining = packsRequired;
  const allocations = [];
  lots.forEach((lot) => {
    if (remaining <= 0) return;
    const quantityPacks = Math.min(remaining, Number(lot.availableRemain));
    if (quantityPacks > 0) allocations.push({ ...lot, quantityPacks });
    remaining -= quantityPacks;
  });
  return { ...item, qtySmall: quantity, packsRequired, allocations, status: 'READY', message: `พร้อมเบิก ${packsRequired.toLocaleString('th-TH')} ${item.lotUnitName || 'หน่วยใหญ่'}` };
}

function renderInvcAllocation(lot) {
  const expired = lot.isExpired === true ? ' <span class="import-status blocked">หมดอายุ</span>' : '';
  return `Lot ${escapeHtml(lot.lotno || '-')} · ${escapeHtml(lot.dateexpire)}${expired} · ${Number(lot.quantityPacks).toLocaleString('th-TH')} ${escapeHtml(lot.lotunitname || lot.lotunit || 'หน่วยใหญ่')}`;
}

function renderInvcPreview() {
  const preview = state.invcPreview;
  if (!preview) return;
  const items = preview.items;
  const blocked = items.filter((item) => item.status !== 'READY');
  const ready = items.length - blocked.length;
  $('#invcPreviewTitle').textContent = `${preview.fileName} · ${preview.sourceRowCount} แถว → ${items.length} รายการรวม`;
  $('#invcPreviewSummary').textContent = `พร้อม ${ready} รายการ · ต้องแก้ไขหรือลบ ${blocked.length} รายการ · วันที่ตรวจสต็อก ${preview.outDate}`;
  $('#invcBlockedNotice').classList.toggle('hidden', blocked.length === 0);
  const unmappedCount = items.filter((item) => item.status === 'UNMAPPED').length;
  $('#invcBlockedNotice').innerHTML = blocked.length ? `<strong>ยังดำเนินการต่อไม่ได้</strong><span>${unmappedCount ? `พบรหัสที่ยังไม่จับคู่ ${unmappedCount} รายการ ต้องจับคู่ให้ครบก่อน · ` : ''}แก้รายการที่มีปัญหาให้เรียบร้อย (${blocked.length} รายการ)</span>` : '';
  $('#applyInvcItems').disabled = !items.length || blocked.length > 0;
  $('#invcPreviewBody').innerHTML = items.map((item, index) => {
    const status = INVC_STATUS[item.status] || [item.status, 'blocked'];
    const mapping = item.mapping || {};
    const lots = item.allocations?.length
      ? item.allocations.map(renderInvcAllocation).join('<br>')
      : escapeHtml(item.message || '-');
    const suggestion = item.status === 'NOT_DIVISIBLE' ? `<small>ค่าที่ลงตัวใกล้เคียง ${Number(item.suggestedLower).toLocaleString('th-TH')} หรือ ${Number(item.suggestedUpper).toLocaleString('th-TH')}</small>` : '';
    return `<tr class="import-status-${status[1]}">
      <td><strong>${escapeHtml((item.workingCodes || []).join(', ') || '-')}</strong><small>${escapeHtml(mapping.drugcode || 'ยังไม่จับคู่')}</small>${item.sourceRows?.length > 1 ? `<em>รวม ${item.sourceRows.length} แถวจาก Excel</em>` : ''}</td>
      <td>${escapeHtml(mapping.drugname || mapping.map_name || '-')}</td>
      <td><input class="import-qty" type="number" min="1" step="1" value="${Number.isFinite(Number(item.qtySmall)) ? Number(item.qtySmall) : ''}" data-invc-qty="${index}">${suggestion}</td>
      <td>${item.packAmount ? `${Number(item.packAmount).toLocaleString('th-TH')} ${escapeHtml(item.packUnitName || 'หน่วยย่อย')}` : '-'}</td>
      <td>${lots}</td>
      <td><span class="import-status ${status[1]}">${escapeHtml(status[0])}</span><small>${escapeHtml(item.message || '')}</small></td>
      <td>${item.status === 'UNMAPPED'
    ? `<button class="match-drug-button" type="button" data-map-invc="${index}">จับคู่ยานี้</button>`
    : `<button class="danger-link" type="button" data-invc-remove="${index}">ลบ</button>`}</td>
    </tr>`;
  }).join('');
}

function showUnmappedWarning(items) {
  const unmapped = items.filter((item) => item.status === 'UNMAPPED');
  if (!unmapped.length) {
    closeModal('unmappedWarningModal');
    return;
  }
  $('#unmappedWarningList').innerHTML = unmapped.map((item) => {
    const index = items.indexOf(item);
    return `<div class="unmapped-item"><div><strong>WORKING_CODE ${escapeHtml((item.workingCodes || []).join(', ') || '-')}</strong><span>แถว Excel ${escapeHtml((item.sourceRows || []).join(', '))} · QTY_DISP รวม ${Number(item.qtySmall || 0).toLocaleString('th-TH')}</span></div><button class="primary" type="button" data-map-invc="${index}">จับคู่ยา</button></div>`;
  }).join('');
  openModal('unmappedWarningModal');
}

async function loadMappingStats() {
  if (!$('#mappingStats')) return;
  $('#mappingStats').textContent = 'กำลังตรวจสอบตาราง web_drug_code_map…';
  try {
    const { result } = await api('/api/code-map/stats');
    $('#mappingStats').innerHTML = `<strong>${result.total.toLocaleString('th-TH')}</strong><span>รหัสที่จับคู่ · Laragon ${escapeHtml(result.host)}:${Number(result.port)} / ${escapeHtml(result.database)} · เปิดใช้ ${result.active.toLocaleString('th-TH')} · ยา JHCIS ปิดใช้ ${result.inactiveDrug.toLocaleString('th-TH')} · ไม่พบรหัส ${result.missing.toLocaleString('th-TH')}</span>`;
  } catch (error) { $('#mappingStats').textContent = error.message; }
}

function openModal(id) {
  const modal = document.getElementById(id);
  if (!modal) return;
  modal.classList.remove('hidden');
  document.body.classList.add('modal-open');
}

function closeModal(id) {
  const modal = document.getElementById(id);
  if (!modal) return;
  modal.classList.add('hidden');
  if (!document.querySelector('.modal-backdrop:not(.hidden)')) document.body.classList.remove('modal-open');
}

function mappingActionLabel(action) {
  return { create: 'เพิ่มใหม่', update: 'แก้ไข', unchanged: 'ข้อมูลเดิม' }[action] || action;
}

function formatMappingDate(value) {
  if (!value) return '-';
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toLocaleString('th-TH');
}

function renderMappingList(rows) {
  const body = $('#mappingListBody');
  if (!rows.length) {
    body.innerHTML = '<tr><td colspan="6" class="empty compact">ไม่พบรายการจับคู่</td></tr>';
    return;
  }
  body.innerHTML = rows.map((row) => `<tr>
    <td><strong>${escapeHtml(row.workingCode)}</strong></td>
    <td><strong>${escapeHtml(row.drugCode)}</strong></td>
    <td>${escapeHtml(row.name || '-')}</td>
    <td><span class="import-status ${row.active ? 'ready' : 'blocked'}">${row.active ? 'เปิดใช้' : 'ปิดใช้'}</span></td>
    <td><small>${escapeHtml(formatMappingDate(row.updatedAt))}</small></td>
    <td class="mapping-row-actions"><button type="button" data-edit-mapping="${escapeHtml(row.workingCode)}">แก้ไข</button><button class="danger-link" type="button" data-delete-mapping="${escapeHtml(row.workingCode)}">ลบ</button></td>
  </tr>`).join('');
}

async function loadMappings() {
  const search = $('#mappingSearch').value.trim();
  $('#mappingListBody').innerHTML = '<tr><td colspan="6">กำลังโหลดรายการ…</td></tr>';
  try {
    const { rows } = await api(`/api/code-map?search=${encodeURIComponent(search)}`);
    state.codeMaps = rows;
    renderMappingList(rows);
  } catch (error) {
    $('#mappingListBody').innerHTML = `<tr><td colspan="6" class="mapping-load-error">${escapeHtml(error.message)}</td></tr>`;
  }
}

function showMappingForm(row = null, returnToInvc = false) {
  state.mappingReturnToInvc = returnToInvc;
  const isExistingMapping = Boolean(row?.drugCode);
  $('#mappingFormTitle').textContent = isExistingMapping ? 'แก้ไขคู่ยา' : 'เพิ่มคู่ยา';
  $('#originalWorkingCode').value = isExistingMapping ? row.workingCode : '';
  $('#mappingWorkingCode').value = row?.workingCode || '';
  $('#mappingDrugCode').value = row?.drugCode || '';
  $('#mappingName').value = row?.name || '';
  $('#mappingActive').checked = row ? Boolean(row.active) : true;
  openModal('mappingFormModal');
  $('#mappingWorkingCode').focus();
}

function showMappingForInvcItem(index) {
  const item = state.invcPreview?.items?.[Number(index)];
  const workingCode = item?.workingCodes?.[0] || '';
  if (!workingCode) return;
  closeModal('unmappedWarningModal');
  showMappingForm({ workingCode, drugCode: '', name: '', active: true }, true);
  $('#mappingDrugCode').focus();
}

async function previewInvcFile(file, showWarning = true) {
  const form = new FormData();
  form.append('file', file);
  form.append('outDate', $('#outDate').value || today);
  const { result } = await api('/api/invc/preview', { method: 'POST', body: form });
  state.invcPreview = result;
  state.invcSourceFile = file;
  $('#invcPreviewPanel').classList.remove('hidden');
  renderInvcPreview();
  if (showWarning) showUnmappedWarning(result.items);
  return result;
}

function renderMappingPreview(preview) {
  $('#mappingPreviewTitle').textContent = `${preview.fileName} · ${preview.total.toLocaleString('th-TH')} รายการ`;
  $('#mappingPreviewSummary').textContent = `เพิ่มใหม่ ${preview.createCount.toLocaleString('th-TH')} · แก้ไข ${preview.updateCount.toLocaleString('th-TH')} · ข้อมูลเดิม ${preview.unchangedCount.toLocaleString('th-TH')}`;
  $('#mappingPreviewBody').innerHTML = preview.items.map((row) => `<tr>
    <td>${Number(row.rowNo).toLocaleString('th-TH')}</td>
    <td><span class="import-status ${row.action === 'create' ? 'ready' : 'warning'}">${escapeHtml(mappingActionLabel(row.action))}</span>${row.previousDrugCode && row.previousDrugCode !== row.drugCode ? `<small>เดิม ${escapeHtml(row.previousDrugCode)}</small>` : ''}</td>
    <td><strong>${escapeHtml(row.workingCode)}</strong></td>
    <td><strong>${escapeHtml(row.drugCode)}</strong></td>
    <td>${escapeHtml(row.jhcisDrugName || row.name || '-')}</td>
    <td><span class="import-status ${row.drugActive ? 'ready' : 'blocked'}">${row.drugActive ? 'เปิดใช้' : 'JHCIS ปิดใช้'}</span></td>
  </tr>`).join('');
  openModal('mappingPreviewModal');
}

$('#invcImportForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const file = $('#invcFile').files[0];
  if (!file) return;
  const button = $('#previewInvc');
  button.disabled = true; button.textContent = 'กำลังอ่านและตรวจสต็อก…';
  try {
    await previewInvcFile(file, true);
    $('#invcPreviewPanel').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (error) { toast(error.message, true); }
  finally { button.disabled = false; button.textContent = 'อ่านและตรวจสอบไฟล์'; }
});

$('#mappingImportForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const file = $('#mappingFile').files[0];
  if (!file) return;
  const button = $('#importMapping');
  button.disabled = true; button.textContent = 'กำลังตรวจสอบ…';
  try {
    const form = new FormData(); form.append('file', file);
    const { result } = await api('/api/code-map/preview', { method: 'POST', body: form });
    state.mappingPreview = result;
    renderMappingPreview(result);
  } catch (error) { toast(error.message, true); }
  finally { button.disabled = false; button.textContent = 'ตรวจสอบไฟล์ก่อนบันทึก'; }
});

$('#confirmMappingImport').addEventListener('click', async () => {
  const preview = state.mappingPreview;
  if (!preview?.items?.length) return;
  const button = $('#confirmMappingImport');
  button.disabled = true; button.textContent = 'กำลังบันทึก…';
  try {
    const rows = preview.items.map((row) => ({
      workingCode: row.workingCode, drugCode: row.drugCode, name: row.name,
      active: row.active, rowNo: row.rowNo,
    }));
    const { result } = await api('/api/code-map/import', {
      method: 'POST', body: JSON.stringify({ rows, fileName: preview.fileName }),
    });
    closeModal('mappingPreviewModal');
    state.mappingPreview = null;
    $('#mappingImportForm').reset();
    toast(`บันทึกคู่ยาสำเร็จ ${result.imported.toLocaleString('th-TH')} รายการ`);
    await Promise.all([loadMappingStats(), loadMappings()]);
  } catch (error) { toast(error.message, true); }
  finally { button.disabled = false; button.textContent = 'ยืนยันบันทึกทั้งหมด'; }
});

$('#addMapping').addEventListener('click', () => showMappingForm());
$('#refreshMappings').addEventListener('click', loadMappings);

let mappingSearchTimer;
$('#mappingSearch').addEventListener('input', () => {
  clearTimeout(mappingSearchTimer);
  mappingSearchTimer = setTimeout(loadMappings, 250);
});

$('#mappingListBody').addEventListener('click', async (event) => {
  const editCode = event.target.dataset.editMapping;
  const deleteCode = event.target.dataset.deleteMapping;
  if (editCode) {
    const row = (state.codeMaps || []).find((item) => item.workingCode === editCode);
    if (row) showMappingForm(row);
    return;
  }
  if (!deleteCode || !window.confirm(`ยืนยันลบคู่ยา WORKING_CODE ${deleteCode}?`)) return;
  try {
    await api(`/api/code-map/${encodeURIComponent(deleteCode)}`, { method: 'DELETE' });
    toast(`ลบคู่ยา ${deleteCode} แล้ว`);
    await Promise.all([loadMappingStats(), loadMappings()]);
  } catch (error) { toast(error.message, true); }
});

$('#mappingForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const original = $('#originalWorkingCode').value.trim();
  const payload = {
    workingCode: $('#mappingWorkingCode').value.trim(),
    drugCode: $('#mappingDrugCode').value.trim(),
    name: $('#mappingName').value.trim(),
    active: $('#mappingActive').checked ? '1' : '0',
  };
  const button = $('#saveMapping');
  button.disabled = true; button.textContent = 'กำลังบันทึก…';
  try {
    await api(original ? `/api/code-map/${encodeURIComponent(original)}` : '/api/code-map', {
      method: original ? 'PUT' : 'POST', body: JSON.stringify(payload),
    });
    const shouldRecheckInvc = Boolean(state.mappingReturnToInvc && state.invcSourceFile);
    state.mappingReturnToInvc = false;
    closeModal('mappingFormModal');
    toast(original ? 'แก้ไขคู่ยาแล้ว' : 'เพิ่มคู่ยาแล้ว');
    await Promise.all([loadMappingStats(), loadMappings()]);
    if (shouldRecheckInvc) {
      toast('บันทึกคู่ยาแล้ว กำลังตรวจไฟล์ disp_Import ใหม่');
      await previewInvcFile(state.invcSourceFile, true);
    }
  } catch (error) { toast(error.message, true); }
  finally { button.disabled = false; button.textContent = 'บันทึกคู่ยา'; }
});

document.querySelectorAll('[data-close-modal]').forEach((button) => {
  button.addEventListener('click', () => closeModal(button.dataset.closeModal));
});

document.querySelectorAll('.modal-backdrop').forEach((modal) => {
  modal.addEventListener('click', (event) => { if (event.target === modal) closeModal(modal.id); });
});

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  document.querySelectorAll('.modal-backdrop:not(.hidden)').forEach((modal) => closeModal(modal.id));
});

$('#invcPreviewBody').addEventListener('change', (event) => {
  const index = event.target.dataset.invcQty;
  if (index === undefined) return;
  const item = state.invcPreview.items[Number(index)];
  item.qtySmall = Number(event.target.value);
  item.errors = [];
  state.invcPreview.items[Number(index)] = calculateInvcItem(item);
  renderInvcPreview();
});

$('#invcPreviewBody').addEventListener('click', (event) => {
  const mappingIndex = event.target.dataset.mapInvc;
  if (mappingIndex !== undefined) {
    showMappingForInvcItem(mappingIndex);
    return;
  }
  const index = event.target.dataset.invcRemove;
  if (index === undefined) return;
  state.invcPreview.items.splice(Number(index), 1);
  renderInvcPreview();
});

$('#unmappedWarningList').addEventListener('click', (event) => {
  const index = event.target.dataset.mapInvc;
  if (index !== undefined) showMappingForInvcItem(index);
});

$('#applyInvcItems').addEventListener('click', () => {
  const preview = state.invcPreview;
  if (!preview || !preview.items.length || preview.items.some((item) => item.status !== 'READY')) return;
  if (state.cart.size && !window.confirm('ใบเบิกปัจจุบันมีรายการอยู่ ต้องการแทนที่ด้วยรายการจาก INVC หรือไม่')) return;
  state.cart.clear();
  preview.items.flatMap((item) => item.allocations).forEach((lot) => {
    state.cart.set(lotKey(lot), {
      ...lot,
      packUnitInput: lot.outerunitdefault || lot.packunitname || lot.packunit || '',
      quantityPacks: Number(lot.quantityPacks),
    });
  });
  if (!$('#issueType').value) $('#issueType').value = '3';
  const importNote = `นำเข้าจาก INVC ${preview.fileName}`;
  if (!$('#remark').value.includes(importNote)) $('#remark').value = [$('#remark').value, importNote].filter(Boolean).join(' · ').slice(0, 255);
  updateIssueTypeUI(); renderCart(); renderStock(); markDraftDirty(); saveDraft();
  location.hash = 'stock';
  toast(`นำ ${preview.items.length} รายการขึ้นใบเบิกแล้ว กรุณาตรวจสอบก่อนยืนยัน`);
});

function syncInvcPage() {
  if (location.hash === '#import') {
    $('#invcOutDate').textContent = $('#outDate').value || today;
    loadMappingStats();
    loadMappings();
  }
}

window.addEventListener('hashchange', syncInvcPage);
syncInvcPage();
