package app.familyhealth.android.ui.indicators

import app.familyhealth.android.AppContainer
import app.familyhealth.core.ApiError
import app.familyhealth.core.IndicatorResults
import app.familyhealth.core.PartialDate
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
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.util.concurrent.TimeUnit

private fun json(body: String) = MockResponse().setResponseCode(200).setBody(body).addHeader("Content-Type", "application/json")
private fun error(status: Int, code: String, extra: String = "") =
    MockResponse().setResponseCode(status).setBody("""{"code":"$code","message":"x","requestId":"r"$extra}""").addHeader("Content-Type", "application/json")

private const val FAMILY = "3f2a9c1e-7b4d-4e8a-9c2b-5d6e7f8a9b0c"
private const val PATIENT = "00000000-0000-4000-8000-0000000000aa"
private const val FOLLOW_ID = "00000000-0000-4000-8000-000000000f01"

private fun latest(value: String) = """{"value":"$value","observedOn":{"precision":"day","value":"2025-10-24"},"document":{"documentId":"00000000-0000-4000-8000-000000000d01","title":"血常规"}}"""
private fun group(name: String, unit: String?, followed: Boolean = false, followId: String? = if (followed) FOLLOW_ID else null, count: Int = 1) =
    """{"name":"$name","unit":${unit?.let { "\"$it\"" } ?: "null"},"resultCount":$count,"latest":${latest("1")},"followedByCaller":$followed,"followId":${followId?.let { "\"$it\"" } ?: "null"}}"""
private fun groups(vararg g: String) = json("""{"items":[${g.joinToString(",")}],"nextCursor":null}""")
private fun follow(id: String = FOLLOW_ID, name: String, unit: String?) =
    json("""{"id":"$id","familyId":"$FAMILY","patientId":"$PATIENT","name":"$name","unit":${unit?.let { "\"$it\"" } ?: "null"},"createdAt":"2026-12-05T01:00:00Z","latest":${latest("1")}}""").setResponseCode(201)

private fun result(id: Int, value: String, numeric: String?, date: String?, plottable: Boolean) = """{
    "observationId":"00000000-0000-4000-8000-0000000000${id.toString().padStart(2, '0')}","document":{"documentId":"00000000-0000-4000-8000-000000000d01","title":"血常规"},
    "value":"$value","numericValue":${numeric?.let { "\"$it\"" } ?: "null"},"observedOn":$date,"plottable":$plottable,"referenceRange":null,"flag":null,"source":null
}"""
private fun results(name: String, unit: String?, followed: Boolean, vararg r: String, truncated: Boolean = false) =
    json("""{"name":"$name","unit":${unit?.let { "\"$it\"" } ?: "null"},"followedByCaller":$followed,"followId":${if (followed) "\"$FOLLOW_ID\"" else "null"},"truncated":$truncated,"results":[${r.joinToString(",")}]}""")

/**
 * 指标列表与分组页的关注动作（AC-620）：已关注的分组只发取消、不再发关注；关注被 409 拒绝时以服务端列表为准刷新；
 * 422 表示分组已无已确认结果；结果未定用同一幂等键重试；取消失败后以服务端为准；分组页在没有结果时不提供关注。
 */
@RunWith(AndroidJUnit4::class)
class IndicatorViewModelTest {
    private val scheduler = TestCoroutineScheduler()
    private val main = StandardTestDispatcher(scheduler)
    private lateinit var server: MockWebServer
    private val pages = Pages()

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

    /** 假服务端：分组列表、分组结果、关注、取消都按调用先后取预备响应，并记下每个请求的方法与路径。 */
    private class Pages : Dispatcher() {
        val groupPages = ArrayDeque<MockResponse>()
        val resultPages = ArrayDeque<MockResponse>()
        val follows = ArrayDeque<MockResponse>()
        val unfollows = ArrayDeque<MockResponse>()
        val requests = mutableListOf<String>()
        val followKeys = mutableListOf<String?>()
        val followBodies = mutableListOf<String>()

        override fun dispatch(request: RecordedRequest): MockResponse {
            val path = request.requestUrl?.encodedPath ?: ""
            val method = request.method
            requests += "$method ${path.substringAfter("/patients/")}"
            return when {
                method == "GET" && path.endsWith("/indicators") -> groupPages.removeFirstOrNull() ?: error("没有预备分组列表")
                method == "GET" && path.endsWith("/indicator-results") -> resultPages.removeFirstOrNull() ?: error("没有预备分组结果")
                method == "POST" && path.endsWith("/follows") -> {
                    followKeys += request.getHeader("Idempotency-Key")
                    followBodies += request.body.readUtf8()
                    follows.removeFirstOrNull() ?: error("没有预备关注响应")
                }
                method == "DELETE" && path.contains("/follows/") -> unfollows.removeFirstOrNull() ?: error("没有预备取消响应")
                else -> error("未预料的请求：$method $path")
            }
        }
    }

    private fun awaitUntil(what: String, condition: () -> Boolean) {
        val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(10)
        while (!condition()) {
            scheduler.advanceUntilIdle()
            if (System.nanoTime() > deadline) throw AssertionError("等待超时：$what")
            Thread.sleep(5)
        }
    }

    private fun listVm(): IndicatorViewModel {
        val baseUrl = checkNotNull(Session.parseBaseUrl(server.url("/").toString()))
        return IndicatorViewModel(AppContainer(server.url("/").toString()), Session(baseUrl, "ok.and-member"), FAMILY, PATIENT)
    }

    private fun awaitList(vm: IndicatorViewModel) = awaitUntil("分组列表加载完成") { !vm.state.value.loading }

    @Test // 关注一个未关注的分组：一次 POST 带幂等键；成功后按已关注排在前面
    fun following_an_unfollowed_group_posts_once_and_sorts_it_first() {
        pages.groupPages.addLast(groups(group("肌酐", "μmol/L"), group("血红蛋白", "g/L")))
        pages.follows.addLast(follow(name = "血红蛋白", unit = "g/L"))
        val vm = listVm()
        awaitList(vm)
        assertEquals(listOf("肌酐", "血红蛋白"), vm.state.value.groups.map { it.name })

        val hgb = vm.state.value.groups.first { it.name == "血红蛋白" }
        vm.toggleFollow(hgb)
        awaitUntil("关注成功") { vm.state.value.action.notice == IndicatorNotice.FOLLOWED }
        assertNull(vm.state.value.action.busyKey)
        assertEquals(listOf("血红蛋白", "肌酐"), vm.state.value.groups.map { it.name })
        val followed = vm.state.value.groups.first()
        assertTrue(followed.followedByCaller)
        assertEquals(FOLLOW_ID, followed.followId)
        assertNotNull(pages.followKeys.single())
        assertEquals("""{"name":"血红蛋白","unit":"g/L"}""", pages.followBodies.single())
    }

    @Test // 已关注的分组：只发取消，不再发关注（AC-620）
    fun a_followed_group_is_only_unfollowed() {
        pages.groupPages.addLast(groups(group("血红蛋白", "g/L", followed = true), group("肌酐", null)))
        pages.unfollows.addLast(json("""{"items":[]}"""))
        val vm = listVm()
        awaitList(vm)

        vm.toggleFollow(vm.state.value.groups.first { it.name == "血红蛋白" })
        awaitUntil("取消成功") { vm.state.value.action.notice == IndicatorNotice.UNFOLLOWED }
        assertEquals("DELETE $PATIENT/follows/$FOLLOW_ID", pages.requests.last())
        assertTrue(vm.state.value.groups.none { it.followedByCaller })
        // 没有关注项 id 却标为已关注：取消无从发起，也不发关注
        val broken = vm.state.value.groups.first().copy(followedByCaller = true, followId = null)
        vm.toggleFollow(broken)
        scheduler.runCurrent()
        assertEquals("只发过一次取消，没有发过关注", listOf("DELETE $PATIENT/follows/$FOLLOW_ID"), pages.requests.filter { it.startsWith("DELETE") || it.startsWith("POST") })
    }

    @Test // 409：本账号其实已关注（例如另一台设备上关注的）→ 不再发起关注，刷新后显示为已关注，不留错误
    fun a_conflict_refreshes_and_shows_the_server_state() {
        pages.groupPages.addLast(groups(group("血红蛋白", "g/L")))
        pages.follows.addLast(error(409, "STATE_CONFLICT"))
        pages.groupPages.addLast(groups(group("血红蛋白", "g/L", followed = true)))
        val vm = listVm()
        awaitList(vm)

        vm.toggleFollow(vm.state.value.groups.single())
        awaitUntil("已按服务端刷新为已关注") { vm.state.value.groups.single().followedByCaller && !vm.state.value.loading }
        assertNull(vm.state.value.action.actionError)
        assertNull(vm.state.value.action.notice)
        assertEquals(1, pages.requests.count { it.startsWith("POST") })
        assertEquals(2, pages.requests.count { it.startsWith("GET") })
    }

    @Test // 422：分组已没有已确认结果 → 提示后刷新，列表里不再有它，也不再提供关注
    fun an_invalid_group_is_gone_after_refresh() {
        pages.groupPages.addLast(groups(group("血红蛋白", "g/L"), group("肌酐", "μmol/L")))
        pages.follows.addLast(error(422, "VALIDATION_FAILED", """, "violations":[{"field":"name","reason":"invalid"}]"""))
        pages.groupPages.addLast(groups(group("肌酐", "μmol/L")))
        val vm = listVm()
        awaitList(vm)

        vm.toggleFollow(vm.state.value.groups.first { it.name == "血红蛋白" })
        awaitUntil("刷新后分组消失") { !vm.state.value.loading && vm.state.value.groups.size == 1 }
        assertEquals(IndicatorNotice.GONE, vm.state.value.action.notice)
        assertEquals("肌酐", vm.state.value.groups.single().name)
    }

    @Test // 结果未定（503）：可重试，重试用同一幂等键与同一载荷；放弃后不再重试
    fun an_unknown_outcome_is_retried_with_the_same_key() {
        pages.groupPages.addLast(groups(group("血红蛋白", null)))
        pages.follows.addLast(error(503, "SERVICE_UNAVAILABLE"))
        pages.follows.addLast(follow(name = "血红蛋白", unit = null))
        val vm = listVm()
        awaitList(vm)

        vm.toggleFollow(vm.state.value.groups.single())
        awaitUntil("标出可重试错误") { vm.state.value.action.actionError != null }
        assertTrue(vm.state.value.action.retryable)
        assertTrue(vm.state.value.action.actionError is ApiError.Unavailable)
        assertEquals("""{"name":"血红蛋白","unit":null}""", pages.followBodies.single())

        vm.retryAction()
        awaitUntil("重试成功") { vm.state.value.action.notice == IndicatorNotice.FOLLOWED }
        assertEquals(2, pages.followKeys.size)
        assertEquals(pages.followKeys[0], pages.followKeys[1])
        assertEquals(pages.followBodies[0], pages.followBodies[1])
        assertTrue(vm.state.value.groups.single().followedByCaller)
    }

    @Test // 取消失败（结果未定）：以服务端列表为准刷新；服务端仍标为已关注就保持已关注
    fun a_failed_unfollow_refreshes_from_the_server() {
        pages.groupPages.addLast(groups(group("血红蛋白", "g/L", followed = true)))
        pages.unfollows.addLast(error(503, "SERVICE_UNAVAILABLE"))
        pages.groupPages.addLast(groups(group("血红蛋白", "g/L", followed = true)))
        val vm = listVm()
        awaitList(vm)

        vm.toggleFollow(vm.state.value.groups.single())
        awaitUntil("刷新完成") { !vm.state.value.loading && vm.state.value.action.actionError != null && pages.requests.count { it.startsWith("GET") } == 2 }
        assertTrue(vm.state.value.groups.single().followedByCaller)
        assertTrue(vm.state.value.action.actionError is ApiError.Unavailable)
        assertEquals(1, pages.requests.count { it.startsWith("DELETE") })
    }

    // ---- 分组页 ----

    private fun groupVm(name: String = "血红蛋白", unit: String? = "g/L"): IndicatorGroupViewModel {
        val baseUrl = checkNotNull(Session.parseBaseUrl(server.url("/").toString()))
        return IndicatorGroupViewModel(AppContainer(server.url("/").toString()), Session(baseUrl, "ok.and-member"), FAMILY, PATIENT, name, unit)
    }

    @Test // 分组结果：日精度数值可画点并按日期升序；月 / 年 / 无日期 / 定性的按原因分组；来源页可点
    fun group_state_partitions_plottable_and_non_plottable_results() {
        val day = """{"precision":"day","value":"2025-10-24"}"""
        val later = """{"precision":"day","value":"2025-11-07"}"""
        val month = """{"precision":"month","value":"2025-09"}"""
        val year = """{"precision":"year","value":"2024"}"""
        pages.resultPages.addLast(
            results(
                "血红蛋白", "g/L", followed = false,
                result(2, "9.5", "9.5", later, true), result(1, "131", "131", day, true), result(3, "<5", null, day, false),
                result(4, "120", "120", month, false), result(5, "118", "118", year, false), result(6, "偏低", null, null, false),
            ),
        )
        val vm = groupVm()
        awaitUntil("结果加载完成") { !vm.state.value.loading }
        val state = vm.state.value
        assertEquals(listOf("131", "9.5"), state.plottable.map { it.value })
        assertEquals(listOf("<5"), state.nonPlottable[NonPlottableReason.QUALITATIVE]?.map { it.value })
        assertEquals(listOf("120"), state.nonPlottable[NonPlottableReason.MONTH]?.map { it.value })
        assertEquals(listOf("118"), state.nonPlottable[NonPlottableReason.YEAR]?.map { it.value })
        assertEquals(listOf("偏低"), state.nonPlottable[NonPlottableReason.NO_DATE]?.map { it.value })
        assertEquals(PartialDate("day", "2025-11-07"), state.results?.results?.first()?.observedOn)
    }

    @Test // 分组页关注：成功后标记为已关注；422 后没有结果，也不再提供关注
    fun group_page_follows_and_handles_a_gone_group() {
        pages.resultPages.addLast(results("血红蛋白", "g/L", followed = false, result(1, "131", "131", """{"precision":"day","value":"2025-10-24"}""", true)))
        pages.follows.addLast(follow(name = "血红蛋白", unit = "g/L"))
        val vm = groupVm()
        awaitUntil("结果加载完成") { !vm.state.value.loading }
        vm.toggleFollow()
        awaitUntil("关注成功") { vm.state.value.action.notice == IndicatorNotice.FOLLOWED }
        assertTrue(vm.state.value.results!!.followedByCaller)
        assertEquals(FOLLOW_ID, vm.state.value.results!!.followId)

        pages.resultPages.addLast(results("白细胞", "10^9/L", followed = false, result(1, "4", "4", """{"precision":"day","value":"2025-10-24"}""", true)))
        val other = groupVm("白细胞", "10^9/L")
        awaitUntil("第二个分组加载完成") { !other.state.value.loading }
        pages.follows.addLast(error(422, "VALIDATION_FAILED", """, "violations":[{"field":"unit","reason":"invalid"}]"""))
        other.toggleFollow()
        awaitUntil("分组已无结果") { other.state.value.action.notice == IndicatorNotice.GONE }
        assertNull(other.state.value.results)
        assertFalse(other.state.value.loading)
        // 没有结果时再点关注：不发请求
        other.toggleFollow()
        scheduler.runCurrent()
        assertEquals("没有结果时不再发关注", 2, pages.requests.count { it.startsWith("POST") })
    }
}
