/* 应付账款压降专项攻坚 · 数据驾驶舱 — 前端逻辑
   视角① 全量(C) ② 无欠费且已达付款条件(A, can>0) ③ 其他项目(B)；全杭州 + 区县下钻
   同一份代码同时服务：服务端模式(fetch /api/data) 与 离线单文件模式(window.__INITIAL_DATA__ + 拖入 xlsx) */
"use strict";
const $ = s => document.querySelector(s);
const THEMES = {
  dark:  { txt: "#ece9e2", mut: "#ada79a", axis: "rgba(233,230,223,.26)", split: "rgba(233,230,223,.07)",
           ttBg: "#1a1d22", ttBd: "rgba(201,168,106,.4)", barA: "#8f7440", barB: "#eed7a2", lab: "#eed7a2", repBar: "#5fae8f", repBorder: "#14161a" },
  /* 浅色·暖金奢侈 E案（2026-12-19，对标 Awwwards SOTD Matthew Fisher：off-white＋衬线＋大留白＋暖金）：
     米cream底、墨棕题字 #241a13；主柱墨棕 #241a13→#4a3a2a（深沉克制不刺眼）；内芯暖金 #c9a24a
     （已报账进展，呼应 KPI「本月拟付」暖金）；轴/网格/文字皆墨棕暖调 */
  light: { txt: "#241a13", mut: "#6d6152", axis: "rgba(36,26,19,.30)", split: "rgba(36,26,19,.09)",
           ttBg: "#fffdf8", ttBd: "#dcd0ba", barA: "#241a13", barB: "#4a3a2a", lab: "#241a13", repBar: "#c9a24a", repBorder: "#fffdf8" },
};
let TH = THEMES.dark;
const wan10k = v => (v / 1e4).toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const wfmt = v => Math.round(v).toLocaleString("zh-CN");
function esc(s) { return String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }
function n1(v) { const x = v / 1e4; return x === 0 ? "—" : x.toLocaleString("zh-CN", { maximumFractionDigits: 1 }); }
const DNAME = { "杭州": "战客" };
const dname = d => DNAME[d] || d;
function axT() {
  return { axisLine: { lineStyle: { color: TH.axis } }, axisTick: { show: false },
           axisLabel: { color: TH.mut, fontSize: 11 }, splitLine: { lineStyle: { color: TH.split } } };
}
function ttBase() { return { backgroundColor: TH.ttBg, borderColor: TH.ttBd, textStyle: { color: TH.txt } }; }

let DATA = null;
let SERVER_MODE = false;
const charts = {};
const view = { scope: "C", dist: "", chartTab: "dist" };
try { const _ct0 = localStorage.getItem("ap-chart-tab"); if (_ct0 === "prov" || _ct0 === "dist") view.chartTab = _ct0; } catch (e) {}
/* 2026-12-20 用户铁律：开场动画播放期间图表区永远是柱形图、绝不出现通报表格——
   head 门禁已置 swarm-js（动画将播）→ 启动强制 dist；动画结束后用户可手动切 prov（持久值仍在）。 */
if (document.documentElement.classList.contains("swarm-js")) view.chartTab = "dist";
/* swarm-js 由 head 内联脚本先于本文件置好：开场动画期预渲染 80 行，杜绝写入期懒加载
   全量 innerHTML 重建（卡顿+表头重合根因）；常规版同 80 行。行数史：160→800（卡顿）→240（仍感不够丝滑）→160→120→80（用户：还是有点长） */
const state = { shown: 80, sortK: "bal", desc: true, tagDec: 0, tagPaid: 0, unit: window.__AP_NO_VERSIONS ? "yuan" : "wan", starOnly: false, sumCols: [] };
const SCOPES = { C: "全量项目", A: "无欠费且已达付款条件项目", B: "其他项目" };
const inScope = r => view.scope === "A" ? r.can > 0 : view.scope === "B" ? !(r.can > 0) : true;

function chart(id) {
  if (!charts[id]) charts[id] = echarts.init($("#" + id), null, { renderer: "canvas" });
  return charts[id];
}
function goldBarH() {
  return { type: "linear", x: 0, y: 0, x2: 1, y2: 0,
           colorStops: [{ offset: 0, color: TH.barA }, { offset: 1, color: TH.barB }] };
}
function sum(rows, f) { let s = 0; for (const r of rows) s += f(r); return s; }

/* ---------- 数据装载：服务端模式 ---------- */
async function load() {
  const lo = $("#logoutLink");
  if (lo) lo.style.display = "";
  const r = await fetch("/api/data");
  if (!r.ok) { location.href = "/login"; return; }
  DATA = await r.json();
  if (DATA.error) { $("#rowStat").textContent = DATA.error; return; }
  REP = (DATA.meta && DATA.meta.report_map) || REP;
  REPCUT = (DATA.meta && DATA.meta.report && DATA.meta.report.cutoff) || REPCUT;
  try { const rp = JSON.parse(localStorage.getItem("ap-rep") || "null"); if (rp && rp.m) { REP = rp.m; REPCUT = rp.cut || ""; } } catch (e) {}
  SERVER_MODE = true;
  if (DATA.meta && DATA.meta.note_map) window.__NOTE_FALLBACK = DATA.meta.note_map;
  if (DATA.meta && DATA.meta.district_map) window.__DISTRICT_FALLBACK = DATA.meta.district_map;
  if (DATA.meta && DATA.meta.name_fill) window.__NAME_FALLBACK = DATA.meta.name_fill;
  if (DATA.meta && DATA.meta.pm_map) window.__PM_FALLBACK = DATA.meta.pm_map;
  applyRep();
  applyMasterFill();
  applyExtra();
  saveExtra();
  purgeNotes();
  applyNotes();
  applyMasterFill();
  initDistOptions();
  renderAll();
}

/* ---------- 数据装载：离线模式（浏览器内解析 xlsx，与 app.py compute() 同口径） ---------- */
function _num(v) {
  if (typeof v === "number") return isFinite(v) ? v : 0;
  if (typeof v === "string") {
    const n = parseFloat(v.trim().replace(/,/g, ""));
    return isNaN(n) ? 0 : n;
  }
  return 0;
}
function _s(v, limit = 160) {
  if (v === null || v === undefined) return "";
  return String(v).replace(/\n/g, " ").trim().slice(0, limit);
}
function colIdx(k) { return k.length === 2 ? 26 + k.charCodeAt(1) - 65 : k.charCodeAt(0) - 65; }
const round2 = v => Math.round(v * 100) / 100;

function mainSheetName(wb) {
  for (const sn of ["每个项目一行应付账款数据", "分项目清单", "分项目"]) if (wb.Sheets[sn]) return sn;
  /* 表头指纹兜底：项目级台账含"项目编号"且含项目级标记列；排除"分项目分合同清单"明细表（2026-12-16 新格式） */
  const isProjHdr = c => c.includes("当前应付挂账余额") || c.includes("项目阶段") || c.includes("达到付款条件应付未付");
  let fb = "";
  for (const sn of wb.SheetNames) {
    const sh = wb.Sheets[sn];
    let proj = false, mark = false;
    for (let rr = 1; rr <= 3; rr++) {
      let rowTxt = [];
      for (let cc = 0; cc < 46; cc++) {
        const L = cc < 26 ? String.fromCharCode(65 + cc) : "A" + String.fromCharCode(65 + cc - 26);
        const cell = sh[L + rr];
        rowTxt.push(cell && cell.v != null ? String(cell.v).replace(/\n/g, "") : "");
      }
      if (rowTxt[0] === "项目编号") proj = true;
      if (rowTxt.some(isProjHdr)) mark = true;
    }
    if (proj && mark) return sn;
    if (!fb && proj) fb = sn;
  }
  return fb || wb.SheetNames[0];
}
function mainSheet(wb) { return wb.Sheets[mainSheetName(wb)]; }
function buildColMap(hdr) {
  const h = (hdr || []).map(x => (x === null || x === undefined) ? "" : String(x).replace(/\n/g, "").trim());
  const find = (...subs) => { for (const s of subs) { const i = h.findIndex(x => x.includes(s)); if (i >= 0) return i; } return -1; };
  const m = {
    id: 0, n: 2,
    d: find("地市", "区县"), t: find("委托"),
    endNov: find("11月底应付挂账余额"),
    paid: find("12月新增付款"),
    bal: find("当前应付挂账余额", "当前应付账款余额"),
    accr: find("12月新增计提"),
    debt: find("整体广义欠费"),
    met: find("达到付款条件应付未付"),
    can: find("①无欠费&应付未付-可支付"),
    st: find("项目阶段"),
    dec: find("拟付款项目", "预案清单项目"),
    plw: find("预计本月付款金额"),
    note: find("备注"),
    rep: find("报账金额"),
  };
  const def = { id: 0, n: 2, d: 3, t: 4, endNov: 7, paid: 8, bal: 9, accr: -1, debt: 18, met: 27, can: 28, st: 35, dec: -1, plw: -1, note: -1, rep: -1 };
  for (const k of Object.keys(m)) if (m[k] < 0) m[k] = def[k];
  return m;
}
function computeFromWB(wb, fileName, mtimeMs) {
  const sh = mainSheet(wb);
  const aoa = XLSX.utils.sheet_to_json(sh, { header: 1, raw: true, defval: null });
  let hIdx = 0;
  for (let i = 0; i < Math.min(3, aoa.length); i++) {
    const r0 = aoa[i];
    if (r0 && r0[0] != null && String(r0[0]).trim() === "项目编号") { hIdx = i; break; }
  }
  const cm = buildColMap(aoa[hIdx]);
  let cityFilter = false;
  if (cm.d >= 0 && aoa[hIdx] && aoa[hIdx][cm.d] != null && String(aoa[hIdx][cm.d]).trim() === "地市") {
    const KNOWN_CITIES = new Set(["宁波", "温州", "金华", "台州", "丽水", "嘉兴", "绍兴", "湖州", "衢州", "舟山", "省战客", "浙移数科"]);
    for (let i = hIdx + 1; i < aoa.length; i++) {
      const r = aoa[i];
      if (!r || cm.d >= r.length || r[cm.d] == null) continue;
      const c = String(r[cm.d]).trim();
      if (!c) continue;
      if (c !== "杭州" && (KNOWN_CITIES.has(c) || c.endsWith("市"))) { cityFilter = true; break; }
    }
  }
  const g = (idx, r) => idx >= 0 && idx < r.length ? _num(r[idx]) : 0;
  const gs = (idx, r, limit) => idx >= 0 && idx < r.length ? _s(r[idx], limit) : "";
  const totalKeys = ["F","G","H","I","J","K","L","O","R","S","T","U","V",
                     "W","X","Y","Z","AA","AB","AC","AD","AE","AF","AH","AL","AN"];
  /* kpi 汇总按表头名解析（新格式在 J 列插入"12月新增计提"导致字母列整体右移；
     旧格式下表名与字母一一对应，数值与旧实现完全一致）。AL/AN 无稳定表名，维持字母回退。 */
  const TOT_NAMES = {
    F: "数科应付结算金额", G: "数科应付外部计提金额", H: "11月底应付挂账余额",
    I: "12月新增付款", J: "当前应付挂账余额", K: "数科11月累计已付", L: "当前累计支付",
    O: "委托项目广义欠费", R: "直签项目广义欠费", S: "数科整体广义欠费",
    T: "项目累计收款", U: "累计收款-累计付款", V: "数科对下当前到期付款计划",
    W: "设备到期付款计划", X: "11月到期收款计划", Y: "截至11月实际回款", Z: "应回未回款",
    AA: "数科本年剩余到期付款计划", AB: "到期付款计划-累计支付", AC: "1、未达付款条件",
    AD: "达到付款条件应付未付金额", AE: "无欠费&应付未付-可支付", AF: "欠费&项目已终验",
    AH: "项目累计收入",
  };
  const totIdx = {};
  {
    const hrow = (aoa[hIdx] || []).map(x => x == null ? "" : String(x).replace(/\n/g, "").replace(/\s/g, ""));
    for (const k of totalKeys) {
      let i = -1;
      const nm = TOT_NAMES[k];
      if (nm) { const needle = nm.replace(/\s/g, ""); i = hrow.findIndex(x => x.includes(needle)); }
      totIdx[k] = i >= 0 ? i : colIdx(k);
    }
  }
  const tot = {}; totalKeys.forEach(k => tot[k] = 0);
  const districts = {}, stages = {}, types = {};
  const rowsOut = [];
  let n = 0, nzero = 0, nneg = 0, decCount = 0;
  const dmCnt = {};
  for (let i = hIdx + 1; i < aoa.length; i++) {
    const r = aoa[i];
    if (!r || r.every(c => c === null || c === undefined)) continue;
    if ((r[0] === null || r[0] === undefined) && (r[2] === null || r[2] === undefined)) continue;
    if (cityFilter && (cm.d >= r.length || r[cm.d] == null || String(r[cm.d]).trim() !== "杭州")) continue;
    n++;
    for (const k of totalKeys) tot[k] += _num(r[totIdx[k]]);
    const bal = g(cm.bal, r);
    if (bal === 0) nzero++; else if (bal < 0) nneg++;
    let st = gs(cm.st, r, 40) || "未标注";
    if (st === "#N/A") st = "未标注";
    const dec = gs(cm.dec, r) === "是";
    if (dec) decCount++;
    const DM = window.__DISTRICT_FALLBACK;
    const rid = String(gs(cm.id, r, 60) || "").trim();
    const mvals = DM && DM[rid];
    let d;
    if (mvals) {
      const arr = Array.isArray(mvals) ? mvals : [mvals];
      const kcnt = dmCnt[rid] || 0; dmCnt[rid] = kcnt + 1;
      d = arr[kcnt] || arr[arr.length - 1];
    } else {
      d = gs(cm.d, r, 40) || "未知";
    }
    if (d === "#N/A") d = "未知";
    districts[d] = (districts[d] || 0) + bal;
    stages[st] = (stages[st] || 0) + 1;
    const t = gs(cm.t, r) || "其他";
    if (!types[t]) types[t] = { cnt: 0, bal: 0 };
    types[t].cnt++; types[t].bal += bal;
    rowsOut.push({
      id: gs(cm.id, r, 40), n: gs(cm.n, r, 90), d: d, t: t, st: st,
      endNov: round2(g(cm.endNov, r)),
      bal: round2(bal),
      accr: round2(g(cm.accr, r)),
      met: round2(g(cm.met, r)), can: round2(g(cm.can, r)),
      debt: round2(g(cm.debt, r)), plw: 0,
      dec: false, note: "", clear: 0,   /* AK-AN 手工四列与备注一律不从上传文件取（2026-12-15 四列手工层定版） */
      paid: g(cm.paid, r) > 0,
      rep: round2(g(cm.rep, r)),
    });
  }
  let plwFixed = 0;
  /* 拟付=用户人工维护数据（2026-12-15 定版规则）：与上传台账无关——上传文件的"预计本月付款金额"列一律忽略；
     拟付一律取自内置人工清单(window.__PLW_FALLBACK)，在页面上编辑拟付格是唯一改变途径（手动值永远优先） */
  { const FB = window.__PLW_FALLBACK, seen = new Set();
    for (const r of rowsOut) {
      r.plw = 0;
      if (seen.has(r.id)) continue;
      const v = FB && FB[r.id];
      if (v) { seen.add(r.id); r.dec = r.dec || !!v[0]; r.plw = normPlw(v[1]); }
    } }
  const plwSrc = "manual";
  let caliber = [];
  if (wb.Sheets["口径说明"]) {
    const ca = XLSX.utils.sheet_to_json(wb.Sheets["口径说明"], { header: 1, raw: true, defval: null });
    for (const row of ca) {
      const cells = row.map(c => _s(c, 300));
      if (cells.some(x => x)) caliber.push(cells);
    }
    caliber = caliber.slice(1);
  }
  const mt = new Date(mtimeMs || Date.now());
  const pad = x => String(x).padStart(2, "0");
  return {
    meta: {
      file: fileName || "",
      mtime: `${mt.getFullYear()}-${pad(mt.getMonth() + 1)}-${pad(mt.getDate())} ${pad(mt.getHours())}:${pad(mt.getMinutes())}`,
      generated: new Date().toLocaleString("zh-CN"),
      rows: n, caliber: caliber, plw_src: plwSrc, plw_fixed: plwFixed,
    },
    kpi: Object.fromEntries(totalKeys.map(k => [k, round2(tot[k])])),
    counts: { rows: n, zero: nzero, neg: nneg, dec: decCount },
    districts: Object.entries(districts).map(([name, bal]) => ({ name, bal: round2(bal) }))
      .sort((a, b) => b.bal - a.bal).slice(0, 20),
    stages: Object.entries(stages).map(([name, cnt]) => ({ name, cnt })).sort((a, b) => b.cnt - a.cnt),
    types: Object.fromEntries(Object.entries(types).map(([k, v]) => [k, { cnt: v.cnt, bal: round2(v.bal) }])),
    rows: rowsOut,
  };
}

let REP = null; // {项目编号: 已报账金额元}，来自 meta.report_map 或拖入报账清单
let REPCUT = ""; // 报账清单数据截止（文件名 8 位日期）
function applyRep() {
  if (!DATA || !REP) return;
  const T = window.__REP_TODAY || {};
  const seen = new Set(); const seenT = new Set();
  DATA.rows.forEach(r => {
    if (REP[r.id] != null && !seen.has(r.id)) { seen.add(r.id); r.rep = REP[r.id]; }
    else r.rep = 0;
    if (T[r.id] != null && !seenT.has(r.id)) { seenT.add(r.id); r.rtoday = T[r.id]; }
    else r.rtoday = 0;
  });
}
/* 旧版本快照无 rtoday 字段：仅回填当日列（rep 保持快照时点的冻结值，版本回退语义不变） */
function backfillToday() {
  if (!DATA || !DATA.rows) return;
  if (!DATA.rows.some(r => r.rtoday === undefined)) return;
  const T = window.__REP_TODAY || {}; const seen = new Set();
  DATA.rows.forEach(r => {
    if (T[r.id] != null && !seen.has(r.id)) { seen.add(r.id); r.rtoday = T[r.id]; }
    else r.rtoday = 0;
  });
}
/* 提交时间单元格 → yyyymmdd（兼容 Excel 日期序列、Date、文本） */
function repDay(v) {
  if (v == null || v === "") return "";
  if (typeof v === "number") {
    try { const p = XLSX.SSF.parse_date_code(v); if (p) return String(p.y).padStart(4, "0") + String(p.m).padStart(2, "0") + String(p.d).padStart(2, "0"); } catch (e) {}
    return "";
  }
  if (v instanceof Date) return String(v.getFullYear()).padStart(4, "0") + String(v.getMonth() + 1).padStart(2, "0") + String(v.getDate()).padStart(2, "0");
  const m = String(v).match(/(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})/);
  return m ? m[1] + m[2].padStart(2, "0") + m[3].padStart(2, "0") : "";
}
function parseRepWB(wb, cutoff) {
  for (const sn of wb.SheetNames) {
    const aoa = XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1, defval: "" });
    if (!aoa.length) continue;
    const hdr = aoa[0].map(String);
    const ai = hdr.indexOf("摘要"); let am = hdr.indexOf("支付金额"); if (am < 0) am = hdr.indexOf("报账金额");
    if (ai < 0 || am < 0 || hdr.indexOf("单据编号") < 0) continue;
    const ti = hdr.findIndex(h => h === "提交时间" || h === "报账日期");
    const map = {};
    let maxDay = "";
    for (let i = 1; i < aoa.length; i++) {
      const row = aoa[i];
      if (!row) continue;
      const m = String(row[ai] || "").match(/付\|([^|]+)\|/);
      if (!m) continue;
      const id = m[1].trim();
      map[id] = (map[id] || 0) + (+row[am] || 0);
      const day = ti >= 0 ? repDay(row[ti]) : "";
      if (day > maxDay) maxDay = day;
    }
    const cut = cutoff || maxDay || "";
    const tmap = {};
    if (cut) {
      for (let i = 1; i < aoa.length; i++) {
        const row = aoa[i];
        if (!row) continue;
        const m = String(row[ai] || "").match(/付\|([^|]+)\|/);
        if (!m) continue;
        if ((ti >= 0 ? repDay(row[ti]) : "") === cut) {
          const id = m[1].trim();
          tmap[id] = (tmap[id] || 0) + (+row[am] || 0);
        }
      }
    }
    return { m: map, today: tmap, cut: cut };
  }
  return null;
}
/* 欠费回款日报（日报2612XX）：识别 sheet 名前缀为「移动回款」或「数科回款」的工作表，取 G列项目编号 + U列本月实收 → {ICT编号:实收元}。
   日期取文件名（日报261217→2026-12-17 或 8位20261217）；sheet名日期后缀(1216)会每日变化，故按sheet名前缀+表头定位，不硬编码 */
function parseHkWB(wb, fileName) {
  const recv = {};
  let date = "";
  const fn = String(fileName || "");
  let m = fn.match(/(20\d{2})(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])/);
  if (m) date = m[1] + "-" + m[2] + "-" + m[3];
  else { m = fn.match(/日报(\d{2})(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])/); if (m) date = "20" + m[1] + "-" + m[2] + "-" + m[3]; }
  let n = 0;
  for (const sn of wb.SheetNames) {
    if (!/^移动回款/.test(sn) && !/^数科回款/.test(sn)) continue;
    const aoa = XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1, defval: "" });
    if (!aoa.length) continue;
    let hi = -1, iId = -1, iU = -1;
    for (let r = 0; r < Math.min(aoa.length, 6); r++) {
      const hdr = (aoa[r] || []).map(String);
      const a = hdr.indexOf("项目编号"), b = hdr.indexOf("本月实收");
      if (a >= 0 && b >= 0) { hi = r; iId = a; iU = b; break; }
    }
    if (hi < 0) continue;
    for (let i = hi + 1; i < aoa.length; i++) {
      const row = aoa[i]; if (!row) continue;
      const id = String(row[iId] || "").trim();
      if (!id) continue;
      const u = +row[iU] || 0;
      if (u <= 0) continue;   // 剔除反撤（U列负值）与零值，只统计正向回款
      recv[id] = Math.round(((recv[id] || 0) + u) * 100) / 100;
      n++;
    }
  }
  return n ? { recv, date } : null;
}
function toast(msg) {
  let t = $("#toastBox");
  if (!t) { t = document.createElement("div"); t.id = "toastBox"; t.className = "toast"; document.body.appendChild(t); }
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove("show"), 3500);
}
/* ---------- 省公司每日通报（2026-12-20）：独立固化数据链 ----------
   构建期内嵌（__INITIAL_DATA__.prov ← data/省公司每日通报.xlsx，经 app.parse_prov）
   + 页面上传 → localStorage 固化（ap-prov-v1）。通报一经上报即不变，与台账/报账/回款链完全解耦；
   列结构逐日漂移（14→15→16→18 列），渲染完全按当日自身表头驱动，不做跨日列对齐、不硬编码列位；
   「-」/空 → null（渲染为「—」）；合计行加粗置顶色带；地市列纵向 sticky、表头横向 sticky。 */
const PROV_LS = "ap-prov-v1";
const provState = { date: "" };
function provBaseDates() {
  const ini = window.__INITIAL_DATA__;
  if (ini && ini.prov && ini.prov.dates) return ini.prov.dates;
  if (DATA && DATA.prov && DATA.prov.dates) return DATA.prov.dates;   /* 服务端模式 */
  return {};
}
function provDates() {
  let ls = {};
  try { ls = (JSON.parse(localStorage.getItem(PROV_LS) || "{}").dates) || {}; } catch (e) {}
  return Object.assign({}, provBaseDates(), ls);   /* 同日：页面上传覆盖构建期内嵌 */
}
function provClean(v) {
  return v == null ? "" : String(v).replace(/\u00a0/g, " ").replace(/,/g, "").trim();
}
function provIsWorkbook(wb) {   /* 结构识别：有「M月D日」sheet 且其首行首列为「地市」（不看文件名，防误判/漏判） */
  for (const sn of wb.SheetNames) {
    if (!/^\s*\d{1,2}\s*月\s*\d{1,2}\s*日\s*$/.test(String(sn))) continue;
    const aoa = XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1, defval: "" });
    if (aoa.length && provClean(aoa[0] && aoa[0][0]) === "地市") return true;
  }
  return false;
}
function parseProvWB(wb, fileName, fileMs, zipStyles) {
  const out = {};
  for (const sn of wb.SheetNames) {
    const m = String(sn).match(/^\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日\s*$/);
    if (!m) continue;
    const aoa = XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1, raw: true, defval: null });
    if (!aoa.length) continue;
    let h0 = -1;
    for (let i = 0; i < Math.min(6, aoa.length); i++) {
      if (provClean(aoa[i] && aoa[i][0]) === "地市") { h0 = i; break; }
    }
    if (h0 < 0) continue;
    const nhr = Math.min(3, aoa.length - h0);
    const headers = [];
    for (let i = h0; i < h0 + nhr; i++) headers.push((aoa[i] || []).map(provClean));
    const rows = [];
    const dataIdx = [];
    for (let i = h0 + nhr; i < aoa.length; i++) {
      const r = aoa[i] || [];
      const lab = provClean(r[0]);
      if (!lab) continue;                       /* 尾部空行（12/18 sheet 末尾有 10 空行） */
      const cells = r.slice(1).map(c => {
        const s = provClean(c);
        if (s === "" || s === "-" || s === "—") return null;
        const v = Number(s);
        return Number.isFinite(v) ? v : s;
      });
      rows.push([lab].concat(cells));
      dataIdx.push(i);
    }
    if (!rows.length) continue;
    let ncol = 0;
    rows.forEach(r => { if (r.length > ncol) ncol = r.length; });
    headers.forEach(h => { if (h && h.length > ncol) ncol = h.length; });
    /* ---- 颜色/合并还原（页面上传通道）：zipStyles ← provZipRead；缺失 → 仅值，不影响固化 ---- */
    let hmerge = [], hstyle = {}, dstyle = {};
    const zs = zipStyles ? (zipStyles[sn] || zipStyles[String(sn).replace(/\s+/g, "")]) : null;
    if (zs) {
      (zs.merges || []).forEach(ref => {
        const g = provRef(ref);
        if (!g) return;
        if (g.r1 >= h0 + 1 && g.r2 <= h0 + nhr)
          hmerge.push([g.r1 - (h0 + 1), g.c1 - 1, g.r2 - g.r1 + 1, g.c2 - g.c1 + 1]);
      });
      hmerge.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      const st = zs.styles || {};
      for (const k in st) {
        const parts = k.split(",");
        const R = +parts[0], C = +parts[1];
        if (R >= h0 && R < h0 + nhr) hstyle[(R - h0) + "," + C] = st[k];
        else {
          const di = dataIdx.indexOf(R);
          if (di >= 0) dstyle[di + "," + C] = st[k];
        }
      }
    }
    const mo = +m[1], dy = +m[2];
    const d0 = new Date(fileMs || Date.now());
    const year = mo > d0.getMonth() + 2 ? d0.getFullYear() - 1 : d0.getFullYear();   /* 跨年兜底 */
    out[year + "-" + String(mo).padStart(2, "0") + "-" + String(dy).padStart(2, "0")] =
      { sheet: sn.replace(/\s+/g, ""), headers, rows, hmerge, hstyle, dstyle };
  }
  return Object.keys(out).length ? out : null;
}
function provSave(dates) {
  try {
    const cur = JSON.parse(localStorage.getItem(PROV_LS) || "{}");
    cur.dates = Object.assign({}, cur.dates || {}, dates);
    cur.ts = Date.now();
    localStorage.setItem(PROV_LS, JSON.stringify(cur));
    return Object.keys(cur.dates).length;
  } catch (e) { return Object.keys(dates).length; }
}
function syncChartTabs() {
  const box = $("#chartTabs");
  if (box) box.querySelectorAll("button").forEach(b => b.classList.toggle("on", b.dataset.t === view.chartTab));
}
const provEsc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
function provFmt(v) {
  if (v == null) return "—";
  if (typeof v !== "number") return provEsc(v);
  return Number.isInteger(v) ? v.toLocaleString("zh-CN")
    : v.toLocaleString("zh-CN", { maximumFractionDigits: 2 });
}
function provRef(ref) {
  const parts = String(ref).split(":");
  const p = s => {
    const m = /^([A-Z]+)(\d+)$/.exec(String(s).trim());
    if (!m) return null;
    let c = 0;
    for (const ch of m[1]) c = c * 26 + (ch.charCodeAt(0) - 64);
    return [+m[2], c];
  };
  const a = p(parts[0]);
  if (!a) return null;
  const b = parts[1] ? p(parts[1]) : a;
  if (!b) return null;
  return { r1: a[0], c1: a[1], r2: b[0], c2: b[1] };
}
/* 极简 xlsx 样式还原（社区版 SheetJS 不读单元格样式）：
   ZIP 中央目录 → DecompressionStream("deflate-raw") 解压 →
   styles.xml(fills/fonts/cellXfs) + workbook.xml/rels(sheet名→part) + sheetN.xml(c@r/@s、mergeCell@ref)。
   任一环节失败 → null（前端退回仅值渲染，不影响数据固化）。 */
async function provZipRead(u8) {
  try {
    if (typeof DecompressionStream === "undefined") return null;
    const td = new TextDecoder();
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    let e = u8.length - 22;
    for (; e >= Math.max(0, u8.length - 65557); e--) {
      if (dv.getUint32(e, true) === 0x06054b50) break;
    }
    if (e < 0 || dv.getUint32(e, true) !== 0x06054b50) return null;
    const nEnt = dv.getUint16(e + 10, true);
    let p = dv.getUint32(e + 16, true);
    const ents = {};
    for (let i = 0; i < nEnt; i++) {
      if (p + 46 > u8.length || dv.getUint32(p, true) !== 0x02014b50) break;
      const nlen = dv.getUint16(p + 28, true);
      ents[td.decode(u8.subarray(p + 46, p + 46 + nlen))] = {
        method: dv.getUint16(p + 10, true),
        csize: dv.getUint32(p + 20, true),
        lho: dv.getUint32(p + 42, true)
      };
      p += 46 + nlen + dv.getUint16(p + 30, true) + dv.getUint16(p + 32, true);
    }
    async function part(name) {
      const ent = ents[name];
      if (!ent) return null;
      const lp = ent.lho;
      if (dv.getUint32(lp, true) !== 0x04034b50) return null;
      const st = lp + 30 + dv.getUint16(lp + 26, true) + dv.getUint16(lp + 28, true);
      const comp = u8.subarray(st, st + ent.csize);
      if (ent.method === 0) return comp;
      const ds = new DecompressionStream("deflate-raw");
      const ab = await new Response(new Blob([comp]).stream().pipeThrough(ds)).arrayBuffer();
      return new Uint8Array(ab);
    }
    const parser = new DOMParser();
    const trio = await Promise.all([
      part("xl/styles.xml"), part("xl/workbook.xml"), part("xl/_rels/workbook.xml.rels")]);
    if (!trio[0] || !trio[1] || !trio[2]) return null;
    const sdoc = parser.parseFromString(td.decode(trio[0]), "application/xml");
    const wdoc = parser.parseFromString(td.decode(trio[1]), "application/xml");
    const rdoc = parser.parseFromString(td.decode(trio[2]), "application/xml");
    const fills = Array.from(sdoc.getElementsByTagName("fill")).map(f => {
      const fg = f.getElementsByTagName("fgColor")[0];
      const rgb = fg && fg.getAttribute("rgb");
      return rgb && rgb.length >= 7 && rgb.slice(-6).toUpperCase() !== "FFFFFF" ? "#" + rgb.slice(-6).toUpperCase() : null;
    });
    const fontsHost = sdoc.getElementsByTagName("fonts")[0];
    const fontEls = fontsHost ? Array.from(fontsHost.children) : [];
    const fonts = fontEls.map(f => {
      const c = f.getElementsByTagName("color")[0];
      const rgb = c && c.getAttribute("rgb");
      return rgb && rgb.length >= 7 && rgb.slice(-6).toUpperCase() !== "000000" ? "#" + rgb.slice(-6).toUpperCase() : null;
    });
    const bolds = fontEls.map(f => f.getElementsByTagName("b").length > 0);
    const xfHost = sdoc.getElementsByTagName("cellXfs")[0];
    const xfs = xfHost ? Array.from(xfHost.children).map(x => {
      const fid = x.getAttribute("fillId"), foid = x.getAttribute("fontId");
      return {
        fill: fid != null ? (fills[+fid] || null) : null,
        font: foid != null ? (fonts[+foid] || null) : null,
        bold: foid != null && bolds[+foid] ? 1 : 0
      };
    }) : [];
    const rels = {};
    Array.from(rdoc.getElementsByTagName("Relationship")).forEach(r => { rels[r.getAttribute("Id")] = r.getAttribute("Target"); });
    const sheetPart = {};
    const sheetsHost = wdoc.getElementsByTagName("sheets")[0];
    if (sheetsHost) Array.from(sheetsHost.children).forEach(s => {
      const rid = s.getAttribute("r:id") ||
        s.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id");
      const t = rid ? rels[rid] : null;
      if (t) sheetPart[s.getAttribute("name")] = t.charAt(0) === "/" ? t.slice(1) : "xl/" + t;
    });
    const out = {};
    for (const name of Object.keys(sheetPart)) {
      const xml = await part(sheetPart[name]);
      if (!xml) continue;
      const s2 = parser.parseFromString(td.decode(xml), "application/xml");
      const styles = {};
      Array.from(s2.getElementsByTagName("c")).forEach(c => {
        const ref = c.getAttribute("r"), si = c.getAttribute("s");
        if (!ref || si == null) return;
        const mm = /^([A-Z]+)(\d+)$/.exec(ref);
        if (!mm) return;
        let col = 0;
        for (const ch of mm[1]) col = col * 26 + (ch.charCodeAt(0) - 64);
        const xf = xfs[+si];
        if (!xf) return;
        if (!xf.fill && !xf.font && !xf.bold) return;
        styles[(+mm[2] - 1) + "," + (col - 1)] = [xf.fill, xf.font, xf.bold];
      });
      const merges = Array.from(s2.getElementsByTagName("mergeCell")).map(mc => mc.getAttribute("ref"));
      out[name] = { styles, merges };
    }
    return Object.keys(out).length ? out : null;
  } catch (err) { return null; }
}
/* 深色模式通报色适配（2026-12-20 第39轮用户反馈：源浅色粉彩叠深底刺眼、热力红绿块过亮如警示灯）：
   深色下源色 → 同色相半透明暗调（色相/语义色阶不变、明度自动适配深卡片底），深字 → 暖白/语义浅色；
   浅色主题保持源色不变（用户已确认接近完美）。主题切换 applyTheme(rerender) → renderProv 重建 → 自动重着色。 */
function provHexRGB(hex) {
  let h = String(hex == null ? "" : hex).trim().replace(/^#/, "").toUpperCase();
  if (h.length === 8) h = h.slice(2);                              /* ARGB→RGB 容错 */
  else if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  if (!/^[0-9A-F]{6}$/.test(h)) return null;
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const PROV_DARK_ALPHA = { /* 已知色板：表头色带淡(0.17-0.19)、语义红绿(0.26-0.28)、热力梯度(0.24-0.42，越深越严重) */
  DCE6F2: 0.17, FFF3CA: 0.17, E3F2D9: 0.17, FCE4D3: 0.19,
  FFC7CE: 0.28, C6EFCE: 0.26, F8696B: 0.42, "63BE7B": 0.38,
  FFEB84: 0.28, FFDD82: 0.27, F9E983: 0.26, D5DF81: 0.24, E8E482: 0.26, C8DB80: 0.24,
  FAEA84: 0.26, DCEF7E: 0.24, FEEE83: 0.25, F2E783: 0.25, FB9C75: 0.32, FDB67A: 0.30
};
const PROV_DARK_FG = { "9C0006": "#ff9ba2", "006100": "#8de49b" };
function provDarkStyle(st) {
  const bg = st[0] || null, fg = st[1] || null;
  let s = "";
  if (bg) {
    const rgb = provHexRGB(bg);
    if (rgb) {
      let a = PROV_DARK_ALPHA[bg.replace(/^#/, "").toUpperCase()];
      if (a === undefined) {                                       /* 未知色（未来新格式）：按明度推透明度 */
        const l = (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255;
        a = l > 0.8 ? 0.17 : l > 0.55 ? 0.26 : 0.36;
      }
      s += "background:rgba(" + rgb[0] + "," + rgb[1] + "," + rgb[2] + "," + a + ");";
    } else s += "background:" + bg + ";";
  }
  if (fg) {
    const k = String(fg).replace(/^#/, "").toUpperCase();
    if (PROV_DARK_FG[k]) s += "color:" + PROV_DARK_FG[k] + ";";
    else {
      const rgb = provHexRGB(fg);
      s += "color:" + (rgb ? "rgb(" + Math.min(255, rgb[0] + 60) + "," + Math.min(255, rgb[1] + 60) + "," + Math.min(255, rgb[2] + 60) + ")" : "#eae6dd") + ";";
    }
  } else if (bg) s += "color:#eae6dd";                             /* 源黑字落暗调底 → 暖白 */
  return s;
}
function provStyleAttr(st) {
  if (!st) return "";
  const bg = st[0] || null, fg = st[1] || null, b = st[2];
  let s = "";
  if (document.documentElement.dataset.theme === "dark") {
    s = provDarkStyle(st);
  } else {
    if (bg) s += "background:" + bg + ";";
    const c = fg || (bg ? "#20242b" : "");   /* 浅底+源默认黑字 → 深字 */
    if (c) s += "color:" + c + ";";
  }
  if (b) s += "font-weight:700;";
  return s ? ' style="' + s + '"' : "";
}
function renderProv() {
  $("#cDistrict").classList.add("hidden");
  $("#cTop").classList.add("hidden");
  const box = $("#cProv");
  box.classList.remove("hidden");
  const sel = $("#provSel"), lab = $("#provLab");
  const dates = provDates();
  const keys = Object.keys(dates).sort();
  $("#chartTitle").textContent = "省公司每日通报";
  $("#chartHint").textContent = "";
  if (!keys.length) {
    box.innerHTML = '<div class="provEmpty">暂无通报数据 · 点右上「载入新数据」上传省公司每日通报</div>';
    if (sel) { sel.classList.add("hidden"); sel.innerHTML = ""; }
    if (lab) lab.classList.add("hidden");
    return;
  }
  if (!provState.date || !dates[provState.date]) provState.date = keys[keys.length - 1];
  const d = dates[provState.date];
  const sname = d.sheet || provState.date;
  $("#chartTitle").textContent = `省公司每日通报（${sname}）`;
  const hdr = d.headers || [];
  const nhr = hdr.length || 1;
  let ncol = 0;
  d.rows.forEach(r => { if (r.length > ncol) ncol = r.length; });
  hdr.forEach(r => { if (r && r.length > ncol) ncol = r.length; });
  const hmerge = d.hmerge || [], hstyle = d.hstyle || {}, dstyle = d.dstyle || {};
  const covered = {}, tl = {};
  hmerge.forEach(m => {
    tl[m[0] + "," + m[1]] = m;
    for (let i = 0; i < m[2]; i++) for (let j = 0; j < m[3]; j++) if (i || j) covered[(m[0] + i) + "," + (m[1] + j)] = 1;
  });
  let thead = "";
  for (let r = 0; r < nhr; r++) {
    thead += "<tr>";
    let c = 0;
    const row = hdr[r] || [];
    while (c < ncol) {
      if (covered[r + "," + c]) { c++; continue; }
      const t = tl[r + "," + c];
      const attr = (t ? ` rowspan="${t[2]}" colspan="${t[3]}"` : "") + (c === 0 ? ' class="pvCity"' : "");
      thead += `<th${attr}${provStyleAttr(hstyle[r + "," + c])}>${provEsc(provClean(row[c]))}</th>`;
      c += t ? t[3] : 1;
    }
    thead += "</tr>";
  }
  if (sel) {
    sel.innerHTML = keys.map(k => `<option value="${k}"${k === provState.date ? " selected" : ""}>${provEsc(dates[k].sheet || k)}</option>`).join("");
    sel.value = provState.date;
    sel.classList.remove("hidden");
    if (!sel.__bound) { sel.__bound = true; sel.addEventListener("change", e => { provState.date = e.target.value; renderProv(); }); }
  }
  if (lab) lab.classList.remove("hidden");
  const html = `<div class="provscroll"><table class="provtable"><thead>${thead}</thead><tbody>` +
    d.rows.map((r, ri) => {
      const total = r[0] === "合计";
      const cells = r.slice(1, ncol);
      while (cells.length < ncol - 1) cells.push(null);
      return `<tr${total ? ' class="pvTotal"' : ""}><th class="pvCity"${provStyleAttr(dstyle[ri + ",0"])}>${provEsc(r[0])}</th>` +
        cells.map((v, ci) => `<td${provStyleAttr(dstyle[ri + "," + (ci + 1)])}>${provFmt(v)}</td>`).join("") + "</tr>";
    }).join("") + "</tbody></table></div>";
  box.innerHTML = html;
}
window.__TEST_PROV = async function (u8, name, ms) {   /* 探针入口：与 handleFile 的 prov 分支同路径（含样式还原） */
  const wb = XLSX.read(u8, { type: "array", cellDates: false });
  if (!provIsWorkbook(wb)) return null;
  let zs = null;
  try { zs = await provZipRead(u8); } catch (e) { zs = null; }
  const dates = parseProvWB(wb, name || "prov.xlsx", ms || Date.now(), zs);
  if (!dates) return null;
  const n = provSave(dates);
  provState.date = Object.keys(dates).sort().pop() || provState.date;
  view.chartTab = "prov";
  try { localStorage.setItem("ap-chart-tab", "prov"); } catch (e) {}
  renderAll();
  return { days: Object.keys(dates).length, total: n, latest: provState.date,
           styled: Object.values(dates).some(x => (x.dstyle && Object.keys(x.dstyle).length) || (x.hmerge && x.hmerge.length)) };
};
/* ---------- 数据包（JSON）一键还原（2026-12-22） ----------
   演示版/离线版可「上传数据包」完全恢复真实数据（等价于全部构建期内嵌数据之和）。
   文件结构：{type:"ap-cockpit-datapack", version, generated, cutoff, data:compute()输出,
              manual4, cls_list, cls_manual, hk_plan, hk_bridge, hk_recv, hk_date, hk_nov_extra, id_alias}
   语义：会话级还原——刷新回到出厂基线（与「载入新数据」xlsx 上传行为一致）；
         页面编辑层（ap-notes/ap-cls-manual/ap-manual 等 localStorage）永远保留且优先于数据包；
         不写任何 localStorage（避免刷新后出现「真实回款+出厂台账」的混合态）。
   数据包由 demo/make_datapack.py 生成（维护端），永不入库。 */
function applyDataPack(txt, fname) {
  let p;
  try { p = JSON.parse(txt); } catch (e) { toast("数据包解析失败：不是有效 JSON"); return false; }
  if (!p || p.type !== "ap-cockpit-datapack") { toast((fname ? "「" + fname + "」不" : "该文件不") + "是驾驶舱数据包（.json）"); return false; }
  const d = p.data;
  if (!d || !Array.isArray(d.rows) || !d.rows.length) { toast("数据包缺少主清单数据（data.rows）"); return false; }
  DATA = d;                                                               /* 主清单+KPI+通报（整体替换） */
  const meta = d.meta || {};
  if (meta.district_map) window.__DISTRICT_FALLBACK = meta.district_map;
  if (meta.pm_map) window.__PM_FALLBACK = meta.pm_map;
  if (meta.name_fill) window.__NAME_FALLBACK = meta.name_fill;
  if (meta.note_map) window.__NOTE_FALLBACK = meta.note_map;
  if (meta.plw_map) window.__PLW_FALLBACK = meta.plw_map;
  REP = meta.report_map || null;                                          /* 报账清单+当日提交 */
  REPCUT = (meta.report || {}).cutoff || "";
  window.__REP_TODAY = (meta.report || {}).today_map || {};
  try { const rp = JSON.parse(localStorage.getItem("ap-rep") || "null"); if (rp && rp.m) { REP = rp.m; REPCUT = rp.cut || ""; if (rp.t && Object.keys(rp.t).length) window.__REP_TODAY = rp.t; } } catch (e) {}
  if (p.id_alias && Object.keys(p.id_alias).length) window.__ID_ALIAS__ = p.id_alias;
  if (p.manual4 && Object.keys(p.manual4).length) { window.__MANUAL4 = p.manual4; seedManual4(); }
  if (Array.isArray(p.cls_list) && p.cls_list.length) { window.__CLS_LIST = p.cls_list; CLS = p.cls_list; }
  if (p.cls_manual && Object.keys(p.cls_manual).length) { window.__CLS_MANUAL = p.cls_manual; CLSM_BASE = p.cls_manual; }
  if (p.hk_plan) window.__HK_PLAN = p.hk_plan;
  if (p.hk_bridge) window.__HK_BRIDGE = p.hk_bridge;
  if (p.hk_recv && Object.keys(p.hk_recv).length) window.__HK_RECV = p.hk_recv;
  if (p.hk_date) window.__HK_DATE = p.hk_date;
  if (p.hk_nov_extra && Object.keys(p.hk_nov_extra).length) window.__HK_NOV_EXTRA = p.hk_nov_extra;
  window.__AP_HAS_HK = true;
  /* 省公司每日通报：provDates()=构建期内嵌 ∪ localStorage(ap-prov-v1)；演示版出厂 prov.dates={}
     （truthy）会短路 DATA 路径，故包内 prov 必须固化进 ap-prov-v1 才生效——与通报 xlsx「上传即固化」
     语义一致（刷新后仍在，通报模块与台账解耦，不产生混合态）。 */
  const _pv = (d.prov && d.prov.dates) || null;
  if (_pv && Object.keys(_pv).length) provSave(_pv);
  applyRep();                                                             /* 装载链与 offlineBoot 一致 */
  applyMasterFill();
  applyExtra();
  saveExtra();
  purgeNotes();
  applyNotes();                                                           /* 内含 applyManual4 */
  applyMasterFill();
  initDistOptions();
  state.shown = 80;
  renderAll();                                                            /* 内含 renderCurrent：cls 视图同步刷新 */
  const cut = p.cutoff || meta.cutoff || "";
  toast("数据包已应用：" + d.rows.length + " 个项目" + (cut ? " · 截至 " + cut : "") +
        (Array.isArray(p.cls_list) ? " · 分类清单 " + p.cls_list.length + " 项" : "") +
        (p.hk_recv ? " · 12月实收 " + Object.keys(p.hk_recv).length + " 项" : ""));
  return true;
}

async function handleFile(file) {
  try {
    const buf = await file.arrayBuffer();
    if (/\.json$/i.test(String(file.name || ""))) {                       /* 数据包：一键还原全部真实数据 */
      applyDataPack(new TextDecoder("utf-8").decode(buf), file.name);
      return;
    }
    const wb = XLSX.read(new Uint8Array(buf), { type: "array", cellDates: false });
    const dm = String(file.name || "").match(/\d{8}/g);
    const rep = parseRepWB(wb, dm ? dm[dm.length - 1] : "");
    if (rep && rep.m) {
      REP = rep.m; REPCUT = rep.cut || "";
      window.__REP_TODAY = rep.today || {};
      try { localStorage.setItem("ap-rep", JSON.stringify({ m: REP, cut: REPCUT, t: window.__REP_TODAY, ts: Date.now() })); } catch (e) {}
      if (DATA) { applyRep(); initDistOptions(); renderAll(); scheduleSave(); }
      const tn = Object.keys(window.__REP_TODAY).length;
      toast(`已合并报账清单：${Object.keys(REP).length} 个项目有报账记录；${REPCUT ? REPCUT.slice(4, 6) + "-" + REPCUT.slice(6, 8) : ""} 当日提交 ${tn} 项`);
      return;
    }
    /* 欠费回款日报（日报2612XX）：仅合并12月实收，不替换台账 */
    const hk = parseHkWB(wb, file.name);
    if (hk && hk.recv) {
      window.__HK_RECV = hk.recv;
      if (hk.date) window.__HK_DATE = hk.date;
      try { localStorage.setItem("ap-hk", JSON.stringify({ recv: hk.recv, date: window.__HK_DATE || "", ts: Date.now() })); } catch (e) {}
      if (DATA) renderAll();
      toast(`已合并欠费回款日报（${hk.date || "本期"}）：${Object.keys(hk.recv).length} 个项目有12月实收记录`);
      return;
    }
    /* 省公司每日通报：独立固化数据（不触碰台账/报账/回款链）；上传后自动固化并切到通报视图 */
    if (provIsWorkbook(wb)) {
      let _zs = null;
      try { _zs = await provZipRead(new Uint8Array(buf)); } catch (e) { _zs = null; }
      const _pd = parseProvWB(wb, file.name, file.lastModified || Date.now(), _zs);
      if (_pd) {
        const nAll = provSave(_pd);
        provState.date = Object.keys(_pd).sort().pop() || provState.date;
        view.chartTab = "prov";
        try { localStorage.setItem("ap-chart-tab", "prov"); } catch (e) {}
        renderAll();
        const _lat = _pd[provState.date] ? _pd[provState.date].sheet : provState.date;
        const _st = Object.values(_pd).some(x => (x.dstyle && Object.keys(x.dstyle).length) || (x.hmerge && x.hmerge.length));
        toast(`省公司每日通报已固化：本次 ${Object.keys(_pd).length} 天，累计 ${nAll} 天可查（最新 ${_lat}）${_st ? " · 配色已还原" : ""}`);
        return;
      }
    }
    DATA = computeFromWB(wb, file.name, file.lastModified || Date.now());
    RAW = new Uint8Array(buf);
    applyRep();
    applyExtra();
    saveExtra();
    purgeNotes();
    applyNotes();
    applyMasterFill();
    initDistOptions();
    /* swarm 开场期预渲染 80 行（行数史：160→800→240→160→120→80——800 实测卡顿、240/160/120 用户仍感偏长；
       卡顿根治另有两处见 glue.js：rowWritePos 行列表缓存 + diag 抽样）：
       杜绝写入期懒加载触发 renderTable() 全量 innerHTML 重建（卡顿 + 表头与首行重合的根因）；常规版同 80 行 */
    state.shown = 80;
    renderAll();
    scheduleSave();
  } catch (e) {
    alert("解析失败：" + (e && e.message ? e.message : e) +
          "\n请确认是原版结构的 xlsx（含「每个项目一行应付账款数据」工作表），或「支付报账单清单」");
  }
}
window.__TEST_FEED = function (u8, name) {
  const wb = XLSX.read(u8, { type: "array", cellDates: false });
  DATA = computeFromWB(wb, name || "feed.xlsx", Date.now());
  applyRep();
  applyExtra();
  saveExtra();
  purgeNotes();
  applyNotes();
  applyMasterFill();
  initDistOptions();
  renderAll();
  return DATA.kpi.J;
};

let dragDepth = 0;
function bindDrop() {
  const dz = $("#dropHint");
  window.addEventListener("dragover", e => e.preventDefault());
  window.addEventListener("dragenter", e => { e.preventDefault(); dragDepth++; if (dz) dz.classList.remove("hidden"); });
  window.addEventListener("dragleave", () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth && dz) dz.classList.add("hidden"); });
  window.addEventListener("drop", e => {
    e.preventDefault(); dragDepth = 0; if (dz) dz.classList.add("hidden");
    const fs = e.dataTransfer && e.dataTransfer.files;
    if (fs && fs.length) (async () => { for (const f of Array.from(fs)) await handleFile(f); })();
  });
  const inp = $("#filePick");
  if (inp) inp.addEventListener("change", async e => {
    const fs = Array.from(e.target.files || []);
    e.target.value = "";
    for (const f of fs) await handleFile(f);
  });
}

function offlineBoot() {
  $("#reloadBtn").textContent = "载入新数据";
  const lo = document.querySelector(".logout");
  if (lo) lo.style.display = "none";
  DATA = window.__INITIAL_DATA__;
  window.__BASE_SNAP = { rows: DATA.rows.map(r => Object.assign({}, r)),
    repcut: ((DATA.meta && DATA.meta.report) || {}).cutoff || "" };   // 出厂基线快照（applyRep 污染之前）
  REP = (DATA.meta && DATA.meta.report_map) || null;
  REPCUT = (DATA.meta && DATA.meta.report && DATA.meta.report.cutoff) || "";
  window.__REP_TODAY = (DATA.meta && DATA.meta.report && DATA.meta.report.today_map) || {};
  try { const rp = JSON.parse(localStorage.getItem("ap-rep") || "null"); if (rp && rp.m) { REP = rp.m; REPCUT = rp.cut || ""; if (rp.t && Object.keys(rp.t).length) window.__REP_TODAY = rp.t; } } catch (e) {}
  try { const hk = JSON.parse(localStorage.getItem("ap-hk") || "null"); if (hk && hk.recv) { window.__HK_RECV = hk.recv; if (hk.date) window.__HK_DATE = hk.date; } } catch (e) {}
  if (DATA.meta && DATA.meta.plw_map) window.__PLW_FALLBACK = DATA.meta.plw_map;
  if (DATA.meta && DATA.meta.note_map) window.__NOTE_FALLBACK = DATA.meta.note_map;
  seedManual4();   /* 基准四列（AK/AL/AM/AN）为唯一手工权威，压过一切旧内置沿用源 */
  if (DATA.meta && DATA.meta.district_map) window.__DISTRICT_FALLBACK = DATA.meta.district_map;
  if (DATA.meta && DATA.meta.name_fill) window.__NAME_FALLBACK = DATA.meta.name_fill;
  if (DATA.meta && DATA.meta.pm_map) window.__PM_FALLBACK = DATA.meta.pm_map;
  applyRep();
  applyMasterFill();
  applyExtra();
  saveExtra();
  purgeNotes();
  applyNotes();
  applyMasterFill();
  initDistOptions();
  initClsTabs();
  renderAll();
  bindDrop();
  window.__EMBED_REPCUT = REPCUT || "";
  initVersions();
}

/* ---------- 深/浅色模式 ---------- */
function applyTheme(t, rerender) {
  document.documentElement.dataset.theme = t;
  try { var _b = getComputedStyle(document.documentElement).getPropertyValue("--bg0").trim(); if (_b) document.documentElement.style.backgroundColor = _b; } catch (e) {}
  TH = THEMES[t];
  try { if (!window.__AP_FORCE_LIGHT) localStorage.setItem("ap-theme", t); } catch (e) {}
  $("#themeBtn").textContent = t === "dark" ? "浅色版" : "深色版";
  if (rerender && DATA) { Object.keys(charts).forEach(k => { charts[k].dispose(); delete charts[k]; }); renderAll(); }
}

/* ---------- 三视角 ---------- */
function fillDistSel(sel, allLabel) {
  const cur = sel.value;
  sel.innerHTML = `<option value="">${allLabel}</option>` +
    DATA.districts.map(d => `<option value="${esc(d.name)}">${esc(dname(d.name))}</option>`).join("");
  if (cur && (cur === "" || DATA.districts.some(d => d.name === cur))) sel.value = cur;
}
function initDistOptions() {
  fillDistSel($("#fDist"), "全杭州");
  fillDistSel($("#fDist2"), "全部区县");
  if (!DATA.districts.some(d => d.name === view.dist)) view.dist = "";
}

function viewRows() {
  return DATA.rows.filter(r => inScope(r) && (!view.dist || r.d === view.dist));
}

function renderAll() {
  { const _ps = $("#provSel"), _pl = $("#provLab");
    if (_ps) _ps.classList.toggle("hidden", view.chartTab !== "prov");
    if (_pl) _pl.classList.toggle("hidden", view.chartTab !== "prov"); }
  const rows = viewRows(), n = rows.length;
  const J = sum(rows, r => r.bal), AC = sum(rows, r => r.can),
        AL = sum(rows, r => r.plw), rep = sum(rows, r => r.rep);
  const dec = rows.filter(r => r.dec || r.plw > 0).length;
  const where = view.dist ? dname(view.dist) : "全杭州";

  $("#dataTime").textContent = fmtCutoff();

  const EN = sum(rows, r => r.endNov), MET = sum(rows, r => r.met);
  const plwNote = " · 拟付为人工维护数据（不随上传变化）";
  const cards = [
    ["gold k-count", "项目数量", String(n), "个", `${SCOPES[view.scope]} · ${where}`],
    ["blue k-base", "11月底挂账余额", wan10k(EN), "万元", `较当前已压降 ${wan10k(EN - J)} 万元`],
    ["gold k-now", "当前应付挂账余额", wan10k(J), "万元", `其中未达付款条件 ${wan10k(J - MET)} 万元`],
    ["cyan k-pay", "可支付 · 无欠费", wan10k(AC), "万元", "达付款条件且整体欠费为零"],
    ["gold k-plan", "本月拟付款", wan10k(AL * 1e4), "万元", `拟付项目 ${dec} 个${plwNote}`],
    ["good k-done", "已提交报账", wan10k(rep), "万元", `口径：支付金额${REPCUT ? " · 截至" + REPCUT.slice(0, 4) + "-" + REPCUT.slice(4, 6) + "-" + REPCUT.slice(6, 8) : ""}`],
  ];
  $("#kpiStrip").innerHTML = cards.map(([cls, lab, val, unit, sub]) =>
    `<div class="kpi ${cls}"><div class="lab">${lab}</div>
     <div class="val">${val}<small>${unit}</small></div><div class="sub2">${sub}</div></div>`).join("");

  $("#segScope").querySelectorAll("button").forEach(b => b.classList.toggle("on", b.dataset.s === view.scope));
  $("#fDist").value = view.dist;
  $("#fDist2").value = view.dist;
  $("#backCity").classList.toggle("hidden", !view.dist);

  syncChartTabs();
  if (view.chartTab === "prov") renderProv(); else renderMainChart(rows);
  syncToggles();
  renderCurrent();
}

/* 截断轴：最大值 ≥2.5×次大值时启用，轴截断于 次大值×1.3 的整刻度 */
function breakAxis(valsDesc) {
  if (!valsDesc || valsDesc.length < 2) return null;
  const mx = valsDesc[0], s2 = valsDesc[1];
  if (!(mx > 0) || !(s2 > 0) || mx < 2.5 * s2) return null;
  const step = mx < 5000 ? 500 : mx < 20000 ? 1000 : 5000;
  const amax = Math.ceil(s2 * 1.3 / step) * step;
  return amax > 0 && amax < mx ? amax : null;
}
/* 截断标记：在超长条端点画"折断"折线，整体内移确保落在柱体内（避免半截融入背景），跨柱高、加粗 */
function breakSeries(list, trueVals, amax) {
  if (!amax) return null;
  return { name: "break", type: "custom", z: 6, silent: true,
    data: list.map((_, i) => [amax, i]).filter((_, i) => trueVals[i] > amax),
    renderItem: (params, api) => {
      const pt = api.coord([api.value(0), api.value(1)]);
      const cx = pt[0] - 8, cy = pt[1];
      const pts = [[cx - 5, cy - 6], [cx + 3, cy - 1], [cx - 3, cy + 1], [cx + 5, cy + 6]];
      return { type: "polyline", shape: { points: pts },
        style: { stroke: TH.ttBg, lineWidth: 3, fill: "none" } };
    } };
}
function renderMainChart(rows) {
  { const _cp = $("#cProv"); if (_cp) _cp.classList.add("hidden"); }
  if (!view.dist) {
    const byD = {}, byR = {};
    rows.forEach(r => { byD[r.d] = (byD[r.d] || 0) + r.bal; byR[r.d] = (byR[r.d] || 0) + r.rep; });
    const ds = Object.entries(byD).map(([name, bal]) => ({ name, bal, rep: byR[name] || 0 }))
      .sort((a, b) => b.bal - a.bal);
    $("#cTop").classList.add("hidden");
    $("#cDistrict").classList.remove("hidden");
    $("#chartTitle").textContent = `区县挂账对比（${SCOPES[view.scope]}）`;
    $("#chartHint").innerHTML = '单位：万元 · <span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:' +
      TH.repBar + ';vertical-align:-1px"></span> 内芯段=已报账金额 · 点击柱体可下钻到该区县';
    const list = ds.slice().reverse();
    const trueVals = list.map(d => Math.round(d.bal / 1e4));
    const amax = breakAxis([...trueVals].sort((a, b) => b - a));
    const cap = v => (amax ? Math.min(v, amax) : v);
    if (amax) $("#chartHint").innerHTML += ' · <b>坐标轴已截断</b>（截断条以端点数值为准）';
    const c = chart("cDistrict");
    c.clear(); c.resize();
    c.setOption({
      textStyle: { color: TH.txt }, grid: { left: 90, right: 90, top: 12, bottom: 30 },
      tooltip: Object.assign({ trigger: "axis", axisPointer: { type: "shadow" }, confine: true,
        formatter: ps => {
          const p1 = ps.find(x => x.seriesName === "挂账余额");
          const p2 = ps.find(x => x.seriesName === "已报账");
          const i = p1 ? p1.dataIndex : 0;
          const b = list[i] ? list[i].bal : 0, rp = p2 ? p2.value * 1e4 : 0;
          const pct = b > 0 ? Math.min(100, rp / b * 100).toFixed(1) : "0.0";
          return `${ps[0].name}<br/>挂账余额 ${wfmt(b)} 万元` +
                 `<br/>已报账 ${wfmt(rp)} 万元（${pct}%）`;
        } }, ttBase()),
      xAxis: { type: "value", ...axT(), ...(amax ? { max: amax } : {}), axisLabel: { color: TH.mut, formatter: v => wfmt(v) } },
      yAxis: { type: "category", data: list.map(d => dname(d.name)), ...axT(),
               axisLabel: { color: TH.txt, fontSize: 12 } },
      series: [
        { name: "挂账余额", type: "bar", barWidth: 15, data: trueVals.map(cap),
          itemStyle: { color: goldBarH(), borderRadius: [0, 7, 7, 0] },
          label: { show: true, position: "right", color: TH.lab, fontSize: 11,
                   formatter: p => wfmt(trueVals[p.dataIndex]) } },
        { name: "已报账", type: "bar", barWidth: 13, barGap: "-100%", z: 3,
          data: list.map(d => { const v = Math.round(Math.min(d.rep, d.bal) / 1e4);
            return { value: cap(v), itemStyle: { color: TH.repBar, borderRadius: d.rep >= d.bal ? 7 : [7, 0, 0, 7] } }; }) },
        breakSeries(list, trueVals, amax)
      ].filter(Boolean)
    });
    c.off("click");
    c.on("click", p => {
      const d = list[p.dataIndex];
      if (d) { view.dist = d.name; state.shown = 80; renderAll(); }
    });
  } else {
    const top = [...rows].sort((a, b) => b.bal - a.bal).slice(0, 10).reverse();
    const trueV = top.map(r => +(r.bal / 1e4).toFixed(1));
    const amax = breakAxis([...trueV].sort((a, b) => b - a));
    const cap = v => (amax ? Math.min(v, amax) : v);
    $("#cDistrict").classList.add("hidden");
    $("#cTop").classList.remove("hidden");
    $("#chartTitle").textContent = `${dname(view.dist)} · 挂账 TOP10 项目`;
    $("#chartHint").textContent = `（${SCOPES[view.scope]}）单位：万元` + (amax ? " · 坐标轴已截断（截断条以端点数值为准）" : "");
    const c = chart("cTop");
    c.clear(); c.resize();
    c.setOption({
      textStyle: { color: TH.txt }, grid: { left: 252, right: 95, top: 12, bottom: 30 },
      tooltip: Object.assign({ trigger: "item", axisPointer: { type: "shadow" },
        formatter: p => { const r = top[p.dataIndex]; const rp = Math.min(r.rep || 0, r.bal);
          const pct = r.bal > 0 ? (rp / r.bal * 100).toFixed(1) : "0.0";
          return `${r.n}<br/>当前应付挂账余额 ${p.value.toLocaleString("zh-CN", { maximumFractionDigits: 1 })} 万元` +
                 (rp > 0 ? `<br/>已报账 ${(rp / 1e4).toFixed(2)} 万元（${pct}%）` : ""); },
        confine: true }, ttBase()),
      xAxis: { type: "value", ...axT(), ...(amax ? { max: amax } : {}), axisLabel: { color: TH.mut, formatter: v => wfmt(v) } },
      yAxis: { type: "category", data: top.map(r => r.n || r.id), ...axT(),
               axisLabel: { color: TH.txt, fontSize: 11, width: 235, overflow: "truncate" } },
      series: [{ type: "bar", barWidth: 14, data: trueV.map(cap),
        itemStyle: { color: goldBarH(), borderRadius: [0, 7, 7, 0] },
        label: { show: true, position: "right", color: TH.lab, fontSize: 11,
                 formatter: p => trueV[p.dataIndex].toLocaleString("zh-CN", { maximumFractionDigits: 1 }) } },
        { name: "已报账", type: "bar", barWidth: 12, barGap: "-100%", z: 3,
          data: top.map(r => { const v = +(Math.min(r.rep || 0, r.bal) / 1e4).toFixed(1);
            return { value: cap(v), itemStyle: { color: TH.repBar, borderRadius: (r.rep || 0) >= r.bal ? 7 : [7, 0, 0, 7] } }; }) },
        breakSeries(top, trueV, amax)
      ].filter(Boolean)
    });
  }
}

/* ---------- 明细清单（滚动加载 + 万元/元切换） ---------- */
const CHUNK = 80;
function filtered() {
  const q = $("#q").value.trim().toLowerCase();
  let rows = viewRows().filter(r =>
    (!q || r.id.toLowerCase().includes(q) || r.n.toLowerCase().includes(q) || (r.pm && r.pm.toLowerCase().includes(q))) &&
    (state.tagDec === 0 || (state.tagDec === 1 ? r.dec : !r.dec)) &&
    (state.tagPaid === 0 || (state.tagPaid === 1 ? r.rep > 0 : !(r.rep > 0))) &&
    (!state.starOnly || STARS.has(r.id)));
  const k = state.sortK, dir = state.desc ? -1 : 1;
  rows.sort((a, b) => ((a[k] || 0) - (b[k] || 0)) * dir || a.n.localeCompare(b.n, "zh-CN"));
  return rows;
}

function cellNum(v) {
  if (v === 0 || v === null || v === undefined || Number.isNaN(+v)) return "—";
  if (state.unit === "wan") return (v / 1e4).toLocaleString("zh-CN", { maximumFractionDigits: 1 });
  return v.toLocaleString("zh-CN", { maximumFractionDigits: 2 });
}

function renderTable() {
  const rows = filtered();
  if (state.shown > rows.length) state.shown = Math.max(CHUNK, rows.length);
  const seg = rows.slice(0, state.shown);
  const u = state.unit === "wan" ? "(万)" : "(元)";
  const colSum = (rows, k) => (k === "plw" || k === "clear") ? sum(rows, r => (r[k] || 0) * 1e4) : sum(rows, r => r[k] || 0);
  const th = (k, label) => {
    const on = state.sumCols.includes(k);
    return `<th class="sortable num ${state.sortK === k ? "sorted" + (state.desc ? "" : " asc") : ""}" data-k="${k}">` +
      `${label}${u}<button class="thsum${on ? " on" : ""}" data-sk="${k}" type="button" title="点击显示/隐藏本列合计">Σ</button>` +
      (on ? `<div class="sumval">Σ ${cellNum(colSum(rows, k))}</div>` : "") + `</th>`;
  };
  const cols = `<colgroup><col style="width:118px"><col style="width:280px"><col style="width:66px">` +
    `<col style="width:58px"><col style="width:88px">` + `<col style="width:130px">`.repeat(6) + `<col style="width:420px"></colgroup>`;
  let h = cols + `<thead><tr><th>项目编号</th><th>项目名称</th><th>区县</th><th>类型</th><th>阶段</th>` +
    th("endNov", "11月底应付挂账余额") + th("bal", "当前应付挂账余额") + th("accr", "新增计提") + th("can", "无欠费且已达付款条件") +
    th("plw", "本月拟付") + th("rep", "已报账金额") + `<th>备注</th></tr></thead><tbody>`;
  for (const r of seg) {
    const starred = STARS.has(r.id);
    h += `<tr${starred ? ' class="starred"' : ""}><td><button class="starbtn${starred ? " on" : ""}" data-sid="${esc(r.id)}" type="button" title="标星强调 / 取消标星">${starred ? "★" : "☆"}</button>${esc(r.id)}</td><td class="namecell" title="${esc(r.n)}${r.pm ? " · 项目经理：" + esc(r.pm) : ""}"><div class="namewrap"><span class="nm">${esc(r.n)}</span>` +
      ((r.dec || r.rep > 0) ? `<span class="tags">${r.dec ? '<span class="tagdec">本月拟付</span>' : ""}${r.rep > 0 ? '<span class="tagpaid">已报账</span>' : ""}</span>` : "") +
      `</div></td><td>${esc(dname(r.d))}</td><td>${esc(r.t)}</td><td>${esc(r.st)}</td>
      <td class="num">${cellNum(r.endNov)}</td>
      <td class="num ${r.bal < 0 ? "neg" : r.bal > 0 ? "hi" : ""}">${cellNum(r.bal)}</td>
      <td class="num ${r.accr < 0 ? "neg" : r.accr > 0 ? "hi" : ""}">${cellNum(r.accr)}</td>
      <td class="num ${r.can > 0 ? "hi" : ""}">${cellNum(r.can)}</td>
      <td class="num plw-td" contenteditable="plaintext-only" data-id="${esc(r.id)}" title="点击可直接编辑本月拟付金额（${state.unit === "wan" ? "万元" : "元"}）">${cellNum(r.plw * 1e4)}</td><td class="num">${cellNum(r.rep)}</td>
      <td class="wrap note-td" contenteditable="plaintext-only" data-id="${esc(r.id)}" title="点击可直接编辑备注">${esc(r.note)}</td></tr>`;
  }
  const foot = "";
  $("#allTable").classList.remove("clsv");
  $("#allTable").innerHTML = h + "</tbody>" + foot;
  $("#rowStat").textContent = `${SCOPES[view.scope]} · ${view.dist ? dname(view.dist) : "全杭州"}：${viewRows().length} 个项目`;
  $("#listStat").textContent = `已显示 ${seg.length} / ${rows.length} 条 · 表格内向下滚动加载更多`;
  $("#allTable").querySelectorAll("th.sortable").forEach(el =>
    el.addEventListener("click", e => {
      const b = e.target.closest(".thsum");
      if (b) {
        const sk = b.dataset.sk;
        const i = state.sumCols.indexOf(sk);
        if (i >= 0) state.sumCols.splice(i, 1); else state.sumCols.push(sk);
        renderTable();
        return;
      }
      const k = el.dataset.k;
      if (state.sortK === k) state.desc = !state.desc; else { state.sortK = k; state.desc = true; }
      state.shown = CHUNK;
      renderTable();
    }));
  $("#allTable").querySelectorAll(".starbtn").forEach(b =>
    b.addEventListener("click", e => {
      e.stopPropagation();
      const id = b.dataset.sid;
      if (STARS.has(id)) STARS.delete(id); else STARS.add(id);
      try { localStorage.setItem("ap-stars", JSON.stringify([...STARS])); } catch (err) {}
      renderTable();
    }));
}

/* ---------- 压降分类清单视图（仅注入 __CLS_LIST 的构建启用；页签切换，KPI/通报/动画维持主清单口径） ----------
   数据列=构建期内嵌基准 cls_list_base.json（编号/名称/区县/11月底余额/12月拟支付/分类4·5·6，金额一律元）。
   口径（用户定案 2026-12-18 二轮）：
   ① 12月拟支付金额 = 文件拟支付 − 退收核减（退收核减属冲销类，不计入拟支付，求和亦剔除）；
   ② 已发起报账金额 = REP（报账单清单口径，随报账上传实时联动，不用分类表自带列）；
   ③ 满足条件待发起报账金额 = 拟支付(剔退收核减) − 已发起报账 − 需签订补充协议金额(c4) − 欠费收回后可支付金额(c5)（计算列 clsDue，2026-12-20 用户二次修正公式；舍入消浮点噪声）；
   ④ 需清理挂账/历史老项目/最新备注 = 手工三列（cls_manual_base.json 固化 + ap-cls-manual 页面编辑，上传永不覆盖）；
   ⑤ 序号列已删（省空间，文件顺序仍为内部排序键 s）；
   ⑥ 全列可折叠（ap-cls-cols），需清理/老项目默认折叠，备注列自适应加宽；冻结列（编号/名称）动态偏移；
   ⑦ 星标沿用 ap-stars（btnStar 两视图共用，cls 表行可点亮）；
   ⑧ 「其中无欠费应付金额」列（k=can，默认隐藏，"列"面板可勾选）＝运行时按编号 join 主清单 can 字段
      （＝分项目清单「其中：①无欠费&应付未付-可支付」列），随载入新表自动刷新；btnCan 一键筛非 0。 */
/* let（非 const）：数据包（JSON）上传时可整体替换分类清单/手工三列——见 applyDataPack */
let CLS = window.__CLS_LIST || null;
let CLSM_BASE = window.__CLS_MANUAL || {};
let CLSM = {};
try { CLSM = JSON.parse(localStorage.getItem("ap-cls-manual") || "{}") || {}; } catch (e) { CLSM = {}; }
let clsActive = false;
const CLS_COLS = [
  { k: "id",    label: "数科项目编号", w: 118, fz: 1 },
  { k: "name",  label: "项目名称",     w: 280, fz: 2 },
  { k: "dist",  label: "区县",         w: 66 },
  { k: "nov",   label: "11月底应付账款余额", w: 118, num: 1 },
  { k: "pay",   label: "12月拟支付金额", w: 118, num: 1, tip: "已剔除「退收核减挂账金额」——退收核减属冲销类，不计入拟支付合计" },
  { k: "rep",   label: "已发起报账金额", w: 118, num: 1, tip: "来自（杭州）报账单清单，随上传实时更新" },
  { k: "due",   label: "满足条件待发起报账金额", w: 140, num: 1, tip: "= 12月拟支付金额（剔退收核减）− 已发起报账金额 − 需签订补充协议金额 − 欠费收回后可支付金额" },
  { k: "can",   label: "其中无欠费应付金额", w: 138, num: 1, tip: "来源：（杭州）各地市分项目清单「其中：①无欠费&应付未付-可支付」列，按数科项目编号关联，随载入新表自动刷新；— 表示当期清单无此项目" },
  { k: "c4",    label: "需签订补充协议金额", w: 130, num: 1 },
  { k: "c5",    label: "欠费收回后可支付金额", w: 130, num: 1 },
  { k: "c6",    label: "退收核减挂账金额", w: 130, num: 1 },
  { k: "clear", label: "需要清理的挂账金额", w: 130, num: 1, manual: 1 },
  { k: "old",   label: "历史老项目金额", w: 110, num: 1, manual: 1 },
  { k: "note",  label: "最新情况备注", manual: 1 }
];
const clsState = { sortK: "s", desc: false, shown: CHUNK, sumCols: [], hidden: new Set(), onlyCan: false };
/* 列显隐记忆升级 ap-cls-cols2（v2）：旧键 ap-cls-cols 仅迁移一次，迁移期把新列 can 强制加入默认隐藏
   （旧记忆无法表达对新增列的选择）；此后一切变更写入 v2，用户自己的显隐选择被尊重。
   未来再新增默认隐藏列时 bump 到 cols3，同式处理。 */
(function () {
  let hc2 = null, hc1 = null;
  try { hc2 = JSON.parse(localStorage.getItem("ap-cls-cols2") || "null"); } catch (e) { hc2 = null; }
  try { hc1 = JSON.parse(localStorage.getItem("ap-cls-cols") || "null"); } catch (e) { hc1 = null; }
  if (Array.isArray(hc2)) { hc2.forEach(k => clsState.hidden.add(k)); return; }
  const base = Array.isArray(hc1) ? hc1 : ["clear", "old"];
  base.forEach(k => clsState.hidden.add(k));
  ["can"].forEach(k => clsState.hidden.add(k));
})();
function clsSaveHidden() { try { localStorage.setItem("ap-cls-cols2", JSON.stringify([...clsState.hidden])); } catch (e) {} }
/* 「其中无欠费应付金额」＝运行时 join 主清单：DATA.rows[].can 即分项目清单的
   「其中：①无欠费&应付未付-可支付」列（构建期内嵌 / 上传时均按表头名解析，单位元）。
   DATA 整体替换（初次内嵌 / 载入新表 / 版本切换）时引用变化、缓存自动失效重建；
   编号别名（构建器注入 window.__ID_ALIAS__，源自 config.json id_alias）容错新旧表编号差异。
   返回 null＝当期清单无此项目：单元格显示 —，不计入非 0 筛选，合计按 0 计。 */
const ID_ALIAS = window.__ID_ALIAS__ || {};
let _cmRef = null, _cmMap = null;
function clsCan(id) {
  if (!DATA || !DATA.rows) return null;
  if (_cmRef !== DATA) {
    _cmMap = new Map();
    for (const r of DATA.rows) if (r && r.id) _cmMap.set(r.id, r.can);
    _cmRef = DATA;
  }
  let v = _cmMap.get(id);
  if (v == null && ID_ALIAS[id] != null) v = _cmMap.get(ID_ALIAS[id]);
  return v == null ? null : v;
}
const clsRep = id => (REP && REP[id] != null ? REP[id] : 0);
/* v8(2026-12-20 用户二次修正)：满足条件待发起报账金额 = 拟支付(剔退收核减) − 已发起报账 − 需签订补充协议金额(c4) − 欠费收回后可支付金额(c5)。
   舍入到 1e-6 消除浮点噪声：恰好成立的行会算出 -2.3e-10 这类微负，cellNum 会显示 "-0"（真 0 应显示 "—"）。 */
function clsDue(r) { return Math.round((r.pay - r.c6 - clsRep(r.id) - (r.c4 || 0) - (r.c5 || 0)) * 1e6) / 1e6; }
const clsManual = id => CLSM[id] || CLSM_BASE[id] || [null, null, null];
function clsViewRows() { return (CLS || []).filter(r => !view.dist || r.d === view.dist); }
function clsVal(r, k) {
  const m = clsManual(r.id);
  switch (k) {
    case "s": return r.s; case "nov": return r.nov;
    case "pay": return r.pay - r.c6;
    case "rep": return clsRep(r.id);
    case "due": return clsDue(r);
    case "c4": return r.c4; case "c5": return r.c5; case "c6": return r.c6;
    case "can": { const v = clsCan(r.id); return v == null ? 0 : v; }
    case "clear": return m[0] || 0; case "old": return m[1] || 0;
  }
  return 0;
}
function clsFiltered() {
  const q = ($("#q").value || "").trim().toLowerCase();
  const rows = clsViewRows().filter(r => {
    if (state.starOnly && !STARS.has(r.id)) return false;
    if (clsState.onlyCan && !(clsCan(r.id) > 0)) return false;
    if (!q) return true;
    const m = clsManual(r.id);
    return r.id.toLowerCase().includes(q) || (r.n || "").toLowerCase().includes(q) ||
      (m[2] ? String(m[2]).toLowerCase().includes(q) : false);
  });
  const k = clsState.sortK, dir = clsState.desc ? -1 : 1;
  rows.sort((a, b) => (clsVal(a, k) - clsVal(b, k)) * dir || a.s - b.s);
  return rows;
}
function clsCellNum(r, k) {
  switch (k) {
    case "nov": return cellNum(r.nov);
    case "pay": return cellNum(r.pay - r.c6);
    case "rep": return cellNum(clsRep(r.id));
    case "due": return cellNum(clsDue(r));
    case "c4": return cellNum(r.c4);
    case "c5": return cellNum(r.c5);
    case "c6": return cellNum(r.c6);
    case "can": { const v = clsCan(r.id); return v == null ? "—" : cellNum(v); }
  }
  return "—";
}
function renderClsTable() {
  const rows = clsFiltered();
  if (clsState.shown > rows.length) clsState.shown = Math.max(CHUNK, rows.length);
  const seg = rows.slice(0, clsState.shown);
  const u = state.unit === "wan" ? "(万)" : "(元)";
  const MTIP = "手工维护列：点击单元格可直接编辑；上传任何数据表都不会覆盖";
  const vis = CLS_COLS.filter(c => !clsState.hidden.has(c.k));
  // 冻结列（编号/名称）左偏移按可见列序动态计算，列折叠后不错位
  let run = 0; const off = {};
  for (const c of vis) { off[c.k] = run; if (c.w) run += c.w; }
  let cg = "<colgroup>";
  for (const c of vis) cg += c.w ? `<col style="width:${c.w}px">` : "<col>";
  cg += "</colgroup>";
  let hr = "<thead><tr>";
  for (const c of vis) {
    const fz = c.fz ? ` fz${c.fz}` : "";
    const left = c.fz ? ` style="left:${off[c.k]}px"` : "";
    if (c.num) {
      const on = clsState.sumCols.includes(c.k);
      const sorted = clsState.sortK === c.k ? (clsState.desc ? " sorted" : " sorted asc") : "";
      const tip = c.tip ? ` title="${esc(c.tip)}"` : (c.manual ? ` title="${MTIP}"` : "");
      hr += `<th class="sortable num${fz}${sorted}" data-k="${c.k}"${left}${tip}>${c.label}${u}<button class="thsum${on ? " on" : ""}" data-sk="${c.k}" type="button" title="点击显示/隐藏本列合计">Σ</button>${on ? `<div class="sumval">Σ ${cellNum(sum(rows, r => clsVal(r, c.k)))}</div>` : ""}</th>`;
    } else {
      const tip = c.manual ? ` title="${MTIP}"` : (c.tip ? ` title="${esc(c.tip)}"` : "");
      hr += `<th class="${fz.trim()}"${left}${tip}>${c.label}</th>`;
    }
  }
  hr += "</tr></thead><tbody>";
  let b = "";
  for (const r of seg) {
    const starred = STARS.has(r.id);
    const star = `<button class="starbtn${starred ? " on" : ""}" data-sid="${esc(r.id)}" type="button" title="标星强调 / 取消标星">${starred ? "★" : "☆"}</button>`;
    b += `<tr${starred ? ' class="starred"' : ""}>`;
    for (const c of vis) {
      const fz = c.fz ? ` fz${c.fz}` : "";
      const left = c.fz ? ` style="left:${off[c.k]}px"` : "";
      if (c.k === "id") b += `<td class="${fz.trim()}"${left}>${star}${esc(r.id)}</td>`;
      else if (c.k === "name") b += `<td class="namecell${fz}"${left} title="${esc(r.n)}"><div class="namewrap"><span class="nm">${esc(r.n)}</span></div></td>`;
      else if (c.k === "dist") b += `<td>${esc(dname(r.d))}</td>`;
      else if (c.manual) {
        const cls = c.k === "note" ? "wrap clsm-note-td" : `num clsm-${c.k}-td`;
        const val = c.k === "note" ? esc(clsManual(r.id)[2] || "") : cellNum(clsManual(r.id)[c.k === "clear" ? 0 : 1] || 0);
        b += `<td class="${cls}${fz}"${left} contenteditable="plaintext-only" data-id="${esc(r.id)}" title="${MTIP}">${val}</td>`;
      } else b += `<td class="num${fz}"${left}>${clsCellNum(r, c.k)}</td>`;
    }
    b += "</tr>";
  }
  const tbl = $("#allTable");
  tbl.classList.add("clsv");
  tbl.innerHTML = cg + hr + b + "</tbody>";
  $("#rowStat").textContent = `压降分类清单 · ${view.dist ? dname(view.dist) : "全杭州"}：${clsViewRows().length} 个项目`;
  $("#listStat").textContent = `已显示 ${seg.length} / ${rows.length} 条 · 表格内向下滚动加载更多`;
  tbl.querySelectorAll("th.sortable").forEach(el =>
    el.addEventListener("click", e => {
      const bt = e.target.closest(".thsum");
      if (bt) {
        const sk = bt.dataset.sk;
        const i = clsState.sumCols.indexOf(sk);
        if (i >= 0) clsState.sumCols.splice(i, 1); else clsState.sumCols.push(sk);
        renderClsTable();
        return;
      }
      const k = el.dataset.k;
      if (clsState.sortK === k) clsState.desc = !clsState.desc; else { clsState.sortK = k; clsState.desc = true; }
      clsState.shown = CHUNK;
      renderClsTable();
    }));
  tbl.querySelectorAll(".starbtn").forEach(bt =>
    bt.addEventListener("click", e => {
      e.stopPropagation();
      const id = bt.dataset.sid;
      if (STARS.has(id)) STARS.delete(id); else STARS.add(id);
      try { localStorage.setItem("ap-stars", JSON.stringify([...STARS])); } catch (err) {}
      renderClsTable();
    }));
}
function buildColsPanel() {
  const p = $("#colsPanel");
  if (!p) return;
  let h = "";
  for (const c of CLS_COLS) {
    const on = !clsState.hidden.has(c.k);
    h += `<label><input type="checkbox" data-k="${c.k}"${on ? " checked" : ""}>${esc(c.label)}</label>`;
  }
  p.innerHTML = h;
  p.querySelectorAll("input[type=checkbox]").forEach(cb =>
    cb.addEventListener("change", () => {
      const k = cb.dataset.k;
      if (cb.checked) clsState.hidden.delete(k); else clsState.hidden.add(k);
      clsSaveHidden();
      renderClsTable();
    }));
}
function toggleColsPanel() {
  const p = $("#colsPanel");
  if (!p) return;
  if (p.classList.contains("hidden")) { buildColsPanel(); p.classList.remove("hidden"); }
  else p.classList.add("hidden");
}
function hideColsPanel() { const p = $("#colsPanel"); if (p) p.classList.add("hidden"); }
function setClsView(on) {
  if (!CLS) return;
  clsActive = on;
  const hid = el => el && el.classList.toggle("hidden", on);
  hid($("#segScope")); hid($("#btnDec")); hid($("#btnPaid"));
  const bc = $("#btnCols"); if (bc) bc.classList.toggle("hidden", !on);
  const bn = $("#btnCan"); if (bn) bn.classList.toggle("hidden", !on);
  if (!on) hideColsPanel();
  $("#viewTabs").querySelectorAll("button").forEach(b => b.classList.toggle("on", (b.dataset.v === "cls") === on));
  renderAll();
}
function initClsTabs() {
  if (!CLS) return;
  const box = $("#viewTabs");
  if (!box) return;
  box.classList.remove("hidden");
  box.querySelectorAll("button").forEach(b => b.addEventListener("click", () => setClsView(b.dataset.v === "cls")));
}
function renderCurrent() { return clsActive ? renderClsTable() : renderTable(); }
function saveClsManual() { try { localStorage.setItem("ap-cls-manual", JSON.stringify(CLSM)); } catch (e) {} }
function setClsNumEdit(id, field, txt) {
  if (!CLS) return;
  const s = String(txt || "").replace(/[,，\s—-]/g, "");
  let yuan = 0;
  if (s !== "") {
    const v = Number(s);
    if (!isFinite(v) || v < 0) { renderClsTable(); return; }
    let w = v;
    if (state.unit === "wan" && w > 10000) { w = w / 1e4; toast(`输入值疑似元单位，已自动换算为 ${Math.round(w * 100) / 100} 万元`); }
    yuan = state.unit === "wan" ? w * 1e4 : v;
  }
  yuan = Math.round(yuan * 100) / 100;
  const cur = clsManual(id).slice();
  const i = field === "clear" ? 0 : 1;
  if (Math.abs((cur[i] || 0) - yuan) < 0.005) { renderClsTable(); return; }
  cur[i] = yuan === 0 ? null : yuan;
  CLSM[id] = cur;
  saveClsManual();
  toast(`已保存 ${id} ${field === "clear" ? "需清理挂账" : "历史老项目"}金额 ${yuan.toLocaleString("zh-CN", { maximumFractionDigits: 2 })} 元（手工维护，上传不覆盖）`);
  renderClsTable();
}
function setClsNoteEdit(id, txt) {
  if (!CLS) return;
  txt = String(txt || "").replace(/\s+/g, " ").trim();
  const cur = clsManual(id).slice();
  if ((cur[2] || "") === txt) { renderClsTable(); return; }
  cur[2] = txt === "" ? null : txt;
  CLSM[id] = cur;
  saveClsManual();
  toast(`已保存 ${id} 最新情况备注（手工维护，上传不覆盖）`);
  renderClsTable();
}

function syncToggles() {
  const dlab = ["全部", "仅本月拟付", "除本月拟付"];
  const plab = ["全部", "仅已报账", "除已报账"];
  $("#btnDec").textContent = "本月拟付 · " + dlab[state.tagDec];
  $("#btnDec").classList.toggle("on", state.tagDec !== 0);
  $("#btnPaid").textContent = "报账状态 · " + plab[state.tagPaid];
  $("#btnPaid").classList.toggle("on", state.tagPaid !== 0);
  $("#btnUnit").textContent = "单位 · " + (state.unit === "wan" ? "万元" : "元");
  $("#btnUnit").classList.toggle("on", state.unit === "wan");
  $("#btnStar").textContent = "星标 · " + (state.starOnly ? "仅星标" : "全部");
  $("#btnStar").classList.toggle("on", state.starOnly);
  const bn = $("#btnCan");
  if (bn) { bn.textContent = "无欠费可付 · " + (clsState.onlyCan ? "仅非0" : "全部"); bn.classList.toggle("on", clsState.onlyCan); }
  const nn = Object.keys(NOTES).length;
  $("#dlBtn").textContent = "⬇ 下载最新表格" + (nn ? " · 已改 " + nn + " 处备注" : "");
}

/* ---------- 事件 ---------- */
function bind() {
  let t = null;
  const rerun = () => { clearTimeout(t); t = setTimeout(() => { if (clsActive) { clsState.shown = CHUNK; renderClsTable(); } else { state.shown = CHUNK; renderTable(); } }, 250); };
  $("#q").addEventListener("input", rerun);
  $("#segScope").addEventListener("click", e => {
    const b = e.target.closest("button");
    if (!b) return;
    view.scope = b.dataset.s;
    state.shown = CHUNK;
    renderAll();
  });
  $("#chartTabs").addEventListener("click", e => {
    const b = e.target.closest("button");
    if (!b || !b.dataset.t) return;
    view.chartTab = b.dataset.t;
    try { localStorage.setItem("ap-chart-tab", view.chartTab); } catch (err) {}
    renderAll();
  });
  const setDist = v => { view.dist = v; state.shown = CHUNK; renderAll(); };
  $("#fDist").addEventListener("change", e => setDist(e.target.value));
  $("#fDist2").addEventListener("change", e => setDist(e.target.value));
  $("#backCity").addEventListener("click", () => setDist(""));
  $("#btnDec").addEventListener("click", () => { state.tagDec = (state.tagDec + 1) % 3; state.shown = CHUNK; renderAll(); });
  $("#btnPaid").addEventListener("click", () => { state.tagPaid = (state.tagPaid + 1) % 3; state.shown = CHUNK; renderAll(); });
  $("#btnUnit").addEventListener("click", () => { state.unit = state.unit === "wan" ? "yuan" : "wan"; renderAll(); });
  $("#btnStar").addEventListener("click", () => { state.starOnly = !state.starOnly; state.shown = CHUNK; renderAll(); });
  const bnCan = $("#btnCan");
  if (bnCan) bnCan.addEventListener("click", () => {
    clsState.onlyCan = !clsState.onlyCan;
    if (clsState.onlyCan && clsState.hidden.has("can")) { clsState.hidden.delete("can"); clsSaveHidden(); } /* 开启筛选时自动亮出该列，便于核对金额 */
    clsState.shown = CHUNK;
    renderAll();
  });
  $("#reloadBtn").addEventListener("click", () => {
    const fi = document.getElementById("filePick");
    if (fi) fi.click(); else load();
  });
  const vs = $("#verSel");
  if (vs) vs.addEventListener("change", () => activateVersion(vs.value));
  const bc = $("#btnCompare");
  if (bc) bc.addEventListener("click", () => openCompare());
  $("#themeBtn").addEventListener("click", () => {
    applyTheme(document.documentElement.dataset.theme === "light" ? "dark" : "light", true);
  });
  $("#tableWrap").addEventListener("scroll", () => {
    /* 开场动画期不懒加载：⑪ 容器跟随滚动会触发 renderTable() 全量重建（卡顿+表头重合）；撤帘后恢复正常 */
    if (document.documentElement.classList.contains("swarm-js")) return;
    const w = $("#tableWrap");
    if (w.scrollTop + w.clientHeight >= w.scrollHeight - 140) {
      if (clsActive) {
        const tot = clsFiltered().length;
        if (clsState.shown < tot) { clsState.shown += CHUNK; renderClsTable(); }
      } else {
        const total = filtered().length;
        if (state.shown < total) { state.shown += CHUNK; renderTable(); }
      }
    }
  });
  window.addEventListener("resize", () => Object.values(charts).forEach(c => c.resize()));
  $("#reportBtn").addEventListener("click", openReport);
  $("#repClose").addEventListener("click", closeReport);
  $("#reportModal").addEventListener("click", e => { if (e.target === e.currentTarget) closeReport(); });
  $("#repSel").addEventListener("change", e => { repState.mode = e.target.value; renderReport(); });
  document.querySelectorAll(".rep-tab").forEach(b => b.addEventListener("click", () => { repState.tab = b.dataset.tab; renderReport(); }));
  $("#dlBtn").addEventListener("click", downloadLatestXlsx);
  const tbl = $("#allTable");
  tbl.addEventListener("focusout", e => {
    const td = e.target && e.target.closest && e.target.closest("td.note-td");
    if (!td) return;
    saveNote(td.dataset.id, td.textContent);
    renderTable();
  });
  tbl.addEventListener("keydown", e => {
    if (e.key === "Enter" && e.target.closest && e.target.closest("td.note-td")) { e.preventDefault(); e.target.blur(); }
  });
  tbl.addEventListener("focusout", e => {
    const td = e.target && e.target.closest && e.target.closest("td.plw-td");
    if (!td) return;
    setPlwEdit(td.dataset.id, td.textContent);
  });
  tbl.addEventListener("keydown", e => {
    if (e.key === "Enter" && e.target.closest && e.target.closest("td.plw-td")) { e.preventDefault(); e.target.blur(); }
  });
  tbl.addEventListener("focusout", e => {
    const td = e.target && e.target.closest && e.target.closest("td.clear-td");
    if (!td) return;
    setClearEdit(td.dataset.id, td.textContent);
  });
  tbl.addEventListener("keydown", e => {
    if (e.key === "Enter" && e.target.closest && e.target.closest("td.clear-td")) { e.preventDefault(); e.target.blur(); }
  });
  tbl.addEventListener("focusout", e => {
    const td = e.target && e.target.closest ? e.target.closest("td.clsm-clear-td") : null;
    if (td) { setClsNumEdit(td.dataset.id, "clear", td.textContent); return; }
    const td2 = e.target && e.target.closest ? e.target.closest("td.clsm-old-td") : null;
    if (td2) { setClsNumEdit(td2.dataset.id, "old", td2.textContent); return; }
    const td3 = e.target && e.target.closest ? e.target.closest("td.clsm-note-td") : null;
    if (td3) setClsNoteEdit(td3.dataset.id, td3.textContent);
  });
  tbl.addEventListener("keydown", e => {
    if (e.key === "Enter" && e.target.closest && e.target.closest("td.clsm-clear-td, td.clsm-old-td, td.clsm-note-td")) { e.preventDefault(); e.target.blur(); }
  });
  const colsBtn = $("#btnCols");
  if (colsBtn) colsBtn.addEventListener("click", e => { e.stopPropagation(); toggleColsPanel(); });
  document.addEventListener("click", e => { if (!e.target.closest || !e.target.closest(".colswrap")) hideColsPanel(); });
}

/* ---------- 备注编辑 + 保持原样式的 xlsx 导出 ---------- */
let NOTES = {};
try { NOTES = JSON.parse(localStorage.getItem("ap-notes") || "{}") || {}; } catch (e) { NOTES = {}; }
let STARS = new Set();
try { STARS = new Set(JSON.parse(localStorage.getItem("ap-stars") || "[]")); } catch (e) { STARS = new Set(); }
/* 手动编辑过的 id：优先级最高，永不被上传表格/沿用源覆盖 */
let MANUAL = { notes: new Set(), plw: new Set(), clear: new Set() };
try {
  const v = JSON.parse(localStorage.getItem("ap-manual") || "") || {};
  MANUAL.notes = new Set(v.notes || []); MANUAL.plw = new Set(v.plw || []); MANUAL.clear = new Set(v.clear || []);
} catch (e) {}
function saveManual() {
  try { localStorage.setItem("ap-manual", JSON.stringify({ notes: [...MANUAL.notes], plw: [...MANUAL.plw], clear: [...MANUAL.clear] })); } catch (e) {}
}
/* AN 列（实际无应付挂账需清理金额，万元）页面编辑存储 */
let CLEAR_EDIT = {};
try { CLEAR_EDIT = JSON.parse(localStorage.getItem("ap-clear") || "{}") || {}; } catch (e) { CLEAR_EDIT = {}; }
let RAW = null;

function seedManual4() {
  const M4 = window.__MANUAL4; if (!M4) return;
  const FBn = {}, PWn = {};
  for (const id in M4) {
    const m = M4[id];
    if (m[2] !== "" && m[2] != null) FBn[id] = String(m[2]);
    if (m[1] !== "" && m[1] != null) { const v = Math.round(Number(m[1]) * 100) / 100; if (v) PWn[id] = [1, v]; }
  }
  window.__NOTE_FALLBACK = FBn; window.__PLW_FALLBACK = PWn;   /* 基准四列永远压过一切旧内置沿用源 */
}
function applyManual4() {
  if (!DATA) return;
  const M4 = window.__MANUAL4 || {};
  DATA.rows.forEach(r => {
    const m = M4[r.id];
    r.dec = (m ? String(m[0]).trim() === "是" : false) || r.plw > 0;
    r.clear = MANUAL.clear.has(r.id) && CLEAR_EDIT[r.id] != null ? Number(CLEAR_EDIT[r.id])
      : (m && m[3] !== "" && m[3] != null ? round2(Number(m[3])) : 0);
  });
}
function applyNotes() {
  if (!DATA) return;
  applyManual4();
  /* 备注=网页固定数据（2026-12-15 定版）：页面编辑存储值 > 基准 AM 列（原样采信）；旧存储里的状态词残留不显示；上传文件的备注列一律不参与 */
  const FB = window.__NOTE_FALLBACK || {};
  DATA.rows.forEach(r => {
    const raw = NOTES[r.id] != null ? String(NOTES[r.id]) : "";
    const s = raw && noteUsable(r.id, raw) ? raw : "";
    const fbv = FB[r.id] != null ? String(FB[r.id]) : "";
    r.note = s || fbv;
  });
}
function purgeNotes() {
  if (!DATA) return;
  let purged = 0;
  for (const id in NOTES) {
    if (MANUAL.notes.has(id)) continue;  // 页面编辑过的永远保留
    const v = String(NOTES[id]).trim();
    if (v && v.length <= 20 && NOTE_STATUS_RE.test(v)) { delete NOTES[id]; purged++; }
  }
  if (purged) {
    try {
      if (!localStorage.getItem("ap-notes-backup")) localStorage.setItem("ap-notes-backup", JSON.stringify({ ts: Date.now(), notes: JSON.parse(localStorage.getItem("ap-notes") || "{}") }));
      localStorage.setItem("ap-notes", JSON.stringify(NOTES));
      toast(`已清除 ${purged} 处状态词残留备注（旧版误抓上传列所致；全部原值已备份在网页内）`);
    } catch (e) {}
  }
}
function saveNote(id, txt) {
  const r = DATA && DATA.rows.find(x => x.id === id);
  if (!r) return;
  txt = String(txt || "").replace(/\s+/g, " ").trim();
  const cur = NOTES[id] != null ? String(NOTES[id]) : "";
  if (txt === cur) { r.note = txt; return; }  // 无变化不动存储
  if (txt === "") { delete NOTES[id]; MANUAL.notes.delete(id); }
  else { NOTES[id] = txt; MANUAL.notes.add(id); }
  r.note = txt;
  try { localStorage.setItem("ap-notes", JSON.stringify(NOTES)); } catch (e) {}
  saveManual();
  syncToggles();
}
const CRC_T = (() => { const t = new Uint32Array(256); for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[i] = c; } return t; })();
function crc32(u8) { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC_T[(c ^ u8[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
const colLetter = n => { let s = ""; n++; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
async function inflateRaw(u8) {
  const stream = new Blob([u8]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
async function deflateRaw(u8) {
  const stream = new Blob([u8]).stream().pipeThrough(new CompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
function zipRead(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--)
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("xlsx zip 解析失败");
  const n = dv.getUint16(eocd + 10, true), cdOff = dv.getUint32(eocd + 16, true);
  const entries = []; let p = cdOff;
  for (let k = 0; k < n; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error("zip 中央目录异常");
    const method = dv.getUint16(p + 10, true), crc = dv.getUint32(p + 16, true);
    const csize = dv.getUint32(p + 20, true), usize = dv.getUint32(p + 24, true);
    const nlen = dv.getUint16(p + 28, true), elen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
    const lho = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nlen));
    entries.push({ name, method, crc, csize, usize, lho });
    p += 46 + nlen + elen + clen;
  }
  for (const e of entries) {
    if (dv.getUint32(e.lho, true) !== 0x04034b50) throw new Error("zip 本地头异常");
    const ln = dv.getUint16(e.lho + 26, true), le = dv.getUint16(e.lho + 28, true);
    e.dataStart = e.lho + 30 + ln + le;
  }
  return entries;
}
function concatU8(parts) {
  let len = 0; for (const p of parts) len += p.length;
  const out = new Uint8Array(len); let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
async function entryData(u8, e) {
  const raw = u8.subarray(e.dataStart, e.dataStart + e.csize);
  return e.method === 0 ? raw : await inflateRaw(raw);
}
async function mainSheetPath(u8, entries) {
  const dec = new TextDecoder();
  const wbE = entries.find(e => e.name === "xl/workbook.xml");
  const relE = entries.find(e => e.name === "xl/_rels/workbook.xml.rels");
  if (wbE && relE) {
    const wbXml = dec.decode(await entryData(u8, wbE));
    const relXml = dec.decode(await entryData(u8, relE));
    const sm = wbXml.match(/<sheet [^>]*name="[^"]*(?:每个项目一行|分项目)[^"]*"[^>]*>/);
    if (sm) {
      const rid = (sm[0].match(/r:id="([^"]+)"/) || [])[1];
      if (rid) {
        const relEls = relXml.match(/<Relationship\b[^>]*>/g) || [];
        for (const el of relEls) {
          if (el.indexOf('Id="' + rid + '"') < 0) continue;
          const tm = el.match(/Target="([^"]+)"/);
          if (tm) { let t = tm[1].replace(/\\/g, "/"); if (t.startsWith("/")) t = t.slice(1); else if (!t.startsWith("xl/")) t = "xl/" + t; return t; }
        }
      }
    }
  }
  const cand = entries.filter(e => /^xl\/worksheets\/sheet\d+\.xml$/.test(e.name)).map(e => e.name).sort();
  return cand[0] || "xl/worksheets/sheet1.xml";
}
function xmlEsc(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }
function insertCell(xml, ref, newCell, noteCol) {
  const rowNum = ref.match(/\d+/)[0];
  const rIdx = xml.indexOf('<row r="' + rowNum + '"');
  if (rIdx < 0) return xml;
  const rowEnd = xml.indexOf("</row>", rIdx);
  const rowOpenEnd = xml.indexOf(">", rIdx);
  for (let c = noteCol - 1; c >= 0; c--) {
    const cRef = colLetter(c) + rowNum;
    const cIdx = xml.indexOf('<c r="' + cRef + '"');
    if (cIdx >= rIdx && cIdx < rowEnd) {
      let end = xml.indexOf(">", cIdx);
      if (xml[end - 1] === "/") end += 1;
      else { const ce = xml.indexOf("</c>", end); if (ce < 0 || ce > rowEnd) continue; end = ce + 4; }
      return xml.slice(0, end) + newCell + xml.slice(end);
    }
  }
  for (let c = noteCol + 1; c <= 60; c++) {
    const cRef = colLetter(c) + rowNum;
    const cIdx = xml.indexOf('<c r="' + cRef + '"');
    if (cIdx >= rIdx && cIdx < rowEnd) return xml.slice(0, cIdx) + newCell + xml.slice(cIdx);
  }
  return xml.slice(0, rowOpenEnd + 1) + newCell + xml.slice(rowOpenEnd + 1);
}
async function patchXlsxBytes(u8, patches, noteCol, addCols) {
  if (!("DecompressionStream" in globalThis)) throw new Error("浏览器过旧（需 Chrome/Edge 103+）");
  const dec = new TextDecoder(), enc = new TextEncoder();
  const entries = zipRead(u8);
  const sheetPath = await mainSheetPath(u8, entries);
  const se = entries.find(e => e.name === sheetPath);
  if (!se) throw new Error("未找到主工作表 XML");
  let xml = dec.decode(await entryData(u8, se));
  if (addCols && addCols.length) {   // 新列宽度：沿用原表最后一列的列宽
    const cm = xml.match(/<cols>[\s\S]*?<\/cols>/);
    if (cm) {
      const defs = cm[0].match(/<col [^>]*?\/>/g) || [];
      const lastW = defs.length ? ((defs[defs.length - 1].match(/width="([\d.]+)"/) || [])[1] || "") : "";
      if (lastW) {
        const add = addCols.map(c => `<col min="${c}" max="${c}" width="${lastW}" customWidth="1"/>`).join("");
        xml = xml.replace(/<\/cols>/, add + "</cols>");
      }
    }
  }
  for (const p of patches) {
    const re = new RegExp('<c r="' + p.ref + '"(?: [^>]*)?(?:/>|>[\\s\\S]*?</c>)');
    const m = xml.match(re);
    const sc = m && m[0].match(/ s="(\d+)"/);
    let sAttr = sc ? ' s="' + sc[1] + '"' : "";
    const newCell = p.num != null ? `<c r="${p.ref}"${sAttr}><v>${p.num}</v></c>` :
      p.text === "" ? `<c r="${p.ref}"${sAttr}/>` :
      `<c r="${p.ref}"${sAttr} t="inlineStr"><is><t xml:space="preserve">${xmlEsc(p.text)}</t></is></c>`;
    if (m) xml = xml.replace(re, () => newCell);
    else {
      let n = 0; for (const ch of p.ref.match(/^[A-Z]+/)[0]) n = n * 26 + ch.charCodeAt(0) - 64;
      if (!sAttr) {  // 新增单元格：继承同排左侧最近带样式单元格的样式（表头/数据行各自继承各自排）
        const rowNum = p.ref.match(/\d+$/)[0];
        let best = null, bestCol = -1;
        const it = xml.matchAll(new RegExp('<c r="([A-Z]+)' + rowNum + '"([^>]*)?/?>', "g"));
        for (const mm of it) {
          let cn = 0; for (const ch of mm[1]) cn = cn * 26 + ch.charCodeAt(0) - 64;
          const s2 = (mm[2] || "").match(/ s="(\d+)"/);
          if (s2 && cn < n && cn > bestCol) { bestCol = cn; best = s2[1]; }
        }
        if (best != null) sAttr = ' s="' + best + '"';
      }
      const cell2 = p.num != null ? `<c r="${p.ref}"${sAttr}><v>${p.num}</v></c>` :
        p.text === "" ? `<c r="${p.ref}"${sAttr}/>` :
        `<c r="${p.ref}"${sAttr} t="inlineStr"><is><t xml:space="preserve">${xmlEsc(p.text)}</t></is></c>`;
      xml = insertCell(xml, p.ref, cell2, n - 1);
    }
  }
  const encXml = enc.encode(xml);
  const parts = []; const central = []; let off = 0;
  const u16 = n => new Uint8Array([n & 255, (n >> 8) & 255]);
  const u32 = n => new Uint8Array([n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255]);
  for (const e of entries) {
    const nameB = enc.encode(e.name);
    if (e.name === sheetPath) {
      const crc = crc32(encXml);
      let comp = await deflateRaw(encXml);
      let method = 8, payload = comp;
      if (comp.length >= encXml.length) { method = 0; payload = encXml; }
      parts.push(u32(0x04034b50), u16(20), u16(0), u16(method), u16(0), u16(0),
                 u32(crc), u32(payload.length), u32(encXml.length), u16(nameB.length), u16(0), nameB, payload);
      central.push({ nameB, crc, csize: payload.length, usize: encXml.length, method, off });
      off += 30 + nameB.length + payload.length;
    } else {
      const blob = u8.subarray(e.lho, e.dataStart + e.csize);
      parts.push(blob);
      central.push({ nameB, crc: e.crc, csize: e.csize, usize: e.usize, method: e.method, off });
      off += blob.length;
    }
  }
  const cdOff = off; let cdSize = 0;
  for (const c of central) {
    parts.push(u32(0x02014b50), u16(20), u16(20), u16(0), u16(c.method), u16(0), u16(0),
               u32(c.crc), u32(c.csize), u32(c.usize), u16(c.nameB.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(c.off), c.nameB);
    cdSize += 46 + c.nameB.length;
  }
  parts.push(u32(0x06054b50), u16(0), u16(0), u16(central.length), u16(central.length), u32(cdSize), u32(cdOff), u16(0));
  return concatU8(parts);
}
function buildIdRowMap(u8) {
  const wb = XLSX.read(u8, { type: "array" });
  const ws = wb.Sheets[mainSheetName(wb)];
  const range = XLSX.utils.decode_range(ws["!ref"] || "A1");
  let hRow = 0;
  for (let r = 0; r < Math.min(3, range.e.r + 1); r++) {
    const c0 = ws[XLSX.utils.encode_cell({ r, c: 0 })];
    if (c0 && c0.v != null && String(c0.v).trim() === "项目编号") { hRow = r; break; }
  }
  let noteCol = -1, plwCol = -1, akCol = -1, clearCol = -1;
  for (let c = range.s.c; c <= Math.min(range.e.c, 60); c++) {
    const cell = ws[XLSX.utils.encode_cell({ r: hRow, c })];
    if (!cell) continue;
    const h = String(cell.v == null ? "" : cell.v).replace(/\n/g, "").trim();
    if (h === "备注") noteCol = c;
    else if (h.indexOf("预计本月付款") >= 0) plwCol = c;
    else if (h.indexOf("拟付款项目") >= 0 || h.indexOf("预案清单项目") >= 0) akCol = c;
    else if (h.indexOf("需清理金额") >= 0) clearCol = c;
  }
  const map = { letter: colLetter(noteCol >= 0 ? noteCol : 38), noteCol, plwCol, akCol, clearCol, hRow, maxCol: range.e.c,
    fv: { ak: {}, plw: {}, note: {}, clear: {} } };
  const cols4 = { ak: akCol, plw: plwCol, note: noteCol, clear: clearCol };
  for (let r = hRow + 1; r <= range.e.r; r++) {
    const cell = ws[XLSX.utils.encode_cell({ r, c: 0 })];
    if (cell && cell.v != null && String(cell.v).trim()) {
      const id = String(cell.v).trim();
      map[id] = r + 1;
      for (const k of ["ak", "plw", "note", "clear"]) {
        const cix = cols4[k]; if (cix < 0) continue;
        const v = ws[XLSX.utils.encode_cell({ r, c: cix })];
        if (v && v.v != null && String(v.v).trim() !== "") map.fv[k][id] = true;
      }
    }
  }
  return map;
}
/* 状态词尺子：purge/显示/导出三处共用（含逗号串接变体） */
const NOTE_STATUS_RE = /^(已|未|待)?(签约|验收|挂账|支付|付款|立项|开工|完工|结算|归档|报账|入账|审计|开票|审核|在建|在途|暂缓|暂停)(中|完成|款)?([,，、;；]\s*(已|未|待)?(签约|验收|挂账|支付|付款|立项|开工|完工|结算|归档|报账|入账|审计|开票|审核|在建|在途|暂缓|暂停)(中|完成|款)?)*$/;
function noteValUsable(t) {
  t = String(t == null ? "" : t).trim();
  if (!t) return false;
  return t.length > 20 || !NOTE_STATUS_RE.test(t);       // 纯状态词串一律不采信（无论来自存储还是内置备注源）
}
function noteUsable(id, v) {
  const t = String(v == null ? "" : v).trim();
  if (!t) return false;
  if (MANUAL.notes.has(id)) return true;                 // 页面编辑过的永远有效
  return noteValUsable(t);
}
/* 导出计划（四列手工层定版）：AK 是否拟付款 / AL 拟付 / AM 备注 / AN 需清理——一律以基准内置值+页面编辑为准；
   上传文件这四列的原有值会被权威值覆盖；基准为空而文件有值会被清空；文件缺列时按 AK→AL→AM→AN 顺序在表尾追加 */
function buildExportPlan(raw) {
  const map = buildIdRowMap(raw);
  const M4 = window.__MANUAL4 || {};
  let next = map.maxCol + 1;
  const colOf = {};
  for (const k of ["ak", "plw", "note", "clear"]) colOf[k] = map[k + "Col"] >= 0 ? map[k + "Col"] : next++;
  const addCols = [];
  for (const k of ["ak", "plw", "note", "clear"]) if (map[k + "Col"] < 0) addCols.push(colOf[k] + 1);
  const HEAD_T = { ak: "是否12月拟付款项目", plw: "预计本月付款金额（万元）", note: "备注", clear: "实际无应付挂账需清理金额" };
  const patches = []; const skipped = [];
  for (const k of ["ak", "plw", "note", "clear"])
    if (map[k + "Col"] < 0) patches.push({ ref: colLetter(colOf[k]) + (map.hRow + 1), text: HEAD_T[k], baked: true });
  /* AM 备注：基准列打底（原样），页面编辑覆盖；非页面的状态词存储残留不导出 */
  let noteN = 0;
  const FBn = window.__NOTE_FALLBACK || {};
  const merged = {}; const srcBaked = {};
  for (const [id, t] of Object.entries(FBn)) { if (t == null || t === "") continue; merged[id] = String(t); srcBaked[id] = true; }
  for (const [id, t] of Object.entries(NOTES)) {
    if (!noteUsable(id, t)) { skipped.push(id); continue; }
    merged[id] = String(t); srcBaked[id] = false;
  }
  /* AN 需清理：页面编辑 > 基准列 */
  const clearOf = {};
  for (const id in M4) { const v = M4[id][3]; if (v !== "" && v != null && Number(v) !== 0) clearOf[id] = round2(Number(v)); }
  for (const id in CLEAR_EDIT) if (MANUAL.clear.has(id) && CLEAR_EDIT[id] !== "" && CLEAR_EDIT[id] != null && Number(CLEAR_EDIT[id]) !== 0) clearOf[id] = round2(Number(CLEAR_EDIT[id]));
  for (const id in clearOf) if (MANUAL.clear.has(id) && (CLEAR_EDIT[id] === "" || CLEAR_EDIT[id] == null || Number(CLEAR_EDIT[id]) === 0)) delete clearOf[id];
  let akN = 0, clearN = 0, blankN = 0;
  for (const r of DATA.rows) {
    const row = map[r.id]; if (!row) continue;
    const m = M4[r.id];
    /* AK */
    if (m && String(m[0]).trim() !== "") { patches.push({ ref: colLetter(colOf.ak) + row, text: String(m[0]).trim(), baked: true }); akN++; }
    else if (map.fv.ak[r.id]) { patches.push({ ref: colLetter(colOf.ak) + row, text: "", baked: true }); blankN++; }
    /* AL 拟付 */
    if (r.plw) { patches.push({ ref: colLetter(colOf.plw) + row, num: r.plw }); }
    else if (map.fv.plw[r.id]) { patches.push({ ref: colLetter(colOf.plw) + row, text: "", baked: true }); blankN++; }
    /* AM 备注 */
    const nv = merged[r.id];
    if (nv != null && nv !== "") { patches.push({ ref: colLetter(colOf.note) + row, text: nv, baked: !!srcBaked[r.id] }); noteN++; }
    else if (map.fv.note[r.id]) { patches.push({ ref: colLetter(colOf.note) + row, text: "", baked: true }); blankN++; }
    /* AN 清理 */
    const cv = clearOf[r.id];
    if (cv != null) { patches.push({ ref: colLetter(colOf.clear) + row, num: cv }); clearN++; }
    else if (map.fv.clear[r.id]) { patches.push({ ref: colLetter(colOf.clear) + row, text: "", baked: true }); blankN++; }
  }
  let plwN = 0;
  for (const r of DATA.rows) { if (!r.plw) continue; const row = map[r.id]; if (row) plwN++; }
  return { map, noteCol: colOf.note, plwCol: colOf.plw, akCol: colOf.ak, clearCol: colOf.clear, addCols, patches, skipped,
    noteN, plwN, akN, clearN, blankN,
    badTextPatches: patches.filter(p => p.text != null && p.text !== "" && !p.baked && !noteValUsable(p.text)).length };
}
async function downloadLatestXlsx() {
  try {
    let raw = RAW;
    if (!raw && SERVER_MODE) {
      const r = await fetch("/api/xlsx");
      if (!r.ok) { alert("获取原始表格失败"); return; }
      raw = new Uint8Array(await r.arrayBuffer());
    }
    if (!raw) { alert("离线版首次打开请先拖入原始 xlsx 一次（导出保持原样式需要源文件），之后随时可下载"); return; }
    const plan = buildExportPlan(raw);
    const out = await patchXlsxBytes(raw, plan.patches, plan.noteCol, plan.addCols);
    const base = String(DATA.meta.file || "应付账款数据.xlsx").replace(/\.xlsx$/i, "");
    const d = new Date();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([out], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    a.download = base + "-拟付备注更新-" + (d.getMonth() + 1) + "月" + d.getDate() + "日.xlsx";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    toast("已导出 " + plan.noteN + " 处备注 + " + plan.plwN + " 项拟付（缺列已自动追加）" + (plan.skipped.length ? "（" + plan.skipped.length + " 个项目不在原表，未写入）" : ""));
  } catch (e) { alert("导出失败：" + (e && e.message ? e.message : e)); }
}
window.__TEST_HOOKS = {
  extraAll: () => Object.keys(loadExtra().plw).length,
  extraHas: id => !!loadExtra().plw[id],
  notes: () => JSON.parse(JSON.stringify(NOTES)),
  notesCount: () => Object.keys(NOTES).length,
  edit: (id, t) => saveNote(id, t),
  editClear: (id, t) => setClearEdit(id, t),
  shownNotesCount: () => DATA.rows.filter(r => r.note).length,
  shownClearSum: () => { let s = 0; DATA.rows.forEach(r => { s += (r.clear || 0); }); return Math.round(s * 100) / 100; },
  exportCell: ref => { const ws = window.__EXPORT_WS; if (!ws) return "NOWS"; const c = ws[ref]; return c == null || c.v == null ? "" : String(c.v); },
  rowOf: id => { if (!RAW) return null; const m = buildIdRowMap(RAW); return m[id] || null; },
  m4Count: () => Object.keys(window.__MANUAL4 || {}).length,
  clearNotes: () => { NOTES = {}; try { localStorage.setItem("ap-notes", "{}"); } catch (e) {} renderTable(); return Object.keys(NOTES).length; },
  setRaw: b64 => { RAW = Uint8Array.from(atob(b64), c => c.charCodeAt(0)); return RAW.length; },
  exportVerify: async () => {
    if (!RAW) return JSON.stringify({ err: "no raw" });
    const plan = buildExportPlan(RAW);
    const out = await patchXlsxBytes(RAW, plan.patches, plan.noteCol, plan.addCols);
    const wb2 = XLSX.read(out, { type: "array" });
    const ws2 = wb2.Sheets[mainSheetName(wb2)];
    const hN = ws2[colLetter(plan.noteCol) + (plan.map.hRow + 1)];
    const hP = ws2[colLetter(plan.plwCol) + (plan.map.hRow + 1)];
    const probe = DATA.rows.find(r => r.plw && plan.map[r.id]);
    const sRef = probe ? colLetter(plan.plwCol) + plan.map[probe.id] : null;
    const sCell = sRef ? ws2[sRef] : null;
    const probeNote = Object.keys(NOTES)[0];
    const nRef = probeNote && plan.map[probeNote] ? colLetter(plan.noteCol) + plan.map[probeNote] : null;
    const nCell = nRef ? ws2[nRef] : null;
    let xml2 = "";
    try {
      const es2 = zipRead(out); const sp2 = await mainSheetPath(out, es2);
      const e2 = es2.find(e => e.name === sp2);
      xml2 = await entryData(out, e2).then(b => new Response(b).text());
      const esR = zipRead(RAW); const spR = await mainSheetPath(RAW, esR);
      const eR = esR.find(e => e.name === spR);
      window.__lastRawXml = await entryData(RAW, eR).then(b => new Response(b).text());
    } catch (e) { xml2 = ""; }
    const hx = plan.map.hRow + 1;
    const stP = new RegExp('<c r="' + colLetter(plan.plwCol) + hx + '"[^>]* s="').test(xml2);
    const stN = new RegExp('<c r="' + colLetter(plan.noteCol) + hx + '"[^>]* s="').test(xml2);
    const stD = sRef ? new RegExp('<c r="' + sRef + '"[^>]* s="').test(xml2) : true;
    window.__lastExportXml = xml2;
    window.__EXPORT_WS = ws2;
    return JSON.stringify({ noteN: plan.noteN, plwN: plan.plwN, akN: plan.akN, clearN: plan.clearN, blankN: plan.blankN,
      noteCol: plan.noteCol, plwCol: plan.plwCol, akCol: plan.akCol, clearCol: plan.clearCol,
      headerNote: hN ? String(hN.v) : null, headerPlw: hP ? String(hP.v) : null,
      headerAk: (() => { const hc = ws2[colLetter(plan.akCol) + (plan.map.hRow + 1)]; return hc ? String(hc.v) : null; })(),
      headerClear: (() => { const hc = ws2[colLetter(plan.clearCol) + (plan.map.hRow + 1)]; return hc ? String(hc.v) : null; })(),
      headerPlwStyled: stP, headerNoteStyled: stN, dataStyled: stD, addCols: plan.addCols,
      badTextPatches: plan.badTextPatches,
      samplePlwRef: sRef, samplePlw: sCell ? sCell.v : null, samplePlwId: probe ? probe.id : null,
      sampleNoteRef: nRef, sampleNote: nCell ? String(nCell.v) : null,
      outKB: Math.round(out.length / 1024) });
  },
  patchAndVerify: async (id, text) => {
    if (!RAW) return JSON.stringify({ err: "no raw" });
    const map = buildIdRowMap(RAW);
    const row = map[id];
    if (!row) return JSON.stringify({ err: "id not in raw" });
    const out = await patchXlsxBytes(RAW, [{ ref: map.letter + row, text }], map.noteCol);
    const wb2 = XLSX.read(out, { type: "array" });
    const sn2 = mainSheetName(wb2);
    const v = wb2.Sheets[sn2][map.letter + row];
    const d2 = computeFromWB(wb2, "verify.xlsx", Date.now());
    return JSON.stringify({ row, cell: v ? v.v : null, J: d2.kpi.J, rows: d2.rows.length,
      outKB: Math.round(out.length / 1024) });
  },
};

/* ---------- 拟付单位体检：台账最大单体余额约4851万；单体拟付≥10000万(1亿)在本台账不可能成立 → 判定为元单位，自动÷1e4 ---------- */
function normPlw(v) {
  v = +v || 0;
  if (v > 10000) v = Math.round(v / 1e4 * 100) / 100;
  return v;
}

/* ---------- 拟付数据跨表持久化：新表未填拟付列时自动沿用已存数据 ---------- */
function loadExtra() {
  try { const v = JSON.parse(localStorage.getItem("ap-extra")); return v && v.plw ? v : { plw: {} }; }
  catch { return { plw: {} }; }
}
function saveExtra() {
  if (!DATA) return;
  const ex = loadExtra(); let changed = false;
  for (const r of DATA.rows) {
    if (!r.dec && !r.plw) continue;
    if (MANUAL.plw.has(r.id)) continue;  // 手动值不被表格覆盖
    const nv = [r.dec ? 1 : 0, normPlw(r.plw)];
    const cur = ex.plw[r.id];
    if (!cur || cur[0] !== nv[0] || cur[1] !== nv[1]) { ex.plw[r.id] = nv; changed = true; }
  }
  if (changed) { ex.ts = Date.now(); localStorage.setItem("ap-extra", JSON.stringify(ex)); }
}
function applyExtra() {
  if (!DATA) return;
  const exL = loadExtra(); const ex = exL.plw; let healed = 0;
  DATA.rows.forEach(r => {
    if (!MANUAL.plw.has(r.id)) return;  // 拟付=内置清单+页面手动编辑；非手动来源的已存值一律不参与（防旧版上传残留混入）
    const v = ex[r.id];
    if (v) { r.dec = !!v[0]; r.plw = normPlw(v[1]); if (r.plw !== v[1]) { exL.plw[r.id] = [v[0], r.plw]; healed++; } }
  });
  if (healed) {
    try { exL.ts = Date.now(); localStorage.setItem("ap-extra", JSON.stringify(exL)); toast(`已自动修复 ${healed} 处按元存误的拟付数据（÷10000 换算为万元）`); } catch (e) {}
  }
}
function setPlwEdit(id, txt) {
  const r = DATA && DATA.rows.find(x => x.id === id);
  if (!r) { renderTable(); return; }
  const s = String(txt || "").replace(/[,，\s—-]/g, "");
  let wan = 0;
  if (s !== "") {
    const v = Number(s);
    if (!isFinite(v) || v < 0) { renderTable(); return; }
    wan = state.unit === "wan" ? v : v / 1e4;
    /* "疑似元单位"自动换算仅在万元显示模式下有意义（元模式输入本就是元，不得二次除） */
    if (state.unit === "wan" && wan > 10000) { wan = wan / 1e4; toast(`输入值疑似元单位，已自动换算为 ${Math.round(wan * 100) / 100} 万元（单体拟付上限 1 亿万元）`); }
  }
  wan = Math.round(wan * 100) / 100;
  if (Math.abs(wan - r.plw) < 1e-9) { renderTable(); return; }
  r.plw = wan; r.dec = wan > 0;
  MANUAL.plw.add(id); saveManual();
  const ex = loadExtra(); ex.plw[id] = [r.dec ? 1 : 0, wan];
  try { ex.ts = Date.now(); localStorage.setItem("ap-extra", JSON.stringify(ex)); } catch (e) {}
  toast(`已保存 ${id} 本月拟付 ${wan.toLocaleString("zh-CN", { maximumFractionDigits: 2 })} 万元（跨表沿用，手动值优先）`);
  renderAll();
}

function setClearEdit(id, txt) {
  const r = DATA && DATA.rows.find(x => x.id === id);
  if (!r) { renderTable(); return; }
  const s = String(txt || "").replace(/[,，\s—-]/g, "");
  let wan = 0;
  if (s !== "") {
    const v = Number(s);
    if (!isFinite(v) || v < 0) { renderTable(); return; }
    wan = state.unit === "wan" ? v : v / 1e4;
    if (wan > 10000) { wan = wan / 1e4; toast(`输入值疑似元单位，已自动换算为 ${Math.round(wan * 100) / 100} 万元`); }
  }
  wan = Math.round(wan * 100) / 100;
  if (Math.abs(wan - (r.clear || 0)) < 1e-9) { renderTable(); return; }
  r.clear = wan;
  MANUAL.clear.add(id); saveManual();
  CLEAR_EDIT[id] = wan;
  try { localStorage.setItem("ap-clear", JSON.stringify(CLEAR_EDIT)); } catch (e) {}
  toast(`已保存 ${id} 需清理金额 ${wan.toLocaleString("zh-CN", { maximumFractionDigits: 2 })} 万元（手动值优先，上传不覆盖）`);
  renderTable();
}

/* ---------- 备注跨表持久化：新表未填备注时沿用已存备注；新表自带的备注并入已存 ---------- */
function applyMasterFill() {
  if (!DATA) return;
  const NF = window.__NAME_FALLBACK, PM = window.__PM_FALLBACK;
  if (NF) DATA.rows.forEach(r => { if ((!r.n || r.n === "#N/A") && NF[r.id]) r.n = NF[r.id]; });
  if (PM) DATA.rows.forEach(r => { if (!r.pm && PM[r.id]) r.pm = PM[r.id]; });
}
function applyNoteFallback() {
  if (!DATA) return;
  const FB = window.__NOTE_FALLBACK;
  if (!FB) return;
  DATA.rows.forEach(r => { if (!r.note && FB[r.id]) { r.note = FB[r.id]; r._fbNote = true; } });
}
function saveNotesFromRows() {
  if (!DATA) return;
  let changed = false;
  for (const r of DATA.rows) {
    if (!r.note || r._fbNote || MANUAL.notes.has(r.id)) continue;  // 沿用源与手动值不再自动入存
    if (NOTES[r.id] !== r.note) { NOTES[r.id] = r.note; changed = true; }
  }
  if (changed) { try { localStorage.setItem("ap-notes", JSON.stringify(NOTES)); } catch (e) {} }
}

/* ---------- 每日通报 ---------- */
const repState = { mode: "", sort: "rtoday", tab: "pay", hksort: "commit" };  // hksort=欠费通报的区县排名口径
function todayStr() { const d = new Date(); return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`; }
/* 数据截止：优先取上传文件名中的 8 位日期后缀（如 20261211 → 2026-12-11），否则退回文件修改日期 */
function fmtCutoff() {
  const name = (DATA.meta && DATA.meta.file) || "";
  const m = name.match(/(20\d{2})(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  return ((DATA.meta && DATA.meta.mtime) || "").slice(0, 10);
}
const fmtTile = v => (v / 1e4).toLocaleString("zh-CN", { maximumFractionDigits: 1 });

function buildCard(label, rows) {
  const n = rows.length;
  const J = sum(rows, r => r.bal), AB = sum(rows, r => r.met), AC = sum(rows, r => r.can),
        S = sum(rows, r => r.debt), AL = sum(rows, r => r.plw) * 1e4, rep = sum(rows, r => r.rep);
  const dec = rows.filter(r => r.dec).length, repN = rows.filter(r => r.rep > 0).length;
  const cityJ = sum(DATA.rows, r => r.bal);
  const share = cityJ > 0 ? (J / cityJ * 100).toFixed(1) : "0.0";
  const top = [...rows].sort((a, b) => b.bal - a.bal).slice(0, 5);
  let topHtml = "";
  top.forEach((r, i) => {
    topHtml += `<tr><td style="padding:6px 8px;border-bottom:1px solid #eef1f6;color:#6d4f0e;font-weight:700">${i + 1}</td>` +
      `<td style="padding:6px 8px;border-bottom:1px solid #eef1f6">${esc(r.n)}</td>` +
      `<td style="padding:6px 8px;border-bottom:1px solid #eef1f6;color:#c03a2b;text-align:right;font-weight:700">${fmtTile(r.bal)}</td></tr>`;
  });
  const tiles = [
    ["项目数量", n + " 个", "#1c2a42"],
    ["应付挂账余额", fmtTile(J), "#1f5fbf"],
    ["已达付款条件未付", fmtTile(AB), "#c03a2b"],
    ["整体广义欠费", fmtTile(S), "#a86a10"],
    ["可支付·无欠费", fmtTile(AC), "#0e8b82"],
    ["已提交报账", fmtTile(rep), "#0e8b82"],
    ["本月拟付金额", fmtTile(AL), "#1f5fbf"],
    ["拟付 / 已报账项目", dec + " / " + repN + " 个", "#1c2a42"],
  ];
  let tilesHtml = "";
  for (const t of tiles) {
    tilesHtml += `<div style="background:#f7f9fc;border:1px solid #e5eaf2;border-radius:8px;padding:10px 12px">` +
      `<div style="font-size:12px;color:#5c7192">${t[0]}</div>` +
      `<div style="font-size:20px;font-weight:700;color:${t[2]};margin-top:4px">${t[1]}</div></div>`;
  }
  const rpt = (DATA.meta && DATA.meta.report) || null;
  const outNote = rpt && rpt.out_docs
    ? ` · 另有 ${rpt.out_docs} 笔共 ${(rpt.out_total / 1e4).toFixed(1)} 万元报账单不在台账项目内（新立项预付款/签约款等）` : "";
  return `<div class="rep-card" style="margin-bottom:16px">
  <div class="rep-inner" style="width:760px;background:#fff;color:#1c2a42;border:1px solid #d8dee9;border-radius:12px;overflow:hidden;font-family:'Microsoft YaHei','PingFang SC',sans-serif">
    <div style="background:#14294b;color:#f2d488;padding:14px 20px;display:flex;justify-content:space-between;align-items:center">
      <div style="font-size:19px;font-weight:700;letter-spacing:2px">应付账款压降专项攻坚 · 每日通报</div>
      <div style="font-size:14px;color:#dbe4f2">${esc(label)} · ${todayStr()}</div>
    </div>
    <div style="padding:12px 20px 2px;font-size:12px;color:#5c7192">数据截至 ${esc(fmtCutoff())} · 单位：万元 · 占全市挂账余额 ${share}%</div>
    <div style="padding:10px 20px;display:grid;grid-template-columns:repeat(4,1fr);gap:10px">${tilesHtml}</div>
    <div style="padding:4px 20px 2px;font-size:14px;font-weight:700;color:#14294b">挂账 TOP5 项目（万元）</div>
    <div style="padding:6px 20px 16px">
      <table style="width:100%;border-collapse:collapse;font-size:13px">
        <thead><tr><th style="text-align:left;padding:6px 8px;background:#f3ecd9;color:#6d4f0e">序</th><th style="text-align:left;padding:6px 8px;background:#f3ecd9;color:#6d4f0e">项目名称</th><th style="text-align:right;padding:6px 8px;background:#f3ecd9;color:#6d4f0e">当前余额</th></tr></thead>
        <tbody>${topHtml}</tbody>
      </table>
    </div>
    <div style="padding:10px 20px;background:#f7f9fc;font-size:11px;color:#8ea3c2;border-top:1px solid #e5eaf2">本通报由数据看板自动生成，数据口径以台账为准${outNote}。</div>
  </div>
  <button class="ghostbtn savepng" data-label="${esc(label)}" type="button" style="margin-top:4px">⬇ 保存为图片（也可直接截图）</button>
</div>`;
}

const REP_METRICS = [
  ["bal", "当前应付挂账总额"], ["plw", "调度会承诺12月支付金额"], ["survey", "1218排摸12月支付金额"],
  ["rep", "报账金额"], ["done", "完成报账占比"], ["rtoday", "当日提交报账单金额"],
  ["scan", "达条件无欠费余额"], ["srep", "达条件报账金额"], ["sdone", "达条件完成报账占比"],
];
function fmt2(v) { return (v == null ? 0 : v).toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
function pct2(v) { return (v == null ? null : v.toFixed(2) + "%"); }
function repCutStr() { return REPCUT ? REPCUT.slice(0, 4) + "-" + REPCUT.slice(4, 6) + "-" + REPCUT.slice(6, 8) : ""; }
/* 欠费回收通报的区县排名口径：欠费表全部列均可作口径（默认：承诺年底回款金额） */
const HK_METRICS = [
  ["bal", "当前应付挂账总额"], ["endNov", "11月底应付挂账总额"], ["plw", "调度会承诺12月支付金额"],
  ["survey", "1218排摸12月支付金额"], ["rep", "已提交报账金额"], ["done", "完成报账占比"],
  ["rtoday", "当日提交报账单金额"], ["commit", "承诺年底回款金额"], ["cum", "当前累计回款金额"],
  ["hkratio", "欠费回收完成比例"],
];
function hkSortLabel() {
  const k = repState.hksort || "commit";
  if (k === "rtoday") return rtodayLabel();
  const hit = HK_METRICS.find(m => m[0] === k);
  return hit ? hit[1] : "承诺年底回款金额";
}
/* 欠费回收数据截至日期＝日报文件名日期(__HK_DATE)前一天：日报T日发布，实收数据统计到T-1 */
function hkCutStr() {
  const m = String(window.__HK_DATE || "").match(/(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return "";
  const d = new Date(+m[1], +m[2] - 1, +m[3] - 1);
  const p = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
/* 通报内容切换（选项卡/模式/口径）时的轻过渡，避免生硬跳变 */
function repFade(el) { if (!el) return; el.classList.remove("rep-anim"); void el.offsetWidth; el.classList.add("rep-anim"); }
/* 无状态版试验特性(2026-12-16)："当日提交报账单金额"改名"X月X日提交报账单金额"，日期取报账数据截至；其余版本暂维持旧名 */
function rtodayLabel() {
  if (!REPCUT || REPCUT.length < 8) return "当日提交报账单金额";
  return (+REPCUT.slice(4, 6)) + "月" + (+REPCUT.slice(6, 8)) + "日提交报账单金额";
}
function rtodayHeader() { return rtodayLabel().replace("报账单金额", "<br>报账单金额"); }
function districtAgg(rows) {
  const g = new Map();
  for (const r of rows) {
    const k = r.d;
    let a = g.get(k);
    if (!a) { a = { k, n: 0, bal: 0, endNov: 0, plw: 0, rep: 0, rtoday: 0, scan: 0, srep: 0 }; g.set(k, a); }
    a.n++; a.bal += r.bal || 0; a.endNov += r.endNov || 0; a.plw += r.plw ? r.plw * 1e4 : 0; a.rep += r.rep || 0; a.rtoday += r.rtoday || 0;
    if ((r.can || 0) > 0) { a.scan += r.can; a.srep += r.rep || 0; }
  }
  return [...g.values()];
}
function todayMD() { const d = new Date(); return `${d.getMonth() + 1}月${d.getDate()}日`; }
function enrichAgg(a) {
  return { ...a,
    red: a.bal ? a.plw / a.bal * 100 : null,
    done: a.survey ? a.rep / a.survey * 100 : null,
    sdone: a.scan ? a.srep / a.scan * 100 : null };
}
/* ===== 欠费回收（承诺回款/当前累计回款）聚合 ===== */
/* 11月已回款固化叠加：数值由构建期/服务端注入 window.__HK_NOV_EXTRA（本地数据文件，不随仓库分发），
   未注入时为空对象。仅计台账内项目：经台账桥接(ICT->旧编号)归入台账行所在区县，桥接不中即忽略。 */
const HK_NOV_EXTRA = window.__HK_NOV_EXTRA || {};
/* 日报实收按 ICT编号 记录，经台账桥接(ICT->旧编号)换算到看板 r.id 口径；叠加11月已回款固化额 */
function hkRecvByOld() {
  const RECV = window.__HK_RECV || {};
  const BR = window.__HK_BRIDGE || {};
  const out = {};
  for (const ict in RECV) { const old = BR[ict]; if (old) out[old] = Math.round(((out[old] || 0) + RECV[ict]) * 100) / 100; }
  for (const ict in HK_NOV_EXTRA) {
    const old = BR[ict];                // 台账外项目桥接不中→自动忽略（用户规则：不在清单中不入累计）
    if (old) out[old] = Math.round(((out[old] || 0) + HK_NOV_EXTRA[ict].amt) * 100) / 100;
  }
  return out;
}
/* 按区县(r.d)聚合：承诺回款=__HK_PLAN[旧编号]，当前累计=hkRecvByOld[旧编号]（含11月固化叠加）；只计台账内项目（r.id 命中才有值）。
   承诺/实收均为项目级金额（每个项目编号一份），台账存在极少数重复行（同编号2行），按 r.id 去重避免重复累加 */
function hkAggByDistrict(rows) {
  const PLAN = window.__HK_PLAN || {};
  const RECV = hkRecvByOld();
  const g = {};
  const seen = {};
  for (const r of rows) {
    const k = r.d;
    if (!g[k]) g[k] = { k, commit: 0, cum: 0 };
    if (seen[r.id]) continue;
    seen[r.id] = 1;
    g[k].commit += PLAN[r.id] || 0;
    g[k].cum += RECV[r.id] || 0;
  }
  for (const k in g) g[k].hkratio = g[k].commit > 0 ? g[k].cum / g[k].commit * 100 : null;
  return g;
}
function hkDateMD() {
  const m = String(window.__HK_DATE || "").match(/(\d{4})-(\d{2})-(\d{2})/);
  return m ? (+m[2]) + "月" + (+m[3]) + "日" : todayMD();
}
/* 名单规则：占比类——达到100%的超过3个则全部列出，否则取排名前三；
   低侧——值为0的超过3个则全部列出（有几个写几个），否则取排名后三。金额类仅低侧适用0规则。 */
function rankPick(items, key, isRatio) {
  const vs = items.filter(a => a[key] != null);
  const desc = [...vs].sort((a, b) => b[key] - a[key]);
  const asc = [...vs].sort((a, b) => (a[key] - b[key]) || ((b.commit || 0) - (a.commit || 0)));  // 同值时承诺回款基数大者在前（仅欠费表行带commit；付款表条目无此字段，次序不变）
  const zero = asc.filter(a => a[key] <= 1e-9);
  let top = desc.slice(0, 3);
  if (isRatio) { const full = desc.filter(a => a[key] >= 100 - 1e-9); if (full.length > 3) top = full; }
  const bottom = zero.length > 3 ? zero : asc.slice(0, 3);
  return { enough: vs.length >= 4, top: top.map(a => dname(a.k)), bottom: bottom.map(a => dname(a.k)) };
}
/* 汇总表红绿格着色（2026-12-17 用户定案）：
   绿＝数值排名前三（并列同标）；红＝后三名，零值特例——
   0 有 3 个及以上：只标红全部 0；恰有 2 个 0：标红这 2 个 0＋其他最低的 1 个；不足 2 个 0：按值标红后三格。
   NEG（余额类列，越大越差）保持旧「后三个不同值」规则——0 在其语义下是好值，零值规则不适用。 */
function rankSplit(aggs, mk, neg) {
  const vals = aggs.map((d, i) => [d[mk], i]).filter(x => x[0] != null);
  const uniq = [...new Set(vals.map(x => x[0]))].sort((a, b) => neg ? a - b : b - a);
  const top = new Set(), bot = new Set();
  if (uniq.length < 4) return { top, bot };
  vals.forEach(([v, i]) => { if (uniq.indexOf(v) < 3) top.add(i); });
  if (neg) {
    vals.forEach(([v, i]) => { if (uniq.indexOf(v) >= uniq.length - 3) bot.add(i); });
  } else {
    const sorted = [...vals].sort((a, b) => a[0] - b[0]);
    const zeros = sorted.filter(x => x[0] <= 1e-9);
    const red = zeros.length >= 3 ? zeros : zeros.length === 2 ? zeros.concat([sorted[2]]) : sorted.slice(0, 3);
    red.forEach(([, i]) => bot.add(i));
  }
  return { top, bot };
}
function buildDescCard(aggsIn, opts) {
  opts = opts || {};
  const hi = ns => ns.map(n => `<b style="color:#0b6b39">${esc(n)}</b>`).join("、");
  const lo = ns => ns.map(n => `<b style="color:#a5342a">${esc(n)}</b>`).join("、");
  const items = aggsIn.filter(a => a.k !== "未知");
  const rt = rtodayLabel();
  const specs = opts.specs || [
    { key: "rep", ratio: false, lines: [`已提交报账金额较高的是：`, `已提交报账金额较低的是：`] },
    { key: "done", ratio: true, lines: [`完成报账占比较高的是：`, `完成报账占比较低的是：`] },
    { key: "rtoday", ratio: false, lines: [`${rt}较高的是：`, `${rt}较低的是：`] },
    { key: "sdone", ratio: true, prefix: "已达付款条件且无欠费的项目中：", lines: [`完成报账占比较高的是：`, `完成报账占比较低的是：`] },
  ];
  const NUM = "flex:0 0 24px;font-weight:800;color:#a8862a;font-size:16px;line-height:24px";
  const TXT = "flex:1;font-size:13.5px;line-height:24px;color:#1c2a42";
  const blocks = specs.map((sp, si) => {
    const pick = rankPick(items, sp.key, sp.ratio);
    const rows = [];
    const row = (html, first) => `<div style="${first ? "" : "margin-top:7px;"}white-space:normal">${html}</div>`;
    if (sp.prefix) rows.push(row(esc(sp.prefix), true));
    for (let li = 0; li < sp.lines.length; li++) {
      const isTop = li === 0;
      const label = sp.lines[li];
      if (!pick.enough) { rows.push(row(`${esc(label)}<span style="color:#8195b0">本期可排名区县不足4个，不列名单</span>。`, rows.length === 0)); continue; }
      const names = isTop ? hi(pick.top) : lo(pick.bottom);
      rows.push(row(`${esc(label)}${names}。`, rows.length === 0));
    }
    return `<div data-mk="${sp.key}" style="display:flex;gap:10px;${si < specs.length - 1 ? "margin-bottom:17px;" : ""}"><div style="${NUM}">${"①②③④"[si]}</div><div style="${TXT}">${rows.join("")}</div></div>`;
  }).join("");
  return `<div class="rep-inner" id="${opts.id || "repDescCard"}" style="width:470px;background:#fff;color:#1c2a42;border:1px solid #c9d3e2;border-radius:14px;overflow:hidden;font-family:'Microsoft YaHei','PingFang SC',sans-serif;box-shadow:0 6px 24px rgba(20,41,75,.12)">
    <div style="background:linear-gradient(120deg,#101f38 0%,#1b3a63 60%,#24487c 100%);padding:12px 20px 11px">
      <div style="font-size:16.5px;font-weight:800;letter-spacing:2px;color:#f2d488"><span style="border-left:5px solid #d9b45b;padding-left:12px">${opts.title || (todayMD() + "应付账款日通报")}</span></div>
    </div>
    <div style="background:#d9b45b;height:3px"></div>
    <div style="padding:18px 22px 20px">${blocks}</div>
  </div>`;
}
/* 欠费回收通报·上半部付款指标描述（①报账金额 ②完成报账占比 ③当日提交——去掉④无欠费项，因本通报无该列） */
function hkDescSpecs() {
  const rt = rtodayLabel();
  return [
    { key: "rep", ratio: false, lines: [`已提交报账金额较高的是：`, `已提交报账金额较低的是：`] },
    { key: "done", ratio: true, lines: [`完成报账占比较高的是：`, `完成报账占比较低的是：`] },
    { key: "rtoday", ratio: false, lines: [`${rt}较高的是：`, `${rt}较低的是：`] },
  ];
}
/* 欠费回收通报·下半部「M月D日欠费回款日通报」：①承诺回款金额 ②当前累计回收欠费金额 ③完成比例，各列前三/后三（复用 buildDescCard） */
function hkRecvSpecs() {
  return [
    { key: "commit", ratio: false, lines: [`承诺年底回款金额较高的是：`, `承诺年底回款金额较低的是：`] },
    { key: "cum", ratio: false, lines: [`当前累计回收欠费金额较高的是：`, `当前累计回收欠费金额较低的是：`] },
    { key: "hkratio", ratio: true, lines: [`欠费回收完成比例较高的是：`, `欠费回收完成比例较低的是：`] },
  ];
}
/* 1218排摸12月支付金额（2026-12-18 用户指定）：压降分类清单「12月拟支付金额」列(pay−c6，剔除退收核减)
   按项目编号 join 台账（r.id），只计台账内项目（用户规则：不在清单中的忽略），区县按台账行区县归属。 */
function surveyByDistrict() {
  const CLS = window.__CLS_LIST || [];
  const byId = new Map();
  for (const c of CLS) byId.set(c.id, c);
  const out = {};
  const seen = new Set();
  for (const r of DATA.rows) {
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    const c = byId.get(r.id);
    if (!c) continue;
    const k = r.d;
    out[k] = Math.round(((out[k] || 0) + ((c.pay || 0) - (c.c6 || 0))) * 100) / 100;
  }
  return out;
}
/* 台账区县聚合 + 1218排摸金额 + 富化（done=完成报账占比，分母=survey，2026-12-18 用户指定；旧分母 plw 已弃用） */
function payAggs() {
  const survey = surveyByDistrict();
  return districtAgg(DATA.rows).map(a => ({ ...a, survey: survey[a.k] || 0 })).map(enrichAgg);
}
/* 台账区县聚合 + 欠费回收三列（commit/cum/hkratio；survey 已由 payAggs 并入），欠费汇总表与描述卡共用 */
function hkAllAggs() {
  const hkAgg = hkAggByDistrict(DATA.rows);
  return payAggs().map(a => {
    const h = hkAgg[a.k] || {};
    return { ...a, commit: h.commit || 0, cum: h.cum || 0, hkratio: h.hkratio != null ? h.hkratio : null };
  });
}
/* 欠费回收通报·区县指标表：左7列同付款通报，右3列换为 承诺回款/当前累计回款/完成比例 */
function buildSummaryCardHk(cardW) {
  const W = 1e4;
  const TOP = "background:#dff3e7;color:#0b6b39;font-weight:700", BOT = "background:#fceaea;color:#a5342a;font-weight:700";
  const TD = "padding:6px 9px;border-bottom:1px solid #e9edf3;text-align:right;font-variant-numeric:tabular-nums;color:#1c2a42;font-size:13px";
  const SD = ";border-left:1px solid #e0d6bd";
  const RANK = ["bal", "endNov", "plw", "survey", "rep", "done", "rtoday", "commit", "cum", "hkratio"];
  const NEG = new Set(["bal", "endNov"]); // 余额类列：数值越大越差（越大标红）
  const val = x => x == null ? -1e18 : x;
  const allAggs = hkAllAggs();
  const unk = allAggs.find(a => a.k === "未知");
  const hsk = repState.hksort || "commit";
  const aggs = allAggs.filter(a => a.k !== "未知").sort((x, y) => val(y[hsk]) - val(x[hsk]));
  const tot = { k: "总计", n: DATA.rows.length, bal: 0, endNov: 0, plw: 0, rep: 0, rtoday: 0, scan: 0, srep: 0, commit: 0, cum: 0, survey: 0 };
  for (const a of allAggs) { tot.bal += a.bal; tot.endNov += a.endNov; tot.plw += a.plw; tot.rep += a.rep; tot.rtoday += a.rtoday; tot.scan += a.scan; tot.srep += a.srep; tot.commit += a.commit; tot.cum += a.cum; tot.survey += a.survey; }
  const total = enrichAgg(tot);
  total.hkratio = tot.commit > 0 ? tot.cum / tot.commit * 100 : null;
  const cells = {};
  for (const mk of RANK) {
    const { top, bot } = rankSplit(aggs, mk, NEG.has(mk));
    const st = new Array(aggs.length).fill("");
    aggs.forEach((_, i) => { if (bot.has(i)) st[i] = BOT; else if (top.has(i)) st[i] = TOP; });
    cells[mk] = st;
  }
  const num = (mk, i, v, bold, sep) => `<td style="${TD};${(cells[mk] || [])[i] || ""}${sep ? SD : ""}${bold ? ";font-weight:700" : ""}">${fmt2(v / W)}</td>`;
  const pct = (mk, i, v, bold, sep) => `<td style="${TD};${(cells[mk] || [])[i] || ""}${sep ? SD : ""}${bold ? ";font-weight:700" : ""}">${pct2(v == null ? null : Math.min(v, 100)) || "—"}</td>`;
  const GTD = "padding:7px 10px;border-top:2px solid #c9a24a;border-bottom:none;text-align:right;font-variant-numeric:tabular-nums;color:#1c2a42;font-size:13px;font-weight:700";
  const bodyRows = aggs.map((a, i) =>
    `<tr style="background:${i % 2 ? "#f8fafd" : "#fff"}"><td style="padding:6px 9px;border-bottom:1px solid #e9edf3;text-align:left;font-weight:700;color:#14294b">${esc(dname(a.k))}</td>` +
    num("bal", i, a.bal, 0, 1) + num("endNov", i, a.endNov) + num("plw", i, a.plw) + num("survey", i, a.survey) +
    num("rep", i, a.rep) + pct("done", i, a.done) + num("rtoday", i, a.rtoday) +
    num("commit", i, a.commit, 0, 1) + num("cum", i, a.cum) + `<td style="${TD};${(cells["hkratio"] || [])[i] || ""}">${pct2(a.hkratio) || "—"}</td>` + `</tr>`).join("") +
    (unk ? `<tr style="background:#f8fafd"><td style="padding:6px 9px;border-bottom:1px solid #e9edf3;text-align:left;font-weight:700;color:#5c7192">无信息</td>` +
      `<td style="${TD}${SD}">${fmt2(unk.bal / W)}</td><td style="${TD}">${fmt2(unk.endNov / W)}</td>` +
      `<td style="${TD}">—</td><td style="${TD}">—</td><td style="${TD}">—</td><td style="${TD}">—</td><td style="${TD}">—</td>` +
      `<td style="${TD}${SD}">—</td><td style="${TD}">—</td><td style="${TD}">—</td></tr>` : "") +
    `<tr style="background:linear-gradient(#f8f1de,#f2e6c8)"><td style="${GTD.replace("text-align:right", "text-align:left")};color:#5b420f">总计</td>` +
    `<td style="${GTD}${SD}">${fmt2(total.bal / W)}</td><td style="${GTD}">${fmt2(total.endNov / W)}</td><td style="${GTD}">${fmt2(total.plw / W)}</td>` +
    `<td style="${GTD}">${fmt2(total.survey / W)}</td><td style="${GTD}">${fmt2(total.rep / W)}</td><td style="${GTD}">${pct2(Math.min(total.done, 100))}</td>` +
    `<td style="${GTD}">${fmt2(total.rtoday / W)}</td>` +
    `<td style="${GTD}${SD}">${fmt2(total.commit / W)}</td><td style="${GTD}">${fmt2(total.cum / W)}</td><td style="${GTD}">${pct2(total.hkratio) || "—"}</td></tr>`;
  const THG = "padding:7px 8px;background:linear-gradient(#f4ead2,#eee0c0);color:#5b420f;font-weight:800;text-align:center;font-size:12.5px;letter-spacing:1px;border-bottom:1px solid #d8c690";
  const TH = "padding:7px 8px;background:#f7f2e4;color:#5b420f;font-weight:700;text-align:right;font-size:12px;line-height:1.4;border-bottom:2px solid #d8c690";
  const cut2 = repCutStr();
  return `<div class="rep-inner" id="repTableCard" style="width:${cardW || 1360}px;background:#fff;color:#1c2a42;border:1px solid #c9d3e2;border-radius:14px;overflow:hidden;font-family:'Microsoft YaHei','PingFang SC',sans-serif;box-shadow:0 6px 24px rgba(20,41,75,.12)">
    <div style="background:linear-gradient(120deg,#101f38 0%,#1b3a63 60%,#24487c 100%);padding:13px 22px 12px">
      <div style="display:flex;justify-content:space-between;align-items:baseline">
        <div style="font-size:20px;font-weight:800;letter-spacing:3px;color:#f2d488"><span style="border-left:5px solid #d9b45b;padding-left:12px">应付账款压降专项攻坚 · 欠费回收通报</span></div>
        <div style="font-size:14px;font-weight:700;color:#c9d9f0">${todayStr()}</div>
      </div>
    </div>
    <div style="background:#d9b45b;height:3px"></div>
    <div style="padding:8px 22px 12px">
      <table style="width:100%;border-collapse:collapse;table-layout:fixed">
        <colgroup><col style="width:84px"><col><col><col><col><col><col><col><col><col></colgroup>
        <thead>
          <tr><th rowspan="2" style="${TH};text-align:left">区县</th>
              <th colspan="7" style="${THG}${SD}">全部项目（万元）</th>
              <th colspan="3" style="${THG}${SD}">欠费回收（万元）</th></tr>
          <tr><th style="${TH}${SD}">当前应付账款<br>挂账总额</th><th style="${TH}">11月底应付账款<br>挂账总额</th><th style="${TH}">调度会承诺<br>12月支付金额</th><th style="${TH}">1218排摸<br>12月支付金额</th><th style="${TH}">流程中/已支付<br>报账金额</th><th style="${TH}">完成报账<br>占比</th><th style="${TH}">${rtodayHeader()}</th>
              <th style="${TH}${SD}">承诺年底<br>回款金额</th><th style="${TH}">当前累计<br>回款金额</th><th style="${TH}">欠费回收<br>完成比例</th></tr>
        </thead>
        <tbody>${bodyRows}</tbody>
      </table>
    </div>
    <div style="padding:10px 22px 12px;background:#f7f9fc;border-top:1px solid #e5eaf2;font-size:12px;color:#5c7192">【排名口径：<b style="color:#14294b">${esc(hkSortLabel())}（从高到低）</b> · 应付挂账数据截至 ${esc(fmtCutoff())}${cut2 ? ` · 报账数据截至 ${cut2}` : ""}${hkCutStr() ? ` · 欠费回收数据截至 ${hkCutStr()}` : ""} · 每项指标<span style="color:#0b6b39;font-weight:700">前三绿色</span>、<span style="color:#a5342a;font-weight:700">后三浅红</span>】</div>
  </div>`;
}
function buildSummaryCard(cardW) {
  const W = 1e4;
  const TOP = "background:#dff3e7;color:#0b6b39;font-weight:700", BOT = "background:#fceaea;color:#a5342a;font-weight:700";
  const TD = "padding:6px 9px;border-bottom:1px solid #e9edf3;text-align:right;font-variant-numeric:tabular-nums;color:#1c2a42;font-size:13px";
  const SD = ";border-left:1px solid #e0d6bd";
  const RANK = ["bal", "endNov", "plw", "survey", "rep", "done", "rtoday", "scan", "srep", "sdone"];
  const NEG = new Set(["bal", "endNov", "scan"]); // 余额类列：数值越大越差（越大标红）
  const enrich = enrichAgg;
  const val = x => x == null ? -1e18 : x;
  const allAggs = payAggs();
  const unk = allAggs.find(a => a.k === "未知");
  const aggs = allAggs.filter(a => a.k !== "未知")
    .sort((x, y) => val(y[repState.sort]) - val(x[repState.sort]));
  const tot = { k: "总计", n: DATA.rows.length, bal: 0, endNov: 0, plw: 0, rep: 0, rtoday: 0, scan: 0, srep: 0, survey: 0 };
  for (const a of allAggs) { tot.bal += a.bal; tot.endNov += a.endNov; tot.plw += a.plw; tot.rep += a.rep; tot.rtoday += a.rtoday; tot.scan += a.scan; tot.srep += a.srep; tot.survey += a.survey; }
  const total = enrich(tot);
  const cells = {};
  for (const mk of RANK) {
    const { top, bot } = rankSplit(aggs, mk, NEG.has(mk));
    const st = new Array(aggs.length).fill("");
    aggs.forEach((_, i) => { if (bot.has(i)) st[i] = BOT; else if (top.has(i)) st[i] = TOP; });
    cells[mk] = st;
  }
  const num = (mk, i, v, bold, sep) => `<td style="${TD};${(cells[mk] || [])[i] || ""}${sep ? SD : ""}${bold ? ";font-weight:700" : ""}">${fmt2(v / W)}</td>`;
  const pct = (mk, i, v, bold, sep) => `<td style="${TD};${(cells[mk] || [])[i] || ""}${sep ? SD : ""}${bold ? ";font-weight:700" : ""}">${pct2(v == null ? null : Math.min(v, 100)) || "—"}</td>`;
  const GTD = "padding:7px 10px;border-top:2px solid #c9a24a;border-bottom:none;text-align:right;font-variant-numeric:tabular-nums;color:#1c2a42;font-size:13px;font-weight:700";
  const bodyRows = aggs.map((a, i) =>
    `<tr style="background:${i % 2 ? "#f8fafd" : "#fff"}"><td style="padding:6px 9px;border-bottom:1px solid #e9edf3;text-align:left;font-weight:700;color:#14294b">${esc(dname(a.k))}</td>` +
    num("bal", i, a.bal, 0, 1) + num("endNov", i, a.endNov) + num("plw", i, a.plw) + num("survey", i, a.survey) +
    num("rep", i, a.rep) + pct("done", i, a.done) + num("rtoday", i, a.rtoday) +
    num("scan", i, a.scan, 0, 1) + num("srep", i, a.srep) + pct("sdone", i, a.sdone) + `</tr>`).join("") +
    (unk ? `<tr style="background:#f8fafd"><td style="padding:6px 9px;border-bottom:1px solid #e9edf3;text-align:left;font-weight:700;color:#5c7192">无信息</td>` +
      `<td style="${TD}${SD}">${fmt2(unk.bal / W)}</td><td style="${TD}">${fmt2(unk.endNov / W)}</td>` +
      `<td style="${TD}">—</td><td style="${TD}">—</td><td style="${TD}">—</td><td style="${TD}">—</td><td style="${TD}">—</td>` +
      `<td style="${TD}${SD}">${fmt2(unk.scan / W)}</td><td style="${TD}">—</td><td style="${TD}">—</td></tr>` : "") +
    `<tr style="background:linear-gradient(#f8f1de,#f2e6c8)"><td style="${GTD.replace("text-align:right", "text-align:left")};color:#5b420f">总计</td>` +
    `<td style="${GTD}${SD}">${fmt2(total.bal / W)}</td><td style="${GTD}">${fmt2(total.endNov / W)}</td><td style="${GTD}">${fmt2(total.plw / W)}</td>` +
    `<td style="${GTD}">${fmt2(total.survey / W)}</td><td style="${GTD}">${fmt2(total.rep / W)}</td><td style="${GTD}">${pct2(Math.min(total.done, 100))}</td>` +
    `<td style="${GTD}">${fmt2(total.rtoday / W)}</td>` +
    `<td style="${GTD}${SD}">${fmt2(total.scan / W)}</td><td style="${GTD}">${fmt2(total.srep / W)}</td><td style="${GTD}">${pct2(Math.min(total.sdone, 100))}</td></tr>`;
  const rpt = (DATA.meta && DATA.meta.report) || null;
  const outNote = rpt && rpt.out_docs
    ? ` · ${rpt.out_docs} 笔共 ${fmt2(rpt.out_total / W)} 万元报账单不在台账项目内` : "";
  const unkNote = unk ? ` · “无信息”为 ${unk.n} 个台账未标注区县的项目（计入总计）` : "";
  const sortLabel = repState.sort === "rtoday" ? rtodayLabel() : (REP_METRICS.find(m => m[0] === repState.sort) || ["", ""])[1];
  const cut2 = repCutStr();
  const nameOf = a => esc(dname(a.k));
  const lists = {};
  for (const mk of RANK) {
    const st = cells[mk] || [];
    let g = [], r = [];
    aggs.forEach((a, i) => { if (st[i].includes("#dff3e7")) g.push([nameOf(a), a[mk]]); else if (st[i].includes("#fceaea")) r.push([nameOf(a), a[mk]]); });
    if (!g.length || !r.length) {
      const asc = NEG.has(mk) ? [...aggs].sort((x, y) => val(x[mk]) - val(y[mk])) : [...aggs].sort((x, y) => val(y[mk]) - val(x[mk]));
      if (!g.length) g = asc.slice(0, 3).map(a => [nameOf(a), a[mk]]);
      if (!r.length) r = asc.slice(-3).map(a => [nameOf(a), a[mk]]);
    }
    const cmpBest = NEG.has(mk) ? (x, y) => val(x[1]) - val(y[1]) : (x, y) => val(y[1]) - val(x[1]);
    g.sort(cmpBest); r.sort((x, y) => -cmpBest(x, y));
    lists[mk] = { g: g.map(p => p[0]), r: r.map(p => p[0]) };
  }
  const green = ns => ns.map(n => `<b style="color:#0b6b39">${n}</b>`).join("、");
  const redn = ns => ns.map(n => `<b style="color:#a5342a">${n}</b>`).join("、");
  const THG = "padding:7px 8px;background:linear-gradient(#f4ead2,#eee0c0);color:#5b420f;font-weight:800;text-align:center;font-size:12.5px;letter-spacing:1px;border-bottom:1px solid #d8c690";
  const TH = "padding:7px 8px;background:#f7f2e4;color:#5b420f;font-weight:700;text-align:right;font-size:12px;line-height:1.4;border-bottom:2px solid #d8c690";
  const cw = "width:10%";
  return `<div class="rep-inner" id="repTableCard" style="width:${cardW || 1360}px;background:#fff;color:#1c2a42;border:1px solid #c9d3e2;border-radius:14px;overflow:hidden;font-family:'Microsoft YaHei','PingFang SC',sans-serif;box-shadow:0 6px 24px rgba(20,41,75,.12)">
    <div style="background:linear-gradient(120deg,#101f38 0%,#1b3a63 60%,#24487c 100%);padding:13px 22px 12px">
      <div style="display:flex;justify-content:space-between;align-items:baseline">
        <div style="font-size:20px;font-weight:800;letter-spacing:3px;color:#f2d488"><span style="border-left:5px solid #d9b45b;padding-left:12px">应付账款压降专项攻坚 · 每日通报</span></div>
        <div style="font-size:14px;font-weight:700;color:#c9d9f0">${todayStr()}</div>
      </div>
    </div>
    <div style="background:#d9b45b;height:3px"></div>
    <div style="padding:8px 22px 12px">
      <table style="width:100%;border-collapse:collapse;table-layout:fixed">
        <colgroup><col style="width:84px"><col><col><col><col><col><col><col><col><col><col></colgroup>
        <thead>
          <tr><th rowspan="2" style="${TH};text-align:left">区县</th>
              <th colspan="7" style="${THG}${SD}">全部项目（万元）</th>
              <th colspan="3" style="${THG}${SD}">无欠费且已达付款条件项目（万元）</th></tr>
          <tr><th style="${TH}${SD}">当前应付账款<br>挂账总额</th><th style="${TH}">11月底应付账款<br>挂账总额</th><th style="${TH}">调度会承诺<br>12月支付金额</th><th style="${TH}">1218排摸<br>12月支付金额</th><th style="${TH}">流程中/已支付<br>报账金额</th><th style="${TH}">完成报账<br>占比</th><th style="${TH}">${rtodayHeader()}</th>
              <th style="${TH}${SD}">达付款条件无欠费<br>应付账款金额</th><th style="${TH}">流程中/已支付<br>报账金额</th><th style="${TH}">完成报账<br>占比</th></tr>
        </thead>
        <tbody>${bodyRows}</tbody>
      </table>
    </div>
    <div style="padding:10px 22px 12px;background:#f7f9fc;border-top:1px solid #e5eaf2;font-size:12px;color:#5c7192">【排名口径：<b style="color:#14294b">${sortLabel}（从高到低）</b> · 应付挂账数据截至 ${esc(fmtCutoff())}${cut2 ? ` · 报账数据截至 ${cut2}` : ""} · 每项指标<span style="color:#0b6b39;font-weight:700">前三绿色</span>、<span style="color:#a5342a;font-weight:700">后三浅红</span>】</div>
  </div>`;
}
function renderReport() {
  const body = $("#repBody");
  const bar = document.querySelector(".repbar");
  const tabs = document.querySelector(".rep-tabs");
  if (tabs) { tabs.style.display = ""; tabs.querySelectorAll(".rep-tab").forEach(b => { b.style.display = ""; b.classList.toggle("active", b.dataset.tab === repState.tab); }); }
  if (repState.tab === "hk") {
    if (bar) bar.style.display = "none";  // 「通报对象」行仅付款通报有意义；关闭按钮已移至选项卡行右侧
    const boxRk = document.querySelector("#reportModal .reportbox");
    if (boxRk) boxRk.style.width = "min(1780px,97vw)";
    const descWrap = `<div id="repDescWrap" style="display:flex;flex-direction:column;gap:16px;width:470px">` +
      buildDescCard(payAggs(), { specs: hkDescSpecs() }) +
      buildDescCard(hkAllAggs(), { specs: hkRecvSpecs(), title: todayMD() + "欠费回款日通报", id: "repDescCardHk" }) + `</div>`;
    const optsHk = HK_METRICS.map(([k, l]) => `<option value="${k}"${(repState.hksort || "commit") === k ? " selected" : ""}>${k === "rtoday" ? rtodayLabel() : l}</option>`).join("");
    body.innerHTML = `<div id="repPairWrap" style="display:flex;gap:16px;align-items:flex-start;justify-content:center;flex-wrap:wrap">` + buildSummaryCardHk(1230) + descWrap + `</div>` +
      `<div style="display:flex;justify-content:space-between;align-items:center;margin-top:8px;gap:10px;flex-wrap:wrap">` +
      `<span style="font-size:13px;color:var(--muted)">区县排名口径：<select id="repSortHk" class="repsel">${optsHk}</select></span>` +
      `<span style="display:flex;gap:10px;flex-wrap:wrap;justify-content:flex-end"><button class="ghostbtn savepng" data-label="汇总指标表" data-target="#repTableCard" type="button">⬇ 保存指标表格图片</button><button class="ghostbtn savepng" data-label="日通报描述" data-target="#repDescWrap" type="button">⬇ 保存通报描述图片</button><button class="ghostbtn savepng" data-label="合并大图" data-target="#repPairWrap" type="button">⬇ 保存合并大图</button></span></div>`;
    const selHk = $("#repSortHk");
    if (selHk) selHk.addEventListener("change", () => { repState.hksort = selHk.value; renderReport(); });
    body.querySelectorAll(".savepng").forEach(b => b.addEventListener("click", () => {
      const cardWrap = b.closest(".rep-card");
      const inner = (b.dataset.target && $(b.dataset.target)) || (cardWrap ? cardWrap.querySelector(".rep-inner") : $("#repBody .rep-inner"));
      cardToPng(inner, url => { const a = document.createElement("a"); a.href = url; a.download = `每日通报_${b.dataset.label}_${todayStr()}.png`; a.click(); });
    }));
    repFade(body);
    return;
  }
  if (bar) bar.style.display = repState.mode === "TABLE" ? "none" : "";  // 「通报对象」仅全市/分区县模式需要
  const boxR = document.querySelector("#reportModal .reportbox");
  if (boxR) boxR.style.width = repState.mode === "TABLE" ? "min(1780px,97vw)" : "";
  if (repState.mode === "TABLE") {
    const wide = true;
    const opts = REP_METRICS.map(([k, l]) => `<option value="${k}"${repState.sort === k ? " selected" : ""}>${k === "rtoday" ? rtodayLabel() : l}</option>`).join("");
    const btns = wide
      ? `<span style="display:flex;gap:10px;flex-wrap:wrap;justify-content:flex-end"><button class="ghostbtn savepng" data-label="汇总指标表" data-target="#repTableCard" type="button">⬇ 保存指标表格图片</button><button class="ghostbtn savepng" data-label="日通报描述" data-target="#repDescCard" type="button">⬇ 保存通报描述图片</button><button class="ghostbtn savepng" data-label="合并大图" data-target="#repPairWrap" type="button">⬇ 保存合并大图</button></span>`
      : `<button class="ghostbtn savepng" data-label="汇总通报" type="button">⬇ 保存高清图片</button>`;
    const cards = wide
      ? `<div id="repPairWrap" style="display:flex;gap:16px;align-items:flex-start;justify-content:center;flex-wrap:wrap">` + buildSummaryCard(1230) + buildDescCard(payAggs()) + `</div>`
      : buildSummaryCard();
    body.innerHTML = cards + `<div style="display:flex;justify-content:space-between;align-items:center;margin-top:8px">
      <span style="font-size:13px;color:var(--muted)">区县排名口径：<select id="repSort" class="repsel">${opts}</select></span>
      ${btns}</div>`;
    const sel2 = $("#repSort");
    if (sel2) sel2.addEventListener("change", () => { repState.sort = sel2.value; renderReport(); });
  } else if (repState.mode === "ALL") {
    body.innerHTML = DATA.districts.map(d =>
      buildCard(dname(d.name), DATA.rows.filter(r => r.d === d.name))).join("");
  } else {
    const rows = repState.mode === "" ? DATA.rows : DATA.rows.filter(r => r.d === repState.mode);
    body.innerHTML = buildCard(repState.mode === "" ? "全市合计" : dname(repState.mode), rows);
  }
  body.querySelectorAll(".savepng").forEach(b => b.addEventListener("click", () => {
    const cardWrap = b.closest(".rep-card");
    const inner = (b.dataset.target && $(b.dataset.target)) || (cardWrap ? cardWrap.querySelector(".rep-inner") : $("#repBody .rep-inner"));
    cardToPng(inner, url => {
      const a = document.createElement("a");
      a.href = url;
      a.download = `每日通报_${b.dataset.label}_${todayStr()}.png`;
      a.click();
    });
  }));
  repFade(body);
}

function openReport() {
  const sel = $("#repSel");
  sel.innerHTML = '<option value="TABLE">汇总通报表（区县排名）</option><option value="">全市合计</option><option value="ALL">全部区县（逐个生成）</option>' +
    DATA.districts.map(d => `<option value="${esc(d.name)}">${esc(dname(d.name))}</option>`).join("");
  sel.value = "TABLE";
  repState.mode = sel.value;
  renderReport();
  $("#reportModal").classList.remove("hidden");
}
function closeReport() { $("#reportModal").classList.add("hidden"); }

/* ================= 数据版本存档（IndexedDB）+ 版本对比 ================= */
let VERSIONS = [];        // [{vkey, src, saved, base?, repcut, data:{meta,kpi,counts,districts,stages,types,rows}}]
let curVersion = "";
let SAVE_T = 0;
const VHEAVY = ["district_map", "name_fill", "pm_map", "note_map", "plw_map", "report_map"];
function lightMeta(m) { if (!m) return {}; const o = {}; for (const k in m) if (!VHEAVY.includes(k)) o[k] = m[k]; return o; }
function idbOpen() {
  return new Promise(res => {
    let rq; try { rq = indexedDB.open("ap-cockpit-versions", 1); } catch (e) { return res(null); }
    rq.onupgradeneeded = e => { const db = e.target.result; if (!db.objectStoreNames.contains("versions")) db.createObjectStore("versions", { keyPath: "vkey" }); };
    rq.onsuccess = () => res(rq.result);
    rq.onerror = () => res(null);
  });
}
async function idbAll() {
  const db = await idbOpen(); if (!db) return [];
  return new Promise(res => { try { const rq = db.transaction("versions", "readonly").objectStore("versions").getAll(); rq.onsuccess = () => res(rq.result || []); rq.onerror = () => res([]); } catch (e) { res([]); } });
}
async function idbPut(rec) {
  const db = await idbOpen(); if (!db) return false;
  return new Promise(res => { try { const tx = db.transaction("versions", "readwrite"); tx.objectStore("versions").put(rec); tx.oncomplete = () => res(true); tx.onerror = () => res(false); } catch (e) { res(false); } });
}
function cutoffKey(meta) {
  const m = String((meta && meta.file) || "").match(/(20\d{2})(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : "";
}
function scheduleSave() {
  if (!window.__INITIAL_DATA__ || !DATA) return;
  if (window.__AP_NO_VERSIONS) return;  // 无状态版：不写版本存档，上传只在当前会话生效
  clearTimeout(SAVE_T);
  SAVE_T = setTimeout(saveVersionNow, 500);
}
function baselineRec() {
  const D = window.__INITIAL_DATA__;
  const baseKey = cutoffKey(D.meta) || "内置基准";
  const snap = window.__BASE_SNAP || { rows: D.rows.map(r => Object.assign({}, r)), repcut: window.__EMBED_REPCUT || "" };
  return { vkey: baseKey, src: (D.meta && D.meta.file) || "内置基准",
    saved: "", base: 1, repcut: snap.repcut || window.__EMBED_REPCUT || "",
    data: Object.assign({}, D, { meta: lightMeta(D.meta), rows: snap.rows.map(r => Object.assign({}, r)) }) };
}
async function saveVersionNow() {
  try {
    const vkey = cutoffKey(DATA.meta) || new Date().toISOString().slice(0, 10);
    const rec = { vkey, src: (DATA.meta && DATA.meta.file) || "上传数据", saved: new Date().toLocaleString("zh-CN"), repcut: REPCUT || "",
      data: Object.assign({}, DATA, { meta: lightMeta(DATA.meta) }) };
    if (!await idbPut(rec)) return;
    VERSIONS = (await idbAll()).sort((a, b) => a.vkey < b.vkey ? -1 : 1);
    const bk = cutoffKey(window.__INITIAL_DATA__.meta) || "内置基准";
    if (!VERSIONS.some(v => v.vkey === bk)) VERSIONS.push(baselineRec());
    VERSIONS.sort((a, b) => a.vkey < b.vkey ? -1 : 1);
    curVersion = vkey; refreshVerSel();
  } catch (e) {}
}
async function initVersions() {
  if (!window.__INITIAL_DATA__) return;
  if (window.__AP_NO_VERSIONS) {  // 无状态版：隐藏版本控件，刷新即回出厂数据
    ["verSel", "btnCompare"].forEach(id => { const el = document.getElementById(id); if (el) el.style.display = "none"; });
    return;
  }
  VERSIONS = (await idbAll()).sort((a, b) => a.vkey < b.vkey ? -1 : 1);
  const baseKey = cutoffKey(window.__INITIAL_DATA__.meta) || "内置基准";
  if (!VERSIONS.some(v => v.vkey === baseKey)) VERSIONS.push(baselineRec());
  VERSIONS.sort((a, b) => a.vkey < b.vkey ? -1 : 1);
  const latest = VERSIONS[VERSIONS.length - 1];
  curVersion = latest.vkey;
  if (!latest.base) { DATA = latest.data; REPCUT = latest.repcut || REPCUT; applyExtra(); applyNotes(); applyMasterFill(); backfillToday(); initDistOptions(); renderAll(); }
  refreshVerSel();
  if (!latest.base && !window.__AP_QUIET_TOASTS) toast(`已自动载入最近上传版本：${latest.vkey}`);
}
function refreshVerSel() {
  const sel = $("#verSel"); if (!sel) return;
  sel.innerHTML = VERSIONS.map(v => `<option value="${esc(v.vkey)}"${v.vkey === curVersion ? " selected" : ""}>${esc(v.vkey)}${v.base ? "（基准）" : ""}</option>`).join("");
  sel.disabled = VERSIONS.length < 2;
}
function activateVersion(vkey) {
  const rec = VERSIONS.find(v => v.vkey === vkey); if (!rec) return;
  DATA = rec.data; REPCUT = rec.repcut || ""; curVersion = vkey;
  { const cm = window.__PLW_FALLBACK || {}, seen = new Set();
    DATA.rows.forEach(r => { if (MANUAL.plw.has(r.id)) return; const v = cm[r.id];
      if (v && !seen.has(r.id)) { seen.add(r.id); r.plw = normPlw(v[1]); r.dec = !!v[0]; }
      else { r.plw = 0; if (!v) r.dec = false; } }); }
  applyExtra();
  applyNotes();
  applyMasterFill();
  backfillToday();   // 旧快照无当日字段：仅回填当日列，rep 保持快照时点值
  view.dist = null; state.shown = 80;
  initDistOptions(); renderAll();
}
/* ---- 版本对比卡 ---- */
let cmpState = { a: "", b: "", sort: "dbal" };
function cmpData(vkey) { const v = VERSIONS.find(x => x.vkey === vkey); if (v && v.data && v.data.rows) { const cm = window.__PLW_FALLBACK || {}, seen = new Set(); v.data.rows.forEach(r => { if (MANUAL.plw.has(r.id)) { r.plw = normPlw(r.plw); return; } const t = cm[r.id]; if (t && !seen.has(r.id)) { seen.add(r.id); r.plw = normPlw(t[1]); } else r.plw = 0; }); } return v ? v.data : { rows: [] }; }
function openCompare() {
  if (VERSIONS.length < 2) { toast("版本对比需要至少两个数据版本：上传新数据表后会自动存档版本"); return; }
  { const bxC = document.querySelector("#reportModal .reportbox"); if (bxC) bxC.style.width = ""; }
  if (!cmpState.a || !cmpState.b || !VERSIONS.some(v => v.vkey === cmpState.a) || !VERSIONS.some(v => v.vkey === cmpState.b)) {
    cmpState.a = VERSIONS[0].vkey; cmpState.b = VERSIONS[VERSIONS.length - 1].vkey;
    if (cmpState.a === cmpState.b) cmpState.a = VERSIONS[VERSIONS.length - 2].vkey;
  }
  renderCompare();
  $("#reportModal").classList.remove("hidden");
}
function cmpOpts(sel) { return VERSIONS.map(v => `<option value="${esc(v.vkey)}"${v.vkey === sel ? " selected" : ""}>${esc(v.vkey)}${v.base ? "（基准）" : ""}</option>`).join(""); }
function renderCompare() {
  const body = $("#repBody");
  const bar = document.querySelector(".repbar");
  const tabsC = document.querySelector(".rep-tabs"); if (tabsC) { tabsC.style.display = ""; tabsC.querySelectorAll(".rep-tab").forEach(b => b.style.display = "none"); }  // 版本对比隐藏选项卡按钮但保留关闭按钮
  if (bar) bar.style.display = "none";
  body.innerHTML = buildCompareCard() + `<div style="display:flex;justify-content:space-between;align-items:center;margin-top:10px;gap:12px;background:#f7f9fc;border:1px solid #e5eaf2;border-radius:10px;padding:9px 14px">
    <span style="font-size:13px;color:#33445f;display:flex;align-items:center;gap:8px;flex-wrap:wrap"><b>对比版本A</b> <select id="cmpA" style="padding:6px 9px;font-size:13px;border:1px solid #c9d3e2;border-radius:7px;background:#fff">${cmpOpts(cmpState.a)}</select><span style="color:#8fa3c0">→</span><b>对比版本B</b> <select id="cmpB" style="padding:6px 9px;font-size:13px;border:1px solid #c9d3e2;border-radius:7px;background:#fff">${cmpOpts(cmpState.b)}</select><span style="margin-left:8px"><b>排序</b> <select id="cmpSort" style="padding:6px 9px;font-size:13px;border:1px solid #c9d3e2;border-radius:7px;background:#fff"><option value="dbal"${cmpState.sort === "dbal" ? " selected" : ""}>按挂账变化（压降在前）</option><option value="drep"${cmpState.sort === "drep" ? " selected" : ""}>按报账变化（增量在前）</option></select></span></span>
    <button class="ghostbtn savepng" type="button">⬇ 导出对比图片</button></div>`;
  $("#cmpA").addEventListener("change", e => { cmpState.a = e.target.value; renderCompare(); });
  $("#cmpB").addEventListener("change", e => { cmpState.b = e.target.value; renderCompare(); });
  $("#cmpSort").addEventListener("change", e => { cmpState.sort = e.target.value; renderCompare(); });
  body.querySelectorAll(".savepng").forEach(b => b.addEventListener("click", () => {
    const inner = $("#repBody .rep-inner");
    cardToPng(inner, url => { const a = document.createElement("a"); a.href = url; a.download = `版本对比_${cmpState.a}_${cmpState.b}_${todayStr()}.png`; a.click(); });
  }));
}
function buildCompareCard() {
  const W = 1e4;
  const TOP = "background:#dff3e7;color:#0b6b39;font-weight:700", BOT = "background:#fceaea;color:#a5342a;font-weight:700";
  const TD = "padding:6px 9px;border-bottom:1px solid #e9edf3;text-align:right;font-variant-numeric:tabular-nums;color:#1c2a42;font-size:13px";
  const SD = ";border-left:1px solid #e0d6bd";
  const GTD = "padding:7px 10px;border-top:2px solid #c9a24a;border-bottom:none;text-align:right;font-variant-numeric:tabular-nums;color:#1c2a42;font-size:13px;font-weight:700";
  const A = cmpData(cmpState.a), B = cmpData(cmpState.b);
  const aggA = new Map(districtAgg(A.rows).map(x => [x.k, x])), aggB = new Map(districtAgg(B.rows).map(x => [x.k, x]));
  const keys = [...new Set([...aggA.keys(), ...aggB.keys()])].filter(k => k !== "未知");
  const gv = (mp, k, f) => { const o = mp.get(k); return o ? f(o) : 0; };
  const rows = keys.map(k => {
    const balA = gv(aggA, k, x => x.bal), balB = gv(aggB, k, x => x.bal), repA = gv(aggA, k, x => x.rep), repB = gv(aggB, k, x => x.rep);
    return { k, balA, balB, repA, repB, dbal: balB - balA, drep: repB - repA };
  });
  rows.sort(cmpState.sort === "drep" ? (x, y) => y.drep - x.drep : (x, y) => x.dbal - y.dbal);
  const unkA = aggA.get("未知"), unkB = aggB.get("未知");
  const rank = (mk, asc) => { const uniq = [...new Set(rows.map(r => r[mk]))].sort(asc ? (a, b) => a - b : (a, b) => b - a);
    const st = {}; if (uniq.length >= 4) for (const r of rows) { const rk = uniq.indexOf(r[mk]); st[r.k] = rk >= uniq.length - 3 ? BOT : (rk < 3 ? TOP : ""); } return st; };
  const cBal = rank("dbal", true), cRep = rank("drep", false);
  const tot = { balA: 0, balB: 0, repA: 0, repB: 0 };
  for (const r of rows) for (const kk of Object.keys(tot)) tot[kk] += r[kk];
  if (unkA) { tot.balA += unkA.bal; tot.repA += unkA.rep; }
  if (unkB) { tot.balB += unkB.bal; tot.repB += unkB.rep; }
  const num = v => fmt2(v / W);
  const sg = v => (v > 0 ? "+" : "") + fmt2(v / W);
  const td = (v, style, sep) => `<td style="${TD}${sep ? SD : ""}${style ? ";" + style : ""}">${v}</td>`;
  const bodyRows = rows.map((r, i) => `<tr style="background:${i % 2 ? "#f8fafd" : "#fff"}">` +
    `<td style="padding:6px 9px;border-bottom:1px solid #e9edf3;text-align:left;font-weight:700;color:#14294b">${esc(dname(r.k))}</td>` +
    td(num(r.balA), "", 1) + td(num(r.balB)) + td(sg(r.dbal), cBal[r.k]) +
    td(num(r.repA), "", 1) + td(num(r.repB)) + td(sg(r.drep), cRep[r.k]) + "</tr>").join("");
  const uA = unkA || { bal: 0, rep: 0 }, uB = unkB || { bal: 0, rep: 0 };
  const unkRow = (unkA || unkB) ? `<tr style="background:#f8fafd"><td style="padding:6px 9px;border-bottom:1px solid #e9edf3;text-align:left;font-weight:700;color:#14294b">无信息</td>` +
    td(num(uA.bal), "", 1) + td(num(uB.bal)) + td(sg(uB.bal - uA.bal)) +
    td(num(uA.rep), "", 1) + td(num(uB.rep)) + td(sg(uB.rep - uA.rep)) + "</tr>" : "";
  const totRow = `<tr style="background:linear-gradient(90deg,#f8f1de,#f2e6c8)"><td style="padding:7px 10px;border-top:2px solid #c9a24a;border-bottom:none;color:#1c2a42;font-weight:800;letter-spacing:1px">总计</td>` +
    `<td style="${GTD}${SD}">${num(tot.balA)}</td><td style="${GTD}">${num(tot.balB)}</td><td style="${GTD}">${sg(tot.balB - tot.balA)}</td>` +
    `<td style="${GTD}${SD}">${num(tot.repA)}</td><td style="${GTD}">${num(tot.repB)}</td><td style="${GTD}">${sg(tot.repB - tot.repA)}</td></tr>`;
  const recA = VERSIONS.find(x => x.vkey === cmpState.a) || {}, recB = VERSIONS.find(x => x.vkey === cmpState.b) || {};
  const srcOf = r => esc(String(r.src || "").replace(/^（杭州）/, "").replace(/\.[^.]+$/, ""));
  const sA = String(cmpState.a).slice(5), sB = String(cmpState.b).slice(5);
  const days = (() => { const ta = Date.parse(cmpState.a), tb = Date.parse(cmpState.b); return isNaN(ta) || isNaN(tb) ? "" : Math.abs(Math.round((tb - ta) / 86400000)); })();
  const dBal = tot.balB - tot.balA, dRep = tot.repB - tot.repA;
  const GOOD = "#0b6b39", BAD = "#a5342a", NEU = "#5c7192";
  const cBalT = dBal < 0 ? GOOD : (dBal > 0 ? BAD : NEU), cRepT = dRep > 0 ? GOOD : (dRep < 0 ? BAD : NEU);
  const balNote = dBal < 0 ? "挂账净压降" : (dBal > 0 ? "挂账净增加" : "与版本A持平");
  const repNote = dRep > 0 ? "新增报账" : (dRep < 0 ? "报账减少" : "无新增报账");
  const stat = (lab, val, unit, col, note) => `<div style="flex:1;min-width:150px;border:1px solid #e6ebf3;border-radius:10px;padding:9px 14px;background:#fbfcfe">
      <div style="font-size:11.5px;color:#5c7192;letter-spacing:1px">${lab}</div>
      <div style="font-size:21px;font-weight:800;color:${col};font-variant-numeric:tabular-nums;margin-top:2px">${val}<span style="font-size:12px;font-weight:600;color:#5c7192"> ${unit}</span></div>
      <div style="font-size:11.5px;color:${col};margin-top:1px">${note}</div></div>`;
  const nzBal = rows.filter(r => r.dbal < 0).sort((x, y) => x.dbal - y.dbal);
  const upBal = rows.filter(r => r.dbal > 0).sort((x, y) => y.dbal - x.dbal);
  const nzRep = rows.filter(r => r.drep > 0).sort((x, y) => y.drep - x.drep);
  const nmV = (arr, key, sign) => arr.slice(0, 3).map(r => `<b style="color:${sign === "−" ? "#0b6b39" : key === "dbal" ? "#a5342a" : "#0b6b39"}">${esc(dname(r.k))}</b>（${sign}${fmt2(Math.abs(r[key]) / W)}万）`).join("、");
  const projMv = (() => { const mA = new Map(); for (const r of A.rows) if (!mA.has(r.id)) mA.set(r.id, r);
    const out = []; for (const rb of B.rows) { const ra = mA.get(rb.id); if (!ra) continue; const dr = (rb.rep || 0) - (ra.rep || 0); if (dr >= 50) out.push({ n: rb.n || rb.id, dr }); }
    out.sort((x, y) => y.dr - x.dr); return out.slice(0, 3); })();
  const pnm = p => { const s = String(p.n); return `${esc(s.length > 34 ? s.slice(0, 34) + "…" : s)}<b style="color:#0b6b39">（+${fmt2(p.dr / W)}万）</b>`; };
  const subH = "padding:6px 10px;background:#fbf6ea;color:#5b420f;font-weight:700;text-align:right;font-variant-numeric:tabular-nums;font-size:12px;border-bottom:2px solid #d8c690";
  const grpH = "padding:7px 8px;background:#f4ead2;color:#5b420f;font-weight:800;text-align:center;font-size:12.5px;letter-spacing:1px;border-bottom:1px solid #d8c690";
  const vFlow = `版本A <b>${esc(cmpState.a)}${recA.base ? "（基准）" : ""}</b> <span style="color:#e7c873">→</span> 版本B <b>${esc(cmpState.b)}${recB.base ? "（基准）" : ""}</b>${days !== "" ? ` · 区间 ${days} 天` : ""}`;
  return `<div class="rep-inner" style="width:1100px;background:#fff;color:#1c2a42;border:1px solid #c9d3e2;border-radius:14px;overflow:hidden;font-family:'Microsoft YaHei','PingFang SC',sans-serif;box-shadow:0 6px 24px rgba(20,41,75,.12)">
    <div style="padding:14px 22px 10px;background:#14294b">
      <div style="display:flex;align-items:baseline;gap:14px">
        <span style="font-size:20px;font-weight:800;letter-spacing:2px;color:#f2d488">应付账款攻坚 · 版本对比</span>
        <span style="flex:1"></span>
        <span style="font-size:13.5px;color:#dfe9f6">${vFlow}</span>
      </div>
      <div style="font-size:11.5px;color:#9fb2cf;margin-top:5px">数据来源：${srcOf(recA) || "版本存档"} <span style="color:#e7c873">→</span> ${srcOf(recB) || "版本存档"}</div>
      <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap;font-size:12px">
        <span style="background:#1c3760;color:#dfe9f6;padding:5px 12px;border-radius:9px">单位：万元</span>
        <span style="background:#1c3760;color:#dfe9f6;padding:5px 12px;border-radius:9px">变化口径：版本B − 版本A</span>
        <span style="background:#1c3760;color:#dfe9f6;padding:5px 12px;border-radius:9px">Δ挂账为负 = 期间压降</span>
        <span style="background:#1c3760;color:#dfe9f6;padding:5px 12px;border-radius:9px">Δ报账为正 = 期间新增报账</span>
      </div>
    </div>
    <div style="height:4px;background:linear-gradient(90deg,#c9a24a,#e7c873,#c9a24a)"></div>
    <div style="display:flex;gap:12px;padding:12px 22px 4px;background:#fff">
      ${stat("挂账净变化（B − A）", sg(dBal), "万元", cBalT, balNote)}
      ${stat("报账增量（B − A）", sg(dRep), "万元", cRepT, repNote)}
      ${stat("对比区间", days !== "" ? days : "—", days !== "" ? "天" : "", NEU, `${sA} → ${sB}`)}
      ${stat("对比区县数", rows.length + (unkA || unkB ? 1 : 0), "个", NEU, "含无信息项目" )}
    </div>
    <table style="width:100%;border-collapse:collapse;table-layout:fixed;margin-top:8px">
      <colgroup><col style="width:110px"><col/><col/><col/><col/><col/><col/></colgroup>
      <thead><tr><th rowspan="2" style="padding:7px 8px;background:#f4ead2;color:#5b420f;text-align:left;font-weight:800;font-size:13px;border-bottom:2px solid #d8c690">区县</th>
        <th colspan="3" style="${grpH}${SD}">当前应付挂账余额</th>
        <th colspan="3" style="${grpH}${SD}">已报账</th></tr>
        <tr><th style="${subH}${SD}">版本A<br>${sA}${recA.base ? " · 基准" : ""}</th><th style="${subH}">版本B<br>${sB}${recB.base ? " · 基准" : ""}</th><th style="${subH}">Δ变化</th>
            <th style="${subH}${SD}">版本A<br>${sA}${recA.base ? " · 基准" : ""}</th><th style="${subH}">版本B<br>${sB}${recB.base ? " · 基准" : ""}</th><th style="${subH}">Δ变化</th></tr></thead>
      <tbody>${bodyRows}${unkRow}${totRow}</tbody>
    </table>
    <div style="padding:10px 22px 12px;background:#f7f9fc;border-top:1px solid #e5eaf2;line-height:1.9;font-size:12.5px;color:#1c2a42">挂账净变化 <b style="color:${cBalT}">${sg(dBal)}</b> 万元（${balNote}） · 报账增量 <b style="color:${cRepT}">${sg(dRep)}</b> 万元。<br>挂账压降最多的区县：${nzBal.length ? nmV(nzBal, "dbal", "−") : "无"}；${upBal.length ? `挂账增加的区县：${nmV(upBal, "dbal", "+")}。` : "无区县挂账增加。"}期间报账工作量最大的区县：${nzRep.length ? nmV(nzRep, "drep", "+") : "无新增报账"}。<br>单项目新增报账最多：${projMv.map(p => pnm(p)).join("、") || "无新增报账"}。<div style="margin-top:7px;font-size:12px;color:#5c7192;line-height:1.8">【对比口径：版本B − 版本A · Δ挂账为负代表压降、Δ报账为正代表新增报账 · 单位：万元<br>&nbsp;&nbsp;&nbsp;每列Δ<span style="color:#0b6b39;font-weight:700">前三绿色</span>、<span style="color:#a5342a;font-weight:700">后三浅红</span>（差异值过少时不着色） · “无信息”为台账未标注区县的项目（计入总计） · 版本存档于本浏览器，换电脑不同步】</div></div>
  </div>`;
}

function cardToPng(el, cb) {
  const w = el.offsetWidth;
  const hGuess = el.offsetHeight + 240; // foreignObject内XHTML布局可能比页面高，给足再自动裁切
  const clone = el.cloneNode(true);
  clone.setAttribute("xmlns", "http://www.w3.org/1999/xhtml");
  if (clone.classList && clone.classList.contains("rep-inner")) { clone.style.border = "2px solid #9db1c9"; clone.style.boxShadow = "none"; }
  else clone.querySelectorAll(".rep-inner").forEach(x => { x.style.border = "2px solid #9db1c9"; x.style.boxShadow = "none"; });
  const xml = new XMLSerializer().serializeToString(clone);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${hGuess}"><foreignObject width="100%" height="100%">${xml}</foreignObject></svg>`;
  const img = new Image();
  img.onload = () => {
    const c = document.createElement("canvas");
    const s = 4, PAD = 56;
    c.width = w * s + PAD * 2; c.height = hGuess * s + PAD * 2;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, c.width, c.height);
    ctx.scale(s, s);
    ctx.drawImage(img, PAD / s, PAD / s);
    /* 自动裁切：找卡片实际像素包围盒，四边加等量白边，正文占满画面 */
    const W = c.width, H = c.height;
    const d = ctx.getImageData(0, 0, W, H).data;
    const nonWhite = (x, y) => { const i = (y * W + x) * 4; return d[i] < 248 || d[i + 1] < 248 || d[i + 2] < 248; };
    let top = H, bottom = -1, left = W, right = -1;
    for (let y = 0; y < H; y++) {
      let hit = false;
      for (let x = 0; x < W; x += 4) if (nonWhite(x, y)) { hit = true; if (x < left) left = x; if (x > right) right = x; }
      if (hit) { if (y < top) top = y; bottom = y; }
    }
    for (let x = 0; x < W; x += 2) {
      for (let y = 0; y < H; y += 8) if (nonWhite(x, y)) { if (x < left) left = x; if (x > right) right = x; break; }
    }
    let out = c;
    if (bottom > 0 && right > 0) {
      const m = 56; // 14px@1x 统一白边
      const sx = Math.max(0, left - m), sy = Math.max(0, top - m);
      const ex = Math.min(W, right + 1 + m), ey = Math.min(H, bottom + 1 + m);
      out = document.createElement("canvas");
      out.width = ex - sx; out.height = ey - sy;
      const octx = out.getContext("2d");
      octx.fillStyle = "#ffffff"; octx.fillRect(0, 0, out.width, out.height);
      octx.drawImage(c, sx, sy, out.width, out.height, 0, 0, out.width, out.height);
    }
    cb(out.toDataURL("image/png"));
  };
  img.onerror = () => alert("图片导出失败，请直接截图，效果完全一致");
  img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}

bind();
try { applyTheme(window.__AP_FORCE_LIGHT ? "light" : (localStorage.getItem("ap-theme") || "dark"), false); } catch (e) {}
if (window.__INITIAL_DATA__) offlineBoot(); else { load(); if (document.getElementById("filePick")) bindDrop(); }
