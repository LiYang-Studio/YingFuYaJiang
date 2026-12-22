# -*- coding: utf-8 -*-
"""构建「示例数据演示版」驾驶舱单文件（供仓库公开展示，零真实业务数据）。

与 make_standalone_swarm.py --stateless（开场动画·无状态版·结尾鱼群，即交付版形态）
走完全相同的模板与构建管线，唯一区别是全部数据源替换为虚构示例数据：
  - 主台账数据:   app.compute(示例配置) ← sample_data/示例台账.xlsx（12个虚构项目）
  - 手工四列:     demo_data/manual_cols_sample.json
  - 压降分类清单: demo_data/cls_list_sample.json + cls_manual_sample.json
  - 欠费回收:     demo_data/hk_plan_sample.json + hk_bridge_sample.json + hk_recv_sample.json
  - 11月已回款叠加: demo_data/hk_nov_extra_sample.json（注入 window.__HK_NOV_EXTRA）
所有示例数据均为虚构（示例市/示例区A-D/SF-2026-xxx编号），不含任何真实业务信息。

用法: python demo/build_demo.py
产物: demo/YingFuYaJiang-WZT-YQ-sample.html（双击即开，自带开场构建动画）
"""
import hashlib
import json
import sys
from pathlib import Path

BASE = Path(__file__).resolve().parents[1]
SW = BASE / "standalone" / "swarm"
DD = BASE / "demo_data"
SD = BASE / "sample_data"
OUT = BASE / "demo" / "YingFuYaJiang-WZT-YQ-sample.html"
sys.path.insert(0, str(BASE))
import app  # 复用服务端 compute()

STATELESS = True    # 与交付版一致：开场动画·无状态版·结尾鱼群
NO_FINALE = False

cfg = {
    "port": 8799, "host": "127.0.0.1",
    "xlsx_path": str(SD / "示例台账.xlsx"),
    "rep_xlsx": str(SD / "支付报账单清单.xlsx"),
    "prov_xlsx": "", "fallback_xlsx": "",
    "district_map": str(SD / "district_map.json"),
    "project_master": str(SD / "project_master.json"),
    "id_alias": {}, "max_age_days": 7,
}
data_json = app.compute(cfg)
data_safe = data_json.replace("</", "<\\/")

css = (BASE / "static" / "style.css").read_text(encoding="utf-8")
echarts = (BASE / "static" / "echarts.min.js").read_text(encoding="utf-8")
xlsxjs = (BASE / "static" / "xlsx.full.min.js").read_text(encoding="utf-8")
appjs = (BASE / "static" / "app.js").read_text(encoding="utf-8")
idx = (BASE / "index.html").read_text(encoding="utf-8")

def _load(name):
    return json.loads((DD / name).read_text(encoding="utf-8"))

def _s(o):
    return json.dumps(o, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")

# 手工四列基准（虚构）
M4 = _load("manual_cols_sample.json")
M4S = _s(M4)
# 压降分类清单（虚构）
CLS_LIST = _load("cls_list_sample.json")
CLS_MANUAL = _load("cls_manual_sample.json")
CLS_LIST_S, CLS_MANUAL_S = _s(CLS_LIST), _s(CLS_MANUAL)
# 欠费回收固化数据（虚构）
HK_PLAN, HK_BRIDGE, HK_RECV = (_load("hk_plan_sample.json"),
                               _load("hk_bridge_sample.json"),
                               _load("hk_recv_sample.json"))
HK_PLAN_S, HK_BRIDGE_S, HK_RECV_S = _s(HK_PLAN), _s(HK_BRIDGE), _s(HK_RECV)
HK_DATE = "2026-12-17"   # 与交付版一致的日期标签（非业务数据）
# 11月已回款叠加（虚构，注入 window.__HK_NOV_EXTRA——与本地构建 hk_nov_extra_local.js 同机制）
NOV = _load("hk_nov_extra_sample.json")
appjs = "window.__HK_NOV_EXTRA = " + json.dumps(NOV, ensure_ascii=False, separators=(",", ":")) + ";\n" + appjs

glue = (SW / "glue.js").read_text(encoding="utf-8")
swcss = (SW / "swarm-build.css").read_text(encoding="utf-8")
override_css = (SW / "ap-overrides.css").read_text(encoding="utf-8")

# ---- swarm-build.js: strip ESM exports, wrap as global-exposing IIFE ----
lib = (SW / "swarm-build.js").read_text(encoding="utf-8")
n1 = lib.count("export function swarmBuild")
n2 = lib.count("export function projector")
n3 = lib.count("export default swarmBuild;")
if (n1, n2, n3) != (1, 1, 1):
    raise SystemExit(f"swarm-build.js 导出标记异常: {n1},{n2},{n3}")
lib = lib.replace("export function swarmBuild", "function swarmBuild")
lib = lib.replace("export function projector", "function projector")
lib = lib.replace("export default swarmBuild;", "")
if "export" in lib:
    raise SystemExit("lib 仍含 export")
swarm_src = "(function(){\n" + lib + "\nwindow.swarmBuild = swarmBuild;\n})();\n" + glue

HEAD_SNIP = (
    '<script>(function(){try{var k="ap-swarm";'
    'var reduce=matchMedia("(prefers-reduced-motion: reduce)").matches;'
    'var lean=(navigator.connection&&navigator.connection.saveData)||matchMedia("(prefers-reduced-data: reduce)").matches;'
    'var off=false,seen=false;'
    'try{off=localStorage.getItem(k+"-off")==="1";}catch(e){}'
    'try{seen=sessionStorage.getItem(k)==="1";}catch(e){}'
    'if(!reduce&&!lean&&!seen&&!off){document.documentElement.classList.add("swarm-js");'
    'var st=document.createElement("style");st.id="sbGateCss";'
    'st.textContent=".swarm-js body *{visibility:hidden}.swarm-js #sbIntro,.swarm-js #sbIntro *{visibility:visible}.swarm-js #sbOpening,.swarm-js #sbOpening *{visibility:visible}";'
    'document.head.appendChild(st);document.documentElement.dataset.swarmjs="1";window.__AP_QUIET_TOASTS=true;'
    + ('var st2=document.createElement("style");st2.textContent="#verSel,#btnCompare{display:none!important}";document.head.appendChild(st2);' if STATELESS else '')
    + '}'
    + '}catch(e){}})();</script>'
)

ECH = '<script src="/static/echarts.min.js"></script>'
APP = '<script src="/static/app.js"></script>'
CSS = '<link rel="stylesheet" href="/static/style.css">'
for probe in (ECH, APP, CSS):
    if probe not in idx:
        raise SystemExit(f"index.html 缺少预期标记: {probe}")

DROP = ('<div id="dropHint" class="hidden">松开鼠标 · 载入最新数据文件</div>\n')

TITLE_ORIG = "<title>应付账款压降专项攻坚</title>"
if TITLE_ORIG not in idx:
    raise SystemExit("index.html 缺少预期标题标记")
idx = idx.replace(TITLE_ORIG, "<title>应付账款压降专项攻坚（开场动画·无状态版·示例数据演示）</title>")
idx = idx.replace(CSS, HEAD_SNIP + "\n<style>\n@@CSS@@\n@@SWCSS@@\n</style>")
idx = idx.replace(ECH, DROP + "<script>\n@@ECHARTS@@\n</script>")
idx = idx.replace(APP, "<script>\n@@XLSX@@\n</script>\n"
                   "<script>\nwindow.__INITIAL_DATA__ = @@INIT@@;"
                   + ("\nwindow.__AP_NO_VERSIONS = true;" if STATELESS else "")
                   + ("\nwindow.__AP_NO_FINALE = true;" if NO_FINALE else "")
                   + "\n</script>\n"
                       "<script>window.__MANUAL4=" + M4S + ";</script>\n"
                       "<script>window.__ID_ALIAS__=" + json.dumps(cfg.get("id_alias") or {}, ensure_ascii=False) + ";</script>\n"
                       "<script>window.__CLS_LIST=" + CLS_LIST_S + ";\nwindow.__CLS_MANUAL=" + CLS_MANUAL_S + ";</script>\n"
                       "<script>\nwindow.__HK_PLAN=" + HK_PLAN_S + ";\n"
                       "window.__HK_BRIDGE=" + HK_BRIDGE_S + ";\n"
                       "window.__HK_RECV=" + HK_RECV_S + ";\n"
                       "window.__HK_DATE=\"" + HK_DATE + "\";\n"
                       "window.__AP_HAS_HK=true;</script>\n"
                       "<script>\n@@SWARM@@\n</script>\n"
                       "<script>\n@@APPJS@@\n</script>")

TOKENS = ("@@CSS@@", "@@SWCSS@@", "@@ECHARTS@@", "@@XLSX@@", "@@INIT@@", "@@SWARM@@", "@@APPJS@@")
for name, src in (("echarts", echarts), ("xlsx", xlsxjs), ("appjs", appjs),
                  ("css", css), ("swarm", swarm_src), ("swcss", swcss), ("data", data_safe)):
    if any(t in src for t in TOKENS):
        raise SystemExit(f"{name} 含占位符冲突")

out = (idx.replace("@@CSS@@", css)
         .replace("@@SWCSS@@", swcss + "\n" + override_css)
         .replace("@@ECHARTS@@", echarts)
         .replace("@@XLSX@@", xlsxjs)
         .replace("@@INIT@@", data_safe)
         .replace("@@SWARM@@", swarm_src)
         .replace("@@APPJS@@", appjs))
OUT.parent.mkdir(parents=True, exist_ok=True)
OUT.write_text(out, encoding="utf-8")
print("written:", OUT, OUT.stat().st_size, "bytes")
print("sha256:", hashlib.sha256(out.encode("utf-8")).hexdigest())
k = json.loads(data_json)["kpi"]
print("embedded J =", k["J"], " AB =", k["AB"], " AC =", k["AC"])
print("cls rows =", len(CLS_LIST), "| cls manual =", len(CLS_MANUAL))
print("prov days =", len((json.loads(data_json).get("prov") or {}).get("dates", {})))
