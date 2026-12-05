package app.familyhealth.api

import app.familyhealth.core.ApiError
import app.familyhealth.core.ConfirmationItem
import app.familyhealth.core.DocumentApi
import app.familyhealth.core.FieldAction
import app.familyhealth.core.IdempotencyKeys
import app.familyhealth.core.PartialDate
import app.familyhealth.core.ReviewDocument
import app.familyhealth.core.ReviewField
import app.familyhealth.core.Session
import java.io.File
import java.util.UUID
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.OkHttpClient
import org.junit.Assert.*
import org.junit.Test

/**
 * SLC-002 核对链路对接真实 services/api（替身识别器 DeterministicStandIn，按 sha256 给出固定候选）：
 * 归档 → 识别只产候选 → 逐字段采纳/驳回 → 观察值确认/更正/驳回 → 重新识别不覆盖人工结论；
 * 多人同时核对得到版本冲突且不写入；幂等键重放与冲突；越权 404 不泄露不写入。
 */
class ReviewIntegrationTest {
    private val client = OkHttpClient()

    private fun fixtures(): JsonObject = Json.parseToJsonElement(System.getProperty("fh.fixtures")!!).jsonObject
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

    /** 上传原件并完成归档；[patient] 为 null 表示待归档。 */
    private suspend fun upload(api: DocumentApi, patient: String?, resource: String, name: String, type: String, sha: String): String {
        val file = File.createTempFile("review", ".bin")
        try {
            file.writeBytes(javaClass.getResourceAsStream(resource)!!.use { it.readBytes() })
            return api.complete(api.create(patient, name, type, file, sha, UUID.randomUUID().toString()), type, file)
        } finally {
            file.delete()
        }
    }

    /** 识别在后台执行：轮询到任务结束（complete / partial / failed）再返回最新资料。 */
    private suspend fun awaitRecognition(api: DocumentApi, documentId: String): ReviewDocument {
        repeat(100) {
            val doc = api.get(documentId)
            // 资料行与任务行分两条语句读取（READ COMMITTED）：可能读到「任务已结束、资料仍显示识别中」的瞬间，两者都结束才算完
            val task = doc.recognition.task
            val running = setOf("queued", "processing")
            if (task != null && task.status !in running && doc.recognitionStatus !in running) return doc
            delay(100)
        }
        throw AssertionError("识别任务未在 10 秒内结束")
    }

    private val webp = "/report.webp" to "18f561affd8921c5f093e3a2d1496184d892d1d0ef5a82b64c5133dff727cf94"
    private val jpeg = "/report.jpg" to "499141b14881b3c0e369666fa11cfc38afb7c05d7ced6e1b25fb0c61b5f386ed"

    @Test
    fun reviewFlow_fieldChoicesObservationDecisionsAndRerun() = runBlocking {
        val f = fixtures()
        val inB = f.fixture("patients", "inB")
        val api = api(f, "and-outsider", "B")

        // 归档（归属预设）：识别之前字段已确认、无候选、无数值，不在待核对列表
        val documentId = upload(api, inB, webp.first, "超声.webp", "image/webp", webp.second)
        val archived = api.get(documentId)
        assertEquals(1, archived.version)
        assertFalse(archived.needsReview)
        assertEquals("never", archived.recognitionStatus)
        assertEquals(inB, archived.patientId)
        assertEquals("confirmed", archived.fields.patient.status)
        assertTrue(archived.observations.isEmpty())
        assertTrue(api.listNeedsReview(null).items.none { it.id == documentId })

        // 发起识别：同键重放同一任务；识别只产候选，资料版本不变，不替家人确认任何东西
        val key = IdempotencyKeys.new("requestRecognition")
        val task = api.requestRecognition(documentId, key)
        assertEquals(task.id, api.requestRecognition(documentId, key).id)
        val recognized = awaitRecognition(api, documentId)
        assertEquals("complete", recognized.recognitionStatus)
        assertEquals(1, recognized.version)
        assertTrue(recognized.needsReview)
        assertEquals(PartialDate("day", "2025-10-24"), recognized.fields.date.candidate?.value)
        assertEquals("imaging_report", recognized.fields.documentType.candidate?.value)
        assertEquals("妇幼保健院", recognized.fields.institution.candidate?.value)
        assertNull(recognized.fields.patient.candidate)
        // 同一页内的观察值服务端不保证顺序（按 id），按名字核对
        assertEquals(setOf("血小板计数", "肌酐"), recognized.observations.map { it.name }.toSet())
        assertTrue(recognized.observations.all { it.status == "pending" && it.confirmedBy == null })
        assertEquals(mapOf("血小板计数" to "280", "肌酐" to "107"), recognized.observations.associate { it.name to it.value })
        assertTrue(api.listNeedsReview(null).items.any { it.id == documentId })

        // 字段：采纳类型 → 版本 +1，记录操作人与时间，候选消失
        val accepted = api.patch(documentId, 1, ReviewField.TYPE to FieldAction.ACCEPT)
        assertEquals(2, accepted.version)
        assertEquals("confirmed", accepted.fields.documentType.status)
        assertEquals("imaging_report", accepted.fields.documentType.value)
        assertNotNull(accepted.fields.documentType.confirmedBy)
        assertNotNull(accepted.fields.documentType.confirmedAt)
        assertNull(accepted.fields.documentType.candidate)
        // 采纳已确认字段 / 无候选字段 → 422，且无写入
        (capture { api.patch(documentId, 2, ReviewField.TYPE to FieldAction.ACCEPT) } as ApiError.Invalid).let {
            assertTrue(it.violations.any { v -> v.field == "documentType" })
        }
        (capture { api.patch(documentId, 2, ReviewField.PATIENT to FieldAction.ACCEPT) } as ApiError.Invalid).let {
            assertTrue(it.violations.any { v -> v.field == "patient" })
        }
        assertEquals(2, api.get(documentId).version)
        // 驳回日期候选 → 这一项待办清掉；机构与数值仍待核对，资料仍在列表
        val dismissed = api.patch(documentId, 2, ReviewField.DATE to FieldAction.DISMISS)
        assertEquals(3, dismissed.version)
        assertEquals("dismissed", dismissed.fields.date.status)
        assertNull(dismissed.fields.date.value)
        assertTrue(dismissed.needsReview)

        // 观察值：更正后确认一条（置信度不变）、驳回另一条；资料版本不变；同键重放原响应
        val platelet = recognized.observations.first { it.name == "血小板计数" }
        val creatinine = recognized.observations.first { it.name == "肌酐" }
        val confirmKey = IdempotencyKeys.new("confirmObservations")
        val item = ConfirmationItem(platelet.id, 1, value = "281", observedOn = PartialDate("day", "2025-10-25"))
        val confirmed = api.confirm(documentId, listOf(item), confirmKey)
        assertEquals(platelet.id, confirmed.single().id)
        assertEquals("confirmed", confirmed.single().status)
        assertEquals("281", confirmed.single().value)
        assertEquals(2, confirmed.single().version)
        assertEquals(platelet.confidence, confirmed.single().confidence)
        assertEquals(2, api.confirm(documentId, listOf(item), confirmKey).single().version)
        val dismissedObservation = api.dismiss(creatinine.id, 1, IdempotencyKeys.new("dismissObservation"))
        assertEquals("dismissed", dismissedObservation.status)
        assertEquals(2, dismissedObservation.version)
        val after = api.get(documentId)
        assertEquals(3, after.version)
        assertEquals(listOf(platelet.id), after.observations.map { it.id })
        assertEquals("281", after.observations.single().value)
        assertEquals("confirmed", after.observations.single().status)
        assertEquals(PartialDate("day", "2025-10-25"), after.observations.single().observedOn)
        assertNotNull(after.observations.single().confirmedBy)
        // 采纳机构 → 没有待办了，离开待核对列表
        val done = api.patch(documentId, 3, ReviewField.INSTITUTION to FieldAction.ACCEPT)
        assertEquals(4, done.version)
        assertEquals("妇幼保健院", done.fields.institution.value)
        assertFalse(done.needsReview)
        assertTrue(api.listNeedsReview(null).items.none { it.id == documentId })

        // 重新识别（新键）：字段上已确认/已驳回的一字不变、驳回的候选不回来，版本不变。
        // 观察值按现行服务端契约（tests/integration/slc002-review.test.mjs 的 AC-110）：已确认/已驳回的行原样保留、已驳回的行不出现在结果集，
        // 识别结果里的数值全部作为新的待核对行再次提出（含此前已确认/已驳回的同名数值），于是资料重新进入待核对
        api.requestRecognition(documentId, IdempotencyKeys.new("requestRecognition"))
        val rerun = awaitRecognition(api, documentId)
        assertEquals(4, rerun.version)
        assertEquals("imaging_report", rerun.fields.documentType.value)
        assertEquals(done.fields.documentType.confirmedAt, rerun.fields.documentType.confirmedAt)
        assertEquals("dismissed", rerun.fields.date.status)
        assertNull(rerun.fields.date.candidate)
        assertEquals("妇幼保健院", rerun.fields.institution.value)
        val kept = rerun.observations.first { it.id == platelet.id }
        assertEquals("confirmed", kept.status)
        assertEquals("281", kept.value)
        assertEquals(2, kept.version)
        assertTrue(rerun.observations.none { it.id == creatinine.id })
        val proposed = rerun.observations.filter { it.status == "pending" }
        assertEquals(mapOf("血小板计数" to "280", "肌酐" to "107"), proposed.associate { it.name to it.value })
        assertTrue(proposed.all { it.version == 1 && it.confirmedBy == null })
        assertTrue(rerun.needsReview)
        // 再驳回已驳回的 → 409，等同不存在
        assertTrue(capture { api.dismiss(creatinine.id, 2, IdempotencyKeys.new("dismissObservation")) } is ApiError.StateConflict)
    }

    @Test
    fun concurrentEditors_versionConflictLeavesNothingWrittenThenSucceedsAfterRefresh() = runBlocking {
        val f = fixtures()
        val inB = f.fixture("patients", "inB")
        val first = api(f, "and-outsider", "B")
        val second = api(f, "and-both", "B")

        // 待归档资料（无归属预设）：JPEG 替身给出归属/日期/类型/机构四个候选、无数值
        val documentId = upload(first, null, jpeg.first, "报告.jpg", "image/jpeg", jpeg.second)
        first.requestRecognition(documentId, IdempotencyKeys.new("requestRecognition"))
        val ready = awaitRecognition(first, documentId)
        assertNull(ready.patientId)
        assertEquals("pending", ready.fields.patient.status)
        assertEquals(inB, ready.fields.patient.candidate?.value)
        assertTrue(ready.needsReview)

        // 甲先把归属定下来（版本 2）；乙仍拿版本 1 采纳类型 → 409 带当前版本，乙的写入没有发生
        val byFirst = first.patch(documentId, 1, ReviewField.PATIENT to FieldAction.ACCEPT)
        assertEquals(2, byFirst.version)
        assertEquals(inB, byFirst.patientId)
        val conflict = capture { second.patch(documentId, 1, ReviewField.TYPE to FieldAction.ACCEPT) } as ApiError.VersionConflict
        assertEquals("document", conflict.resource)
        assertEquals(documentId, conflict.id)
        assertEquals(1, conflict.expectedVersion)
        assertEquals(2, conflict.currentVersion)
        val fresh = second.get(documentId)
        assertEquals(2, fresh.version)
        assertEquals("pending", fresh.fields.documentType.status)

        // 乙刷新后用版本 2 提交 → 版本 3；归属仍记录甲的操作人
        val bySecond = second.patch(documentId, 2, ReviewField.TYPE to FieldAction.ACCEPT)
        assertEquals(3, bySecond.version)
        assertEquals(byFirst.fields.patient.confirmedBy, bySecond.fields.patient.confirmedBy)
        assertNotEquals(bySecond.fields.patient.confirmedBy, bySecond.fields.documentType.confirmedBy)

        // 整批确认中任一项版本过期 → 整批 409、不写（新资料取两条 pending 数值）
        val third = upload(second, inB, webp.first, "超声2.webp", "image/webp", webp.second)
        second.requestRecognition(third, IdempotencyKeys.new("requestRecognition"))
        val recognized = awaitRecognition(second, third)
        val a = recognized.observations.first { it.name == "血小板计数" }
        val b = recognized.observations.first { it.name == "肌酐" }
        assertEquals(2, first.confirm(third, listOf(ConfirmationItem(a.id, 1)), IdempotencyKeys.new("confirmObservations")).single().version)
        val stale = capture { second.confirm(third, listOf(ConfirmationItem(a.id, 1), ConfirmationItem(b.id, 1)), IdempotencyKeys.new("confirmObservations")) } as ApiError.VersionConflict
        assertEquals("observation", stale.resource)
        assertEquals(a.id, stale.id)
        assertEquals(1, stale.expectedVersion)
        assertEquals(2, stale.currentVersion)
        val mid = second.get(third)
        assertEquals(2, mid.observations.first { it.id == a.id }.version)
        assertEquals("pending", mid.observations.first { it.id == b.id }.status)
        // 重新读取后整批确认成功；同键重放原响应；同键不同载荷 → 409 IDEMPOTENCY_CONFLICT
        val batchKey = IdempotencyKeys.new("confirmObservations")
        val batch = listOf(ConfirmationItem(a.id, 2), ConfirmationItem(b.id, 1))
        assertEquals(listOf(3, 2), second.confirm(third, batch, batchKey).map { it.version })
        assertEquals(listOf(3, 2), second.confirm(third, batch, batchKey).map { it.version })
        assertTrue(capture { second.confirm(third, listOf(ConfirmationItem(a.id, 2)), batchKey) } is ApiError.IdempotencyConflict)
        // 已驳回的再驳回 → 409 STATE_CONFLICT
        assertEquals("dismissed", second.dismiss(b.id, 2, IdempotencyKeys.new("dismissObservation")).status)
        assertTrue(capture { second.dismiss(b.id, 3, IdempotencyKeys.new("dismissObservation")) } is ApiError.StateConflict)
        // 越权：非本家庭成员（家庭 C 无成员资格）或对象不在该家庭 → 404 不泄露，也不写入
        assertTrue(capture { api(f, "and-both", "C").get(third) } is ApiError.NotFound)
        assertTrue(capture { api(f, "and-both", "A").patch(third, 1, ReviewField.DATE to FieldAction.ACCEPT) } is ApiError.NotFound)
        val untouched = second.get(third)
        assertEquals(1, untouched.version)
        assertEquals("pending", untouched.fields.date.status)
    }
}
