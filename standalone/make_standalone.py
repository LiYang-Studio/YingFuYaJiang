# -*- coding: utf-8 -*-
"""构建单文件离线版驾驶舱：echarts + SheetJS + 数据 + 逻辑 全部内嵌进一个 HTML。
公司电脑零安装：双击打开，拖入最新 xlsx 即刷新。"""
import hashlib
import json
import sys
from pathlib import Path

BASE = Path(r"D:\LocalAI\ap_cockpit")
sys.path.insert(0, str(BASE))
import app  # 复用服务端 compute()

OUT = BASE / "standalone" / "AP-cockpit-offline.html"

cfg = json.loads((BASE / "config.json").read_text(encoding="utf-8"))
data_json = app.compute(cfg)
assert "</" not in data_json.replace("</", "")  # sanity
data_safe = data_json.replace("</", "<\\/")

css = (BASE / "static" / "style.css").read_text(encoding="utf-8")
css += """
#dropHint{position:fixed;inset:0;z-index:999;display:flex;align-items:center;justify-content:center;
  background:rgba(6,16,34,.78);border:3px dashed rgba(217,180,91,.65);font-size:26px;color:#f2d488;letter-spacing:2px}
#dropHint.hidden{display:none}
"""

echarts = (BASE / "static" / "echarts.min.js").read_text(encoding="utf-8")
xlsxjs = (BASE / "static" / "xlsx.full.min.js").read_text(encoding="utf-8")
core = (BASE / "standalone" / "app_core.js").read_text(encoding="utf-8")
TOKENS = ("@@CSS@@", "@@ECHARTS@@", "@@XLSX@@", "@@INIT@@", "@@CORE@@")
for name, src in (("echarts", echarts), ("xlsx", xlsxjs), ("core", core), ("css", css), ("data", data_safe)):
    if any(t in src for t in TOKENS):
        raise SystemExit(f"{name} 含占位符冲突")

html = """<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>应付账款专项攻坚 · 数据驾驶舱（离线版）</title>
<style>
@@CSS@@
</style>
</head>
<body>
<header class="topbar">
  <div class="brand">
    <span class="emblem">
      <svg viewBox="0 0 64 64" width="50" height="50" aria-hidden="true">
        <circle cx="32" cy="32" r="29" fill="none" stroke="#d9b45b" stroke-width="2.2"/>
        <circle cx="32" cy="32" r="24" fill="none" stroke="rgba(217,180,91,.4)" stroke-width="1"/>
        <polygon points="32,11 37.9,25 52.5,26.2 41.1,36 44.9,50.3 32,42.2 19.1,50.3 22.9,36 11.5,26.2 26.1,25" fill="#d9b45b"/>
      </svg>
    </span>
    <div class="titles">
      <h1>应付账款专项攻坚<span class="sep">·</span>数据驾驶舱</h1>
      <p class="sub">存量挂账压降 · 付款计划攻坚 · 清欠协同作战</p>
    </div>
  </div>
  <div class="statusbox">
    <div class="live-row"><span class="live"></span><span id="runStatus">离线模式</span>
      <button id="reloadBtn" class="ghostbtn" type="button">载入新数据</button></div>
    <div class="small">数据截止：<b id="dataTime">—</b></div>
    <div class="small">页面更新：<b id="pageTime">—</b></div>
  </div>
</header>

<section class="kpis" id="kpiStrip"></section>

<main class="grid">
  <section class="panel span4">
    <h2>应付余额变动轨迹<span class="unit">单位：亿元</span></h2>
    <div id="cBridge" class="chart h360"></div>
  </section>
  <section class="panel span2">
    <h2>本月攻坚完成率</h2>
    <div id="cGauge" class="chart h260"></div>
    <p id="gaugeNote" class="note"></p>
  </section>

  <section class="panel span2">
    <h2>当前应付余额构成<span class="unit">亿元 · 按付款条件拆解</span></h2>
    <div id="cCond" class="chart h320"></div>
  </section>
  <section class="panel span2">
    <h2>区县挂账 TOP10<span class="unit">亿元</span></h2>
    <div id="cDistrict" class="chart h320"></div>
  </section>
  <section class="panel span2">
    <h2>项目阶段分布</h2>
    <div id="cStage" class="chart h320"></div>
  </section>

  <section class="panel span3">
    <h2>欠费与应付对照<span class="unit">亿元</span></h2>
    <div id="cGap" class="chart h300"></div>
  </section>
  <section class="panel span3">
    <h2>付款计划与支付进度<span class="unit">亿元</span></h2>
    <div id="cPlan" class="chart h300"></div>
    <p class="note">缺口 = 按项目逐条 MAX(到期计划−累计支付, 0) 加总 · 其中设备类到期 <b id="equipPlan">—</b> 亿元 · 本年剩余到期 <b id="yearLeft">—</b> 亿元</p>
  </section>

  <section class="panel span6">
    <h2>挂账余额 TOP10 项目<span class="hint">攻坚重点清单</span></h2>
    <div class="tablewrap"><table id="topTable"></table></div>
  </section>

  <section class="panel span6">
    <h2>全量项目明细检索<span class="hint" id="rowStat"></span></h2>
    <div class="filters">
      <input id="q" type="search" placeholder="项目编号 / 项目名称关键词">
      <select id="fDist"><option value="">全部区县</option></select>
      <select id="fType"><option value="">委托 / 直签</option></select>
      <select id="fStage"><option value="">全部阶段</option></select>
      <label class="chk"><input id="fDec" type="checkbox"> 仅看本月拟付款</label>
      <span class="pagebox">
        <button id="prev" class="ghostbtn" type="button">‹ 上一页</button>
        <span id="pageInfo"></span>
        <button id="next" class="ghostbtn" type="button">下一页 ›</button>
      </span>
    </div>
    <div class="tablewrap"><table id="allTable"></table></div>
  </section>
</main>

<footer>
  <button id="caliberBtn" class="ghostbtn" type="button">数据口径说明</button>
  <span class="small">数据文件：<span id="srcName">—</span> · 数据刷新：把最新 xlsx 拖进本页，或点右上「载入新数据」 · 本页完全离线，不联网</span>
</footer>

<div id="caliberModal" class="modal hidden">
  <div class="modalbox">
    <h3>数据口径说明</h3>
    <table id="caliberTable"></table>
    <button id="caliberClose" class="ghostbtn" type="button">关 闭</button>
  </div>
</div>

<div id="dropHint" class="hidden">松开鼠标 · 载入最新数据文件</div>
<input type="file" id="filePick" accept=".xlsx,.xls" hidden>

<script>
@@ECHARTS@@
</script>
<script>
@@XLSX@@
</script>
<script>
window.__INITIAL_DATA__ = @@INIT@@;
</script>
<script>
@@CORE@@
</script>
</body>
</html>
"""

out = (html.replace("@@CSS@@", css)
          .replace("@@ECHARTS@@", echarts)
          .replace("@@XLSX@@", xlsxjs)
          .replace("@@INIT@@", data_safe)
          .replace("@@CORE@@", core))
OUT.write_text(out, encoding="utf-8")
print("written:", OUT, OUT.stat().st_size, "bytes")
print("sha256:", hashlib.sha256(out.encode("utf-8")).hexdigest())
k = json.loads(data_json)["kpi"]
print("embedded J =", k["J"], " AL =", k["AL"])
