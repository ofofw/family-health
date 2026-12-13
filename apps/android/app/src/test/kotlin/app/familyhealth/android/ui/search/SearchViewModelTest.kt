package app.familyhealth.android.ui.search

import app.familyhealth.android.AppContainer
import app.familyhealth.core.ApiError
import app.familyhealth.core.SearchQuery
import app.familyhealth.core.Session
import app.familyhealth.core.Violation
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
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

/** 把结果里的资料按夹具编号列出（夹具 id 的末 12 位）。 */
private fun SearchState.ids(): List<Int> = items.map { it.id.takeLast(12).toInt() }

private fun json(body: String) = MockResponse().setResponseCode(200).setBody(body).addHeader("Content-Type", "application/json")

/**
 * 查报告 / 全家搜索的状态（SearchViewModel）：关键词停顿后才查、类型立即查；旧条件的晚到响应被丢弃；
 * 404 清空列表与命中片段；本地校验不通过不发请求且清掉旧结果；返回页面时的静默刷新失败保留列表；加载更多按 id 去重；
 * 全家搜索解析成员称呼。主线程换成可手动推进的测试调度器，网络由真实线程发往假服务端（Robolectric 运行，同待核对列表用例）。
 */
@RunWith(AndroidJUnit4::class)
class SearchViewModelTest {
    private val scheduler = TestCoroutineScheduler()
    private val main = StandardTestDispatcher(scheduler)
    private lateinit var server: MockWebServer
    private val familyId = "3f2a9c1e-7b4d-4e8a-9c2b-5d6e7f8a9b0c"
    private val pages = Pages(familyId)
    private val patientId = "00000000-0000-4000-8000-0000000000aa"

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

    /** 假服务端：成员称呼固定两名；资料查询按调用先后从 [searches] 取预备响应，并记下每个请求的查询串。 */
    private class Pages(private val familyId: String) : Dispatcher() {
        val searches = ArrayDeque<MockResponse>()
        val queries = mutableListOf<String>()
        val patientQueries = mutableListOf<String>()
        var cursorRequests = 0

        /** 扣住下一次资料查询的响应不放，直到 [release]：用来安排“旧条件的响应晚于新结果到达”的确定次序。 */
        private var hold: CountDownLatch? = null
        private var heldLatch: CountDownLatch? = null
        val held = AtomicBoolean(false)
        val released = AtomicBoolean(false)

        fun holdNextSearch() {
            hold = CountDownLatch(1)
        }

        fun release() = heldLatch?.countDown()

        override fun dispatch(request: RecordedRequest): MockResponse {
            val url = request.requestUrl ?: return json("""{"items":[],"nextCursor":null}""")
            return when {
                url.encodedPath.endsWith("/patients") -> {
                    patientQueries += url.encodedQuery ?: ""
                    json("""{"items":[{"id":"00000000-0000-4000-8000-0000000000aa","familyId":"$familyId","displayName":"甲甲","version":1,"createdAt":"2026-12-05T01:00:00Z"}],"nextCursor":null}""")
                }
                url.queryParameter("cursor") != null -> {
                    cursorRequests += 1
                    searches.removeFirstOrNull() ?: error("没有预备带游标的一页")
                }
                else -> {
                    queries += url.encodedQuery ?: ""
                    val response = searches.removeFirstOrNull() ?: error("没有预备的查询响应：${url.encodedQuery}")
                    // 只扣这一次请求：扣住后立刻取走闩锁，随后到达的请求照常响应
                    hold?.also { hold = null; heldLatch = it }?.let { held.set(true); it.await(); released.set(true) }
                    response
                }
            }
        }
    }

    private val sourceFileId = "11111111-1111-4111-8111-111111111111"

    private fun quoted(value: String?) = value?.let { "\"$it\"" } ?: "null"

    /** 在档资料的契约形状（归属可为空：待归档资料）。 */
    private fun doc(n: Int, patient: String? = patientId, match: String = "null", title: String = "资料$n") = """{
        "id":"00000000-0000-4000-8000-${n.toString().padStart(12, '0')}","familyId":"$familyId","patientId":${quoted(patient)},
        "date":{"precision":"day","value":"2025-10-24"},"documentType":"lab_report","title":"$title","status":"active","needsReview":false,
        "recognitionStatus":"complete","duplicateOf":null,"duplicates":[],"version":1,"createdAt":"2026-12-05T01:00:00Z","deletedAt":null,"purgeAt":null,
        "fields":{"patient":{"status":${if (patient == null) "\"pending\"" else "\"confirmed\""},"value":${quoted(patient)},"candidate":null,"confirmedBy":null,"confirmedAt":null},
            "date":{"status":"confirmed","value":{"precision":"day","value":"2025-10-24"},"candidate":null,"confirmedBy":null,"confirmedAt":null},
            "documentType":{"status":"confirmed","value":"lab_report","candidate":null,"confirmedBy":null,"confirmedAt":null},
            "institution":{"status":"confirmed","value":"妇幼保健院","candidate":null,"confirmedBy":null,"confirmedAt":null}},
        "originals":[{"sourceFileId":"$sourceFileId","fileName":"血常规.webp","mediaType":"image/webp","size":1600,
            "sha256":"18f561affd8921c5f093e3a2d1496184d892d1d0ef5a82b64c5133dff727cf94","pageCount":2,"pageFrom":1,"pageTo":2}],
        "observations":[],"recognition":null,"duplicateLink":null,"match":$match
    }"""

    private fun titleMatch(n: Int) = """{"field":"title","snippet":"资料$n 报告","start":0,"sourceFileId":null,"page":null}"""
    private val titleMatch = titleMatch(1)

    private fun page(vararg docs: String, nextCursor: String? = null) =
        """{"items":[${docs.joinToString(",")}],"nextCursor":${if (nextCursor == null) "null" else "\"$nextCursor\""}}"""

    private fun enqueue(vararg docs: String, nextCursor: String? = null) {
        pages.searches.addLast(json(page(*docs, nextCursor = nextCursor)))
    }

    /** 推进主线程直到条件成立：网络在真实线程上完成，完成后的续体要等调度器推进才执行。 */
    private fun awaitUntil(what: String, condition: () -> Boolean, detail: () -> String = { "" }) {
        val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(10)
        while (!condition()) {
            scheduler.advanceUntilIdle()
            if (System.nanoTime() > deadline) throw AssertionError("等待超时：$what；${detail()}")
            Thread.sleep(5)
        }
    }

    private lateinit var instance: SearchViewModel

    private fun vm(): SearchViewModel {
        if (!::instance.isInitialized) {
            val baseUrl = checkNotNull(Session.parseBaseUrl(server.url("/").toString())) { "假服务端地址应可用" }
            instance = SearchViewModel(AppContainer(server.url("/").toString()), Session(baseUrl, "ok.and-member"), familyId, patientId)
        }
        return instance
    }

    private fun awaitLoaded(expected: Int) = awaitUntil(
        "查询完成（$expected 条）",
        { !vm().state.value.loading && vm().state.value.items.size == expected },
        { "state=${vm().state.value.copy(names = emptyMap())} 请求=${pages.queries}" },
    )

    private fun pastDebounce() {
        scheduler.advanceTimeBy(KEYWORD_DEBOUNCE_MS)
        scheduler.runCurrent()
    }

    @Test // 关键词要停顿片刻才查；类型变化立即查；只有空白变化的关键词不重查
    fun keyword_waits_for_a_pause_while_type_queries_immediately() {
        enqueue()
        val vm = vm()
        awaitLoaded(0)
        assertEquals(1, pages.queries.size)

        vm.update(SearchQuery(q = "血"))
        scheduler.advanceTimeBy(KEYWORD_DEBOUNCE_MS - 1)
        scheduler.runCurrent()
        assertEquals("停顿之前不应发出请求", 1, pages.queries.size)
        assertTrue(vm.state.value.loading)
        enqueue(doc(1, match = titleMatch))
        pastDebounce()
        awaitLoaded(1)
        assertEquals(2, pages.queries.size)
        assertTrue(pages.queries.last().contains("q=%E8%A1%80"))

        vm.update(SearchQuery(q = "血 ", documentType = "lab_report"))
        enqueue(doc(2, match = titleMatch(2)))
        scheduler.runCurrent()
        awaitLoaded(1)
        assertEquals(listOf(2), vm.state.value.ids())
        assertTrue(pages.queries.last().contains("documentType=lab_report"))
    }

    @Test // 旧条件的响应晚于新条件返回：丢弃，不覆盖新结果（AC-618）。旧响应由假服务端扣住，等新结果就位后才放行，次序确定
    fun a_stale_response_is_discarded() {
        enqueue()
        val vm = vm()
        awaitLoaded(0)
        pages.holdNextSearch()
        enqueue(doc(1, match = titleMatch(1))) // 旧条件下的合法响应：若不被丢弃，列表会被换成 [资料1]
        vm.update(SearchQuery(q = "旧"))
        pastDebounce()
        awaitUntil("旧条件的请求已发出且响应已被扣住", { pages.queries.size == 2 && pages.held.get() })
        enqueue(doc(2, match = titleMatch(2)), doc(3, match = titleMatch(3)))
        vm.update(SearchQuery(q = "新"))
        pastDebounce()
        awaitLoaded(2)
        pages.release()
        awaitUntil("旧条件的响应已放行", { pages.released.get() })
        // 旧响应若被处理，其续体要等调度器推进才执行：留足到达时间并反复推进，确认没有任何写入
        repeat(20) { Thread.sleep(25); scheduler.advanceUntilIdle() }
        assertEquals(listOf(2, 3), vm().state.value.ids())
        assertEquals("新", vm.state.value.query.q)
        assertFalse(vm.state.value.loading)
        assertNull(vm.state.value.error)
    }

    @Test // 404：家庭不存在或无资格，列表与命中片段一并清空（AC-618）
    fun not_found_clears_items_and_snippets() {
        enqueue()
        val vm = vm()
        awaitLoaded(0)
        enqueue(doc(1, match = titleMatch))
        vm.update(SearchQuery(q = "血"))
        pastDebounce()
        awaitLoaded(1)
        assertNotNull(vm.state.value.items.single().match)
        pages.searches.addLast(MockResponse().setResponseCode(404).setBody("""{"code":"NOT_FOUND","message":"x","requestId":"r1"}""").addHeader("Content-Type", "application/json"))
        vm.update(SearchQuery(q = "血", documentType = "lab_report"))
        awaitUntil("404 已处理", { !vm.state.value.loading && vm.state.value.error != null })
        assertTrue(vm.state.value.items.isEmpty())
        assertNull(vm.state.value.nextCursor)
        assertTrue(vm.state.value.error is ApiError.NotFound)
        // 重试成功后恢复
        enqueue(doc(5, match = titleMatch(5)))
        vm.retry()
        awaitLoaded(1)
        assertNull(vm.state.value.error)
    }

    @Test // 本地校验不通过：不发请求、清掉与条件不符的旧结果；改回合法条件后恢复查询
    fun an_invalid_condition_sends_nothing_and_clears_stale_results() {
        enqueue(doc(1, match = titleMatch))
        val vm = vm()
        awaitLoaded(1)
        vm.update(SearchQuery(q = "血".repeat(121)))
        scheduler.runCurrent()
        assertEquals(listOf(Violation("q", "too_long")), vm.state.value.violations)
        assertTrue(vm.state.value.items.isEmpty())
        assertFalse(vm.state.value.loading)
        assertEquals(1, pages.queries.size)
        vm.update(SearchQuery(dateFrom = "2026-05-02", dateTo = "2026-05-01"))
        assertEquals(listOf(Violation("dateFrom", "invalid")), vm.state.value.violations)
        assertEquals(1, pages.queries.size)
        enqueue(doc(7, match = titleMatch(7)))
        vm.update(SearchQuery(q = "血"))
        pastDebounce()
        awaitLoaded(1)
        assertTrue(vm.state.value.violations.isEmpty())
        assertEquals(2, pages.queries.size)
    }

    @Test // 返回页面时的静默刷新：失败保留原列表，只给错误行（滚动位置不丢，AC-616）
    fun refresh_in_place_keeps_the_list_when_it_fails() {
        enqueue(doc(1), doc(2))
        val vm = vm()
        awaitLoaded(2)
        pages.searches.addLast(MockResponse().setResponseCode(503).setBody("""{"code":"SERVICE_UNAVAILABLE","message":"稍后再试"}""").addHeader("Content-Type", "application/json"))
        vm.refreshInPlace()
        awaitUntil("刷新失败已处理", { !vm.state.value.loading })
        assertEquals(listOf(1, 2), vm.state.value.ids())
        assertTrue(vm.state.value.error is ApiError.Unavailable)
        enqueue(doc(1), doc(2), doc(3))
        vm.refreshInPlace()
        awaitLoaded(3)
        assertNull(vm.state.value.error)
    }

    @Test // 加载更多：追加下一页并推进游标，同一份资料只保留一条
    fun load_more_appends_and_dedupes() {
        enqueue(doc(1), doc(2), nextCursor = "c1")
        val vm = vm()
        awaitLoaded(2)
        pages.searches.addLast(json(page(doc(2), doc(3))))
        vm.loadMore()
        awaitUntil("加载更多完成", { !vm.state.value.loadingMore && pages.cursorRequests == 1 })
        assertEquals(listOf(1, 2, 3), vm.state.value.ids())
        assertNull(vm.state.value.nextCursor)
    }

    @Test // 全家搜索：不带成员、结果里带成员称呼（待归档资料无归属）
    fun family_search_resolves_member_names() {
        enqueue(doc(1), doc(2, patient = null))
        val baseUrl = checkNotNull(Session.parseBaseUrl(server.url("/").toString()))
        val vm = SearchViewModel(AppContainer(server.url("/").toString()), Session(baseUrl, "ok.and-member"), familyId, null)
        awaitUntil("全家搜索完成", { !vm.state.value.loading && vm.state.value.items.size == 2 && vm.state.value.names.isNotEmpty() })
        assertTrue(pages.queries.single().contains("includeDuplicates=false"))
        assertFalse(pages.queries.single().contains("patientId"))
        assertEquals(mapOf(patientId to "甲甲"), vm.state.value.names)
        assertNull(vm.state.value.items[1].patientId)
    }
}
