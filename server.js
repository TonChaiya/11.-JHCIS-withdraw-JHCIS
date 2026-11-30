const express = require('express');
const multer = require('multer');
const path = require('path');
const { loadSettings, normalize, publicSettings, saveSettings } = require('./lib/config');
const { checkIssueDeletion, deleteIssue, getIssueDetails, getLotMovements, getNextDocument, getRecentIssues, getStock, issueToOuterStore, testConnection } = require('./lib/jhcis');
const {
  deleteCodeMap, getCodeMapStats, initializeInvc, listCodeMaps, previewCodeMapImport,
  previewInvcImport, saveCodeMap, saveCodeMapRows, testMappingConnection,
} = require('./lib/invc');
const { disposeOuterStore, getOuterStoreReport, getOuterStoreTrace } = require('./lib/outer-store');
const { getNegativeStockReport, getNegativeStockTrace } = require('./lib/negative-stock');
const { getOuterBalanceReport, getOuterBalanceTrace } = require('./lib/outer-balance-report');
const { getIssueAnomalyReport, getIssueAnomalyTimeline } = require('./lib/issue-anomalies');
const { correctLotReference, getLotCorrectionPreview } = require('./lib/lot-correction');

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(__dirname, 'public')));
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, done) => done(null, /\.xlsx?$/i.test(file.originalname)),
});

function sendError(res, error, status = 500) {
  console.error(error);
  res.status(status).json({ ok: false, error: error.message || 'เกิดข้อผิดพลาด' });
}

function settingsCandidate(current, input = {}) {
  return normalize({
    ...current,
    ...input,
    password: input.password === '********' ? current.password : input.password,
    mappingPassword: input.mappingPassword === '********' ? current.mappingPassword : input.mappingPassword,
  });
}

app.get('/api/settings', (_req, res) => res.json({ ok: true, settings: publicSettings() }));

app.post('/api/settings/test', async (req, res) => {
  try {
    const current = loadSettings();
    const candidate = settingsCandidate(current, req.body);
    const [jhcis, mapping] = await Promise.all([testConnection(candidate), testMappingConnection(candidate)]);
    res.json({ ok: true, result: { jhcis, mapping } });
  } catch (error) { sendError(res, error, 400); }
});

app.post('/api/settings', async (req, res) => {
  try {
    const current = loadSettings();
    const candidate = settingsCandidate(current, req.body);
    const [jhcis, mapping] = await Promise.all([testConnection(candidate), testMappingConnection(candidate)]);
    const saved = saveSettings(candidate);
    res.json({ ok: true, result: { jhcis, mapping }, settings: publicSettings(saved), restartRequired: saved.webHost !== current.webHost || saved.webPort !== current.webPort });
  } catch (error) { sendError(res, error, 400); }
});

app.get('/api/status', async (_req, res) => {
  try {
    const settings = loadSettings();
    const result = await testConnection(settings);
    res.json({ ok: true, ...result, host: settings.host, port: settings.port, database: settings.database });
  } catch (error) { sendError(res, error, 503); }
});

app.get('/api/stock', async (_req, res) => {
  try {
    const asOf = _req.query.asOf || null;
    res.json({ ok: true, asOf, rows: await getStock(loadSettings(), null, asOf) });
  }
  catch (error) { sendError(res, error, 503); }
});

app.get('/api/lot-movements', async (req, res) => {
  try {
    const result = await getLotMovements(loadSettings(), req.query);
    res.json({ ok: true, result });
  } catch (error) { sendError(res, error, 400); }
});

app.get('/api/next-document', async (_req, res) => {
  try { res.json({ ok: true, result: await getNextDocument(loadSettings()) }); }
  catch (error) { sendError(res, error, 503); }
});

app.get('/api/issues', async (req, res) => {
  try { res.json({ ok: true, rows: await getRecentIssues(loadSettings(), req.query.limit) }); }
  catch (error) { sendError(res, error, 503); }
});

app.get('/api/issues/:outNo', async (req, res) => {
  try { res.json({ ok: true, result: await getIssueDetails(loadSettings(), req.params.outNo, req.query.runNo) }); }
  catch (error) { sendError(res, error, 404); }
});

app.get('/api/issues/:outNo/delete-check', async (req, res) => {
  try { res.json({ ok: true, result: await checkIssueDeletion(loadSettings(), req.params.outNo, req.query) }); }
  catch (error) { sendError(res, error, 400); }
});

app.delete('/api/issues/:outNo', async (req, res) => {
  try { res.json({ ok: true, result: await deleteIssue(loadSettings(), req.params.outNo, req.body) }); }
  catch (error) { sendError(res, error, 409); }
});

app.post('/api/issues', async (req, res) => {
  try { res.status(201).json({ ok: true, result: await issueToOuterStore(loadSettings(), req.body) }); }
  catch (error) { sendError(res, error, 400); }
});

app.get('/api/outer-store/report', async (req, res) => {
  try { res.json({ ok: true, result: await getOuterStoreReport(loadSettings(), req.query) }); }
  catch (error) { sendError(res, error, 400); }
});

app.get('/api/outer-store/:drugCode/trace', async (req, res) => {
  try { res.json({ ok: true, result: await getOuterStoreTrace(loadSettings(), req.params.drugCode, req.query) }); }
  catch (error) { sendError(res, error, 400); }
});

app.post('/api/outer-store/disposals', async (req, res) => {
  try { res.status(201).json({ ok: true, result: await disposeOuterStore(loadSettings(), req.body) }); }
  catch (error) { sendError(res, error, 409); }
});

app.get('/api/negative-stock/report', async (req, res) => {
  try { res.json({ ok: true, result: await getNegativeStockReport(loadSettings(), req.query) }); }
  catch (error) { sendError(res, error, 400); }
});

app.get('/api/negative-stock/:drugCode/trace', async (req, res) => {
  try { res.json({ ok: true, result: await getNegativeStockTrace(loadSettings(), req.params.drugCode, req.query) }); }
  catch (error) { sendError(res, error, 400); }
});

app.get('/api/outer-balance/report', async (req, res) => {
  try { res.json({ ok: true, result: await getOuterBalanceReport(loadSettings(), req.query) }); }
  catch (error) { sendError(res, error, 400); }
});

app.get('/api/outer-balance/:drugCode/trace', async (req, res) => {
  try { res.json({ ok: true, result: await getOuterBalanceTrace(loadSettings(), req.params.drugCode, req.query) }); }
  catch (error) { sendError(res, error, 400); }
});

app.get('/api/issue-anomalies/report', async (_req, res) => {
  try { res.json({ ok: true, result: await getIssueAnomalyReport(loadSettings()) }); }
  catch (error) { sendError(res, error, 400); }
});

app.get('/api/issue-anomalies/lot', async (req, res) => {
  try { res.json({ ok: true, result: await getIssueAnomalyTimeline(loadSettings(), req.query) }); }
  catch (error) { sendError(res, error, 400); }
});

app.get('/api/issue-anomalies/lot-correction', async (req, res) => {
  try { res.json({ ok: true, result: await getLotCorrectionPreview(loadSettings(), req.query) }); }
  catch (error) { sendError(res, error, 409); }
});

app.post('/api/issue-anomalies/lot-correction', async (req, res) => {
  try { res.json({ ok: true, result: await correctLotReference(loadSettings(), req.body) }); }
  catch (error) { sendError(res, error, 409); }
});

app.get('/api/code-map/stats', async (_req, res) => {
  try { res.json({ ok: true, result: await getCodeMapStats(loadSettings()) }); }
  catch (error) { sendError(res, error, 503); }
});

app.get('/api/code-map', async (req, res) => {
  try { res.json({ ok: true, rows: await listCodeMaps(loadSettings(), req.query.search) }); }
  catch (error) { sendError(res, error, 503); }
});

app.post('/api/code-map/preview', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) throw new Error('กรุณาเลือกไฟล์ mapping .xls หรือ .xlsx');
    res.json({ ok: true, result: await previewCodeMapImport(loadSettings(), req.file.buffer, req.file.originalname) });
  } catch (error) { sendError(res, error, 400); }
});

app.post('/api/code-map/import', async (req, res) => {
  try {
    const rows = Array.isArray(req.body.rows) ? req.body.rows : [];
    res.json({ ok: true, result: await saveCodeMapRows(loadSettings(), rows, req.body.fileName || 'excel-confirmed') });
  } catch (error) { sendError(res, error, 400); }
});

app.post('/api/code-map', async (req, res) => {
  try { res.status(201).json({ ok: true, result: await saveCodeMap(loadSettings(), req.body) }); }
  catch (error) { sendError(res, error, 400); }
});

app.put('/api/code-map/:workingCode', async (req, res) => {
  try { res.json({ ok: true, result: await saveCodeMap(loadSettings(), req.body, req.params.workingCode) }); }
  catch (error) { sendError(res, error, 400); }
});

app.delete('/api/code-map/:workingCode', async (req, res) => {
  try { res.json({ ok: true, result: await deleteCodeMap(loadSettings(), req.params.workingCode) }); }
  catch (error) { sendError(res, error, 404); }
});

app.post('/api/invc/preview', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) throw new Error('กรุณาเลือกไฟล์ disp_Import .xls หรือ .xlsx');
    res.json({ ok: true, result: await previewInvcImport(loadSettings(), req.file.buffer, req.file.originalname, req.body.outDate) });
  } catch (error) { sendError(res, error, 400); }
});

app.get('*', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

app.use((error, _req, res, _next) => {
  if (error instanceof multer.MulterError) return sendError(res, new Error(error.code === 'LIMIT_FILE_SIZE' ? 'ไฟล์ใหญ่เกิน 5 MB' : error.message), 400);
  return sendError(res, error, 400);
});

const settings = loadSettings();
const server = app.listen(settings.webPort, settings.webHost, () => {
  console.log(`JHCIS Drug Web: http://${settings.webHost}:${settings.webPort}`);
  initializeInvc(settings).then((result) => {
    if (result.imported) console.log(`INVC mapping initialized: ${result.imported} rows`);
  }).catch((error) => console.error(`INVC mapping initialization failed: ${error.message}`));
});

server.on('error', (error) => {
  console.error(`เปิดเว็บไม่ได้: ${error.message}`);
  process.exitCode = 1;
});
