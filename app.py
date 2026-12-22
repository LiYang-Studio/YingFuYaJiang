# -*- coding: utf-8 -*-
"""应付账款专项攻坚 · 数据驾驶舱 — 本地服务
读取 data/应付账款数据_规范化.xlsx，提供带口令保护的看板页面与 JSON API。
用法:
  python app.py                     启动服务 (默认 127.0.0.1:8799)
  python app.py set-password 新密码  修改访问密码
"""
import argparse
import hashlib
import hmac
import json
import re
import secrets
import string
import sys
import threading
import time
from http import HTTPStatus
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, quote

import openpyxl

BASE = Path(__file__).resolve().parent
CFG_PATH = BASE / "config.json"
INDEX_PATH = BASE / "index.html"
XLSX_DEFAULT = BASE / "data" / "应付账款数据_规范化.xlsx"
ALPH = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"

_cache_lock = threading.Lock()
_cache = {"mtime": 0.0, "json": None}
_fails = {}  # ip -> [count, blocked_until]


# ---------------- config ----------------
def load_cfg():
    if CFG_PATH.exists():
        return json.loads(CFG_PATH.read_text(encoding="utf-8"))
    pw = "-".join("".join(secrets.choice(ALPH) for _ in range(4)) for _ in range(3))
    cfg = new_cfg(pw)
    save_cfg(cfg)
    print(f"[首次运行] 已生成访问密码: {pw}")
    print("修改密码: python app.py set-password 新密码")
    return cfg


def new_cfg(pw):
    salt = secrets.token_hex(16)
    return {
        "port": 8799,
        "xlsx_path": str(XLSX_DEFAULT),
        "salt": salt,
        "pw_hash": hashlib.pbkdf2_hmac("sha256", pw.encode("utf-8"), bytes.fromhex(salt), 120000).hex(),
        "secret": secrets.token_hex(32),
        "max_age_days": 7,
    }


def save_cfg(cfg):
    CFG_PATH.write_text(json.dumps(cfg, ensure_ascii=False, indent=2), encoding="utf-8")


def check_pw(cfg, pw):
    h = hashlib.pbkdf2_hmac("sha256", pw.encode("utf-8"), bytes.fromhex(cfg["salt"]), 120000).hex()
    return hmac.compare_digest(h, cfg["pw_hash"])


def make_token(cfg):
    body = f"exp{int(time.time()) + cfg['max_age_days'] * 86400}"
    sig = hmac.new(cfg["secret"].encode(), body.encode(), hashlib.sha256).hexdigest()
    return f"{body}.{sig}"


def valid_token(cfg, token):
    if not token or "." not in token:
        return False
    body, sig = token.rsplit(".", 1)
    try:
        exp = int(body[3:])
    except ValueError:
        return False
    if exp < time.time():
        return False
    want = hmac.new(cfg["secret"].encode(), body.encode(), hashlib.sha256).hexdigest()
    return hmac.compare_digest(want, sig)


# ---------------- data ----------------
def _num(v):
    if isinstance(v, (int, float)):
        return float(v)
    if isinstance(v, str):
        s = v.strip().replace(",", "")
        try:
            return float(s)
        except ValueError:
            return 0.0
    return 0.0


def _s(v, limit=160):
    if v is None:
        return ""
    return str(v).replace("\n", " ").strip()[:limit]


def load_rep_map(cfg, cutoff=""):
    """读支付报账单清单(可选)：摘要 '付|项目编号|...' → ({项目编号: 金额元}, {项目编号: 单数}, 总单数, 总金额, {项目编号: 当日(=cutoff日)金额})"""
    import re as _re
    import datetime as _dt
    p = cfg.get("rep_xlsx")
    if not p:
        d = Path(cfg.get("xlsx_path", XLSX_DEFAULT)).parent / "支付报账单清单.xlsx"
        p = str(d) if d.exists() else None
    if not p or not Path(p).exists():
        return {}, {}, 0, 0.0, {}
    wb = openpyxl.load_workbook(p, read_only=True, data_only=True)
    ws = wb[wb.sheetnames[0]]
    it = ws.iter_rows(values_only=True)
    hdr = next(it, None)
    if not hdr:
        return {}, {}, 0, 0.0, {}
    try:
        ai = hdr.index("摘要")
        am = hdr.index("支付金额") if "支付金额" in hdr else hdr.index("报账金额")
    except ValueError:
        return {}, {}, 0, 0.0, {}
    ti = -1
    for cand in ("提交时间", "报账日期"):
        if cand in hdr:
            ti = hdr.index(cand)
            break
    def _day(v):
        if v is None:
            return ""
        if isinstance(v, (_dt.datetime, _dt.date)):
            return v.strftime("%Y%m%d")
        m = _re.search(r"(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})", str(v))
        return (m.group(1) + m.group(2).zfill(2) + m.group(3).zfill(2)) if m else ""
    m = {}
    cnt = {}
    today = {}
    docs = 0
    total = 0.0
    for r in it:
        if not r or ai >= len(r) or r[ai] is None:
            continue
        docs += 1
        amt = _num(r[am]) if am < len(r) else 0.0
        total += amt
        mm = _re.search(r"付\|([^|]+)\|", str(r[ai]))
        if not mm:
            continue
        pid = mm.group(1).strip()
        m[pid] = m.get(pid, 0.0) + amt
        cnt[pid] = cnt.get(pid, 0) + 1
        if cutoff and ti >= 0 and ti < len(r) and _day(r[ti]) == cutoff:
            today[pid] = today.get(pid, 0.0) + amt
    return m, cnt, docs, total, {k: round(v, 2) for k, v in today.items()}


def find_sheet(wb):
    for sn in ("每个项目一行应付账款数据", "分项目", "分项目清单"):
        if sn in wb.sheetnames:
            return wb[sn]
    for sn in wb.sheetnames:
        try:
            ws = wb[sn]
            for r in range(1, 4):  # 双行表头新格式："项目编号"可能在第2/3行
                a1 = ws.cell(r, 1).value
                if a1 and str(a1).strip() == "项目编号":
                    return ws
        except Exception:
            pass
    for sn in wb.sheetnames:
        if "分项目" in sn:
            return wb[sn]
    return wb[wb.sheetnames[0]]


def build_colmap(hdr):
    h = [str(c).replace("\n", "").strip() if c is not None else "" for c in hdr]

    def find(*subs):
        for s in subs:
            for i, x in enumerate(h):
                if s in x:
                    return i
        return None
    m = {
        "id": 0, "n": 2,
        "d": find("地市", "区县"),
        "t": find("委托"),
        "endNov": find("11月底应付挂账余额"),
        "paid": find("12月新增付款"),
        "bal": find("当前应付挂账余额", "当前应付账款余额"),
        "debt": find("整体广义欠费"),
        "met": find("达到付款条件应付未付"),
        "can": find("①无欠费&应付未付-可支付"),
        "st": find("项目阶段"),
        "dec": find("拟付款项目", "预案清单项目"),
        "plw": find("预计本月付款金额"),
        "note": find("备注"),
        "rep": find("报账金额"),
    }
    # 人工列（dec/plw/note）：列名不存在即视为缺失（值由人工清单/规范化表回填兜底），
    # 绝不回退字母默认位——新格式在 J 列插入「12月新增计提」致字母整体右移，
    # 默认位会读错列（如把「项目阶段」读成「备注」，污染备注并阻断规范化表回填）。
    default = {"id": 0, "n": 2, "d": 3, "t": 4, "endNov": 7, "paid": 8, "bal": 9, "debt": 18,
               "met": 27, "can": 28, "st": 35, "dec": None, "plw": None, "note": None, "rep": None}
    for k, v in m.items():
        if v is None:
            m[k] = default[k]
    return m


def _prov_style(cell):
    """单格样式 → [bg, fg, bold]；默认（无填充/黑字/白底）→ None，前端随主题。"""
    bg = fg = None
    b = 0
    f = cell.fill
    if f is not None and f.patternType == "solid":
        col = f.fgColor
        if col is not None and col.type == "rgb" and col.rgb:
            rgb = str(col.rgb)
            if len(rgb) >= 6 and rgb[-6:].upper() != "FFFFFF":
                bg = "#" + rgb[-6:].upper()
    ft = cell.font
    if ft is not None:
        if ft.bold:
            b = 1
        col = ft.color
        if col is not None and col.type == "rgb" and col.rgb:
            rgb = str(col.rgb)
            if len(rgb) >= 6 and rgb[-6:].upper() not in ("000000", "FFFFFF"):
                fg = "#" + rgb[-6:].upper()
    if bg or fg or b:
        return [bg, fg, b]
    return None


def parse_prov(cfg):
    """省公司每日通报（独立固化数据）：sheet 名「M月D日」，3 行复合表头（含横/纵合并），
    数据行=11地市+省战客+数科本部+合计（14 行）。列结构逐日漂移（14→18 列）→
    每日表头/数据/合并/样式原样保留，前端按当日自身结构渲染，绝不硬编码列位。
    样式还原：表头色带/红黄绿色阶/红绿预警/合计行加粗 → hmerge + hstyle/dstyle（"行,列"→[bg,fg,bold]，稀疏）。"""
    import datetime as _dt
    prov_path = cfg.get("prov_xlsx") or ""
    if not prov_path:
        return {"dates": {}}
    pth = Path(prov_path)
    if not pth.is_absolute():
        pth = BASE / pth
    if not pth.exists():
        return {"dates": {}}
    mt = _dt.datetime.fromtimestamp(pth.stat().st_mtime)
    wb = openpyxl.load_workbook(pth, data_only=True)   # 全量加载：需要 fill/font/merged_cells
    out = {}
    try:
        for sn in wb.sheetnames:
            m = re.match(r"^\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日\s*$", sn)
            if not m:
                continue
            ws = wb[sn]
            rows = list(ws.iter_rows())
            h0 = None
            for i, r in enumerate(rows[:6]):
                v = r[0].value if r and r[0] is not None else None
                if _s(v, 20).replace("\xa0", " ").strip() == "地市":
                    h0 = i
                    break
            if h0 is None:
                continue
            nhr = min(3, len(rows) - h0)
            hcell_rows = rows[h0:h0 + nhr]
            headers = [[_s(c.value if c is not None else None, 80).replace("\xa0", " ").strip()
                        for c in hr] for hr in hcell_rows]
            data_rows_raw = []
            for r in rows[h0 + nhr:]:
                lab = _s(r[0].value if r and r[0] is not None else None, 40).replace("\xa0", " ").strip()
                if not lab:
                    continue                          # 尾部空行（12/18 sheet 末尾有 10 空行）
                cells = []
                for c in r[1:]:
                    s = _s(c.value if c is not None else None, 40).replace("\xa0", " ").replace(",", "").strip()
                    if s in ("", "-", "—"):
                        cells.append(None)
                        continue
                    try:
                        v = float(s)
                    except ValueError:
                        cells.append(_s(c.value if c is not None else None, 80))
                        continue
                    cells.append(int(v) if v == int(v) else round(v, 2))
                data_rows_raw.append((lab, cells, r))
            if not data_rows_raw:
                continue
            ncol = 0
            for hr in headers:
                ncol = max(ncol, len(hr))
            for _, cells, r in data_rows_raw:
                ncol = max(ncol, len(cells) + 1)
            headers = [hr + [""] * (ncol - len(hr)) for hr in headers]
            data_rows = [[lab] + cells + [None] * (ncol - len(cells) - 1) for lab, cells, _ in data_rows_raw]
            hmerge = []
            for mr in ws.merged_cells.ranges:
                if mr.min_row >= h0 + 1 and mr.max_row <= h0 + nhr:
                    hmerge.append([mr.min_row - (h0 + 1), mr.min_col - 1,
                                   mr.max_row - mr.min_row + 1, mr.max_col - mr.min_col + 1])
            hmerge.sort()
            hstyle = {}
            for ri, hr in enumerate(hcell_rows):
                for ci in range(ncol):
                    c = hr[ci] if ci < len(hr) else None
                    st = _prov_style(c) if c is not None else None
                    if st:
                        hstyle["%d,%d" % (ri, ci)] = st
            dstyle = {}
            for di, (_, _, r) in enumerate(data_rows_raw):
                for ci in range(ncol):
                    c = r[ci] if ci < len(r) else None
                    st = _prov_style(c) if c is not None else None
                    if st:
                        dstyle["%d,%d" % (di, ci)] = st
            mo, dy = int(m.group(1)), int(m.group(2))
            year = mt.year - 1 if mo > mt.month + 1 else mt.year   # 跨年兜底：1 月文件里的 12 月 sheet
            out["%04d-%02d-%02d" % (year, mo, dy)] = {
                "sheet": sn.replace(" ", ""), "headers": headers, "rows": data_rows,
                "hmerge": hmerge, "hstyle": hstyle, "dstyle": dstyle}
    finally:
        wb.close()
    return {"dates": out}


def compute(cfg):
    path = Path(cfg["xlsx_path"])
    wb = openpyxl.load_workbook(path, data_only=True, read_only=True)
    ws = find_sheet(wb)
    rows_all = list(ws.iter_rows(values_only=True))
    hIdx = 0
    for i in range(min(3, len(rows_all))):
        r0 = rows_all[i]
        if r0 and r0[0] is not None and str(r0[0]).strip() == "项目编号":
            hIdx = i
            break
    hdr = rows_all[hIdx]
    cm = build_colmap(hdr)
    # 原始多地市全量表（地市列且出现其它地市）：只保留杭州
    KNOWN_CITIES = {"宁波", "温州", "金华", "台州", "丽水", "嘉兴", "绍兴", "湖州", "衢州", "舟山", "省战客", "浙移数科"}
    city_filter = False
    if cm["d"] is not None and cm["d"] < len(hdr) and str(hdr[cm["d"]] or "").strip() == "地市":
        for r in rows_all[hIdx + 1:]:
            if r and cm["d"] < len(r) and r[cm["d"]] is not None:
                c = str(r[cm["d"]]).strip()
                if c and c != "杭州" and (c in KNOWN_CITIES or c.endswith("市")):
                    city_filter = True
                    break
    it = rows_all[hIdx + 1:]
    if city_filter:
        it = [r for r in it if r and cm["d"] < len(r) and r[cm["d"]] is not None
              and str(r[cm["d"]]).strip() == "杭州"]
    # 区县映射：原始表只有城市级"地市"，用编号→区县映射补齐（映射来自处理过的规范表）
    district_map = {}
    dm_path = Path(cfg.get("district_map") or (Path(__file__).resolve().parent / "data" / "district_map.json"))
    if dm_path.exists():
        try:
            district_map = {k: v for k, v in json.loads(dm_path.read_text(encoding="utf-8")).items()
                            if v and v not in ("杭州", "#N/A")}
        except Exception:
            district_map = {}
    # 编号别名：源系统中被截断的编号 → 规范编号（备注/拟付/区县映射自动继承）
    id_alias = cfg.get("id_alias") or {}
    for a_id, t_id in id_alias.items():
        if t_id in district_map and (a_id not in district_map or not district_map[a_id]):
            district_map[a_id] = district_map[t_id]
    dm_counts = {}

    def g(idx, r):
        return _num(r[idx]) if idx is not None and idx < len(r) else 0.0

    def gs(idx, r, limit=120):
        return _s(r[idx], limit) if idx is not None and idx < len(r) else ""
    total_keys = ["F", "G", "H", "I", "J", "K", "L", "O", "R", "S", "T", "U", "V",
                  "W", "X", "Y", "Z", "AA", "AB", "AC", "AD", "AE", "AF", "AH", "AL", "AN"]
    # KPI 槽位汇总按表头名定位（2026-12-20 定版）：新格式在 J 列插入「12月新增计提」
    # 致字母列整体右移，按旧字母位取值会读错列。槽位名↔列名映射以旧格式（20261211）
    # 字母语义为准，保证回归零漂移；列名不存在（如新格式无 AL/AN 列）该槽为 0。
    TOT_NAMES = {
        "F": "数科应付结算金额", "G": "数科应付外部计提金额", "H": "11月底应付挂账余额",
        "I": "12月新增付款", "J": "当前应付挂账余额", "K": "数科11月累计已付", "L": "当前累计支付",
        "O": "委托项目广义欠费", "R": "直签项目广义欠费", "S": "数科整体广义欠费",
        "T": "委托项目累计收款", "U": "直签项目累计收款", "V": "累计收款-累计付款",
        "W": "数科对下当前到期付款计划", "X": "设备到期付款计划", "Y": "数科本年剩余到期付款计划",
        "Z": "到期付款计划-累计支付", "AA": "未达付款条件", "AB": "达到付款条件应付未付",
        "AC": "①无欠费", "AD": "②欠费", "AE": "③欠费", "AF": "项目累计收入", "AH": "项目累计成本",
        "AL": "预计本月付款金额", "AN": "备注",
    }
    tot_idx = {}
    for k in total_keys:
        needle = TOT_NAMES.get(k)
        i0 = -1
        if needle:
            for i0c, cell in enumerate(hdr):
                if cell is not None and needle in str(cell).replace("\n", "").strip():
                    i0 = i0c
                    break
        tot_idx[k] = i0
    tot = {k: 0.0 for k in total_keys}
    districts, stages, types = {}, {}, {}
    rows_out, n, nzero, nneg, dec_count = [], 0, 0, 0, 0
    for r in it:
        if not r or all(c is None for c in r):
            continue
        if r[0] is None and r[2] is None:
            continue
        n += 1
        for k in total_keys:
            i0 = tot_idx[k]
            if i0 >= 0 and i0 < len(r):
                tot[k] += _num(r[i0])
        bal = g(cm["bal"], r)
        if bal == 0:
            nzero += 1
        elif bal < 0:
            nneg += 1
        st = gs(cm["st"], r, 40) or "未标注"
        if st == "#N/A":
            st = "未标注"
        dec = gs(cm["dec"], r) == "是"
        if dec:
            dec_count += 1
        rid = str(gs(cm["id"], r, 60)).strip()
        mvals = district_map.get(rid)
        if mvals:
            kcnt = dm_counts.get(rid, 0)
            dm_counts[rid] = kcnt + 1
            d = mvals[kcnt] if kcnt < len(mvals) else mvals[-1]
        else:
            d = gs(cm["d"], r, 40) or "未知"
        if d == "#N/A":
            d = "未知"
        districts[d] = districts.get(d, 0.0) + bal
        stages[st] = stages.get(st, 0) + 1
        t = gs(cm["t"], r) or "其他"
        tp = types.setdefault(t, {"cnt": 0, "bal": 0.0})
        tp["cnt"] += 1
        tp["bal"] += bal
        rows_out.append({
            "id": gs(cm["id"], r, 40), "n": gs(cm["n"], r, 90), "d": d, "t": t, "st": st,
            "endNov": round(g(cm["endNov"], r), 2),
            "bal": round(bal, 2), "met": round(g(cm["met"], r), 2), "can": round(g(cm["can"], r), 2),
            "debt": round(g(cm["debt"], r), 2), "plw": round(g(cm["plw"], r), 2),
            "dec": dec, "note": gs(cm["note"], r, 120),
            "paid": g(cm["paid"], r) > 0,
            "rep": round(g(cm["rep"], r), 2),
        })
    # 拟付=用户人工维护数据（2026-12-15 定版规则）：台账"预计本月付款金额"列一律不参与，一律取内置人工清单
    for _r in rows_out:
        _r["plw"] = 0
    plw_fixed = 0
    # 项目主数据（项目信息关联表）：补全名称缺失行（含 #N/A、截断编号行）与项目经理
    master = {}
    mp = Path(cfg.get("project_master") or (Path(__file__).resolve().parent / "data" / "project_master.json"))
    if mp.exists():
        try:
            master = json.loads(mp.read_text(encoding="utf-8"))
        except Exception:
            master = {}
    name_fill = {}
    pm_map = {}
    for row in rows_out:
        rid2 = id_alias.get(row["id"], row["id"])
        rec = master.get(row["id"]) or master.get(rid2)
        if not rec:
            continue
        if rec.get("pm"):
            row["pm"] = rec["pm"]
            pm_map[row["id"]] = rec["pm"]
        if (not row["n"]) or row["n"] == "#N/A":
            if rec.get("n"):
                row["n"] = rec["n"]
                name_fill[row["id"]] = rec["n"]
    # 跨表沿用源（备注源表）：新表缺“备注/是否预案清单项目/预计本月付款金额”时按项目编号回填
    fb_map = {}
    fb = Path(cfg.get("fallback_xlsx") or "") if cfg.get("fallback_xlsx") else None
    if not fb or not fb.exists():
        fb = Path(cfg.get("xlsx_path", XLSX_DEFAULT)).parent / "应付账款数据_规范化-旧20261213.xlsx"
    if fb.exists():
        try:
            wb2 = openpyxl.load_workbook(fb, read_only=True, data_only=True)
            it2 = wb2[find_sheet(wb2).title].iter_rows(values_only=True)
            cm2 = build_colmap(next(it2))
            for r2 in it2:
                if not r2 or all(c is None for c in r2):
                    continue
                pid = gs(cm2["id"], r2, 40)
                if not pid or pid in fb_map:
                    continue
                fb_map[pid] = [1 if gs(cm2["dec"], r2) == "是" else 0,
                               round(g(cm2["plw"], r2), 2), gs(cm2["note"], r2, 120)]
        except Exception:
            fb_map = {}
    for a_id, t_id in id_alias.items():
        if t_id in fb_map and (a_id not in fb_map or not any(fb_map[a_id])):
            fb_map[a_id] = fb_map[t_id]
    notes_fb = 0
    for row in rows_out:
        if not row["note"]:
            v = fb_map.get(row["id"])
            if v and v[2]:
                row["note"] = v[2]
                notes_fb += 1
    note_map = {k: v[2] for k, v in fb_map.items() if v[2]}
    # 预案清单 fallback：若新表“是否预案清单项目/预计本月付款金额”整列未填，沿用上一版预案清单数据（按项目编号）
    plw_src = "manual"
    plw_map = {k: [v[0], v[1]] for k, v in fb_map.items() if (v[0] or v[1]) and k not in id_alias}
    if plw_map:
        plw_src = "fallback"
        plw_seen = set()
        for row in rows_out:
            if row["id"] in plw_seen:
                continue
            v2 = plw_map.get(row["id"])
            if v2:
                plw_seen.add(row["id"])
                row["dec"] = bool(v2[0])
                row["plw"] = v2[1]
    rep_cutoff = (re.findall(r"\d{8}", str(cfg.get("rep_xlsx") or "")) or [""])[-1]
    rep_map, rep_cnt, rep_docs, rep_total, rep_today = load_rep_map(cfg, rep_cutoff)
    rep_matched = 0
    rep_matched_docs = 0
    rep_sum_matched = 0.0
    if rep_map:
        rep_seen = set()
        for row in rows_out:
            v = rep_map.get(row["id"])
            if v is not None:
                if row["id"] in rep_seen:
                    row["rep"] = 0.0
                else:
                    rep_seen.add(row["id"])
                    row["rep"] = round(v, 2)
                    rep_matched += 1
                    rep_matched_docs += rep_cnt.get(row["id"], 0)
                    rep_sum_matched += v
            elif rep_map:
                row["rep"] = 0.0
    caliber = []
    cal_ws = wb["口径说明"] if "口径说明" in wb.sheetnames else None
    for row in (cal_ws.iter_rows(values_only=True) if cal_ws else []):
        cells = [_s(c, 300) for c in row]
        if any(cells):
            caliber.append(cells)
    import datetime
    mt = datetime.datetime.fromtimestamp(path.stat().st_mtime)
    data = {
        "meta": {
            "file": path.name,
            "mtime": mt.strftime("%Y-%m-%d %H:%M"),
            "generated": datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
            "rows": n, "caliber": caliber[1:],
            "report": {"docs": rep_docs, "total": round(rep_total, 2),
                       "cutoff": rep_cutoff,
                       "matched": rep_matched, "matched_docs": rep_matched_docs,
                       "out_docs": rep_docs - rep_matched_docs,
                       "out_total": round(rep_total - rep_sum_matched, 2),
                       "today_map": rep_today},
            "report_map": {k: round(v, 2) for k, v in rep_map.items()},
            "plw_src": plw_src,
            "plw_fixed": plw_fixed,
            "plw_map": plw_map,
            "note_map": note_map,
            "notes_fb": notes_fb,
            "district_map": district_map,
            "pm_map": pm_map,
            "name_fill": name_fill,
        },
        "kpi": {k: round(v, 2) for k, v in tot.items()},
        "counts": {"rows": n, "zero": nzero, "neg": nneg, "dec": dec_count},
        "districts": sorted(({"name": k, "bal": round(v, 2)} for k, v in districts.items()),
                            key=lambda x: -x["bal"])[:20],
        "stages": sorted(({"name": k, "cnt": v} for k, v in stages.items()), key=lambda x: -x["cnt"]),
        "types": {k: {"cnt": v["cnt"], "bal": round(v["bal"], 2)} for k, v in types.items()},
        "rows": rows_out,
        "prov": parse_prov(cfg),
    }
    return json.dumps(data, ensure_ascii=False)


def get_data(cfg):
    try:
        mt = Path(cfg["xlsx_path"]).stat().st_mtime
    except OSError as e:
        return json.dumps({"error": f"数据文件不存在: {e}"}).encode()
    with _cache_lock:
        if _cache["json"] is None or _cache["mtime"] != mt:
            _cache["json"] = compute(cfg)
            _cache["mtime"] = mt
        return _cache["json"].encode("utf-8")


# ---------------- html ----------------
LOGIN_HTML = """<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>访问验证 · 应付账款数据驾驶舱</title><link rel="stylesheet" href="/static/style.css"></head>
<body class="login"><div class="loginbox">
<div class="loginhead"><h1>应付账款专项攻坚 · 数据驾驶舱</h1>
<p>内部经营数据 · 受密码保护</p></div>{err}
<form method="post" action="/login">
<input type="password" name="password" placeholder="访问密码" autocomplete="current-password" autofocus>
<button type="submit">进 入 驾 驶 舱</button></form>
<p class="loginfoot">连续输错密码将临时锁定访问</p>
</div></body></html>"""


def client_ip(handler):
    return handler.client_address[0]


def rate_limited(handler):
    ip = client_ip(handler)
    rec = _fails.get(ip)
    if rec and rec[1] > time.time():
        return True
    return False


def note_fail(handler):
    ip = client_ip(handler)
    rec = _fails.setdefault(ip, [0, 0])
    rec[0] += 1
    if rec[0] >= 6:
        rec[1] = time.time() + 120
        rec[0] = 0


class Handler(BaseHTTPRequestHandler):
    server_version = "APCockpit/1.0"

    def log_message(self, fmt, *args):
        print(f"[cockpit] {client_ip(self)} {fmt % args}")

    def _cookie(self):
        raw = self.headers.get("Cookie", "")
        c = SimpleCookie()
        c.load(raw)
        m = c.get("apck")
        return m.value if m else None

    def _authed(self):
        return valid_token(self.server.cfg, self._cookie())

    def _send(self, code, body: bytes, ctype="text/html; charset=utf-8", extra=None):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Length", str(len(body)))
        if extra:
            for k, v in extra.items():
                self.send_header(k, v)
        self.end_headers()
        if body:
            self.wfile.write(body)

    def _redirect(self, loc, extra=None):
        self.send_response(HTTPStatus.FOUND)
        self.send_header("Location", loc)
        if extra:
            for k, v in extra.items():
                self.send_header(k, v)
        self.end_headers()

    def do_GET(self):
        path = self.path.split("?")[0]
        if path == "/login":
            self._send(HTTPStatus.OK, LOGIN_HTML.format(err="").encode())
            return
        if path == "/logout":
            self._redirect("/login", {"Set-Cookie": "apck=; HttpOnly; Path=/; Max-Age=0"})
            return
        if path == "/api/health":
            age = 0.0
            try:
                age = time.time() - Path(self.server.cfg["xlsx_path"]).stat().st_mtime
            except OSError:
                pass
            self._send(HTTPStatus.OK, json.dumps({"ok": True, "age_h": round(age / 3600, 1)}).encode(), "application/json; charset=utf-8")
            return
        if path.startswith("/static/"):
            rel = path[len("/static/"):]
            f = (BASE / "static" / rel).resolve()
            if not str(f).startswith(str((BASE / "static").resolve())) or not f.is_file():
                self._send(HTTPStatus.NOT_FOUND, b"not found")
                return
            ctype = "application/javascript; charset=utf-8" if rel.endswith(".js") else \
                    "text/css; charset=utf-8" if rel.endswith(".css") else "application/octet-stream"
            self._send(HTTPStatus.OK, f.read_bytes(), ctype, {"Cache-Control": "public, max-age=86400"})
            return
        if not self._authed():
            self._redirect("/login")
            return
        if path in ("/", "/index.html"):
            body = INDEX_PATH.read_bytes()
            if (BASE / "static" / "hk_nov_extra_local.js").is_file():
                _tag = b'<script src="/static/hk_nov_extra_local.js"></script>\n'
                _app = b'<script src="/static/app.js"></script>'
                if _app in body:
                    body = body.replace(_app, _tag + _app, 1)
            self._send(HTTPStatus.OK, body)
            return
        if path == "/api/data":
            self._send(HTTPStatus.OK, get_data(self.server.cfg), "application/json; charset=utf-8")
            return
        if path == "/api/xlsx":
            try:
                p = Path(self.server.cfg["xlsx_path"])
                data = p.read_bytes()
            except OSError:
                self._send(HTTPStatus.NOT_FOUND, b"not found")
                return
            self._send(HTTPStatus.OK, data,
                       "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                       {"Content-Disposition": "attachment; filename*=UTF-8''" + quote(p.name)})
            return
        self._send(HTTPStatus.NOT_FOUND, b"not found")

    def do_POST(self):
        path = self.path.split("?")[0]
        if path != "/login":
            self._send(HTTPStatus.NOT_FOUND, b"not found")
            return
        if rate_limited(self):
            self._send(HTTPStatus.TOO_MANY_REQUESTS,
                       LOGIN_HTML.format(err='<div class="err">尝试过于频繁，请 2 分钟后再试</div>').encode())
            return
        ln = int(self.headers.get("Content-Length", 0) or 0)
        body = self.rfile.read(min(ln, 2048)).decode("utf-8", "ignore")
        pw = (parse_qs(body).get("password") or [""])[0]
        cfg = self.server.cfg
        if check_pw(cfg, pw):
            tok = make_token(cfg)
            age = cfg["max_age_days"] * 86400
            self._redirect("/", {"Set-Cookie": f"apck={tok}; HttpOnly; Path=/; Max-Age={age}; SameSite=Lax"})
        else:
            note_fail(self)
            self._send(HTTPStatus.UNAUTHORIZED, LOGIN_HTML.format(err='<div class="err">密码错误</div>').encode())


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd")
    sp = sub.add_parser("set-password")
    sp.add_argument("password")
    args = ap.parse_args()
    if args.cmd == "set-password":
        if len(args.password) < 6:
            print("密码太短，至少 6 位")
            sys.exit(1)
        cfg = json.loads(CFG_PATH.read_text(encoding="utf-8")) if CFG_PATH.exists() else new_cfg(args.password)
        cfg["salt"] = secrets.token_hex(16)
        cfg["pw_hash"] = hashlib.pbkdf2_hmac("sha256", args.password.encode("utf-8"), bytes.fromhex(cfg["salt"]), 120000).hex()
        save_cfg(cfg)
        print("密码已更新")
        return
    cfg = load_cfg()
    if not Path(cfg["xlsx_path"]).exists():
        print(f"[警告] 数据文件不存在: {cfg['xlsx_path']}")
    host = cfg.get("host", "127.0.0.1")
    httpd = ThreadingHTTPServer((host, cfg["port"]), Handler)
    httpd.cfg = cfg
    print(f"[cockpit] 服务已启动: http://{host}:{cfg['port']}  (host 可在 config.json 的 host 字段调整)")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
