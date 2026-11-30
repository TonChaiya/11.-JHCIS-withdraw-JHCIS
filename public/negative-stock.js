state.negativeStockReport = null;
state.negativeStockLoaded = false;

function negativeNumber(value) {
  return Number(value || 0).toLocaleString('th-TH', { maximumFractionDigits: 2 });
}

function negativeDate(value) {
  if (!value) return '—';
  const [year, month, day] = String(value).slice(0, 10).split('-').map(Number);
  return new Intl.DateTimeFormat('th-TH', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(year, month - 1, day));
}

function negativeIsoDate(year, month, day) {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function applyNegativeMonthRange(showMessage = false) {
  const buddhistYear = Number($('#negativeBuddhistYear').value);
  const month = Number($('#negativeMonth').value);
  const year = buddhistYear - 543;
  if (!Number.isInteger(buddhistYear) || year < 1900 || month < 1 || month > 12) {
    if (showMessage) toast('กรุณาเลือกเดือนและปี พ.ศ. ให้ถูกต้อง', true);
    return false;
  }
  const firstDate = negativeIsoDate(year, month, 1);
  if (firstDate > today) {
    if (showMessage) toast('ไม่สามารถเลือกเดือนในอนาคตได้', true);
    return false;
  }
  const monthEnd = negativeIsoDate(year, month, new Date(year, month, 0).getDate());
  $('#negativeStartDate').value = firstDate;
  $('#negativeEndDate').value = monthEnd > today ? today : monthEnd;
  $('#negativeRangeText').textContent = `${negativeDate(firstDate)} – ${negativeDate($('#negativeEndDate').value)}`;
  if (showMessage) toast(`เลือกเดือน ${$('#negativeMonth').selectedOptions[0].textContent} พ.ศ. ${buddhistYear} แล้ว`);
  return true;
}

function renderNegativeReport() {
  const report = state.negativeStockReport;
  if (!report) return;
  const search = $('#negativeSearch').value.trim().toLocaleLowerCase('th');
  const rows = report.rows.filter((row) => !search || `${row.drugCode} ${row.drugName}`.toLocaleLowerCase('th').includes(search));
  $('#negativeEligible').textContent = report.eligibleCount.toLocaleString('th-TH');
  $('#negativeOpeningCount').textContent = report.openingNegativeCount.toLocaleString('th-TH');
  $('#negativeCount').textContent = report.negativeCount.toLocaleString('th-TH');
  $('#negativeAsOf').textContent = `${negativeDate(report.startDate)} – ${negativeDate(report.endDate)}`;
  $('#negativeNotice').textContent = `พบ ${rows.length.toLocaleString('th-TH')} รายการจากคงเหลือติดลบ ${report.negativeCount.toLocaleString('th-TH')} รายการ · ยอดยกมาติดลบ ${report.openingNegativeCount.toLocaleString('th-TH')} รายการ`;
  $('#negativeReportBody').innerHTML = rows.length ? rows.map((row) => `<tr>
    <td><strong class="negative-drug-name">${escapeHtml(row.drugName)}</strong><small class="negative-drug-code">รหัส ${escapeHtml(row.drugCode)} · ${escapeHtml(row.unitName)}</small></td>
    <td>${escapeHtml(row.drugType)}</td>
    <td class="number"><strong class="${Number(row.openingBalance) < 0 ? 'negative-balance' : ''}">${negativeNumber(row.openingBalance)}</strong>${Number(row.openingBalance) < 0 ? '<small>ติดลบจากเดือนก่อน</small>' : ''}</td>
    <td class="number negative-event-in">+${negativeNumber(row.received)}</td>
    <td class="number negative-event-out">-${negativeNumber(row.issued)}</td>
    <td class="number"><strong class="negative-balance">${negativeNumber(row.closingBalance)}</strong></td>
    <td><strong class="negative-since">${negativeDate(row.negativeSince)}</strong><small>${escapeHtml(row.negativeSince || '-')}</small></td>
    <td><button class="negative-detail-button" type="button" data-negative-trace="${escapeHtml(row.drugCode)}">ดูรายละเอียด</button></td>
  </tr>`).join('') : `<tr><td colspan="8" class="negative-empty-ok"><strong>${search ? 'ไม่พบรายการตรงกับคำค้น' : 'ไม่พบยาที่คงเหลือปลายช่วงติดลบ'}</strong>${search ? 'ลองค้นหาด้วยชื่อหรือรหัสอื่น' : `${negativeDate(report.startDate)} – ${negativeDate(report.endDate)}`}</td></tr>`;
}

async function loadNegativeReport() {
  if (!applyNegativeMonthRange(false)) return;
  const button = $('#loadNegativeReport');
  button.disabled = true;
  button.textContent = 'กำลังตรวจสอบ…';
  $('#negativeReportBody').innerHTML = '<tr><td colspan="8" class="empty compact">กำลังคำนวณยอดยกมา รับ จ่าย และคงเหลือจาก JHCISDB…</td></tr>';
  try {
    const query = new URLSearchParams({ startDate: $('#negativeStartDate').value, endDate: $('#negativeEndDate').value });
    const { result } = await api(`/api/negative-stock/report?${query}`);
    state.negativeStockReport = result;
    state.negativeStockLoaded = true;
    $('#negativeStartDate').value = result.startDate;
    $('#negativeEndDate').value = result.endDate;
    $('#negativeRangeText').textContent = `${negativeDate(result.startDate)} – ${negativeDate(result.endDate)}`;
    renderNegativeReport();
  } catch (error) {
    $('#negativeReportBody').innerHTML = `<tr><td colspan="8" class="empty compact">${escapeHtml(error.message)}</td></tr>`;
    toast(error.message, true);
  } finally {
    button.disabled = false;
    button.textContent = 'ตรวจรายการติดลบ';
  }
}

function negativeEventLabel(type) {
  return { OPENING: 'ยอดตั้งต้น', RECEIVE: 'รับเข้าคลังย่อย', VISIT: 'จ่ายยา Visit', VACCINE: 'จ่ายวัคซีน', FP: 'งานวางแผนครอบครัว', PREGNANCY: 'ตรวจครรภ์', LOAN_OUT: 'นำออก/จำหน่าย' }[type] || type;
}

function negativeEventDetail(event) {
  if (['VISIT', 'VACCINE', 'FP', 'PREGNANCY'].includes(event.type)) return `<strong>Visit ${escapeHtml(event.documentNo || '-')}</strong><small>PID ${escapeHtml(event.pid || '-')} · ${escapeHtml(event.patientName || '-')}</small>`;
  if (event.type === 'RECEIVE') return `<strong>ใบรับ ${escapeHtml(event.documentNo || '-')}</strong><small>เลขที่จริง ${escapeHtml(event.realNo || '-')} · Lot ${escapeHtml(event.lotno || '-')} · หมดอายุ ${escapeHtml(event.expiredate || '-')}</small>`;
  if (event.type === 'LOAN_OUT') return `<strong>เอกสาร ${escapeHtml(event.documentNo || '-')}</strong><small>ประเภท ${escapeHtml(event.loantype || '-')} · เลขที่จริง ${escapeHtml(event.realNo || '-')} · ${escapeHtml(event.remark || '-')}</small>`;
  return '<small>cdrugremain.remain</small>';
}

async function openNegativeTrace(drugCode) {
  const dialog = $('#negativeTraceDialog');
  $('#negativeTraceTitle').textContent = `กำลังตรวจสอบ ${drugCode}`;
  $('#negativeTraceExplanation').textContent = 'กำลังเรียงรายการรับเข้า–จ่ายออกตามวันที่…';
  $('#negativeTraceBody').innerHTML = '<div class="empty compact">กำลังโหลดรายละเอียด…</div>';
  dialog.showModal();
  try {
    const query = new URLSearchParams({ startDate: $('#negativeStartDate').value, endDate: $('#negativeEndDate').value });
    const { result } = await api(`/api/negative-stock/${encodeURIComponent(drugCode)}/trace?${query}`);
    const periodEvents = result.events.filter((event) => event.inPeriod);
    const received = periodEvents.filter((event) => event.type === 'RECEIVE').reduce((sum, event) => sum + Number(event.amount), 0);
    const issued = -periodEvents.filter((event) => event.type !== 'RECEIVE').reduce((sum, event) => sum + Number(event.amount), 0);
    $('#negativeTraceTitle').textContent = result.drug.drugName;
    $('#negativeTraceExplanation').textContent = `รหัส ${result.drug.drugCode} · ประเภท ${result.drug.drugType} · ${negativeDate(result.startDate)} – ${negativeDate(result.endDate)}`;
    $('#negativeTraceBody').innerHTML = `<div class="negative-trace-summary">
      <div><small>ยอดยกมา</small><strong class="${Number(result.openingBalance) < 0 ? 'negative-balance' : ''}">${negativeNumber(result.openingBalance)}</strong></div>
      <div><small>รับเดือนนี้</small><strong class="negative-event-in">+${negativeNumber(received)}</strong></div>
      <div><small>จ่ายเดือนนี้</small><strong class="negative-event-out">-${negativeNumber(issued)}</strong></div>
      <div><small>คงเหลือปลายช่วง</small><strong class="negative-balance">${negativeNumber(result.balance)}</strong></div>
    </div><div class="negative-trace-period"><strong>เริ่มติดลบรอบปัจจุบัน ${negativeDate(result.negativeSince)}</strong><span>แถวสีแดงคือรายการที่ทำให้ยอดเปลี่ยนเป็นติดลบ</span></div><div class="negative-table-wrap"><table class="negative-ledger"><thead><tr><th>วันที่</th><th>ประเภท</th><th>เอกสาร / Visit / ผู้รับบริการ</th><th>รับ–จ่าย</th><th>ยอดหลังรายการ</th></tr></thead><tbody>${result.events.map((event) => `<tr class="${event.negativeTransition ? 'negative-transition' : ''} ${event.inPeriod ? '' : 'before-period'}"><td>${negativeDate(event.date)}<small>${escapeHtml(event.date)}</small></td><td><strong>${escapeHtml(negativeEventLabel(event.type))}</strong>${event.negativeTransition ? '<small>เริ่มติดลบจากรายการนี้</small>' : event.inPeriod ? '' : '<small>ก่อนเดือนที่เลือก</small>'}</td><td>${negativeEventDetail(event)}</td><td class="number ${Number(event.amount) >= 0 ? 'negative-event-in' : 'negative-event-out'}">${Number(event.amount) >= 0 ? '+' : ''}${negativeNumber(event.amount)}</td><td class="number"><strong class="${Number(event.runningBalance) < 0 ? 'negative-balance' : ''}">${negativeNumber(event.runningBalance)}</strong></td></tr>`).join('')}</tbody></table></div>`;
  } catch (error) {
    $('#negativeTraceExplanation').textContent = 'ตรวจสอบรายละเอียดไม่สำเร็จ';
    $('#negativeTraceBody').innerHTML = `<div class="movement-error">${escapeHtml(error.message)}</div>`;
  }
}

$('#negativeReportForm').addEventListener('submit', async (event) => { event.preventDefault(); await loadNegativeReport(); });
$('#applyNegativeMonth').addEventListener('click', () => { if (applyNegativeMonthRange(true)) loadNegativeReport(); });
$('#negativeMonth').addEventListener('change', () => applyNegativeMonthRange(false));
$('#negativeBuddhistYear').addEventListener('change', () => applyNegativeMonthRange(false));
$('#negativeSearch').addEventListener('input', renderNegativeReport);
$('#negativeReportBody').addEventListener('click', (event) => {
  const button = event.target.closest('[data-negative-trace]');
  if (button) openNegativeTrace(button.dataset.negativeTrace);
});

function syncNegativeStockPage() {
  if ((location.hash.slice(1) || 'stock') === 'negativeStock' && !state.negativeStockLoaded) loadNegativeReport();
}

const negativeNow = new Date();
$('#negativeMonth').value = String(negativeNow.getMonth() + 1);
$('#negativeBuddhistYear').value = negativeNow.getFullYear() + 543;
applyNegativeMonthRange(false);
window.addEventListener('hashchange', syncNegativeStockPage);
syncNegativeStockPage();
