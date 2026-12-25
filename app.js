/* ═══════════════════════════════════════════════
   کاراباما — منطق اپ
   تقویم شمسی، دیتابیس SQLite (sql.js یا localStorage)
   ═══════════════════════════════════════════════ */

/* ── ابزار اعداد فارسی ── */
const FA_DIGITS = "۰۱۲۳۴۵۶۷۸۹";
function toFa(n) {
  return String(n).replace(/\d/g, (d) => FA_DIGITS[+d]);
}
function money(v) {
  return toFa(Math.round(v).toLocaleString("en-US").replace(/,/g, "،"));
}
function faToEn(s) {
  return String(s)
    .replace(/[۰-۹]/g, (d) => FA_DIGITS.indexOf(d))
    .replace(/،/g, "")
    .replace(/,/g, ".");
}

/* ═══ تقویم شمسی (الگوریتم کامل، بدون وابستگی) ═══ */
const Jalali = (() => {
  const J = window.jalaali;
  return {
    toJalali: (gy, gm, gd) => J.toJalaali(gy, gm, gd),
    toGregorian: (jy, jm, jd) => J.toGregorian(jy, jm, jd),
    monthLength: (jy, jm) => J.jalaaliMonthLength(jy, jm),
    isLeapJalali: (jy) => J.isLeapJalaaliYear(jy),
  };
})();

const MONTH_NAMES = ["فروردین","اردیبهشت","خرداد","تیر","مرداد","شهریور","مهر","آبان","آذر","دی","بهمن","اسفند"];
const DAY_NAMES = ["شنبه","یکشنبه","دوشنبه","سه‌شنبه","چهارشنبه","پنجشنبه","جمعه"];
const DAY_SHORT = ["ش","ی","د","س","چ","پ","ج"];

// شماره روز هفته‌ی میلادی (0=Sunday..6=Saturday) → شنبه‌محور (0=شنبه..6=جمعه)
function weekdayJalali(jy, jm, jd) {
  const g = Jalali.toGregorian(jy, jm, jd);
  const d = new Date(g.gy, g.gm - 1, g.gd);
  return (d.getDay() + 1) % 7;
}
function dateKeyOf(jy, jm, jd) {
  const g = Jalali.toGregorian(jy, jm, jd);
  const p = (n, w = 2) => String(n).padStart(w, "0");
  return `${p(g.gy, 4)}-${p(g.gm)}-${p(g.gd)}`;
}

/* ═══ دیتابیس: IndexedDB (دائمی روی گوشی) ═══ */
const DB = (() => {
  const DB_NAME = "karabama";
  const STORE = "work_days";
  const SETTINGS = "settings";
  let _db = null;

  function open() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(STORE)) {
          const s = db.createObjectStore(STORE, { keyPath: "date_key" });
          s.createIndex("month", "month");
        }
        if (!db.objectStoreNames.contains(SETTINGS)) {
          db.createObjectStore(SETTINGS, { keyPath: "key" });
        }
      };
      req.onsuccess = () => { _db = req.result; resolve(_db); };
      req.onerror = () => reject(req.error);
    });
  }

  async function tx(store, mode, fn) {
    const db = _db || (await open());
    return new Promise((resolve, reject) => {
      const t = db.transaction(store, mode);
      const os = t.objectStore(store);
      const result = fn(os);
      t.oncomplete = () => resolve(result && result.result !== undefined ? result.result : result);
      t.onerror = () => reject(t.error);
    });
  }

  return {
    open,
    async get(key) {
      const db = _db || (await open());
      return new Promise((resolve, reject) => {
        const t = db.transaction(STORE, "readonly");
        const req = t.objectStore(STORE).get(key);
        req.onsuccess = () => resolve(req.result); // undefined اگر رکورد نباشد
        t.onerror = () => reject(t.error);
      });
    },
    async put(obj) {
      return tx(STORE, "readwrite", (os) => os.put(obj));
    },
    async del(key) {
      return tx(STORE, "readwrite", (os) => os.delete(key));
    },
    async getRange(startKey, endKey) {
      const db = _db || (await open());
      return new Promise((resolve) => {
        const out = [];
        const t = db.transaction(STORE, "readonly");
        const range = IDBKeyRange.bound(startKey, endKey, false, false);
        const req = t.objectStore(STORE).openCursor(range);
        req.onsuccess = (e) => {
          const cur = e.target.result;
          if (cur) { out.push(cur.value); cur.continue(); }
          else resolve(out);
        };
      });
    },
    async getSetting(key) {
      const db = _db || (await open());
      return new Promise((resolve, reject) => {
        const t = db.transaction(SETTINGS, "readonly");
        const req = t.objectStore(SETTINGS).get(key);
        req.onsuccess = () => resolve(req.result ? req.result.value : null);
        t.onerror = () => reject(t.error);
      });
    },
    async setSetting(key, value) {
      return tx(SETTINGS, "readwrite", (os) => os.put({ key, value }));
    },
  };
})();

/* ═══ وضعیت اپ ═══ */
const State = {
  month: null,          // {jy, jm}
  days: [],             // روزهای ماه جاری
  settings: {
    defaultHours: 8,
    defaultRate: 0,
    theme: "system",
    fields: { date: true, dayname: true, hours: true, rate: true, amount: true, note: false },
  },

  async init() {
    const now = new Date();
    const j = Jalali.toJalali(now.getFullYear(), now.getMonth() + 1, now.getDate());
    this.month = { jy: j.jy, jm: j.jm };
    // تنظیمات
    const s = await DB.getSetting("settings");
    if (s) Object.assign(this.settings, s, { fields: { ...this.settings.fields, ...(s.fields || {}) } });
    await this.loadMonth();
  },

  async saveSettings() {
    await DB.setSetting("settings", JSON.parse(JSON.stringify(this.settings)));
  },

  async loadMonth() {
    const { jy, jm } = this.month;
    const start = dateKeyOf(jy, jm, 1);
    const len = Jalali.monthLength(jy, jm);
    const end = dateKeyOf(jy, jm, len);
    this.days = await DB.getRange(start, end);
  },

  async monthData(jy, jm) {
    const start = dateKeyOf(jy, jm, 1);
    const len = Jalali.monthLength(jy, jm);
    const end = dateKeyOf(jy, jm, len);
    return (await DB.getRange(start, end)).filter((d) => d.worked);
  },

  async saveDay({ dateKey, worked, hours, rate, note }) {
    const obj = { date_key: dateKey, worked: worked ? 1 : 0, hours, hourly_rate: rate, note: note || "" };
    if (!worked && !hours && !rate && !note) { await DB.del(dateKey); return; }
    await DB.put(obj);
  },
};
