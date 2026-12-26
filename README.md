<div align="center">

# 应付账款压降攻坚驾驶舱 · AP Cockpit

**Offline single-file finance dashboard — drag in an Excel ledger, get a campaign-grade cockpit.**

零依赖、可离线双击打开的应付账款数据看板：KPI 总览、多维钻取、版本对比、
每日通报，全部装进一个 HTML 文件。

![Python](https://img.shields.io/badge/Python-3.7+-3776AB?style=flat-square&logo=python&logoColor=white)
![Vanilla JS](https://img.shields.io/badge/Frontend-Vanilla%20JS-F7DF1E?style=flat-square&logo=javascript&logoColor=black)
![ECharts](https://img.shields.io/badge/Charts-ECharts-BE1838?style=flat-square&logoColor=white)
![Offline](https://img.shields.io/badge/Mode-Offline%20Single--file-2EA44F?style=flat-square)
![License](https://img.shields.io/badge/License-MIT-blue?style=flat-square)

</div>

## 🎯 它解决什么问题

专项攻坚类业务通常要**每天**汇总多份 Excel 台账（主台账、报账单清单、回款日报、每日通报），
人工核对耗时且易错。本看板把这些工作压缩进**一个 HTML 文件**：

- 打开即见全局：KPI 总览、目标 vs 实际、每日通报恢复情况
- 数据更新不再求人：新台账 .xlsx **直接拖进页面**，浏览器本地解析，秒级刷新
- 随时向上汇报：多维钻取（区县 / 项目阶段 / 委托类型）、历史版本任选两版对比

> ⚠️ **本仓库所有数据均为虚构**（示例市 / 示例区 A-D，SF-2026-xxx 编号），
> 仅用于演示数据结构与界面效果，不含任何真实业务信息。

![总览 Overview](docs/screenshot-overview.png)

![明细 Detail](docs/screenshot-cls.png)

## ✨ 亮点 Highlights

- **离线单文件**：整个看板（代码 + 数据 + 开场动画）打包为一个 HTML——双击即开、零联网请求
- **拖拽即刷新**：把新台账 .xlsx 直接拖进页面，SheetJS 本地解析，数据不出本机
- **多源合并**：主台账 + 报账单清单 + 回款日报 + 每日通报，自动汇总对齐
- **钻取与对比**：按区县 / 项目阶段 / 委托类型下钻；历史版本存档、任选两版对比
- **数据包一键恢复**：授权快照（.json）拖入即恢复全量数据（数据包永不随仓库分发）
- **零门槛运行**：服务端只需 Python 标准库 `http.server`（+ `openpyxl` 解析 xlsx）

![数据流转](assets/flow.svg)

## 🚀 快速开始 Quick Start

### 方式一 · 零门槛演示（无需克隆、无需安装）

到 [Releases](../../releases) 页下载 `YingFuYaJiang-WZT-YQ-sample.html`，
**双击用浏览器打开**即可——内嵌虚构数据，全部功能可交互，全程不联网。

### 方式二 · 演示版源码（克隆仓库）

```bash
git clone https://github.com/LiYang-Studio/YingFuYaJiang.git
cd YingFuYaJiang
```

用浏览器打开 `demo/YingFuYaJiang-WZT-YQ-sample.html` —— 与 Release 资产相同，便于二次修改
（`demo/build_demo.py` 可从 `demo_data/` 夹具重新构建演示版）。

### 方式三 · 本地跑服务端（接自己的台账）

```bash
pip install -r requirements.txt
cp config.example.json config.json
python app.py   # 首次运行自动生成访问密码并打印
```

浏览器打开 <http://127.0.0.1:8799>（仅绑定本机）。

## 📦 数据包机制（老用户看这里）

| | 说明 |
|---|---|
| **是什么** | 全量数据的授权快照（`.json`），由 `demo/make_datapack.py` 一类脚本从台账导出 |
| **为什么不在仓库里** | 数据包可能含真实业务数据，**永久排除在仓库之外**（见 `.gitignore` 白名单策略） |
| **怎么用** | 在看板页面拖入 `.json` 快照 → 一键恢复全量数据；配合版本存档可做任意两版对比 |

## ⚙️ 配置说明

`config.json`（由 `config.example.json` 复制生成，不入库）关键字段：

| 字段 | 说明 |
|---|---|
| `port` / `host` | 监听端口与地址，默认 `8799` / `127.0.0.1` |
| `xlsx_path` | 主台账 xlsx 路径 |
| `rep_xlsx` | 报账单清单路径（可选） |
| `prov_xlsx` | 每日通报数据路径（可选） |
| `district_map` / `project_master` | 项目编号→区县映射、项目主数据 JSON（可选） |
| `salt` / `pw_hash` / `secret` | 登录密码哈希与 Cookie 签名密钥（首次运行自动生成） |

修改密码：`python app.py set-password 新密码`

## 🧩 数据格式（接自己的台账）

主台账（`xlsx_path`）：每项目一行，首列「项目编号」，关键列按表头名模糊匹配
（区县/地市、应付挂账余额、付款进度、项目阶段、拟付款项目 …）。

报账单清单（可选，`rep_xlsx`）：需「摘要」列（格式 `付|项目编号|…`）、「支付金额」、「提交时间」。

`sample_data/` 内有符合上述结构的虚构示例文件，克隆后可直接体验。

## 📁 目录结构

```
app.py                  # 服务端：静态资源 + 数据计算 API + 登录鉴权
index.html              # 看板入口页
static/                 # 前端资源（app.js / style.css / echarts / xlsx.js）
standalone/             # 离线单文件版构建脚本 + 开场动画资源
demo/                   # 演示版构建脚本 + 示例 HTML（零真实数据）
demo_data/              # 演示版专用虚构夹具
sample_data/            # 虚构示例台账（xlsx + json）
docs/                   # 界面截图
assets/                 # README 图示
```

## 🛠 技术栈

| 层 | 技术 |
|---|---|
| 后端 | Python 3 标准库 `http.server`（无框架依赖）+ `openpyxl` |
| 前端 | 原生 JS + ECharts + SheetJS/xlsx.js |
| 数据 | Excel 台账（主表 + 报账单清单，可选 JSON 映射） |

## 📄 许可

MIT — 见 [LICENSE](LICENSE)。

---

<p align="center"><i>Built & maintained by <a href="https://github.com/LiYang-Studio">LiYang-Studio</a> · 🦊 Fox in the loop</i></p>