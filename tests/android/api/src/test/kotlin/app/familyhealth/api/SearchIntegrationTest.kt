package app.familyhealth.api

import app.familyhealth.core.ApiError
import app.familyhealth.core.ConfirmationItem
import app.familyhealth.core.DocumentApi
import app.familyhealth.core.FieldAction
import app.familyhealth.core.IdempotencyKeys
import app.familyhealth.core.PartialDate
import app.familyhealth.core.ReviewDocument
import app.familyhealth.core.ReviewField
import app.familyhealth.core.SearchQuery
import app.familyhealth.core.Session
import app.familyhealth.core.Violation
import java.io.File
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import java.security.MessageDigest
import java.util.UUID
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.OkHttpClient
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

/**
 * SLC-006 对接真实 services/api（替身识别器按 sha256 给出固定结果与正文）：查报告 / 全家搜索（关键词命中字段、正文命中定位页码、类型与日期过滤、
 * 本地校验不发请求、404）；指标分组与结果（可画点 / 不可比）；按账号的关注（幂等、重复 409、分组不存在 422、他人不可见不可取消、取消与重复取消）；
 * 原件下载与 ETag 摘要核对。只使用分页家庭 P 的首位患者，其他套件不在该家庭归档资料。
 */
class SearchIntegrationTest {
    private val client = OkHttpClient()

    private fun fixtures(): JsonObject = Json.parseToJsonElement(System.getProperty("fh.fixtures")!!).jsonObject

    /** 进度标记：协程内的断言失败不带行号，日志里的最后一个标记就是失败的那一步。 */
    private fun step(name: String) = println("▸ $name")
    private fun JsonObject.fixture(group: String, key: String) = getValue(group).jsonObject.getValue(key).jsonPrimitive.content

    private inline fun capture(block: () -> Unit): ApiError = try {
        block()
        fail("应抛出 ApiError")
        throw AssertionError()
    } catch (e: ApiError) {
        e
    }

    private fun api(f: JsonObject, account: String, family: String) =
        DocumentApi(client, Session(Session.parseBaseUrl(System.getProperty("fh.api.url"))!!, f.fixture("tokens", account)), f.fixture("families", family))

    private fun bytes(resource: String) = javaClass.getResourceAsStream(resource)!!.use { it.readBytes() }
    private fun sha256(bytes: ByteArray) = MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }

    /** 上传原件并完成归档。 */
    private suspend fun upload(api: DocumentApi, patient: String?, resource: String, name: String, type: String): String {
        val file = File.createTempFile("search", ".bin")
        try {
            val content = bytes(resource)
            file.writeBytes(content)
            return api.complete(api.create(patient, name, type, file, sha256(content), UUID.randomUUID().toString()), type, file)
        } finally {
            file.delete()
        }
    }

    /** 识别在后台执行：轮询到任务结束再返回最新资料。 */
    private suspend fun awaitRecognition(api: DocumentApi, documentId: String): ReviewDocument {
        repeat(100) {
            val doc = api.get(documentId)
            val task = doc.recognition.task
            val running = setOf("queued", "processing")
            if (task != null && task.status !in running && doc.recognitionStatus !in running) return doc
            delay(100)
        }
        throw AssertionError("识别任务未在 10 秒内结束")
    }

    /** 识别 → 采纳日期/类型/机构候选 → 确认全部观察值（可指定某条的日期）。资料离开待核对。 */
    private suspend fun recognizeAndConfirm(api: DocumentApi, documentId: String, observedOn: Map<String, PartialDate> = emptyMap()): ReviewDocument {
        api.requestRecognition(documentId, IdempotencyKeys.new("requestRecognition"))
        val recognized = awaitRecognition(api, documentId)
        assertNotNull(recognized.fields.date.candidate)
        val patched = api.patch(documentId, recognized.version, ReviewField.DATE to FieldAction.ACCEPT, ReviewField.TYPE to FieldAction.ACCEPT, ReviewField.INSTITUTION to FieldAction.ACCEPT)
        val confirmed = api.confirm(
            documentId,
            patched.observations.filter { it.status == "pending" }.map { ConfirmationItem(it.id, it.version, observedOn = observedOn[it.name]) },
            IdempotencyKeys.new("confirmObservations"),
        )
        assertTrue("确认后的观察值应全部为 confirmed：${confirmed.map { "${it.name}=${it.status}" }}", confirmed.all { it.status == "confirmed" })
        val done = api.get(documentId)
        assertFalse(done.needsReview)
        return done
    }

    /** 客户端尚无确认重复的接口（SLC-005 服务端能力）：直接按契约调用，把 [duplicateId] 折叠为 [primaryId] 的副本。 */
    private fun foldDuplicate(f: JsonObject, primaryId: String, primaryVersion: Int, duplicateId: String, duplicateVersion: Int) {
        val base = Session.parseBaseUrl(System.getProperty("fh.api.url"))!!
        val url = base.newBuilder().addPathSegment("families").addPathSegment(f.fixture("families", "P")).addPathSegment("documents").addPathSegment(primaryId).addPathSegment("duplicates").build()
        val body = """{"duplicateDocumentId":"$duplicateId","expectedVersion":$primaryVersion,"expectedDuplicateVersion":$duplicateVersion}"""
        val request = okhttp3.Request.Builder().url(url).header("Authorization", "Bearer ${f.fixture("tokens", "and-member")}")
            .header("Idempotency-Key", IdempotencyKeys.new("confirmDuplicate")).post(body.toRequestBody("application/json".toMediaType())).build()
        client.newCall(request).execute().use { response ->
            assertEquals("确认重复应成功: ${response.body?.string()}", 201, response.code)
        }
    }

    // 替身结果（按 sha256 固定）：webp 单页 → 2025-10-24 / imaging_report / 妇幼保健院 / 血小板计数 280 10^9/L、肌酐 107 μmol/L（第 1 页）；
    // 两页 PDF → 2026（年）/ discharge_summary / 大学第一附属医院 / 空腹血糖 3.71 mmol/L、白细胞计数 4.37 10^9/L（第 1 页）；末页正文含「标本编号 <sha 前 8 位>」
    private val webp = "/report.webp" to "18f561affd8921c5f093e3a2d1496184d892d1d0ef5a82b64c5133dff727cf94"
    private val pdf = "/report-2p.pdf" to "cd6bcd2072e4161f01a38a8f4b3656f5964b4ff1ad8697a27a37eb20141853b9"

    @Test
    fun search_hitFieldsPageTextFiltersLocalValidationAndOriginals() = runBlocking {
        val f = fixtures()
        val inP = f.fixture("patients", "inP")
        val api = api(f, "and-member", "P")

        // 两份内容不同的资料 + 一份待归档（JPEG：四个候选、无观察值）
        val platelets = upload(api, inP, webp.first, "血小板复查.webp", "image/webp")
        recognizeAndConfirm(api, platelets, observedOn = mapOf("肌酐" to PartialDate("month", "2025-10")))
        val glucose = upload(api, inP, pdf.first, "检验单2页.pdf", "application/pdf")
        val done = recognizeAndConfirm(api, glucose, observedOn = mapOf("空腹血糖" to PartialDate("day", "2026-01-15")))
        assertEquals(2, done.originals.single().pageCount)
        val pending = upload(api, null, "/report.jpg", "报告.jpg", "image/jpeg")
        api.requestRecognition(pending, IdempotencyKeys.new("requestRecognition"))
        val pendingDoc = awaitRecognition(api, pending)
        assertNull(pendingDoc.patientId)
        assertTrue("待归档资料应在待核对", pendingDoc.needsReview)

        // 标题命中：片段含关键词，高亮位置可换算；不带原件与页码
        step("标题命中")
        val byTitle = api.search(inP, SearchQuery(q = "复查"))
        assertEquals(listOf(platelets), byTitle.items.map { it.id })
        val title = byTitle.items.single().match!!
        assertEquals("title", title.field)
        assertTrue(title.snippet.contains("复查"))
        assertNotNull(title.highlightRange("复查"))
        assertNull(title.sourceFileId)
        assertNull(title.page)
        step("观察值命中")
        // 观察值命中：按项目名，待核对（未确认）的观察值不参与
        val byObservation = api.search(inP, SearchQuery(q = "肌酐"))
        assertEquals(listOf(platelets), byObservation.items.map { it.id })
        assertEquals("observation", byObservation.items.single().match!!.field)
        // 机构仍是候选：不会以 institution 命中（识别正文的抬头含机构名，所以只可能是 page_text 命中）
        val pendingHit = api.search(null, SearchQuery(q = "社区卫生服务中心")).items.singleOrNull { it.id == pending }
        assertTrue("候选机构不参与 institution 命中：${pendingHit?.match}", pendingHit?.match?.field.let { it == null || it == "page_text" })
        step("正文命中")
        // 正文命中：带原件与页码，可直接定位来源页；两页 PDF 的「标本编号」只在末页；按患者查不包含待归档资料
        val byText = api.search(inP, SearchQuery(q = "标本编号"))
        assertEquals(setOf(platelets, glucose), byText.items.map { it.id }.toSet())
        val pdfHit = byText.items.single { it.id == glucose }.match!!
        assertEquals("page_text", pdfHit.field)
        assertEquals(done.originals.single().sourceFileId, pdfHit.sourceFileId)
        assertEquals(2, pdfHit.page)
        assertEquals(1, byText.items.single { it.id == platelets }.match!!.page)
        assertTrue(pdfHit.snippet.contains("CD6BCD20"))
        assertTrue("正文命中片段长度应在 1..200 码点内", pdfHit.snippet.length in 1..200)
        step("类型与日期过滤")
        // 类型与日期过滤（DEC-014：不完整日期按区间相交；仍是候选的字段不算数；给定日期后未知日期的资料不命中）
        assertEquals(listOf(platelets), api.search(inP, SearchQuery(documentType = "imaging_report")).items.map { it.id })
        assertEquals(listOf(glucose), api.search(inP, SearchQuery(documentType = "discharge_summary")).items.map { it.id })
        assertEquals(listOf(glucose), api.search(inP, SearchQuery(dateFrom = "2026-01-01")).items.map { it.id })
        assertEquals(listOf(platelets), api.search(inP, SearchQuery(dateFrom = "2025-01-01", dateTo = "2025-12-31")).items.map { it.id })
        assertEquals(listOf(glucose), api.search(inP, SearchQuery(q = "标本编号", documentType = "discharge_summary")).items.map { it.id })
        assertTrue(api.search(inP, SearchQuery(q = "不存在的词")).items.isEmpty())
        step("空白关键词与本地校验")
        // 只有空白的关键词等于普通列表（同一批资料、不带命中信息）；本地拒绝的条件不产生请求
        val blank = api.search(inP, SearchQuery(q = "  "))
        assertEquals(2, blank.items.size)
        assertTrue("空白关键词不带命中信息", blank.items.all { it.match == null })
        assertEquals(blank.items.map { it.id }, api.search(inP, SearchQuery()).items.map { it.id })
        val tooLong = capture { api.search(inP, SearchQuery(q = "血".repeat(121))) } as ApiError.Invalid
        assertEquals(listOf(Violation("q", "too_long")), tooLong.violations)
        assertEquals(listOf(Violation("dateFrom", "invalid")), (capture { api.search(inP, SearchQuery(dateFrom = "2026-13-01")) } as ApiError.Invalid).violations)
        assertEquals(listOf(Violation("dateTo", "invalid")), (capture { api.search(inP, SearchQuery(dateTo = "2026-02-30")) } as ApiError.Invalid).violations)
        // 起始晚于截止 → 违例记在 dateFrom；同一天作为起止是合法区间（日精度之外的资料不在其中）
        assertEquals(listOf(Violation("dateFrom", "invalid")), (capture { api.search(inP, SearchQuery(dateFrom = "2026-05-02", dateTo = "2026-05-01")) } as ApiError.Invalid).violations)
        assertTrue(api.search(inP, SearchQuery(dateFrom = "2026-05-01", dateTo = "2026-05-01")).items.isEmpty())

        step("全家搜索")
        // 全家搜索（不带成员）：命中行带患者归属，待归档资料也在其中；勾选包含重复不改变本例
        val family = api.search(null, SearchQuery(q = "标本编号")).items.filter { it.id in setOf(platelets, glucose, pending) }
        assertEquals(3, family.size)
        assertEquals(mapOf(platelets to inP, glucose to inP, pending to null), family.associate { it.id to it.patientId })
        assertTrue(family.all { it.match?.field == "page_text" })
        assertTrue(api.search(null, SearchQuery(q = "标本编号")).items.size >= 3)

        step("原件下载")
        // 原件下载：字节与上传一致，ETag 为带引号的 sha256；回收站里的资料 404
        val original = api.getOriginalContent(glucose, done.originals.single().sourceFileId)
        assertTrue("原件字节应与上传一致", original.bytes.contentEquals(bytes(pdf.first)))
        assertEquals("application/pdf", original.mediaType)
        assertEquals("\"${pdf.second}\"", original.etag)
        val jpeg = api.get(pending)
        assertTrue(api.getOriginalContent(pending, jpeg.originals.single().sourceFileId).bytes.contentEquals(bytes("/report.jpg")))
        step("跨家庭与别人的原件")
        // 非本家庭（and-member 不是 E 的成员）与不存在的家庭：404 不区分不存在与无资格
        assertTrue(capture { api(f, "and-member", "E").search(null, SearchQuery(q = "标本编号")) } is ApiError.NotFound)
        assertTrue(capture { api(f, "and-member", "E").getOriginalContent(glucose, done.originals.single().sourceFileId) } is ApiError.NotFound)
        assertTrue(capture { api(f, "and-revoked", "P").search(null, SearchQuery(q = "标本编号")) } is ApiError.Unauthenticated)
        // 别人的原件引用（sourceFileId 不属于该资料）→ 404
        assertTrue("别人的原件引用应 404", capture { api.getOriginalContent(glucose, jpeg.originals.single().sourceFileId) } is ApiError.NotFound)
    }

    @Test
    fun indicators_resultsAndPerAccountFollows() = runBlocking {
        val f = fixtures()
        val inP = f.fixture("patients", "inP2")
        val member = api(f, "and-member", "P")
        val admin = api(f, "and-admin", "P")

        // 没有已确认结果：分组列表为空，也没有任何关注
        assertTrue("没有已确认结果时分组列表为空", member.listIndicators(inP).items.isEmpty())
        assertTrue("没有已确认结果时没有关注", member.listFollows(inP).isEmpty())

        val platelets = upload(member, inP, webp.first, "血小板复查.webp", "image/webp")
        recognizeAndConfirm(member, platelets, observedOn = mapOf("肌酐" to PartialDate("month", "2025-10")))
        val glucose = upload(member, inP, pdf.first, "检验单2页.pdf", "application/pdf")
        recognizeAndConfirm(member, glucose, observedOn = mapOf("空腹血糖" to PartialDate("day", "2026-01-15")))
        step("折叠重复")
        // 再归档一份相同内容并同样确认观察值：确认重复后折叠为副本，其观察值不再计入指标，默认列表与搜索也不列出它
        val copy = upload(member, inP, webp.first, "血小板复查 副本.webp", "image/webp")
        val copyDoc = recognizeAndConfirm(member, copy)
        foldDuplicate(f, platelets, member.get(platelets).version, copy, copyDoc.version)
        val folded = member.get(copy)
        assertNotNull(folded.duplicateLink)
        assertEquals(setOf(platelets, glucose), member.search(inP, SearchQuery(q = "标本编号")).items.map { it.id }.toSet())
        assertEquals(3, member.search(inP, SearchQuery(q = "标本编号", includeDuplicates = true)).items.size)

        step("分组列表")
        // 分组：按项目名 + 单位；血小板计数与白细胞计数同单位不同名
        val groups = member.listIndicators(inP).items.associateBy { it.name to it.unit }
        assertEquals(setOf("血小板计数" to "10^9/L", "肌酐" to "μmol/L", "空腹血糖" to "mmol/L", "白细胞计数" to "10^9/L"), groups.keys)
        assertEquals(1, groups.getValue("血小板计数" to "10^9/L").resultCount)
        assertEquals("280", groups.getValue("血小板计数" to "10^9/L").latest?.value)
        assertEquals(platelets, groups.getValue("血小板计数" to "10^9/L").latest?.document?.documentId)
        assertEquals("2026-01-15", groups.getValue("空腹血糖" to "mmol/L").latest?.observedOn?.value)
        assertTrue("尚无任何关注", groups.values.none { it.followedByCaller || it.followId != null })

        step("分组结果")
        // 分组结果：日精度的可画点且来源唯一可定位；月/年精度的不可比、保留原文
        val hgb = member.indicatorResults(inP, "空腹血糖", "mmol/L")
        assertEquals("空腹血糖", hgb.name)
        assertFalse(hgb.truncated)
        val result = hgb.results.single()
        assertEquals("3.71", result.value)
        assertEquals("3.71", result.numericValue)
        assertTrue("日精度结果可画点", result.plottable)
        assertEquals(PartialDate("day", "2026-01-15"), result.observedOn)
        assertEquals("3.9-6.1", result.referenceRange)
        assertEquals("low", result.flag)
        assertEquals(1, result.source?.page)
        assertFalse(hgb.followedByCaller)
        val creatinine = member.indicatorResults(inP, "肌酐", "μmol/L").results.single()
        assertFalse(creatinine.plottable)
        assertEquals(PartialDate("month", "2025-10"), creatinine.observedOn)
        val wbc = member.indicatorResults(inP, "白细胞计数", "10^9/L").results.single()
        assertFalse(wbc.plottable)
        assertEquals(PartialDate("year", "2026"), wbc.observedOn)
        assertEquals("4.37", wbc.value)
        // 不带 unit 查询只对应无单位分组；分组不存在 → 404
        assertTrue(capture { member.indicatorResults(inP, "肌酐", null) } is ApiError.NotFound)
        assertTrue(capture { member.indicatorResults(inP, "血糖", "mmol/L") } is ApiError.NotFound)

        step("关注")
        // 关注：按账号。同键重放同一项；再关注同一分组 → 409；分组不存在（单位不符）→ 422；每人上限由服务端判定
        val key = IdempotencyKeys.new("followIndicator")
        val follow = member.followIndicator(inP, "空腹血糖", "mmol/L", key)
        assertEquals(inP, follow.patientId)
        assertEquals("空腹血糖", follow.name)
        assertEquals("mmol/L", follow.unit)
        assertEquals(follow.id, member.followIndicator(inP, "空腹血糖", "mmol/L", key).id)
        assertTrue(capture { member.followIndicator(inP, "空腹血糖", "mmol/L", IdempotencyKeys.new("followIndicator")) } is ApiError.StateConflict)
        val wrongUnit = capture { member.followIndicator(inP, "空腹血糖", "mg/L", IdempotencyKeys.new("followIndicator")) } as ApiError.Invalid
        assertTrue(wrongUnit.violations.any { it.field == "unit" && it.reason == "invalid" })
        val unknownName = capture { member.followIndicator(inP, "血糖", "mmol/L", IdempotencyKeys.new("followIndicator")) } as ApiError.Invalid
        assertTrue(unknownName.violations.any { it.field == "name" && it.reason == "invalid" })
        // 单位不是已有分组的单位 → unit 违规；项目名不存在 → name 违规（契约：name+unit 必须是已有分组，否则 422）
        val wrongGroupUnit = capture { admin.followIndicator(inP, "肌酐", null, IdempotencyKeys.new("followIndicator")) } as ApiError.Invalid
        assertTrue("肌酐没有无单位分组，应报 unit 违规", wrongGroupUnit.violations.any { it.field == "unit" && it.reason == "invalid" })
        step("本人看到已关注")
        // 本人看到已关注，分组结果同步；另一账号看不到，也取消不了
        val seen = member.listIndicators(inP).items.single { it.name == "空腹血糖" }
        assertTrue("本人看到已关注", seen.followedByCaller)
        assertEquals(follow.id, seen.followId)
        assertEquals(follow.id, member.indicatorResults(inP, "空腹血糖", "mmol/L").followId)
        assertFalse(admin.listIndicators(inP).items.single { it.name == "空腹血糖" }.followedByCaller)
        assertEquals(listOf(follow.id), member.listFollows(inP).map { it.id })
        assertTrue("另一账号看不到关注", admin.listFollows(inP).isEmpty())
        assertTrue("另一账号取消不了别人的关注", capture { admin.unfollowIndicator(inP, follow.id) } is ApiError.NotFound)
        step("另一账号关注")
        // 另一账号也能关注同一分组：各自一条关注记录，互不可见；同单位的两个分组分别关注
        val byAdmin = admin.followIndicator(inP, "空腹血糖", "mmol/L", IdempotencyKeys.new("followIndicator"))
        assertNotEquals(follow.id, byAdmin.id)
        val wbcByAdmin = admin.followIndicator(inP, "白细胞计数", "10^9/L", IdempotencyKeys.new("followIndicator"))
        assertEquals("白细胞计数", wbcByAdmin.name)
        assertTrue(admin.listIndicators(inP).items.single { it.name == "白细胞计数" }.followedByCaller)
        assertEquals(setOf(byAdmin.id, wbcByAdmin.id), admin.listFollows(inP).map { it.id }.toSet())
        assertEquals(listOf(follow.id), member.listFollows(inP).map { it.id })
        step("取消")
        // 取消：返回剩余列表；重复取消 → 404；取消后分组仍在，只是不再已关注
        val remaining = member.unfollowIndicator(inP, follow.id)
        assertTrue("取消后没有剩余关注", remaining.isEmpty())
        assertTrue("取消后没有关注", member.listFollows(inP).isEmpty())
        assertFalse(member.indicatorResults(inP, "空腹血糖", "mmol/L").followedByCaller)
        assertTrue("重复取消应 404", capture { member.unfollowIndicator(inP, follow.id) } is ApiError.NotFound)
        assertEquals(listOf(wbcByAdmin.id), admin.unfollowIndicator(inP, byAdmin.id).map { it.id })
        assertEquals(listOf(wbcByAdmin.id), admin.listFollows(inP).map { it.id })
        assertEquals(4, admin.listIndicators(inP).items.size)
    }
}
