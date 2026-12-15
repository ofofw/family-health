# Android 设备层 · 模拟器执行手册（用户 VPS · Android 10 · normal 模式）

> 用途：在用户自己的腾讯云 VPS 上，用已经装好的 Android 模拟器把设备用例以 normal 模式跑一遍，供设备验收任务 TASK-007（AC-403）/ TASK-008（AC-404）/ TASK-012（AC-405，查档与指标）出 device 证据。
> 规约依据：DEC-011（模拟器证据口径）、DEC-022（独立的设备验收任务）、DEC-023（环境）、DEC-024（只跑 normal 模式）、DEC-025（测试由用户触发、测试侧只反馈不提交）。
> 2026-12-07（CHG-009）起本手册按新口径重写；此前「API 35 镜像 + 三模式 + 从零搭环境」的版本见 git 历史（提交 `add092d` 及更早），其搭环境的经验压缩在附录 A。
> 本手册是步骤说明，不是规约，也不是 AI 的执行入口——新环境里的 AI 仍须从 [AGENTS.md](../AGENTS.md) 接手；与 AGENTS.md 或规约冲突时以后者为准。
> 标注【已核实】的是主代理 2026-12-07 只读核对过的事实；【待实测】的要到跑过一轮才知道。

## 0. 先读：模拟器在规约里算什么

- **AC-401 是真机用例**（给定：雾紫视觉；当：真机完成查档和返回），是 SLC-005 的发布门槛，只能由真机证据满足。模拟器跑得再好，AC-401 也保持 `specified`。
- **AC-403 / AC-404 是模拟器用例**（给定：雾紫视觉，在 Android 模拟器 emulator 37.3.10 + android-29 default x86_64 r8、AVD fh-api29、宿主机无 KVM 上；当：以 normal 模式…），由 TASK-007 / TASK-008 承担。证据必须标明来源：AVD 配置、系统指纹、有无 KVM、启动命令。
- **AC-405 是模拟器用例**（给定：雾紫视觉，在 Android 模拟器上；当：以 normal 模式…），由 TASK-012 承担，来源标注要求同上；同样不冒充 AC-401 真机。
- 模拟器 ≠ 真机，JVM（Robolectric）排练 ≠ 设备证据，HTML 原型模拟 ≠ 验收。三者不互相冒充。
- TASK-002/005/006/011 已经 done（门槛是 integration + independent_review，DEC-022）；**done 不等于设备验收通过**——TASK-011 的设备用例（Slice006DeviceTest）目前只在 JVM 排练通过；TASK-007/008 的设备证据是 12-09 在旧代码（摘要 6fa53977…）上取得的，其后共用的 Android 代码因 TASK-011 改过，只做了管理性换绑（IR11B-01），本轮 7 个用例全量跑一遍即为在新代码上的复验。
- 历史：2026-12-03（CHG-006）新增 AC-403 作为模拟器口径；12-04（CHG-008）把设备验收解绑成 TASK-007/008，当时写的是「API 35 google_apis 镜像 + normal / large-font / talkback 三模式」；12-05 测试侧在 API 29 模拟器上探路（normal 5/5、large-font 5/5、talkback 因镜像没有 TalkBack 退出码 6，代码是 bf25f67 加补丁）；12-07（CHG-009）用户决定：验收去掉系统放大字体与 TalkBack、环境就用 VPS 上现有的模拟器、测试由用户触发且测试侧只反馈不提交。

## 1. 现状速查【已核实 2026-12-07】

| 项 | 值 |
| --- | --- |
| 仓库 | `https://github.com/ofofw/family-health.git`（私有）；服务器裸库 `ssh://root@1.15.62.20/opt/family-health` |
| 被测代码 | 全部 Android 任务共用范围（`apps/android/` + `tests/android/`）的代码摘要 `6e84467312b9e3c44b8fa2fb4309943dd9fa0dddaa5b82a1605d5c57e340c17c`（代码提交 `77cbf5f`，TASK-011 实现 fc3376c + 审查修复；其后的提交只动规约、证据、文档、本手册，摘要不变）。2026-12-14 登记 TASK-011 的提交是 `c235c56`，运行前按第 2 节核对摘要与工作区 |
| 机器 | 腾讯云 VPS，与构建服务器是同一台（主机名 `VM-0-3-opencloudos`，OpenCloudOS 9.4）：4 vCPU、3.6 GB 内存 + 8 GB swap、无 `/dev/kvm`、磁盘 40G 余约 2.5G（94%）——**磁盘很紧，设备运行期间不要在这台机器上做别的克隆或构建** |
| SDK | 测试侧用户（`t3dev`）的用户态副本 `~/android-sdk`：emulator 37.3.10（BuildId 16970787）、`system-images;android-29;default;x86_64`（r8，AOSP 镜像，无 Google 应用、无 TalkBack）；build-tools / platforms 指向 `/opt/android-sdk`；环境变量脚本 `~/android-sdk/env.sh`；缺的系统库经 `LD_LIBRARY_PATH` 从 `~/android-sdk/syslibs/lib` 注入。细节以 VPS 上的 `~/android-sdk/README.md`（测试侧维护）为准 |
| AVD | `fh-api29`：Pixel 5 形态 1080x2340@440dpi，2 核，1536MB，target android-29；配置文件 `~/.android/avd/fh-api29.avd/config.ini` |
| 模拟器入口 | `fh-emu start --ready` / `status` / `stop`（`~/.local/bin/fh-emu`，后台启动、等 `boot_completed`，systemd-run --user 托管）；底层命令在 `~/android-sdk/emulator.sh`：`emulator -avd fh-api29 -port 5554 -no-window -no-audio -no-boot-anim -no-metrics -no-snapshot -accel off -gpu swiftshader_indirect -memory 1536 -cores 2`，并设 `ANDROID_I_WANT_MY_TCG=yes`（无 KVM → 软件模拟）。冷启动约 3–4 分钟 |
| 系统指纹 | `Android/sdk_phone_x86_64/generic_x86_64:10/QSR1.210820.001/7663313:userdebug/test-keys`（sdk 29、hardware ranchu、characteristics emulator、qemu=1、宿主机 KVM=no）。该镜像不报 AVD 名，来源行里 `avd=-`，所以带回的包里要有 config.ini |
| 克隆 | 测试侧 `~/fh-work/family-health`（分支 main，12-14 核对时停在 `e7b5668`，早于 SLC-006 全部服务端代码）；运行前更新到最新提交——主代理先推送 main 到 GitHub，测试侧再 `git pull --ff-only` |
| 服务端构建 | 运行器起的 services/api 来自克隆里的 `services/api/dist`（编译产物，不在 git 里）。SLC-006（TASK-009/010）改了服务端源码与依赖：更新克隆后必须在 `services/api` 执行 `npm ci && npm run build`、在 `tests/integration` 执行 `npm ci`，否则起的是 12-05 的旧服务，Slice006 的查档 / 指标 / 关注接口不存在（用例会以 404 失败，属环境问题） |
| 入口 | `~/fh-work/run-mode.sh normal`（= `node tests/android/run-device.mjs --mode normal`，日志落 `~/fh-device-run/device-normal.log`，末尾 `EXIT(normal)=N`） |
| 用例 | 设备测试 7 个用例（`Slice006DeviceTest` 1 个：`ac616_ac617_ac619_ac620_searchOriginalsIndicatorsAndFollows`——查档列表、全家搜索、原件查看、指标空态与关注；`Slice001DeviceTest` 5 个：`ac003_ac004_list_paging_detail_and_create`、`ac119_batch_retry_then_delete_and_restore`、`ac005_foreign_family_is_not_found_without_leaking_details`、`ac005_random_family_id_is_not_found_exactly_like_a_foreign_one`、`ac401_invalid_credential_is_explained_and_can_be_corrected`；`Slice002DeviceTest` 1 个：`ac102_ac110_ac120_reviewPage_confirmsCandidatesOneByOne`）。normal 模式全量跑；Slice006 用例会新增关注记录，运行器的写入增量核对只数 patients/families/memberships（仍期望 patients +1） |
| 退出码 | 0 通过 / 1 用法或运行器异常 / 2 结果缺失（含构建失败）/ 3 有跳过 / 4 有失败 / 5 写入量不符 / 6 环境缺失（无设备、无障碍未生效等） |
| 报告 | `tests/android/device/build/reports/device-normal.json`（`kind: "device"`，含 `provenance`）；junit XML 在 `tests/android/device/build/outputs/androidTest-results/connected/` |
| 任务状态 | TASK-007 / TASK-008：done（2026-12-09 normal 模式通过，独立审查 ready）；TASK-012：done（2026-12-14 normal 模式 7/7 通过，独立审查 ready）（以 `specs/tasks.json` 为准） |
| 资源 | 12-14 核对：磁盘余 5.1G（88%）、内存 3.6G + 8G swap、`/dev/kvm` 不存在（软件模拟，与 AC-405 给定一致）、模拟器未在运行。主代理承诺：设备运行期间不在构建服务器上跑任何 Gradle / 克隆 |

## 2. 开跑前检查（以 `t3dev` 用户在 VPS 上）

```bash
source ~/android-sdk/env.sh
cd ~/fh-work/family-health
git status --short | wc -l                  # 必须是 0：运行器会把 HEAD 记进报告，带着未提交改动跑出来的不能作证据
git fetch origin && git checkout main && git pull --ff-only
git log --oneline -1                         # 应是 c235c56（登记 TASK-011）或更新；changes/010-*.md、specs/slices/006-search-and-trends.md 在仓库里即已包含
python3 tools/check_specs.py --code-digest TASK-012   # 必须是 6e844673…（不对说明拿到的不是预期代码；TASK-007/008 同值）
(cd services/api && npm ci && npm run build)   # 重建服务端：SLC-006 的接口在 dist 里；最后应有 tsc 无报错，dist/http/app.js 的时间戳晚于 pull
(cd tests/integration && npm ci)               # 夹具依赖
fh-emu status                                # 没在运行：fh-emu start --ready（冷启动约 3–4 分钟；首启后 2~3 分钟内 guest 负载高，等一等）
ss -ltn | grep ':3000 '                      # 端口 3000 被占时运行器加 --port <别的端口>
pgrep -af gradle                             # 不应有别的 Gradle 在跑：这台机器一次只跑一个 Gradle
df -h / | tail -1                            # 余量低于 1.5G 先清理
```

用 `fh-emu` 之外的镜像或 AVD、或改了启动参数，跑出来的结果就不是 AC-403/404 写明的环境，不能登记。

## 3. 运行（只跑 normal）

```bash
~/fh-work/run-mode.sh normal
# 等价于：cd ~/fh-work/family-health && node tests/android/run-device.mjs --mode normal（需先 source ~/android-sdk/env.sh，
#         并设 PATH 含 /opt/node-v24.22.3-linux-x64/bin、FH_GRADLE=/opt/gradle-8.14.3/bin/gradle）
```

`large-font` / `talkback` 两个模式自 CHG-009 起不在验收范围（DEC-024）：这台机器的镜像没有 TalkBack，talkback 模式会以退出码 6 结束，属预期，不用跑。

一轮 normal 在这台机器上大约十五分钟量级【待实测：12-05 的 5 用例探路 23:19→23:28（约 9 分钟），12-09 的 6 用例约 10 分钟；Slice006 多一条翻页、搜索、开原件、切指标的用例】。API 29 模拟器上的预期输出（取自 12-05 的探路日志，用例数当时是 5 个，现在是 6 个）：

```
run: 设备（真机或模拟器，来源见 [device] 行）  mode: normal（font_scale=1，TalkBack=关闭）  port: 3000  gradle: /opt/gradle-8.14.3/bin/gradle
git: <提交>（工作区干净）
[adb] 设备: emulator-5554  Android SDK built for x86_64  Android 10（API 29）
[adb] 屏幕 1080x2340  密度 440
[device] 来源: fingerprint=Android/sdk_phone_x86_64/generic_x86_64:10/QSR1.210820.001/7663313:userdebug/test-keys sdk=29 hardware=ranchu characteristics=emulator qemu=1 avd=- 宿主机KVM=no
[api] 服务监听 http://127.0.0.1:3000；夹具 P=25 名患者…
[gradle] :test-device:connectedDebugAndroidTest --console=plain --no-daemon
[junit] 设备（真机或模拟器，来源见 [device] 行）（normal）: 7 个用例，失败 0，跳过 0（… 个结果文件）
[db] 写入增量 {"patients":1,"families":0,"memberships":0}，期望 {"patients":1,"families":0,"memberships":0}
RESULT PASS
EXIT(normal)=0
```

运行器会唤醒屏幕、滑开无密码的锁屏、在 USB 供电期间保持常亮，结束后恢复原设置；每次运行都起独立的 services/api 与全新数据库。

## 4. 退出码与归类

| 退出码 | 现象 | 归类 | 处理 |
| --- | --- | --- | --- |
| 0 | `RESULT PASS` | 通过 | 按第 5 节带回 |
| 1 | 用法错误、运行器自身异常 | 运行器 | 带回整份日志 |
| 2 | Gradle 构建失败、安装失败或「结果缺失」 | 代码或构建 | 带回日志里的编译错误（日志里有 `e: ` 开头的行） |
| 3 | 存在跳过的用例 | 不合格 | 带回 `[junit] ✗` 行，不放宽用例 |
| 4 | 用例断言失败 | 缺陷线索 | 带回 `[junit]   ✗ …` 行、报告 JSON、junit XML |
| 5 | 写入量不是 patients +1 | 契约 / 客户端缺陷线索 | 同上 |
| 6 | 无设备、无障碍设置未生效等 | 环境 | 按 `✗` 那一行修环境后重跑 |

软件模拟下超时类失败如实记录，不放宽用例等待时间来凑通过。

## 5. 带回什么

**在那边不要做的事**（DEC-025）：不改代码、不提交、不推送；不手改报告或日志；运行器说失败就原样带回。缺陷由主代理在原环境修复后，再跑一轮。

```bash
# 跑完打包（t3dev 用户；文件名保持 ASCII）
cd ~/fh-work/family-health
d=~/fh-device-run/$(date +%Y%m%d)-normal && rm -rf "$d" && mkdir -p "$d"
cp ~/fh-device-run/device-normal.log "$d"/
cp tests/android/device/build/reports/device-normal.json "$d"/
cp -r tests/android/device/build/outputs/androidTest-results/connected "$d"/junit
cp ~/.android/avd/fh-api29.avd/config.ini "$d"/avd-fh-api29-config.ini
grep -E "^Pkg\.(Revision|BuildId)" ~/android-sdk/emulator/source.properties > "$d"/emulator-version.txt
grep -E "^Pkg\.(Revision|Path)|AndroidVersion\.ApiLevel|SystemImage\.(TagId|Abi)" ~/android-sdk/system-images/android-29/default/x86_64/source.properties >> "$d"/emulator-version.txt
cp ~/android-sdk/emulator.sh "$d"/emulator-start-command.sh
{ ls -l /dev/kvm; nproc; free -m; df -h /; } > "$d"/host.txt 2>&1
tar -czf ~/fh-device-run/device-run-$(date +%Y%m%d)-normal.tar.gz -C ~/fh-device-run "$(basename "$d")"
sha256sum ~/fh-device-run/device-run-$(date +%Y%m%d)-normal.tar.gz
```

这台 VPS 就是构建服务器，主代理能直接读：**跑完把包的路径和 sha256 告诉主代理即可**，不需要另外传。可选加带：失败时的截屏（`adb exec-out screencap -p > x.png`）、`~/android-sdk/logs/emulator-fh-api29-*.log`。

包里应当有：

| 文件 | 用途 |
| --- | --- |
| `device-normal.log` | 完整日志：HEAD、工作区是否干净、`[device] 来源` 行、`[junit]` / `[db]` 行、`RESULT`、`EXIT` |
| `device-normal.json` | 运行器报告（`kind`、`mode`、`git`、`provenance`、`results`、`delta`、`timestamp`） |
| `junit/` | 每个用例的通过 / 失败 / 跳过与失败信息 |
| `avd-fh-api29-config.ini`、`emulator-version.txt`、`emulator-start-command.sh`、`host.txt` | 来源标注四项：AVD 配置、系统版本（指纹在报告里）、有无 KVM、启动命令 |

## 6. 带回后怎么处理（主代理）

1. 核对：日志里的提交不早于 CHG-009 规约提交且「工作区干净」；`[device] 来源` 行 sdk=29、qemu=1、宿主机KVM=no，指纹与 config.ini、emulator 版本、启动命令与 AC-403/404 的给定一致；`[junit]` 6 个用例、失败 0、跳过 0；`[db]` 增量符合；`RESULT PASS`。
2. 登记：本轮（TASK-012）写 `evidence/task-012-device.json`（layer=device，task=TASK-012，cases=`["AC-405"]`），归档放 `evidence/device-<日期>-normal/`，`environment` 写明 AVD 配置、指纹、有无 KVM、启动命令与机器；`code_digest` 在干净检出上复算（应为 6e844673…）。同一次运行的 5 + 1 个 Slice001/002 用例通过，即为 AC-403/404 在新代码上的复验（IR11B-01）：在 TASK-007/008 的 device 记录 note 追加一句「<日期> 在 <提交> 上复验通过，归档同 task-012」，不重开任务。历史口径：TASK-007/008 的 `evidence/task-007-device.json` / `task-008-device.json` 绑的是 12-09 那次运行。来源对不上就不登记。
3. 送独立审查，verdict 为 ready 且无阻断项后把任务翻 done；AC-403/404 的状态按 `specs/workflow.md` 的 verified 口径处理。
4. 失败：把 `[junit] ✗` 行与失败信息记进任务 note，由主代理修复（代码改动会使 TASK-002/005/006 的证据作废，随 TASK-007/008 的证据一并重取），再请用户跑下一轮。
5. 两份证据落盘后，TASK-007 note 里挂起的 IR2-19/20、TASK-006 的 IR6T-01 与两处对话框（`TextDialog` / `ChoiceDialog`）的真实走通一并复核。

## 7. 铁律速记

- 模拟器 ≠ 真机；排练 ≠ 设备证据；AC-401 只认真机。
- 一次只跑一个 Gradle、一个模拟器；这台机器同时是构建机，设备运行与主代理的集成运行、审查克隆会抢 CPU / 内存 / 磁盘，开跑前后相互知会（DEC-023）。
- 服务器 JVM 的文件名编码不是 UTF-8：测试方法名、日志文件名保持 ASCII。
- 测试侧只反馈、不提交、不推送；修复回主代理走证据与审查流程（DEC-025）。
- 证据过期不支撑完成；范围内任何改动都作废已有证据。
- 用户级的决定（云供应商、验收条件、是否采纳某项口径）AI 不能替用户拍板。

## 附录 A. 换机重建的要点（历史经验，CHG-009 前搭环境时攒下的）

环境已由用户在 VPS 上搭好（`~/android-sdk/README.md`），本附录只在换机器或镜像时有用：

- 国内下载：SDK 包走腾讯镜像 `https://mirrors.cloud.tencent.com/AndroidSDK/`；`sdkmanager` 在该镜像上会 302→404，改为手动下载 zip、校验 sha1、解压。Gradle 与 Maven 走腾讯 / aliyun 镜像（`mirrors.init.gradle`）。
- 无 KVM：`-accel off`（旧写法 `-no-accel`）+ `ANDROID_I_WANT_MY_TCG=yes`（emulator 37 要求显式确认软件模拟）；冷启动 3–4 分钟；不要依赖 Quick Boot 快照（TCG 下写出的快照加载失败）。
- 系统缺库 `libxkbfile.so.1`：从发行版 RPM 解包，经 `LD_LIBRARY_PATH` 注入。
- 磁盘紧张时 emulator 预检要求约 7.4G 可用：预建稀疏的 /data 镜像绕过「create userdata partition」检查。
- build-tools 的 zip 解出来目录名不对（如 `android-16/`），要改名为 `36.0.0/`；cmdline-tools 解到 `cmdline-tools/latest/`。
- API 35 google_apis 镜像自带 TalkBack；API 29 default 镜像没有。自 CHG-009 起验收不再需要 TalkBack（DEC-024）。
- Robolectric 排练固定 API 35（API 36 的 android-all 需 Java 21，与 JDK 17 冲突）；排练要下载 android-all，镜像地址经 `FH_ROBOLECTRIC_REPO` 传入，不进仓库。
