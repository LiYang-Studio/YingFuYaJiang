/* ===== 驾驶舱开场编排 glue（ap-cockpit swarm choreography）=====
   五幕：标题打字+红队拦截 → 副标语检索 → 右上角逐个画框+数据截止检索 →
   工具条画框+视角核验+右半逐项构建 → KPI 画框+数值计数 →
   图表扫描 + 柱体从左向右波浪式生长(光标跟前锋) →
   表头画框 + 单光标自上而下逐行写入明细 */
(function(){
"use strict";
if (!window.swarmBuild) { var gg = document.getElementById("sbGateCss"); if (gg && gg.parentNode) gg.parentNode.removeChild(gg); return; }
var root = document.documentElement;
var KEY = "ap-swarm";
/* 主题跟随用户在驾驶舱里的既有选择（ap-theme，默认深色）；深色/浅色两套都有完整开场动画。
   不再强制浅色（__AP_FORCE_LIGHT 移除） */
function $(s){ return document.querySelector(s); }

/* 1) 图表闸门：app.js 启动时把 ECharts 的 setOption 扣在手里，
      等扫描线扫过图表卡（progress>=0.45）再放行——柱体从0真实生长。
      生长节奏：柱按长度升序开画（短柱先画完），生长前锋持续从左向右推进，
      构建光标跟着前锋走，视觉上柱子是"从左向右被拉出来"的 */
var GATED = ["cDistrict"];
var gates = {}, insts = {}, chartAnim = null;
/* 第29轮 robustness：仅当开场动画会真正播放（<html> 带 .swarm-js——由 head 门禁按 自动开关/本会话已看过/reduced-motion/saveData 判定）
   才劫持 echarts.init 扣押 cDistrict 的 setOption；off 态/重访态不装闸门——app.js 直接渲染柱形图，
   杜绝『取消勾选自动后打开页面、柱形图被闸门扣住不放行而看不见』的边界情形（引擎未用 force，swarm-js 缺席即必不播动画）。 */
if (document.documentElement.classList.contains("swarm-js")) (function(){
  var _init = echarts.init;
  echarts.init = function(el){
    var inst = _init.apply(echarts, arguments);
    var id = el && el.id;
    if (id && GATED.indexOf(id) >= 0 && !gates[id]){
      gates[id] = { open:false, last:null };
      var _so = inst.setOption.bind(inst);
      inst.setOption = function(opt, opts){
        var g = gates[id];
        if (g.open) return _so(opt, opts);
        g.last = [opt, opts];
        return inst;
      };
      insts[id] = inst;
    }
    return inst;
  };
})();
/* ⓪ 隐藏变速（2026-12-18 用户定稿：三档位 1x/1.5x/2x，界面无常驻提示）：
   Ctrl+↑ 循环 1→1.5→2→1，Ctrl+↓ 反向循环，Ctrl+0 直回 1x；
   按键时鼠标位置短暂浮现速度提示（~0.9s 后淡出，非界面常驻元素）。
   原理：库时间线 rAF 每帧读 tl.scale，setSpeed 即时改当前 job 与后续 job（o.speed 仅建 job 时读取）；
   柱生长/写行是真实时间锚点，按各自启动时刻的 speedF 缩放（进行中者保持原速避免失步）；
   每次刷新回 1x（不写存储，演示节奏可预期）。Ctrl+1~8 被浏览器保留切标签页拦不住，故用方向键。 */
var BASE_SPEED = 1.5;
var SPEED_TIERS = [1, 1.5, 2];
var speedIdx = 0, speedF = 1;
function applySpeed(){ try { swarm.setSpeed(BASE_SPEED * speedF); } catch(e){} }
function cycleSpeed(dir){   /* dir=+1 Ctrl+↑ / -1 Ctrl+↓，三档循环 */
  speedIdx = (speedIdx + dir + SPEED_TIERS.length) % SPEED_TIERS.length;
  speedF = SPEED_TIERS[speedIdx];
  applySpeed();
  showSpeedTip();
}
function resetSpeed(){ speedIdx = 0; speedF = 1; applySpeed(); showSpeedTip(); }   /* Ctrl+0 */
/* 速度提示：鼠标位置的小胶囊，短暂浮现后快速淡出（pointermove 被动追踪，零界面常驻痕迹） */
var tipEl = null, tipTimer = 0, lastMouse = { x: 0, y: 0 };
addEventListener("pointermove", function(e){ lastMouse.x = e.clientX; lastMouse.y = e.clientY; }, { passive: true });
function showSpeedTip(){
  if (!tipEl) {
    tipEl = document.createElement("div");
    tipEl.id = "sbSpeedTip";
    tipEl.style.cssText = "position:fixed;z-index:2147483002;pointer-events:none;padding:3px 12px;border-radius:999px;" +
      "background:rgba(18,20,24,.92);border:1px solid rgba(240,201,106,.55);color:#f0c96a;" +
      "font:600 13px/1.4 system-ui,'Segoe UI',sans-serif;letter-spacing:.5px;white-space:nowrap;" +
      "opacity:0;visibility:visible;transition:opacity .18s ease;transform:translate(14px,-50%);";
    /* 两处保命样式（实测取证）：①visibility:visible 必须显式——开场门禁/幕布期页面元素可能
       visibility:hidden（继承性），只设 opacity 不渲染（实测 vis:hidden、elementFromPoint 穿透到 #sbIntro）；
       ②z-index 用库顶格 2147483002（.sb-layer/.sb-you 为 2147483000/1），瞬态提示恒居最上层 */
    document.body.appendChild(tipEl);
  }
  var s = String(speedF); if (s.slice(-2) === ".0") s = s.slice(0, -2);
  tipEl.textContent = s + "x";
  tipEl.style.left = Math.min(lastMouse.x, innerWidth - 90) + "px";
  tipEl.style.top = Math.max(lastMouse.y, 24) + "px";
  tipEl.style.opacity = "1";
  if (tipTimer) clearTimeout(tipTimer);
  tipTimer = setTimeout(function(){ tipEl.style.opacity = "0"; }, 900);
}
function openGate(id, noAnim){
  var g = gates[id]; if (!g || g.open) return; g.open = true;
  var inst = insts[id]; if (!inst || !g.last) return;
  var opt = g.last[0];
  var sIdx = 0, best = -1, vals = [];
  (opt.series || []).forEach(function(s, i){
    if (!s || s.type !== "bar") return;
    var sum = 0;
    (s.data || []).forEach(function(v){ sum += Math.abs(typeof v === "object" && v !== null ? (v.value || 0) : (v || 0)); });
    if (sum > best){
      best = sum; sIdx = i;
      vals = (s.data || []).map(function(v){ return Math.abs(typeof v === "object" && v !== null ? (v.value || 0) : (v || 0)); });
    }
  });
  var vmax = vals.length ? Math.max.apply(null, vals) : 1;
  if (noAnim) {
    opt.animation = false;   /* ⑧ 收尾态：柱体瞬时满高，零残留动画 */
  } else {
    opt.animation = true; opt.animationEasing = "linear";
    var f = speedF || 1;   /* ⓪ 隐藏变速：生长时长/延迟按 1/f 缩放 */
    if (typeof opt.animationDuration !== "function") opt.animationDuration = function(idx){ return (300 + ((vals[idx] || 0) / vmax) * 1300) / f; };
    if (typeof opt.animationDelay !== "function") opt.animationDelay = 60 / f;
  }
  chartAnim = { inst: inst, sIdx: sIdx, vals: vals, vmax: vmax, n: vals.length, t0: performance.now(), sorted: null, frontSeen: 0, f: speedF || 1 };
  inst.setOption(opt, g.last[1]);
}
/* 构建光标的实时位置：跟着生长前锋 x 走，y 落到前锋正在画的那根柱上（相邻柱间线性插值） */
function barWavePos(){
  var cd = $("#cDistrict"); if (!cd) return null;
  var r = cd.getBoundingClientRect();
  var a = chartAnim;
  if (!a) return { x: r.left + 90, y: r.top + r.height * 0.5 };
  var el = (performance.now() - a.t0) / 1000;
  /* ⑫ 与最高柱尖对齐：起点=60ms animationDelay，终点=1.66s=(300+1300)/1000+0.06，斜率线性；
     ⓪ 隐藏变速：延迟/生长均按 1/f 缩放 → progress=(el·f−0.06)/1.6，光标恒贴柱尖 */
  var f = a.f || 1;
  var front = a.vmax * Math.min(1, Math.max(0, (el * f - 0.06) / 1.6));
  if (!a.sorted) a.sorted = a.vals.map(function(v, i){ return [v, i]; }).sort(function(p, q){ return p[0] - q[0]; });
  var srt = a.sorted, k = 0;
  while (k < a.n - 1 && srt[k + 1][0] < front) k++;
  var j = Math.min(k + 1, a.n - 1);
  var v0 = srt[k][0], v1 = srt[j][0];
  var frac = v1 > v0 ? Math.min(1, Math.max(0, (front - v0) / (v1 - v0))) : 0;
  var yIdx = srt[k][1] + frac * (srt[j][1] - srt[k][1]);
  var px = null;
  try { px = a.inst.convertToPixel({ seriesIndex: a.sIdx }, [front, yIdx]); } catch(e){ px = null; }
  if (!px) return { x: r.left + 90, y: r.top + r.height * 0.5 };
  if (front > 0 && front < a.vmax) a.frontSeen++;
  return { x: r.left + px[0], y: r.top + px[1] };
}

/* 2) 编排标记（运行时打标记，index.html 不改） */
function step(el, v, label){ if(!el || !el.getClientRects().length) return; el.setAttribute("data-swarm-step", v); if(label) el.setAttribute("data-swarm-label", label); }
function stamp(){
  var topbar = $("header.topbar"); topbar.setAttribute("data-swarm","");
  var emblem = $(".emblem"); if (emblem) emblem.setAttribute("data-swarm-origin","");
  var h1 = $("header.topbar h1");
  h1.innerHTML = "应付账款压降专项<em data-swarm-accent>攻坚</em>";
  step(h1, "type", "攻坚标题");
  h1.setAttribute("data-swarm-attack", "压降>支付");
  h1.setAttribute("data-swarm-cps", "20");
  step($(".sub"), "fetch", "副标语");
  /* 右上角指挥区：不再整块淡入，四个控件逐个画框、数据截止行检索归位 */
  step($("#themeBtn"),   "frame", "主题开关");
  step($("#reloadBtn"),  "frame", "载入新数据");
  step($("#verSel"),     "frame", "版本选择");
  step($("#btnCompare"), "frame", "版本对比");
  var sb = $(".statusbox"); if (sb) step(sb.querySelector("div.small"), "fetch", "数据截止");

  var vb = $(".viewbar"); vb.setAttribute("data-swarm","");
  step($(".toolbar"), "frame", "指挥工具条");
  step($("#segScope"), "check", "视角口径");
  /* 工具条右半不再是"整块直接出现"：视角框逐个画框，两个动作按钮逐个画框确认 */
  step($(".distbox"),  "frame", "视角选择");
  step($("#reportBtn"), "frame", "每日通报");
  step($("#dlBtn"),     "frame", "下载最新表格");

  stampKpis();

  var p1 = $("main.grid > section.panel"); p1.setAttribute("data-swarm","");
  step($("#chartTitle"), "type", "图表标题"); $("#chartTitle").setAttribute("data-swarm-cps", "26");
  step($("#chartHint"),  "fetch", "图表单位");
  step($("#cDistrict"), "scene", "区县挂账柱状图");
  /* 扫描线(紫线)真实时长=D/speed。第二十七轮用户：紫线自上而下降太慢、拖累柱体观感 → 2.8→2.2拍(1.87s→1.47s,-21%)。
     安全边际不变：区域结束(hold 2.6拍主导)与柱长完(放点+1.66s实时锚)、预滚动(放点+1.8s)均随D同步前移，
     放点0.62不变，前锋贴柱尖高潮拍保留（勿再低于~2.2，否则吃掉边际切断高潮） */
  $("#cDistrict").setAttribute("data-swarm-duration", "2.2");

  var p2 = $("main.grid > section.tablepanel"); p2.setAttribute("data-swarm","");
  var h2b = p2.querySelector("h2"); var tn = h2b && h2b.firstChild;
  if (tn && tn.nodeType === 3){
    var sp = document.createElement("span");
    h2b.insertBefore(sp, tn); sp.appendChild(tn);
    step(sp, "type", "明细标题"); sp.setAttribute("data-swarm-cps", "26");
  }
  step($("#rowStat"), "fetch", "行数统计");
  step($("#viewTabs"), "frame", "清单页签");   /* Ⓟ 第八轮用户指出：双页签此前漏进动画、开场即常驻——补 frame 标记，随明细区构建显影 */
  step($(".filters"), "frame", "明细筛选器");
  var at = $("#allTable"); if (at) step(at.querySelector("thead"), "frame", "明细表头");
  /* 明细表构建场景代理：2px 隐形锚点，让"写行"光标有 scene 可挂；DOM 顺序在表格之后，
     保证构建顺序 = 标题打字 → 筛选器画框 → 表头画框 → 逐行写入 */
  if (p2) {
    if (getComputedStyle(p2).position === "static") p2.style.position = "relative";
    var proxy = document.createElement("div");
    proxy.id = "sbTableScene";
    proxy.setAttribute("data-swarm-step", "scene");
    proxy.setAttribute("data-swarm-duration", "3.2");   /* 第十九轮：80 行级联 0.10+79×0.024≈2.0s，扫描线真实时长 3.2/1.5≈2.1s——保持「行随线逐行浮现」同步（旧 6.0 为 160 行版调校） */
    proxy.style.cssText = "position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none";
    p2.appendChild(proxy);
  }
  ORDER = [topbar, vb, $("#kpiStrip"), p1, p2];
}
/* KPI 卡由 app.js 异步渲染/重渲染：谁出现就给谁立刻打构建标记，
   保证首绘即处于"未构建"隐藏态，杜绝动画开场时整排数字已完整可见的穿帮 */
var kpiDone = false, kpiObs = null;
function stampKpis(){
  var ks = $("#kpiStrip"); if (!ks || kpiDone) return;
  ks.setAttribute("data-swarm","");
  ks.querySelectorAll(".kpi").forEach(function(card){
    if (card.getAttribute("data-swarm-step")) return;
    var lab = card.querySelector(".lab");
    step(card, "frame", (lab && lab.textContent) || "KPI");
    step(card.querySelector(".val"), "count");
  });
}
function watchKpis(){
  var ks = $("#kpiStrip"); if (!ks || kpiObs) return;
  kpiObs = new MutationObserver(function(){ stampKpis(); });
  kpiObs.observe(ks, { childList: true, subtree: true });
}

/* 3) 构建过程自证探针（事后读取，不受采样竞态影响） */
var diag = {active:false, agentsMax:0, splitSeen:0, sceneMax:0, sceneOpened:false, kpiHiddenStart:0, doneRegions:0, waveSeen:0, tableTotal:0, tableMaxHidden:0, tableMinHidden:-1};
var diagIv = null;
function installDiag(){
  var h1 = $("header.topbar h1");
  if (h1){
    var mo = new MutationObserver(function(){
      var n = h1.querySelectorAll('.sb-ch').length;
      if (n > diag.splitSeen) diag.splitSeen = n;
    });
    mo.observe(h1, {childList:true, subtree:true});
  }
  diagIv = setInterval(function(){
    var a = document.querySelectorAll('.sb-ag').length; if (a > diag.agentsMax) diag.agentsMax = a;
    diag.speedF = speedF;   /* ⓪ 隐藏变速可观测（探针回读） */
    if (chartAnim && chartAnim.frontSeen > diag.waveSeen) diag.waveSeen = chartAnim.frontSeen;
    var k = [].slice.call(document.querySelectorAll('#kpiStrip .kpi')).filter(function(x){ return getComputedStyle(x).opacity === '0'; }).length;
    if (k > diag.kpiHiddenStart) diag.kpiHiddenStart = k;
    var at = document.getElementById("allTable");
    if (at && at.classList.contains("stamp") && !cleaned){
      var rws = at.querySelectorAll("tbody tr"); if (!rws.length) return;
      /* Ⓟ 卡顿修复：每 4 行抽样再按比例还原（全行 getComputedStyle 每 120ms 是写入期另一开销源） */
      var hid = 0, samp = 0;
      for (var i = 0; i < rws.length; i += 4){ samp++; if (getComputedStyle(rws[i]).opacity === '0') hid++; }
      hid = samp ? Math.round(hid * rws.length / samp) : 0;
      diag.tableTotal = rws.length;
      if (hid > diag.tableMaxHidden) diag.tableMaxHidden = hid;
      if (diag.tableMinHidden < 0 || hid < diag.tableMinHidden) diag.tableMinHidden = hid;
    }
  }, 120);
  window.__apSwarmDiag = diag;
}

/* 4) 引擎 */
var regionsDone = 0, totalRegions = 5, cleaned = false;
var skipRequested = false, preScrolled = false, chartPreScrollArmed = false;   /* ⑧ Esc 跳过 / ⑩ 预滚动已完成 / A 图表柱生长预滚动定时器已布防 */
var ORDER = [];   // stamp() 里按建造顺序记录，用于"镜头跟随施工"
var tableBuildStart = 0, rowF = 1, stampRowList = null;   /* rowF=写行打戳时刻捕获的隐藏变速因子（rowWritePos 用同值防失步）；stampRowList=打戳时缓存的行列表（rowWritePos 每帧复用，Ⓟ 卡顿修复） */
/* 智能体色板：深色主题=亮色（压暗底醒目）；浅色主题=中色调色板——名牌是「彩底+近黑字」，
   浅色页面底近白，亮色会沉底（writer 象牙白对底仅 1.02:1）；中色调色板保证名牌文字≥4.5:1、
   色块对页面底≥3:1（逐色已验）。data-theme 由 head 内联脚本同步置好，解析时已可用。 */
var CREW_DARK = { planner:"#f0c96a", retriever:"#7fd1ff", writer:"#f7f3e8", stylist:"#ff8fd8",
        eval:"#8fb8ff", guardrail:"#8dffb9", "red-team":"#ff6b60", renderer:"#b49bff", analyst:"#ff9a4d" };
var CREW_LIGHT = { planner:"#96731f", retriever:"#2e86a0", writer:"#5b7fa6", stylist:"#bf6488",
        eval:"#5474bd", guardrail:"#458455", "red-team":"#c25549", renderer:"#8468bd", analyst:"#b85c2e" };
var swarm = swarmBuild({
  key: KEY, speed: 1.5,   /* 2026-12-18 节奏调优：1.3→1.5 全局提速 15%（扫描线/打字/画框/计数/幕间），柱生长与写行节奏是真实时间锚点、不受此值影响 */
  rootMargin: "0px 0px 2400px 0px",
  crew: root.getAttribute("data-theme") === "light" ? CREW_LIGHT : CREW_DARK,
  you: false,   /* Ⓟ 2026-12-19 用户指定：移除跟随鼠标的 .sb-you「you」光标（纯标签 pill·无箭头字形）——它在终幕鱼群里是一条不淡出的「you」名牌鱼，用户要求去掉；置 false 后该光标全程不创建（youOn 直接 return），终幕只剩智能体箭头鱼群 */
  onRegionEnd: function(r){
    regionsDone++;
    diag.doneRegions = regionsDone;
    if (r && r.id === "kpiStrip") { kpiDone = true; if (kpiObs) { kpiObs.disconnect(); kpiObs = null; } }
    if (!skipRequested) scrollNextAfter(r);
    if (regionsDone >= totalRegions) setTimeout(function(){ if (window.__AP_NO_FINALE){ finishClean(); return; } fishFinale(finishClean); }, 700);   /* Ⓟ 第十七轮恢复终幕鱼群（用户：结尾要鱼群·炫酷、开始不要）：700ms 呼吸拍 → fishFinale（汇集→绕心→波次游偏离场）→ 完毕 finishClean（内含平滑回顶）；第十九轮：--no-finale 构建注入 __AP_NO_FINALE → 跳过鱼群直达 finishClean（有/无终幕鱼群两版交付） */
  }
});

function scrollNextAfter(r){
  var i = ORDER.indexOf(r);
  if (i < 0 || i >= ORDER.length - 1) return;
  var nx = ORDER[i + 1];
  if (!nx) return;
  var b = nx.getBoundingClientRect();
  if (b.top > innerHeight * 0.6 || b.bottom < 120)
    nx.scrollIntoView({ behavior: "smooth", block: "start" });
}

/* 明细行写入：代理 scene 真正开跑那一刻才给行排动画延迟（每 16ms 一行），
   与光标自上而下的扫行严格同步；表头行立刻放行 */
function stampRowsSync(){
  if (tableBuildStart || cleaned || skipRequested) return;   /* ⑧ 撤帘/ESC 后禁止再进场：防止收尾清理后又被回填 .stamp 与行动画延迟 */
  var at = $("#allTable"); if (!at) return;
  tableBuildStart = performance.now();
  rowF = speedF || 1;   /* ⓪ 隐藏变速：打戳时刻捕获因子（进行中写入保持原速） */
  at.querySelectorAll("thead tr").forEach(function(tr){ tr.style.opacity = "1"; });
  var rows = at.querySelectorAll("tbody tr");
  stampRowList = rows;   /* Ⓟ 卡顿修复：行列表缓存，rowWritePos 每帧复用（勿改回每帧 querySelectorAll） */
  for (var i = 0; i < rows.length; i++) rows[i].style.animationDelay = Math.min(0.10 + i * 0.024, 4.5) / rowF + "s";
  at.classList.add("stamp");
}
/* 写行光标的实时位置：按已经过的真实时间推出当前行，光标沿该行从左向右"写"过去 */
function rowWritePos(){
  var at = $("#allTable"); if (!at) return null;
  /* Ⓟ 卡顿修复：优先用打戳时缓存的行列表——本函数每帧被调，240+ 行 querySelectorAll+NodeList 分配是写入期最大每帧开销；
     swarm 期滚动懒加载已短路、行集中途不变，缓存安全 */
  var rows = stampRowList && stampRowList.length ? stampRowList : at.querySelectorAll("tbody tr");
  if (!rows.length) return null;
  if (!tableBuildStart){ var ps = $("#sbTableScene"); if (ps){ var pr = ps.getBoundingClientRect(); return { x: pr.left, y: pr.top }; } return null; }
  var el = ((performance.now() - tableBuildStart) / 1000) * rowF - 0.10;   /* ⓪ 隐藏变速：写行进度按因子缩放，与行 CSS 延迟同公式 */
  if (el < 0){
    var h = at.querySelector("thead tr");
    if (h){ var hr = h.getBoundingClientRect(); return { x: hr.left + 18, y: hr.top + hr.height / 2 }; }
    el = 0;
  }
  var idx = Math.min(rows.length - 1, Math.floor(el / 0.024));
  var row = rows[idx], r0 = row.getBoundingClientRect();
  /* ⑪ 容器跟随：明细表位于 #tableWrap（overflow:auto 固定高容器，表高约2843px≫容器约953px）内，
     写入期滚动该容器本身、令前锋行始终停在容器可视区内——表格在内部容器里，页面级滚动无济于事
     （页面 scrollY 触顶行仍被容器裁剪）。前锋行底缘贴近容器底缘(留36px)即把容器下推相同量，
     行距推进从而"自上而下写"全程可见。旧 innerHeight 钳制/回退基于错误基准（页面而非容器），一并移除。 */
  var tw = document.getElementById("tableWrap");
  if (tw && !cleaned) {
    var line = tw.getBoundingClientRect().bottom - 36;
    if (r0.bottom > line) { tw.scrollTop += Math.min(Math.round(r0.bottom - line), 90); r0 = row.getBoundingClientRect(); }
  }
  var frac = (el % 0.024) / 0.024; if (frac < 0) frac += 1;
  return { x: r0.left + 12 + frac * Math.min(420, r0.width * 0.42), y: r0.top + r0.height / 2 };
}
/* Ⓟ 终幕鱼群（2026-12-19 第十七轮用户：结尾要鱼群·炫酷，开头不要）——PTR 采样器在构建期记录各智能体
   光标（.sb-ag/.sb-you）的外观与最后屏幕位置；fishFinale 在收尾前把它们克隆成鱼群：汇集→绕心→向上飞离。
   开场鱼群（openingSwarm）按用户要求保持移除。 */
var PTR = {}, ptrOn = false, ptrRaf = 0;
function ptrKeyOf(el){
  if (el.classList.contains("sb-you")) return "you";
  var tag = el.querySelector(".sb-ag__tag");
  var tn = tag && tag.firstChild && tag.firstChild.nodeType === 3 ? tag.firstChild.textContent.trim() : "";
  return tn || "";
}
function trackPointers(){
  if (!ptrOn) return;
  ptrRaf = requestAnimationFrame(function(){
    if (cleaned){ ptrOn = false; return; }
    var els = document.querySelectorAll(".sb-ag, .sb-you");
    for (var i = 0; i < els.length; i++){
      var el = els[i], k = ptrKeyOf(el);
      if (!k) continue;
      var p = PTR[k];
      if (!p) p = PTR[k] = { html: "", hg: "", x: -1, y: -1, seen: false };
      var g = el.dataset.g || "arrow";
      var r = el.getBoundingClientRect();
      var cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      if (cx > -200 && cy > -200 && cx < innerWidth + 200 && cy < innerHeight + 200){
        p.x = cx; p.y = cy; p.seen = true;
        var tnow = performance.now();
        if (g !== p.hg || !p.html || tnow - (p.htmlAt || 0) > 500){ p.html = el.outerHTML; p.hg = g; p.htmlAt = tnow; }
      }
    }
    trackPointers();
  });
}
function fishFinale(done){
  if (cleaned || skipRequested){ done(); return; }   /* Ⓟ Esc 已跳过：不播终幕直接收尾（防定时器晚点触发建容器后又被下一帧移除） */
  ptrOn = false; if (ptrRaf) cancelAnimationFrame(ptrRaf);
  /* 活指针快照最新外观（字形/名牌现状），随后移除引擎覆盖层避免双影 */
  var live = document.querySelectorAll(".sb-ag, .sb-you");
  for (var i = 0; i < live.length; i++){
    var k = ptrKeyOf(live[i]);
    if (!k) continue;
    if (!PTR[k]) PTR[k] = { html: "", hg: "", x: -1, y: -1, seen: false };
    PTR[k].html = live[i].outerHTML;
  }
  var ov = document.querySelectorAll(".sb-layer, .sb-trace, .sb-you, .sb-ag");
  for (var j = 0; j < ov.length; j++){ if (ov[j].parentNode) ov[j].parentNode.removeChild(ov[j]); }
  var keys = Object.keys(PTR).filter(function(k){ return PTR[k].html; });
  if (!keys.length){ done(); return; }   /* 无任何指针（极端情形）：直接收尾 */
  var box = document.createElement("div");
  box.id = "sbFinale";
  box.style.cssText = "position:fixed;left:0;top:0;width:100vw;height:100vh;z-index:2147483001;pointer-events:none;overflow:hidden";
  document.body.appendChild(box);
  var cx = innerWidth / 2, cy = innerHeight / 2;
  var n = keys.length;
  var fish = keys.map(function(k, i){
    var w = document.createElement("div");
    w.innerHTML = PTR[k].html;
    var el = w.firstChild;
    box.appendChild(el);
    var sx = PTR[k].seen ? PTR[k].x : (Math.random() < 0.5 ? -80 : innerWidth + 80);
    var sy = PTR[k].seen ? PTR[k].y : Math.random() * innerHeight;
    el.style.transformOrigin = "0 0";                     /* Ⓟ 旋转轴心=锚点（箭头尖在 0,0），向上飞时绕尖转、尖领先 */
    return { el: el, sx: sx, sy: sy,
      tag: el.querySelector(".sb-ag__tag"),               /* Ⓟ 名牌缓存（向上飞时快速淡出，只留箭头） */
      r: 55 + Math.random() * 5,                           /* Ⓟ 2026-12-19 用户：绕直径≈3cm的圆（半径≈57px=3cm/2）转，个体微差保自然；原 46-166px 错层 */
      ph: (i / n) * Math.PI * 2 + Math.random() * 0.6,    /* 入射角均布 */
      om: 3.2 + (Math.random() - 0.5) * 0.8,              /* 角速度≈0.5圈/s，1.8s约0.9圈 */
      wob: Math.random() * Math.PI * 2,
      jx: Math.random() - 0.5, jy: Math.random() - 0.5,
      sc: 70 + Math.random() * 90,                        /* Ⓟ 第二十七轮用户：出发时径向外扩距离(px)——升空即刻破环形队形 */
      dep: 0,                                             /* Ⓟ 第三十轮：错峰取消、全员同时出发（实际指派见出发 IIFE） */
      dur: 0.5 + Math.random() * 0.18,                    /* Ⓟ 占位：实际时长按水平位置(中间快/两边慢)在出发 IIFE 重新指派 */
      rot: 40 + Math.random() * 16,                       /* Ⓟ 目标转角(度·顺时针)：箭头尖左上→朝上 */
      wf: 7 + Math.random() * 6,                          /* Ⓟ 游动摆动角频率(rad/s) */
      wa: 5 + Math.random() * 9,                          /* Ⓟ 游动摆动幅度(px) */
      ey: -(150 + Math.random() * 70),                    /* Ⓟ 飞出高度（屏幕顶之上，错层） */
      sw: false };                                        /* Ⓟ 出发时是否已切箭头字形 */
  });
  var T_A = 0.7, T_B = 1.8, T_C = 0.8;  /* 汇集 / 绕心旋转 / 游偏离场（第三十轮：取消错峰等待＋中间快两边稍慢，最慢~0.59s即出，T_C 1.75→0.8s；终幕共 ~3.3s） */
  var upSent = false;   /* 向上飞离相位只触发一次「拉回第一屏」滚动 */
  var t0 = performance.now();
  var easeIO = function(p){ return p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2; };
  var easeIn = function(p){ return p * p; };   /* 第29轮：p^3→p^2——p^3 前段近乎悬停，错峰出发被淹没成『齐刷刷』；p^2 起步即可见位移、仍加速＝窜出感，先后次序更清楚 */
  function orbitPos(f, t){
    var th = f.ph + f.om * t;
    var rr = f.r * (1 + 0.13 * Math.sin(2.1 * t + f.wob));
    return { x: cx + rr * Math.cos(th), y: cy + rr * Math.sin(th) };   /* Ⓟ 2026-12-19 用户：正圆（原 0.62 扁椭圆） */
  }
  /* Ⓟ 第三十轮用户：取消「错峰等待」——原 dep=rank*0.12 会让部分指针在轨道点冻结近 1s 才出发，
     产生"原地等一小会儿再飞"的观感；改为全员同时出发(dep=0)、零等待。
     但保留"有快有慢"：飞行时长按水平位置分档——越靠近竖直中轴线(环顶/环底，|cos(th)|≈0)
     dur 越短飞越快，越靠两侧(环左/环右，|cos(th)|≈1)dur 越长飞稍慢。中间天然领先，起飞即窜出 */
  (function(){
    fish.forEach(function(f){
      var th = f.ph + f.om * (T_A + T_B);          /* 出发瞬间的轨道角 */
      var hn = Math.abs(Math.cos(th));             /* 水平偏心率：0=中间(顶/底) 1=两边(左/右) */
      f.dep = 0;                                    /* 无错峰，立即出发 */
      f.dur = (0.38 + Math.random() * 0.06) * (1 + 0.35 * hn);   /* 中间≈0.38-0.44s 快，两边≈0.51-0.59s 稍慢 */
    });
  })();
  function step(){
    if (cleaned){ if (box.parentNode) box.parentNode.removeChild(box); return; }
    var t = (performance.now() - t0) / 1000;
    var i, f, q, p;
    if (t < T_A){                    /* ① 汇集：各自最后位置→轨道入射点（入射点随时间移动，与②无缝衔接） */
      p = easeIO(t / T_A);
      for (i = 0; i < n; i++){
        f = fish[i]; q = orbitPos(f, t);
        f.el.style.transform = "translate3d(" + (f.sx + (q.x - f.sx) * p) + "px," + (f.sy + (q.y - f.sy) * p) + "px,0)";
        f.el.style.opacity = String(Math.min(1, t / 0.25));
      }
    } else if (t < T_A + T_B){       /* ② 绕心旋转：椭圆轨道+径向波动，沿用①的目标函数故无跳变 */
      for (i = 0; i < n; i++){
        f = fish[i]; q = orbitPos(f, t);
        f.el.style.transform = "translate3d(" + q.x + "px," + q.y + "px,0)";
        f.el.style.opacity = "1";
        if (f.tag) f.tag.style.opacity = String(Math.max(0, 1 - (t - T_A) / T_B / 0.45));   /* 第29轮：名牌随绕心旋转渐隐（前45%轨道褪完）——小环上名牌重叠成团掩盖个体，出发前褪成纯箭头，级联先后可辨 */
      }
    } else if (t < T_A + T_B + T_C){ /* ③ 波次游偏离场（第十七轮用户：不要所有指针生硬直直飞上去——中间的先动、其他马上跟上，绕尖转向朝上＋游动摆动，像鱼群突然游走） */
      var tC = t - T_A - T_B;
      if (!upSent){ upSent = true; try { window.scrollTo({ top: 0, behavior: "smooth" }); } catch(e){} }
      for (i = 0; i < n; i++){
        f = fish[i]; q = orbitPos(f, T_A + T_B);          /* 出发点＝T_B 末的轨道位置 */
        var lt = tC - f.dep;                               /* 本枚局部时间（<=0＝未出发，候在轨道点；子级 sb-bob 仍微浮不冻结） */
        if (lt <= 0){
          f.el.style.transform = "translate3d(" + q.x + "px," + q.y + "px,0)";
          continue;
        }
        if (!f.sw){ f.el.dataset.g = "arrow"; f.sw = true; }   /* 出发即切箭头字形（已是箭头则 no-op），方能尖朝上 */
        p = easeIn(Math.min(1, lt / f.dur));               /* easeIn 加速＝突然游走的窜出感 */
        var wig = Math.sin(lt * f.wf + f.wob) * f.wa * (1 - p * 0.55);   /* 游动摆动：横向正弦、随加速衰减（非生硬直线） */
        /* 第二十七轮用户：不要整环保持队形上浮、到第一屏才散——出发即破队形：
           每枚鱼沿「圆心→自身」半径方向径向外扩，圆环在出发那一刻弹开四散，再加速向上离场 */
        var dx = q.x - cx, dy = q.y - cy, dl = Math.sqrt(dx * dx + dy * dy) || 1;
        var burst = f.sc * p;
        var tx = q.x + (dx / dl) * burst * 0.35 + f.jx * 12 + wig;             /* 径向外扩＋轻微横向展开＋摆动 */
        var ty = q.y + (dy / dl) * burst * 0.15 + (f.ey - q.y) * p;     /* 径向分量衰减、向上为主驱，冲出屏幕顶 */
        f.el.style.transform = "translate3d(" + tx + "px," + ty + "px,0) rotate(" + (f.rot * Math.min(1, lt / 0.22)) + "deg)";
        if (f.tag) f.tag.style.opacity = "0";   /* 第29轮修：名牌已在相位②绕心时渐隐完毕，此处钉死为0——原 1-lt/0.18 会在出发瞬间把名牌重置回全显 */
      }
    } else {
      if (box.parentNode) box.parentNode.removeChild(box);
      done();
      return;
    }
    requestAnimationFrame(step);
  }
  requestAnimationFrame(step);
}
function finishClean(){
  if (cleaned) return; cleaned = true;
  dropIntro();
  var ob = document.getElementById("sbOpening"); if (ob) ob.remove();   /* Ⓟ 开场鱼群容器兜底移除（其 step 在 cleaned/skip 时亦自清理） */
  var fb = document.getElementById("sbFinale"); if (fb) fb.remove();   /* Ⓟ 终幕容器兜底移除（正常由 fishFinale step else 分支移除；Esc 路径保险） */
  if (diagIv) { clearInterval(diagIv); diagIv = null; }
  if (kpiObs) { kpiObs.disconnect(); kpiObs = null; }
  root.classList.remove("swarm-js");
  /* 撤帘后页面滚动条回归（内容宽收窄约17px）：派发一次 resize 让 ECharts 重适配新容器宽，防图表溢出 */
  try { window.dispatchEvent(new Event("resize")); } catch(e){}
  GATED.forEach(function(id){ openGate(id, true); });   /* ⑧ 收尾一律无动画终态：图表柱瞬时满高（正常流图表已放行，此处为 no-op） */
  var at = $("#allTable"); if (at) at.classList.remove("stamp");
  /* ⑪ 收尾复位：跟随前锋时 tableWrap 被滚到中后部，撤帘后归零，交付页明细表从首行起视 */
  var tw0 = document.getElementById("tableWrap"); if (tw0) tw0.scrollTop = 0;
  try { window.scrollTo({ top: 0, behavior: "smooth" }); } catch(e) {}
}

/* ⑧ 图表终态强制：未放行→直接以终态开门（柱瞬时满高）；已放行且正在生长→clear+重建瞬时钉到终高。
   杜绝 Esc 后"柱子还在生长"的残留动画（ESC 时图表在首屏可见，生长过程会被用户看到）。 */
function forceChartFinal(){
  var id = "cDistrict", g = gates[id], inst = insts[id];
  if (!g || !inst) return;
  if (!g.open) { openGate(id, true); return; }
  try {
    var opt = g.last[0];
    opt.animation = false;
    inst.clear();
    inst.setOption(opt, g.last[1]);
  } catch(e){}
}
/* ⑧ Esc 跳过全部（纯功能，界面上无任何提示文字）：先瞬时回顶+图表终态+finishClean 揭示全部，
   令中下区域离屏待命；再 swarm.skip() 结束当前区域时间线。此后 runNext/enqueue 见 .swarm-done
   标记直接拦截（L879），队列自然排空，不会在已完成页面上"僵尸施工"。 */
function skipAll(){
  if (cleaned) return;
  skipRequested = true;
  try { window.scrollTo(0, 0); } catch(e){}
  forceChartFinal();
  /* 先标记后 skip：swarm.skip()→tl.finish()→onDone→runNext 在 finish() 内同步触发；
     库 runNext 已加 .swarm-done 守卫（vendored 库 AP 补丁），标记必须先于 skip 就位，
     否则队列里的下一区域会在 ESC 后于已清理页面上继续开建（僵尸施工） */
  var regs = document.querySelectorAll("[data-swarm]");
  for (var i = 0; i < regs.length; i++){ regs[i].classList.add("swarm-done"); regs[i].dataset.sbQueued = "1"; }
  finishClean();
  try { swarm.skip(); } catch(e){}
  var ov = document.querySelectorAll(".sb-layer, .sb-trace, .sb-you, .sb-ag");
  for (var j = 0; j < ov.length; j++){ if (ov[j].parentNode) ov[j].parentNode.removeChild(ov[j]); }
}
/* ⑩ 幕间预滚动：图表幕 scene 进度≥0.75 时提前把镜头移向明细幕，令滚动行程与
   明细幕的标题打字/画框重叠，消除幕间约 1s 的"空档"死区。 */
function preScrollNext(region){
  if (skipRequested || cleaned) return;
  var i = ORDER.indexOf(region);
  if (i < 0 || i >= ORDER.length - 1) return;
  var nx = ORDER[i + 1];
  if (!nx) return;
  var b = nx.getBoundingClientRect();
  if (b.top <= innerHeight * 0.6 && b.bottom >= 120) return;
  nx.scrollIntoView({ behavior: "smooth", block: "start" });
}

/* 5) 光标编排 */
function wire(){
  /* ⑧ Esc = 跳过全部（无提示文字，仅功能；用户已知此功能）
     ⓪ Ctrl+↑/↓ = 三档循环（1x/1.5x/2x），Ctrl+0 = 直回 1x —— 按键时鼠标位置短暂浮现速度提示后淡出 */
  addEventListener("keydown", function(e){
    if (e.key === "Escape") { skipAll(); return; }
    if (cleaned || !e.ctrlKey || e.shiftKey || e.altKey || e.metaKey) return;
    if (e.key === "ArrowUp") { cycleSpeed(1); e.preventDefault(); }
    else if (e.key === "ArrowDown") { cycleSpeed(-1); e.preventDefault(); }
    else if (e.key === "0" || e.code === "Digit0" || e.code === "Numpad0") { resetSpeed(); e.preventDefault(); }
  });
  var cd = $("#cDistrict");
  if (cd) cd.addEventListener("swarm:scene", function(e){
    if (!e.detail) return;
    if (e.detail.progress > diag.sceneMax) diag.sceneMax = e.detail.progress;
    if (e.detail.progress >= 0.62) {
      diag.sceneOpened = true; openGate("cDistrict");
      /* ⑩+A 幕间预滚动改绑柱体真实生长（非场景进度）：柱放行后需 ~1.66s 长完，原 0.75 进度
         仅在放行后 ~0.3s 就切镜头、把 ⑫ 前锋贴柱尖的高潮拦腰切断；改为放行后 1.8s 再预滚动——
         柱体完整长出并被短暂赏析后镜头才移向明细幕，滚动行程仍与明细幕标题打字重叠（消死区不变） */
      if (!chartPreScrollArmed) {
        chartPreScrollArmed = true;
        /* 预滚动延迟 = 柱长完时刻(1660ms/f，⓪隐藏变速随 f 缩放) + 140ms 赏析拍 */
        setTimeout(function(){
          if (!preScrolled && !cleaned && !skipRequested) { preScrolled = true; preScrollNext(cd.closest("[data-swarm]")); }
        }, 140 + 1660 / (chartAnim && chartAnim.f ? chartAnim.f : 1));
      }
    }
  });
  /* 单光标跟生长前锋：柱从左向右被拉出，光标贴前锋在柱行间上行 */
  swarm.anchor("区县柱", barWavePos, { at: 0.5, by: "analyst", hold: 2.6, glyph: "pen", label: "区县柱",
    doing: function(){ return "从左向右拉出 " + (chartAnim ? chartAnim.n : 15) + " 根柱"; } });
  var ps = $("#sbTableScene");
  if (ps){
    ps.addEventListener("swarm:scene", function(e){ if (e.detail && e.detail.progress > 0) stampRowsSync(); });
    swarm.anchor("写入明细", rowWritePos, { at: 0.06, by: "writer", hold: 3.1, glyph: "pen", label: "写入明细", on: "#sbTableScene",
      doing: "自上而下逐行写入" });
  }
  /* 彩蛋：点击左上角星徽 → 重播整段开场动画（库内置 replay：清一次性标记并刷新） */
  var em = $(".emblem");
  if (em) em.addEventListener("click", function(){
    try { swarm.replay(); } catch(e){ sessionStorage.setItem("ap-swarm","0"); location.reload(); }
  });
  /* Ⓟ 2026-12-19 用户：右键 CM 徽标 → 勾选/取消「自动播放开场动画」（openSwarmMenu，写 localStorage ap-swarm-off）。
     左键＝重播彩蛋、右键＝动画开关，事件不同互不干扰 */
  if (em) em.addEventListener("contextmenu", function(e){
    e.preventDefault(); e.stopPropagation();
    openSwarmMenu(e.clientX, e.clientY);
  });
  /* Ⓟ 终幕鱼群：构建期启动指针采样器（记录各智能体光标的外观与最后屏幕位置，供 fishFinale 克隆鱼群）；
     采样器在 cleaned 时自停，fishFinale 播放前置 ptrOn=false 并 cancel rAF */
  ptrOn = true; trackPointers();
  applySpeed();   /* ⓪ 幕布期已按变速键的话在此补用（job 未建，o.speed 直接生效） */
}

/* Ⓟ 动画开关弹窗（2026-12-19 用户：右键 CM 徽标→勾选「自动」）：写 localStorage "ap-swarm-off"——
   门禁 HEAD_SNIP 本就读取此键（="1" 即永久跳过开场动画），这是首个启用该预埋键的 UI。
   勾选→"0"（下次打开播放）；取消→"1"（以后不再播放）。 */
var swMenuEl = null, swMenuCloser = null;
function closeSwarmMenu(){
  if (swMenuCloser){ removeEventListener("mousedown", swMenuCloser, true); removeEventListener("keydown", swMenuCloser, true); swMenuCloser = null; }
  if (swMenuEl){ swMenuEl.remove(); swMenuEl = null; }
}
function openSwarmMenu(x, y){
  closeSwarmMenu();
  var on = true;
  try { on = localStorage.getItem("ap-swarm-off") !== "1"; } catch(e){}
  var m = document.createElement("div");
  m.id = "sbSwarmMenu";
  /* 第二十七轮用户：尽可能轻量——只留复选框＋「自动」二字，无副提示 */
  m.style.cssText = "position:fixed;z-index:2147483003;padding:7px 12px;border-radius:8px;" +
    "background:rgba(20,22,26,.96);border:1px solid rgba(240,201,106,.5);box-shadow:0 6px 18px rgba(0,0,0,.45);" +
    "font:500 13px/1 system-ui,'Segoe UI',sans-serif;color:#f0c96a;";
  m.innerHTML =
    '<label style="display:flex;align-items:center;gap:7px;cursor:pointer;user-select:none">' +
    '<input type="checkbox" ' + (on ? "checked" : "") + ' style="width:14px;height:14px;accent-color:#bb944e;cursor:pointer">' +
    '<span>自动</span></label>';
  document.body.appendChild(m);
  var mw = m.offsetWidth, mh = m.offsetHeight;
  m.style.left = Math.min(Math.max(8, x), Math.max(8, innerWidth - mw - 8)) + "px";
  m.style.top  = Math.min(Math.max(8, y), Math.max(8, innerHeight - mh - 8)) + "px";
  swMenuEl = m;
  var cb = m.querySelector("input");
  cb.addEventListener("change", function(){
    try { localStorage.setItem("ap-swarm-off", cb.checked ? "0" : "1"); } catch(e){}
    /* 第二十七轮用户：屏幕中下方不要出现任何文字提醒，勾选后短暂亦即关闭 */
    setTimeout(closeSwarmMenu, 500);
  });
  swMenuCloser = function(ev){
    if (ev.type === "mousedown" && m.contains(ev.target)) return;
    if (ev.type === "keydown" && ev.key !== "Escape") return;
    closeSwarmMenu();
  };
  setTimeout(function(){
    addEventListener("mousedown", swMenuCloser, true);
    addEventListener("keydown", swMenuCloser, true);
  }, 0);
}
/* swarmNote 瞬态提示已按第二十七轮用户要求移除（勾选开关不再有任何底部文字提醒） */
setTimeout(function(){
  try{
    watchKpis();
    stamp(); wire(); installDiag();
    diag.active = !!swarm.active;
    if (!swarm.active) { finishClean(); return; }
    /* 撤帘双条件：>=650ms 且 app.js 已渲染完（KPI卡已生成），最长 4s；杜绝"壳先闪→帘再落" */
    var waited = 0;
    var iv = setInterval(function(){
      if (cleaned) { clearInterval(iv); return; }   /* ⑧ Esc 已跳过：不再启动动画 */
      waited += 100;
      var ready = !!window.__TEST_HOOKS && document.querySelectorAll("#kpiStrip .kpi").length >= 3;
      if ((ready && waited >= 650) || waited >= 4000) {
        clearInterval(iv);
        /* Ⓟ 开场鱼群已按用户要求移除（2026-12-18 第十三轮）：撤帘即撤门禁开工构建，
           帘 450ms 淡出与开工自然交叠（题字 dissolving、看板自帘中渐显） */
        fadeCurtain();
        dropIntro();
        /* Ⓟ 2026-12-19 开场卡顿修复（用户：光标群最初出现时卡顿一下子；headless 软件渲染复现不出、
           帧间隔全绿，定位为真机 GPU 合成爆发）：原先 dropIntro 的整页显形 paint 与 swarm.start 的
           7~9 个光标图层（will-change:transform＋drop-shadow/box-shadow 滤镜＋bob 动画）同帧窗启动而叠加。
           延迟 120ms 把两个爆发错峰——先让显形 paint 落定、智能体再登场（幕布仍在淡出，观感自然）。 */
        setTimeout(function(){
          if (cleaned || skipRequested) return;
          try { swarm.start(); } catch(e){ console.error("[ap-swarm]", e); finishClean(); }
        }, 120);
      }
    }, 100);
  } catch(e){ console.error("[ap-swarm]", e); finishClean(); }
}, 0);
/* 6) 开场幕布：先展示导入界面，杜绝"先见完整页面→消失→动画"的闪帧；配色随主题 */
var intro = null;
if (root.classList.contains("swarm-js")) {
  intro = document.createElement("div");
  intro.id = "sbIntro";
  intro.innerHTML = '<div class="sbIntroCard"><div class="sbIntroKicker">AP-COCKPIT BUILD</div>' +
    '<div class="sbIntroTitle">应付账款压降专项攻坚</div>' +
    '<div class="sbIntroBar"><span></span></div>' +
    '<div class="sbIntroHint">正在唤起智能体现场构建看板…</div></div>';
  document.body.appendChild(intro);
}
function dropIntro(){
  var g = document.getElementById("sbGateCss"); if (g && g.parentNode) g.parentNode.removeChild(g);
  if (!intro) { var gi = document.getElementById("sbIntro"); if (gi && !gi.classList.contains("out")) { gi.classList.add("out"); setTimeout(function(){ if (gi.parentNode) gi.parentNode.removeChild(gi); }, 480); } return; }
  intro = null;
  var el = document.getElementById("sbIntro"); if (!el) return;
  el.classList.add("out");
  setTimeout(function(){ if (el.parentNode) el.parentNode.removeChild(el); }, 480);
}
/* Ⓟ 只撤帘、不撤门禁（2026-12-18 开场鱼群）：门禁保持=页面隐藏=暗色舞台；随后 dropIntro 负责撤门禁。
   帘已不在 DOM 时 dropIntro 走 !intro 分支仅撤门禁，幂等安全。 */
function fadeCurtain(){
  if (!intro) return;
  intro = null;
  var el = document.getElementById("sbIntro"); if (!el) return;
  el.classList.add("out");
  setTimeout(function(){ if (el.parentNode) el.parentNode.removeChild(el); }, 480);
}

/* Ⓟ 开场鱼群（openingSwarm）按用户要求保持移除（2026-12-19 第十七轮：结尾要鱼群、开始不要）：
   撤帘→撤门禁→直接开工；幕布淡出与构建开场自然交叠。引擎智能体指针（.sb-ag）照常随构建显影（PTR 采样器为其录像供终幕鱼群）。 */

/* 保险丝：无论发生什么，60 秒后页面必定完整可用（2026-12-19 第十七轮：终幕鱼群已恢复，全流程 ~26s，60s 余量充足） */
setTimeout(function(){ skipAll(); }, 60000);
})();
