# ForeignTradeWebsite · 外贸通官网

这个仓库只放**站点本身**：页面生成脚本、样式、六份数据清单，以及要在网页上播放的演示媒体与 Windows 安装包。

站点不用框架：`node build.mjs` 读取其中五份 JSON（`radar-state.json` 只由流水线维护，构建不读），生成 `dist/`。构建不联网、不需要 npm install。

```powershell
node build.mjs                                # 生成 dist/
node --test                                   # 构建与雷达契约测试（不联网）
python -m http.server 8123 --directory dist   # 本地预览
```

## 站点里的内容从哪来

| 文件 | 由谁产出 |
| --- | --- |
| `src/data/employees.json` | 主仓库的 `showcase/run.ps1`：从产品自己的员工档案（`EmployeeCatalog`）导出 |
| `src/data/media.json` | 同上：每条演示片的时长、帧数、真实模型调用次数、脚本哈希、源码提交 |
| `src/data/product.json` | 同上：官网首页的全局数字——岗位数、在岗数、语言数、条款数与规则语料版本 |
| `src/data/release.json` | 主仓库的 `packaging/publish-release.ps1`：把安装包传到本仓库的 GitHub Release 后，回写版本、大小、SHA-256 与发布时间 |
| `src/data/radar.json` | 主仓库 `.github/workflows/radar.yml` 每天运行 `ForeignTrade.Radar.Cli` 导出：商业雷达 7 天内条目、来源、类别与标题/摘要译文 |
| `src/data/radar-state.json` | 同上：翻译接口当日用量与上一轮报告；只由流水线维护，站点构建不读取 |
| `public/media/` | 同上：员工演示（真实界面逐帧录制）与首页宣传片（程序同一份绘制代码渲染）的 mp4 / webm / 封面 / 字幕 |
| `public/app-icon.png` | 安装包 / 站点共用的应用图标 |

也就是说：**这个仓库的内容不要手改**，改产品、改演示脚本，然后在主仓库跑一条命令，这里会跟着更新。

```powershell
# 在主仓库里（默认写入 ../ForeignTradeWebsite）
showcase\run.ps1
showcase\run.ps1 -Site ..\ForeignTradeWebsite -Push   # 顺便提交并推送本仓库
```

Windows 安装包不在 `dist/` 里，走 GitHub Releases（单个文件太大，也方便直接用 `releases/latest/download/...` 做下载地址）：

```powershell
# 在主仓库里：发布 + 编译安装包 → 上传 Release → 回写 src/data/release.json
packaging\build-installer.ps1
packaging\publish-release.ps1 -Version 1.0.0
```

## 页面

| 路径 | 内容 |
| --- | --- |
| `/` | 全局介绍：产品主张与真实数字、程序首页那支宣传片、怎么组团队、今天在岗的员工、排队岗位、共用底座、可信设计、演示怎么来的、最近更新、边界声明 |
| `/employees/` | 全部员工：在岗 + 规划中（数量来自 employees.json） |
| `/employees/<id>.html` | 员工简历：名片、引言、演示片、实测数字、能力、交付物、红线、边界、旁白 |
| `/changelog.html` | 演示更新记录（时间 / 脚本哈希 / 源码提交 / 规则语料版本） |
| `/download/` | 下载页：最新版本、大小、SHA-256、安装三步、运行要求与随包内容 |
| `/radar/` | 商业雷达总览：4×2 类别网格，每类展示最新 6 条标题、点“查看全部”进分类页；关键词订阅（本机浏览器）与命中汇总 |
| `/radar/<categoryId>/` | 商业雷达分类页 |
| `/radar/<id>.html` | 雷达条详情：中文标题、原文标题、中文摘要、原文摘要、来源、类别、时间、原文链接、相关条目 |
| `/feed.xml` | 站点 RSS：只含当前雷达条目 |
| `/sitemap.xml` | 全站页面 + 当前雷达页（已滚出 7 天的条目不收录） |
| `/404.html` | 兜底页 |

## 商业雷达

`node build.mjs` 先校验 `src/data/radar.json` 契约（版本、字段、`id`、来源/类别引用、HTTPS 链接、UTC 时间），缺文件或不合法直接失败。官网只渲染，不维护来源、去重、翻译或 7 天裁剪规则。

- 每条显示中文标题与中文摘要（`titleZh`/`summaryZh` 缺失或为 `null` 时显示原文），并保留原文标题与原文摘要（有则显示）、来源、类别、时间与原文链接；详情页有原文标题、原文摘要与相关条目。
- 总览页用 4×2 类别网格直接展示全部类别，每个类别内按时间倒序展示最新 6 条标题，「查看全部」进入分类页看完整条目与摘要；其余条目仍保留在 DOM 中，关键词匹配与命中汇总覆盖全部条目，只是不在总览卡片里显示。点击订阅的关键词只存在浏览器 `localStorage`（`ft-radar-keywords-v1`），不上传、不需要账号。中文与英文关键词都参与匹配（一起匹配标题、摘要的原文与译文），命中词高亮，所有命中条目汇总在「关键词命中」区域；其余雷达页只做高亮。`src/radar.js` 随构建复制到 `dist/radar.js`。
- 每页显示最后更新时间（北京时间）；一段内联 JS 在距 `generatedAt` 超过 24 小时时显示「数据可能未更新」；上一轮 0 个来源成功时静态显示「本轮未抓到新数据」。
- 详情页带 `NewsArticle` + `BreadcrumbList` JSON-LD；`canonical`、`sitemap.xml`、`feed.xml` 使用站点绝对地址（默认 `https://xiangsxuan2.github.io`，可用 `SITE_URL` 覆盖）。
- 契约错误会让构建失败，线上保持上一版；构建测试用夹具替换 `radar.json` 后运行，不访问网络。

## 部署（GitHub Pages）

`.github/workflows/pages.yml` 会在推送到 `main` 时构建并发布 `dist/`。

首次使用需要在仓库 **Settings → Pages → Build and deployment → Source** 里选择 **GitHub Actions**
（只选一次，之后每次 push 自动生效）。

项目页的访问路径是 `https://<用户名>.github.io/ForeignTradeWebsite/`，所以工作流里构建时带了
`BASE_PATH=/ForeignTradeWebsite`；如果换成自定义域名或用户主页，把 `BASE_PATH` 改成空字符串即可。
canonical、sitemap、RSS 的绝对地址另由 `SITE_URL` 决定，换域名时一起改。

本地构建默认 `BASE_PATH` 为空，直接开 `dist/index.html` 之外用 HTTP 预览即可（`file://` 下绝对路径会失效）。

## 设计约束

- 视频不自动播放：先封面 + 播放按钮，点击才加载（`preload="none"`），首屏不被 3MB 视频拖慢；
  `prefers-reduced-motion` 下没有自动播放与滚动动效。
- 每位员工只有一个播放入口：首页卡片封面点开在弹层里就地播放，不跳页；简历页的 `#demo` 是给深链用的锚点。
- 每条演示旁边都标出 `代码 <commit>`、`规则语料 <version>`、`脚本 <hash>`——不吹"最新"，直接给对账凭据。
- 零外部 CDN、零 webfont 下载（中文走系统字体栈），离线可构建、内网可部署。
- 媒体文件名带内容哈希（`<id>.<sha8>.mp4`），换了内容就换文件名，不会出现缓存了旧片的尴尬。
