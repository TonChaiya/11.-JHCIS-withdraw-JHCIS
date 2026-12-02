state.outerStoreReport = null;
state.outerStoreTab = 'positive';
state.outerStoreCart = new Map();
let outerDrugType = '';
let outerReportRequest = 0;
let outerTraceRequest = 0;
let outerDisposalPending = false;
let outerConfirmation = null;
$('#outerDrugType').value = '';

function outerCategoryLabel() {
  return $('#outerDrugType').selectedOptions?.[0]?.textContent.trim() || outerDrugType;
}

function outerCategoryCurrent(drugType) {
  return drugType === outerDrugType && drugType === $('#outerDrugType').value;
}

function outerCartMatchesCategory() {
  const report = state.outerStoreReport;
  return Boolean(outerDrugType && outerCategoryCurrent(outerDrugType)
    && report?.filters.drugType === outerDrugType && state.outerStoreCart.size
    && [...state.outerStoreCart.values()].every(item => item.drugType === outerDrugType
      && report.rows.some(row => row.drugType === item.drugType && row.drugCode === item.drugCode)));
}

const outerMonthStart = `${today.slice(0, 7)}-01`;
$('#outerStartDate').value = outerMonthStart;
$('#outerEndDate').value = today;
$('#outerMonth').value = String(now.getMonth() + 1);
$('#outerBuddhistYear').value = String(now.getFullYear() + 543);
$('#outerEndDate').max = today;
$('#outerStartDate').max = today;
$('#outerDisposalDate').value = today;
$('#outerDisposalDate').max = today;

function localIsoDate(year, month, day) {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function applyOuterMonthRange(showMessage = true) {
  const month = Number($('#outerMonth').value);
  const buddhistYear = Number($('#outerBuddhistYear').value);
  const year = buddhistYear - 543;
  if (!Number.isInteger(month) || month < 1 || month > 12 || !Number.isInteger(buddhistYear) || buddhistYear < 2400 || buddhistYear > 2700) {
    if (showMessage) toast('กรุณาเลือกเดือนและปี พ.ศ. ให้ถูกต้อง', true);
    return false;
  }
  const firstDate = localIsoDate(year, month, 1);
  if (firstDate > today) {
    if (showMessage) toast('ไม่สามารถเลือกเดือนในอนาคตได้', true);
    return false;
  }
  const monthEnd = localIsoDate(year, month, new Date(year, month, 0).getDate());
  $('#outerStartDate').value = firstDate;
  $('#outerEndDate').value = monthEnd > today ? today : monthEnd;
  if (showMessage) toast(`เลือกเดือน ${$('#outerMonth').selectedOptions[0].textContent} พ.ศ. ${buddhistYear} แล้ว`);
  return true;
}

function outerNumber(value) {
  return Number(value || 0).toLocaleString('th-TH', { maximumFractionDigits: 2 });
}

function outerStatus(row) {
  if (Number(row.closingBalance) < 0) return 'negative';
  if (Number(row.closingBalance) === 0) return 'zero';
  return 'positive';
}

function renderOuterSummary() {
  const summary = state.outerStoreReport?.summary;
  $('#outerTotal').textContent = summary ? summary.total.toLocaleString('th-TH') : '—';
  $('#outerPositive').textContent = summary ? summary.positive.toLocaleString('th-TH') : '—';
  $('#outerZero').textContent = summary ? summary.zero.toLocaleString('th-TH') : '—';
  $('#outerNegative').textContent = summary ? summary.negative.toLocaleString('th-TH') : '—';
}

function outerOtherUsage(row) {
  const amount = Number(row.vaccine || 0) + Number(row.fp || 0) + Number(row.pregnancy || 0);
  return amount ? `<small>อื่น ๆ ${outerNumber(amount)}</small>` : '';
}

function renderOuterTabs() {
  document.querySelectorAll('[data-outer-tab]').forEach(button => {
    const active = button.dataset.outerTab === state.outerStoreTab;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
}

function renderOuterReport() {
  const report = state.outerStoreReport;
  if (!report || !outerCategoryCurrent(report.filters.drugType)) return;
  const search = $('#outerSearch').value.trim().toLocaleLowerCase('th');
  const rows = report.rows.filter((row) => outerStatus(row) === state.outerStoreTab
    && (!search || `${row.drugCode} ${row.drugName}`.toLocaleLowerCase('th').includes(search)));
  renderOuterTabs();
  const labels = { positive: 'พร้อมจำหน่าย', zero: 'ยอดเป็นศูนย์', negative: 'รายการติดลบ' };
  $('#outerReportNotice').textContent = `${outerCategoryLabel()} · ${labels[state.outerStoreTab]} ${rows.length.toLocaleString('th-TH')} รายการ · ยอด ณ ${report.endDate} · ยอดยกมาคำนวณก่อน ${report.startDate}`;
  $('#outerReportBody').innerHTML = rows.length ? rows.map((row) => {
    const status = outerStatus(row);
    const selected = state.outerStoreCart.get(row.drugCode);
    const max = Math.floor(Number(row.availableToDispose || 0));
    const control = row.openingBalanceMissing
      ? `<small role="note">ไม่พบยอดตั้งต้นของหน่วยบริการนี้ · จำหน่ายไม่ได้</small><button class="outer-trace-button" type="button" data-outer-trace="${escapeHtml(row.drugCode)}">ดูรายละเอียด</button>`
      : status === 'positive'
      ? `<div class="outer-qty-control"><input type="number" min="1" max="${max}" step="1" value="${selected?.amount ?? max}" data-outer-qty="${escapeHtml(row.drugCode)}" ${max < 1 ? 'disabled' : ''}><button type="button" data-outer-add="${escapeHtml(row.drugCode)}" ${max < 1 ? 'disabled' : ''}>${selected ? 'ปรับจำนวน' : 'เลือก'}</button></div>${Number(row.currentBalance) < Number(row.closingBalance) ? `<small>ยอดปลายช่วง ${outerNumber(row.closingBalance)} · จำหน่ายได้จริง ${outerNumber(row.currentBalance)}</small>` : '<small>ใส่ยอดคงเหลือให้อัตโนมัติ</small>'}`
      : status === 'negative' ? `<button class="outer-trace-button" type="button" data-outer-trace="${escapeHtml(row.drugCode)}">ตรวจสอบสาเหตุ</button>` : '<small>ไม่มีจำนวนให้จำหน่าย</small>';
    return `<tr class="${status}-row${selected ? ' outer-selected-row' : ''}">
      <td><strong class="outer-drug-name">${escapeHtml(row.drugName)}</strong><small class="outer-drug-code">รหัส ${escapeHtml(row.drugCode)}</small><small>หน่วย: ${escapeHtml(row.unitName)}</small></td>
      <td class="number">${outerNumber(row.openingBalance)}</td>
      <td class="number outer-event-in">+${outerNumber(row.received)}</td>
      <td class="number outer-event-out">-${outerNumber(row.visit)}${outerOtherUsage(row)}</td>
      <td class="number ${Number(row.loan) >= 0 ? 'outer-event-out' : 'outer-event-in'}">${Number(row.loan) >= 0 ? '-' : '+'}${outerNumber(Math.abs(Number(row.loan)))}</td>
      <td class="number"><strong>${outerNumber(row.closingBalance)}</strong><small>ปัจจุบัน ${outerNumber(row.currentBalance)}</small></td>
      <td>${control}</td>
    </tr>`;
  }).join('') : `<tr class="outer-state-row"><td colspan="7" class="empty compact">${report.rows.length ? 'ไม่พบรายการในหมวดนี้' : 'ไม่มีรายการเปิดใช้งานในประเภทที่เลือก'}</td></tr>`;
}

function renderOuterCart() {
  const items = [...state.outerStoreCart.values()];
  $('#outerCartCount').textContent = items.length;
  $('#outerCartCategory').textContent = outerDrugType ? outerCategoryLabel() : '';
  $('#outerCartEmpty').classList.toggle('hidden', items.length > 0);
  $('#outerCartList').innerHTML = items.map((item) => `<div class="outer-cart-item"><div><strong>${escapeHtml(item.drugName)}</strong><small>${escapeHtml(item.drugCode)} · ${outerNumber(item.amount)} ${escapeHtml(item.unitName)}</small></div><button type="button" data-outer-remove="${escapeHtml(item.drugCode)}">ลบ</button></div>`).join('');
  $('#outerCartTotal').textContent = items.reduce((sum, item) => sum + Number(item.amount), 0).toLocaleString('th-TH');
  $('#previewOuterDisposal').disabled = !outerCartMatchesCategory();
}

async function loadOuterStoreReport() {
  const drugType = outerDrugType;
  if (!drugType) return;
  const request = ++outerReportRequest;
  const button = $('#loadOuterReport');
  button.disabled = true;
  button.textContent = 'กำลังคำนวณยอด…';
  $('#outerReportBody').innerHTML = '<tr class="outer-state-row outer-state-loading"><td colspan="7" class="empty compact" role="status">กำลังอ่านยอดรับ–จ่ายจาก JHCIS…</td></tr>';
  try {
    const query = new URLSearchParams({ drugType, startDate: $('#outerStartDate').value, endDate: $('#outerEndDate').value });
    const { result } = await api(`/api/outer-store/report?${query}`);
    if (request !== outerReportRequest || !outerCategoryCurrent(drugType)) return;
    if (result.filters.drugType !== drugType || result.rows.some(row => row.drugType !== drugType)) {
      state.outerStoreReport = null;
      state.outerStoreCart.clear();
      outerConfirmation = null;
      renderOuterSummary();
      renderOuterCart();
      $('#outerReportNotice').textContent = 'ประเภทรายงานไม่ตรงกับที่เลือก';
      throw new Error('ประเภทรายงานไม่ตรงกับที่เลือก');
    }
    state.outerStoreReport = result;
    state.outerStoreCart.clear();
    $('#outerStartDate').value = result.startDate;
    $('#outerStartDate').min = result.cutoff;
    $('#outerEndDate').min = result.cutoff;
    $('#outerDisposalDate').value = result.endDate;
    renderOuterSummary();
    renderOuterCart();
    renderOuterReport();
  } catch (error) {
    if (request !== outerReportRequest) return;
    $('#outerReportBody').innerHTML = `<tr class="outer-state-row outer-state-error"><td colspan="7" class="empty compact" role="alert">${escapeHtml(error.message)}</td></tr>`;
    toast(error.message, true);
  } finally {
    if (request === outerReportRequest) {
      button.disabled = outerDisposalPending || !outerDrugType;
      button.textContent = 'ดึงยอดคลังย่อย';
    }
  }
}

function outerEventLabel(type) {
  return {
    OPENING: 'ยอดตั้งต้น', RECEIVE: 'รับเข้าคลังย่อย', VISIT: 'จ่าย Visit',
    VACCINE: 'จ่ายวัคซีน', FP: 'จ่ายงาน FP', PREGNANCY: 'ตรวจครรภ์',
    LOAN_OUT: 'จำหน่าย/นำออก', LOAN_RETURN: 'รับคืน',
  }[type] || type;
}

function outerEventDetail(event) {
  if (['VISIT', 'VACCINE', 'FP', 'PREGNANCY'].includes(event.type)) return `Visit ${escapeHtml(event.documentNo)} · PID ${escapeHtml(event.pid || '-')} · ${escapeHtml(event.patientName || '-')} · ผู้สั่ง ${escapeHtml(event.doctor1 || '-')}`;
  if (event.type === 'RECEIVE') return `ใบรับ ${escapeHtml(event.documentNo)} · อ้างอิง ${escapeHtml(event.realNo || '-')} · Lot ${escapeHtml(event.lotno || '-')} · หมดอายุ ${escapeHtml(event.expiredate || '-')}`;
  if (event.type === 'LOAN_OUT' || event.type === 'LOAN_RETURN') return `เอกสาร ${escapeHtml(event.documentNo)} · ประเภท ${escapeHtml(event.loantype || '-')} · ${escapeHtml(event.remark || '-')}`;
  return escapeHtml(event.detail || `เอกสาร ${event.documentNo || '-'}`);
}

async function openOuterTrace(drugCode) {
  const drugType = outerDrugType;
  if (!drugType || !outerCategoryCurrent(drugType)
    || !state.outerStoreReport?.rows.some(row => row.drugCode === drugCode && row.drugType === drugType)) return;
  const request = ++outerTraceRequest;
  const dialog = $('#outerTraceDialog');
  $('#outerTraceTitle').textContent = `ตรวจสอบ ${drugCode}`;
  $('#outerTraceExplanation').textContent = 'กำลังตรวจสอบเส้นทางรับ–จ่าย…';
  $('#outerTraceBody').innerHTML = '<div class="empty compact">กำลังโหลด…</div>';
  if (!dialog.open) dialog.showModal();
  try {
    const query = new URLSearchParams({ drugType, startDate: $('#outerStartDate').value, endDate: $('#outerEndDate').value });
    const { result } = await api(`/api/outer-store/${encodeURIComponent(drugCode)}/trace?${query}`);
    if (request !== outerTraceRequest || !dialog.open || !outerCategoryCurrent(drugType)) return;
    if (result.drug.drugType !== drugType || result.row.drugType !== drugType
      || result.drug.drugCode !== drugCode || result.row.drugCode !== drugCode) throw new Error('รายการหรือประเภทไม่ตรงกับที่เลือก');
    $('#outerTraceTitle').textContent = `${result.drug.drugName} · รหัส ${result.drug.drugCode} · ${outerCategoryLabel()}`;
    $('#outerTraceExplanation').textContent = result.row.openingBalanceMissing
      ? `ไม่พบยอดตั้งต้นของหน่วยบริการนี้ · แสดงยอดโดยใช้ฐาน 0 และไม่อนุญาตให้จำหน่าย · ${result.explanation}`
      : result.explanation;
    const first = result.lastNegative || result.firstNegative;
    $('#outerTraceBody').innerHTML = `<div class="outer-trace-summary">
      <div><small>ยอดยกมา</small><strong>${outerNumber(result.row.openingBalance)}</strong></div>
      <div><small>รับในช่วง</small><strong>+${outerNumber(result.row.received)}</strong></div>
      <div><small>จ่าย/จำหน่ายในช่วง</small><strong>-${outerNumber(Number(result.row.visit) + Number(result.row.vaccine) + Number(result.row.fp) + Number(result.row.pregnancy) + Number(result.row.loan))}</strong></div>
      <div><small>ยอดปลายช่วง</small><strong>${outerNumber(result.row.closingBalance)}</strong></div>
    </div><div class="outer-table-wrap"><table class="outer-ledger"><thead><tr><th>วันที่</th><th>ประเภท</th><th>รายละเอียด/Visit</th><th>รับ–จ่าย</th><th>ยอดสะสม</th></tr></thead><tbody>${result.events.map((event) => {
      const isFirst = first && event.type === first.type && String(event.date) === String(first.date) && String(event.documentNo || '') === String(first.documentNo || '');
      return `<tr class="${isFirst ? 'first-negative' : ''} ${event.inRange ? '' : 'before-range'}"><td>${escapeHtml(event.date)}</td><td>${escapeHtml(outerEventLabel(event.type))}${isFirst ? '<small>จุดที่ทำให้ติดลบครั้งล่าสุด</small>' : ''}</td><td>${outerEventDetail(event)}</td><td class="number ${Number(event.amount) >= 0 ? 'outer-event-in' : 'outer-event-out'}">${Number(event.amount) >= 0 ? '+' : ''}${outerNumber(event.amount)}</td><td class="number"><strong>${outerNumber(event.runningBalance)}</strong></td></tr>`;
    }).join('')}</tbody></table></div>`;
  } catch (error) {
    if (request !== outerTraceRequest || !dialog.open) return;
    $('#outerTraceExplanation').textContent = 'ตรวจสอบไม่สำเร็จ';
    $('#outerTraceBody').innerHTML = `<div class="movement-error">${escapeHtml(error.message)}</div>`;
  }
}

function outerDisposalPayload() {
  return {
    drugType: outerDrugType,
    disposalDate: $('#outerDisposalDate').value,
    realNo: $('#outerRealNo').value.trim(),
    remark: $('#outerRemark').value.trim(),
    items: [...state.outerStoreCart.values()].map((item) => ({ drugCode: item.drugCode, amount: item.amount })),
  };
}

function showOuterConfirmation() {
  const payload = outerDisposalPayload();
  outerConfirmation = { payload, report: state.outerStoreReport };
  $('#outerConfirmTitle').textContent = `ยืนยันการจำหน่าย · ${outerCategoryLabel()}`;
  const items = [...state.outerStoreCart.values()];
  $('#outerConfirmBody').innerHTML = `<div class="outer-confirm-meta"><div><small>วันที่จำหน่าย</small><strong>${escapeHtml(payload.disposalDate)}</strong></div><div><small>เลขที่จริง</small><strong>${escapeHtml(payload.realNo || 'ใช้เลขระบบ')}</strong></div><div><small>หมายเหตุ</small><strong>${escapeHtml(payload.remark)}</strong></div></div><div class="outer-table-wrap"><table class="outer-confirm-table"><thead><tr><th>รายการ</th><th>รหัสยา</th><th>จำนวนจำหน่าย</th><th>คงเหลือหลังจำหน่าย</th></tr></thead><tbody>${items.map((item) => `<tr><td><strong class="outer-drug-name">${escapeHtml(item.drugName)}</strong></td><td><small class="outer-drug-code">${escapeHtml(item.drugCode)}</small></td><td class="number">${outerNumber(item.amount)} ${escapeHtml(item.unitName)}</td><td class="number">${outerNumber(Number(item.availableToDispose) - Number(item.amount))}</td></tr>`).join('')}</tbody></table></div>`;
  $('#outerConfirmDialog').showModal();
}

function syncOuterCategory() {
  const select = $('#outerDrugType');
  if (select.value === outerDrugType) return;
  if (outerDisposalPending || (state.outerStoreCart.size && !window.confirm('เปลี่ยนประเภทยาและล้างรายการที่เลือกไว้หรือไม่?'))) {
    select.value = outerDrugType;
    return;
  }
  outerDrugType = select.value;
  ++outerReportRequest;
  ++outerTraceRequest;
  outerConfirmation = null;
  state.outerStoreReport = null;
  state.outerStoreCart.clear();
  state.outerStoreTab = 'positive';
  renderOuterTabs();
  $('#outerReportBody').innerHTML = '';
  $('#outerSearch').value = '';
  $('#outerReportNotice').textContent = 'เลือกประเภทยาและช่วงวันที่ แล้วกดดึงยอดคลังย่อย';
  for (const id of ['#outerTraceDialog', '#outerConfirmDialog']) {
    const dialog = $(id);
    if (dialog.open) dialog.close();
  }
  $('#loadOuterReport').disabled = !outerDrugType;
  $('#loadOuterReport').textContent = 'ดึงยอดคลังย่อย';
  renderOuterSummary();
  renderOuterCart();
}
$('#outerDrugType').addEventListener('input', syncOuterCategory);
$('#outerDrugType').addEventListener('change', syncOuterCategory);
$('#outerReportForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  syncOuterCategory();
  if (!outerDisposalPending) await loadOuterStoreReport();
});
$('#applyOuterMonth').addEventListener('click', () => applyOuterMonthRange(true));
$('#outerMonth').addEventListener('change', () => applyOuterMonthRange(false));
$('#outerBuddhistYear').addEventListener('change', () => applyOuterMonthRange(false));
$('#outerSearch').addEventListener('input', renderOuterReport);
document.querySelector('.outer-tabs').addEventListener('click', (event) => {
  const button = event.target.closest('[data-outer-tab]');
  if (!button) return;
  state.outerStoreTab = button.dataset.outerTab;
  renderOuterTabs();
  renderOuterReport();
});
$('#outerReportBody').addEventListener('click', (event) => {
  const trace = event.target.closest('[data-outer-trace]');
  if (trace) { openOuterTrace(trace.dataset.outerTrace); return; }
  const add = event.target.closest('[data-outer-add]');
  if (!add) return;
  const row = state.outerStoreReport?.rows.find((item) => item.drugCode === add.dataset.outerAdd);
  if (!row || !outerCategoryCurrent(row.drugType) || row.openingBalanceMissing || outerDisposalPending) return;
  const input = [...document.querySelectorAll('[data-outer-qty]')].find((field) => field.dataset.outerQty === row.drugCode);
  if (!input) return;
  const amount = Number(input.value);
  const max = Math.floor(Number(row.availableToDispose || 0));
  if (!Number.isInteger(amount) || amount <= 0 || amount > max) {
    toast(`จำนวนต้องเป็น 1-${max.toLocaleString('th-TH')}`, true);
    return;
  }
  state.outerStoreCart.set(row.drugCode, { ...row, amount });
  renderOuterCart();
  renderOuterReport();
});
$('#outerCartList').addEventListener('click', (event) => {
  const button = event.target.closest('[data-outer-remove]');
  if (!button) return;
  state.outerStoreCart.delete(button.dataset.outerRemove);
  renderOuterCart();
  renderOuterReport();
});
$('#outerDisposalForm').addEventListener('submit', (event) => {
  event.preventDefault();
  if (!outerCartMatchesCategory() || outerDisposalPending) return;
  if (!$('#outerRemark').value.trim()) { toast('กรุณาระบุวัตถุประสงค์หรือหมายเหตุ', true); return; }
  showOuterConfirmation();
});
$('#cancelOuterDisposal').addEventListener('click', () => $('#outerConfirmDialog').close());
$('#outerConfirmDialog').addEventListener('cancel', (event) => {
  if (outerDisposalPending) event.preventDefault();
});
$('#confirmOuterDisposal').addEventListener('click', async () => {
  if (outerDisposalPending || !$('#outerConfirmDialog').open) return;
  const confirmation = outerConfirmation;
  if (!confirmation || !outerCartMatchesCategory() || confirmation.report !== state.outerStoreReport
    || JSON.stringify(confirmation.payload) !== JSON.stringify(outerDisposalPayload())) {
    $('#outerConfirmDialog').close();
    toast('รายการหรือประเภทยาเปลี่ยนแล้ว กรุณาตรวจสอบและยืนยันใหม่', true);
    return;
  }
  outerDisposalPending = true;
  ++outerReportRequest;
  $('#outerDrugType').disabled = true;
  $('#loadOuterReport').disabled = true;
  $('#cancelOuterDisposal').disabled = true;
  const button = $('#confirmOuterDisposal');
  button.disabled = true;
  button.textContent = 'กำลังบันทึก…';
  try {
    const { result } = await api('/api/outer-store/disposals', { method: 'POST', body: JSON.stringify(confirmation.payload) });
    $('#outerConfirmDialog').close();
    state.outerStoreCart.clear();
    state.outerStoreReport = null;
    renderOuterSummary();
    $('#outerRealNo').value = '';
    $('#outerRemark').value = '';
    renderOuterCart();
    toast(`บันทึกสำเร็จ ใบจำหน่ายคลังย่อย #${result.loanNo} · ${result.itemCount} รายการ`);
    await loadOuterStoreReport();
  } catch (error) { toast(error.message, true); }
  finally {
    outerDisposalPending = false;
    $('#outerDrugType').disabled = false;
    $('#loadOuterReport').disabled = !outerDrugType;
    $('#loadOuterReport').textContent = 'ดึงยอดคลังย่อย';
    $('#cancelOuterDisposal').disabled = false;
    button.disabled = false;
    button.textContent = 'ยืนยันบันทึก';
  }
});
