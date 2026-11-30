const fs = require('fs');
const path = require('path');

const dataDir = process.env.JHCIS_WEB_DATA_DIR || path.join(__dirname, '..', 'data');
const settingsPath = path.join(dataDir, 'settings.json');

const defaults = {
  host: '127.0.0.1',
  port: 3333,
  database: 'jhcisdb',
  user: 'root',
  password: '',
  pcuCode: '05957',
  mappingHost: '127.0.0.1',
  mappingPort: 3306,
  mappingDatabase: 'jhcis_drug_web',
  mappingUser: 'root',
  mappingPassword: '',
  webHost: '127.0.0.1',
  webPort: 3080,
};

function normalize(input = {}) {
  const output = {
    host: String(input.host || defaults.host).trim(),
    port: Number(input.port || defaults.port),
    database: String(input.database || defaults.database).trim(),
    user: String(input.user || defaults.user).trim(),
    password: String(input.password ?? defaults.password),
    pcuCode: String(input.pcuCode || defaults.pcuCode).trim(),
    mappingHost: String(input.mappingHost || defaults.mappingHost).trim(),
    mappingPort: Number(input.mappingPort || defaults.mappingPort),
    mappingDatabase: String(input.mappingDatabase || defaults.mappingDatabase).trim(),
    mappingUser: String(input.mappingUser || defaults.mappingUser).trim(),
    mappingPassword: String(input.mappingPassword ?? defaults.mappingPassword),
    webHost: String(input.webHost || defaults.webHost).trim(),
    webPort: Number(input.webPort || defaults.webPort),
  };

  if (!output.host || !output.database || !output.user || !output.pcuCode
    || !output.mappingHost || !output.mappingDatabase || !output.mappingUser) {
    throw new Error('กรุณากรอกข้อมูลการเชื่อมต่อให้ครบ');
  }
  if (!Number.isInteger(output.port) || output.port < 1 || output.port > 65535) {
    throw new Error('พอร์ตฐานข้อมูลไม่ถูกต้อง');
  }
  if (!Number.isInteger(output.mappingPort) || output.mappingPort < 1 || output.mappingPort > 65535) {
    throw new Error('พอร์ตฐานข้อมูล Mapping ของ Laragon ไม่ถูกต้อง');
  }
  if (!Number.isInteger(output.webPort) || output.webPort < 1 || output.webPort > 65535) {
    throw new Error('พอร์ตเว็บไม่ถูกต้อง');
  }
  if (!/^[0-9A-Za-z_]+$/.test(output.database)) {
    throw new Error('ชื่อฐานข้อมูลมีอักขระที่ไม่รองรับ');
  }
  if (!/^[0-9A-Za-z_]+$/.test(output.mappingDatabase)) {
    throw new Error('ชื่อฐานข้อมูล Mapping มีอักขระที่ไม่รองรับ');
  }
  if (output.mappingDatabase.toLowerCase() === 'jhcisdb') {
    throw new Error('ห้ามใช้ jhcisdb เป็นฐาน Mapping กรุณาใช้ฐานของ Laragon แยกต่างหาก');
  }
  const localHosts = new Set(['localhost', '127.0.0.1', '::1']);
  const sameHost = output.host.toLowerCase() === output.mappingHost.toLowerCase()
    || (localHosts.has(output.host.toLowerCase()) && localHosts.has(output.mappingHost.toLowerCase()));
  if (sameHost && output.port === output.mappingPort) {
    throw new Error('ฐาน Mapping ต้องใช้ MySQL ของ Laragon คนละพอร์ต/เซิร์ฟเวอร์กับ JHCIS');
  }
  if (!/^[0-9]{5,9}$/.test(output.pcuCode)) {
    throw new Error('รหัสสถานบริการต้องเป็นตัวเลข 5-9 หลัก');
  }
  return output;
}

function loadSettings() {
  fs.mkdirSync(dataDir, { recursive: true });
  if (!fs.existsSync(settingsPath)) return { ...defaults };
  return normalize({ ...defaults, ...JSON.parse(fs.readFileSync(settingsPath, 'utf8')) });
}

function saveSettings(input) {
  const current = loadSettings();
  const settings = normalize({ ...current, ...input });
  fs.mkdirSync(dataDir, { recursive: true });
  const tempPath = `${settingsPath}.tmp`;
  fs.writeFileSync(tempPath, `${JSON.stringify(settings, null, 2)}\n`, 'utf8');
  fs.renameSync(tempPath, settingsPath);
  return settings;
}

function publicSettings(settings = loadSettings()) {
  return {
    ...settings,
    password: settings.password ? '********' : '',
    mappingPassword: settings.mappingPassword ? '********' : '',
  };
}

module.exports = { dataDir, loadSettings, normalize, publicSettings, saveSettings };
