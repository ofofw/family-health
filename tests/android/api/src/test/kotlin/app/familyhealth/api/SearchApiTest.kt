package app.familyhealth.api

import app.familyhealth.core.ApiError
import app.familyhealth.core.DocumentApi
import app.familyhealth.core.SearchMatch
import app.familyhealth.core.SearchQuery
import app.familyhealth.core.Session
import kotlinx.coroutines.runBlocking
import okhttp3.OkHttpClient
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test
import java.security.MessageDigest
import java.util.concurrent.TimeUnit

/** SLC-006 查档搜索（listDocuments 带 q / 类型 / 日期）与原件下载（getOriginalContent）：请求形态、本地校验与响应复核。 */
class SearchApiTest {
    private lateinit var server: MockWebServer
    private lateinit var api: DocumentApi
    private val familyId = "3f2a9c1e-7b4d-4e8a-9c2b-5d6e7f8a9b0c"
    private val documentId = "0d71bef4-28a8-4e26-959d-ef20b0c62192"
    private val patientId = "9b8c7d6e-5f4a-4b3c-8d2e-1f0a9b8c7d6e"
    private val sourceFileId = "11111111-1111-4111-8111-111111111111"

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

    /** 一条在档资料的列表形态（无关键词时没有 match）。 */
    private fun documentJson(id: String = documentId, owner: String? = patientId, match: String = "null") = """{
        "id":"$id","familyId":"$familyId","patientId":${owner?.let { "\"$it\"" } ?: "null"},"date":{"precision":"day","value":"2025-10-24"},"documentType":"lab_report",
        "title":"血常规.webp","status":"active","needsReview":false,"recognitionStatus":"complete","duplicateOf":null,"duplicates":[],"version":3,
        "createdAt":"2026-12-05T01:00:00Z","deletedAt":null,"purgeAt":null,
        "fields":{"patient":{"status":"confirmed","value":"$patientId","candidate":null,"confirmedBy":null,"confirmedAt":null},
            "date":{"status":"confirmed","value":{"precision":"day","value":"2025-10-24"},"candidate":null,"confirmedBy":null,"confirmedAt":null},
            "documentType":{"status":"confirmed","value":"lab_report","candidate":null,"confirmedBy":null,"confirmedAt":null},
            "institution":{"status":"confirmed","value":"妇幼保健院","candidate":null,"confirmedBy":null,"confirmedAt":null}},
        "originals":[{"sourceFileId":"$sourceFileId","fileName":"血常规.webp","mediaType":"image/webp","size":1600,
            "sha256":"18f561affd8921c5f093e3a2d1496184d892d1d0ef5a82b64c5133dff727cf94","pageCount":2,"pageFrom":1,"pageTo":2}],
        "observations":[],"recognition":null,"duplicateLink":null,"match":$match
    }"""

    private val titleMatch = """{"field":"title","snippet":"血常规报告","start":0,"sourceFileId":null,"page":null}"""
    private val pageTextMatch = """{"field":"page_text","snippet":"血红蛋白 131 g/L","start":0,"sourceFileId":"$sourceFileId","page":2}"""

    private fun sha256(bytes: ByteArray) = MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }

    // ---- 请求形态 ----

    @Test
    fun search_sendsKeywordTypeDatesPatientAndNoDuplicatesAsQueryString() = runBlocking {
        enqueue(200, """{"items":[${documentJson(match = titleMatch)}],"nextCursor":null}""")
        val page = api.search(
            patientId,
            SearchQuery(q = "  血常规 ", documentType = "lab_report", dateFrom = "2025-01-01", dateTo = "2025-12-31"),
        )
        val recorded = server.takeRequest()
        assertEquals("GET", recorded.method)
        assertEquals("/families/$familyId/documents", recorded.requestUrl?.encodedPath)
        val query = recorded.requestUrl!!.queryParameterNames.associateWith { recorded.requestUrl!!.queryParameter(it) }
        assertEquals(
            mapOf("status" to "active", "includeDuplicates" to "false", "patientId" to patientId, "q" to "血常规", "documentType" to "lab_report", "dateFrom" to "2025-01-01", "dateTo" to "2025-12-31"),
            query,
        )
        assertEquals("Bearer ok.and-member", recorded.getHeader("Authorization"))
        assertEquals(1, page.items.size)
        assertEquals(SearchMatch("title", "血常规报告", 0), page.items[0].match)
        assertEquals("血常规.webp", page.items[0].title)
    }

    @Test
    fun familySearch_omitsPatientId_andSendsIncludeDuplicatesTrueWhenChecked() = runBlocking {
        enqueue(200, """{"items":[${documentJson(owner = null, match = titleMatch)}],"nextCursor":null}""")
        val page = api.search(null, SearchQuery(q = "血常规", includeDuplicates = true))
        val url = server.takeRequest().requestUrl!!
        assertNull(url.queryParameter("patientId"))
        assertEquals("true", url.queryParameter("includeDuplicates"))
        assertNull(url.queryParameter("documentType"))
        assertNull(url.queryParameter("dateFrom"))
        assertNull(url.queryParameter("cursor"))
        assertNull(page.items[0].patientId)
    }

    @Test
    fun blankKeyword_isNotSent_cursorPassedThrough() = runBlocking {
        enqueue(200, """{"items":[${documentJson()}],"nextCursor":null}""")
        api.search(patientId, SearchQuery(q = "   "), cursor = "opaque==")
        val url = server.takeRequest().requestUrl!!
        assertNull(url.queryParameter("q"))
        assertEquals("opaque==", url.queryParameter("cursor"))
    }

    // ---- 本地校验（契约镜像） ----

    @Test
    fun keywordOver120CodePoints_rejectedLocallyWithoutRequest() = runBlocking {
        val error = capture { api.search(patientId, SearchQuery(q = "血".repeat(121))) }
        assertTrue(error is ApiError.Invalid)
        assertEquals(listOf(app.familyhealth.core.Violation("q", "too_long")), (error as ApiError.Invalid).violations)
        assertEquals(0, server.requestCount)
        // 恰好 120 码点可以发出（原始长度按码点计，含代理对时也不是 UTF-16 长度）
        enqueue(200, """{"items":[],"nextCursor":null}""")
        api.search(patientId, SearchQuery(q = "😀".repeat(60) + "血".repeat(60)))
        val sent = server.takeRequest().requestUrl!!.queryParameter("q")!!
        assertEquals(120, sent.codePointCount(0, sent.length))
    }

    @Test
    fun impossibleOrReversedDates_rejectedLocally() = runBlocking {
        val reversed = capture { api.search(patientId, SearchQuery(dateFrom = "2025-12-31", dateTo = "2025-01-01")) } as ApiError.Invalid
        assertEquals(listOf(app.familyhealth.core.Violation("dateFrom", "invalid")), reversed.violations)
        val impossible = capture { api.search(patientId, SearchQuery(dateTo = "2025-02-30")) } as ApiError.Invalid
        assertEquals(listOf(app.familyhealth.core.Violation("dateTo", "invalid")), impossible.violations)
        assertEquals(0, server.requestCount)
        // 只有起始日期的开放区间可以发出
        enqueue(200, """{"items":[],"nextCursor":null}""")
        api.search(patientId, SearchQuery(dateFrom = "2025-01-01"))
        val url = server.takeRequest().requestUrl!!
        assertEquals("2025-01-01", url.queryParameter("dateFrom"))
        assertNull(url.queryParameter("dateTo"))
    }

    // ---- 响应复核 ----

    @Test
    fun keywordListWithoutMatchOrPageTextWithoutPage_badResponse() = runBlocking {
        enqueue(200, """{"items":[${documentJson(match = "null")}],"nextCursor":null}""")
        assertTrue(capture { api.search(patientId, SearchQuery(q = "血常规")) } is ApiError.BadResponse)
        val inconsistent = """{"field":"page_text","snippet":"x","start":0,"sourceFileId":"$sourceFileId","page":null}"""
        enqueue(200, """{"items":[${documentJson(match = inconsistent)}],"nextCursor":null}""")
        assertTrue(capture { api.search(patientId, SearchQuery(q = "血常规")) } is ApiError.BadResponse)
        // 不带关键词的普通列表没有 match 是正常的
        enqueue(200, """{"items":[${documentJson()}],"nextCursor":null}""")
        assertEquals(1, api.list(patientId, deleted = false, cursor = null).items.size)
    }

    @Test
    fun pageTextHit_carriesSourceFileAndPage() = runBlocking {
        enqueue(200, """{"items":[${documentJson(match = pageTextMatch)}],"nextCursor":"next"}""")
        val page = api.search(null, SearchQuery(q = "血红蛋白"))
        val match = page.items.single().match!!
        assertEquals("page_text", match.field)
        assertEquals(sourceFileId, match.sourceFileId)
        assertEquals(2, match.page)
        assertEquals("next", page.nextCursor)
    }

    @Test
    fun familyNotFound_404_andOtherErrorsClassifiedByStatus() = runBlocking {
        enqueue(404, """{"code":"NOT_FOUND","message":"x","requestId":"r1"}""")
        val notFound = capture { api.search(patientId, SearchQuery(q = "x")) }
        assertTrue(notFound is ApiError.NotFound)
        assertEquals("r1", notFound.requestId)
        enqueue(422, """{"code":"VALIDATION_FAILED","message":"x","requestId":"r2","violations":[{"field":"q","reason":"too_long"}]}""")
        val invalid = capture { api.search(patientId, SearchQuery(q = "x")) } as ApiError.Invalid
        assertEquals(listOf(app.familyhealth.core.Violation("q", "too_long")), invalid.violations)
    }

    // ---- 命中片段的高亮位置按码点换算 ----

    @Test
    fun highlightRange_convertsCodePointsToStringIndexes_andIsNullWhenKeywordAbsent() {
        val match = SearchMatch("title", "😀血红蛋白 131", start = 1)
        assertEquals(2..5, match.highlightRange("血红蛋白"))
        assertNull(match.highlightRange("白细胞"))
        assertNull(SearchMatch("title", "abc", start = 3).highlightRange("c"))
        assertNull(SearchMatch("title", "abc", start = 0).highlightRange(""))
        // 不区分大小写（服务端按不区分大小写匹配，DEC-027）
        assertEquals(0..2, SearchMatch("title", "HGB 血红蛋白", start = 0).highlightRange("hgb"))
    }

    // ---- 原件下载 ----

    private val originalBytes = byteArrayOf(0x52, 0x49, 0x46, 0x46, 0x00, 0x01, 0x02, 0x03)

    @Test
    fun getOriginalContent_checksMediaTypeETagAndByteDigest() = runBlocking {
        val digest = sha256(originalBytes)
        server.enqueue(
            MockResponse().setResponseCode(200).setBody(okio.Buffer().write(originalBytes))
                .addHeader("Content-Type", "image/webp").addHeader("ETag", "\"$digest\"").addHeader("Cache-Control", "private, no-store"),
        )
        val content = api.getOriginalContent(documentId, sourceFileId)
        val recorded = server.takeRequest()
        assertEquals("GET", recorded.method)
        assertEquals("/families/$familyId/documents/$documentId/originals/$sourceFileId/content", recorded.requestUrl?.encodedPath)
        assertEquals("image/jpeg,image/png,image/webp,application/pdf", recorded.getHeader("Accept"))
        assertEquals("Bearer ok.and-member", recorded.getHeader("Authorization"))
        assertTrue(content.bytes.contentEquals(originalBytes))
        assertEquals("image/webp", content.mediaType)
        assertEquals("\"$digest\"", content.etag)
    }

    @Test
    fun getOriginalContent_digestMismatchOrMissingTypeOrETag_badResponse() = runBlocking {
        val digest = sha256(originalBytes)
        server.enqueue(MockResponse().setResponseCode(200).setBody(okio.Buffer().write(originalBytes)).addHeader("Content-Type", "image/webp").addHeader("ETag", "\"${"0".repeat(64)}\""))
        val mismatch = capture { api.getOriginalContent(documentId, sourceFileId) }
        assertTrue(mismatch is ApiError.BadResponse)
        server.enqueue(MockResponse().setResponseCode(200).setBody(okio.Buffer().write(originalBytes)).addHeader("Content-Type", "text/html").addHeader("ETag", "\"$digest\""))
        assertTrue(capture { api.getOriginalContent(documentId, sourceFileId) } is ApiError.BadResponse)
        server.enqueue(MockResponse().setResponseCode(200).setBody(okio.Buffer().write(originalBytes)).addHeader("Content-Type", "application/pdf; charset=binary"))
        assertTrue(capture { api.getOriginalContent(documentId, sourceFileId) } is ApiError.BadResponse)
        server.enqueue(MockResponse().setResponseCode(200).setBody("").addHeader("Content-Type", "image/png").addHeader("ETag", "\"${sha256(ByteArray(0))}\""))
        assertTrue(capture { api.getOriginalContent(documentId, sourceFileId) } is ApiError.BadResponse)
    }

    @Test
    fun getOriginalContent_404_doesNotDistinguishAbsentFromForbidden_carriesRequestId() = runBlocking {
        server.enqueue(MockResponse().setResponseCode(404).setBody("""{"code":"NOT_FOUND","message":"x","requestId":"r9"}""").addHeader("Content-Type", "application/json"))
        val error = capture { api.getOriginalContent(documentId, sourceFileId) }
        assertTrue(error is ApiError.NotFound)
        assertEquals("r9", error.requestId)
        assertNotNull(server.takeRequest())
    }
}
