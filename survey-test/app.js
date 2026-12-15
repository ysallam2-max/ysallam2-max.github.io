"use strict";
/* Surveying report — نسخة الويب (للمساح فقط). نفس منطق تطبيق أندرويد v0.41.
   لا خادم خاص: الصفحة تتعامل مع Google Sheets مباشرة من متصفح المستخدم. */

// ============================= الإعدادات =============================
const CONFIG = {
  SPREADSHEET_ID: "1eeZG9S4nwypYj_2cmT7cyJyGEOA3VO3bePfnBzWdghU",
  // يملؤه المالك: Web OAuth client جديد خاص بصفحة الويب فقط (لا يُعدَّل client التطبيق الحالي).
  CLIENT_ID: "157563967216-td2dqpijp3g0bp3jc652q02vlife61e5.apps.googleusercontent.com",
  // يملؤه المالك من جوجل كلاود: Browser API key مقيّد، بعد تفعيل Google Picker API.
  PICKER_API_KEY: "AIzaSyB4XjExNueyPzLSs7t6vB7Ams4h4tHhSQc",
  // رقم مشروع جوجل كلاود (الجزء الرقمي من معرّف العميل) — مطلوب لمنح الوصول للملف المختار مع نطاق drive.file.
  APP_ID: "157563967216",
  SCOPE: "openid email https://www.googleapis.com/auth/drive.file",
  VERSION: "0.45-web-test",
  OWNER_EMAILS: ["ysallam2@gmail.com"],
  WHATSAPP: "https://wa.me/201030139555",
  USERS_TAB: "المستخدمون",
  LEAVE_TAB: "Absence",
  WORK_HEADERS: ["التاريخ", "الوقت", "اسم المساح", "اسم المساعد", "بند العمل", "الاستشاري", "مساعد اخر ان وجد"],
  LEAVE_HEADERS: ["التاريخ", "الاسم", "الوظيفة", "السبب", "المشرف", "ملاحظات"],
  SHEETS_BASE: "https://sheets.googleapis.com/v4/spreadsheets",
};
const MOCK = true; // The preview never uses live Google services.
const TEST_BUILD = true;
/** هل الجهاز متصل؟ في وضع الاختبار يمكن محاكاة الانقطاع بـ ?offline=1. */
function isOnline() {
  if (MOCK && new URLSearchParams(location.search).has("offline")) return false;
  return navigator.onLine !== false;
}

// ============================= أدوات عامة =============================
const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
function ltr(s) { return "\u2066" + s + "\u2069"; }
function pad2(n) { return String(n).padStart(2, "0"); }
function parseDay(s) { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ""); if (!m) return null; const d = new Date(+m[1], +m[2] - 1, +m[3]); return isNaN(d) ? null : d; }
function toDay(d) { return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()); }
function addDays(day, n) { const d = parseDay(day); if (!d) return day; d.setDate(d.getDate() + n); return toDay(d); }
function today() { return toDay(new Date()); }
function fmtDMY(day) { const d = parseDay(day); return d ? pad2(d.getDate()) + "-" + pad2(d.getMonth() + 1) + "-" + d.getFullYear() : day; }
function dayName(day) { const d = parseDay(day); return d ? d.toLocaleDateString("ar-EG", { weekday: "long" }) : ""; }
function sameName(a, b) { return (a || "").trim().toLowerCase() === (b || "").trim().toLowerCase(); }
function normEmail(s) { return (s || "").trim().toLowerCase(); }
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } },
  del(k) { try { localStorage.removeItem(k); return true; } catch (e) { return false; } },
};

// ============================= الرسائل (bannerKindOf) =============================
const ERROR_MARKERS = ["تعذر", "لم ", "رفض", "انتهت", "لا يوجد", "غير ", "فشل", "خطأ", "يلزم", "تنبيه", "عندك", "يطلب الانتظار", "أعد ", "ممنوع", "مكرر", "لم يطابق"];
function bannerKindOf(msg) {
  if (msg.startsWith("تم")) return "ok";
  if (msg.startsWith("جارٍ") || msg.startsWith("معاينة")) return "info";
  if (ERROR_MARKERS.some(w => msg.includes(w))) return "err";
  return "info";
}

// ============================= سجل الاقتراحات (History) =============================
const History = {
  MAX: 200,
  rank(stats) { return stats.slice().sort((a, b) => b.count - a.count || b.last - a.last); },
  record(stats, value, now) {
    const v = (value || "").trim(); if (!v) return stats;
    const old = stats.find(s => s.name.toLowerCase() === v.toLowerCase());
    const upd = stats.filter(s => s.name.toLowerCase() !== v.toLowerCase());
    upd.push({ name: v, count: (old ? old.count : 0) + 1, last: now });
    return History.rank(upd).slice(0, History.MAX);
  },
  suggest(stats, typed, limit) {
    const t = (typed || "").trim();
    return History.rank(stats).map(s => s.name)
      .filter(n => n.toLowerCase() !== t.toLowerCase() && (!t || n.toLowerCase().includes(t.toLowerCase())))
      .slice(0, limit || 5);
  },
};

// ============================= فترات الإجازات (LeavePeriod) =============================
const MONTHS_AR = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
const LeavePeriod = {
  of(day) { const d = parseDay(day); if (!d) return null; let k = d.getDate() >= 21 ? d.getMonth() + 2 : d.getMonth() + 1; return k === 13 ? { year: d.getFullYear() + 1, k: 1 } : { year: d.getFullYear(), k }; },
  end(m) { return new Date(m.year, m.k - 1, 20); },
  start(m) { const e = LeavePeriod.end(m); return new Date(e.getFullYear(), e.getMonth() - 1, 21); },
  next(m) { return m.k === 12 ? { year: m.year + 1, k: 1 } : { year: m.year, k: m.k + 1 }; },
  prev(m) { return m.k === 1 ? { year: m.year - 1, k: 12 } : { year: m.year, k: m.k - 1 }; },
  label(m) { return MONTHS_AR[m.k - 1] + " " + m.year; },
  range(m) { return fmtDMY(toDay(LeavePeriod.start(m))) + " - " + fmtDMY(toDay(LeavePeriod.end(m))); },
  daysIn(rows, name, m) {
    const from = toDay(LeavePeriod.start(m)), to = toDay(LeavePeriod.end(m));
    return rows.filter(r => sameName(r.name, name) && r.date >= from && r.date <= to).sort((a, b) => a.date < b.date ? -1 : 1);
  },
};

// ============================= قراءة قيم الشيت (Review) =============================
function cellDate(v) {
  if (typeof v === "number") { const d = new Date(Math.round(v - 25569) * 86400000); return d.getUTCFullYear() + "-" + pad2(d.getUTCMonth() + 1) + "-" + pad2(d.getUTCDate()); }
  return (v == null ? "" : String(v)).trim();
}
function cellTime(v) {
  if (typeof v === "number") { const s = Math.round(v * 86400) % 86400; return pad2(Math.floor(s / 3600)) + ":" + pad2(Math.floor(s % 3600 / 60)); }
  return (v == null ? "" : String(v)).trim().slice(0, 5);
}
function parseWorkRows(values) {
  if (!values) return [];
  const out = [];
  for (let i = 1; i < values.length; i++) {
    const r = values[i] || [];
    const row = { date: cellDate(r[0]), time: cellTime(r[1]), surveyor: String(r[2] || "").trim(), assistant: String(r[3] || "").trim(), work: String(r[4] || "").trim(), consultant: String(r[5] || "").trim(), other: String(r[6] || "").trim() };
    if (row.date || row.surveyor || row.work) out.push(row);
  }
  return out;
}
function parseLeaveRows(values) {
  if (!values) return [];
  const out = [];
  for (let i = 1; i < values.length; i++) {
    const r = values[i] || [];
    const row = { date: cellDate(r[0]), name: String(r[1] || "").trim(), role: String(r[2] || "").trim(), reason: String(r[3] || "").trim(), by: String(r[4] || "").trim() };
    if (row.date && row.name) out.push(row);
  }
  return out;
}
// تسلسل جوجل للتاريخ/الوقت (Sheets.serials)
function serialsOf(iso) {
  const d = new Date(iso);
  const dateSerial = Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000) + 25569;
  const timeSerial = (d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds()) / 86400;
  return [dateSerial, timeSerial];
}
/** ثواني اليوم من خلية وقت: رقم متسلسل من جوجل أو نص "HH:MM" أو "HH:MM:SS". -1 يعني غير معروف. */
function cellSecs(v) {
  if (typeof v === "number") return Math.round(v * 86400) % 86400;
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(String(v == null ? "" : v).trim());
  return m ? (+m[1]) * 3600 + (+m[2]) * 60 + (+(m[3] || 0)) : -1;
}
/** نفس التسجيل؟ التاريخ + الوقت بالثانية + اسم المساح فقط (أعمدة A و B و C لا يحوّلها جوجل).
 *  لا نطابق على بند العمل لأنه قد يُخزَّن رقمًا أو تاريخًا، وهذا ما كان يعطي «غير موجود» خطأً فيتكرر الصف. */
function sameEntryKey(row, e) {
  const t = new Date(e.deviceTimeIso); if (isNaN(t)) return false;
  const secs = t.getHours() * 3600 + t.getMinutes() * 60 + t.getSeconds();
  return cellDate(row[0]) === toDay(t) && cellSecs(row[1]) === secs &&
    sameName(String(row[2] == null ? "" : row[2]), e.surveyorName);
}
/** يمنع جوجل من تحويل النص إلى رقم أو تاريخ أو منطقي أو معادلة. البادئة ' لا تُخزَّن في الخلية نفسها. */
function safeCell(s) {
  s = String(s == null ? "" : s); if (!s) return s;
  const t = s.trim();
  const risky = /^['=+\-@.$%(]/.test(t) || /^[0-9\u0660-\u0669\u06F0-\u06F9]/.test(t) || /^(true|false)$/i.test(t);
  return risky ? "'" + s : s;
}

/** هل هذا الصف في الشيت هو نفس التسجيل المعروض على الشاشة؟ (تاريخ + دقيقة + اسم + مساعد + بند + استشاري + مساعد آخر) */
function matchesRow(raw, target) {
  if (!raw) return false;
  const t = i => String(raw[i] == null ? "" : raw[i]).trim();
  return cellDate(raw[0]) === target.date && cellTime(raw[1]) === target.time &&
    t(2) === target.surveyor && t(3) === target.assistant && t(4) === target.work && t(5) === target.consultant && t(6) === target.other;
}

/** هل هذا التسجيل في طابور المتصفح هو نفس صف الشيت؟ (نفس اليوم والدقيقة والاسم والبند) */
function sameEntryAsRow(e, r) {
  const t = new Date(e.deviceTimeIso);
  if (isNaN(t)) return false;
  const day = toDay(t), hm = pad2(t.getHours()) + ":" + pad2(t.getMinutes());
  return day === r.date && hm === r.time && sameName(e.surveyorName, r.surveyor) && String(e.workItem || "").trim() === r.work;
}

// ============================= المستخدمون والأدوار (Users) =============================
function parseRole(s) {
  const t = (s || "").trim().toLowerCase();
  if (t === "مساعد" || t === "assistant") return "ASSISTANT";
  if (t === "مساح" || t === "surveyor") return "SURVEYOR";
  if (t === "مشرف" || t === "supervisor") return "SUPERVISOR";
  if (["إدارة", "ادارة", "مشرف عام", "general", "admin"].includes(t)) return "GENERAL";
  return null;
}
function parseActive(s) { return !["غير فعال", "غير مفعل", "inactive", "disabled", "no", "false", "0"].includes((s || "").trim().toLowerCase()); }
const emailRe = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
function parseUsers(values) {
  if (!values) return null;
  const out = [];
  for (let i = 1; i < values.length; i++) {
    const r = values[i] || [];
    const email = normEmail(r[0]), role = parseRole(r[1]); if (!role) continue;
    const name = String(r[2] || "").trim(), active = parseActive(r[3]);
    out.push({ email: role === "ASSISTANT" && !emailRe.test(email) ? "" : email, role, name, active });
  }
  return out;
}
function roleOf(email, rows) {
  const e = normEmail(email); if (!e) return null;
  if (CONFIG.OWNER_EMAILS.includes(e)) return "GENERAL";
  if (rows == null) return null;
  const hit = rows.find(r => r.email && r.email === e && r.active && r.role !== "ASSISTANT");
  return hit ? hit.role : null;
}
function displayName(email, rows) {
  const e = normEmail(email);
  const hit = (rows || []).find(r => r.email && r.email === e && r.role !== "ASSISTANT" && r.name);
  return hit ? hit.name : null;
}
function assistantsOf(rows) {
  const seen = new Set(), out = [];
  (rows || []).filter(r => r.role === "ASSISTANT" && r.active && r.name).forEach(r => {
    const k = r.name.toLowerCase(); if (!seen.has(k)) { seen.add(k); out.push(r.name); }
  });
  return out.sort((a, b) => a.localeCompare(b, "ar"));
}
const ROLE_SUBTITLE = { SURVEYOR: "تسجيل أعمال المساحة", SUPERVISOR: "متابعة أعمال المساحة", GENERAL: "إدارة التطبيق", ASSISTANT: "مساعد" };

// ============================= حالة الإرسال (QueueStatus / LastSync) =============================
function queueSummary(pending, uncertain, sent) {
  if (uncertain > 0) return "يوجد تسجيل غير مؤكد. افحص الشيت قبل إعادة الإرسال.";
  if (pending > 0) return "تسجيلات محفوظة على الهاتف تنتظر الإرسال. لا تُدخلها مرة أخرى.";
  if (sent > 0) return "تم تأكيد إرسال التسجيلات الجديدة المحفوظة. لا توجد تسجيلات جديدة معلقة.";
  return "لا توجد تسجيلات جديدة محفوظة.";
}
function lastSyncText(lastMs, nowMs) {
  if (!lastMs || lastMs <= 0) return "آخر مزامنة ناجحة: لم تتم بعد";
  const t = new Date(lastMs), now = new Date(nowMs);
  const hm = pad2(t.getHours()) + ":" + pad2(t.getMinutes());
  if (toDay(t) === toDay(now)) return "آخر مزامنة ناجحة: اليوم " + ltr(hm);
  const y = new Date(now); y.setDate(y.getDate() - 1);
  if (toDay(t) === toDay(y)) return "آخر مزامنة ناجحة: أمس " + ltr(hm);
  return "آخر مزامنة ناجحة: " + ltr(t.getFullYear() + "-" + pad2(t.getMonth() + 1) + "-" + pad2(t.getDate()) + " " + hm);
}

// ============================= طبقة الشيت (Sheets REST) =============================
class HttpErr extends Error { constructor(code, body) { super("HTTP " + code); this.code = code; this.body = body; } }
function q(tab) { return "'" + tab.replace(/'/g, "''") + "'"; }

class TokenErr extends Error { constructor(kind) { super("TOKEN " + kind); this.kind = kind; } }
const CALL_TIMEOUT_MS = 30000;

const Sheets = {
  async call(method, url, body) {
    const attempt = async () => {
      if (MOCK) return MockApi.call(method, url, body);
      const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), CALL_TIMEOUT_MS);
      try {
        const res = await fetch(url, {
          method, signal: ctl.signal,
          headers: { "Authorization": "Bearer " + Session.token, "Content-Type": "application/json" },
          body: body ? JSON.stringify(body) : undefined,
        });
        const text = await res.text();
        if (!res.ok) throw new HttpErr(res.status, text);
        return text ? JSON.parse(text) : {};
      } finally { clearTimeout(timer); }
    };
    try { return await attempt(); }
    catch (e) {
      // 401 يعني أن جوجل رفضت الطلب قبل تنفيذه، فإعادة المحاولة بعد تجديد الجلسة آمنة.
      if (e instanceof HttpErr && e.code === 401) { await Session.refreshToken(); return await attempt(); }
      throw e;
    }
  },
  async targetTabTitle() {
    const r = await Sheets.call("GET", `${CONFIG.SHEETS_BASE}/${CONFIG.SPREADSHEET_ID}?fields=sheets.properties`);
    for (const s of (r.sheets || [])) { const p = s.properties; if (p.sheetId === 0) return p.title; }
    throw new Error("لم يتم العثور على ورقة التسجيل الأصلية (gid=0). لم يتم إرسال أي تسجيل.");
  },
  async validateHeaders(tab) {
    const r = await Sheets.call("GET", `${CONFIG.SHEETS_BASE}/${CONFIG.SPREADSHEET_ID}/values/${encodeURIComponent(q(tab) + "!A1:G1")}`);
    const row = (r.values || [[]])[0] || [];
    const actual = [0, 1, 2, 3, 4, 5, 6].map(i => String(row[i] || "").trim());
    if (JSON.stringify(actual) !== JSON.stringify(CONFIG.WORK_HEADERS)) throw new Error("ترتيب أعمدة الشيت تغيّر. لم يتم إرسال أي تسجيل.");
  },
  async readRows(tab) {
    const r = await Sheets.call("GET", `${CONFIG.SHEETS_BASE}/${CONFIG.SPREADSHEET_ID}/values/${encodeURIComponent(q(tab) + "!A:G")}?valueRenderOption=UNFORMATTED_VALUE`);
    return parseWorkRows(r.values);
  },
  async readLeaves() {
    try {
      const r = await Sheets.call("GET", `${CONFIG.SHEETS_BASE}/${CONFIG.SPREADSHEET_ID}/values/${encodeURIComponent(q(CONFIG.LEAVE_TAB) + "!A:F")}?valueRenderOption=UNFORMATTED_VALUE`);
      return parseLeaveRows(r.values);
    } catch (e) { if (e instanceof HttpErr && (e.code === 400 || e.code === 404)) return null; throw e; }
  },
  async readUsers() {
    try {
      const r = await Sheets.call("GET", `${CONFIG.SHEETS_BASE}/${CONFIG.SPREADSHEET_ID}/values/${encodeURIComponent(q(CONFIG.USERS_TAB) + "!A:F")}`);
      return parseUsers(r.values);
    } catch (e) { if (e instanceof HttpErr && (e.code === 400 || e.code === 404)) return null; throw e; }
  },
  async append(tab, e) {
    const t = new Date(e.deviceTimeIso);
    const cells = [toDay(t), pad2(t.getHours()) + ":" + pad2(t.getMinutes()) + ":" + pad2(t.getSeconds()),
      safeCell(e.surveyorName), safeCell(e.assistant), safeCell(e.workItem), safeCell(e.consultant), safeCell(e.otherAssistant)];
    await Sheets.call("POST", `${CONFIG.SHEETS_BASE}/${CONFIG.SPREADSHEET_ID}/values/${encodeURIComponent(q(tab) + "!A:G")}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`, { values: [cells] });
  },
  /**
   * تعديل بند صف موجود: قراءة حيّة، مطابقة بالمحتوى، كتابة خلية البند وحدها، ثم قراءة تحقق.
   * يرفض إن لم يجد الصف أو وجده مكررًا، فلا يمكن لشاشة قديمة أن تكتب على صف آخر.
   */
  async updateWork(tab, target, newWork) {
    const r = await Sheets.call("GET", `${CONFIG.SHEETS_BASE}/${CONFIG.SPREADSHEET_ID}/values/${encodeURIComponent(q(tab) + "!A:G")}?valueRenderOption=UNFORMATTED_VALUE`);
    const values = r.values || [];
    const hits = [];
    for (let i = 1; i < values.length; i++) if (matchesRow(values[i], target)) hits.push(i);
    if (!hits.length) throw new Error("لم يعد الصف موجودًا في الشيت كما هو. حدّث القائمة وأعد المحاولة.");
    if (hits.length > 1) throw new Error("الصف مكرر أكثر من مرة في الشيت. عدّله يدويًا من الشيت.");
    const rowNo = hits[0] + 1;
    await Sheets.call("PUT", `${CONFIG.SHEETS_BASE}/${CONFIG.SPREADSHEET_ID}/values/${encodeURIComponent(q(tab) + "!E" + rowNo)}?valueInputOption=USER_ENTERED`, { values: [[safeCell(newWork)]] });
    const back = await Sheets.call("GET", `${CONFIG.SHEETS_BASE}/${CONFIG.SPREADSHEET_ID}/values/${encodeURIComponent(q(tab) + "!E" + rowNo)}?valueRenderOption=UNFORMATTED_VALUE`);
    const got = ((back.values || [[]])[0] || [""])[0] || "";
    // لا تبدأ الرسالة بـ«تم» حتى يظهر البانر أحمر: الكتابة تمت لكن التحقق لم يطابق.
    if (String(got).trim() !== String(newWork).trim()) throw new Error("الكتابة تمت لكن التحقق لم يطابق. راجع الشيت قبل إعادة المحاولة.");
    return rowNo;
  },
  async readRawRows(tab) {
    const r = await Sheets.call("GET", `${CONFIG.SHEETS_BASE}/${CONFIG.SPREADSHEET_ID}/values/${encodeURIComponent(q(tab) + "!A:G")}?valueRenderOption=UNFORMATTED_VALUE`);
    return (r.values || []).slice(1);
  },
  async alreadyThere(tab, e) { return (await Sheets.readRawRows(tab)).some(row => sameEntryKey(row, e)); },
};

// ============================= الجلسة والدخول =============================
const TOKEN_TIMEOUT_MS = MOCK ? 4000 : 25000;
const Session = {
  token: null, tokenExpiresAt: 0, email: "", role: null, name: "", userRows: null,
  tabTitle: null, linked: false, tokenClient: null, _refresh: null, _settle: null,
  k: suffix => "slw-test." + normEmail(Session.email) + "." + suffix,
  setToken(r) {
    Session.token = r.access_token;
    Session.tokenExpiresAt = Date.now() + (Number(r.expires_in) || 3600) * 1000 - 120000;
  },
  tokenFresh() { return !!Session.token && Date.now() < Session.tokenExpiresAt; },
  /** تُنادى من error_callback في عميل جوجل: لا تترك الوعد معلقًا أبدًا. */
  onTokenError(err) {
    const kind = (err && err.type) || "unknown";
    if (Session._settle) Session._settle.fail(kind);
    else if (!Session.token) { msg = "لم يتم تأكيد حساب جوجل."; renderGate(); }
  },
  refreshToken() {
    if (Session._refresh) return Session._refresh;
    const p = new Promise((res, rej) => {
      let timer = null;
      const finish = (ok, kind) => {
        clearTimeout(timer); Session._settle = null;
        if (ok) res(); else rej(new TokenErr(kind));
      };
      timer = setTimeout(() => finish(false, "timeout"), TOKEN_TIMEOUT_MS);
      Session._settle = { fail: kind => finish(false, kind) };
      try {
        if (!Session.tokenClient) throw new Error("no client");
        Session.tokenClient.callback = r => {
          if (r && r.access_token) { Session.setToken(r); finish(true); }
          else finish(false, (r && r.error) || "denied");
        };
        Session.tokenClient.requestAccessToken({ prompt: "" });
      } catch (e) { finish(false, "exception"); }
    });
    Session._refresh = p;
    const clear = () => { if (Session._refresh === p) Session._refresh = null; };
    p.then(clear, clear);
    return p;
  },
};

// ============================= قائمة الانتظار والمزامنة (SyncLogic) =============================
const STATUS_PENDING = 0, STATUS_SYNCED = 1, STATUS_UNCERTAIN = 2;
// مدة الاحتفاظ على المتصفح: 7 أيام للتسجيل المؤكد إرساله فقط.
const RETENTION_DAYS = 7, DAY_MS = 86400000;
/** عمر التسجيل بالمللي ثانية. null يعني عمرًا غير معروف (وقت غير صالح). */
function entryAgeMs(e, nowMs) {
  let t = typeof e.savedAtMs === "number" ? e.savedAtMs : NaN;
  if (!isFinite(t)) { const d = new Date(e.deviceTimeIso); t = isNaN(d.getTime()) ? NaN : d.getTime(); }
  return isFinite(t) ? nowMs - t : null;
}
/** المُرسل فقط يُزال بعد 7 أيام. المنتظر وغير المؤكد لا يُزال أبدًا: لا بالعمر ولا بالعدد. */
function pruneQueue(list, nowMs) {
  const now = nowMs || Date.now();
  return (list || []).filter(e => {
    if (!e || e.status !== STATUS_SYNCED) return true;
    const age = entryAgeMs(e, now);
    return age === null || age <= RETENTION_DAYS * DAY_MS;
  });
}
const Queue = {
  all() {
    const raw = store.get(Session.k("queue"), []);
    const kept = pruneQueue(raw, Date.now());
    if (kept.length !== (raw || []).length) store.set(Session.k("queue"), kept);
    return kept;
  },
  save(list) { return store.set(Session.k("queue"), pruneQueue(list, Date.now())); },
  /** true فقط إذا صار التسجيل محفوظًا فعلًا في المتصفح. */
  add(entry) {
    const e = Object.assign({}, entry, { savedAtMs: Date.now() });
    const l = Queue.all(); l.push(e);
    if (!Queue.save(l)) return false;
    return Queue.all().some(x => x.id === e.id);
  },
  setStatus(id, status) { const l = Queue.all(); const e = l.find(x => x.id === id); if (!e) return false; e.status = status; return Queue.save(l); },
  counts() { const l = Queue.all(); return { pending: l.filter(e => e.status === STATUS_PENDING).length, sent: l.filter(e => e.status === STATUS_SYNCED).length, uncertain: l.filter(e => e.status === STATUS_UNCERTAIN) }; },
};
let syncing = false, resolving = false;
async function syncNow(fromTap) {
  if (syncing) { if (fromTap) setMsg("جارٍ المزامنة. انتظر لحظة."); return; }
  syncing = true;
  try {
    const list = Queue.all().filter(e => e.status === STATUS_PENDING);
    for (const e of list) {
      // تسجيل لم يخرج من الهاتف يبقى «ينتظر الإرسال»، ولا يصير «غير مؤكد».
      if (!isOnline()) { connErr = "لا يوجد اتصال بالإنترنت. التسجيلات محفوظة وتنتظر الإرسال."; break; }
      if (!Session.tabTitle) { connErr = "لم يكتمل ربط الشيت بعد. اضغط «إعادة الاتصال»."; break; }
      if (!Session.tokenFresh()) {
        if (!fromTap) { connErr = "انتهت جلسة جوجل. اضغط «مزامنة الآن» لتجديدها."; break; }
        try { await Session.refreshToken(); }
        catch (x) { connErr = "انتهت جلسة جوجل. اضغط «إعادة الاتصال»."; break; }
      }
      // من هنا قد يخرج الطلب فعلًا: نعلّمه «غير مؤكد» قبل الإرسال حتى لو ماتت الصفحة.
      if (!Queue.setStatus(e.id, STATUS_UNCERTAIN)) { connErr = "تعذر الحفظ على المتصفح. لم يُرسل التسجيل."; break; }
      renderQueueViews();
      try {
        await Sheets.append(Session.tabTitle, e);
        Queue.setStatus(e.id, STATUS_SYNCED);
        store.set(Session.k("lastSyncMs"), Date.now());
        connErr = "";
      } catch (ex) {
        if (ex instanceof TokenErr) { // 401 ثم فشل التجديد: جوجل لم تكتب شيئًا
          Queue.setStatus(e.id, STATUS_PENDING);
          connErr = "انتهت جلسة جوجل. اضغط «إعادة الاتصال».";
          break;
        }
        if (ex instanceof HttpErr && ex.code >= 400 && ex.code < 500 && ex.code !== 408) {
          Queue.setStatus(e.id, STATUS_PENDING);
          setMsg(ex.code === 403 ? "جوجل رفض الكتابة. هذا الحساب يحتاج صلاحية تعديل على الشيت." : "تعذر الإرسال: " + (ex.body || "").slice(0, 160));
          if (ex.code === 401 || ex.code === 403) connErr = "تعذر الاتصال في آخر محاولة";
          break;
        }
        connErr = "تعذر الاتصال في آخر محاولة"; // غموض حقيقي: يبقى «غير مؤكد» ويفحصه resolveUncertain
        break;
      }
    }
  } finally { syncing = false; renderQueueViews(); updateConn(); }
  resolveUncertain(false);
}

/** يؤكد فقط: ما وُجد في الشيت يصير «تم تأكيد إرساله». لا يرسل شيئًا ولا يعيد تسجيلًا للانتظار.
 *  يرجع عدد المؤكَّد، أو null إن لم يستطع الفحص. */
async function resolveUncertain(fromTap) {
  if (resolving || syncing) return null;
  const list = Queue.all().filter(e => e.status === STATUS_UNCERTAIN);
  if (!list.length) return 0;
  if (!isOnline() || !Session.tabTitle) return null;
  resolving = true;
  try {
    if (!Session.tokenFresh()) { if (!fromTap) return null; await Session.refreshToken(); }
    const rows = await Sheets.readRawRows(Session.tabTitle);
    let n = 0;
    for (const e of list) {
      const others = Queue.all().filter(x => x.id !== e.id && sameEntryKey([cellDate(e.deviceTimeIso.slice(0, 10)), e.deviceTimeIso.slice(11), e.surveyorName], x));
      if (!others.length && rows.filter(r => sameEntryKey(r, e)).length === 1 && Queue.setStatus(e.id, STATUS_SYNCED)) n++;
    }
    if (n) store.set(Session.k("lastSyncMs"), Date.now());
    return n;
  } catch (x) { return null; }
  finally { resolving = false; renderQueueViews(); }
}

// ============================= بيانات وهمية للاختبار (?mock=1) =============================
/** عميل جوجل وهمي لاختبار مسارات الجلسة: ?tokenfail و?tokenhang. */
const MockTokenClient = {
  callback: null,
  requestAccessToken() {
    const qs = new URLSearchParams(location.search);
    if (qs.has("tokenhang")) return; // لا يرد أبدًا: يختبر مهلة التجديد
    setTimeout(() => {
      if (qs.has("tokenfail")) Session.onTokenError({ type: "popup_failed_to_open" });
      else { MockApi.refreshed = true; if (MockTokenClient.callback) MockTokenClient.callback({ access_token: "mock", expires_in: 3600 }); }
    }, 300);
  },
};

const MockApi = {
  users: [["البريد", "الصلاحية", "الاسم", "الحالة", "تاريخ التعيين", "رقم الهاتف"],
    ["surveyor1@gmail.com", "مساح", "أحمد محمود", "فعال", "", ""],
    ["", "مساعد", "محمد علي", "فعال", "", ""],
    ["", "مساعد", "خالد سمير", "فعال", "", ""],
    ["", "مساعد", "محمود حسن", "غير فعال", "", ""]],
  workRows: null, leaves: null,
  init() {
    if (MockApi.workRows) return;
    const td = today(), yd = addDays(td, -1);
    MockApi.workRows = [CONFIG.WORK_HEADERS,
      [yd, "09:15:00", "أحمد محمود", "محمد علي", "رفع مساحي لقطعة 12", "م سامح", ""],
      [td, "08:30:00", "أحمد محمود", "محمد علي", "تثبيت نقاط كنترول", "م سامح", "خالد سمير"],
      [td, "10:05:00", "أحمد محمود", "", "ميزانية شبكة", "", ""],
      [td, "09:00:00", "زميل آخر", "محمد علي", "رفع مساحي", "", ""]];
    MockApi.leaves = [CONFIG.LEAVE_HEADERS, [addDays(td, -2), "أحمد محمود", "مساح", "أجازة اعتيادية", "السيد"]];
  },
  async call(method, url, body) {
    MockApi.init();
    await new Promise(r => setTimeout(r, 120));
    url = decodeURIComponent(url);
    const qs = new URLSearchParams(location.search);
    if (qs.has("failread") && method === "GET" && url.includes("!A:G")) throw new TypeError("Failed to fetch");
    if (url.includes("?fields=sheets.properties")) return { sheets: [{ properties: { sheetId: 0, title: "Site surveying daily report" } }] };
    if (url.includes(q("المستخدمون"))) return { values: MockApi.users };
    if (url.includes(q("Absence"))) return { values: MockApi.leaves };
    if (url.includes(":append")) {
      if (qs.has("expired") && !MockApi.refreshed) throw new HttpErr(401, "expired");
      if (qs.has("failappend")) throw new TypeError("Failed to fetch");
      MockApi.workRows.push(body.values[0].map((v, i) => i >= 2 && v.startsWith("'" ) ? v.slice(1) : v));
      if (qs.has("dropappend")) throw new TypeError("Failed to fetch"); // الصف وصل والرد ضاع
      return {};
    }
    if (url.includes("!A1:G1")) return { values: [CONFIG.WORK_HEADERS] };
    const em = /!E(\d+)/.exec(url);
    if (em) {
      const n = +em[1];
      if (method === "PUT") { const v = body.values[0][0]; MockApi.workRows[n - 1][4] = v.startsWith("'") ? v.slice(1) : v; return {}; }
      return { values: [[MockApi.workRows[n - 1][4]]] };
    }
    if (url.includes("!A:G")) return { values: MockApi.workRows };
    return {};
  },
};

// ============================= واجهة الرسم =============================
let page = "FORM", pageState = {}, msg = "", saving = false, connErr = "";
const PAGES = { FORM: "تسجيل", MY_RECORDS: "بيان الأعمال", MY_LEAVES: "الإجازات", HELP: "مساعدة" };

function setMsg(m) { msg = m; const b = $("#msgBanner"); if (b) { b.outerHTML = bannerHtml(m); } }
function bannerHtml(m) { return m ? `<div id="msgBanner" class="banner ${bannerKindOf(m)}" role="status">${esc(m)}</div>` : `<div id="msgBanner"></div>`; }

function updateConn() {
  const host = $("#connBar"); if (!host) return;
  const ok = Session.linked && !connErr;
  const text = !Session.email || !Session.role ? "الاتصال بقاعدة البيانات: غير متصل. سجّل الدخول أولًا"
    : !Session.linked ? "الاتصال بقاعدة البيانات: غير متصل"
    : connErr ? "الاتصال بقاعدة البيانات: تعذر الاتصال في آخر محاولة"
    : "الاتصال بقاعدة البيانات: متصل";
  host.innerHTML = `<div class="lbl"><span class="dot ${ok ? "ok" : "bad"}"></span><span>${esc(text)}</span></div>` +
    (!ok && Session.email ? `<button class="relink" id="relinkBtn">إعادة الاتصال</button>` : "");
  const rb = $("#relinkBtn"); if (rb) rb.onclick = () => linkSheet(true);
}

function renderHeader() {
  const subtitle = Session.role ? ROLE_SUBTITLE[Session.role] || "" : "";
  const menuPages = Session.role === "SURVEYOR" ? Object.keys(PAGES).filter(p => p !== page) : [];
  $("#hdr").innerHTML = `
    <div class="row"><span class="title">Surveying report</span>
      ${menuPages.length ? `<span class="menuwrap"><button class="menubtn" id="menuBtn">⋮  القائمة</button>
        <div class="menu" id="menu" hidden>${menuPages.map(p => `<button data-page="${p}">${PAGES[p]}</button>`).join("")}</div></span>` : ""}
    </div>
    <div class="row"><span class="subtitle">${esc(subtitle)}</span>
      <span class="mode"><span id="modeLbl">${document.body.classList.contains("dark") ? "Dark mode" : "Light mode"}</span>
        <label class="switch"><input type="checkbox" id="darkSw" ${document.body.classList.contains("dark") ? "checked" : ""} aria-label="Dark mode"><span class="sl"></span></label></span>
    </div>
    ${Session.name ? `<div class="who">${esc(Session.name)}</div>` : ""}
    <div class="conn" id="connBar"></div>`;
  $("#darkSw").onchange = e => { setDark(e.target.checked); renderHeader(); };
  const mb = $("#menuBtn");
  if (mb) {
    mb.onclick = () => { $("#menu").hidden = !$("#menu").hidden; };
    $$("#menu button").forEach(b => b.onclick = () => { msg = ""; page = b.dataset.page; pageState = {}; render(); });
  }
  updateConn();
}
function setDark(on) { document.body.classList.toggle("dark", on); store.set("slw-test.dark", on); }

function dialog(html) { $("#dialogHost").innerHTML = `<div class="dlg-back"><div class="dlg">${html}</div></div>`; }
function closeDialog() { $("#dialogHost").innerHTML = ""; }

// ---------- حقول ----------
function pickerField(id, label, options, value, optional) {
  const opts = (optional ? [`<option value="">بدون</option>`] : [`<option value="" disabled ${value ? "" : "selected"}>اختر...</option>`])
    .concat(options.map(o => `<option value="${esc(o)}" ${o === value ? "selected" : ""}>${esc(o)}</option>`));
  return `<label class="field"><span class="flabel">${esc(label)}</span><select id="${id}">${opts.join("")}</select></label>`;
}
function nameField(id, label, value, suggestions, work) {
  const chips = suggestions.length ? `<div class="chips">${suggestions.map(s => `<button type="button" class="chip" data-for="${id}" data-val="${esc(s)}">${esc(s)}</button>`).join("")}</div>` : "";
  return `<label class="field"><span class="flabel${work ? " work" : ""}">${esc(label)}</span><input type="text" id="${id}" value="${esc(value)}" autocomplete="off">${chips}</label>`;
}
function bindChips(root) { $$(".chip", root).forEach(c => c.onclick = () => { const i = $("#" + c.dataset.for); if (i) { i.value = c.dataset.val; i.dispatchEvent(new Event("input")); } }); }
function statTile(v, l, warn) { return `<div class="tile${warn ? " warn" : ""}"><div class="v">${v}</div><div class="l">${esc(l)}</div></div>`; }
function dateBar(day, canNext) {
  return `<div class="datebar">
    <button class="obtn" id="dPrev">السابق</button>
    <span class="daywrap"><button class="obtn daybtn">${ltr(day)}</button><input type="date" id="dPick" value="${day}" max="${today()}"></span>
    <button class="obtn" id="dNext" ${canNext ? "" : "disabled"}>التالي</button>
    <button class="obtn strong" id="dToday">اليوم</button></div>`;
}
function workCard(r, showSurveyor, editable, idx) {
  const f = (k, v, bold, work) => `<div class="rfield${bold ? " bold" : ""}"><span class="k">${k}</span><span class="c">:</span><span class="v${work ? " work" : ""}">${esc(v || (k === "المساح" ? "بدون مساح" : ""))}</span></div>`;
  return `<div class="workcard"><div class="dt">${ltr(r.date + "  " + r.time)}</div>
    ${showSurveyor ? f("المساح", r.surveyor, true) : ""}
    ${f("البند", r.work, false, true)}
    ${f("المساعد", r.assistant + (r.other ? " + " + r.other : ""))}
    ${f("الاستشاري", r.consultant)}
    ${editable ? `<div class="cardrow"><button type="button" class="ebtn" data-i="${idx}">تعديل</button></div>` : ""}</div>`;
}
function leaveMonthView(name, rows, month, highlight, nav) {
  if (nav === undefined) nav = true;
  const days = LeavePeriod.daysIn(rows || [], name, month);
  const count = new Set(days.map(d => d.date)).size;
  const head = nav ? `<div class="datebar" style="margin-bottom:8px">
      <button class="obtn" id="mPrev">السابق</button>
      <div class="monthhead" style="flex:1"><div class="lbl">${LeavePeriod.label(month)}</div><div class="rng">${ltr(LeavePeriod.range(month))}</div></div>
      <button class="obtn" id="mNext">التالي</button></div>`
    : `<div style="margin-bottom:8px"><div class="accent bold">الفترة: ${LeavePeriod.label(month)}</div><div class="rng" style="font-size:12px">${ltr(LeavePeriod.range(month))}</div></div>`;
  return head + `
    <div class="bold" style="margin:8px 0">عدد الأيام: ${count}</div>
    ${days.length ? "" : `<div class="accent" style="margin:8px 0">لا توجد إجازات مسجلة في هذه الفترة.</div>`}
    ${days.map(l => `<div class="leaverow${l.date === highlight ? " sel" : ""}" style="margin-top:6px"><span class="dtl">${ltr(l.date)}  ${esc(dayName(l.date))}</span><span class="rsn">${esc(l.reason || "-")}</span></div>`).join("")}`;
}

// ============================= الصفحات =============================
// ---------- بوابة الحساب ----------
function renderGate() {
  renderHeader();
  $("#page").innerHTML = `
    <p>سجّل الدخول بحساب جوجل المسجل لك. يتحدد دورك تلقائيًا من الحساب.</p>
    <button class="btn" id="signinBtn">تسجيل الدخول بحساب جوجل</button>
    ${bannerHtml(msg)}`;
  $("#signinBtn").onclick = signIn;
}
function renderNotAuthorized(state) {
  renderHeader();
  const inner = state === "CHECKING" ? `<p>جارٍ التحقق من الحساب...</p>`
    : state === "DENIED" ? `<div class="banner err">هذا الحساب غير مصرح له باستخدام التطبيق. لا توجد أي بيانات متاحة. تواصل مع مسؤول النظام لإضافة حسابك.</div>`
    : `<div class="banner err">تعذر التحقق من أن هذا الحساب مصرح له. لا يُفتح التطبيق إلا بعد التحقق. ${Session.linked ? "تأكد من الاتصال بالإنترنت ثم أعد المحاولة." : "اربط الشيت أولًا ثم يتم التحقق."}</div>`;
  $("#page").innerHTML = `
    <p class="accent">${"الحساب: " + ltr(esc(Session.email))}</p>
    ${inner}
    ${state === "UNVERIFIED" ? `<button class="btn" id="retryBtn">${Session.linked ? "إعادة المحاولة" : "ربط الشيت والتحقق"}</button>` : ""}
    <button class="obtn" id="switchBtn">تسجيل الخروج واختيار حساب آخر</button>
    ${bannerHtml(msg)}`;
  const rb = $("#retryBtn"); if (rb) rb.onclick = () => Session.linked ? verifyRole() : linkSheet(true);
  $("#switchBtn").onclick = signOut;
}
function renderLinkStep() {
  renderHeader();
  $("#page").innerHTML = `
    <div class="card"><h2 class="card-title">ربط الحساب والشيت</h2>
      <p>خطوة تتم مرة واحدة فقط على هذا الجهاز: ستفتح قائمة ملفات جوجل، اختر منها شيت الفريق (شيت أعمال المساحة). هذا يعطي الصفحة إذن الوصول لهذا الشيت فقط.</p>
      <button class="btn block" id="linkBtn">ربط الحساب والشيت</button>
      <button class="obtn" id="switchBtn">تسجيل الخروج واختيار حساب آخر</button>
    </div>
    ${bannerHtml(msg)}`;
  $("#linkBtn").onclick = () => linkSheet(false);
  $("#switchBtn").onclick = signOut;
}

// ---------- نموذج التسجيل ----------
function formValues() { return store.get(Session.k("draft"), { assistant: "", work: "", consultant: "", other: "" }); }
function saveDraft() {
  const v = { assistant: $("#fAssistant") ? $("#fAssistant").value : "", work: $("#fWork") ? $("#fWork").value : "", consultant: $("#fConsultant") ? $("#fConsultant").value : "", other: $("#fOther") ? $("#fOther").value : "" };
  if (!v.assistant && !v.work && !v.consultant && !v.other) store.del(Session.k("draft")); else store.set(Session.k("draft"), v);
}
function renderForm() {
  const assistantOptions = assistantsOf(Session.userRows);
  const d = formValues();
  renderHeader();
  // النموذج من أوله لآخره: الحقول ثم زر الحفظ. لا قوائم ولا اقتراحات في وسطه.
  $("#page").innerHTML = `
    ${bannerHtml(msg)}
    ${connErr && connErr !== msg ? `<div class="banner err">${esc(connErr)}</div>` : ""}
    <div class="card"><h2 class="card-title">تسجيل جديد</h2>
      ${assistantOptions.length ? pickerField("fAssistant", "اختر المساعد", assistantOptions, d.assistant, false)
        : nameField("fAssistant", "ادخل اسم المساعد", d.assistant, [], false)}
      ${nameField("fWork", "ادخل بند الاعمال *", d.work, [], true)}
      ${nameField("fConsultant", "ادخل اسم الاستشاري (اختياري)", d.consultant, [], false)}
      ${assistantOptions.length ? pickerField("fOther", "مساعد آخر (إن وجد)", assistantOptions.filter(a => a !== d.assistant), d.other, true)
        : nameField("fOther", "مساعد آخر (إن وجد)", d.other, [], false)}
      <button class="btn block" id="saveBtn" ${d.work ? "" : "disabled"}>حفظ</button>
    </div>
    <div class="card" id="syncCard"><h2 class="card-title">حالة الإرسال</h2><div id="syncBody"></div></div>
    <div class="card" id="recordsCard"><h2 class="card-title">التسجيلات المحفوظة</h2><div id="recordsBody"></div></div>`;
  ["fAssistant", "fWork", "fConsultant", "fOther"].forEach(id => { const i = $("#" + id); if (i) i.addEventListener("input", saveDraft); if (i) i.addEventListener("change", saveDraft); });
  $("#fWork").addEventListener("input", () => { $("#saveBtn").disabled = !$("#fWork").value.trim(); });
  $("#saveBtn").onclick = onSave;
  renderQueueViews();
}
function renderSyncStatus(force) {
  const host = $("#syncBody"); if (!host) return;
  const c = Queue.counts();
  const last = store.get(Session.k("lastSyncMs"), 0);
  // لا نعيد رسم البطاقة (وأزرارها) كل 5 ثوانٍ إلا إذا تغيّر شيء فعلًا، حتى لا يضيع ضغط إصبع.
  const sig = JSON.stringify([c.sent, c.pending, c.uncertain.map(u => u.id), lastSyncText(last, Date.now())]);
  if (!force && host.dataset.sig === sig) return;
  host.dataset.sig = sig;
  host.innerHTML = `
    <div class="${c.uncertain.length ? "banner err" : ""}" style="${c.uncertain.length ? "" : "color:var(--accent);font-weight:600"}">${esc(queueSummary(c.pending, c.uncertain.length, c.sent))}</div>
    <div class="tiles">${statTile(c.sent, "تم تأكيد إرسالها")}${statTile(c.pending, "تنتظر الإرسال")}${c.uncertain.length ? statTile(c.uncertain.length, "غير مؤكدة", true) : ""}</div>
    <div class="small">${esc(lastSyncText(last, Date.now()))}</div>
    <button class="obtn" id="syncBtn" style="width:100%">مزامنة الآن</button>
    ${c.uncertain.length ? `<button class="obtn" id="checkBtn" style="width:100%;margin-top:8px">افحص الشيت الآن</button>` : ""}`;
  $("#syncBtn").onclick = () => { setMsg("تم طلب المزامنة للتسجيلات الجديدة فقط. انتظر تحديث العداد."); syncNow(true); };
  const cb = $("#checkBtn");
  if (cb) cb.onclick = async () => {
    setMsg("جارٍ فحص الشيت...");
    const n = await resolveUncertain(true);
    setMsg(n === null ? "تعذر فحص الشيت الآن. تحقق من الاتصال وأعد المحاولة."
      : n > 0 ? "تم تأكيد " + n + " تسجيل موجود في الشيت."
      : "لم يتم تأكيد التسجيل. افحص الشيت يدويًا قبل إعادة الإرسال.");
  };
}

// ---------- قائمة التسجيلات المحفوظة (تحت مفتاح المزامنة، أسفل النموذج) ----------
const STATUS_TEXT = { 0: "ينتظر الإرسال", 1: "تم تأكيد إرساله", 2: "غير مؤكد" };
function recStamp(e) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(String(e.deviceTimeIso || ""));
  if (m) return m[3] + "-" + m[2] + "-" + m[1] + " " + m[4] + ":" + m[5];
  const t = new Date(e.savedAtMs || 0);
  return isNaN(t.getTime()) ? "" : pad2(t.getDate()) + "-" + pad2(t.getMonth() + 1) + "-" + t.getFullYear() + " " + pad2(t.getHours()) + ":" + pad2(t.getMinutes());
}
function recordRow(e) {
  const st = e.status === STATUS_SYNCED ? "color:var(--work);font-weight:600" : e.status === STATUS_UNCERTAIN ? "color:var(--banner-err-fg);font-weight:700" : "color:var(--muted)";
  const fill = (field, value, label) => value ? `<button type="button" class="chip" data-for="${field}" data-val="${esc(value)}">${esc(label)}</button>` : "";
  return `<div class="workcard" style="margin-top:8px">
    <div class="dt">${ltr(recStamp(e))}</div>
    <div class="rfield bold"><span class="k">البند</span><span class="c">:</span><span class="v work">${esc(e.workItem)}</span></div>
    ${e.assistant || e.otherAssistant ? `<div class="rfield"><span class="k">المساعد</span><span class="c">:</span><span class="v">${esc(e.assistant || "بدون مساعد")}${e.otherAssistant ? " + " + esc(e.otherAssistant) : ""}</span></div>` : ""}
    ${e.consultant ? `<div class="rfield"><span class="k">الاستشاري</span><span class="c">:</span><span class="v">${esc(e.consultant)}</span></div>` : ""}
    <div class="small" style="margin-top:6px;${st}">${esc(STATUS_TEXT[e.status] || "")}</div>
    <div class="cardrow">${fill("fWork", e.workItem, "استخدم البند")}${fill("fConsultant", e.consultant, "استخدم الاستشاري")}</div>
    ${e.status === STATUS_UNCERTAIN ? `<button class="btn block" data-usent="${e.id}">الصف موجود في الشيت</button>
      <button class="obtn" data-uresend="${e.id}" style="width:100%;margin-top:8px">غير موجود، أعد الإرسال</button>` : ""}
  </div>`;
}
function renderRecordsList() {
  const host = $("#recordsBody"); if (!host) return;
  const list = Queue.all().slice().sort((a, b) => (b.savedAtMs || 0) - (a.savedAtMs || 0) || String(b.deviceTimeIso || "").localeCompare(String(a.deviceTimeIso || "")));
  const hist = f => History.suggest(store.get(Session.k("hist_" + f), []), "", 6);
  const sug = (id, label, values) => values.length ? `<div style="margin-top:10px"><div class="flabel">${esc(label)}</div><div class="chips">${values.map(v => `<button type="button" class="chip" data-for="${id}" data-val="${esc(v)}">${esc(v)}</button>`).join("")}</div></div>` : "";
  host.innerHTML = `
    <div class="small">تُحفظ التسجيلات المؤكد إرسالها ${RETENTION_DAYS} أيام على المتصفح ثم تُزال من الجهاز، وتبقى في الشيت. التسجيلات التي تنتظر الإرسال أو غير المؤكدة لا تُحذف أبدًا.</div>
    ${list.length ? list.map(recordRow).join("") : `<div class="accent" style="margin:10px 0">لا توجد تسجيلات محفوظة على هذا الجهاز.</div>`}
    ${sug("fWork", "اقتراحات بند الأعمال", hist("work"))}
    ${sug("fConsultant", "اقتراحات الاستشاري", hist("consultant"))}
    ${assistantsOf(Session.userRows).length ? "" : sug("fAssistant", "اقتراحات المساعد", hist("assistant"))}`;
  bindChips(host);
  $$("[data-usent]", host).forEach(b => b.onclick = () => { Queue.setStatus(b.dataset.usent, STATUS_SYNCED); renderQueueViews(); });
  $$("[data-uresend]", host).forEach(b => b.onclick = () => { Queue.setStatus(b.dataset.uresend, STATUS_PENDING); renderQueueViews(); syncNow(true); });
}
function renderQueueViews() { renderSyncStatus(); renderRecordsList(); }
async function onSave() {
  if (saving) return;
  const assistant = $("#fAssistant").value.trim(), work = $("#fWork").value.trim(), consultant = $("#fConsultant").value.trim(), other = $("#fOther").value.trim();
  if (!work) return;
  const doSave = async () => {
    saving = true;
    try {
      const nw = new Date();
      const localIso = nw.getFullYear() + "-" + pad2(nw.getMonth() + 1) + "-" + pad2(nw.getDate()) + "T" + pad2(nw.getHours()) + ":" + pad2(nw.getMinutes()) + ":" + pad2(nw.getSeconds());
      const entry = { id: "live-" + crypto.randomUUID(), surveyorName: Session.name, email: Session.email, assistant, workItem: work, consultant, otherAssistant: other, deviceTimeIso: localIso, status: STATUS_PENDING };
      if (!Queue.add(entry)) {
        // فشل الحفظ في المتصفح: لا رسالة نجاح، ولا مسح للمسودة، ولا مزامنة.
        msg = "تعذر الحفظ على المتصفح. التسجيل لم يُحفظ. مساحة التخزين ممتلئة أو الحفظ ممنوع. حرّر مساحة أو اسمح للموقع بالتخزين ثم اضغط «حفظ» مرة أخرى.";
        setMsg(msg);
        return;
      }
      store.del(Session.k("draft"));
      const now = Date.now();
      store.set(Session.k("hist_assistant"), History.record(History.record(store.get(Session.k("hist_assistant"), []), assistant, now), other, now));
      store.set(Session.k("hist_consultant"), History.record(store.get(Session.k("hist_consultant"), []), consultant, now));
      store.set(Session.k("hist_work"), History.record(store.get(Session.k("hist_work"), []), work, now));
      msg = "تم حفظ التسجيل على الهاتف. التسجيل ظاهر في قائمة التسجيلات المحفوظة أسفل النموذج.";
      renderForm();
      window.scrollTo({ top: 0, behavior: "smooth" });
      syncNow(true); // داخل نفس الضغطة: نافذة تجديد جلسة جوجل تُفتح بإيماءة مستخدم
    } catch (x) { setMsg("تعذر الحفظ على المتصفح. التسجيل لم يُحفظ."); }
    finally { saving = false; }
  };
  if (!assistant) {
    dialog(`<h2>تأكيد</h2><p>هل انت متأكد من ان الاعمال المذكورة كانت بدون مساعد؟</p>
      <div class="dlg-btns"><button class="tbtn" id="dlgYes">نعم، بدون مساعد</button><button class="tbtn" id="dlgNo">لا، سأختار مساعد</button></div>`);
    $("#dlgYes").onclick = () => { closeDialog(); doSave(); };
    $("#dlgNo").onclick = closeDialog;
  } else doSave();
}

// ---------- اسم المساح لمرة واحدة ----------
function askNameOnce() {
  dialog(`<h2>اسم المساح على هذا الجهاز</h2>
    <p>اكتب اسم المساح مرة واحدة. تغيير الاسم بعد الحفظ سيكون مقيدًا.</p>
    <label class="field"><span class="flabel">الاسم الكامل</span><input type="text" id="nameInput"></label>
    <div class="checkrow"><input type="checkbox" id="nameOk"><label for="nameOk">أؤكد صحة الاسم</label></div>
    <div class="dlg-btns"><button class="btn" id="nameSave" disabled>حفظ الاسم</button></div>`);
  const upd = () => { $("#nameSave").disabled = !($("#nameInput").value.trim() && $("#nameOk").checked); };
  $("#nameInput").oninput = upd; $("#nameOk").onchange = upd;
  $("#nameSave").onclick = () => { Session.name = $("#nameInput").value.trim(); store.set(Session.k("name"), Session.name); closeDialog(); render(); };
}

// ---------- تعديل بند الأعمال ----------
function editErrText(ex) {
  if (ex instanceof HttpErr) return ex.code === 403 ? "جوجل رفض التعديل. هذا الحساب يحتاج صلاحية تعديل على الشيت." : "تعذر التعديل: " + String(ex.body || "").slice(0, 160);
  return (ex && ex.message) ? ex.message : "تعذر التعديل.";
}
/** تعديل تسجيل المساح لنفسه في نفس اليوم. تسوية أي نسخة «غير مؤكدة» أولًا حتى لا تتكرر عند الإرسال. */
async function editRow(target, newWork) {
  const w = String(newWork || "").trim();
  if (!w) throw new Error("اكتب بند الأعمال أولًا.");
  if (target.date !== today()) throw new Error("التعديل متاح لتسجيلات اليوم فقط.");
  if (!sameName(target.surveyor, Session.name)) throw new Error("يمكنك تعديل تسجيلاتك أنت فقط.");
  const rowNo = await Sheets.updateWork(Session.tabTitle, target, w);
  Queue.all().filter(e => e.status === STATUS_UNCERTAIN && sameEntryAsRow(e, target)).forEach(e => Queue.setStatus(e.id, STATUS_SYNCED));
  store.set(Session.k("lastSyncMs"), Date.now());
  return rowNo;
}
/** مفتاح واحد داخل البطاقة: تعديل ثم حفظ. */
function bindEditButtons(rows) {
  $$(".ebtn").forEach(b => {
    const r = rows[+b.dataset.i]; if (!r) return;
    b.onclick = async () => {
      const card = b.closest(".workcard");
      const val = $(".v.work", card);
      if (b.dataset.mode !== "edit") {
        const inp = document.createElement("input");
        inp.type = "text"; inp.className = "editinput"; inp.value = r.work; inp.setAttribute("aria-label", "بند الأعمال");
        val.replaceWith(inp); inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length);
        b.dataset.mode = "edit"; b.textContent = "حفظ";
        inp.addEventListener("keydown", ev => { if (ev.key === "Enter") { ev.preventDefault(); b.click(); } });
      } else {
        const inp = $(".editinput", card);
        const w = (inp.value || "").trim();
        if (!w || w === r.work) { renderRecords(); return; }
        b.disabled = true; b.textContent = "جارٍ الحفظ...";
        try { await editRow(r, w); setMsg("تم تعديل بند الأعمال في الشيت."); }
        catch (ex) { setMsg(editErrText(ex)); }
        renderRecords();
      }
    };
  });
}

// ---------- بيان الأعمال ----------
async function renderRecords() {
  pageState.day = pageState.day || today();
  renderHeader();
  $("#page").innerHTML = `<div class="progress"><div></div></div>`;
  let rows = [], leaves = [], error = "";
  try {
    const [w, l] = await Promise.all([Sheets.readRows(Session.tabTitle), Sheets.readLeaves()]);
    rows = w; leaves = l || []; connErr = "";
  } catch (x) { error = x instanceof HttpErr && x.code === 403 ? "جوجل رفض القراءة. هذا الحساب يحتاج صلاحية على الشيت." : "تعذر تحميل البيانات. تحقق من الاتصال ثم اسحب للتحديث."; connErr = error; }
  updateConn();
  const day = pageState.day;
  const mine = rows.filter(r => sameName(r.surveyor, Session.name) && r.date === day).sort((a, b) => b.time.localeCompare(a.time));
  const onLeave = leaves.some(l => sameName(l.name, Session.name) && l.date === day);
  const c = Queue.counts();
  const canNext = day < today();
  const m = LeavePeriod.of(day);
  $("#page").innerHTML = `
    ${dateBar(day, canNext)}
    ${bannerHtml(msg)}
    ${error ? `<div class="banner err">${esc(error)}</div>` : ""}
    ${c.pending > 0 ? `<div class="small accent">عندك ${c.pending} تسجيل ينتظر الإرسال. يظهر هنا بعد وصوله لقاعدة البيانات.</div>` : ""}
    ${!error && !mine.length ? `<p class="accent">${onLeave ? "لا توجد تسجيلات. أنت مسجل في إجازة في هذا اليوم." : "لا توجد تسجيلات لك في هذا اليوم."}</p>` : ""}
    ${mine.map((r, i) => workCard(r, false, r.date === today(), i)).join("")}
    ${onLeave && m ? `<div class="card" style="margin-top:14px"><h2 class="card-title">إجازاتك في هذه الفترة</h2>${leaveMonthView(Session.name, leaves, m, day, false)}</div>` : ""}`;
  bindEditButtons(mine);
  // عرض تجريبي فقط (?mock=1&edit=1): يفتح أول بطاقة في وضع التعديل لالتقاط الشاشة.
  if (MOCK && new URLSearchParams(location.search).has("edit") && $(".ebtn") && $(".ebtn").dataset.mode !== "edit") $(".ebtn").click();
  bindDateBar(d => { pageState.day = d > today() ? today() : d; renderRecords(); }, canNext, () => { pageState.day = today(); renderRecords(); });
  enablePullToRefresh(renderRecords);
}
function bindMonthNav(m, cb) {
  const p = $("#mPrev"), n = $("#mNext");
  if (p) p.onclick = () => cb(LeavePeriod.prev(m));
  if (n) n.onclick = () => cb(LeavePeriod.next(m));
}
function bindDateBar(onDay, canNext, onToday) {
  $("#dPrev").onclick = () => onDay(addDays(pageState.day, -1));
  $("#dNext").onclick = () => onDay(addDays(pageState.day, 1));
  $("#dToday").onclick = onToday;
  $("#dPick").onchange = e => { if (e.target.value) onDay(e.target.value); };
}

// ---------- الإجازات ----------
async function renderLeaves() {
  pageState.month = pageState.month || LeavePeriod.of(today());
  renderHeader();
  $("#page").innerHTML = `<div class="progress"><div></div></div>`;
  let leaves = [], error = "", missing = false;
  try { const l = await Sheets.readLeaves(); if (l === null) missing = true; else leaves = l; connErr = ""; }
  catch (x) { error = x instanceof HttpErr && x.code === 403 ? "جوجل رفض القراءة. هذا الحساب يحتاج صلاحية على الشيت." : "تعذر تحميل البيانات. تحقق من الاتصال ثم اسحب للتحديث."; connErr = error; }
  updateConn();
  $("#page").innerHTML = `
    ${error ? `<div class="banner err">${esc(error)}</div>` : ""}
    <h2 class="bold" style="font-size:17px;margin:4px 0">إجازاتك المسجلة</h2>
    ${missing ? `<p class="accent">تبويب «Absence» غير موجود في الشيت بعد.</p>` : leaveMonthView(Session.name, leaves, pageState.month)}`;
  bindMonthNav(pageState.month, nm => { pageState.month = nm; renderLeaves(); });
  enablePullToRefresh(renderLeaves);
}

// ---------- المساعدة ----------
const HELP_SURVEYOR = [
  ["الهيدر والقائمة في كل صفحة", [
    "تحت اسم البرنامج يظهر نوع الصلاحية، وتحته الاسم كما هو مسجل في قائمة المستخدمين.",
    "نقطة الاتصال: الأخضر يعني أن الجهاز متصل بقاعدة البيانات. الأحمر يعني أن الاتصال انقطع، ومعه زر «إعادة الاتصال» الذي تعيد منه ربط الحساب وقاعدة البيانات.",
    "مفتاح الوضع الفاتح والداكن يغيّر شكل الصفحة ويُحفظ على جهازك.",
    "زر «القائمة» في أعلى كل صفحة فيه كل صفحات حسابك ما عدا الصفحة المفتوحة.",
    "مفاتيح التاريخ: «السابق» و«التالي» يتحركان يومًا يومًا، والتاريخ في المنتصف يفتح التقويم، و«اليوم» (بحدود أوضح) يعيدك لليوم الحالي."]],
  ["تسجيل عمل جديد", [
    "1. اختر المساعد من القائمة. إن لم يوجد مساعد اترك الخانة فارغة.",
    "2. اكتب بند الأعمال. هذه الخانة الوحيدة الإلزامية. اقتراحات أعمالك السابقة في قائمة التسجيلات المحفوظة أسفل النموذج، واضغط على الاقتراح فيملأ الخانة.",
    "3. اسم الاستشاري اختياري. «مساعد آخر» اختياري أيضًا.",
    "4. اضغط «حفظ». إن لم تختر مساعدًا سيسألك البرنامج: «هل أنت متأكد أن الأعمال المذكورة كانت بدون مساعد؟». «نعم» تحفظ، و«لا» تعيدك لاختيار المساعد دون مسح ما كتبته.",
    "بعد الحفظ تظهر رسالة «تم حفظ التسجيل».",
    "ما تكتبه ولم تحفظه يُحفظ تلقائيًا كمسودة على هذا الجهاز، فلا يضيع إذا أُغلقت الصفحة.",
    "التاريخ والوقت واسمك يُسجَّلون تلقائيًا."]],
  ["بيان الأعمال", [
    "من القائمة اختر «بيان الأعمال» لترى تسجيلاتك أنت في اليوم المختار. غيّر اليوم بمفاتيح التاريخ، ويمكنك الرجوع إلى الأيام السابقة فقط. لا يوجد بحث.",
    "إن اخترت يومًا كنت فيه في إجازة، تظهر لك كل إجازاتك في الفترة من يوم 21 إلى يوم 20 التي يقع فيها هذا اليوم، ويظهر اليوم المختار بلون مختلف وخط عريض.",
    "التسجيلات التي لم تصل بعد لقاعدة البيانات لا تظهر هنا حتى تصل، وتجد عددها أسفل مفاتيح التاريخ."]],
  ["الإجازات", [
    "من القائمة اختر «الإجازات» لترى أيام إجازتك المسجلة والسبب شهرًا بشهر، بالسابق والتالي.",
    "السنة تبدأ يوم 21-12 وتنتهي يوم 20-12 التالي. كل شهر يبدأ يوم 21 وينتهي يوم 20، وأول شهر هو يناير (من 21-12 إلى 20-01).",
    "الإجازات يسجلها المشرف. إن وجدت خطأ كلّمه."]],
  ["ماذا يحدث بعد الحفظ", [
    "يُحفظ التسجيل أولًا على جهازك، ثم يُرسل إلى قاعدة البيانات تلقائيًا.",
    "أسفل النموذج عدّادان: تسجيلات تم تأكيد إرسالها، وتسجيلات تنتظر الإرسال.",
    "تحت عدّادي الإرسال قائمة التسجيلات المحفوظة على الجهاز: البند وتاريخه وحالته، ومنها تستخدم بندًا سابقًا بضغطة.",
    "اضغط «حفظ» مرة واحدة فقط لكل عمل. الضغط المتكرر يسجل العمل أكثر من مرة."]],
  ["عند انقطاع الإنترنت", [
    "يمكنك الاستمرار في التسجيل. كل تسجيل يُحفظ على الجهاز ويظهر في خانة «تنتظر الإرسال».",
    "عند عودة الإنترنت يُرسل البرنامج التسجيلات تلقائيًا. يمكنك أيضًا الضغط على «مزامنة الآن».",
    "لا تمسح بيانات الموقع من المتصفح قبل أن يصبح عدّاد الانتظار صفرًا، وإلا تضيع التسجيلات التي لم تُرسل."]],
  ["عند فقد الاتصال بقاعدة البيانات", [
    "تظهر نقطة حمراء في الهيدر. التسجيلات لا تضيع، وتبقى على الجهاز.",
    "اضغط «إعادة الاتصال» في الهيدر ووافق على طلب جوجل.",
    "إن استمرت المشكلة، تأكد أن حسابك مضاف لدى المسؤول وأن لديك صلاحية على قاعدة البيانات، ثم تواصل معنا."]],
  ["تسجيل غير مؤكد", [
    "إذا انقطع الاتصال لحظة الإرسال قد لا يعرف البرنامج هل وصل التسجيل. سيعرضه لك كتسجيل «غير مؤكد».",
    "لا يحذف البرنامج أي تسجيل ينتظر الإرسال أو غير مؤكد، مهما كان عمره، ولا يعيد إرسال غير المؤكد تلقائيًا حتى لا يتكرر الصف.",
    "التسجيل المؤكد إرساله فقط يُزال من الجهاز بعد 7 أيام من حفظه، ويبقى موجودًا في الشيت."]],
];
function renderHelp() {
  renderHeader();
  $("#page").innerHTML = `
    <h1 style="font-size:20px;margin:4px 0">المساعدة</h1>
    ${HELP_SURVEYOR.map(([t, lines]) => `<div class="card helpcard"><h3>${esc(t)}</h3>${lines.map(l => `<p>${esc(l)}</p>`).join("")}</div>`).join("")}
    <div class="card helpcard"><h3>تواصل معنا</h3>
      <p>لأي سؤال أو مشكلة لم تجد لها حلًا هنا، راسلني مباشرة على واتساب.</p>
      <button class="btn" id="waBtn">فتح محادثة واتساب</button></div>`;
  $("#waBtn").onclick = () => window.open(CONFIG.WHATSAPP, "_blank");
}

// ============================= سحب للتحديث =============================
let ptrReload = null;
function enablePullToRefresh(reload) {
  ptrReload = reload;
  if (enablePullToRefresh.bound) return; enablePullToRefresh.bound = true;
  let startY = null, pulling = false;
  const ptr = $("#ptr"), txt = $("#ptrText");
  window.addEventListener("touchstart", e => { if (window.scrollY <= 0) startY = e.touches[0].clientY; }, { passive: true });
  window.addEventListener("touchmove", e => {
    if (startY == null) return;
    const dy = e.touches[0].clientY - startY;
    if (dy > 70 && window.scrollY <= 0) { pulling = true; ptr.hidden = false; txt.textContent = "اترك للتحديث"; }
  }, { passive: true });
  window.addEventListener("touchend", async () => {
    if (pulling && ptrReload) { txt.textContent = "جارٍ التحديث..."; await ptrReload(); }
    pulling = false; startY = null; ptr.hidden = true;
  });
}

// ============================= الدخول والربط =============================
function signIn() {
  if (MOCK) { Session.email = "surveyor1@gmail.com"; Session.setToken({ access_token: "mock", expires_in: 3600 }); afterSignIn(); return; }
  if (!CONFIG.CLIENT_ID) { msg = "تعذر تسجيل الدخول: إعدادات المالك غير مكتملة بعد (معرّف عميل الويب)."; renderGate(); return; }
  msg = "";
  Session.tokenClient = google.accounts.oauth2.initTokenClient({
    client_id: CONFIG.CLIENT_ID, scope: CONFIG.SCOPE,
    error_callback: err => Session.onTokenError(err),
    callback: async r => {
      if (!r || !r.access_token) { msg = "لم يتم تأكيد حساب جوجل."; renderGate(); return; }
      Session.setToken(r);
      try {
        const u = await (await fetch("https://openidconnect.googleapis.com/v1/userinfo", { headers: { Authorization: "Bearer " + Session.token } })).json();
        Session.email = normEmail(u.email || "");
      } catch (e) { Session.email = ""; }
      if (!Session.email) { msg = "لم يتم تأكيد حساب جوجل."; renderGate(); return; }
      afterSignIn();
    },
  });
  Session.tokenClient.requestAccessToken({ prompt: "consent" });
}
async function afterSignIn() {
  Session.linked = store.get(Session.k("linked"), false);
  Session.name = store.get(Session.k("name"), "");
  Session.userRows = store.get(Session.k("usersCache"), null);
  if (!Session.linked) { renderLinkStep(); return; }
  renderNotAuthorized("CHECKING");
  await verifyRole();
}
function linkSheet(forcePicker) {
  if (MOCK) { store.set(Session.k("linked"), true); Session.linked = true; verifyRole(); return; }
  if (!CONFIG.PICKER_API_KEY) { msg = "تعذر فتح اختيار الشيت: إعدادات المالك غير مكتملة بعد (مفتاح Picker)."; renderLinkStep(); return; }
  msg = "جارٍ فتح إذن جوجل واختيار الشيت..."; renderLinkStep();
  gapi.load("picker", () => {
    const view = new google.picker.DocsView().setMimeTypes("application/vnd.google-apps.spreadsheet").setSelectFolderEnabled(false);
    const picker = new google.picker.PickerBuilder()
      .setOAuthToken(Session.token)
      .setDeveloperKey(CONFIG.PICKER_API_KEY)
      .setAppId(CONFIG.APP_ID)
      .setOrigin(location.origin)
      .setLocale("ar")
      .setTitle("اختر شيت أعمال المساحة")
      .addView(view)
      .setCallback(async data => {
        if (data.action !== google.picker.Action.PICKED) { msg = "لم يكتمل اختيار الشيت. لم يتم الربط أو الإرسال."; renderLinkStep(); return; }
        const doc = (data.docs || [])[0];
        if (!doc || doc.id !== CONFIG.SPREADSHEET_ID) { msg = "الملف المختار ليس شيت الفريق. اختر شيت أعمال المساحة المشترك معك."; renderLinkStep(); return; }
        msg = "جارٍ التحقق من قراءة الشيت. لن يتم إرسال أي بيانات."; renderLinkStep();
        try {
          Session.tabTitle = await Sheets.targetTabTitle();
          await Sheets.validateHeaders(Session.tabTitle);
          store.set(Session.k("linked"), true); Session.linked = true;
          await verifyRole();
          if (Session.role) msg = "تم التحقق من قراءة الشيت وأعمدته. الحفظ والإرسال متاحان للتسجيلات الجديدة فقط.";
        } catch (x) {
          Session.linked = false; store.del(Session.k("linked"));
          msg = x instanceof HttpErr ? "تعذر الوصول للشيت. تأكد من صلاحية الحساب. (HTTP " + x.code + ")" : String(x.message || x);
          renderLinkStep();
        }
      })
      .build();
    picker.setVisible(true);
  });
}
async function verifyRole() {
  try {
    if (!Session.tabTitle) Session.tabTitle = await Sheets.targetTabTitle();
    const rows = await Sheets.readUsers();
    Session.userRows = rows;
    store.set(Session.k("usersCache"), rows);
    Session.role = roleOf(Session.email, rows);
    const mapped = displayName(Session.email, rows);
    if (Session.role === "SURVEYOR" && mapped) { Session.name = mapped; store.set(Session.k("name"), mapped); }
    connErr = "";
  } catch (x) {
    // بدون اتصال: نستخدم النسخة المحفوظة
    Session.role = roleOf(Session.email, Session.userRows);
    connErr = "تعذر الاتصال في آخر محاولة";
  }
  if (!Session.role) { renderNotAuthorized(Session.userRows ? "DENIED" : "UNVERIFIED"); return; }
  if (Session.role !== "SURVEYOR") {
    msg = "نسخة الويب مخصصة لحساب المساح فقط. للمشرف والإدارة استخدموا التطبيق.";
    renderNotAuthorized("DENIED");
    return;
  }
  if (!Session.name) { askNameOnce(); }
  page = "FORM"; pageState = {}; render();
  syncNow();
}
function signOut() {
  if (!MOCK && Session.token) try { google.accounts.oauth2.revoke(Session.token, () => {}); } catch (e) {}
  Session.token = null; Session.email = ""; Session.role = null; Session.name = ""; Session.userRows = null; Session.tabTitle = null; Session.linked = false;
  msg = ""; page = "FORM"; pageState = {};
  renderGate();
}

// ============================= الإقلاع =============================
function render() {
  $("#ver").textContent = "Version " + CONFIG.VERSION + " | 2026";
  if (!Session.email) { renderGate(); return; }
  if (!Session.role) { renderLinkStep(); return; }
  if (page === "FORM") renderForm();
  else if (page === "MY_RECORDS") renderRecords();
  else if (page === "MY_LEAVES") renderLeaves();
  else renderHelp();
}
window.addEventListener("online", () => { if (Session.role === "SURVEYOR") syncNow(); });
setInterval(() => { if (page === "FORM" && Session.role === "SURVEYOR") renderSyncStatus(); }, 5000);
if (TEST_BUILD) {
  const bar = document.createElement("div");
  bar.id = "testBar";
  bar.style.cssText = "position:sticky;top:0;z-index:9999;background:#b00020;color:#fff;font:600 13px/1.6 system-ui,sans-serif;text-align:center;padding:4px 8px";
  bar.textContent = "نسخة اختبار " + CONFIG.VERSION + " | بيانات وهمية فقط";
  document.body.prepend(bar);
}
// مستمع واحد لكل الصفحة، لا واحد في كل رسم.
document.addEventListener("click", ev => {
  if (!ev.target.closest(".menuwrap")) { const m = $("#menu"); if (m) m.hidden = true; }
});
document.body.classList.toggle("dark", store.get("slw-test.dark", false));
if (new URLSearchParams(location.search).has("dark")) setDark(true);
if (MOCK) {
  Session.email = "surveyor1@gmail.com"; Session.linked = true;
  Session.tokenClient = MockTokenClient;
  Session.setToken({ access_token: "mock", expires_in: 3600 });
  if (new URLSearchParams(location.search).has("stale")) Session.tokenExpiresAt = 0;
  store.set(Session.k("linked"), true);
  (async () => {
    await verifyRole();
    const h = location.hash.replace("#", "");
    if (h && PAGES[h]) { page = h; pageState = {}; render(); }
    const dp = new URLSearchParams(location.search).get("day");
    if (dp) { pageState.day = dp; if (page === "MY_RECORDS") renderRecords(); }
    if (new URLSearchParams(location.search).has("autosave")) {
      await new Promise(r => setTimeout(r, 300));
      const a = $("#fAssistant"); if (a) { a.value = "محمد علي"; a.dispatchEvent(new Event("change")); }
      const w = $("#fWork"); w.value = "رفع مساحي تجريبي"; w.dispatchEvent(new Event("input"));
      $("#fConsultant").value = "م سامح"; $("#fConsultant").dispatchEvent(new Event("input"));
      await new Promise(r => setTimeout(r, 150));
      $("#saveBtn").click();
    }
  })();
} else render();
