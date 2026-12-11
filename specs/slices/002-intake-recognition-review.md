# SLC 002 收纳、识别与核对

状态 ready，表示范围、行为、失败语义、契约与验收已写全并通过独立就绪审查（审查记录路径见 specs/slices.json）；本文不声称任何验收已通过。权威操作见 contracts/openapi.json（tag SLC-002，17 个操作），期望结果见 acceptance.json 的 AC-101~103、105、107~121。运行证据以 tasks.json 与 evidence/ 为准。设备口径见 DEC-011：AC-401（真机）留给 SLC-005 发布前验收；本切片 Android 验收用例 AC-119/120 的模拟器设备验收独立为 AC-404，由设备验收任务 TASK-008 执行（DEC-022；环境与模式按 DEC-023/024：用户 VPS 上的 Android 10 模拟器，只跑 normal 模式），不作 TASK-005/006 的完成门槛。

用户结果：家人把纸质/电子诊疗记录拍照、截图或 PDF 上传，每份成为一条资料；系统把识别出的归属、日期、类型、医疗机构与各项数值作为候选，用户只处理疑点（确认、更正或驳回），确认过的数值才进入后续查档、趋势与摘要；同报告重复上传只计一次；任何有效成员都能整理、删除与恢复。

范围：createUploadSession、getUploadSession、completeUpload、cancelUploadSession、listDocuments、getDocument、getOriginalContent、updateDocument、deleteDocument、restoreDocument、requestRecognition、confirmObservations、dismissObservation、createObservation、listDuplicateSuggestions、confirmDuplicate、removeDuplicate。非目标：真实识别供应商与对象存储适配器（DEC-012/013：端口 + 确定性替身 + 本地文件系统先行）、查档搜索与指标趋势（SLC-006：AC-104/106）、摘要/提醒/导出（SLC-003/004）、跨家庭迁移、离线病历、PDF 按页拆分（模型预留页段字段）、邀请/移除。

## 上传与原件（INV-003）

会话状态 pending → uploading → verifying → saved（verifying 为保留态：校验在 completeUpload 同一请求内完成，轮询不保证观察到，客户端不得依赖）；failed 可用同一会话重试；cancelled 终止；创建 24 小时未完成为 expired（DEC-015）。completeUpload 为 PUT，不用幂等键：服务端流式接收并同时算长度与 SHA-256，Content-Type 必须等于声明；任一校验失败不保留字节、不建资料、会话 failed 并带 failureReason；请求体超过声明或上限 413。校验通过必须先持久化原件（存储端口）再在同一事务写 SourceFile、Document（version 1、active、预设字段为 confirmed）与会话 saved；存储失败 503 且可重试。同会话同字节流重放返回同一资料（Upload-Replayed=true），不同字节流 409 STATE_CONFLICT。原件不可变，ETag=sha256，Cache-Control: private, no-store；同 sha256 可对应多份资料（是否折叠由重复关联决定，不自动去重）。限制：JPEG/PNG/WebP ≤ 20 MiB，PDF ≤ 50 MiB 且 ≤ 200 页；HEIC 客户端转 JPEG。

## 资料与字段（INV-004）

Document 有四个可人工字段 patient/date/documentType/institution，各自保存 status（pending/confirmed/dismissed）、value（仅 confirmed 非空）、candidate（识别候选：值、置信度、页码）、confirmedBy/confirmedAt。标题为自由文本（默认文件名）。日期只带精度（日/月/年）或 null（DEC-014）。资料类型七类枚举（DEC-016）。

listDocuments 的默认行为（过滤、排序、游标、回收站）由本切片定义；关键词与日期搜索（q、dateFrom、dateTo 与 match）由 SLC-006 细化（specs/slices/006-search-and-trends.md），只在带搜索条件时生效，不带搜索条件时行为不变。

updateDocument 为 PATCH + expectedVersion，每个字段用 action，前置状态固定：set（人工给值→confirmed，候选清空；任意状态可用）、accept（采纳当前候选→confirmed，候选清空；只允许 pending 且有候选，否则 422）、dismiss（驳回候选→dismissed，不存值、候选清空、后续识别不再写入；只允许 pending 且有候选，否则 422——撤回已确认值用 clear）、clear（撤回到 pending，值、候选与确认记录一并清空，候选只能由重新识别产生；patient 变为待归档；任意状态可用）。同一请求对同一字段只允许一个 action。patient 的值必须是本家庭患者，否则 404。

识别任务完成时的写入规则：只往仍为 pending 的字段写候选；confirmed/dismissed 一律不碰；先删除早期任务留下的 pending 观察值再写新候选；人工补录与已确认/已驳回观察值不动；资料已删除或已清除则丢弃结果；不改变资料 version。发起时的资料版本即使已前进，也只按上述规则补 pending 字段，不做整体回写（AC-103）。

## 观察值与版本（INV-005）

Observation 保留原项目名、原文数值（字符串）、单位、参考范围、异常标记、带精度的日期、页码、状态、置信度与独立 version。只有 confirmed 进入趋势与摘要（SLC-006）。confirmObservations 批量 1–200 项、整批原子：任一项不可见→整批 404；任一 expectedVersion 不符→整批 409 VERSION_CONFLICT（conflict 指出第一项）；任一项已驳回→整批 409 STATE_CONFLICT。dismissObservation 后该条不再出现在任何结果集。createObservation 人工补录即 confirmed。

所有人工写入（修改、删除、恢复、确认、驳回、补录、关联、撤销关联）都使相应对象 version+1；版本不符 409 VERSION_CONFLICT 且不写入；幂等重放返回原响应、不受版本前进影响。资料 version 只因人工写入变化；识别写候选不改 version。带幂等键的写入（含 requestRecognition、confirmObservations、dismissObservation、createObservation、confirmDuplicate）的同键重放一律按本规则：只先验证资格与幂等记录仍在，记录未被清除即回放原响应，不因资料之后进入回收站而改判；对象被清除时其键记录一并清除，之后同键 404。明文例外只有 completeUpload（资料已删除或已清除按 404）。

## 删除与回收站（INV-007）

deleteDocument 为软删除：status→deleted，deletedAt，purgeAt=deletedAt+30 天（DEC-017），记录操作人；任何有效成员均可，不限于上传者或管理员（DEC-018）。删除期间：列表、详情、原件、核对队列、重复建议都不返回它（读取统一 404）；进行中的识别任务完成时丢弃结果（AC-121）；已确认的重复关联同时解除。restoreDocument 在清除前可恢复，字段与观察值状态原样；清除后不可恢复。restoreDocument 的同键重放遵循上文的通用规则：返回原响应，不因资料之后的状态变化而改判（仍先验证资格与记录未被清除）。清除时一并清除原件、观察值与其幂等键墓碑（见 openapi.json 根 x-idempotency.deletion）。

## 重复关联（INV-009）

重复候选只来自同家庭、active、未折叠、未关联的资料，reason 为 identical_sha256（原件摘要相同）或 similar_content。候选只是建议，未确认前两份资料各自独立、不合并任何值、不改变计数。confirmDuplicate 后重复资料在列表、计数、核对队列折叠到主资料名下，观察值只按主资料计一次；一条资料同一时刻最多参与一条有效关联（否则 409 STATE_CONFLICT）；重复资料的字段与状态原样保留。removeDuplicate 后原样恢复为独立资料。

## 失败语义与边界

鉴权先于一切；无资格的家庭、不存在与他家庭对象统一 404；字段与查询 422；非 JSON 400；幂等冲突与版本/状态冲突 409（Error.code 增加 PAYLOAD_TOO_LARGE、VERSION_CONFLICT、STATE_CONFLICT；conflict 详情只含资源、ID 与两个版本号）；依赖不可用 503。幂等键作用域与重放规则同 SLC-001；DELETE 类资源删除操作（deleteDocument、removeDuplicate）用查询参数 expectedVersion 做乐观并发；cancelUploadSession 是状态迁移、不带版本，与 completeUpload 并发时先到者胜、另一方 409。completeUpload 重放时若资料已删除或已清除按 404 处理，客户端不得据此自动重传。

最重要反例：字节不符不落库、跨家庭访问会话/原件/观察值、撤销资格后旧会话、旧识别任务晚到不覆盖人工值、旧版本保存与批量确认部分冲突整批不写、删除后不可读且旧任务不复活、未确认的重复不合并。实际用例覆盖情况以脚本测试绑定记录为准，目前全部为 specified。

可逆技术决定由 AI 记录于 decisions.json（DEC-012~016、DEC-020/021）；用户级决定 DEC-003（云供应商）、DEC-017（回收站 30 天）、DEC-018（删除/改归属权限）、DEC-019（切片拆分）已采纳。任务：TASK-003 服务端收纳与资料管理、TASK-004 服务端识别核对与重复关联、TASK-005 Android 批量收纳、TASK-006 Android 疑点核对、TASK-008 Android 模拟器验收（AC-404，环境与模式见 DEC-023/024，DEC-022）；真实命令见 tasks.json。识别质量试验（真实 OCR 供应商、需密钥与打码照片）在任务之外并行，不替代任何验收。
