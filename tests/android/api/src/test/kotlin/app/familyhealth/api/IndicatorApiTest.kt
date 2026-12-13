package app.familyhealth.api

import app.familyhealth.core.ApiError
import app.familyhealth.core.DocumentApi
import app.familyhealth.core.IdempotencyKeys
import app.familyhealth.core.Session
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

/** SLC-006 指标分组（listIndicators / getIndicatorResults）与关注（listFollows / followIndicator / unfollowIndicator）的请求形态与响应复核。 */
class IndicatorApiTest {
    private lateinit var server: MockWebServer
    private lateinit var api: DocumentApi
    private val familyId = "3f2a9c1e-7b4d-4e8a-9c2b-5d6e7f8a9b0c"
    private val patientId = "9b8c7d6e-5f4a-4b3c-8d2e-1f0a9b8c7d6e"
    private val documentId = "0d71bef4-28a8-4e26-959d-ef20b0c62192"
    private val followId = "22222222-2222-4222-8222-222222222222"
    private val sourceFileId = "11111111-1111-4111-8111-111111111111"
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

    private fun latest() = """{"value":"131","observedOn":{"precision":"day","value":"2025-10-24"},"document":{"documentId":"$documentId","title":"血常规.webp"}}"""
    private fun group(name: String, unit: String?, followed: Boolean = false, count: Int = 3) =
        """{"name":"$name","unit":${unit?.let { "\"$it\"" } ?: "null"},"resultCount":$count,"latest":${latest()},"followedByCaller":$followed,"followId":${if (followed) "\"$followId\"" else "null"}}"""

    private fun follow(id: String = followId, name: String = "血红蛋白", unit: String? = "g/L") =
        """{"id":"$id","familyId":"$familyId","patientId":"$patientId","name":"$name","unit":${unit?.let { "\"$it\"" } ?: "null"},"createdAt":"2026-12-05T01:00:00Z","latest":${latest()}}"""

    private fun result(id: String, value: String, numeric: String?, date: String, plottable: Boolean, page: Int? = 1) = """{
        "observationId":"$id","document":{"documentId":"$documentId","title":"血常规.webp"},"value":"$value","numericValue":${numeric?.let { "\"$it\"" } ?: "null"},
        "observedOn":$date,"plottable":$plottable,"referenceRange":"130-175","flag":"normal",
        "source":${page?.let { """{"sourceFileId":"$sourceFileId","page":$it}""" } ?: "null"}
    }"""

    private val day = """{"precision":"day","value":"2025-10-24"}"""
    private val month = """{"precision":"month","value":"2025-09"}"""

    // ---- listIndicators ----

    @Test
    fun listIndicators_sendsCursor_decodesOverviewAndCallersOwnFollowState() = runBlocking {
        enqueue(200, """{"items":[${group("血红蛋白", "g/L", followed = true)},${group("隐血", null)}],"nextCursor":"c2"}""")
        val page = api.listIndicators(patientId, cursor = "c1")
        val recorded = server.takeRequest()
        assertEquals("GET", recorded.method)
        assertEquals("/families/$familyId/patients/$patientId/indicators", recorded.requestUrl?.encodedPath)
        assertEquals("c1", recorded.requestUrl?.queryParameter("cursor"))
        assertEquals("Bearer ok.and-member", recorded.getHeader("Authorization"))
        assertEquals(2, page.items.size)
        val hgb = page.items[0]
        assertEquals("血红蛋白", hgb.name)
        assertEquals("g/L", hgb.unit)
        assertEquals(3, hgb.resultCount)
        assertEquals("131", hgb.latest?.value)
        assertEquals("2025-10-24", hgb.latest?.observedOn?.value)
        assertTrue(hgb.followedByCaller)
        assertEquals(followId, hgb.followId)
        assertNull(page.items[1].unit)
        assertEquals("c2", page.nextCursor)
    }

    @Test
    fun listIndicators_emptyPageWhenNothingConfirmed_noFollowOffered() = runBlocking {
        enqueue(200, """{"items":[],"nextCursor":null}""")
        val page = api.listIndicators(patientId)
        assertTrue(page.items.isEmpty())
        assertNull(page.nextCursor)
        assertNull(server.takeRequest().requestUrl?.queryParameter("cursor"))
    }

    @Test
    fun listIndicators_inconsistentFollowState_badResponse_andUnknownPatient_404() = runBlocking {
        enqueue(200, """{"items":[{"name":"血红蛋白","unit":"g/L","resultCount":1,"latest":null,"followedByCaller":false,"followId":"$followId"}],"nextCursor":null}""")
        assertTrue(capture { api.listIndicators(patientId) } is ApiError.BadResponse)
        enqueue(404, """{"code":"NOT_FOUND","message":"x","requestId":"r1"}""")
        assertTrue(capture { api.listIndicators(patientId) } is ApiError.NotFound)
    }

    // ---- getIndicatorResults ----

    @Test
    fun indicatorResults_requestsByNameAndUnit_omitsUnitForNoUnitGroup() = runBlocking {
        val body = """{"name":"血红蛋白","unit":"g/L","followedByCaller":false,"followId":null,"truncated":false,"results":[
            ${result("o1", "131", "131", day, true, page = null)},
            ${result("o2", "<5", null, day, false)},
            ${result("o3", "9.5", "9.5", month, false, page = 2)}
        ]}"""
        enqueue(200, body)
        val results = api.indicatorResults(patientId, "血红蛋白", "g/L")
        val url = server.takeRequest().requestUrl!!
        assertEquals("/families/$familyId/patients/$patientId/indicator-results", url.encodedPath)
        assertEquals("血红蛋白", url.queryParameter("name"))
        assertEquals("g/L", url.queryParameter("unit"))
        assertEquals("血红蛋白", results.name)
        assertEquals(3, results.results.size)
        assertEquals(listOf(true, false, false), results.results.map { it.plottable })
        assertNull(results.results[0].source)
        assertEquals(2, results.results[2].source?.page)
        assertEquals("2025-09", results.results[2].observedOn?.value)

        enqueue(200, """{"name":"隐血","unit":null,"followedByCaller":true,"followId":"$followId","truncated":true,"results":[]}""")
        val qualitative = api.indicatorResults(patientId, "隐血", null)
        val url2 = server.takeRequest().requestUrl!!
        assertNull(url2.queryParameter("unit"))
        assertTrue(qualitative.truncated)
        assertTrue(qualitative.followedByCaller)
    }

    @Test
    fun indicatorResults_unknownGroup_404_inconsistentPlottableFlag_badResponse() = runBlocking {
        enqueue(404, """{"code":"NOT_FOUND","message":"x","requestId":"r2"}""")
        assertTrue(capture { api.indicatorResults(patientId, "血红蛋白", "mg/L") } is ApiError.NotFound)
        enqueue(200, """{"name":"血红蛋白","unit":"g/L","followedByCaller":false,"followId":null,"truncated":false,"results":[${result("o1", "131", null, day, true)}]}""")
        assertTrue(capture { api.indicatorResults(patientId, "血红蛋白", "g/L") } is ApiError.BadResponse)
        enqueue(200, """{"name":"白细胞","unit":"g/L","followedByCaller":false,"followId":null,"truncated":false,"results":[]}""")
        assertTrue(capture { api.indicatorResults(patientId, "血红蛋白", "g/L") } is ApiError.BadResponse)
    }

    // ---- follows ----

    @Test
    fun followIndicator_sendsIdempotencyKey_andExplicitNullUnit_decodesFollow() = runBlocking {
        enqueue(201, follow(name = "隐血", unit = null), "Idempotency-Key" to "k", "X-Request-Id" to "r3")
        val created = api.followIndicator(patientId, "隐血", null, key = "followIndicator:abc")
        val recorded = server.takeRequest()
        assertEquals("POST", recorded.method)
        assertEquals("/families/$familyId/patients/$patientId/follows", recorded.requestUrl?.encodedPath)
        assertEquals("followIndicator:abc", recorded.getHeader("Idempotency-Key"))
        assertEquals("""{"name":"隐血","unit":null}""", recorded.body.readUtf8())
        assertEquals("ok.and-member", recorded.getHeader("Authorization")?.removePrefix("Bearer "))
        assertEquals(followId, created.id)
        assertEquals(familyId, created.familyId)
        assertEquals(patientId, created.patientId)
        assertNull(created.unit)
        assertEquals("131", created.latest?.value)

        enqueue(201, follow(), "Idempotency-Key" to "k")
        api.followIndicator(patientId, "血红蛋白", "g/L", IdempotencyKeys.new("followIndicator"))
        assertEquals("""{"name":"血红蛋白","unit":"g/L"}""", server.takeRequest().body.readUtf8())
    }

    @Test
    fun followIndicator_duplicate_409_unknownGroup_422_areExplicitRejections() = runBlocking {
        enqueue(409, """{"code":"STATE_CONFLICT","message":"x","requestId":"r4"}""")
        assertTrue(capture { api.followIndicator(patientId, "血红蛋白", "g/L", "k") } is ApiError.StateConflict)
        enqueue(422, """{"code":"VALIDATION_FAILED","message":"x","requestId":"r5","violations":[{"field":"unit","reason":"invalid"}]}""")
        val invalid = capture { api.followIndicator(patientId, "血红蛋白", "mg/L", "k") } as ApiError.Invalid
        assertEquals(listOf(app.familyhealth.core.Violation("unit", "invalid")), invalid.violations)
        enqueue(503, """{"code":"SERVICE_UNAVAILABLE","message":"x","requestId":"r6"}""")
        val unavailable = capture { api.followIndicator(patientId, "血红蛋白", "g/L", "k") }
        assertTrue(unavailable.outcomeUnknown)
    }

    @Test
    fun followIndicator_responseMismatchingRequest_badResponse() = runBlocking {
        enqueue(201, follow(name = "白细胞"))
        assertTrue(capture { api.followIndicator(patientId, "血红蛋白", "g/L", "k") } is ApiError.BadResponse)
        enqueue(201, follow(unit = "g/L"))
        assertTrue(capture { api.followIndicator(patientId, "血红蛋白", null, "k") } is ApiError.BadResponse)
    }

    @Test
    fun unfollowIndicator_returnsRemainingList_repeat_404() = runBlocking {
        enqueue(200, """{"items":[${follow(id = "33333333-3333-4333-8333-333333333333", name = "肌酐", unit = "μmol/L")}]}""")
        val remaining = api.unfollowIndicator(patientId, followId)
        val recorded = server.takeRequest()
        assertEquals("DELETE", recorded.method)
        assertEquals("/families/$familyId/patients/$patientId/follows/$followId", recorded.requestUrl?.encodedPath)
        assertEquals(1, remaining.size)
        assertEquals("肌酐", remaining[0].name)
        enqueue(200, """{"items":[${follow()}]}""")
        assertTrue(capture { api.unfollowIndicator(patientId, followId) } is ApiError.BadResponse)
        enqueue(404, """{"code":"NOT_FOUND","message":"x","requestId":"r7"}""")
        assertTrue(capture { api.unfollowIndicator(patientId, followId) } is ApiError.NotFound)
    }

    @Test
    fun listFollows_onlyThisFamilyAndPatient() = runBlocking {
        enqueue(200, """{"items":[${follow()}]}""")
        val list = api.listFollows(patientId)
        assertEquals("/families/$familyId/patients/$patientId/follows", server.takeRequest().requestUrl?.encodedPath)
        assertEquals(1, list.size)
        enqueue(200, """{"items":[${follow(id = "33333333-3333-4333-8333-333333333333")}]}""")
        assertEquals(1, api.listFollows(patientId).size)
    }
}
