# -*- coding: utf-8 -*-
"""构建单文件离线版驾驶舱（有状态版，带 IndexedDB 版本存档/对比）：以 index.html 为模板，
内嵌 CSS + echarts + SheetJS + 数据 + app.js，产物双击即开、拖入 xlsx 即刷新。
数据注入与无状态构建器 make_standalone_stateless.py 一致：手工四列＋压降分类清单＋欠费回收
基准构建期固化；唯一差别=不注入 __AP_NO_VERSIONS 门禁（版本存档/对比层完整保留）。"""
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

# 手工四列基准（AK 是否拟付款 / AL 拟付 / AM 备注 / AN 需清理）——用户上传基准表固化，上传永不覆盖
M4 = json.loads((BASE / "standalone" / "manual_cols_base.json").read_text(encoding="utf-8"))
M4S = json.dumps(M4, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
# 压降分类清单基准（文件列，构建期固化）+ 手工三列基准（冻结：上传不覆盖，仅页面手工编辑可变）
CLS_LIST = json.loads((BASE / "standalone" / "cls_list_base.json").read_text(encoding="utf-8"))
CLS_MANUAL = json.loads((BASE / "standalone" / "cls_manual_base.json").read_text(encoding="utf-8"))
CLS_LIST_S = json.dumps(CLS_LIST, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
CLS_MANUAL_S = json.dumps(CLS_MANUAL, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")

# 欠费回收固化数据：承诺回款(旧编号->元) + ICT↔旧编号桥接 + 261217日报实收默认值
HK_PLAN = json.loads((BASE / "standalone" / "hk_plan_base.json").read_text(encoding="utf-8"))
HK_BRIDGE = json.loads((BASE / "standalone" / "hk_bridge_base.json").read_text(encoding="utf-8"))
HK_RECV = json.loads((BASE / "standalone" / "hk_recv_base.json").read_text(encoding="utf-8"))
HK_DATE = "2026-12-17"
def _hk(o): return json.dumps(o, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
HK_PLAN_S, HK_BRIDGE_S, HK_RECV_S = _hk(HK_PLAN), _hk(HK_BRIDGE), _hk(HK_RECV)

ECH = '<script src="/static/echarts.min.js"></script>'
APP = '<script src="/static/app.js"></script>'
CSS = '<link rel="stylesheet" href="/static/style.css">'
for probe in (ECH, APP, CSS):
    if probe not in idx:
        raise SystemExit(f"index.html 缺少预期标记: {probe}")

DROP = '<div id="dropHint" class="hidden">松开鼠标 · 载入最新数据文件</div>\n'

idx = idx.replace("<title>应付账款压降专项攻坚</title>",
                  "<title>应付账款压降专项攻坚（离线版）</title>")
idx = idx.replace(CSS, "<style>\n@@CSS@@\n</style>")
idx = idx.replace(ECH, DROP + "<script>\n@@ECHARTS@@\n</script>")
idx = idx.replace(APP, "<script>\n@@XLSX@@\n</script>\n"
                       "<script>\nwindow.__INITIAL_DATA__ = @@INIT@@;\n</script>\n"
                       "<script>window.__MANUAL4=" + M4S + ";</script>\n"
                       "<script>window.__CLS_LIST=" + CLS_LIST_S + ";\nwindow.__CLS_MANUAL=" + CLS_MANUAL_S + ";</script>\n"
                       "<script>window.__HK_PLAN=" + HK_PLAN_S + ";\n"
                       "window.__HK_BRIDGE=" + HK_BRIDGE_S + ";\n"
                       "window.__HK_RECV=" + HK_RECV_S + ";\n"
                       "window.__HK_DATE=\"" + HK_DATE + "\";\n"
                       "window.__AP_HAS_HK=true;</script>\n"
                       "<script>\n@@APPJS@@\n</script>")

TOKENS = ("@@CSS@@", "@@ECHARTS@@", "@@XLSX@@", "@@INIT@@", "@@APPJS@@")
for name, src in (("echarts", echarts), ("xlsx", xlsxjs), ("appjs", appjs),
                  ("css", css), ("data", data_safe)):
    if any(t in src for t in TOKENS):
        raise SystemExit(f"{name} 含占位符冲突")

out = (idx.replace("@@CSS@@", css)
         .replace("@@ECHARTS@@", echarts)
         .replace("@@XLSX@@", xlsxjs)
         .replace("@@INIT@@", data_safe)
         .replace("@@APPJS@@", appjs))
OUT.write_text(out, encoding="utf-8")
print("written:", OUT, OUT.stat().st_size, "bytes")
print("sha256:", hashlib.sha256(out.encode("utf-8")).hexdigest())
k = json.loads(data_json)["kpi"]
print("embedded J =", k["J"], " AB =", k["AB"], " AC =", k["AC"])
print("cls rows =", len(CLS_LIST), "| cls manual =", len(CLS_MANUAL))