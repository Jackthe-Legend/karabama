/* ═══════════════════════════════════════════════
   کاراباما — UI و رویدادها
   ═══════════════════════════════════════════════ */

/* ── توست ── */
let toastTimer = null;
function toast(msg) {
  const t = document.getElementById("toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 2600);
}

/* ── ناوبری صفحه‌ها ── */
function showScreen(id) {
  document.querySelectorAll(".screen").forEach((s) => s.classList.remove("active"));
  document.getElementById(id).classList.add("active");
  window.scrollTo(0, 0);
}

/* ── رندر تقویم صفحه‌ی اصلی ── */
async function renderHome() {
  const { jy, jm } = State.month;
  const len = Jalali.monthLength(jy, jm);
  const firstWd = weekdayJalali(jy, jm, 1);
  const now = new Date();
  const tj = Jalali.toJalali(now.getFullYear(), now.getMonth() + 1, now.getDate());
  const isCurrentMonth = tj.jy === jy && tj.jm === jm;
  const todayJd = isCurrentMonth ? tj.jd : -1;

  document.getElementById("month-title").textContent =
    `${MONTH_NAMES[jm - 1]} ${toFa(jy)}`;

  // خلاصه
  const worked = State.days.filter((d) => d.worked);
  const totalHours = worked.reduce((s, d) => s + d.hours, 0);
  const totalAmount = worked.reduce((s, d) => s + d.hours * d.hourly_rate, 0);
  document.getElementById("sum-days").textContent = toFa(worked.length);
  document.getElementById("sum-hours").textContent = money(totalHours);
  document.getElementById("sum-amount").textContent = money(totalAmount);

  // گرید
  const grid = document.getElementById("cal-grid");
  grid.innerHTML = "";
  for (let i = 0; i < firstWd; i++) {
    const e = document.createElement("div");
    e.className = "cal-cell empty";
    e.setAttribute("aria-hidden", "true");
    grid.appendChild(e);
  }
  const byKey = Object.fromEntries(State.days.map((d) => [d.date_key, d]));
  for (let jd = 1; jd <= len; jd++) {
    const key = dateKeyOf(jy, jm, jd);
    const wd = weekdayJalali(jy, jm, jd);
    const rec = byKey[key];
    const isWorked = rec && rec.worked;
    const cell = document.createElement("button");
    cell.className = "cal-cell" +
      (wd === 6 ? " friday" : "") +
      (jd === todayJd ? " today" : "") +
      (isWorked ? " worked" : "");
    const inner = document.createElement("span");
    inner.textContent = toFa(jd);
    cell.appendChild(inner);
    if (isWorked) {
      const tick = document.createElement("span");
      tick.className = "tick";
      tick.textContent = "✓";
      cell.appendChild(tick);
    } else if (rec && rec.hourly_rate * rec.hours > 0) {
      const m = document.createElement("span");
      m.className = "mini-amount";
      m.textContent = money(rec.hours * rec.hourly_rate);
      cell.appendChild(m);
    }
    cell.addEventListener("click", () => openDay(jy, jm, jd, key));
    grid.appendChild(cell);
  }
}

/* ── صفحه‌ی روز ── */
let dayCtx = null;

async function openDay(jy, jm, jd, key) {
  dayCtx = { jy, jm, jd, key };
  document.getElementById("day-title").textContent =
    `${toFa(jd)} ${MONTH_NAMES[jm - 1]} ${toFa(jy)}`;
  const rec = State.days.find((d) => d.date_key === key);
  const existing = rec || await DB.get(key);
  const s = State.settings;

  document.getElementById("day-worked").checked = !!(existing && existing.worked);
  document.getElementById("day-hours").value =
    existing ? trimNum(existing.hours) : trimNum(s.defaultHours);
  document.getElementById("day-rate").value =
    existing ? trimNum(existing.hourly_rate) : trimNum(s.defaultRate);
  document.getElementById("day-note").value = existing ? existing.note || "" : "";
  document.getElementById("day-delete").style.visibility = existing ? "visible" : "hidden";
  updateDayAmount();
  showScreen("screen-day");
}

function trimNum(v) {
  v = +v || 0;
  return v % 1 === 0 ? String(v) : String(v);
}

function dayNumbers() {
  const h = parseFloat(faToEn(document.getElementById("day-hours").value)) || 0;
  const r = parseFloat(faToEn(document.getElementById("day-rate").value)) || 0;
  return { h, r };
}

function updateDayAmount() {
  const { h, r } = dayNumbers();
  const worked = document.getElementById("day-worked").checked;
  document.getElementById("day-amount").textContent =
    money(worked ? h * r : 0) + " تومان";
}

/* میان‌برهای ساعت */
function renderChips() {
  const wrap = document.getElementById("day-chips");
  wrap.innerHTML = "";
  const hs = [4, 6, 8, 10, 12, State.settings.defaultHours].filter((v, i, a) => v > 0 && a.indexOf(v) === i);
  hs.forEach((h) => {
    const b = document.createElement("button");
    b.textContent = `${toFa(h)} ساعت`;
    b.addEventListener("click", () => {
      document.getElementById("day-hours").value = h;
      updateDayAmount();
    });
    wrap.appendChild(b);
  });
}

async function saveDayFromForm() {
  const worked = document.getElementById("day-worked").checked;
  const { h, r } = dayNumbers();
  if (worked && h <= 0) { toast("ساعت کارکرد را وارد کنید"); return; }
  if (worked && r < 0) { toast("نرخ را وارد کنید"); return; }
  const note = document.getElementById("day-note").value.trim();
  await State.saveDay({ dateKey: dayCtx.key, worked, hours: h, rate: r, note });
  await State.loadMonth();
  renderHome();
  showScreen("screen-home");
  toast(worked ? "ثبت شد ✓" : "این روز پاک شد");
}

async function deleteDayFromForm() {
  await DB.del(dayCtx.key);
  await State.loadMonth();
  renderHome();
  showScreen("screen-home");
  toast("حذف شد");
}

/* ═══ گزارش چندماهه ═══ */
let chart = null;
let reportRange = 6;
let reportMetric = "amount";

async function renderReport() {
  const { jy, jm } = State.month;
  const list = [];
  let m = { jy, jm };
  for (let i = 0; i < reportRange; i++) {
    const days = await State.monthData(m.jy, m.jm);
    list.push({
      jy: m.jy, jm: m.jm,
      days: days.length,
      hours: days.reduce((s, d) => s + d.hours, 0),
      amount: days.reduce((s, d) => s + d.hours * d.hourly_rate, 0),
    });
    m.jm -= 1;
    if (m.jm === 0) { m.jm = 12; m.jy -= 1; }
  }
  list.reverse();

  // چیپ‌های آمار
  const totAmount = list.reduce((s, x) => s + x.amount, 0);
  const totHours = list.reduce((s, x) => s + x.hours, 0);
  const totDays = list.reduce((s, x) => s + x.days, 0);
  const activeMonths = list.filter((x) => x.days > 0).length;
  const chips = [
    { ic: "💰", lbl: "جمع مبالغ", val: money(totAmount), c: "var(--amber)" },
    { ic: "⏱️", lbl: "جمع ساعت‌ها", val: money(totHours), c: "var(--brand)" },
    { ic: "✅", lbl: "روزهای سرکار", val: toFa(totDays), c: "var(--ok)" },
    { ic: "📅", lbl: "ماه‌های فعال", val: toFa(activeMonths), c: "#B85CD6" },
  ];
  document.getElementById("report-chips").innerHTML = chips.map((c) =>
    `<div class="stat-chip" style="--c:${c.c}"><span class="ic">${c.ic}</span><span><span class="lbl">${c.lbl}</span><span class="val">${c.val}</span></span></div>`
  ).join("");

  // نمودار
  const values = list.map((x) => reportMetric === "amount" ? x.amount : reportMetric === "hours" ? x.hours : x.days);
  const labels = list.map((x) => MONTH_NAMES[x.jm - 1]);
  const hasData = values.some((v) => v > 0);
  document.getElementById("report-empty").hidden = hasData;
  document.querySelector(".chart-wrap").style.display = hasData ? "block" : "none";
  const color = reportMetric === "amount" ? "#F7B32B" : reportMetric === "hours" ? "#4F5BD5" : "#2E9E6B";
  document.getElementById("metric-name").textContent =
    reportMetric === "amount" ? "مبلغ ماهانه" : reportMetric === "hours" ? "ساعت کارکرد" : "روزهای سرکار";

  const ctx = document.getElementById("report-chart").getContext("2d");
  if (chart) chart.destroy();
  if (hasData) {
    chart = new Chart(ctx, {
      type: "bar",
      data: {
        labels,
        datasets: [{
          data: values,
          backgroundColor: color + "CC",
          hoverBackgroundColor: color,
          borderRadius: 6,
          maxBarThickness: 34,
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            rtl: true,
            backgroundColor: "#1C1E2A",
            titleFont: { family: "Vazirmatn" },
            bodyFont: { family: "Vazirmatn" },
            callbacks: {
              label: (c) => {
                const v = c.parsed.y;
                return reportMetric === "amount" ? money(v) + " تومان"
                  : reportMetric === "hours" ? toFa(v.toFixed(1)) + " ساعت"
                  : toFa(v) + " روز";
              },
            },
          },
        },
        scales: {
          x: { grid: { display: false }, ticks: { font: { family: "Vazirmatn", size: 10 }, color: "#8A8D9C" } },
          y: { display: false, beginAtZero: true },
        },
      },
    });
  }

  // جدول ماه‌ها
  const maxAmount = Math.max(...list.map((x) => x.amount), 0);
  document.getElementById("report-rows").innerHTML = [...list].reverse().map((x) => {
    const frac = maxAmount > 0 ? (x.amount / maxAmount) * 100 : 0;
    return `<div class="card month-row">
      <div class="top">
        <strong>${MONTH_NAMES[x.jm - 1]} ${toFa(x.jy)}</strong>
        <span class="amt${x.amount > 0 ? "" : " zero"}">${money(x.amount)} تومان</span>
      </div>
      <div class="bar"><i style="width:${frac}%"></i></div>
      <div class="meta">
        <span>✅ ${toFa(x.days)} روز</span>
        <span>⏱️ ${money(x.hours)} ساعت</span>
      </div>
    </div>`;
  }).join("");
}

/* ═══ خروجی اکسل (xlsx واقعی با SheetJS) ═══ */
function buildExcelSheet(month) {
  const s = State.settings.fields;
  const headers = [];
  if (s.date) headers.push("تاریخ");
  if (s.dayname) headers.push("روز هفته");
  if (s.hours) headers.push("ساعت کارکرد");
  if (s.rate) headers.push("دستمزد هر ساعت");
  if (s.amount) headers.push("مبلغ");
  if (s.note) headers.push("یادداشت");

  const data = State.days.filter((d) => d.worked)
    .sort((a, b) => a.date_key.localeCompare(b.date_key));
  const rows = [headers];
  let totalHours = 0, totalAmount = 0;
  for (const d of data) {
    const [gy, gm, gd] = d.date_key.split("-").map(Number);
    const j = Jalali.toJalali(gy, gm, gd);
    const row = [];
    if (s.date) row.push(`${toFa(j.jd)} ${MONTH_NAMES[j.jm - 1]} ${toFa(j.jy)}`);
    if (s.dayname) row.push(DAY_NAMES[weekdayJalali(j.jy, j.jm, j.jd)]);
    if (s.hours) row.push(d.hours);
    if (s.rate) row.push(d.hourly_rate);
    if (s.amount) row.push(d.hours * d.hourly_rate);
    if (s.note) row.push(d.note || "");
    rows.push(row);
    totalHours += d.hours;
    totalAmount += d.hours * d.hourly_rate;
  }
  const totalRow = [];
  if (s.date) totalRow.push("جمع کل");
  if (s.dayname) totalRow.push("");
  if (s.hours) totalRow.push(totalHours);
  if (s.rate) totalRow.push("");
  if (s.amount) totalRow.push(totalAmount);
  if (s.note) totalRow.push("");
  rows.push(totalRow);
  return rows;
}

async function exportExcel() {
  const { jy, jm } = State.month;
  const status = document.getElementById("export-status");
  const btn = document.getElementById("export-btn");
  btn.disabled = true;
  status.textContent = "در حال ساخت فایل…";
  await new Promise((r) => setTimeout(r, 60));
  try {
    const rows = buildExcelSheet();
    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws["!cols"] = [{ wch: 18 }, { wch: 12 }, { wch: 12 }, { wch: 16 }, { wch: 16 }, { wch: 26 }];
    ws["!direction"] = "rtl";
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "کارکرد");
    const wbout = XLSX.write(wb, { bookType: "xlsx", type: "array" });
    const blob = new Blob([wbout], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    const fileName = `Karabama-${jy}-${String(jm).padStart(2, "0")}.xlsx`;

    // ۱) اگر گوشی Web Share با فایل پشتیبانی کند (اندروید/آیفون مدرن): شیت اشتراک با «ذخیره در فایل‌ها»
    const file = new File([blob], fileName, { type: blob.type });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: "خروجی کارکرد کاراباما" });
        status.textContent = "فایل آماده شد ✓";
        return;
      } catch (e) {
        if (e && e.name === "AbortError") { status.textContent = ""; return; }
        // خطای دیگر → ادامه به روش دانلود
      }
    }
    // ۲) دانلود معمولی
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    const count = rows.length - 2;
    status.textContent = count > 0
      ? `${toFa(count)} روز سرکار در فایل ثبت شد ✓`
      : "این ماه روز سرکاری ثبت‌شده ندارد";
  } catch (e) {
    status.textContent = "خطا در ساخت فایل: " + e.message;
  } finally {
    btn.disabled = false;
  }
}

/* ═══ تنظیمات ═══ */
function renderSettings() {
  const s = State.settings;
  document.getElementById("set-hours").value = trimNum(s.defaultHours);
  document.getElementById("set-rate").value = trimNum(s.defaultRate);
  document.querySelectorAll('input[name="theme"]').forEach((r) => (r.checked = r.value === s.theme));
}

async function saveDefaults() {
  const h = parseFloat(faToEn(document.getElementById("set-hours").value)) || 0;
  const r = parseFloat(faToEn(document.getElementById("set-rate").value)) || 0;
  State.settings.defaultHours = h;
  State.settings.defaultRate = r;
  await State.saveSettings();
  toast("پیش‌فرض‌ها ذخیره شد");
}

async function setTheme(theme) {
  State.settings.theme = theme;
  await State.saveSettings();
  applyTheme();
}

function applyTheme() {
  const t = State.settings.theme;
  const dark = t === "dark" || (t === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
}

/* ═══ پشتیبان‌گیری و بازیابی ═══ */
async function backupData() {
  try {
    const db = await DB.open();
    const all = await new Promise((resolve) => {
      const out = [];
      const t = db.transaction("work_days", "readonly");
      const req = t.objectStore("work_days").openCursor();
      req.onsuccess = (e) => {
        const cur = e.target.result;
        if (cur) { out.push(cur.value); cur.continue(); } else resolve(out);
      };
    });
    const settings = await DB.getSetting("settings");
    const payload = {
      app: "karabama",
      version: 1,
      exportedAt: new Date().toISOString(),
      workDays: all,
      settings: settings || null,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const fileName = "karabama-backup-" + new Date().toISOString().slice(0, 10) + ".json";
    const file = new File([blob], fileName, { type: "application/json" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: "پشتیبان کاراباما" });
        return;
      } catch (e) {
        if (e && e.name === "AbortError") return;
      }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = fileName;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    toast("پشتیبان ساخته شد ✓");
  } catch (e) {
    toast("خطا در پشتیبان‌گیری: " + e.message);
  }
}

async function restoreData(fileObj) {
  try {
    const text = await fileObj.text();
    const data = JSON.parse(text);
    if (!data || data.app !== "karabama" || !Array.isArray(data.workDays)) {
      toast("این فایل پشتیبان معتبر نیست");
      return;
    }
    const n = data.workDays.length;
    for (const row of data.workDays) {
      if (row && row.date_key) await DB.put(row);
    }
    if (data.settings) await DB.setSetting("settings", data.settings);
    await State.init();
    renderHome();
    renderChips();
    toast("بازیابی شد: " + toFa(n) + " روز ✓");
  } catch (e) {
    toast("خطا در بازیابی: " + e.message);
  }
}

/* ═══ راه‌اندازی رویدادها ═══ */
function wire() {
  // هدر
  document.getElementById("nav-report").onclick = () => { renderReport(); showScreen("screen-report"); };
  document.getElementById("nav-export").onclick = () => { renderExportMonth(); showScreen("screen-export"); };
  document.getElementById("nav-settings").onclick = () => { renderSettings(); showScreen("screen-settings"); };

  // ماه
  document.getElementById("month-next").onclick = async () => { State.month.jm++; if (State.month.jm > 12) { State.month.jm = 1; State.month.jy++; } await State.loadMonth(); renderHome(); };
  document.getElementById("month-prev").onclick = async () => { State.month.jm--; if (State.month.jm < 1) { State.month.jm = 12; State.month.jy--; } await State.loadMonth(); renderHome(); };
  document.querySelector(".mnav-title").onclick = async () => {
    const now = new Date();
    const j = Jalali.toJalali(now.getFullYear(), now.getMonth() + 1, now.getDate());
    State.month = { jy: j.jy, jm: j.jm };
    await State.loadMonth();
    renderHome();
  };

  // روز
  document.getElementById("day-back").onclick = () => showScreen("screen-home");
  document.getElementById("day-worked").onchange = updateDayAmount;
  document.getElementById("day-hours").oninput = updateDayAmount;
  document.getElementById("day-rate").oninput = updateDayAmount;
  document.getElementById("day-save").onclick = saveDayFromForm;
  document.getElementById("day-delete").onclick = deleteDayFromForm;

  // گزارش
  document.getElementById("report-back").onclick = () => showScreen("screen-home");
  document.querySelectorAll("#report-range button").forEach((b) => {
    b.onclick = () => {
      document.querySelectorAll("#report-range button").forEach((x) => x.classList.remove("on"));
      b.classList.add("on");
      reportRange = +b.dataset.v;
      renderReport();
    };
  });
  document.querySelectorAll("#report-metric button").forEach((b) => {
    b.onclick = () => {
      document.querySelectorAll("#report-metric button").forEach((x) => x.classList.remove("on"));
      b.classList.add("on");
      reportMetric = b.dataset.v;
      renderReport();
    };
  });

  // اکسل
  document.getElementById("export-back").onclick = () => showScreen("screen-home");
  document.getElementById("export-btn").onclick = exportExcel;
  document.getElementById("export-prev").onclick = () => {
    const m = State.month;
    m.jm--; if (m.jm < 1) { m.jm = 12; m.jy--; }
    renderExportMonth();
  };
  document.getElementById("export-next").onclick = () => {
    const m = State.month;
    m.jm++; if (m.jm > 12) { m.jm = 1; m.jy++; }
    renderExportMonth();
  };
  document.querySelectorAll("#export-fields input").forEach((inp) => {
    inp.onchange = async () => {
      State.settings.fields[inp.dataset.field] = inp.checked;
      await State.saveSettings();
    };
  });

  // تنظیمات
  document.getElementById("settings-back").onclick = () => showScreen("screen-home");
  document.getElementById("backup-btn").onclick = backupData;
  document.getElementById("restore-btn").onclick = () => document.getElementById("restore-file").click();
  document.getElementById("restore-file").onchange = (e) => {
    const f = e.target.files[0];
    if (f) restoreData(f);
    e.target.value = "";
  };
  document.getElementById("set-save").onclick = saveDefaults;
  document.querySelectorAll('input[name="theme"]').forEach((r) => (r.onchange = () => setTheme(r.value)));

  // بازگشت با ESC
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      const active = document.querySelector(".screen.active").id;
      if (active !== "screen-home") showScreen("screen-home");
    }
  });
}

function renderExportMonth() {
  const { jy, jm } = State.month;
  document.getElementById("export-month").textContent = `${MONTH_NAMES[jm - 1]} ${toFa(jy)}`;
  document.querySelectorAll("#export-fields input").forEach((inp) => {
    inp.checked = !!State.settings.fields[inp.dataset.field];
  });
}

/* ═══ اجرای اولیه ═══ */
(async function boot() {
  applyTheme();
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", applyTheme);
  await DB.open();
  await State.init();
  renderChips();
  renderHome();
  wire();
  // ثبت service worker برای آفلاین
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
})();
