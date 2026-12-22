# -*- coding: utf-8 -*-
"""构建带「开场构建动画」的实验版驾驶舱单文件：
swarm-build(MIT) + 自定义编排 glue，双击打开时由一队智能体现场把看板搭出来。
交付主文件不受影响，本产物独立：应付账款攻坚驾驶舱-开场动画版.html"""
import hashlib
import json
from pathlib import Path
import sys

BASE = Path(r"D:\LocalAI\ap_cockpit")
SW = BASE / "standalone" / "swarm"
sys.path.insert(0, str(BASE))
import app  # 复用服务端 compute()

STATELESS = "--stateless" in sys.argv
NO_FINALE = "--no-finale" in sys.argv   # 第十九轮：有/无终幕鱼群两版——glue 读 __AP_NO_FINALE 跳过 fishFinale
OUT = BASE / "standalone" / ("AP-cockpit-swarm-stateless.html" if STATELESS else "AP-cockpit-swarm.html")

cfg = json.loads((BASE / "config.json").read_text(encoding="utf-8"))
data_json = app.compute(cfg)
data_safe = data_json.replace("</", "<\\/")

css = (BASE / "static" / "style.css").read_text(encoding="utf-8")
echarts = (BASE / "static" / "echarts.min.js").read_text(encoding="utf-8")
xlsxjs = (BASE / "static" / "xlsx.full.min.js").read_text(encoding="utf-8")
appjs = (BASE / "static" / "app.js").read_text(encoding="utf-8")
_hkl = BASE / "static" / "hk_nov_extra_local.js"
if _hkl.exists():
    appjs = _hkl.read_text(encoding="utf-8") + "\n" + appjs
else:
    print("WARNING: static/hk_nov_extra_local.js 缺失——11月已回款叠加将为空")
idx = (BASE / "index.html").read_text(encoding="utf-8")

# 手工四列基准（AK/AL/AM/AN）固化注入
M4 = json.loads((BASE / "standalone" / "manual_cols_base.json").read_text(encoding="utf-8"))
M4S = json.dumps(M4, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")

# 压降分类清单基准（文件列，构建期固化）+ 手工三列基准（冻结：上传不覆盖，仅页面手工编辑可变）
# 2026-12-18 同步：动画版与离线无状态版共用同一数据链（1218排摸列/分类清单页签依赖 __CLS_LIST）
CLS_LIST = json.loads((BASE / "standalone" / "cls_list_base.json").read_text(encoding="utf-8"))
CLS_MANUAL = json.loads((BASE / "standalone" / "cls_manual_base.json").read_text(encoding="utf-8"))
CLS_LIST_S = json.dumps(CLS_LIST, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
CLS_MANUAL_S = json.dumps(CLS_MANUAL, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")

# 欠费回收固化数据（与无状态版构建同款）：承诺回款(旧编号->元) + ICT↔旧编号桥接 + 日报实收默认值
HK_PLAN = json.loads((BASE / "standalone" / "hk_plan_base.json").read_text(encoding="utf-8"))
HK_BRIDGE = json.loads((BASE / "standalone" / "hk_bridge_base.json").read_text(encoding="utf-8"))
HK_RECV = json.loads((BASE / "standalone" / "hk_recv_base.json").read_text(encoding="utf-8"))
HK_DATE = "2026-12-17"
def _hk(o): return json.dumps(o, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
HK_PLAN_S, HK_BRIDGE_S, HK_RECV_S = _hk(HK_PLAN), _hk(HK_BRIDGE), _hk(HK_RECV)
glue = (SW / "glue.js").read_text(encoding="utf-8")
swcss = (SW / "swarm-build.css").read_text(encoding="utf-8")
override_css = (SW / "ap-overrides.css").read_text(encoding="utf-8")

# ---- swarm-build.js: strip ESM exports, wrap as global-exposing IIFE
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

idx = idx.replace("<title>应付账款压降专项攻坚</title>",
                  "<title>应付账款压降专项攻坚（开场动画·无状态版·无终幕鱼群）</title>" if (STATELESS and NO_FINALE)
                  else "<title>应付账款压降专项攻坚（开场动画·无状态版）</title>" if STATELESS
                  else "<title>应付账款压降专项攻坚（开场动画版）</title>")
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
OUT.write_text(out, encoding="utf-8")
print("written:", OUT, OUT.stat().st_size, "bytes")
print("sha256:", hashlib.sha256(out.encode("utf-8")).hexdigest())
k = json.loads(data_json)["kpi"]
print("embedded J =", k["J"], " AB =", k["AB"], " AC =", k["AC"])
print("cls rows =", len(CLS_LIST), "| cls manual =", len(CLS_MANUAL))
print("prov days =", len((json.loads(data_json).get("prov") or {}).get("dates", {})))
