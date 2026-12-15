# 吉他调音器 PWA

给吉他调音用的纯前端小工具。装到手机主屏后可以离线打开，声音只在本地处理，不上传。

## 功能

- **木吉他配色**：云杉面板米色底、玫瑰木深棕文字/按钮、黄铜弦钮和磷铜/钢弦配色；页面只用视觉符号（♭ / ♯ / 指针 / 箭头 / 绿区）表达状态，文字说明全部收进右上角 `?` 弹窗。
- **实时音高检测**：麦克风 → 降采样 → YIN 基音检测（差分函数 + 累积均值归一化 + 抛物线插值），对拨弦音的泛音不敏感，不容易翻八度。
- **自动认弦**：拨响任意一根空弦就会按当前调弦预设自动切到最近的那根弦，连拨带惯性；切换后目标音名和琴头高亮同步更新。相邻弦离得近时会连续确认几帧，避免噪声让选中弦乱跳；也可以随时点琴头弦钮手动选弦。
- **音分指针表**：−50 ~ +50 音分刻度，中间 ±5 音分为绿色准音区；连续稳定 220ms 才判定「准了」，并触发一次轻震动（支持的设备）。指针用弹簧物理逐帧驱动（惯性、轻微回弹和随信号强弱的小抖动），拨弦时有一记冲量，看起来像真的机械表针；两侧用 ♭ / ♯ 标记偏低和偏高。
- **琴头可视化 + 试听**：按标准 3+3 实心木吉他琴头绘制——琴头弧顶、包边木纹、琴枕弦槽、指板品丝和品记、黄铜弦钮柱 + 珍珠旋钮 + 绕弦，低音三根磷铜弦 / 高音三根钢弦按粗细区分。左边弦钮从上到下是 4(D)、5(A)、6(E)，右边是 3(G)、2(B)、1(e)，琴枕从左到右是 6 5 4 3 2 1，弦不交叉。**点弦钮选弦（不发声），点琴弦会选中并试听这根弦的标准音高**（正弦基音 + 二次、三次泛音，弦身振动 + `♪ 试听` 胶囊）；主界面只有这一个琴头，不再有额外的选弦胶囊或参考音按钮。选中弦发光，对应弦钮外圈高亮，旁边小胶囊实时显示 `↑ 拧紧 / ↓ 放松 / ✓ 准了 / ♪ 拨弦 / ♪ 试听`。
- **调弦预设**：标准调弦 EADGBE、Drop D、降半音 Eb Ab Db Gb Bb Eb、DADGAD、Open G。
- **A4 校准**：432 / 435 / 438 / 440 / 441 / 442 / 444 Hz。
- **`?` 说明弹窗**：4 步调音说明、图例和小提示都收在弹窗里，主界面不放解释段落。
- **PWA**：manifest + Workbox 预缓存 Service Worker，离线可重载，可安装到主屏幕（standalone）。

## 开发

```bash
pnpm install
pnpm dev          # 本地开发
pnpm typecheck    # tsc --noEmit
pnpm test         # YIN 单元测试（合成拨弦音 + 噪声 + 降采样）
pnpm build        # 类型检查 + 生产构建，产物在 dist/
pnpm preview      # 预览 dist/
```

## 验收

### 静态站点 / PWA / 离线

```bash
pnpm build
node ~/.cah-data/skills/shared/static-site-delivery-verify/scripts/staticSiteVerify.mjs \
  --site ./dist --pwa --offline \
  --expect-selector '#app' --expect-selector '.headstock-svg' --expect-selector '.gauge' \
  --expect-cache 'workbox-precache' --expect-cached 'manifest.webmanifest' \
  --project ~/projects/claude-agent-hub \
  --browser-executable "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  --checks ./scripts/verify-checks.mjs --out .verify/static-site
```

覆盖：桌面/移动加载、console 干净、移动端无横向溢出、manifest、SW 注册与接管、预缓存、断网重载，以及业务交互（点琴钮选弦、点琴弦试听与停止、只有一个琴头/无额外试听控件、琴头 3+3 弦钮映射、预设切换、A4 校准、`?` 弹窗开合、琴头结构）。

### 端到端调音（模拟麦克风输入）

```bash
pnpm build
node scripts/verify-live.mjs
```

用 Chrome 的 fake audio capture 播放合成的 A2（110 Hz）拨弦音，验证整条链路：

- 110 Hz 标准音 → `准了！`、`data-state="tuned"`、琴头弦钮 `准了`、指针接近 0°；
- 偏低 25 音分 → 不预先选弦也自动认成 5 弦 A2，`−25 音分`、`偏低 · 慢慢拧紧 5 弦钮`、琴头提示 `偏低 · 拧紧`、指针向左摆到位。

依赖本机 Chrome 和 `playwright-core`（默认从 `~/projects/claude-agent-hub/node_modules/playwright-core` 加载，可用 `PLAYWRIGHT_CORE_PATH` / `CHROME_PATH` 覆盖）。截图和 `report.json` 落在 `.verify/live/`。

## 部署提醒

- 浏览器只在 **HTTPS 或 localhost** 下开放麦克风权限，部署到 GitHub Pages / NAS 的 HTTPS 站点后手机上才能开始调音。
- 部署在子路径（例如 GitHub Pages 仓库站点 `/guitar-tuner-pwa/`）时用 `VITE_BASE=/guitar-tuner-pwa/ pnpm build`，manifest 的 `start_url` / `scope` 已写成相对路径。
- 图标由 `pnpm icons`（`scripts/gen-icons.mjs`，纯 Node 手写 PNG 编码器）生成，改配色后重新跑一次。

## 目录

```
src/
  main.ts                 页面交互、状态、指针/琴头/参考音
  style.css               页面样式
  tunings.ts              调弦预设、音名/频率/音分换算
  headstock.ts            琴头 SVG 生成与实时状态更新
  audio/micTuner.ts       麦克风采集 + 定时测频（AudioContext + AnalyserNode）
  pitch/yin.ts            YIN 基音检测 + 降采样 + RMS
  pitch/__tests__/        YIN 精度测试
  stringDetector.ts       自动认弦（最近目标 + 迟滞确认）
  needlePhysics.ts        指针弹簧物理
  __tests__/              自动认弦与指针物理测试
scripts/
  gen-icons.mjs           PWA 图标生成
  verify-checks.mjs       静态站业务断言（供 staticSiteVerify 使用）
  verify-live.mjs         模拟麦克风端到端调音验收
public/icons/             生成的 192 / 512 / apple-touch 图标
```
