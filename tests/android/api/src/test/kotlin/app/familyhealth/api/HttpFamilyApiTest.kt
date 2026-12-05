package app.familyhealth.api

import app.familyhealth.core.ApiError
import app.familyhealth.core.FamilyCreateRequest
import app.familyhealth.core.HttpFamilyApi
import app.familyhealth.core.PatientCreateRequest
import app.familyhealth.core.Session
import app.familyhealth.core.Violation
import kotlinx.coroutines.runBlocking
import okhttp3.OkHttpClient
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test
import java.util.concurrent.TimeUnit

/** 用 MockWebServer 逐字检查请求形态与响应映射：请求体只含契约字段、必备头齐全、错误按状态码分类。 */
class HttpFamilyApiTest {
    private lateinit var server: MockWebServer
    private lateinit var api: HttpFamilyApi
    private val familyId = "3f2a9c1e-7b4d-4e8a-9c2b-5d6e7f8a9b0c"
    private val patientId = "9b8c7d6e-5f4a-4b3c-8d2e-1f0a9b8c7d6e"

    @Before
    fun setUp() {
        server = MockWebServer()
        server.start()
        val client = OkHttpClient.Builder().connectTimeout(2, TimeUnit.SECONDS).readTimeout(2, TimeUnit.SECONDS).build()
        api = HttpFamilyApi(client, Session(Session.parseBaseUrl(server.url("/").toString())!!, "ok.and-member"))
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

    @Test
    fun createPatient_sends_exactly_the_contract_fields_and_required_headers() = runBlocking {
        enqueue(201, """{"id":"$patientId","familyId":"$familyId","displayName":"小宝","birthDate":null,"version":1,"createdAt":"2026-12-02T01:00:00Z"}""", "Cache-Control" to "no-store", "Idempotency-Replayed" to "false", "X-Request-Id" to "req-1")

        val patient = api.createPatient(familyId, PatientCreateRequest("小宝", null), "createPatient:abc")

        val recorded = server.takeRequest()
        assertEquals("POST", recorded.method)
        assertEquals("/families/$familyId/patients", recorded.path)
        assertEquals("Bearer ok.and-member", recorded.getHeader("Authorization"))
        assertEquals("createPatient:abc", recorded.getHeader("Idempotency-Key"))
        assertEquals("application/json", recorded.getHeader("Accept"))
        assertTrue(recorded.getHeader("Content-Type")!!.startsWith("application/json"))
        assertEquals("""{"displayName":"小宝"}""", recorded.body.readUtf8())
        assertEquals(patientId, patient.id)
        assertEquals(familyId, patient.familyId)
        assertNull(patient.birthDate)
        assertEquals(1, patient.version)
    }

    @Test
    fun createPatient_includes_birthDate_only_when_present() = runBlocking {
        enqueue(201, """{"id":"$patientId","familyId":"$familyId","displayName":"奶奶","birthDate":"1955-03-08","version":1,"createdAt":"2026-12-02T01:00:00Z"}""")
        api.createPatient(familyId, PatientCreateRequest("奶奶", "1955-03-08"), "createPatient:abc")
        assertEquals("""{"displayName":"奶奶","birthDate":"1955-03-08"}""", server.takeRequest().body.readUtf8())
    }

    @Test
    fun createFamily_posts_to_families_with_idempotency_key() = runBlocking {
        enqueue(201, """{"family":{"id":"$familyId","displayName":"我的家庭","version":1},"currentMembership":{"familyId":"$familyId","accountId":"a1","role":"admin","status":"active","version":1}}""")
        val created = api.createFamily(FamilyCreateRequest("我的家庭"), "createFamily:k1")
        assertEquals("""{"displayName":"我的家庭"}""", server.takeRequest().body.readUtf8())
        assertEquals("我的家庭", created.family.displayName)
        assertEquals("admin", created.currentMembership.role)
    }

    @Test
    fun listPatients_uses_page_size_and_url_encoded_cursor() = runBlocking {
        enqueue(200, """{"items":[],"nextCursor":null}""")
        api.listPatients(familyId, cursor = "a b/+=", pageSize = 20)
        val recorded = server.takeRequest()
        assertEquals("GET", recorded.method)
        assertEquals("/families/$familyId/patients?pageSize=20&cursor=a%20b%2F%2B%3D", recorded.path)
        assertEquals("Bearer ok.and-member", recorded.getHeader("Authorization"))
        assertNull(recorded.getHeader("Idempotency-Key"))
    }

    @Test
    fun listPatients_without_cursor_omits_parameter_and_ignores_unknown_fields() = runBlocking {
        enqueue(200, """{"items":[{"id":"$patientId","familyId":"$familyId","displayName":"小宝","birthDate":null,"version":1,"createdAt":"2026-12-02T01:00:00Z","futureField":"x"}],"nextCursor":"c2"}""")
        val page = api.listPatients(familyId)
        assertEquals("/families/$familyId/patients?pageSize=20", server.takeRequest().path)
        assertEquals(1, page.items.size)
        assertEquals("c2", page.nextCursor)
    }

    @Test
    fun getPatient_builds_path_from_ids() = runBlocking {
        enqueue(200, """{"id":"$patientId","familyId":"$familyId","displayName":"小宝","birthDate":null,"version":1,"createdAt":"2026-12-02T01:00:00Z"}""")
        api.getPatient(familyId, patientId)
        assertEquals("/families/$familyId/patients/$patientId", server.takeRequest().path)
    }

    @Test
    fun invalid_ids_are_rejected_before_any_request() = runBlocking {
        val errors = listOf(
            capture { api.getPatient("not-a-uuid", patientId) },
            capture { api.listPatients("../../etc") },
            capture { api.getPatient(familyId, "'; drop table patients;--") },
            capture { api.createPatient("", PatientCreateRequest("x", null), "createPatient:abc") },
        )
        assertEquals(0, server.requestCount)
        errors.forEach {
            assertTrue("应为 Invalid，实际 ${it?.javaClass?.simpleName}", it is ApiError.Invalid)
            assertNull("本地拒绝没有服务端 requestId", (it as ApiError).requestId)
        }
    }

    @Test
    fun errors_are_classified_by_status_and_carry_request_id_and_violations() = runBlocking {
        val cases = listOf(
            Triple(401, """{"code":"UNAUTHENTICATED","message":"需要登录","requestId":"r401"}""", { e: ApiError -> e is ApiError.Unauthenticated && e.requestId == "r401" }),
            Triple(404, """{"code":"NOT_FOUND","message":"资源不存在或无权访问","requestId":"r404"}""", { e: ApiError -> e is ApiError.NotFound && e.requestId == "r404" }),
            Triple(422, """{"code":"VALIDATION_FAILED","message":"字段错误","requestId":"r422","violations":[{"field":"displayName","reason":"required"}]}""", { e: ApiError -> e is ApiError.Invalid && e.violations == listOf(Violation("displayName", "required")) && e.requestId == "r422" }),
            Triple(400, """{"code":"BAD_REQUEST","message":"JSON 语法错误","requestId":"r400"}""", { e: ApiError -> e is ApiError.MalformedRequest }),
            Triple(409, """{"code":"IDEMPOTENCY_CONFLICT","message":"键已绑定其他内容","requestId":"r409a"}""", { e: ApiError -> e is ApiError.IdempotencyConflict }),
            Triple(409, """{"code":"IDEMPOTENCY_IN_PROGRESS","message":"处理中","requestId":"r409b"}""", { e: ApiError -> e is ApiError.InProgress && (e as ApiError.InProgress).retryAfterSeconds == 2L }),
            Triple(409, """{"code":"VERSION_CONFLICT","message":"版本冲突","requestId":"r409c","conflict":{"resource":"document","id":"0d71bef4-28a8-4e26-959d-ef20b0c62192","expectedVersion":1,"currentVersion":2}}""",
                { e: ApiError -> e is ApiError.VersionConflict && (e as ApiError.VersionConflict).currentVersion == 2 && e.resource == "document" }),
            Triple(409, """{"code":"STATE_CONFLICT","message":"状态冲突","requestId":"r409d"}""", { e: ApiError -> e is ApiError.StateConflict && e.requestId == "r409d" }),
            Triple(503, """{"code":"SERVICE_UNAVAILABLE","message":"暂不可用","requestId":"r503"}""", { e: ApiError -> e is ApiError.Unavailable && e.outcomeUnknown }),
            Triple(500, """{"code":"INTERNAL","message":"内部错误","requestId":"r500"}""", { e: ApiError -> e is ApiError.Unexpected && (e as ApiError.Unexpected).status == 500 }),
            Triple(418, """{"code":"TEAPOT","message":"","requestId":"r418"}""", { e: ApiError -> e is ApiError.Unexpected && (e as ApiError.Unexpected).status == 418 }),
        )
        for ((status, body, check) in cases) {
            val headers = if (status == 409 && body.contains("IN_PROGRESS")) arrayOf("Retry-After" to "2") else emptyArray()
            enqueue(status, body, *headers)
            val error = try {
                api.getPatient(familyId, patientId)
                fail("应抛出 ApiError: $status")
                throw AssertionError()
            } catch (e: ApiError) {
                e
            }
            assertTrue("状态 $status 映射为 ${error::class.simpleName}", check(error))
            assertTrue("状态 $status 不属于结果未定", !error.outcomeUnknown || status == 409 || status == 503)
            server.takeRequest()
        }
    }

    @Test
    fun request_id_falls_back_to_header_when_error_body_is_not_json() = runBlocking {
        enqueue(401, "<html>proxy says no</html>", "X-Request-Id" to "hdr-1")
        val error = capture { api.getPatient(familyId, patientId) }
        assertTrue(error is ApiError.Unauthenticated)
        assertEquals("hdr-1", (error as ApiError).requestId)
    }

    @Test
    fun unexpected_2xx_body_is_a_bad_response_not_a_silent_empty_result() = runBlocking {
        enqueue(200, "not json")
        assertTrue(capture { api.listPatients(familyId) } is ApiError.BadResponse)
        enqueue(200, """{"unexpected":true}""")
        assertTrue(capture { api.listPatients(familyId) } is ApiError.BadResponse)
        enqueue(204, "")
        assertTrue(capture { api.listPatients(familyId) } is ApiError.BadResponse)
    }

    @Test
    fun network_failure_is_reported_as_network_and_outcome_unknown() = runBlocking {
        // 无人监听的端口：连接被拒绝，请求可能根本没到服务端
        val dead = HttpFamilyApi(OkHttpClient(), Session(Session.parseBaseUrl("http://127.0.0.1:1")!!, "ok.and-member"))
        val error = capture { dead.getPatient(familyId, patientId) }
        assertTrue("应为 Network，实际 $error", error is ApiError.Network)
        assertTrue((error as ApiError).outcomeUnknown)
        assertNull(error.requestId)
    }

    private suspend fun <T> capture(block: suspend () -> T): Throwable? = try {
        block()
        null
    } catch (e: Throwable) {
        e
    }
}
