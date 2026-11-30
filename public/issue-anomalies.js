state.issueAnomalyReport = null;
state.issueAnomalyLoaded = false;
state.issueAnomalyTab = 'backdated';
state.lotCorrectionPreview = null;

function anomalyNumber(value) {
  return Number(value || 0).toLocaleString('th-TH', { maximumFractionDigits: 2 });
}

function anomalyDate(value) {
  if (!value) return '—';
  const [year, month, day] = String(value).slice(0, 10).split('-').map(Number);
  return new Intl.DateTimeFormat('th-TH', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(year, month - 1, day));
}

function anomalySource(source) {
  return source === 'web_confirmed'
    ? '<span class="anomaly-source web">ยืนยันจากเว็บ</span>'
    : '<span class="anomaly-source jhcis">น่าจะจาก JHCIS</span>';
}

function anomalyTimelineButton(row) {
  return `<button class="anomaly-detail-button" type="button" data-anomaly-lot="1" data-drug-code="${escapeHtml(row.drugCode)}" data-date-expire="${escapeHtml(row.dateExpire)}" data-lot-no="${escapeHtml(row.lotNo)}" data-pack-amount="${Number(row.packAmount)}">ดู Timeline</button>`;
}

function compareAnomalyRows(a, b) {
  return String(a.drugCode || '').localeCompare(String(b.drugCode || ''), 'th', { numeric: true, sensitivity: 'base' })
    || Number(a.outNo || 0) - Number(b.outNo || 0)
    || Number(a.runNo || 0) - Number(b.runNo || 0)
    || String(a.lotNo || '').localeCompare(String(b.lotNo || ''), 'th', { numeric: true, sensitivity: 'base' });
}

function renderIssueAnomalies() {
  const report = state.issueAnomalyReport;
  if (!report) return;
  const search = $('#anomalySearch').value.trim().toLocaleLowerCase('th');
  document.querySelectorAll('[data-anomaly-tab]').forEach((button) => button.classList.toggle('active', button.dataset.anomalyTab === state.issueAnomalyTab));
  $('#anomalyDocumentCount').textContent = report.summary.backdatedDocuments.toLocaleString('th-TH');
  $('#anomalyRowCount').textContent = report.summary.backdatedRows.toLocaleString('th-TH');
  $('#anomalyNegativeLotCount').textContent = report.summary.negativeLots.toLocaleString('th-TH');

  if (state.issueAnomalyTab === 'backdated') {
    const rows = report.backdatedRows.filter((row) => !search || `${row.drugCode} ${row.drugName} ${row.lotNo} ${row.outNo} ${row.runNo} ${row.realNo}`.toLocaleLowerCase('th').includes(search)).sort(compareAnomalyRows);
    $('#anomalyNotice').textContent = `พบ ${rows.length.toLocaleString('th-TH')} รายการในใบที่มีลำดับสร้างใหม่กว่า แต่ลงวันที่ย้อนชนกับใบเดิม`;
    $('#anomalyTableHead').innerHTML = '<tr><th>รายการยา / Lot</th><th>ใบที่น่าสงสัย</th><th>ตรวจยอด</th><th>ชนกับใบเดิม</th><th></th></tr>';
    $('#anomalyTableBody').innerHTML = rows.length ? rows.map((row) => `<tr>
      <td><strong class="anomaly-drug-name" title="${escapeHtml(row.drugName)}">${escapeHtml(row.drugName)}</strong><small>${escapeHtml(row.drugCode)} · Lot ${escapeHtml(row.lotNo || '-')} · หมดอายุ ${escapeHtml(row.dateExpire)} · บรรจุ ${anomalyNumber(row.packAmount)}</small></td>
      <td><strong>#${row.outNo} · run ${row.runNo}</strong><small>${anomalyDate(row.outDate)} · เลขจริง ${escapeHtml(row.realNo || '-')}</small><small>${anomalySource(row.sourceHint)}</small></td>
      <td><div class="anomaly-compact-metrics"><span><small>ยอดย้อนหลัง</small><strong>${anomalyNumber(row.balanceAtSelectedDate)}</strong></span><span><small>เบิกได้</small><strong>${anomalyNumber(row.safeQuantity)}</strong></span><span><small>เบิกจริง</small><strong class="anomaly-danger">${anomalyNumber(row.quantity)}</strong></span><span><small>เกิน</small><strong class="anomaly-danger">${anomalyNumber(row.excessQuantity)}</strong></span></div></td>
      <td>${row.conflictingDocuments.map((doc) => `<strong>#${doc.outNo}</strong><small>${anomalyDate(doc.outDate)} · ${anomalyNumber(doc.quantity)}</small>`).join('')}</td>
      <td>${anomalyTimelineButton(row)}</td>
    </tr>`).join('') : '<tr><td colspan="5" class="empty compact">ไม่พบรายการตรงกับคำค้น</td></tr>';
  } else {
    const rows = report.negativeLots.filter((row) => !search || `${row.drugCode} ${row.drugName} ${row.lotNo}`.toLocaleLowerCase('th').includes(search)).sort(compareAnomalyRows);
    $('#anomalyNotice').textContent = `พบ ${rows.length.toLocaleString('th-TH')} ล็อตที่ยอดรับรวมลบยอดจ่ายรวมแล้วต่ำกว่าศูนย์`;
    $('#anomalyTableHead').innerHTML = '<tr><th>รายการยา / Lot</th><th>รับ–จ่ายรวม</th><th>คงเหลือ</th><th></th></tr>';
    $('#anomalyTableBody').innerHTML = rows.length ? rows.map((row) => `<tr>
      <td><strong class="anomaly-drug-name" title="${escapeHtml(row.drugName)}">${escapeHtml(row.drugName)}</strong><small>${escapeHtml(row.drugCode)} · Lot ${escapeHtml(row.lotNo || '-')} · หมดอายุ ${escapeHtml(row.dateExpire)} · บรรจุ ${anomalyNumber(row.packAmount)}</small></td>
      <td><span class="anomaly-inline-value anomaly-in">รับ +${anomalyNumber(row.totalReceived)}</span><span class="anomaly-inline-value anomaly-out">จ่าย -${anomalyNumber(row.totalIssued)}</span></td>
      <td class="number"><strong class="anomaly-danger">${anomalyNumber(row.currentBalance)}</strong></td><td>${anomalyTimelineButton(row)}</td>
    </tr>`).join('') : '<tr><td colspan="4" class="empty compact">ไม่พบรายการตรงกับคำค้น</td></tr>';
  }
}

async function loadIssueAnomalies() {
  const button = $('#refreshAnomalies');
  button.disabled = true;
  button.textContent = 'กำลังตรวจสอบ…';
  $('#anomalyTableBody').innerHTML = '<tr><td class="empty compact">กำลังอ่านรายการรับ–จ่ายทุกล็อตจาก JHCISDB…</td></tr>';
  try {
    const { result } = await api('/api/issue-anomalies/report');
    state.issueAnomalyReport = result;
    state.issueAnomalyLoaded = true;
    renderIssueAnomalies();
  } catch (error) {
    $('#anomalyTableBody').innerHTML = `<tr><td class="empty compact">${escapeHtml(error.message)}</td></tr>`;
    toast(error.message, true);
  } finally {
    button.disabled = false;
    button.textContent = 'ตรวจสอบใหม่';
  }
}

function anomalyEventSource(event) {
  if (event.type === 'IN') return '<span class="anomaly-source in">รับเข้าคลังใหญ่</span>';
  return event.sourceHint === 'web_confirmed'
    ? '<span class="anomaly-source web">เว็บยืนยัน</span>'
    : '<span class="anomaly-source unknown">ไม่พบลายเซ็นเว็บ</span>';
}

function lotCorrectionButton(event, filters, lotIsNegative) {
  if (event.type !== 'OUT' || !lotIsNegative) return '';
  return `<button class="anomaly-correction-button" type="button" data-correct-lot="1"
    data-out-no="${Number(event.documentNo)}" data-run-no="${Number(event.runNo)}"
    data-drug-code="${escapeHtml(filters.drugCode)}" data-date-expire="${escapeHtml(filters.dateExpire)}"
    data-source-lot-no="${escapeHtml(filters.lotNo)}" data-pack-amount="${Number(filters.packAmount)}">เสนอแก้ Lot</button>`;
}

async function openAnomalyTimeline(button) {
  const filters = {
    drugCode: button.dataset.drugCode, dateExpire: button.dataset.dateExpire,
    lotNo: button.dataset.lotNo, packAmount: button.dataset.packAmount,
  };
  const dialog = $('#anomalyTimelineDialog');
  $('#anomalyTimelineTitle').textContent = `กำลังตรวจสอบ ${filters.drugCode}`;
  $('#anomalyTimelineExplanation').textContent = `Lot ${filters.lotNo || '-'} · หมดอายุ ${filters.dateExpire}`;
  $('#anomalyTimelineBody').innerHTML = '<div class="empty compact">กำลังเรียง Timeline…</div>';
  dialog.showModal();
  try {
    const query = new URLSearchParams(filters);
    const { result } = await api(`/api/issue-anomalies/lot?${query}`);
    $('#anomalyTimelineTitle').textContent = result.lot.drugName;
    $('#anomalyTimelineExplanation').textContent = `${result.lot.drugCode} · Lot ${result.lot.lotNo || '-'} · หมดอายุ ${result.lot.dateExpire} · บรรจุ ${anomalyNumber(result.lot.packAmount)}`;
    $('#anomalyTimelineBody').innerHTML = `<div class="anomaly-timeline-summary"><div><small>รับรวม</small><strong class="anomaly-in">+${anomalyNumber(result.totalReceived)}</strong></div><div><small>จ่ายรวม</small><strong class="anomaly-out">-${anomalyNumber(result.totalIssued)}</strong></div><div><small>คงเหลือ</small><strong class="${Number(result.balance) < 0 ? 'anomaly-danger' : ''}">${anomalyNumber(result.balance)}</strong></div></div>
      <div class="anomaly-timeline-note">Timeline เรียงตามวันที่เอกสาร จึงใช้ตรวจความสัมพันธ์ร่วมกับ runno และแหล่งที่มา ไม่ควรตัดสินจากแถวสีแดงเพียงอย่างเดียว</div>
      <div class="anomaly-table-wrap"><table class="anomaly-ledger"><thead><tr><th>วันที่ / ประเภท</th><th>เอกสาร / แหล่งข้อมูล</th><th>จำนวน / ยอดสะสม</th><th></th></tr></thead><tbody>${result.events.map((event) => `<tr class="${event.negativeTransition ? 'negative-transition' : ''}"><td>${anomalyDate(event.date)}<small>${escapeHtml(event.date)} · <strong>${event.type === 'IN' ? 'รับเข้า' : 'จ่ายออก'}</strong></small></td><td><strong>#${event.documentNo}${event.runNo ? ` · run ${event.runNo}` : ''}</strong><small>เลขจริง ${escapeHtml(event.realNo || '-')} · ${escapeHtml(event.companyName || '-')}</small><small>${anomalyEventSource(event)}</small></td><td><div class="anomaly-ledger-values"><span class="${Number(event.quantity) >= 0 ? 'anomaly-in' : 'anomaly-out'}">${Number(event.quantity) >= 0 ? '+' : ''}${anomalyNumber(event.quantity)}</span><span>คงเหลือ <strong class="${Number(event.runningBalance) < 0 ? 'anomaly-danger' : ''}">${anomalyNumber(event.runningBalance)}</strong></span></div></td><td>${lotCorrectionButton(event, filters, Number(result.balance) < 0)}</td></tr>`).join('')}</tbody></table></div>`;
  } catch (error) {
    $('#anomalyTimelineBody').innerHTML = `<div class="movement-error">${escapeHtml(error.message)}</div>`;
  }
}

function updateLotCorrectionSubmit() {
  const selected = document.querySelector('input[name="targetLotNo"]:checked');
  const validReason = $('#lotCorrectionReason').value.trim().length >= 8;
  $('#submitLotCorrection').disabled = !(selected && validReason && $('#lotCorrectionConfirm').checked);
}

function renderLotCorrection(preview) {
  const eligible = preview.options.filter((option) => option.eligible);
  const paired = preview.pairedReceive
    ? `<div class="lot-correction-paired"><strong>มีใบรับคลังย่อยคู่กัน #${preview.pairedReceive.receiveNo}</strong><span>ระบบจะแก้ Lot ในใบรับคู่กันพร้อมกัน</span></div>`
    : '<div class="lot-correction-paired safe"><strong>ไม่มีใบรับคลังย่อยที่ต้องแก้ตาม</strong><span>แก้เฉพาะรายการจ่ายคลังใหญ่</span></div>';
  $('#lotCorrectionTitle').textContent = `${preview.source.drugName} · ใบจ่าย #${preview.source.outNo}`;
  $('#lotCorrectionExplanation').textContent = `Lot เดิม ${preview.source.lotNo} · วันที่จ่าย ${preview.source.outDate} · จำนวน ${anomalyNumber(preview.source.quantity)}`;
  $('#lotCorrectionContent').innerHTML = `<div class="lot-correction-warning"><strong>นี่เป็นการแก้ข้อมูล JHCIS จริง</strong><span>ไม่เปลี่ยนรหัสยา จำนวน หรือวันที่ แก้เฉพาะ Lot ที่รายการจ่ายอ้างอิง</span></div>
    <div class="lot-correction-source"><div><small>Lot ต้นทาง</small><strong>${escapeHtml(preview.source.lotNo)}</strong></div><div><small>ยอดปัจจุบัน</small><strong class="${preview.sourceBalance.currentBalance < 0 ? 'anomaly-danger' : ''}">${anomalyNumber(preview.sourceBalance.currentBalance)}</strong></div><div><small>หลังย้ายรายการนี้ออก</small><strong>${anomalyNumber(preview.sourceBalance.afterBalance)}</strong></div></div>
    ${paired}<h3>เลือก Lot ปลายทางที่ตรวจเอกสารแล้ว</h3>
    <div class="lot-correction-options">${eligible.length ? eligible.map((option, index) => `<label class="lot-correction-option"><input type="radio" name="targetLotNo" value="${escapeHtml(option.lotNo)}" ${index === 0 ? 'checked' : ''}><span><strong>Lot ${escapeHtml(option.lotNo)}</strong><small>รับเข้าเอกสาร #${option.receivedDocuments.join(', #')} · เริ่มรับ ${anomalyDate(option.firstReceivedDate)}</small></span><span class="lot-correction-numbers"><small>จ่ายได้ ${anomalyNumber(option.available)}</small><strong>${anomalyNumber(option.currentBalance)} → ${anomalyNumber(option.afterBalance)}</strong></span></label>`).join('') : '<div class="movement-error">ไม่พบ Lot ปลายทางที่รับเข้าทันวันที่จ่ายและมียอดเพียงพอ ระบบจึงไม่อนุญาตให้แก้</div>'}</div>`;
  $('#lotCorrectionReason').disabled = !eligible.length;
  $('#lotCorrectionConfirm').disabled = !eligible.length;
  updateLotCorrectionSubmit();
}

async function openLotCorrection(button) {
  const request = {
    outNo: button.dataset.outNo, runNo: button.dataset.runNo, drugCode: button.dataset.drugCode,
    dateExpire: button.dataset.dateExpire, sourceLotNo: button.dataset.sourceLotNo, packAmount: button.dataset.packAmount,
  };
  const dialog = $('#lotCorrectionDialog');
  state.lotCorrectionPreview = null;
  $('#lotCorrectionContent').innerHTML = '<div class="empty compact">กำลังตรวจยอด Lot ต้นทางและปลายทาง…</div>';
  $('#lotCorrectionReason').value = '';
  $('#lotCorrectionReason').disabled = true;
  $('#lotCorrectionConfirm').checked = false;
  $('#lotCorrectionConfirm').disabled = true;
  $('#submitLotCorrection').disabled = true;
  dialog.showModal();
  try {
    const { result } = await api(`/api/issue-anomalies/lot-correction?${new URLSearchParams(request)}`);
    state.lotCorrectionPreview = result;
    renderLotCorrection(result);
  } catch (error) {
    $('#lotCorrectionContent').innerHTML = `<div class="movement-error">${escapeHtml(error.message)}</div>`;
  }
}

async function submitLotCorrection(event) {
  event.preventDefault();
  const preview = state.lotCorrectionPreview;
  const target = document.querySelector('input[name="targetLotNo"]:checked');
  if (!preview || !target) return;
  const button = $('#submitLotCorrection');
  button.disabled = true;
  button.textContent = 'กำลังตรวจและบันทึก…';
  try {
    const body = {
      outNo: preview.source.outNo, runNo: preview.source.runNo, drugCode: preview.source.drugCode,
      dateExpire: preview.source.dateExpire, sourceLotNo: preview.source.lotNo,
      packAmount: preview.source.packAmount, targetLotNo: target.value,
      reason: $('#lotCorrectionReason').value.trim(),
    };
    const { result } = await api('/api/issue-anomalies/lot-correction', { method: 'POST', body: JSON.stringify(body) });
    $('#lotCorrectionDialog').close();
    $('#anomalyTimelineDialog').close();
    toast(`แก้ใบจ่าย #${result.outNo}: Lot ${result.fromLotNo} → ${result.toLotNo} แล้ว`);
    state.issueAnomalyLoaded = false;
    await loadIssueAnomalies();
  } catch (error) {
    toast(error.message, true);
  } finally {
    button.textContent = 'ยืนยันแก้การอ้างอิง Lot';
    updateLotCorrectionSubmit();
  }
}

$('#refreshAnomalies').addEventListener('click', loadIssueAnomalies);
$('#anomalySearch').addEventListener('input', renderIssueAnomalies);
document.querySelector('.anomaly-tabs').addEventListener('click', (event) => {
  const button = event.target.closest('[data-anomaly-tab]');
  if (!button) return;
  state.issueAnomalyTab = button.dataset.anomalyTab;
  renderIssueAnomalies();
});
$('#anomalyTableBody').addEventListener('click', (event) => {
  const button = event.target.closest('[data-anomaly-lot]');
  if (button) openAnomalyTimeline(button);
});
$('#anomalyTimelineBody').addEventListener('click', (event) => {
  const button = event.target.closest('[data-correct-lot]');
  if (button) openLotCorrection(button);
});
$('#lotCorrectionForm').addEventListener('input', updateLotCorrectionSubmit);
$('#lotCorrectionForm').addEventListener('change', updateLotCorrectionSubmit);
$('#lotCorrectionForm').addEventListener('submit', submitLotCorrection);
$('#cancelLotCorrection').addEventListener('click', () => $('#lotCorrectionDialog').close());
$('#closeLotCorrection').addEventListener('click', () => $('#lotCorrectionDialog').close());

function syncIssueAnomalyPage() {
  if ((location.hash.slice(1) || 'stock') === 'issueAnomalies' && !state.issueAnomalyLoaded) loadIssueAnomalies();
}

window.addEventListener('hashchange', syncIssueAnomalyPage);
syncIssueAnomalyPage();
