# 应付账款压降攻坚驾驶舱

面向应付账款压降专项攻坚的数据看板：汇总各项目应付挂账余额、付款进度、报账工作量，
按区县/项目阶段/委托类型多维钻取，支持版本对比与每日通报数据展示。

> ⚠️ 本仓库仅包含**程序代码与虚构示例数据**。真实业务台账、访问凭据均不入库
> （见 `.gitignore` 白名单策略）。示例数据全部为虚构项目（"示例市/示例区"），
> 仅用于演示数据结构与界面效果。

## 功能特性

- **KPI 总览**：应付挂账余额、已付款、达到付款条件应付未付、可支付金额等核心指标
- **多维钻取**：按区县、项目阶段、委托/直签类型分组统计
- **版本对比**：按上传日期存档历史版本，任选两版对比各区县挂账变化
- **每日通报**：展示省公司每日通报数据（可选，需另行配置文件）
- **本地安全**：访问密码 + HMAC 签名 Cookie，服务默认仅绑定 127.0.0.1
- **离线单文件版**：可构建不依赖服务器的单 HTML 文件版本（见 `standalone/`）

## 技术栈

| 层 | 技术 |
|---|---|
| 后端 | Python 3 标准库 `http.server`（无框架依赖）+ `openpyxl` 解析 xlsx |
| 前端 | 原生 JS + ECharts（图表）+ SheetJS/xlsx.js（浏览器端解析上传的台账） |
| 数据 | Excel 台账（主表 + 支付报账单清单，可选区县映射/项目主数据 JSON） |

## 快速开始

```bash
git clone https://github.com/LiYang-Studio/YingFuYaJiang.git && cd YingFuYaJiang
pip install -r requirements.txt

# 方式一：直接运行（首次运行自动生成访问密码并打印）
python app.py

# 方式二：使用示例数据 + 自定义密码
cp config.example.json config.json
python app.py set-password 你的密码
python app.py
```

浏览器打开 `http://127.0.0.1:8799`，输入密码登录。

页面支持直接把新的台账 xlsx 拖入浏览器刷新数据（SheetJS 本地解析，不上传服务器）。

## 数据格式

主台账（`xlsx_path`）：sheet「每个项目一行应付账款数据」，首列为「项目编号」，
关键列按表头名模糊匹配：区县/地市、委托方式、11月底应付挂账余额、12月新增付款、
当前应付挂账余额、整体广义欠费、达到付款条件应付未付、项目阶段、拟付款项目、
预计本月付款金额、备注、报账金额。

支付报账单清单（`rep_xlsx`，可选）：需「摘要」列（格式 `付|项目编号|...`）、
「支付金额」列、「提交时间」列。

`sample_data/` 内含符合上述结构的虚构示例文件，可直接用于体验。

## 目录结构

```
app.py                  # 服务端：静态资源 + 数据计算 API + 登录鉴权
index.html              # 看板入口页
static/                 # 前端资源（app.js / style.css / echarts / xlsx.js）
standalone/             # 离线单文件版构建脚本与动画编排资源
  make_standalone*.py   # 构建脚本（读取本地数据生成单 HTML，数据文件不入库）
  swarm/                # 开场动画（鱼群/施工编排）JS/CSS 资源
sample_data/            # 虚构示例数据（xlsx + json）
demo/                   # 示例数据演示版构建脚本 + 产物 HTML（零真实数据）
demo_data/              # 演示版专用虚构夹具（分类清单/手工列/欠费回收 JSON）
config.example.json     # 配置模板（真实 config.json 不入库）
```

## 配置说明

`config.json`（不入库）关键字段：

| 字段 | 说明 |
|---|---|
| `port` / `host` | 监听端口与地址，默认 `8799` / `127.0.0.1` |
| `xlsx_path` | 主台账 xlsx 路径 |
| `rep_xlsx` | 支付报账单清单路径（可选） |
| `prov_xlsx` | 省公司每日通报路径（可选） |
| `district_map` / `project_master` | 项目编号→区县映射、项目主数据 JSON（可选） |
| `salt` / `pw_hash` / `secret` | 登录密码哈希与 Cookie 签名密钥（自动生成，勿提交） |
| `max_age_days` | 登录 Cookie 有效天数 |

修改密码：`python app.py set-password 新密码`

## 离线单文件版构建

`standalone/make_standalone*.py` 可将看板+数据打包为单个 HTML 文件
（双击即开、无需服务器，适合内网分发）。构建所需的真实数据文件留在本地，
不进仓库；脚本头部注释有各自用途说明。其中「11月已回款固化叠加」数值存于本地
`static/hk_nov_extra_local.js`（白名单外、不入库），构建脚本与服务端在文件存在时
自动注入；缺失时该叠加为空并打印警告。

## 示例数据演示版（零真实业务信息）

`demo/YingFuYaJiang-WZT-YQ-sample.html` 是交付版看板（开场动画·无状态版·结尾鱼群）的
**示例数据孪生版**：页面结构、开场动画、交互与交付版一致，内嵌数据全部虚构
（示例市/示例区A-D，SF-2026-xxx 编号），可在仓库中直接打开体验。重新生成：

```bash
python demo/build_demo.py
```

构建管线与 `standalone/make_standalone_swarm.py --stateless` 相同，仅数据源替换为
`sample_data/` 与 `demo_data/` 中的虚构夹具。

## 数据包（一键恢复真实数据）

演示版/离线版支持上传「数据包」（.json）**一键恢复全部真实数据**：把数据包文件
拖进页面（或「载入新数据」选择它），主清单+KPI+报账清单+手工四列+压降分类清单+
欠费回收+11月已回款叠加+省公司通报全部恢复，等价于全部构建期内嵌数据之和；
页面提示「数据包已应用：N 个项目…」。

- **生成（维护端）**：`python demo/make_datapack.py` →
  `data_pack/应付账款驾驶舱数据包-<截至日>.json`
  （数据源：本地 config.json + standalone/*_base.json + static/hk_nov_extra_local.js）
- **分发**：数据包含真实业务数据，**永不入库**（data_pack/ 不在 .gitignore 白名单），
  仅经线下渠道（飞书等）分发。
- **语义**：会话级还原——刷新页面回到出厂基线（演示版=虚构数据）；页面编辑
  （备注/分类手工三列等 localStorage）永远保留且优先于数据包。
- 应用数据包后仍可继续用「载入新数据」上传新台账 xlsx（数据包的手工层与
  报账映射作为全局数据继续生效）。