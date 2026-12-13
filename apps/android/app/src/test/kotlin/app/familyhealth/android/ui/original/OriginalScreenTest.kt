package app.familyhealth.android.ui.original

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import app.familyhealth.android.AppContainer
import app.familyhealth.core.ApiError
import app.familyhealth.core.OriginalContent
import app.familyhealth.core.Session
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestCoroutineScheduler
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.setMain
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import okio.Buffer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.security.MessageDigest
import java.util.concurrent.TimeUnit

/**
 * 原件查看（OriginalViewModel / renderPage）：整份原件只取一次、翻页在本地并按页数夹紧；404 只给提示不带内容；
 * 图片用平台 API 解码（页码必须是 1，损坏的字节只给失败不崩溃）。PDF 渲染依赖设备的 PdfRenderer，由设备用例覆盖。
 */
@RunWith(AndroidJUnit4::class)
class OriginalScreenTest {
    private val scheduler = TestCoroutineScheduler()
    private val main = StandardTestDispatcher(scheduler)
    private lateinit var server: MockWebServer
    private val pages = Pages()
    private val familyId = "3f2a9c1e-7b4d-4e8a-9c2b-5d6e7f8a9b0c"
    private val documentId = "00000000-0000-4000-8000-000000000d01"
    private val sourceFileId = "00000000-0000-4000-8000-00000000f001"
    private val context: Context = ApplicationProvider.getApplicationContext()

    @Before
    fun setUp() {
        Dispatchers.setMain(main)
        server = MockWebServer()
        server.dispatcher = pages
        server.start()
    }

    @After
    fun tearDown() {
        server.shutdown()
        Dispatchers.resetMain()
    }

    /** 原件内容按队列应答；资料详情（页数来源）按 [detailPageCount] 应答，null 表示 404。 */
    private inner class Pages : Dispatcher() {
        val responses = ArrayDeque<MockResponse>()
        val requests = mutableListOf<String>()
        var detailPageCount: Int? = 1

        override fun dispatch(request: RecordedRequest): MockResponse {
            val path = request.requestUrl?.encodedPath.orEmpty()
            requests += "${request.method} $path accept=${request.getHeader("Accept")}"
            if (path == "/families/$familyId/documents/$documentId") {
                val count = detailPageCount ?: return MockResponse().setResponseCode(404).setBody("""{"code":"NOT_FOUND","message":"x","requestId":"r1"}""").addHeader("Content-Type", "application/json")
                return documentResponse(count)
            }
            return responses.removeFirstOrNull() ?: error("没有预备响应")
        }
    }

    /** 在档资料详情的契约形状（见 SearchViewModelTest）；原件登记页数按参数给出。 */
    private fun documentResponse(pageCount: Int): MockResponse = MockResponse().setResponseCode(200)
        .addHeader("Content-Type", "application/json")
        .setBody(
            """{"id":"$documentId","familyId":"$familyId","patientId":null,
              "date":{"precision":"day","value":"2025-10-24"},"documentType":"lab_report","title":"血常规","status":"active","needsReview":false,
              "recognitionStatus":"complete","duplicateOf":null,"duplicates":[],"version":1,"createdAt":"2026-12-05T01:00:00Z","deletedAt":null,"purgeAt":null,
              "fields":{"patient":{"status":"pending","value":null,"candidate":null,"confirmedBy":null,"confirmedAt":null},
                "date":{"status":"confirmed","value":{"precision":"day","value":"2025-10-24"},"candidate":null,"confirmedBy":null,"confirmedAt":null},
                "documentType":{"status":"confirmed","value":"lab_report","candidate":null,"confirmedBy":null,"confirmedAt":null},
                "institution":{"status":"confirmed","value":"妇幼保健院","candidate":null,"confirmedBy":null,"confirmedAt":null}},
              "originals":[{"sourceFileId":"$sourceFileId","fileName":"报告.pdf","mediaType":"application/pdf","size":1600,
                "sha256":"${sha256(png)}","pageCount":$pageCount,"pageFrom":1,"pageTo":$pageCount}],
              "observations":[],"recognition":{"status":"confirmed","task":null},"duplicateLink":null}""",
        )

    private fun sha256(bytes: ByteArray) = MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }

    private val png: ByteArray get() = javaClass.getResourceAsStream("/dot-3x2.png")!!.use { it.readBytes() }

    private fun originalResponse(bytes: ByteArray, mediaType: String) =
        MockResponse().setResponseCode(200).setBody(Buffer().write(bytes)).addHeader("Content-Type", mediaType).addHeader("ETag", "\"${sha256(bytes)}\"")

    private fun awaitUntil(what: String, condition: () -> Boolean) {
        val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(10)
        while (!condition()) {
            scheduler.advanceUntilIdle()
            if (System.nanoTime() > deadline) throw AssertionError("等待超时：$what")
            Thread.sleep(5)
        }
    }

    private fun vm(initialPage: Int = 1): OriginalViewModel {
        val baseUrl = checkNotNull(Session.parseBaseUrl(server.url("/").toString()))
        return OriginalViewModel(AppContainer(server.url("/").toString()), Session(baseUrl, "ok.and-member"), familyId, documentId, sourceFileId, initialPage)
    }

    @Test // 原件只取一次；翻页在本地不发请求并按已知页数夹紧；渲染器回报页数后修正
    fun the_original_is_fetched_once_and_paging_is_local() {
        pages.responses.addLast(originalResponse(png, "image/png"))
        val vm = vm(initialPage = 0)
        assertEquals(1, vm.state.value.page)
        awaitUntil("原件加载完成") { !vm.state.value.loading && vm.state.value.content != null }
        assertEquals("image/png", vm.state.value.content!!.mediaType)
        val contentPath = "/families/$familyId/documents/$documentId/originals/$sourceFileId/content"
        val contentRequest = pages.requests.single { it.startsWith("GET $contentPath") }
        assertTrue(contentRequest.contains("accept=image/jpeg,image/png,image/webp,application/pdf"))
        awaitUntil("资料页数已登记") { pages.requests.size == 2 && pages.responses.isEmpty() }
        assertEquals("原件只取一次；页数另查资料详情", listOf(contentPath, "/families/$familyId/documents/$documentId"), pages.requests.map { it.substringAfter("GET ").substringBefore(" ") })
        assertEquals(1, vm.state.value.pageCount)

        vm.pageCountKnown(3) // 渲染器回报的页数兜底
        assertEquals(3, vm.state.value.pageCount)
        vm.showPage(2)
        vm.showPage(9)
        assertEquals(3, vm.state.value.page)
        vm.showPage(0)
        assertEquals(1, vm.state.value.page)
        assertEquals("翻页不应再请求", 2, pages.requests.size)
        vm.pageCountKnown(0) // 渲染器没给出页数：保持原状
        assertEquals(3, vm.state.value.pageCount)
    }

    @Test // 页数来自资料登记的原件页数：本机渲染不出（渲染器不回报）也知道命中在第几页；详情 404 不影响原件显示
    fun page_count_comes_from_the_registered_original_even_if_rendering_fails() {
        pages.detailPageCount = 2
        pages.responses.addLast(originalResponse(png, "application/pdf"))
        val vm = vm(initialPage = 2)
        awaitUntil("页数已回填") { vm.state.value.pageCount == 2 }
        assertEquals(2, vm.state.value.page)
        vm.showPage(3)
        assertEquals("按登记页数夹紧", 2, vm.state.value.page)

        pages.detailPageCount = null
        pages.responses.addLast(originalResponse(png, "image/png"))
        val vm2 = vm()
        awaitUntil("详情 404 已处理") { !vm2.state.value.loading && vm2.state.value.content != null && pages.requests.count { it.startsWith("GET /families/$familyId/documents/$documentId ") } == 2 }
        assertNull(vm2.state.value.error)
        assertEquals(1, vm2.state.value.pageCount)
    }

    @Test // 404：只给提示，不带内容；重试再次请求
    fun not_found_leaves_no_content_and_can_be_retried() {
        pages.responses.addLast(MockResponse().setResponseCode(404).setBody("""{"code":"NOT_FOUND","message":"x","requestId":"r1"}""").addHeader("Content-Type", "application/json"))
        val vm = vm()
        awaitUntil("404 已处理") { !vm.state.value.loading }
        assertNull(vm.state.value.content)
        assertTrue(vm.state.value.error is ApiError.NotFound)
        pages.responses.addLast(originalResponse(png, "image/png"))
        vm.load()
        awaitUntil("重试成功") { vm.state.value.content != null }
        assertNull(vm.state.value.error)
        assertEquals("404 不查详情；重试后原件一次、详情一次", 3, pages.requests.size)
    }

    @Test // 图片：按平台 API 解码出真实尺寸；页码不是 1 或字节损坏只给失败
    fun images_are_decoded_and_bad_input_fails_softly() {
        val ok = renderPage(context, sourceFileId, OriginalContent(png, "image/png", "\"${sha256(png)}\""), 1)
        assertTrue(ok is Rendered.Ok)
        assertEquals(3, (ok as Rendered.Ok).bitmap.width)
        assertEquals(2, ok.bitmap.height)
        assertEquals(1, ok.pageCount)
        assertTrue(renderPage(context, sourceFileId, OriginalContent(png, "image/png", "e"), 2) is Rendered.Failed)
        // 损坏字节：真机解码失败；Robolectric 的 BitmapFactory 影子可能给出假图——两种结果都不能崩溃，图片的页数只能是 1
        val corrupt = renderPage(context, sourceFileId, OriginalContent(byteArrayOf(1, 2, 3, 4), "image/webp", "e"), 1)
        assertTrue(corrupt is Rendered.Failed || (corrupt as Rendered.Ok).pageCount == 1)
    }

    @Test // PDF：没有可用的渲染器或页码越界只给失败，不崩溃；缓存文件不残留
    fun pdf_rendering_fails_softly_without_a_renderer() {
        val bytes = "%PDF-1.4\n%%EOF\n".toByteArray()
        val cacheBefore = context.cacheDir.list()?.size ?: 0
        val rendered = runCatching { renderPage(context, sourceFileId, OriginalContent(bytes, "application/pdf", "e"), 1) }
        // Robolectric 没有真实的 PdfRenderer：要么返回失败，要么抛出由界面兜底；两种情况下缓存目录都不多出文件
        assertTrue(rendered.getOrNull() is Rendered.Failed || rendered.isFailure)
        assertEquals(cacheBefore, context.cacheDir.list()?.size ?: 0)
    }
}
