# Android 设备层 · Android 模拟器执行手册

> 用途：在**一台带 KVM 的无头 Linux 机器**上，用 Android 模拟器把 `run-device.mjs` 的三模式跑一遍（CHG-008 起服务对象是设备验收任务 TASK-007，见 §0 的 2026-12-04 更新）。（本手册最初为 VM-0-3-opencloudos 而写；该派工安排已于 2026-12-04 按用户指示整体取消，手册保留为通用步骤说明——在哪台机器上跑由用户指定。）
> 本手册自包含，写于 2026-12-02，随仓库 main 走（本文件：`docs/device-emulator-runbook.md`）。它是**环境搭建与运行步骤说明，不是规约，也不是 AI 的执行入口**——新环境里的 AI 仍须从 AGENTS.md 接手；与 AGENTS.md 或规约冲突时以后者为准。
> 标注【已核实】的是我在原环境里验证过的事实；【待实测】的是到了那边才能知道的。

---

## 0. 先读：模拟器在规约里算什么

> **2026-12-03 更新（CHG-006 已落规约）**：用户采纳提案 A——AC-401 原文一字不动留给 SLC-005 发布前真机验收；**新增 AC-403「Android 模拟器三模式」**（`specs/acceptance.json`）与 DEC-011，TASK-002 的 cases 以 AC-403 替换 AC-401。因此模拟器三模式**是** device 层证据，但只支撑 AC-403：写成 `evidence/task-002-device.json` 时 cases 必须是 `["AC-403"]`，并在 environment 里写明 AVD 配置、`ro.build.fingerprint`、有无 KVM、启动命令、TalkBack 来源与 sha256。下文「路线甲/乙」的讨论与「不作 device 证据」的措辞写于决策前，保留作背景，以本更新为准。**（2026-12-05 补记：本条的 `task-002-device.json` 自 CHG-008 起移交 TASK-007，文件名为 `evidence/task-007-device.json`、task=TASK-007；「TASK-002 的 cases 以 AC-403 替换 AC-401」亦已被 DEC-022 取代——TASK-002 的 cases 不再含 AC-403。见下条。）**
> **2026-12-04 更新（CHG-008 已落规约，DEC-022）**：用户选定「改规约让 Android 侧先推进」——Android 功能任务的完成门槛改为 integration + independent_review，不再含 device 层；AC-403 由独立的设备验收任务 **TASK-007** 承担（blocked，等模拟器环境），TASK-002 已于 2026-12-05 按新门槛转 done（第八轮独立审查 ready：`reviews/002-implementation-8.md`；状态以 `specs/tasks.json` 为准），TASK-005 不再被设备证据卡住。模拟器三模式**仍是** device 层证据、只支撑 AC-403：带回后写 `evidence/task-007-device.json`（task=TASK-007，cases=`["AC-403"]`，environment 标明模拟器来源），TASK-007 翻 done。SLC-002 界面的设备验收对应 AC-404 / TASK-008（设备用例随 TASK-005/006 编写）。上文 CHG-006 更新与下文正文里凡写「TASK-002 设备证据」「task-002-device.json」「TASK-002 只缺 device 层」的地方，以及 §1 路线表、§7 对照表里 TASK-002 的状态行（均写于 CHG-008 前，保留作背景），都按此理解；§2 现状速查已按 CHG-008 后的现状刷新。

**AC-401 原文**（`specs/acceptance.json`）【已核实】：

- given：雾紫视觉、系统放大字体和 TalkBack
- when：**真机**完成查档和返回
- then：核心内容可读可达，Android 行为正确；**未安装应用不能声称真机通过**

所以：**模拟器三模式全过 ≠ AC-401 通过。** 模拟器报告不能写成 `evidence/task-002-device.json` 并声明覆盖 AC-401——那会是假证据。

模拟器这一趟真正能给的东西：

1. 运行器 + 设备用例第一次在**真实 Android 框架**（API 35 x86_64）上真跑，而不是只在 Robolectric 上自洽——安装、`adb reverse`、字体缩放、无障碍服务开关、亮屏/锁屏（IR2-18）都会第一次受到真实检验；
2. 字体 2.0 与 TalkBack 开启时，无障碍树与触控目标的实证；
3. 顺手拿到截图/录屏，供人工看观感。

模拟器覆盖不到的：小米/华为/OPPO 等厂商 ROM 的差异、真实屏幕与系统版本碎片化、厂商版 TalkBack、真机的锁屏与电池策略。

**两条路线，需要你来定：**

| | 路线甲（建议） | 路线乙 |
| --- | --- | --- |
| 定位 | 模拟器 = 设备层**预演** | 模拟器 = 设备层**证据** |
| AC-401 | 保持 `specified`，等以后任意一次真机三模式跑完再收 | 改文案「真机」→「Android 设备（真机或模拟器，须注明）」后翻 verified |
| TASK-002 | 保持 `in_progress` | 可 done |
| 代价 | 零规约变更 | 规约变更 CHG-006 + 新 DEC-011 → SPEC 摘要变 → **全部证据重绑**（TASK-001 七轮、TASK-002 integration、toolchain…）+ 复核审查一轮，约半天到一天流程工作 |

建议走甲：规约里写「真机」是有意的；模拟器预演把问题提前暴露掉，最后只剩一次很短的真机收口。

---

## 1. 出发前要定好的三件事

1. **路线甲还是乙**（见上）。
2. **TalkBack 安装包从哪来**。`google_apis` 镜像通常**不预装** TalkBack【待实测，见 §4.5】。没有它 talkback 模式会按「名副其实」原则直接退出码 6，不能降级。可选来源：
   - A. 你自己的手机里拉（`adb shell pm path com.google.android.marvin.talkback` → `adb pull`，可能是多个 split APK，用 `adb install-multiple`）；
   - B. 换 `google_apis_playstore` 镜像 + 登录 Google 账号，从 Play 装「Android Accessibility Suite」（国内需能连 Google）；
   - C. 你信任的 APK 站；装之前记下 `sha256` 与版本号。

   都没有 → 只跑 normal + large-font，talkback 留给真机。**不要**用 `FH_TALKBACK_SERVICE` 指一个不是读屏的服务来凑开关——那是名不副实。
3. **目标机器怎么拿到仓库和工具链**：能否 `ssh root@1.15.62.20`（构建机，公网）；或那边有 GitHub 令牌。另外，如果把目标机器链接进 T3（Settings → Labs → Linked environments），原环境的 AI 可以直接过去执行这份手册。

---

## 2. 现状速查【已核实】

| 项 | 值 |
| --- | --- |
| 仓库 | `https://github.com/ofofw/family-health.git`（私有）；服务器裸库 `ssh://root@1.15.62.20/opt/family-health` |
| 被测代码 | TASK-002 实现链顶端 `0fa77df`（2026-12-05 核对，CHG-008 后代码摘要仍未变；TASK-007 的 allowed_paths 与 TASK-002 相同，摘要同值，核对 `--code-digest TASK-007` 亦得此值）。直接用 main 最新提交（本手册等纯文档提交不改变代码摘要）；运行前核对 `python3 tools/check_specs.py --code-digest TASK-002` = `2cab66ef7d6970f6bcadce7cc84e56dd69c5814f284f2b712678cf27984b7f5c`，工作区必须干净。摘要按惯例在**没跑过构建的干净克隆**里算：`apps/android/.kotlin/`、`local.properties` 这类被 git 忽略的本地产物自 CHG-006 起已在检查器的排除项里（`specs/snapshot-inputs.json`），编译过的树与干净树同一摘要 |
| 代码摘要（TASK-002 = TASK-007） | `2cab66ef7d6970f6bcadce7cc84e56dd69c5814f284f2b712678cf27984b7f5c`（绑实现链顶端 `0fa77df`） |
| TASK-002 / TASK-007 状态 | TASK-002 `done`（2026-12-05；完成门槛 integration + independent_review，八轮独立审查：第 1 轮 blocked，其后 ready）。**TASK-007 `blocked`**：等具备 Android 模拟器的环境；本手册此后为 TASK-007 服务——出 `evidence/task-007-device.json`（task=TASK-007，cases=`["AC-403"]`）并经独立审查后翻 done。TASK-002 的 done 不代表设备验收通过，AC-401/403/404 仍为 specified |
| 工具链 | Gradle 8.14.3 / AGP 8.13.2 / Kotlin 2.2.21 / JDK 17 / compileSdk 36 / minSdk 29 / Node 24.22.3 |
| 入口 | `node tests/android/run-device.mjs --mode normal\|large-font\|talkback`（说明见 `tests/android/README.md`；CHG-008 起该运行器为 TASK-007 出具 device 证据） |
| 用例 | TASK-007 的验收用例是 AC-403（模拟器三模式）；设备测试类共 4 个用例（AC-003/004/005 三个 + AC-403 一个；实际用例名 `ac003_ac004_list_paging_detail_and_create`、`ac005_foreign_family_is_not_found_without_leaking_details`、`ac005_random_family_id_is_not_found_exactly_like_a_foreign_one`、`ac401_invalid_credential_is_explained_and_can_be_corrected`——最后一个的名字承自 AC-401 时代，AC-401 真机验收留 SLC-005）；每个模式跑全量；写入增量须为 `{"patients":1,"families":0,"memberships":0}` |
| 退出码 | 0 通过 / 1 用法或运行器异常 / 2 结果缺失 / 3 有跳过 / 4 有失败 / 5 写入量不符 / 6 环境缺失 |
| 报告 | `tests/android/device/build/reports/device-<mode>.json`（`kind: "device"`——模拟器跑出来也会是这个值，且 `device` 字段会是 `sdk_gphone64_x86_64`，**带回后必须按模拟器标注**；带回后写 `evidence/task-007-device.json`，task=TASK-007） |

---

## 3. Go / No-Go 探测（到了那边第一件事）

```bash
hostname; head -3 /etc/os-release; nproc; free -g; df -h / /opt 2>/dev/null
ldd --version | head -1
# KVM
test -c /dev/kvm && test -r /dev/kvm && test -w /dev/kvm && echo KVM_OK || echo NO_KVM
egrep -c '(vmx|svm)' /proc/cpuinfo
# 网络（三条都看一眼）
curl -sI --max-time 15 https://mirrors.cloud.tencent.com/AndroidSDK/repository2-3.xml | head -1
curl -sI --max-time 15 https://dl.google.com/android/repository/repository2-3.xml | head -1
ssh -o BatchMode=yes -o ConnectTimeout=8 root@1.15.62.20 'echo BUILD_SERVER_REACHABLE'
```

判定：

| 条件 | 要求 | 不满足时 |
| --- | --- | --- |
| 内存 | ≥ 8 GB（最低 6 GB + 4 GB swap） | 模拟器 3 GB + Gradle 2–3 GB，小了会 OOM |
| vCPU | ≥ 4 | 越少越慢 |
| 磁盘可用 | ≥ 25 GB | 工具链 1.3G + 模拟器 0.4G + 镜像解压 ~5G + AVD 数据 ~6G + Gradle 缓存 2.8G |
| glibc | ≥ 2.28（OpenCloudOS 8/9 都满足） | — |
| **KVM** | 有 → 硬件加速，启动 1–2 分钟 | **无 → 只能 `-no-accel` 软件模拟**【待实测】：启动 10–30 分钟、用例 5–15 秒的等待可能超时。腾讯云 CVM/Lighthouse 一般不向内层 VM 暴露 KVM。跑不动就如实记「环境能力不足」，**不得放宽用例的等待时间来凑通过** |

没有 KVM 且软件模拟确实跑不起来 → 这条路到此为止，回来再谈真机经 `adb tcpip`/无线调试接到构建机（路径 ①）。

内存不足 8 GB 时先加 4 GB swap 顶一下（`sudo fallocate -l 4G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile`）。

---

## 4. 工具链与模拟器

所有命令以**非 root 用户**执行（`embedded-postgres` 拒绝以 root 运行）：

```bash
sudo useradd -m fhdev 2>/dev/null; sudo usermod -aG wheel fhdev; sudo su - fhdev
```

### 4.1 JDK 17 / Android SDK / Node / Gradle —— 方案 A：从构建机拷【首选】

构建机上现成、版本完全一致【已核实】：`/opt/jdk-17`（318M）、`/opt/android-sdk`（755M：cmdline-tools 23、platform-tools 37、platforms 35/36、build-tools 35/36、licenses）、`/opt/node-v24.22.3-linux-x64`（204M）、`/opt/gradle-8.14.3`，以及 `~fhdev/.gradle`（2.8G：wrapper 分发包 + 全部依赖缓存）和 `~fhdev/.gradle/init.d/mirrors.init.gradle`（国内 Maven 镜像）。

```bash
# root 身份；错峰执行（打包会占用构建机 CPU 一两分钟）
cd /opt && ssh root@1.15.62.20 'tar czf - -C /opt jdk-17 android-sdk node-v24.22.3-linux-x64 gradle-8.14.3' | tar xzf -
ls /opt/android-sdk/cmdline-tools/latest/bin/ /opt/android-sdk/platforms /opt/android-sdk/build-tools   # 应看到 sdkmanager、android-35 android-36、35.0.0 36.0.0
# Gradle 缓存与镜像配置（原样拷给 fhdev）
ssh root@1.15.62.20 'tar czf - -C /home/fhdev .gradle' | tar xzf - -C /home/fhdev
chown -R fhdev:fhdev /home/fhdev/.gradle
```

`/opt` 下保持 root 所有即可（只读执行）；模拟器、AVD、Gradle 缓存都写在 fhdev 的家目录。

### 4.2 方案 B：全新安装（构建机不可达时）

腾讯云镜像 `https://mirrors.cloud.tencent.com/AndroidSDK/` 可用【已核实，以下 URL 都已逐一探测返回 200/206】：

| 包 | URL（相对 `AndroidSDK/`） | sha1 | 大小 |
| --- | --- | --- | --- |
| emulator 37.3.10（stable） | `emulator-linux_x64-16970787.zip` | `5f7314368fc6c05c937f6991bb4106214dc389e7` | 350,068,887 |
| 系统镜像 API 35 google_apis x86_64 r9 | `sys-img/google_apis/x86_64-35_r09.zip` | `0103e6dab21290c4b9d16550a3ce99476f884eef` | 1,738,815,903 |
| cmdline-tools 23.0 | `commandlinetools-linux-16111833_latest.zip` | `e025545c62a8e64c7559119566a569fb1dec5f60` | 181,052,239 |
| platform-tools 37.0.3 | `platform-tools_r37.0.3-linux.zip` | `e1579b288a7ae4e9bc28dedec6a154d78b3c04ed` | 9,571,024 |
| platforms;android-36 r2 | `platform-36_r02.zip` | `2c1a80dd4d9f7d0e6dd336ec603d9b5c55a6f576` | 65,878,410 |
| build-tools;36.0.0 | `build-tools_r36_linux.zip` | `b0b6376977657e8ad9b969bacf4093601da2c6fb` | 63,737,259 |

```bash
sudo dnf install -y java-17-openjdk-devel unzip tar xz git python3      # JAVA_HOME=/usr/lib/jvm/java-17-openjdk（§5 的 /opt/jdk-17 换成它）
sudo mkdir -p /opt && cd /opt
sudo curl -fL -o node.tar.xz https://mirrors.cloud.tencent.com/nodejs-release/v24.22.3/node-v24.22.3-linux-x64.tar.xz && sudo tar xJf node.tar.xz && sudo rm node.tar.xz
sudo curl -fL -o gradle.zip https://mirrors.cloud.tencent.com/gradle/gradle-8.14.3-bin.zip && sudo unzip -q gradle.zip && sudo rm gradle.zip   # 得到 /opt/gradle-8.14.3
export SDK=/opt/android-sdk; sudo mkdir -p $SDK/licenses $SDK/platforms $SDK/build-tools $SDK/system-images/android-35/google_apis
printf '\n24333f8a63b6825ea9c5514f83c2829b004d1fee\n' | sudo tee $SDK/licenses/android-sdk-license >/dev/null
# 逐个下载 → 校验 sha1 → 解压（示例两个，其余同理）
curl -fLO https://mirrors.cloud.tencent.com/AndroidSDK/emulator-linux_x64-16970787.zip && [ "$(sha1sum emulator-linux_x64-16970787.zip | cut -d' ' -f1)" = 5f7314368fc6c05c937f6991bb4106214dc389e7 ] && sudo unzip -q emulator-linux_x64-16970787.zip -d $SDK
curl -fLO https://mirrors.cloud.tencent.com/AndroidSDK/sys-img/google_apis/x86_64-35_r09.zip && [ "$(sha1sum x86_64-35_r09.zip | cut -d' ' -f1)" = 0103e6dab21290c4b9d16550a3ce99476f884eef ] && sudo unzip -q x86_64-35_r09.zip -d $SDK/system-images/android-35/google_apis   # 得到 …/google_apis/x86_64/
sudo chown -R fhdev:fhdev /opt/android-sdk
```

各包解压到哪（zip 内顶层目录名均已逐一探测核实）：

| zip | 目标目录 |
| --- | --- |
| `emulator-linux_x64-16970787.zip` | `$SDK/`（得 `emulator/`） |
| `x86_64-35_r09.zip` | `$SDK/system-images/android-35/google_apis/`（得 `x86_64/`） |
| `platform-tools_r37.0.3-linux.zip` | `$SDK/`（得 `platform-tools/`） |
| `platform-36_r02.zip` | `$SDK/platforms/`（得 `android-36/`） |
| `build-tools_r36_linux.zip` | 解到 `$SDK/build-tools/`，解出的目录叫 `android-16/`——**改名为 `36.0.0/`**（AGP 按目录名找，且其 source.properties 里 Pkg.Revision=36.0.0） |
| `commandlinetools-linux-16111833_latest.zip` | 临时目录，再把其中的 `cmdline-tools/` 移为 `$SDK/cmdline-tools/latest/` |

注意【已核实的坑】：

- 构建机上的 `sdkmanager`（cmdline-tools 23）**已废弃**，运行即自下载「Android CLI」并可能上报指标；而腾讯镜像的代理式用法（`--proxy_host=mirrors.cloud.tencent.com`）走不通——它 302 到的目标路径在镜像上是 404。所以这里**不要用 sdkmanager**，按上表手工下载、校验、解压。
- 那边若能直连 `dl.google.com`（构建机在上海实测 33 MB/s），同一批文件把前缀换成 `https://dl.google.com/android/repository/` 即可，sha1 相同。
- Maven 依赖：把构建机的 `/home/fhdev/.gradle/init.d/mirrors.init.gradle` 内容照抄到新机 `~/.gradle/init.d/`（Maven Central → 腾讯 `maven-public`；Gradle 插件门户 → 阿里云 `gradle-plugin`；`dl.google.com` 的 Google Maven 保持官方源。若那边 Google Maven 很慢，再在脚本 `mirror` 的 `switch` 里加 `case 'Google': repo.url = 'https://maven.aliyun.com/repository/google/'`）。

### 4.3 仓库与服务端依赖

```bash
cd ~ && git clone ssh://root@1.15.62.20/opt/family-health family-health   # 或 git clone https://github.com/ofofw/family-health.git
cd family-health && git status --short | wc -l        # 必须是 0
python3 tools/check_specs.py --code-digest TASK-002     # 必须 = 2cab66ef7d6970f6bcadce7cc84e56dd69c5814f284f2b712678cf27984b7f5c；不对说明拿到的不是预期代码
# ↑ 首次构建之前核对最稳妥。CHG-006 起 .kotlin/、local.properties 等本地产物已不在代码清单内，构建后复核仍应得同一摘要（不符说明拿到的不是预期代码）；
#   TASK-007 与 TASK-002 的 allowed_paths 相同，--code-digest TASK-007 得同一值
#   之后要复核就用一次性克隆：git clone . /tmp/fh-d && (cd /tmp/fh-d && python3 tools/check_specs.py --code-digest TASK-002)
export PATH=/opt/node-v24.22.3-linux-x64/bin:$PATH
# 国内加速（可选）：npm config set registry https://registry.npmmirror.com
(cd services/api && npm ci && npm run build)        # 生成 dist/，运行器从这里 import
(cd tests/integration && npm ci)                     # embedded-postgres 在这里
```

### 4.4 模拟器依赖库、建 AVD、启动

无图形界面的 OpenCloudOS 上，emulator 需要一批 X/GL/Vulkan 运行库【包名按 RHEL 系，待实测补齐】：

```bash
sudo dnf install -y libX11 libxcb libXext libXfixes libXrender libXcomposite libXdamage libXrandr libXi libXtst libxkbcommon nss pulseaudio-libs mesa-libGL vulkan-loader alsa-lib dbus-libs
ldd /opt/android-sdk/emulator/emulator | grep 'not found'            # 应无输出；有就按提示补包
ldd /opt/android-sdk/emulator/qemu/linux-x86_64/qemu-system-x86_64 | grep 'not found'
/opt/android-sdk/emulator/emulator -version | head -2                   # 期望 37.3.10
```

AVD 直接手写（不依赖 `avdmanager`，它同样可能去下载 Android CLI）：

```bash
mkdir -p ~/.android/avd/fh-api35.avd
cat > ~/.android/avd/fh-api35.ini <<'EOF'
avd.ini.encoding=UTF-8
path=/home/fhdev/.android/avd/fh-api35.avd
path.rel=avd/fh-api35.avd
target=android-35
EOF
cat > ~/.android/avd/fh-api35.avd/config.ini <<'EOF'
AvdId=fh-api35
PlayStore.enabled=false
abi.type=x86_64
avd.ini.displayname=fh-api35
disk.dataPartition.size=6442450944
fastboot.forceColdBoot=no
hw.accelerometer=yes
hw.audioInput=no
hw.battery=yes
hw.camera.back=none
hw.camera.front=none
hw.cpu.arch=x86_64
hw.cpu.ncore=4
hw.dPad=no
hw.device.manufacturer=Google
hw.device.name=pixel_5
hw.gps=no
hw.gpu.enabled=yes
hw.gpu.mode=auto
hw.initialOrientation=Portrait
hw.keyboard=yes
hw.lcd.density=440
hw.lcd.height=2340
hw.lcd.width=1080
hw.mainKeys=no
hw.ramSize=3072
hw.sdCard=no
hw.sensors.orientation=yes
hw.sensors.proximity=yes
hw.trackBall=no
image.sysdir.1=system-images/android-35/google_apis/x86_64/
runtime.network.latency=none
runtime.network.speed=full
showDeviceFrame=no
skin.dynamic=yes
skin.name=1080x2340
skin.path=_no_skin
tag.display=Google APIs
tag.id=google_apis
vm.heapSize=256
EOF
```

启动（KVM 需要用户可读写 `/dev/kvm`：`sudo groupadd -f kvm; sudo chgrp kvm /dev/kvm; sudo usermod -aG kvm fhdev`，重新登录生效）：

```bash
export ANDROID_HOME=/opt/android-sdk ANDROID_SDK_ROOT=/opt/android-sdk PATH=/opt/android-sdk/platform-tools:$PATH
EMU=/opt/android-sdk/emulator/emulator
# 有 KVM：
$EMU -avd fh-api35 -port 5554 -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect -memory 3072 -cores 4 > ~/emu.log 2>&1 &
# 无 KVM：在上面命令里加 -no-accel，并做好等 10–30 分钟的准备
timeout 2400 adb wait-for-device shell 'while [ "$(getprop sys.boot_completed)" != "1" ]; do sleep 3; done' && echo BOOTED || echo BOOT_TIMEOUT   # 软件模拟下到 40 分钟仍超时 = 这条路不通
adb devices                                              # emulator-5554  device
adb shell getprop ro.build.fingerprint; adb shell getprop ro.product.model   # sdk_gphone64_x86_64
tail -5 ~/emu.log                                        # 不应有 ERROR
```

模拟器启动后**一直开着**，三个模式共用；三个模式之间不要关机。

### 4.5 TalkBack 探测

```bash
adb shell pm path com.google.android.marvin.talkback || echo TALKBACK_ABSENT
adb shell dumpsys package com.google.android.marvin.talkback | grep versionName
```

不存在 → 按 §1 第 2 条决定来源；装好后**先手动开关一次**（README 的既有前置，避开首次启用弹出的教程页）：

```bash
adb shell settings put secure enabled_accessibility_services com.google.android.marvin.talkback/com.google.android.marvin.talkback.TalkBackService
adb shell settings put secure accessibility_enabled 1; sleep 10
adb shell dumpsys activity activities | grep -i mResumedActivity          # 若停在教程页，记下组件名并 force-stop 之
adb shell settings delete secure enabled_accessibility_services; adb shell settings put secure accessibility_enabled 0
```

---

## 5. 跑三模式

```bash
export JAVA_HOME=/opt/jdk-17 ANDROID_HOME=/opt/android-sdk ANDROID_SDK_ROOT=/opt/android-sdk
export PATH=/opt/node-v24.22.3-linux-x64/bin:/opt/jdk-17/bin:/opt/android-sdk/platform-tools:$PATH
export FH_GRADLE=/opt/gradle-8.14.3/bin/gradle     # 方案 A 拷了 ~/.gradle（含 wrapper 分发包）时可不设，运行器会用 gradlew
cd ~/family-health && git status --short | wc -l    # 0
ss -ltn | grep -q ':3000 ' && echo '端口 3000 被占用，换 --port' 

for m in normal large-font talkback; do
  node tests/android/run-device.mjs --mode $m 2>&1 | tee ~/device-$m.log; echo "EXIT($m)=${PIPESTATUS[0]}" | tee -a ~/device-$m.log
done
```

规则：**一次只跑一个 Gradle**；三个模式**串行**；按 normal → large-font → talkback 顺序。有 KVM 时首次编译约 5–8 分钟，之后每个模式 2–3 分钟。

每个模式应看到（以 normal 为例）：

```
[adb] 设备: emulator-5554  sdk_gphone64_x86_64  Android 15（API 35）
[adb] 现场原值：font_scale=…  accessibility_enabled=…  …
[adb] font_scale=1.0  accessibility_enabled=…  enabled_accessibility_services=…  reverse: …
[device] 来源: fingerprint=… sdk=35 hardware=ranchu characteristics=emulator qemu=1 avd=fh-api35 宿主机KVM=…
[gradle] :test-device:connectedDebugAndroidTest --console=plain --no-daemon -P…
[gradle] exit 0
[junit] 设备（真机或模拟器，来源见 [device] 行）（normal）: 4 个用例，失败 0，跳过 0（1 个结果文件）
[db] 写入增量 {"patients":1,"families":0,"memberships":0}，期望 {"patients":1,"families":0,"memberships":0}
RESULT PASS
EXIT(normal)=0
```

`[junit]` 行的标签自提交 74fada0 起是「设备（真机或模拟器，来源见 [device] 行）」：设备是哪一种看紧随准备阶段的 `[device] 来源: …` 行（模拟器会显示 `qemu=1`、AVD 名与 `characteristics=emulator`，同时写入报告的 `provenance`）。示例里的 `[device] 来源` 与 `[junit]` 两行按当前运行器（74fada0 起）的格式给出，其余行照旧。

可选但推荐：talkback 那一轮运行期间在另一个终端录屏，供人工核对读屏观感——`adb shell screenrecord --time-limit 900 /sdcard/talkback.mp4 &`，结束后 `adb pull /sdcard/talkback.mp4 ~/`。

退出码不是 0 时：保留完整日志，**不要**在那边改代码、改等待时间、改规约。先判断属于哪一类：

| 现象 | 归类 | 处理 |
| --- | --- | --- |
| adb 失败 / 无 TalkBack / 无障碍未生效 | 6 环境 | 修环境后重跑该模式 |
| Gradle 构建失败或 `结果缺失` | 2 | 看 `~/device-<mode>.log` 里的编译错误，带回原环境按 fix-forward 修 |
| 用例断言失败 | 4 | 带 `[junit] ✗` 行与 `tests/android/device/build/reports/device-<mode>.json` 带回 |
| 写入量不是 patients +1 | 5 | 同上，属契约/客户端缺陷线索 |
| 软件模拟下超时类失败 | 4（环境能力不足） | 如实记录，不放宽用例 |

---

## 6. 要带回原环境的东西

- `~/device-{normal,large-font,talkback}.log`（含 `EXIT(…)=` 行；每份日志里准备阶段之后的 `[device] 来源: …` 行原样带回——它就是这次运行的设备来源声明）
- AVD 配置（设备型号、分辨率、dpi、内存、CPU 核数，即 `avdmanager create` 的参数或 `config.ini`）
- `tests/android/device/build/reports/device-*.json`（内容照原样；报告带 `kind: "device"` 与 `provenance`，带回后按模拟器标注，不冒充真机）
- `~/emu.log` 头 30 行、`emulator -version`、`getprop ro.build.fingerprint`、`nproc`/`free -g`、有无 KVM、模拟器完整启动命令行
- TalkBack：有无、版本号、安装来源与 sha256
- 可选：录屏、截图（每个模式跑完调试包仍装在模拟器上：`adb shell monkey -p app.familyhealth.android.debug 1` 后 `adb exec-out screencap -p > ~/<mode>.png`）

**在那边不要做**：不 commit / push、不改 `specs/`、`evidence/`、`reviews/`、`AGENTS.md`、`tools/`。任何代码修改都回到原环境走：改 → 构建机编译验证 → 新 CODE 摘要 → 重绑 integration 证据 → 增量独立审查。

带回后的处理（CHG-008 后）：三模式全过且退出码 0 → 原环境写 `evidence/task-007-device.json`（layer=device，task=TASK-007，cases=`["AC-403"]`，environment 标明模拟器来源）→ TASK-007 翻 done；AC-401 保持 specified 等真机。任何一模式失败/跳过 → 只记 TASK-007 的 note，不写 device 证据；修复回到原环境走正常流程。

---

## 7. 铁律速记

- 构建机 `1.15.62.20` 是用户在用的机器：不动既有内容，新装放 `/opt`，不在它上面装模拟器（无 KVM、磁盘只剩 5.5 GB）。
- 一次只跑一个 Gradle；一个模拟器。
- 服务器 JVM 文件名编码非 UTF-8：测试方法名、日志文件名保持 ASCII。
- 模拟器 ≠ 真机（模拟器证据只支撑 AC-403，不冒充 AC-401），排练 ≠ 设备证据，HTML 模拟 ≠ 验收。
- 改动后 `git diff` 核实再写记录；Kotlin 改动推送前后必须经服务器编译验证。
- 用户级决策（路线甲/乙、TalkBack 来源）AI 不能替你采纳。

---

## 8. 其余待办（新环境里也能推进，或等设备层结论后做）

1. **规约侧攒一次变更（CHG-006）**：IR2-06 切片边界备注写进 `specs/slices/001-family-access.md`；检查器自测 3 项失败（夹具过期）修复；`in_progress` 任务也校验证据新鲜度；IR5-01/02/03；AC-001~014 翻 verified；工具链版本记入 `decisions.json`。若选路线乙，把 AC-401 文案与 DEC-011 并入这一次。任何规约变更 → SPEC 摘要变 → 全部证据重绑 + 复核审查。
2. **TASK-007 收口**（CHG-008 后口径）：模拟器三模式 device 证据 → `evidence/task-007-device.json`（task=TASK-007，cases 含 AC-403）→ IR2-18 确认（已随 TASK-002 第八轮审查移交 TASK-007 的 note 承接）→ 翻 `done`；TASK-002 已于 2026-12-05 按 integration + independent_review 收口（done），不再等设备证据；AC-401 真机留给 SLC-005。
3. **IR2-19/20**（info 级，无需改动）：下次触碰 `run-device.mjs` 时顺手——`pm path` 失败把 stderr 写进日志；退出码 6/1 路径补 `RESULT FAIL (n)` 行。
4. **仍 open 的用户级决策**：DEC-005（登录方式）、DEC-007（邀请/导出有效期）——阻断真实部署与真实登录验收；DEC-003 已定为腾讯云（2026-12-03），回收站 30 天已采纳（DEC-017）。
5. **TASK-002 之后**：SLC-001 只定义了两个任务，后续切片（RQ-004~014：就诊调档、指标趋势、保险报销导出、AI 分析）尚未细化，走 `templates/change.md` 新增切片与任务。
6. **最大未验证假设**：真实病历照片的 OCR 识别质量（需用户云账号，15–20 张真实报告打码测试）。
