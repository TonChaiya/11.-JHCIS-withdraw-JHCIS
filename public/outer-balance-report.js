state.outerBalanceReport = null;
state.outerBalanceLoaded = false;

const OUTER_BALANCE_TYPE_LABELS = {
  '01': 'ยาแผนปัจจุบัน',
  '02': 'ทันตกรรม',
  '03': 'วัสดุการแพทย์',
  '04': 'ยาคุมกำเนิด',
  '05': 'วัคซีน',
  '06': 'ค่าบริการฯ',
  '07': 'ค่าตรวจ Lab',
  '10': 'ยาสมุนไพร',
  '11': 'เวชภัณฑ์มิใช่ยา',
  '91': 'อื่นๆ',
};

function outerBalanceTypeLabel(drugType) {
  const code = String(drugType || '').trim();
  return OUTER_BALANCE_TYPE_LABELS[code] || 'ไม่ระบุชื่อประเภท';
}

function balanceNumber(value) {
  return Number(value || 0).toLocaleString('th-TH', { maximumFractionDigits: 2 });
}

function balanceDate(value) {
  if (!value) return '—';
  const [year, month, day] = String(value).slice(0, 10).split('-').map(Number);
  return new Intl.DateTimeFormat('th-TH', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(year, month - 1, day));
}

function balanceIsoDate(year, month, day) {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function applyOuterBalanceMonth(showMessage = false) {
  const buddhistYear = Number($('#outerBalanceBuddhistYear').value);
  const month = Number($('#outerBalanceMonth').value);
  const year = buddhistYear - 543;
  if (!Number.isInteger(buddhistYear) || year < 1900 || month < 1 || month > 12) {
    $('#outerBalanceStartDate').value = '';
    $('#outerBalanceEndDate').value = '';
    $('#outerBalanceRangeText').textContent = 'กรุณาเลือกเดือนและปี พ.ศ.';
    updateOuterBalanceReady();
    if (showMessage) toast('กรุณาเลือกเดือนและปี พ.ศ. ให้ถูกต้อง', true);
    return false;
  }
  const firstDate = balanceIsoDate(year, month, 1);
  if (firstDate > today) {
    if (showMessage) toast('ไม่สามารถเลือกเดือนในอนาคตได้', true);
    $('#outerBalanceStartDate').value = '';
    $('#outerBalanceEndDate').value = '';
    $('#outerBalanceRangeText').textContent = 'เดือนที่เลือกอยู่ในอนาคต';
    updateOuterBalanceReady();
    return false;
  }
  const monthEnd = balanceIsoDate(year, month, new Date(year, month, 0).getDate());
  $('#outerBalanceStartDate').value = firstDate;
  $('#outerBalanceEndDate').value = monthEnd > today ? today : monthEnd;
  $('#outerBalanceRangeText').textContent = `${balanceDate(firstDate)} – ${balanceDate($('#outerBalanceEndDate').value)}`;
  updateOuterBalanceReady();
  if (showMessage) toast(`เลือกเดือน ${$('#outerBalanceMonth').selectedOptions[0].textContent} พ.ศ. ${buddhistYear} แล้ว`);
  return true;
}

function selectedOuterBalanceTypes() {
  return [...document.querySelectorAll('#outerBalanceDrugTypes input:checked')].map((input) => input.value);
}

function renderOuterBalanceTypeOptions(options, selected) {
  const selectedSet = new Set(selected);
  $('#outerBalanceDrugTypes').innerHTML = options.map((item) => `<label title="${escapeHtml(item.drugType)} ${escapeHtml(outerBalanceTypeLabel(item.drugType))} · เปิดใช้ ${item.activeCount.toLocaleString('th-TH')} · ปิดใช้ ${item.inactiveCount.toLocaleString('th-TH')}"><input type="checkbox" value="${escapeHtml(item.drugType)}" ${selectedSet.has(item.drugType) ? 'checked' : ''}> <span><strong>${escapeHtml(item.drugType)}</strong> ${escapeHtml(outerBalanceTypeLabel(item.drugType))}</span><small>${item.totalCount.toLocaleString('th-TH')}</small></label>`).join('');
  updateOuterBalanceTypeSummary();
}

function updateOuterBalanceTypeSummary() {
  const selected = selectedOuterBalanceTypes();
  const summary = $('#outerBalanceTypeSummary');
  if (!selected.length) summary.textContent = '— เลือกประเภทยา (เลือกได้หลายรายการ) —';
  else if (selected.length <= 2) summary.textContent = selected.map((code) => `${code} ${outerBalanceTypeLabel(code)}`).join(', ');
  else summary.textContent = `เลือกแล้ว ${selected.length} ประเภท · ${selected.join(', ')}`;
  $('#outerBalanceTypeHelp').textContent = selected.length ? `เลือกแล้ว ${selected.length} ประเภท` : 'ยังไม่ได้เลือกประเภท';
  updateOuterBalanceReady();
}

function updateOuterBalanceReady() {
  const ready = Boolean($('#outerBalanceStartDate').value && $('#outerBalanceEndDate').value && selectedOuterBalanceTypes().length);
  $('#loadOuterBalance').disabled = !ready;
}

function compareOuterBalanceRows(sort) {
  const code = (a, b) => String(a.drugCode).localeCompare(String(b.drugCode), 'th', { numeric: true, sensitivity: 'base' });
  if (sort === 'name') return (a, b) => String(a.drugName).localeCompare(String(b.drugName), 'th') || code(a, b);
  if (sort === 'closingAsc') return (a, b) => a.closingBalance - b.closingBalance || code(a, b);
  if (sort === 'closingDesc') return (a, b) => b.closingBalance - a.closingBalance || code(a, b);
  if (sort === 'issuedDesc') return (a, b) => b.serviceIssued - a.serviceIssued || code(a, b);
  return code;
}

function balanceValueClass(value) {
  if (Number(value) < 0) return 'balance-negative-value';
  if (Number(value) > 0) return 'balance-positive-value';
  return 'balance-zero-value';
}

function renderOuterBalanceReport() {
  const report = state.outerBalanceReport;
  if (!report) return;
  const search = $('#outerBalanceSearch').value.trim().toLocaleLowerCase('th');
  const rows = report.rows.filter((row) => !search || `${row.drugCode} ${row.drugName} ${row.unitName}`.toLocaleLowerCase('th').includes(search))
    .sort(compareOuterBalanceRows($('#outerBalanceSort').value));
  $('#outerBalanceTotal').textContent = report.summary.total.toLocaleString('th-TH');
  $('#outerBalancePositive').textContent = report.summary.positive.toLocaleString('th-TH');
  $('#outerBalanceZero').textContent = report.summary.zero.toLocaleString('th-TH');
  $('#outerBalanceNegative').textContent = report.summary.negative.toLocaleString('th-TH');
  $('#outerBalanceNotice').textContent = `แสดง ${rows.length.toLocaleString('th-TH')} จาก ${report.summary.total.toLocaleString('th-TH')} รายการ · ${balanceDate(report.startDate)} – ${balanceDate(report.endDate)} · ยอดปัจจุบัน ณ ${balanceDate(report.currentAsOf)}`;
  $('#outerBalanceBody').innerHTML = rows.length ? rows.map((row) => `<tr>
    <td><strong class="balance-drug-name" title="${escapeHtml(row.drugName)}">${escapeHtml(row.drugName)}</strong><small>${escapeHtml(row.drugCode)} · ${escapeHtml(row.unitName)}</small></td>
    <td><strong>${escapeHtml(row.drugType)} · ${escapeHtml(outerBalanceTypeLabel(row.drugType))}</strong><small>${row.drugFlag === '1' ? 'เปิดใช้' : row.drugFlag === '2' ? 'ปิดใช้' : 'ไม่ระบุสถานะ'}</small></td>
    <td class="number ${balanceValueClass(row.openingBalance)}">${balanceNumber(row.openingBalance)}</td>
    <td class="number balance-in">+${balanceNumber(row.received)}</td>
    <td class="number balance-out">-${balanceNumber(row.serviceIssued)}</td>
    <td class="number ${Number(row.loanNet) >= 0 ? 'balance-in' : 'balance-out'}">${Number(row.loanNet) > 0 ? '+' : ''}${balanceNumber(row.loanNet)}</td>
    <td class="number"><strong class="${balanceValueClass(row.closingBalance)}">${balanceNumber(row.closingBalance)}</strong></td>
    <td class="number"><strong class="${balanceValueClass(row.currentBalance)}">${balanceNumber(row.currentBalance)}</strong></td>
    <td><button class="balance-detail-button" type="button" data-outer-balance-trace="${escapeHtml(row.drugCode)}">ดูรายละเอียด</button></td>
  </tr>`).join('') : '<tr><td colspan="9" class="balance-empty"><strong>ไม่พบรายการตรงกับตัวกรอง</strong><span>ลองเปลี่ยนประเภท สถานะ หรือคำค้นหา</span></td></tr>';
}

async function loadOuterBalanceReport() {
  if (!applyOuterBalanceMonth(false)) return;
  const drugTypes = selectedOuterBalanceTypes();
  if (!drugTypes.length) return toast('กรุณาเลือกประเภทยาอย่างน้อย 1 ประเภท', true);
  const button = $('#loadOuterBalance');
  button.disabled = true;
  button.textContent = 'กำลังคำนวณ…';
  $('#outerBalanceBody').innerHTML = '<tr><td colspan="9" class="empty compact">กำลังคำนวณยอดยกมา รับ จ่าย คงเหลือปลายช่วง และยอดปัจจุบัน…</td></tr>';
  try {
    const query = new URLSearchParams({
      startDate: $('#outerBalanceStartDate').value, endDate: $('#outerBalanceEndDate').value,
      drugTypes: drugTypes.join(','), drugFlag: $('#outerBalanceDrugFlag').value,
      balanceStatus: $('#outerBalanceStatus').value, movementStatus: $('#outerBalanceMovement').value,
    });
    const { result } = await api(`/api/outer-balance/report?${query}`);
    state.outerBalanceReport = result;
    state.outerBalanceLoaded = true;
    renderOuterBalanceTypeOptions(result.availableDrugTypes, result.filters.drugTypes);
    $('#outerBalanceStartDate').value = result.startDate;
    $('#outerBalanceEndDate').value = result.endDate;
    $('#outerBalanceRangeText').textContent = `${balanceDate(result.startDate)} – ${balanceDate(result.endDate)}`;
    renderOuterBalanceReport();
  } catch (error) {
    $('#outerBalanceBody').innerHTML = `<tr><td colspan="9" class="empty compact">${escapeHtml(error.message)}</td></tr>`;
    toast(error.message, true);
  } finally {
    button.disabled = false;
    button.textContent = 'ค้นหาและคำนวณรายงาน';
    updateOuterBalanceReady();
  }
}

function balanceEventLabel(type) {
  return { OPENING: 'ยอดตั้งต้น', RECEIVE: 'รับเข้าคลังนอก', VISIT: 'จ่ายยา Visit', VACCINE: 'จ่ายวัคซีน', FP: 'งานวางแผนครอบครัว', PREGNANCY: 'ตรวจครรภ์', LOAN_RETURN: 'รับคืน', LOAN_OUT: 'นำออก/จำหน่าย' }[type] || type;
}

function balanceEventDetail(event) {
  if (['VISIT', 'VACCINE', 'FP', 'PREGNANCY'].includes(event.type)) return `<strong>Visit ${escapeHtml(event.documentNo || '-')}</strong><small>PID ${escapeHtml(event.pid || '-')} · ${escapeHtml(event.patientName || '-')}</small>`;
  if (event.type === 'RECEIVE') return `<strong>ใบรับ ${escapeHtml(event.documentNo || '-')}</strong><small>เลขจริง ${escapeHtml(event.realNo || '-')} · Lot ${escapeHtml(event.lotno || '-')} · หมดอายุ ${escapeHtml(event.expiredate || '-')}</small>`;
  if (['LOAN_OUT', 'LOAN_RETURN'].includes(event.type)) return `<strong>เอกสาร ${escapeHtml(event.documentNo || '-')}</strong><small>ประเภท ${escapeHtml(event.loantype || '-')} · เลขจริง ${escapeHtml(event.realNo || '-')} · ${escapeHtml(event.remark || '-')}</small>`;
  return '<small>cdrugremain.remain</small>';
}

async function openOuterBalanceTrace(drugCode) {
  const dialog = $('#outerBalanceTraceDialog');
  $('#outerBalanceTraceTitle').textContent = `กำลังตรวจสอบ ${drugCode}`;
  $('#outerBalanceTraceExplanation').textContent = 'กำลังเรียงรายการรับเข้า–จ่ายออกตามวันที่…';
  $('#outerBalanceTraceBody').innerHTML = '<div class="empty compact">กำลังโหลดรายละเอียด…</div>';
  dialog.showModal();
  try {
    const query = new URLSearchParams({ startDate: $('#outerBalanceStartDate').value, endDate: $('#outerBalanceEndDate').value, drugTypes: selectedOuterBalanceTypes().join(',') });
    const { result } = await api(`/api/outer-balance/${encodeURIComponent(drugCode)}/trace?${query}`);
    $('#outerBalanceTraceTitle').textContent = result.drug.drugName;
    $('#outerBalanceTraceExplanation').textContent = `รหัส ${result.drug.drugCode} · ประเภท ${result.drug.drugType} · ${balanceDate(result.startDate)} – ${balanceDate(result.endDate)}`;
    $('#outerBalanceTraceBody').innerHTML = `<div class="balance-trace-summary">
      <div><small>ยอดยกมา</small><strong class="${balanceValueClass(result.openingBalance)}">${balanceNumber(result.openingBalance)}</strong></div>
      <div><small>คงเหลือปลายช่วง</small><strong class="${balanceValueClass(result.closingBalance)}">${balanceNumber(result.closingBalance)}</strong></div>
      <div><small>คงเหลือปัจจุบัน</small><strong class="${balanceValueClass(result.currentBalance)}">${balanceNumber(result.currentBalance)}</strong></div>
    </div><div class="balance-ledger-wrap"><table class="balance-ledger"><thead><tr><th>วันที่</th><th>ประเภท</th><th>เอกสาร / Visit</th><th>รับ–จ่าย</th><th>ยอดหลังรายการ</th></tr></thead><tbody>${result.events.map((event) => `<tr class="${event.inPeriod ? 'in-period' : ''} ${event.afterPeriod ? 'after-period' : ''}"><td>${balanceDate(event.date)}<small>${escapeHtml(event.date)}</small></td><td><strong>${escapeHtml(balanceEventLabel(event.type))}</strong>${event.inPeriod ? '<small>อยู่ในช่วงรายงาน</small>' : event.afterPeriod ? '<small>หลังช่วงรายงาน</small>' : '<small>ก่อนช่วงรายงาน</small>'}</td><td>${balanceEventDetail(event)}</td><td class="number ${Number(event.amount) >= 0 ? 'balance-in' : 'balance-out'}">${Number(event.amount) >= 0 ? '+' : ''}${balanceNumber(event.amount)}</td><td class="number"><strong class="${balanceValueClass(event.runningBalance)}">${balanceNumber(event.runningBalance)}</strong></td></tr>`).join('')}</tbody></table></div>`;
  } catch (error) {
    $('#outerBalanceTraceExplanation').textContent = 'ตรวจสอบรายละเอียดไม่สำเร็จ';
    $('#outerBalanceTraceBody').innerHTML = `<div class="movement-error">${escapeHtml(error.message)}</div>`;
  }
}

$('#outerBalanceForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  $('#outerBalanceTypeDropdown').open = false;
  await loadOuterBalanceReport();
});
$('#applyOuterBalanceMonth').addEventListener('click', () => applyOuterBalanceMonth(true));
$('#outerBalanceMonth').addEventListener('change', () => applyOuterBalanceMonth(false));
$('#outerBalanceBuddhistYear').addEventListener('input', () => applyOuterBalanceMonth(false));
$('#outerBalanceDrugTypes').addEventListener('change', updateOuterBalanceTypeSummary);
document.addEventListener('click', (event) => {
  const dropdown = $('#outerBalanceTypeDropdown');
  if (dropdown.open && !dropdown.contains(event.target)) dropdown.open = false;
});
$('#outerBalanceSearch').addEventListener('input', renderOuterBalanceReport);
$('#outerBalanceSort').addEventListener('change', renderOuterBalanceReport);
$('#outerBalanceBody').addEventListener('click', (event) => {
  const button = event.target.closest('[data-outer-balance-trace]');
  if (button) openOuterBalanceTrace(button.dataset.outerBalanceTrace);
});

$('#outerBalanceMonth').value = '';
$('#outerBalanceBuddhistYear').value = '';
$('#outerBalanceStartDate').value = '';
$('#outerBalanceEndDate').value = '';
updateOuterBalanceTypeSummary();
