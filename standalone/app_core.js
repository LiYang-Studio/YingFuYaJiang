/* 应付账款专项攻坚 · 数据驾驶舱 — 单文件离线版核心逻辑 */
"use strict";
const $ = s => document.querySelector(s);
const GOLD = "#d9b45b", GOLD2 = "#f2d488", BLUE = "#77a9ff", CYAN = "#5cd6cc",
      RED = "#ff7a6b", AMBER = "#ffb45c", MUT = "#8ea3c2", TXT = "#dbe4f2";
const AX = { axisLine: { lineStyle: { color: "rgba(125,165,225,.35)" } },
             axisTick: { show: false },
             axisLabel: { color: MUT, fontSize: 11 },
             splitLine: { lineStyle: { color: "rgba(125,165,225,.1)" } } };
const yi = v => (v / 1e8).toFixed(2);
const wanStr = v => {
  const x = v / 1e4;
  return Math.abs(x) >= 1e4 ? (x / 1e4).toFixed(2) + "亿" : x.toLocaleString("zh-CN", { maximumFractionDigits: 1 });
};
const round2 = v => Math.round(v * 100) / 100;

let DATA = null;
const charts = {};
let state = { page: 1, sortK: "bal", desc: true };

function chart(id) {
  if (!charts[id]) charts[id] = echarts.init($("#" + id), null, { renderer: "canvas" });
  return charts[id];
}
function goldBar() {
  return { type: "linear", x: 0, y: 0, x2: 0, y2: 1,
           colorStops: [{ offset: 0, color: GOLD2 }, { offset: 1, color: "#a97f2c" }] };
}

/* ---------- xlsx → DATA（与 app.py compute() 同口径） ---------- */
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

function computeFromWB(wb, fileName, mtimeMs) {
  const sh = wb.Sheets["每个项目一行应付账款数据"];
  if (!sh) throw new Error("缺少工作表「每个项目一行应付账款数据」");
  const aoa = XLSX.utils.sheet_to_json(sh, { header: 1, raw: true, defval: null });
  const totalKeys = ["F","G","H","I","J","K","L","O","R","S","T","U","V",
                     "W","X","Y","Z","AA","AB","AC","AD","AE","AF","AH","AL","AN"];
  const idx = {};
  totalKeys.forEach(k => idx[k] = colIdx(k));
  const tot = {}; totalKeys.forEach(k => tot[k] = 0);
  const districts = {}, stages = {}, types = {};
  const rowsOut = [];
  let n = 0, nzero = 0, nneg = 0, decCount = 0;
  for (let i = 1; i < aoa.length; i++) {
    const r = aoa[i];
    if (!r || r.every(c => c === null || c === undefined)) continue;
    if ((r[0] === null || r[0] === undefined) && (r[2] === null || r[2] === undefined)) continue;
    n++;
    for (const k of totalKeys) tot[k] += _num(r[idx[k]]);
    const bal = _num(r[9]);
    if (bal === 0) nzero++; else if (bal < 0) nneg++;
    let st = _s(r[35], 40) || "未标注";
    if (st === "#N/A") st = "未标注";
    const dec = _s(r[36]) === "是";
    if (dec) decCount++;
    const d = _s(r[3], 40) || "未知";
    districts[d] = (districts[d] || 0) + bal;
    stages[st] = (stages[st] || 0) + 1;
    const t = _s(r[4]) || "其他";
    if (!types[t]) types[t] = { cnt: 0, bal: 0 };
    types[t].cnt++; types[t].bal += bal;
    rowsOut.push({
      id: _s(r[0], 40), n: _s(r[2], 90), d: d, t: t, st: st,
      bal: round2(bal), met: round2(_num(r[27])), can: round2(_num(r[28])),
      debt: round2(_num(r[18])), plw: round2(_num(r[37])),
      dec: dec, note: _s(r[38], 120),
    });
  }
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
      rows: n, caliber: caliber,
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

/* ---------- 刷新入口：拖入 / 选择文件 ---------- */
async function handleFile(file) {
  try {
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(new Uint8Array(buf), { type: "array", cellDates: false });
    DATA = computeFromWB(wb, file.name, file.lastModified || Date.now());
    state.page = 1;
    renderAll();
    $("#runStatus").textContent = "已载入最新数据";
  } catch (e) {
    alert("解析失败：" + (e && e.message ? e.message : e) +
          "\n请确认是原版结构的 xlsx（含「每个项目一行应付账款数据」工作表）");
  }
}
window.__TEST_FEED = function (u8, name) {
  const wb = XLSX.read(u8, { type: "array", cellDates: false });
  DATA = computeFromWB(wb, name || "feed.xlsx", Date.now());
  renderAll();
  return DATA.kpi.J;
};

function loadInitial() {
  if (window.__INITIAL_DATA__) {
    DATA = window.__INITIAL_DATA__;
    renderAll();
    $("#runStatus").textContent = "离线模式 · 内置数据";
  }
}

/* ---------- 渲染（与服务端版 app.js 相同） ---------- */
function renderAll() {
  const k = DATA.kpi, c = DATA.counts;
  $("#dataTime").textContent = DATA.meta.mtime;
  $("#pageTime").textContent = new Date().toLocaleString("zh-CN");
  $("#srcName").textContent = DATA.meta.file;

  const planYuan = k.AL * 1e4;
  const pct = planYuan > 0 ? (k.I / planYuan * 100) : 0;
  const cards = [
    ["gold", "当前应付挂账余额", yi(k.J), "亿元", `11月末 ${yi(k.H)} 亿 · 本月已付 ${wanStr(k.I)} 万`],
    ["red",  "已达付款条件应付未付", yi(k.AB), "亿元", `未达付款条件 ${yi(k.AA)} 亿`],
    ["cyan", "无欠费 · 可支付", wanStr(k.AC), "万元", `欠费&已终验 ${yi(k.AD)} 亿 · 设备可付 ${wanStr(k.AE)} 万`],
    ["red",  "整体广义欠费", yi(k.S), "亿元", `委托 ${yi(k.O)} 亿 · 直签 ${yi(k.R)} 亿`],
    ["good", "收款−付款差额", (k.V >= 0 ? "+" : "") + yi(k.V), "亿元", `累计收款 ${yi(k.T + k.U)} 亿 · 累计付款 ${yi(k.L)} 亿`],
    ["blue", "本月付款攻坚", wanStr(k.I), "万元已付", `本月计划 ${yi(planYuan)} 亿 · 完成率 ${pct.toFixed(1)}% · 拟付项目 ${c.dec} 个`],
    ["gold", "项目覆盖", String(c.rows), "个", `已清零 ${c.zero} 项 · 负余额 ${c.neg} 项 · 待清理 ${k.AN.toLocaleString("zh-CN", { maximumFractionDigits: 2 })} 元`],
  ];
  $("#kpiStrip").innerHTML = cards.map(([cls, lab, val, unit, sub]) =>
    `<div class="kpi ${cls}"><div class="lab">${lab}</div>
     <div class="val">${val}<small>${unit}</small></div><div class="sub2">${sub}</div></div>`).join("");

  const v1 = k.H / 1e8, v3 = k.J / 1e8, delta = v1 - v3;
  const lo = Math.max(0, v3 - 0.1), hi = v1 + 0.15, iv = +((hi - lo) / 3).toFixed(2);
  chart("cBridge").setOption({
    textStyle: { color: TXT }, grid: { left: 60, right: 30, top: 40, bottom: 34 },
    xAxis: { type: "category", data: ["11月末挂账", "12月司库付款冲减", "当前挂账余额"], ...AX },
    yAxis: { type: "value", min: lo, max: hi, interval: iv, ...AX,
             axisLabel: { color: MUT, formatter: v => v.toFixed(2) } },
    series: [
      { name: "垫", type: "bar", stack: "w", barWidth: 58, itemStyle: { color: "transparent" },
        silent: true, tooltip: { show: false }, data: [0, v3, 0] },
      { type: "bar", stack: "w", barWidth: 58, name: "金额", data: [
          { value: v1, itemStyle: { color: goldBar() } },
          { value: delta, itemStyle: { color: RED } },
          { value: v3, itemStyle: { color: { type: "linear", x: 0, y: 0, x2: 0, y2: 1,
              colorStops: [{ offset: 0, color: "#8fd8ff" }, { offset: 1, color: "#2f7fc4" }] } } }],
        label: { show: true, position: "top", color: TXT, fontSize: 13, fontWeight: 700,
                 formatter: p => p.dataIndex === 1 ? "-" + wanStr(k.I) + "万" : p.value.toFixed(2) },
        tooltip: { show: false } }
    ]
  });

  chart("cGauge").setOption({
    series: [{ type: "gauge", min: 0, max: 100, radius: "95%", center: ["50%", "60%"], startAngle: 210, endAngle: -30,
      axisLine: { lineStyle: { width: 14, color: [[1, "rgba(125,165,225,.18)"]] } },
      progress: { show: true, width: 14, itemStyle: { color: pct < 30 ? RED : pct < 80 ? AMBER : GOLD2 } },
      pointer: { itemStyle: { color: GOLD } }, anchor: { show: false },
      axisTick: { distance: -18, splitNumber: 5, lineStyle: { color: MUT } },
      splitLine: { distance: -20, length: 10, lineStyle: { color: MUT } },
      axisLabel: { distance: -8, color: MUT, fontSize: 10 },
      detail: { valueAnimation: true, formatter: "{value}%", color: GOLD2, fontSize: 26, offsetCenter: [0, "62%"] },
      data: [{ value: +pct.toFixed(1) }] }]
  });
  $("#gaugeNote").innerHTML = `计划付款 <b>${yi(planYuan)}</b> 亿元 · 已支付 <b>${wanStr(k.I)}</b> 万元 · 涉及 <b>${c.dec}</b> 个项目`;

  const other = (k.AB - k.AC - k.AD - k.AE) / 1e8;
  const segs = [
    ["未达付款条件", k.AA / 1e8, null, "#5b7397", "s1"],
    ["已达付款条件", k.AB / 1e8, null, "#9db6d8", "s1"],
    ["①无欠费·可支付", null, k.AC / 1e8, CYAN, "s2"],
    ["②欠费&已终验", null, k.AD / 1e8, AMBER, "s2"],
    ["③欠费&设备到货", null, k.AE / 1e8, GOLD2, "s2"],
    ["未归类差额", null, Math.max(other, 0), "#6b5b95", "s2"],
  ];
  chart("cCond").setOption({
    textStyle: { color: TXT }, grid: { left: 128, right: 44, top: 16, bottom: 58 },
    legend: { bottom: 0, textStyle: { color: MUT, fontSize: 10.5 }, itemWidth: 12, itemHeight: 8 },
    tooltip: { trigger: "axis", axisPointer: { type: "shadow" },
      valueFormatter: v => v == null ? "-" : wanStr(v * 1e8) + " 万元", backgroundColor: "#0d2140",
      borderColor: "rgba(217,180,91,.4)", textStyle: { color: TXT } },
    xAxis: { type: "value", ...AX, axisLabel: { color: MUT, formatter: v => v.toFixed(1) } },
    yAxis: { type: "category", ...AX,
      data: ["应付挂账合计\n" + yi(k.J) + " 亿", "已达未付合计\n" + yi(k.AB) + " 亿"],
      axisLabel: { color: GOLD2, fontSize: 11.5, lineHeight: 15 } },
    series: segs.map(([nm, v1_, v2_, col, st]) => ({
      name: nm, type: "bar", stack: st, barWidth: 30,
      itemStyle: { color: col }, data: [v1_, v2_],
      label: { show: true, position: "inside", color: nm === "未达付款条件" ? TXT : "#1c2434", fontSize: 10.5,
               fontWeight: 700, formatter: p => (p.value != null && p.value >= 0.9) ? p.value.toFixed(2) : "" }
    }))
  });

  const ds = DATA.districts.slice(0, 10).reverse();
  chart("cDistrict").setOption({
    textStyle: { color: TXT }, grid: { left: 70, right: 60, top: 16, bottom: 20 },
    tooltip: { axisPointer: { type: "shadow" }, valueFormatter: v => wanStr(v * 1e8) + " 元",
      backgroundColor: "#0d2140", borderColor: "rgba(217,180,91,.4)", textStyle: { color: TXT } },
    xAxis: { type: "value", ...AX, axisLabel: { color: MUT, formatter: v => v.toFixed(1) } },
    yAxis: { type: "category", data: ds.map(d => d.name), ...AX, axisLabel: { color: TXT, fontSize: 12 } },
    series: [{ type: "bar", barWidth: 14, data: ds.map(d => +(d.bal / 1e8).toFixed(4)),
      itemStyle: { color: { type: "linear", x: 0, y: 0, x2: 1, y2: 0,
        colorStops: [{ offset: 0, color: "#2f6bb0" }, { offset: 1, color: GOLD2 }] }, borderRadius: [0, 7, 7, 0] },
      label: { show: true, position: "right", color: GOLD2, fontSize: 11, formatter: p => yi(p.value * 1e8) } }]
  });

  const cols = [GOLD2, BLUE, CYAN, AMBER, "#5b7397", "#8ea3c2", RED];
  chart("cStage").setOption({
    textStyle: { color: TXT },
    tooltip: { backgroundColor: "#0d2140", borderColor: "rgba(217,180,91,.4)", textStyle: { color: TXT },
      formatter: p => `${p.name}<br/>${p.value} 个项目 · ${p.percent}%` },
    legend: { bottom: 0, textStyle: { color: MUT, fontSize: 11 }, itemWidth: 12, itemHeight: 9 },
    series: [{ type: "pie", radius: ["42%", "66%"], center: ["50%", "50%"],
      itemStyle: { borderColor: "#0a1a34", borderWidth: 2 },
      label: { color: TXT, fontSize: 11, formatter: "{b}\n{c}项" },
      labelLine: { length: 8, length2: 10 },
      data: DATA.stages.map((s, i) => ({ name: s.name, value: s.cnt, itemStyle: { color: cols[i % cols.length] } })) }]
  });

  const gapCats = ["委托项目欠费", "直签项目欠费", "整体广义欠费", "当前应付余额"];
  const gapVals = [k.O, k.R, k.S, k.J];
  const gapCols = [BLUE, CYAN, RED, GOLD2];
  chart("cGap").setOption({
    textStyle: { color: TXT }, grid: { left: 56, right: 24, top: 42, bottom: 34 },
    tooltip: { axisPointer: { type: "shadow" }, valueFormatter: v => yi(v * 1e8) + " 亿元",
      backgroundColor: "#0d2140", borderColor: "rgba(217,180,91,.4)", textStyle: { color: TXT } },
    xAxis: { type: "category", data: gapCats, ...AX, axisLabel: { color: MUT, fontSize: 11, interval: 0 } },
    yAxis: { type: "value", ...AX, axisLabel: { color: MUT, formatter: v => v.toFixed(1) } },
    series: [{ type: "bar", barWidth: 40, data: gapVals.map((v, i) =>
        ({ value: v / 1e8, itemStyle: { color: gapCols[i], borderRadius: [6, 6, 0, 0] } })),
      label: { show: true, position: "top", color: TXT, fontSize: 12, formatter: p => yi(p.value * 1e8) } }]
  });

  const pCats = ["累计支付", "当前到期付款计划", "计划−支付缺口", "本年剩余到期"];
  const pVals = [k.L, k.W, k.Z, k.Y];
  const pCols = ["#2f7fc4", BLUE, RED, GOLD2];
  chart("cPlan").setOption({
    textStyle: { color: TXT }, grid: { left: 60, right: 24, top: 42, bottom: 34 },
    tooltip: { axisPointer: { type: "shadow" }, valueFormatter: v => yi(v * 1e8) + " 亿元",
      backgroundColor: "#0d2140", borderColor: "rgba(217,180,91,.4)", textStyle: { color: TXT } },
    xAxis: { type: "category", data: pCats, ...AX, axisLabel: { color: MUT, fontSize: 11, interval: 0 } },
    yAxis: { type: "value", ...AX, axisLabel: { color: MUT, formatter: v => v.toFixed(1) } },
    series: [{ type: "bar", barWidth: 40, data: pVals.map((v, i) =>
        ({ value: v / 1e8, itemStyle: { color: pCols[i], borderRadius: [6, 6, 0, 0] } })),
      label: { show: true, position: "top", color: TXT, fontSize: 12, formatter: p => yi(p.value * 1e8) } }]
  });
  $("#equipPlan").textContent = yi(k.X);
  $("#yearLeft").textContent = yi(k.Y);

  renderTop(); renderFilters(); renderTable();
}

/* ---------- TOP10 表 ---------- */
function renderTop() {
  const top = [...DATA.rows].sort((a, b) => b.bal - a.bal).slice(0, 10);
  let h = `<thead><tr><th>#</th><th>项目名称</th><th>区县</th><th>类型</th><th>阶段</th>
    <th class="num">当前余额(万)</th><th class="num">已达未付(万)</th><th class="num">整体欠费(万)</th></tr></thead><tbody>`;
  top.forEach((r, i) => {
    const badge = i < 3 ? `<span class="rank ${i === 1 ? "n2" : i === 2 ? "n3" : ""}">${i + 1}</span>` : i + 1;
    h += `<tr><td>${badge}</td><td class="wrap">${esc(r.n)}</td><td>${esc(r.d)}</td><td>${esc(r.t)}</td>
      <td>${esc(r.st)}</td><td class="num hi">${n1(r.bal)}</td><td class="num">${n1(r.met)}</td><td class="num">${n1(r.debt)}</td></tr>`;
  });
  $("#topTable").innerHTML = h + "</tbody>";
}

/* ---------- 明细检索 ---------- */
const PAGE = 15;
function esc(s) { return String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }
function n1(v) { const x = v / 1e4; return x === 0 ? "—" : x.toLocaleString("zh-CN", { maximumFractionDigits: 1 }); }

function renderFilters() {
  const fill = (sel, items) => {
    const cur = sel.value;
    sel.innerHTML = sel.options[0].outerHTML + items.map(v => `<option value="${esc(v)}">${esc(v)}</option>`).join("");
    sel.value = cur;
  };
  fill($("#fDist"), DATA.districts.map(d => d.name));
  fill($("#fStage"), DATA.stages.map(s => s.name));
  fill($("#fType"), Object.keys(DATA.types));
}

function filtered() {
  const q = $("#q").value.trim().toLowerCase();
  const d = $("#fDist").value, t = $("#fType").value, s = $("#fStage").value, dec = $("#fDec").checked;
  let rows = DATA.rows.filter(r =>
    (!q || r.id.toLowerCase().includes(q) || r.n.toLowerCase().includes(q)) &&
    (!d || r.d === d) && (!t || r.t === t) && (!s || r.st === s) && (!dec || r.dec));
  const k = state.sortK, dir = state.desc ? -1 : 1;
  rows.sort((a, b) => (a[k] - b[k]) * dir || a.n.localeCompare(b.n, "zh-CN"));
  return rows;
}

function renderTable() {
  const rows = filtered();
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  if (state.page > pages) state.page = pages;
  const seg = rows.slice((state.page - 1) * PAGE, state.page * PAGE);
  const th = (k, label, cls = "num") =>
    `<th class="sortable ${cls} ${state.sortK === k ? "sorted" + (state.desc ? "" : " asc") : ""}" data-k="${k}">${label}</th>`;
  let h = `<thead><tr><th>项目编号</th><th>项目名称</th><th>区县</th><th>类型</th><th>阶段</th>` +
    th("bal", "当前余额(万)") + th("met", "已达未付(万)") + th("can", "可支付(万)") + th("debt", "整体欠费(万)") +
    th("plw", "本月拟付(万)") + `<th>备注</th></tr></thead><tbody>`;
  for (const r of seg) {
    h += `<tr><td>${esc(r.id)}</td><td class="wrap">${esc(r.n)}${r.dec ? ' <span class="tagdec">本月拟付</span>' : ""}</td>
      <td>${esc(r.d)}</td><td>${esc(r.t)}</td><td>${esc(r.st)}</td>
      <td class="num ${r.bal < 0 ? "neg" : r.bal > 0 ? "hi" : ""}">${n1(r.bal)}</td>
      <td class="num">${n1(r.met)}</td><td class="num ${r.can > 0 ? "hi" : ""}">${n1(r.can)}</td>
      <td class="num ${r.debt > 0 ? "neg" : ""}">${n1(r.debt)}</td><td class="num">${n1(r.plw * 1e4)}</td>
      <td class="wrap">${esc(r.note)}</td></tr>`;
  }
  $("#allTable").innerHTML = h + "</tbody>";
  $("#rowStat").textContent = `共 ${DATA.counts.rows} 个项目 · 筛选出 ${rows.length} 条`;
  $("#pageInfo").textContent = `第 ${state.page} / ${pages} 页`;
  $("#allTable").querySelectorAll("th.sortable").forEach(el =>
    el.addEventListener("click", () => {
      const k = el.dataset.k;
      if (state.sortK === k) state.desc = !state.desc; else { state.sortK = k; state.desc = true; }
      renderTable();
    }));
}

/* ---------- 口径弹窗 ---------- */
function renderCaliber() {
  let h = `<thead><tr><th>列</th><th>字段名称</th><th>口径说明</th></tr></thead><tbody>`;
  for (const row of DATA.meta.caliber) {
    const col = row[0] || "", name = row[1] || "", desc = row[2] || "";
    if (!col && !name) continue;
    h += `<tr><td>${esc(col)}</td><td>${esc(name)}</td><td class="wrap">${esc(desc)}</td></tr>`;
  }
  $("#caliberTable").innerHTML = h + "</tbody>";
}

/* ---------- 事件 ---------- */
let dragDepth = 0;
function bind() {
  let t = null;
  const rerun = () => { clearTimeout(t); t = setTimeout(() => { state.page = 1; renderTable(); }, 250); };
  ["q", "fDist", "fType", "fStage", "fDec"].forEach(id => {
    const el = $("#" + id);
    el.addEventListener(el.type === "search" ? "input" : "change", rerun);
  });
  $("#prev").addEventListener("click", () => { if (state.page > 1) { state.page--; renderTable(); } });
  $("#next").addEventListener("click", () => { state.page++; renderTable(); });
  $("#reloadBtn").addEventListener("click", () => $("#filePick").click());
  $("#filePick").addEventListener("change", e => {
    const f = e.target.files[0];
    if (f) handleFile(f);
    e.target.value = "";
  });
  const dz = $("#dropHint");
  window.addEventListener("dragover", e => { e.preventDefault(); });
  window.addEventListener("dragenter", e => { e.preventDefault(); dragDepth++; dz.classList.remove("hidden"); });
  window.addEventListener("dragleave", () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) dz.classList.add("hidden"); });
  window.addEventListener("drop", e => {
    e.preventDefault(); dragDepth = 0; dz.classList.add("hidden");
    const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (f) handleFile(f);
  });
  $("#caliberBtn").addEventListener("click", () => { renderCaliber(); $("#caliberModal").classList.remove("hidden"); });
  $("#caliberClose").addEventListener("click", () => $("#caliberModal").classList.add("hidden"));
  $("#caliberModal").addEventListener("click", e => { if (e.target === e.currentTarget) e.currentTarget.classList.add("hidden"); });
  window.addEventListener("resize", () => Object.values(charts).forEach(c => c.resize()));
}

loadInitial();
bind();
