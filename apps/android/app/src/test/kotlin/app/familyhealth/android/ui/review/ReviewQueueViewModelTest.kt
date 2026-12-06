package app.familyhealth.android.ui.review

import app.familyhealth.android.AppContainer
import app.familyhealth.core.ApiError
import app.familyhealth.core.Session
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestCoroutineScheduler
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.setMain
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.util.concurrent.TimeUnit

/** 把列表里的资料按夹具编号列出（夹具 id 的末 12 位）。 */
private fun ReviewQueueState.ids(): List<Int> = items.map { it.id.takeLast(12).toInt() }

private fun json(body: String) = MockResponse().setResponseCode(200).setBody(body).addHeader("Content-Type", "application/json")

/**
 * 待核对列表（ReviewQueueViewModel）的“加载更多”：
 * 追加下一页并推进游标；两页里出现同一份资料时只保留一条（列表以 id 作键，重复会让列表崩溃）；
 * 刷新进行中不追加（旧游标的页会混进刚刷新出来的列表）；“加载更多”还没回来就开始了刷新，这一页不再追加。
 * 主线程换成可手动推进的测试调度器；网络请求由真实线程发往假服务端。
 * 用 Robolectric 运行：OkHttp 初始化时会探测 Android 平台（android.util.Log），纯 JVM 下会报“not mocked”。
 */
@RunWith(AndroidJUnit4::class)
class ReviewQueueViewModelTest {
    private val scheduler = TestCoroutineScheduler()
    private val main = StandardTestDispatcher(scheduler)
    private lateinit var server: MockWebServer
    private val pages = Pages()
    private val familyId = "3f2a9c1e-7b4d-4e8a-9c2b-5d6e7f8a9b0c"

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

    /** 假服务端：成员称呼恒为空；待核对第一页按调用先后从 [firstPages] 取；带游标的一页先失败 [cursorFailures] 次再从 [cursorPages] 取。 */
    private class Pages : Dispatcher() {
        val firstPages = ArrayDeque<String>()
        val cursorPages = ArrayDeque<String>()
        var cursorFailures = 0
        var cursorRequests = 0

        override fun dispatch(request: RecordedRequest): MockResponse {
            val path = request.path ?: ""
            return when {
                path.contains("/patients") -> json("""{"items":[],"nextCursor":null}""")
                path.contains("cursor=") -> {
                    cursorRequests += 1
                    if (cursorFailures > 0) {
                        cursorFailures -= 1
                        MockResponse().setResponseCode(503).setBody("""{"error":{"code":"SERVICE_UNAVAILABLE","message":"稍后再试"}}""").addHeader("Content-Type", "application/json")
                    } else {
                        // 迟迟才回：给“未完成就刷新”留出时间窗
                        json(cursorPages.removeFirstOrNull() ?: error("没有预备带游标的一页：$path")).setBodyDelay(300, TimeUnit.MILLISECONDS)
                    }
                }
                else -> json(firstPages.removeFirstOrNull() ?: error("没有预备第一页：$path"))
            }
        }
    }

    private fun doc(n: Int, title: String = "资料$n") =
        """{"id":"00000000-0000-4000-8000-${n.toString().padStart(12, '0')}","title":"$title","version":1,""" +
            """"familyId":"$familyId","patientId":null,"status":"active","needsReview":true}"""

    private fun page(vararg docs: String, nextCursor: String? = null) =
        """{"items":[${docs.joinToString(",")}],"nextCursor":${if (nextCursor == null) "null" else "\"$nextCursor\""}}"""

    private fun firstPage(vararg docs: String, nextCursor: String? = null) {
        pages.firstPages.addLast(page(*docs, nextCursor = nextCursor))
    }

    /** 推进主线程直到条件成立：网络在真实线程上完成，完成后的续体要等调度器推进才执行。 */
    private fun awaitUntil(what: String, condition: () -> Boolean) {
        val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(10)
        while (!condition()) {
            scheduler.advanceUntilIdle()
            if (System.nanoTime() > deadline) throw AssertionError("等待超时：$what")
            Thread.sleep(5)
        }
    }

    private fun awaitFirstPage(vm: ReviewQueueViewModel) = awaitUntil("第一页加载完成") { !vm.state.value.loading && vm.state.value.items.isNotEmpty() }

    private fun awaitRefreshDone(vm: ReviewQueueViewModel) = awaitUntil("刷新完成") { !vm.state.value.loading && vm.state.value.items.isNotEmpty() && !vm.state.value.loadingMore }

    private fun awaitLoadMoreDone(vm: ReviewQueueViewModel, cursorRequests: Int) =
        awaitUntil("加载更多完成") { !vm.state.value.loadingMore && pages.cursorRequests == cursorRequests }

    private fun viewModel(): ReviewQueueViewModel {
        val baseUrl = checkNotNull(Session.parseBaseUrl(server.url("/").toString())) { "假服务端地址应可用" }
        return ReviewQueueViewModel(AppContainer(server.url("/").toString()), Session(baseUrl, "ok.and-admin"), familyId)
    }

    @Test // “加载更多”追加下一页并推进游标；没有下一页后游标为空
    fun loadMore_appends_the_next_page_and_moves_the_cursor() {
        firstPage(doc(1), doc(2), nextCursor = "c1")
        pages.cursorPages.addLast(page(doc(3)))
        val vm = viewModel()
        awaitFirstPage(vm)
        assertEquals(listOf(1, 2), vm.state.value.ids())
        assertEquals("c1", vm.state.value.nextCursor)

        vm.loadMore()
        awaitLoadMoreDone(vm, cursorRequests = 1)

        assertEquals(listOf(1, 2, 3), vm.state.value.ids())
        assertNull(vm.state.value.nextCursor)
        assertNull(vm.state.value.moreError)
    }

    @Test // 两页里出现同一份资料（别人核对后列表位置变化时会发生）只保留一条
    fun a_document_present_in_both_pages_appears_once() {
        firstPage(doc(1), doc(2), nextCursor = "c1")
        pages.cursorPages.addLast(page(doc(2), doc(3)))
        val vm = viewModel()
        awaitFirstPage(vm)

        vm.loadMore()
        awaitLoadMoreDone(vm, cursorRequests = 1)

        assertEquals(listOf(1, 2, 3), vm.state.value.ids())
    }

    @Test // 刷新进行中不“加载更多”：旧游标的页会混进刚刷新出来的列表（界面上此时不提供按钮，这里守住状态机）
    fun loadMore_is_ignored_while_a_refresh_is_in_progress() {
        firstPage(doc(1), doc(2), nextCursor = "c1")
        pages.cursorPages.addLast(page(doc(3)))
        val vm = viewModel()
        awaitFirstPage(vm)

        firstPage(doc(9)) // 别人核对掉一份后，新的第一页只剩一份
        vm.refresh()
        vm.loadMore() // 刷新尚未完成：列表与游标仍是旧的
        awaitRefreshDone(vm)

        assertEquals(listOf(9), vm.state.value.ids())
        assertNull(vm.state.value.nextCursor)
        assertEquals("刷新进行中不应发出带游标的请求", 0, pages.cursorRequests)
        assertFalse(vm.state.value.loadingMore)
    }

    @Test // “加载更多”还没回来就开始了刷新：这一页作废，最终列表只有刷新的结果
    fun a_page_requested_before_a_refresh_is_not_appended() {
        firstPage(doc(1), doc(2), nextCursor = "c1")
        pages.cursorPages.addLast(page(doc(3)))
        val vm = viewModel()
        awaitFirstPage(vm)

        vm.loadMore()
        awaitUntil("带游标的请求已发出") { vm.state.value.loadingMore && pages.cursorRequests == 1 }
        firstPage(doc(9))
        vm.refresh()
        awaitRefreshDone(vm)

        assertEquals(listOf(9), vm.state.value.ids())
        assertNull(vm.state.value.nextCursor)
        assertFalse(vm.state.value.loadingMore)
    }

    @Test // “加载更多”失败后保留已有列表与游标、标出可重试的错误；重试拿到同一页
    fun a_failed_page_keeps_the_list_and_can_be_retried() {
        firstPage(doc(1), nextCursor = "c1")
        pages.cursorFailures = 1
        pages.cursorPages.addLast(page(doc(2)))
        val vm = viewModel()
        awaitFirstPage(vm)

        vm.loadMore()
        awaitLoadMoreDone(vm, cursorRequests = 1)
        assertEquals(listOf(1), vm.state.value.ids())
        assertEquals("c1", vm.state.value.nextCursor)
        assertTrue("应标出可重试的错误", vm.state.value.moreError is ApiError.Unavailable)

        vm.loadMore()
        awaitLoadMoreDone(vm, cursorRequests = 2)
        assertEquals(listOf(1, 2), vm.state.value.ids())
        assertNull(vm.state.value.nextCursor)
        assertNull(vm.state.value.moreError)
    }
}
