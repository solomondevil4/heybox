# 小黑盒每日签到 · GitHub Actions 部署说明

目标：**公开仓库 + 全自动**，每天自动完成签到 / 每日分享任务，并输出 H 币信息，结果通过 QQ 邮件（和可选的 GitHub 通知）送达。

当前仓库：<https://github.com/solomondevil4/heybox>

---

## 零、这套配置能扛什么

| 层次 | 机制 | 解决什么 |
|---|---|---|
| 1 | 超时 25s + 幂等重试 2 次 | 网络抖动 |
| 2 | 签到/分享结算轮询 6 次 | 服务端异步结算慢（`state: waiting`） |
| 3 | 双 cron（北京 08:00 + 12:00） | GitHub cron 延迟 3~6 小时或跳过 |
| 4 | 独立 `keepalive.yml` | 公开仓库 60 天停用 + 自锁 |
| 5 | 通知去重 | 一天两跑只收一封邮件 |

剩下不可控的三件事：Cookie 过期（需要重抓）、`hkey.qcciii.com` 挂掉、平台改接口。

---

## 一、整体链路

```
sign.yml   cron 08:00(北京) 主触发 ──┐
           cron 12:00(北京) 兜底 ────┤
                                     ▼
                        Actions 启动 ubuntu runner
                          ├─ npm ci
                          ├─ node heybox_sign.js   ← 签到 + 分享任务 + H币统计
                          ├─ Step Summary          ← Actions 页面直接看结果
                          ├─ Artifact              ← 完整日志留 7 天
                          ├─ 去重判断              ← 当天已成功通知过就跳过
                          └─ QQ 邮件 + Issue 日报  ← 触发通知

keepalive.yml  cron 09:00(北京) ──► 每天把 keepalive.yml 和 sign.yml 一起重新 enable
                                    重置「60 天不活跃」计数器
```

**为什么保活要独立成文件**：如果写在 `sign.yml` 里，一旦它被停用，自己的 schedule 就不再触发，保活也跟着失效——自锁。拆开后两者互相救援，已实测：手动停用 `sign.yml` 后跑一次 `keepalive`，它能自动把 `sign.yml` 救回 `active`。

**为什么有两个 cron**：GitHub 免费 runner 的 cron 实测会延迟 3~6 小时，偶尔直接跳过。主触发漏了由兜底补上；脚本本身幂等（已签到返回「今日已签到」），多跑一次不会重复签到。

**为什么一天只收一封邮件**：`sign.yml` 里有个「判断今天是否已通知」步骤，依据日报 Issue 里最新评论的日期。当天已有成功记录且本次也成功 → 跳过。失败永不跳过。

`heybox_sign.js` 一个脚本就覆盖了你要的三件事：

| 需求 | 脚本里的实现 |
|---|---|
| 每日签到 | `GET /task/sign_v3/sign` → 查 `get_sign_state`，输出 `+H币 +经验 连签N天` |
| 每日分享任务 | 分享任意帖子 / 分享游戏详情 / 分享游戏评价（拉流 → 上报 view_time → 上报分享事件 → 回查 state） |
| H 币信息输出 | 日志里的 `当前总H币: N` 和 `任务汇总: 完成X个…当前H币=N` |

---

## 二、部署步骤

### 1. 准备仓库

把 <https://github.com/yowiv08/heybox> fork 到你自己的账号（或 clone 后推到你的新仓库），确认根目录有：

```
heybox_sign.js
package.json
package-lock.json
src/core/...
src/heybox/...
```

> `package-lock.json` 必须一起带上，否则工作流会回退到 `npm install`（也能跑，只是慢一点）。

### 2. 放入工作流文件

需要两个文件，都要提交到 **默认分支**（`main` 或 `master`），`schedule` 只在默认分支上生效：

```
.github/workflows/sign.yml        # 签到主任务（双 cron）
.github/workflows/keepalive.yml   # 独立保活（防止 60 天停用）
.github/scripts/notify_qq.py      # QQ 邮箱推送脚本
```

两个 workflow 缺一不可：`keepalive.yml` 负责每天把 `sign.yml` 和它自己重新 enable，拆开是为了避免自锁（详见第一节）。

### 3. 配置 Secret

仓库页 → `Settings` → `Secrets and variables` → `Actions` → `New repository secret`

| Name | 值 | 必需 |
|---|---|---|
| `HEYBOX_CK` | `pkey=xxx;x_xhh_tokenid=xxx;` | ✅ |
| `QQ_EMAIL` | `你的QQ号@qq.com` | 可选（不配就不发邮件） |
| `QQ_SMTP_AUTH_CODE` | QQ 邮箱「授权码」，不是登录密码 | 可选 |

**多账号**：`HEYBOX_CK` 支持多行，直接换行分隔；或者用 `&` 分隔：

```
pkey=A;x_xhh_tokenid=A;&pkey=B;x_xhh_tokenid=B;
```

每个账号必须**同时**包含 `pkey=` 和 `x_xhh_tokenid=`，工作流第一步会校验，缺字段会直接报错并指出是第几个账号。

**QQ 授权码怎么拿**：QQ 邮箱 → 设置 → 账户 → 开启 SMTP 服务 → 生成授权码。建议顺手把 POP3/IMAP 服务关掉（这个邮箱只用来发通知，不需要第三方收信）。

⚠️ `HEYBOX_CK` 等价于账号密码。**只放 Secret，永远不要写进代码、README、Issue 或截图。** 公开仓库的 Secrets 不会明文出现在日志里，脚本自己也会把 `pkey=` / `x_xhh_tokenid=` / `hkey=` 打码。

### 4. 启用并手动验证一次

1. 进 `Actions` 标签页
2. 若顶部出现提示，点 **I understand my workflows, go ahead and enable them**（fork 的仓库工作流默认是关闭的）
3. 左侧选 `heybox-daily` → 右侧 **Run workflow** → 绿色按钮确认
4. 等 1~2 分钟，点开这次运行，看日志里是否出现：

```
当前版本: 1.3.xxx build=xxxx
账号=昵称 黑盒ID=*** IMEI=***
签到: 已完成 (+60经验 +60H币 +1盒电)
分享任意帖子到社交平台: 已完成
当前总H币: 1234
任务汇总: 完成N个，当前H币=1234
完成: 1/1
```

看到 `完成: 1/1` 就说明通了。注意 `黑盒ID` 和 `IMEI` 显示为 `***` 是**正常且预期**的（脱敏）。

顺便验证保活：`Actions` → 左侧选 `keepalive` → **Run workflow**，日志里应出现：

```
keepalive.yml: HTTP/2.0 204 No Content
sign.yml: HTTP/2.0 204 No Content
.github/workflows/keepalive.yml -> active
.github/workflows/sign.yml -> active
```

### 5. 开启 GitHub 通知

注意：仓库里已经配了 **QQ 邮箱 SMTP 推送**（`notify_qq.py`），成功和失败都会发到 `QQ_EMAIL`。下面这两步是**额外的 GitHub 原生通知**，可选：

**a) 账号通知设置**

头像 → `Settings` → `Notifications` → 找到 **Actions** 一节：

- 勾选邮件通知
- 至少保留「失败的工作流运行」这一项

**b) 关注自己的仓库**

仓库页右上角 `Watch` → `Participating and @mentions`（或 `All Activity`）。
工作流里的「写入日报 Issue」会每天在 `小黑盒签到日报` 这个 Issue 下追加一条评论，你作为作者会收到通知。首次运行会自动创建这个 Issue。

> 如果你只想收 QQ 邮件，可以跳过这两步，甚至删掉「写入日报 Issue」步骤和 `permissions` 里的 `issues: write`。

---

## 三、日常表现

| 位置 | 你会看到 |
|---|---|
| 每天 08:00 左右 | 自动跑一次（GitHub 定时任务可能延迟 3~6 小时，属正常） |
| 每天 12:00 左右 | 兜底触发一次；若当天已成功通知过则静默跳过 |
| Actions 页面 | 绿勾 = 全部任务完成；红叉 = 有账号任务未完成或接口异常 |
| 运行详情 → Summary | 一张表 + 完整签到日志 |
| Issue `小黑盒签到日报` | 每天一条结果评论（同时触发通知） |
| Artifacts | `sign-log-<run_id>`，保留 7 天 |

**退出码语义**（决定红绿）：

- `0`：所有账号的每日任务都完成
- `1`：有账号任务未完成 / 初始化失败 / 脚本异常

所以红叉不一定是你配置错了，可能只是「今天有个分享任务没结算成功」。

---

## 四、排查表

| 现象 | 原因 | 处理 |
|---|---|---|
| 日志只有 `共读取到0个账号` | Secret 没配或名字不是 `HEYBOX_CK` | 检查 Secret 名称（大小写敏感） |
| `缺少 secret HEYBOX_CK` 直接报错 | 同上 | 工作流已内置这道检查，属于预期报错 |
| `hkey接口失败` / `hkey接口未返回hkey` | 第三方 `hkey.qcciii.com` 挂了，或在拦机房 IP | 稍后重试；连续多天失败说明服务不可用，App 通道全废 |
| `hkey` 返回 `os_version 必须为系统版本字符串` | `appProfile.os_version` 不是纯数字（例如 `Android 14`） | 代码已兜底（非纯数字回退 `12`），若再出现说明 cookie 里塞了奇怪的值 |
| 某任务 `未完成`，body 里 `state: "waiting"` | 服务端异步结算没算完，脚本只查一次就判失败 | **已修**：签到/分享都改成最多轮询 6 次 |
| `Timeout awaiting 'request' for 15000ms` | 网络抖动，旧版 15 秒超时太紧 | **已修**：超时提到 25 秒 + 幂等请求重试 2 次，见下文「超时与重试」 |
| 定时不触发 | 工作流被停用 / 不在默认分支 / fork 未 Enable | 看 `keepalive.yml` 有没有在跑；被停就手动点一次 Enable |
| 收不到通知 | Actions 通知没开 / 没 Watch 仓库 | 回到步骤 5 |
| 只收到一封邮件（虽然跑了两班） | 这是**预期行为**，去重生效 | 不需要处理 |
| `通知发送失败: sendNotify.js not found` | 脚本会尝试加载青龙的 `sendNotify.js`，仓库里没有 | **无害**，已被捕获，不影响任务；通知走 Issue 那条链路 |

### 超时与重试（可调）

`src/heybox/constants.js` 里有两个默认值，都可以用环境变量覆盖，不用改代码：

| 参数 | 默认值 | 说明 |
|---|---|---|
| `heybox_timeout_ms` | `25000` | 单次请求超时（毫秒） |
| `heybox_retries` | `2` | 幂等请求（GET/HEAD/OPTIONS）的重试次数 |

**POST 永不重试**。`src/core/http.js` 里按 method 判断，分享上报、签到上报这类写操作超时后不会重发，避免重复提交。

要临时放宽，在 workflow 的 `执行每日任务` 步骤加 `env:` 即可：

```yaml
env:
  heybox_ck: ${{ secrets.HEYBOX_CK }}
  heybox_timeout_ms: '30000'
  heybox_retries: '3'
```

代价：最坏情况单请求占用 `25s × 3 + 1.5s 退避 ≈ 76 秒`。全挂理论上能到 12 分钟，`timeout-minutes: 20` 兜得住。

验证过重试次数是真的生效——用黑洞 IP 强制超时，`timeoutMs=2000` + `retries=2` 实测耗时 7513ms，正好等于 `3 × 2000 + 500 + 1000` 退避。

---

## 五、几个必须知道的前提

1. **Actions 的 cron 不准**。实测延迟 3~6 小时是常态，偶尔直接跳过。所以配了 `0 0` 主触发 + `0 4` 兜底两班。签到无所谓，但 `heybox_rush.js`（定时抢券）**不要**用 Actions，精度差几个数量级。
2. **60 天规则针对公开仓库**。`keepalive.yml` 每天调 enable 接口重置计数器，且因为独立成文件，不存在「被停用后自己也跑不了」的自锁。已实测：停用 `sign.yml` 后跑 `keepalive` 能自动救回。
3. **Cookie 会过期**。表现为日志里 `请登录` / 登录态失效，重新抓一次 Cookie 更新 Secret 即可。App 端 pkey 在 `/data/data/com.max.xiaoheihe/shared_prefs/user.xml`，token 在 `cache/hblog/content/net.log`，模拟器 root 可直接读，不需要抓包和装证书。
4. **公开仓库的可见性**。仓库是 public，那么 Actions 日志、Summary、那个 Issue 全部公开。脚本自身做了打码（`pkey` / `x_xhh_tokenid` / `hkey` / `nonce`），工作流另外把黑盒ID / IMEI / heybox_id 也替换成了 `***`；但**昵称和 H 币数量是明文**，介意就把仓库改私有（私有仓库不受 60 天规则限制，2000 分钟/月免费额度足够）。
5. **合规风险**。伪造设备指纹、伪造分享与浏览行为刷任务，违反平台用户协议，账号被风控或封禁是合理预期。自己决定是否承担。

---

## 六、安全检查（四项）

上游 README 的安全提示，在这里逐条落实并给出自查方法。

### 1. 不要把真实 Cookie 写进 README / Issue / 日志截图 / 公开仓库

**已做的防护：**

- 凭证只存在于 GitHub Secret（`HEYBOX_CK`），仓库里的示例一律是占位符 `pkey=xxx;x_xhh_tokenid=xxx;`
- 脚本自带的 `tools.mask()` 会把日志里的 `pkey=` / `x_xhh_tokenid=` / `hkey=` / `nonce=` 全部替换成 `<redacted>`
- 工作流额外做了一层输出脱敏：`heybox_sign.js` 的输出先落到 `sign.raw`，再用 `sed` 把 **黑盒ID / IMEI / heybox_id** 换成 `***` 后写入 `sign.log`；`sign.raw` 打印完立即删除，且**不会**被上传
  - 这一点很重要：`IMEI` 不是真 IMEI，而是 `md5(pkey)` 的前 16 位，属于凭证派生值，不适合出现在公开日志里
- Actions 日志、运行摘要、Artifact、QQ 邮件、日报 Issue 用的都是脱敏后的 `sign.log`

**自查方法（本地仓库里执行）：**

```bash
# 工作区里有没有真实凭证（应无输出）
git grep -n -I -E 'MTc5Mj|fawlnpk|x_xhh_tokenid=[A-Za-z0-9]'

# 任意历史提交里有没有出现过（应无输出）
git log --all --oneline -S'pkey=MTc5'
```

公开日志的检查方法是直接下载运行日志，搜 `pkey=` / 黑盒ID，应当只看到 `<redacted>` 和 `***`。

### 2. 不要把 heybox_ck 提交到 Git

`.gitignore` 已覆盖：

```text
node_modules/
sign.log
.env
.data/
```

检查被跟踪文件里有没有意外混入：

```bash
git ls-files | grep -E '\.env|sign\.log|\.data'   # 应无输出
```

另外 `.github/scripts/notify_qq.py` 从 `os.environ` 读授权码，工作流里用 `${{ secrets.QQ_SMTP_AUTH_CODE }}` 传入，**代码里没有任何硬编码密码**。

### 3. Cookie 失效后重新抓取

**失效信号（两条，都不需要你盯着）：**

1. workflow 变红（脚本返回退出码 1）
2. QQ 邮件主题变成「有任务未完成」，或日报 Issue 里出现 `请登录` / `登录态失效`

**重新抓取**：App 端 `pkey` 存放在 `/data/data/com.max.xiaoheihe/shared_prefs/user.xml`，`x_xhh_tokenid` 在 `/data/data/com.max.xiaoheihe/cache/hblog/content/net/log`，模拟器有 root 时用 `adb root` 直接读即可，不需要抓包和装证书。

拿到新值后更新 Secret 就行，工作流不用改。

**什么会立刻让 pkey 失效**：在 App 里点「退出登录」、改密码。**什么不会**：卸载/关闭模拟器、换网络、长时间不跑。

### 4. 多账号运行时确认格式完整

工作流第一步 `检查 Cookie 是否配置且格式完整` 会做校验，规则与脚本一致（`src/core/tools.js` 的 `splitEnv` 按 `&` 或换行切分）：

- 每个账号必须**同时**包含 `pkey=` 和 `x_xhh_tokenid=`
- 缺字段会直接报错，并指出是第几个账号：

```
::error::第 2 个账号格式不完整：需要同时包含 pkey= 和 x_xhh_tokenid=
```

- 空值、只有 `pkey`、只有 token 都会在跑任务之前被拦下，不会出现「看起来成功但什么都没做」

**两种合法写法**（二选一）：

```text
pkey=A;x_xhh_tokenid=A;
pkey=B;x_xhh_tokenid=B;
```

```text
pkey=A;x_xhh_tokenid=A;&pkey=B;x_xhh_tokenid=B;
```

每个账号末尾的 `;` 建议保留，和抓包看到的形式一致。

