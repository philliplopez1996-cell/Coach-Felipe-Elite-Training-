/**
 * Coach Felipe Elite Training — booking sheet connector
 *
 * Paste this into the "Coach Felipe Bookings" sheet:
 *   Extensions > Apps Script > replace everything with this file > Save.
 * Then run setup() once (Run button), approve the permissions, and
 * Deploy > New deployment > Web app:
 *   Execute as: Me    Who has access: Anyone
 * Copy the Web app URL and give it to Claude (it goes in script.js as BOOKING_API).
 *
 * What it does:
 *   - Website booking requests are added here as "pending" and you get an email.
 *   - The website reads ONLY date, time and status from here (never names or phones),
 *     so every parent sees which slots are free, pending or booked.
 *   - To lock in a session, change its Status to "booked". To free it, "cancelled".
 *   - You can also add rows by hand, e.g. 2026-12-12 | 9:30 | booked.
 */

// Where booking emails go. Leave '' to use the sheet owner's email.
const NOTIFY_EMAIL = '';
const SHEET_NAME = ''; // '' = first tab

const COLS = ['Date', 'Time', 'Status', 'Plan', "Kid's name", "Kid's age", 'Position(s)',
  "Parent's name", "Parent's phone", "Parent's email", 'Notes', 'Requested at'];
const ACTIVE = ['pending', 'booked'];

function getSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  return SHEET_NAME ? ss.getSheetByName(SHEET_NAME) : ss.getSheets()[0];
}

/** Run once from the editor: headers, plain-text date/time, status dropdown and colors. */
function setup() {
  const sh = getSheet_();
  sh.getRange(1, 1, 1, COLS.length).setValues([COLS]).setFontWeight('bold');
  sh.setFrozenRows(1);
  sh.getRange('A:B').setNumberFormat('@');
  const rule = SpreadsheetApp.newDataValidation()
    .requireValueInList(['pending', 'booked', 'cancelled'], true)
    .setAllowInvalid(false).build();
  sh.getRange('C2:C').setDataValidation(rule);
  const c = sh.getRange('C2:C');
  sh.setConditionalFormatRules([
    SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('pending').setBackground('#FFF3C4').setRanges([c]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('booked').setBackground('#FFD6D6').setRanges([c]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('cancelled').setFontColor('#999999').setRanges([c]).build(),
  ]);
  sh.autoResizeColumns(1, COLS.length);
}

// ---- helpers ----
function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/** Accepts 2026-12-12, 12/12/2026, 12/12/26 → 2026-12-12 */
function normDate_(v) {
  v = String(v || '').trim();
  let m = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2);
  m = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (m) {
    const y = m[3].length === 2 ? '20' + m[3] : m[3];
    return y + '-' + ('0' + m[1]).slice(-2) + '-' + ('0' + m[2]).slice(-2);
  }
  return '';
}

/** Accepts 09:30, 9:30, 9:30 AM, 1:45 PM, 13:45 → HH:MM (24h) */
function normTime_(v) {
  v = String(v || '').trim().toUpperCase();
  const m = v.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?$/);
  if (!m) return '';
  let h = parseInt(m[1], 10);
  if (m[3] === 'PM' && h < 12) h += 12;
  if (m[3] === 'AM' && h === 12) h = 0;
  // Bare times like "1:45" with no AM/PM: sessions run 9:30 AM–6 PM, so 1–6 means PM.
  if (!m[3] && h >= 1 && h <= 6) h += 12;
  return ('0' + h).slice(-2) + ':' + m[2];
}

/** Stops a parent's text from being treated as a spreadsheet formula. */
function safe_(v) {
  v = String(v == null ? '' : v).slice(0, 500);
  return /^[=+\-@]/.test(v) ? "'" + v : v;
}

function activeSlots_() {
  const sh = getSheet_();
  const last = sh.getLastRow();
  if (last < 2) return [];
  const rows = sh.getRange(2, 1, last - 1, 3).getDisplayValues();
  const out = [];
  rows.forEach(r => {
    const date = normDate_(r[0]), time = normTime_(r[1]);
    const status = String(r[2] || 'pending').trim().toLowerCase();
    if (date && time && ACTIVE.indexOf(status) !== -1) out.push({ date: date, time: time, status: status });
  });
  return out;
}

// ---- website reads slot statuses (no personal info) ----
function doGet() {
  return json_({ slots: activeSlots_() });
}

// ---- website sends a booking request ----
function doPost(e) {
  let d;
  try { d = JSON.parse(e.postData.contents); } catch (err) { return json_({ ok: false, error: 'bad request' }); }
  if (d.website) return json_({ ok: true }); // hidden spam-trap field was filled in

  const date = normDate_(d.date), time = normTime_(d.time);
  if (!date || !time) return json_({ ok: false, error: 'missing date or time' });

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const taken = activeSlots_().some(s => s.date === date && s.time === time);
    if (taken) return json_({ ok: false, taken: true });

    getSheet_().appendRow([
      date, time, 'pending', safe_(d.plan), safe_(d.kidsName), safe_(d.kidsAge), safe_(d.positions),
      safe_(d.parentName), safe_(d.phone), safe_(d.email), safe_(d.notes),
      Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd h:mm a'),
    ]);
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }

  try {
    const to = NOTIFY_EMAIL || Session.getEffectiveUser().getEmail();
    MailApp.sendEmail({
      to: to,
      replyTo: /@/.test(d.email || '') ? d.email : undefined,
      subject: 'New booking request — ' + (d.dateLabel || date) + ' at ' + (d.timeLabel || time),
      body: [
        'Plan: ' + (d.plan || ''),
        'When: ' + (d.dateLabel || date) + ' at ' + (d.timeLabel || time),
        "Kid: " + (d.kidsName || '') + ' (age ' + (d.kidsAge || '?') + ') — ' + (d.positions || ''),
        'Parent: ' + (d.parentName || '') + ' — ' + (d.phone || '') + ' — ' + (d.email || ''),
        'Notes: ' + (d.notes || '(none)'),
        '',
        'It shows as PENDING on the website. To lock it in, open the Coach Felipe Bookings sheet',
        'and change its Status to "booked". To free the slot, change it to "cancelled".',
        SpreadsheetApp.getActiveSpreadsheet().getUrl(),
      ].join('\n'),
    });
  } catch (err) { /* the request is saved even if the email fails */ }

  return json_({ ok: true });
}
