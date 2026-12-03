# สถาปัตยกรรมและโครงสร้างไฟล์

เอกสารเวอร์ชัน: **1.6.21**
อัปเดตล่าสุด: **3 ธันวาคม 2026**

## สถาปัตยกรรม

```text
Browser: public/index.html + public/app.js
                │ HTTP/JSON /api/*
                ▼
          server.js (Express)
                │
       ┌────────┴─────────┐
       ▼                  ▼
lib/config.js        lib/jhcis.js
       │                  │
data/settings.json    MySQL jhcisdb ── JHCIS Desktop
```

หน้าเว็บไม่เชื่อม MySQL โดยตรง `server.js` รับคำขอและส่ง JSON ส่วน `lib/jhcis.js` ดูแล JHCIS และ `lib/invc.js` อ่าน Excel/เชื่อมฐาน Mapping ของ Laragon ด้วย connection แยก ห้ามสร้างตาราง Mapping ใน `jhcisdb`

## โครงสร้างไฟล์

```text
C:\laragon\www\11.-JHCIS-withdraw-JHCIS\
├─ AGENTS.md
├─ PROJECT_DOCUMENTATION.md
├─ PROJECT_DOCUMENTATION\
│  ├─ README.md
│  ├─ 01-PROJECT-OVERVIEW.md
│  ├─ 02-ARCHITECTURE-AND-FILES.md
│  ├─ 03-API-AND-WORKFLOWS.md
│  ├─ 04-JHCIS-DATABASE.md
│  ├─ 05-OPERATIONS-SECURITY-TESTING.md
│  ├─ FILE-VERSIONS.md
│  └─ CHANGELOG.md
├─ README.md
├─ package.json
├─ pnpm-lock.yaml
├─ server.js
├─ start.bat
├─ .htaccess
├─ .gitignore
├─ lib\
│  ├─ config.js
│  └─ jhcis.js
├─ public\
│  ├─ index.html
│  ├─ app.js
│  ├─ styles.css
│  └─ units.css
├─ data\
│  ├─ settings.json
│  └─ deletion-audit.ndjson
└─ test\validation.test.js
```

## หน้าที่ไฟล์โค้ด

| ไฟล์ | หน้าที่ |
|---|---|
| `server.js` | สร้าง Express app, static files, API routes และ error response |
| `lib/config.js` | ค่าเริ่มต้น validation การตั้งค่า บันทึกแบบ temp-rename และปิดบังรหัสผ่าน |
| `lib/jhcis.js` | เชื่อม MySQL, คำนวณ stock, ตรวจล็อต, สร้าง/อ่าน/ลบใบเบิก, ตรวจผลต่อยอดคลังย่อยแบบแยก PCU และใช้ตัวจับคู่ใบรับร่วมกันใน History, พรีวิวลบ และตรวจซ้ำภายใต้ชุดล็อกเดิม |
| `lib/invc.js` | อ่าน/รวม Excel, จับคู่รหัส, ตรวจขนาดบรรจุ, จัดสรร FEFO และดูแล Mapping ใน Laragon |
| `lib/outer-store.js` | คำนวณยอดคลังย่อยตามช่วงวันที่และหนึ่งประเภทยา ตรวจยอดก่อนบันทึกเฉพาะ `drugstoretoloan` |
| `lib/negative-stock.js` | คำนวณยอดยกมา/รับ/จ่าย/คงเหลือรายเดือนและบัญชีติดลบแบบ read-only ตาม `rdrugstore_all` |
| `lib/outer-balance-report.js` | รายงานคงเหลือคลังนอกทุกสถานะตามตัวกรอง และรายละเอียดรับ–จ่ายแบบ read-only |
| `lib/issue-anomalies.js` | อ่าน movement คลังใหญ่ จับใบย้อนหลังที่เกินยอดปลอดภัย และสร้างไทม์ไลน์ล็อตแบบ read-only |
| `lib/lot-correction.js` | ใช้ตัวจับคู่เอกสารร่วมใน Preview/ตรวจซ้ำภายใต้ named lock เดิม ก่อนบันทึก audit และแก้ Lot ใน detail ที่ยืนยันแล้ว |
| `public/index.html` | หน้าเบิก ประวัติ ตั้งค่า และ dialog |
| `public/app.js` | state ฝั่ง browser, fetch API, draft, render และ event handlers |
| `public/invc.js` | หน้า import, แก้ QTY_DISP, ลบรายการ และส่งรายการพร้อมเบิกเข้าสู่ร่าง |
| `public/invc.css` | พื้นผิวต่อเนื่องสำหรับนำเข้า INVC/คู่ยา หัวตารางติด และกล่องตรวจไฟล์/แก้คู่ยาแบบ scoped |
| `public/outer-store.js` | ตัวกรองช่วงและประเภท ตะกร้า และป้องกันผลตอบกลับเก่าหลังเปลี่ยนประเภท |
| `public/outer-store.css` | ตัวกรองและสรุปแบบแถวเดียว พื้นที่รายงาน/ตะกร้าร่วมกัน และซ้อนตะกร้าเมื่อ viewport ไม่เกิน 1450px; สโคป CSS ใหม่เฉพาะหน้าและ dialog สองตัวของหน้านี้ |
| `public/negative-stock.js` | เลือกเดือน/ปี พ.ศ. โหลด ค้นหา และแสดงรายงาน/รายละเอียดวันที่เริ่มติดลบ |
| `public/negative-stock.css` | พื้นผิวต่อเนื่อง หัวตารางติดใต้ navigation เมื่อเลื่อนหน้า และจำกัดการเลื่อนภายในตารางไว้สำหรับจอแคบ |
| `public/outer-balance-report.js` | รอเดือน/ปี/ประเภทครบ เปิดปุ่มค้นหาเมื่อพร้อม จัดการ multi-select การเรียง ตาราง และ Popup รายละเอียด |
| `public/outer-balance-report.css` | ตัวกรองและแถบสรุปกระชับ หัวตารางติดด้านบน และสไตล์จำกัดที่หน้าคงเหลือคลังนอก/กล่องรายละเอียด |
| `public/issue-anomalies.js` | โหลด ค้นหา เรียงรายการ ใส่ tooltip ชื่อยาเต็ม เปิดไทม์ไลน์ และควบคุมแก้ Lot |
| `public/issue-anomalies.css` | พื้นผิวต่อเนื่อง หัวตารางติด คง ellipsis และจัดสไตล์กล่อง Timeline/แก้ Lot แบบ scoped |
| `public/styles.css` | รูปแบบหน้าจอหลักและ responsive layout |
| `public/units.css` | รูปแบบข้อมูลหน่วยและล็อต |
| `public/stock-withdrawal.css` | พื้นผิวต่อเนื่องเฉพาะ `#stockPage` และกล่อง `#confirmDialog`; ตัวกรอง ใบเบิก รายการล็อต และรายละเอียดเคลื่อนไหว |
| `public/settings.css` | พื้นผิวต่อเนื่องเฉพาะ `#settingsPage`; แบ่ง JHCIS, Mapping และการเปิดเว็บภายในฟอร์มเดิม |
| `public/workspace.css` | โหลดท้ายสุดเพื่อจัดรูปแบบร่วมและเมนูบรรทัดเดียว; ลดกรอบในสองหน้าคลังนอกและยึดหัวตารางเมื่อเลื่อนหน้าบนเดสก์ท็อป |
| `public/issue-history.css` | พื้นผิวต่อเนื่อง ตารางประวัติหัวติด และสไตล์เฉพาะกล่องรายละเอียดใบเบิก/ยืนยันลบ |
| `test/validation.test.js` | ทดสอบ request validation และหมวดรหัสยา |
| `test/invc.test.js` | ทดสอบอ่านไฟล์เก่า การรวมรหัส ขนาดบรรจุ และ FEFO |
| `test/outer-store.test.js` | ทดสอบยอดตั้งต้น รายงาน ไทม์ไลน์ และสัญญา INSERT แบบจำลอง |
| `test/outer-store-ui.test.js` | ทดสอบ UI แบบจำลอง: การสลับประเภท ตะกร้า ผลตอบกลับเก่า หมวดว่าง และการดึงยอดใหม่ |
| `test/issue-deletion.test.js` | ทดสอบผลกระทบก่อนลบ การอ่านภายใต้ lock และคำเตือนแบบไม่บล็อกการลบ |
| `test/negative-stock.test.js` | ทดสอบรอบติดลบ ตัวกรองชนิดยา วันที่ และยืนยันว่าโมดูลไม่มีคำสั่งเขียนฐานข้อมูล |
| `test/outer-balance-report.test.js` | ทดสอบสูตรคงเหลือ ตัวกรอง ขอบเขต read-only และป้องกันการโหลดรายงานอัตโนมัติ |
| `test/issue-anomalies.test.js` | ทดสอบสูตรยอดปลอดภัย Physical lot และยืนยันว่าโมดูลไม่มีคำสั่งเขียนฐานข้อมูล |
| `start.bat` | ตรวจ Node/dependencies และเปิด server |
| `.htaccess` | Redirect Apache `/web/` ไปพอร์ต Node.js |

## ไฟล์ข้อมูล

- `data/settings.json` มีค่าการเชื่อมต่อและรหัสผ่านจริง ห้ามเผยแพร่
- `data/deletion-audit.ndjson` สำเนารายการก่อนลบ หนึ่ง JSON ต่อบรรทัด ไม่ใช่ระบบกู้คืนอัตโนมัติ
- `data/lot-correction-audit.ndjson` เก็บข้อมูลเดิม เหตุผล ผลคาดการณ์ และสถานะการแก้ Lot
- `node_modules/` และค่าตั้งจริงไม่ใช่ source code และไม่ควรเก็บใน Git
