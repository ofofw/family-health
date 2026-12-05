package app.familyhealth.api

import app.familyhealth.core.ApiError
import app.familyhealth.core.ConfirmationItem
import app.familyhealth.core.DocumentApi
import app.familyhealth.core.FieldAction
import app.familyhealth.core.PartialDate
import app.familyhealth.core.ReviewField
import app.familyhealth.core.Session
import kotlinx.coroutines.runBlocking
import okhttp3.OkHttpClient
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test
import java.util.concurrent.TimeUnit

/** SLC-002 核对接口（DocumentApi 的 get / patch / confirm / dismiss / requestRecognition / listNeedsReview）的请求形态与响应复核。 */
class ReviewApiTest {
    private lateinit var server: MockWebServer
    private lateinit var api: DocumentApi
    private val familyId = "3f2a9c1e-7b4d-4e8a-9c2b-5d6e7f8a9b0c"
    private val documentId = "0d71bef4-28a8-4e26-959d-ef20b0c62192"
    private val patientId = "9b8c7d6e-5f4a-4b3c-8d2e-1f0a9b8c7d6e"
    private val observationId = "7c1d2e3f-4a5b-4c6d-8e7f-8a9b0c1d2e3f"
    private val accountId = "78c4b180-3d77-4287-b2c8-18c065736149"

    @Before
    fun setUp() {
        server = MockWebServer()
        server.start()
        val client = OkHttpClient.Builder().connectTimeout(2, TimeUnit.SECONDS).readTimeout(2, TimeUnit.SECONDS).build()
        api = DocumentApi(client, Session(Session.parseBaseUrl(server.url("/").toString())!!, "ok.and-member"), familyId)
    }

    @After
    fun tearDown() {
        server.shutdown()
    }

    private fun enqueue(status: Int, body: String, vararg headers: Pair<String, String>) {
        val response = MockResponse().setResponseCode(status).setBody(body).addHeader("Content-Type", "application/json")
        headers.forEach { (k, v) -> response.addHeader(k, v) }
        server.enqueue(response)
    }

    private inline fun capture(block: () -> Unit): ApiError = try {
        block()
        fail("应抛出 ApiError")
        throw AssertionError()
    } catch (e: ApiError) {
        e
    }

    /** 一份待核对资料：日期/类型有候选，机构无候选，两条观察值 pending。 */
    private fun documentJson(version: Int, typeStatus: String = "pending", observationStatus: String = "pending", needsReview: Boolean = true) = """{
        "id":"$documentId","familyId":"$familyId","patientId":"$patientId","date":null,"documentType":null,"title":"超声.webp","status":"active",
        "needsReview":$needsReview,"recognitionStatus":"complete","duplicateOf":null,"duplicates":[],"version":$version,
        "createdAt":"2026-12-05T01:00:00Z","deletedAt":null,"purgeAt":null,
        "fields":{
            "patient":{"status":"confirmed","value":"$patientId","candidate":null,"confirmedBy":"$accountId","confirmedAt":"2026-12-05T01:00:00Z"},
            "date":{"status":"pending","value":null,"candidate":{"value":{"precision":"day","value":"2025-10-24"},"confidence":0.94,"page":1},"confirmedBy":null,"confirmedAt":null},
            "documentType":{"status":"$typeStatus","value":${if (typeStatus == "confirmed") "\"imaging_report\"" else "null"},"candidate":${if (typeStatus == "pending") """{"value":"imaging_report","confidence":0.6,"page":1}""" else "null"},"confirmedBy":null,"confirmedAt":null},
            "institution":{"status":"pending","value":null,"candidate":null,"confirmedBy":null,"confirmedAt":null}
        },
        "originals":[{"sourceFileId":"11111111-1111-4111-8111-111111111111","fileName":"超声.webp","mediaType":"image/webp","size":1600,
            "sha256":"18f561affd8921c5f093e3a2d1496184d892d1d0ef5a82b64c5133dff727cf94","pageCount":1,"pageFrom":1,"pageTo":1}],
        "observations":[${observationJson(status = observationStatus)}],
        "recognition":{"status":"complete","task":{"id":"22222222-2222-4222-8222-222222222222","documentId":"$documentId","documentVersion":1,"status":"complete",
            "failureReason":null,"requestedBy":"$accountId","requestedAt":"2026-12-05T01:00:00Z","startedAt":"2026-12-05T01:00:01Z","completedAt":"2026-12-05T01:00:02Z"}},
        "duplicateLink":null
    }"""

    private fun observationJson(id: String = observationId, status: String = "pending", version: Int = 1, value: String = "280") = """{
        "id":"$id","documentId":"$documentId","familyId":"$familyId","name":"血小板计数","value":"$value","unit":"10^9/L","referenceRange":"125-350","flag":"normal",
        "observedOn":{"precision":"day","value":"2025-10-24"},"page":1,"status":"$status","confidence":0.9,
        "confirmedBy":${if (status == "confirmed") "\"$accountId\"" else "null"},"confirmedAt":${if (status == "confirmed") "\"2026-12-05T02:00:00Z\"" else "null"},"version":$version
    }"""

    @Test
    fun get_requests_document_without_idempotency_key_and_decodes_candidates() = runBlocking {
        enqueue(200, documentJson(version = 1))
        val doc = api.get(documentId)
        val recorded = server.takeRequest()
        assertEquals("GET", recorded.method)
        assertEquals("/families/$familyId/documents/$documentId", recorded.path)
        assertEquals("Bearer ok.and-member", recorded.getHeader("Authorization"))
        assertNull("读取不占幂等键", recorded.getHeader("Idempotency-Key"))
        assertEquals("超声.webp", doc.title)
        assertTrue(doc.needsReview)
        assertEquals(PartialDate("day", "2025-10-24"), doc.fields.date.candidate?.value)
        assertEquals("imaging_report", doc.fields.documentType.candidate?.value)
        assertNull(doc.fields.institution.candidate)
        assertEquals("pending", doc.observations.single().status)
        assertEquals("complete", doc.recognition.task?.status)
    }

    @Test
    fun patch_sends_expectedVersion_and_one_action_per_field_without_idempotency_key() = runBlocking {
        enqueue(200, documentJson(version = 3, typeStatus = "confirmed"))
        val doc = api.patch(documentId, 2, ReviewField.DATE to FieldAction.ACCEPT, ReviewField.PATIENT to FieldAction.set(patientId), title = "超声")
        val recorded = server.takeRequest()
        assertEquals("PATCH", recorded.method)
        assertEquals("/families/$familyId/documents/$documentId", recorded.path)
        assertNull("updateDocument 以 expectedVersion 保证并发，不占幂等键", recorded.getHeader("Idempotency-Key"))
        assertEquals("""{"expectedVersion":2,"title":"超声","date":{"action":"accept"},"patient":{"action":"set","value":"$patientId"}}""", recorded.body.readUtf8())
        assertEquals(3, doc.version)
    }

    @Test
    fun patch_with_partial_date_and_institution_set_encodes_contract_shapes() = runBlocking {
        enqueue(200, documentJson(version = 2))
        api.patch(documentId, 1, ReviewField.DATE to FieldAction.set(PartialDate("month", "2025-10")), ReviewField.INSTITUTION to FieldAction.DISMISS, ReviewField.PATIENT to FieldAction.CLEAR)
        assertEquals("""{"expectedVersion":1,"date":{"action":"set","value":{"precision":"month","value":"2025-10"}},"institution":{"action":"dismiss"},"patient":{"action":"clear"}}""", server.takeRequest().body.readUtf8())
    }

    @Test
    fun patch_requires_the_version_to_advance_exactly_one() = runBlocking {
        enqueue(200, documentJson(version = 2))
        assertTrue(capture { api.patch(documentId, 2, ReviewField.DATE to FieldAction.ACCEPT) } is ApiError.BadResponse)
        server.takeRequest()
        enqueue(200, documentJson(version = 4))
        assertTrue(capture { api.patch(documentId, 2, ReviewField.DATE to FieldAction.ACCEPT) } is ApiError.BadResponse)
        assertNotNull(server.takeRequest())
    }

    @Test
    fun confirm_posts_items_with_idempotency_key_and_returns_each_requested_observation() = runBlocking {
        val other = "8d2e3f4a-5b6c-4d7e-9f8a-9b0c1d2e3f4a1"
        enqueue(200, """{"items":[${observationJson(status = "confirmed", version = 2, value = "281")},${observationJson(id = other, status = "confirmed", version = 4)}]}""")
        val items = listOf(
            ConfirmationItem(observationId, 1, value = "281", clearUnit = true, observedOn = PartialDate("month", "2025-10")),
            ConfirmationItem(other, 3),
        )
        val confirmed = api.confirm(documentId, items, "confirmObservations:k1")
        val recorded = server.takeRequest()
        assertEquals("POST", recorded.method)
        assertEquals("/families/$familyId/documents/$documentId/observations/confirmations", recorded.path)
        assertEquals("confirmObservations:k1", recorded.getHeader("Idempotency-Key"))
        assertEquals(
            """{"items":[{"observationId":"$observationId","expectedVersion":1,"value":"281","unit":null,"observedOn":{"precision":"month","value":"2025-10"}},{"observationId":"$other","expectedVersion":3}]}""",
            recorded.body.readUtf8(),
        )
        assertEquals(listOf(observationId, other), confirmed.map { it.id })
        assertEquals("281", confirmed[0].value)
    }

    @Test
    fun confirm_rejects_a_response_that_does_not_match_the_request_item_by_item() = runBlocking {
        // 服务端若原样返回 pending（或别人的观察值），客户端不能当成已确认
        enqueue(200, """{"items":[${observationJson(status = "pending", version = 1)}]}""")
        assertTrue(capture { api.confirm(documentId, listOf(ConfirmationItem(observationId, 1)), "confirmObservations:k1") } is ApiError.BadResponse)
        server.takeRequest()
        enqueue(200, """{"items":[]}""")
        assertTrue(capture { api.confirm(documentId, listOf(ConfirmationItem(observationId, 1)), "confirmObservations:k1") } is ApiError.BadResponse)
        assertNotNull(server.takeRequest())
    }

    @Test
    fun dismiss_posts_expectedVersion_to_the_dismissals_subresource() = runBlocking {
        enqueue(200, observationJson(status = "dismissed", version = 2))
        val dismissed = api.dismiss(observationId, 1, "dismissObservation:k1")
        val recorded = server.takeRequest()
        assertEquals("POST", recorded.method)
        assertEquals("/families/$familyId/observations/$observationId/dismissals", recorded.path)
        assertEquals("dismissObservation:k1", recorded.getHeader("Idempotency-Key"))
        assertEquals("""{"expectedVersion":1}""", recorded.body.readUtf8())
        assertEquals("dismissed", dismissed.status)
        assertEquals(2, dismissed.version)
        enqueue(200, observationJson(status = "dismissed", version = 5))
        assertTrue(capture { api.dismiss(observationId, 1, "dismissObservation:k1") } is ApiError.BadResponse)
        assertNotNull(server.takeRequest())
    }

    @Test
    fun requestRecognition_posts_an_empty_json_object_with_idempotency_key() = runBlocking {
        enqueue(201, """{"id":"22222222-2222-4222-8222-222222222222","documentId":"$documentId","documentVersion":1,"status":"queued","failureReason":null,
            "requestedBy":"$accountId","requestedAt":"2026-12-05T01:00:00Z","startedAt":null,"completedAt":null}""", "Idempotency-Replayed" to "false")
        val task = api.requestRecognition(documentId, "requestRecognition:k1")
        val recorded = server.takeRequest()
        assertEquals("POST", recorded.method)
        assertEquals("/families/$familyId/documents/$documentId/recognition-requests", recorded.path)
        assertEquals("requestRecognition:k1", recorded.getHeader("Idempotency-Key"))
        assertEquals("{}", recorded.body.readUtf8())
        assertEquals("queued", task.status)
    }

    @Test
    fun conflicts_are_classified_by_code_and_carry_the_conflict_detail() = runBlocking {
        val conflict = """"conflict":{"resource":"observation","id":"$observationId","expectedVersion":1,"currentVersion":2}"""
        enqueue(409, """{"code":"VERSION_CONFLICT","message":"版本冲突","requestId":"r-vc",$conflict}""")
        val vc = capture { api.dismiss(observationId, 1, "dismissObservation:k1") }
        assertTrue("实际 $vc", vc is ApiError.VersionConflict)
        vc as ApiError.VersionConflict
        assertEquals("observation", vc.resource)
        assertEquals(observationId, vc.id)
        assertEquals(1, vc.expectedVersion)
        assertEquals(2, vc.currentVersion)
        assertEquals("r-vc", vc.requestId)
        assertFalse("冲突即未写入，重试不是安全的重放", vc.outcomeUnknown)
        server.takeRequest()

        enqueue(409, """{"code":"STATE_CONFLICT","message":"已有进行中的识别任务","requestId":"r-sc"}""")
        val sc = capture { api.requestRecognition(documentId, "requestRecognition:k1") }
        assertTrue(sc is ApiError.StateConflict)
        assertEquals("r-sc", sc.requestId)
        server.takeRequest()

        // 契约要求 VERSION_CONFLICT 必带 conflict：缺失按契约被破坏处理，不猜版本
        enqueue(409, """{"code":"VERSION_CONFLICT","message":"版本冲突","requestId":"r-none"}""")
        assertTrue(capture { api.patch(documentId, 1, ReviewField.DATE to FieldAction.ACCEPT) } is ApiError.Unexpected)
        server.takeRequest()

        enqueue(409, """{"code":"IDEMPOTENCY_CONFLICT","message":"键已绑定其他内容","requestId":"r-idc"}""")
        assertTrue(capture { api.confirm(documentId, listOf(ConfirmationItem(observationId, 1)), "confirmObservations:k1") } is ApiError.IdempotencyConflict)
        assertNotNull(server.takeRequest())
    }

    @Test
    fun listNeedsReview_sends_the_review_filters_and_rejects_items_outside_them() = runBlocking {
        fun item(needsReview: Boolean, status: String = "active") =
            """{"id":"$documentId","familyId":"$familyId","patientId":null,"date":null,"documentType":null,"title":"超声.webp","status":"$status",
                "needsReview":$needsReview,"recognitionStatus":"complete","duplicateOf":null,"duplicates":[],"version":1,"createdAt":"2026-12-05T01:00:00Z","deletedAt":null,"purgeAt":null}"""
        enqueue(200, """{"items":[${item(true)}],"nextCursor":"c2"}""")
        val page = api.listNeedsReview(null)
        val recorded = server.takeRequest()
        assertEquals("GET", recorded.method)
        assertEquals("/families/$familyId/documents?status=active&needsReview=true&includeDuplicates=false", recorded.path)
        assertEquals("超声.webp", page.items.single().title)
        assertTrue(page.items.single().needsReview)
        assertEquals("c2", page.nextCursor)

        enqueue(200, """{"items":[${item(false)}],"nextCursor":null}""")
        assertTrue(capture { api.listNeedsReview("c2") } is ApiError.BadResponse)
        val more = server.takeRequest()
        assertEquals("/families/$familyId/documents?status=active&needsReview=true&includeDuplicates=false&cursor=c2", more.path)
        assertNull(more.getHeader("Idempotency-Key"))
    }
}
