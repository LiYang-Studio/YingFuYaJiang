# -*- coding: utf-8 -*-
"""生成「驾驶舱数据包」JSON：演示版/离线版页面上传后可一键完全恢复真实数据。

数据源（全部为本地真实文件，均不入库）：
  config.json                          -> app.compute() -> data（主清单+KPI+通报+报账映射）
  standalone/manual_cols_base.json     -> manual4（手工四列 AK/AL/AM/AN）
  standalone/cls_list_base.json        -> cls_list（压降分类清单）
  standalone/cls_manual_base.json      -> cls_manual（分类手工三列）
  standalone/hk_plan_base.json         -> hk_plan（欠费收回计划）
  standalone/hk_bridge_base.json       -> hk_bridge（编号桥接映射）
  standalone/hk_recv_base.json         -> hk_recv（12月实收）
  static/hk_nov_extra_local.js         -> hk_nov_extra（11月已回款叠加）

输出：data_pack/应付账款驾驶舱数据包-<cutoff>.json
  data_pack/ 不在 .gitignore 白名单内 -> 永不入库（真实数据仅存本地+飞书分发）。

用法：python demo/make_datapack.py
"""
import json
import re
import sys
import datetime
import pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import app as appmod  # noqa: E402

cfg = json.loads((ROOT / "config.json").read_text(encoding="utf-8"))
# compute() 返回 JSON 字符串（服务端模式约定）——解析回 dict
data = json.loads(appmod.compute(cfg))


def _cut8():
    """数据截至日：优先台账文件名中的 8 位日期，退回报账清单 cutoff。"""
    meta_d = data.get("meta") or {}
    f = re.sub(r"\D", "", str(meta_d.get("file", "")))[:8]
    if len(f) == 8:
        return f
    return str((meta_d.get("report") or {}).get("cutoff", ""))[:8]


def load_base(name):
    return json.loads((ROOT / "standalone" / name).read_text(encoding="utf-8"))


manual4 = load_base("manual_cols_base.json")
cls_list = load_base("cls_list_base.json")
cls_manual = load_base("cls_manual_base.json")
hk_plan = load_base("hk_plan_base.json")
hk_bridge = load_base("hk_bridge_base.json")
hk_recv = load_base("hk_recv_base.json")

# hk_nov_extra：解析本地 JS 里的赋值对象（window.__HK_NOV_EXTRA = {...};）
# 内层对象键为 JS 简写（{ amt: 50000 }）——先给无引号键补引号再按 JSON 解析
nov_src = (ROOT / "static" / "hk_nov_extra_local.js").read_text(encoding="utf-8")
m = re.search(r"window\.__HK_NOV_EXTRA\s*=\s*(\{.*\})\s*;?\s*$", nov_src, re.S)
if m:
    hk_nov_extra = json.loads(re.sub(r'([{,]\s*)([A-Za-z_][A-Za-z0-9_]*)\s*:', r'\1"\2":', m.group(1)))
else:
    hk_nov_extra = {}

pack = {
    "type": "ap-cockpit-datapack",
    "version": 1,
    "generated": datetime.datetime.now().astimezone().isoformat(timespec="seconds"),
    "cutoff": _cut8(),
    "data": data,
    "manual4": manual4,
    "cls_list": cls_list,
    "cls_manual": cls_manual,
    "hk_plan": hk_plan,
    "hk_bridge": hk_bridge,
    "hk_recv": hk_recv,
    # 与 make_standalone_swarm.py 的 HK_DATE 常量保持一致（hk_recv_base 对应的日报日期）
    "hk_date": "2026-12-17",
    "hk_nov_extra": hk_nov_extra,
    "id_alias": cfg.get("id_alias", {}),
}

out_dir = ROOT / "data_pack"
out_dir.mkdir(exist_ok=True)
cut = pack["cutoff"] or datetime.date.today().strftime("%Y%m%d")
out = out_dir / f"应付账款驾驶舱数据包-{cut}.json"
out.write_text(json.dumps(pack, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

print(f"数据包已生成: {out}")
print(f"  大小: {out.stat().st_size:,} bytes")
print(f"  rows={len(data['rows'])}  cls_list={len(cls_list)}  cls_manual={len(cls_manual)}  manual4={len(manual4)}")
print(f"  hk_plan={len(hk_plan)}  hk_bridge={len(hk_bridge)}  hk_recv={len(hk_recv)}  hk_nov_extra={len(hk_nov_extra)}")
k = data.get("kpi", {})
print(f"  KPI: J={k.get('J', 0):,.2f}  AC={k.get('AC', 0):,.2f}  AL={k.get('AL', 0):,.2f}")
print(f"  cutoff={pack['cutoff']}  hk_date={pack['hk_date']}")
prov = (data.get("prov") or {}).get("dates") or {}
print(f"  省公司通报天数={len(prov)}")