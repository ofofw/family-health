package app.familyhealth.api

import app.familyhealth.core.ApiError
import app.familyhealth.core.PatientListController
import app.familyhealth.core.PatientPage
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException

/** 列表状态机：加载中 / 空数据 / 失败 / 翻页失败保留内容；晚到的旧响应不能覆盖新状态；外家庭条目整页拒收。 */
class PatientListControllerTest {
    private val familyA = "3f2a9c1e-7b4d-4e8a-9c2b-5d6e7f8a9b0c"
    private val familyB = "9b8c7d6e-5f4a-4b3c-8d2e-1f0a9b8c7d6e"
    private val scope = CoroutineScope(Dispatchers.Unconfined + Job())
    private val api = ScriptedApi()

    @Test
    fun initial_load_shows_loading_then_content() {
        val controller = PatientListController(api, familyA, scope)
        val pending = api.willReturnList()
        controller.refresh()
        assertTrue(controller.state.value.loading)
        assertTrue(controller.state.value.items.isEmpty())
        assertFalse("加载中不是空数据", controller.state.value.empty)

        pending.complete(PatientPage(items = listOf(patient(familyA)), nextCursor = "c1"))
        val state = controller.state.value
        assertFalse(state.loading)
        assertEquals(1, state.items.size)
        assertEquals("c1", state.nextCursor)
        assertNull(state.error)
        assertTrue(state.hasContent)
        assertEquals(Triple(familyA, null, 20), api.listCalls.single())
    }

    @Test
    fun empty_is_only_reported_after_a_successful_empty_page() {
        val controller = PatientListController(api, familyA, scope)
        val pending = api.willReturnList()
        controller.refresh()
        pending.complete(PatientPage(items = emptyList(), nextCursor = null))
        assertTrue(controller.state.value.empty)
        assertTrue(controller.state.value.items.isEmpty())
    }

    @Test
    fun network_failure_on_first_page_is_an_error_never_an_empty_list_and_retry_recovers() {
        val controller = PatientListController(api, familyA, scope)
        val failing = api.willReturnList()
        controller.refresh()
        failing.completeExceptionally(ApiError.Network(IOException("connection refused")))
        val failed = controller.state.value
        assertTrue(failed.error is ApiError.Network)
        assertFalse("网络错误不得呈现为“暂无档案”", failed.empty)
        assertFalse(failed.hasContent)

        val ok = api.willReturnList()
        controller.refresh()
        ok.complete(PatientPage(items = emptyList(), nextCursor = null))
        assertTrue(controller.state.value.empty)
        assertNull(controller.state.value.error)
    }

    @Test
    fun stale_response_from_an_earlier_refresh_cannot_overwrite_the_newest_one() {
        val controller = PatientListController(api, familyA, scope)
        val first = api.willReturnList()
        controller.refresh()
        val second = api.willReturnList()
        controller.refresh()
        second.complete(PatientPage(items = listOf(patient(familyA, displayName = "新")), nextCursor = null))
        first.complete(PatientPage(items = listOf(patient(familyA, displayName = "旧")), nextCursor = "old"))
        assertEquals(listOf("新"), controller.state.value.items.map { it.displayName })
        assertNull(controller.state.value.nextCursor)
    }

    @Test
    fun refresh_drops_in_flight_load_more_response() {
        val controller = PatientListController(api, familyA, scope)
        api.willReturnList().complete(PatientPage(items = listOf(patient(familyA, id = "p1")), nextCursor = "c1"))
        controller.refresh()
        val more = api.willReturnList()
        controller.loadMore()
        assertTrue(controller.state.value.loadingMore)
        assertEquals(Triple(familyA, "c1", 20), api.listCalls.last())

        api.willReturnList().complete(PatientPage(items = listOf(patient(familyA, id = "p9")), nextCursor = null))
        controller.refresh()
        more.complete(PatientPage(items = listOf(patient(familyA, id = "p2")), nextCursor = "c2"))
        assertEquals(listOf("p9"), controller.state.value.items.map { it.id })
        assertFalse(controller.state.value.loadingMore)
    }

    @Test
    fun load_more_failure_keeps_loaded_items_and_retries_with_the_same_cursor() {
        val controller = PatientListController(api, familyA, scope)
        api.willReturnList().complete(PatientPage(items = listOf(patient(familyA, id = "p1")), nextCursor = "c1"))
        controller.refresh()
        val more = api.willReturnList()
        controller.loadMore()
        more.completeExceptionally(ApiError.Network(IOException("timeout")))
        val state = controller.state.value
        assertEquals(listOf("p1"), state.items.map { it.id })
        assertEquals("c1", state.nextCursor)
        assertTrue(state.moreError is ApiError.Network)
        assertNull(state.error)
        assertTrue(state.hasContent)

        api.willReturnList().complete(PatientPage(items = listOf(patient(familyA, id = "p2")), nextCursor = null))
        controller.loadMore()
        val recovered = controller.state.value
        assertEquals(listOf("p1", "p2"), recovered.items.map { it.id })
        assertNull(recovered.moreError)
        assertNull(recovered.nextCursor)
        assertEquals(Triple(familyA, "c1", 20), api.listCalls.last())
    }

    @Test
    fun load_more_is_ignored_while_there_is_no_cursor_or_a_request_is_in_flight() {
        val controller = PatientListController(api, familyA, scope)
        controller.loadMore()
        assertEquals(0, api.listCalls.size)

        api.willReturnList().complete(PatientPage(items = listOf(patient(familyA)), nextCursor = "c1"))
        controller.refresh()
        val pending = api.willReturnList()
        controller.loadMore()
        controller.loadMore() // 进行中 → 忽略
        assertEquals(2, api.listCalls.size)
        pending.complete(PatientPage(items = emptyList(), nextCursor = "c2"))
        api.willReturnList().complete(PatientPage(items = emptyList(), nextCursor = null))
        controller.loadMore()
        assertEquals(Triple(familyA, "c2", 20), api.listCalls.last())
    }

    @Test
    fun items_of_another_family_reject_the_whole_page() {
        val controller = PatientListController(api, familyA, scope)
        val pending = api.willReturnList()
        controller.refresh()
        pending.complete(PatientPage(items = listOf(patient(familyA, id = "p1"), patient(familyB, id = "p2")), nextCursor = null))
        val state = controller.state.value
        assertTrue(state.error is ApiError.BadResponse)
        assertTrue("不得展示任何一条", state.items.isEmpty())
        assertFalse(state.empty)
    }

    @Test
    fun duplicate_ids_within_a_page_reject_the_whole_page() {
        val controller = PatientListController(api, familyA, scope)
        val pending = api.willReturnList()
        controller.refresh()
        pending.complete(PatientPage(items = listOf(patient(familyA, id = "p1"), patient(familyA, id = "p1")), nextCursor = null))
        val state = controller.state.value
        assertTrue("重复 ID 会让列表键冲突，整页拒收", state.error is ApiError.BadResponse)
        assertTrue(state.items.isEmpty())
        assertFalse(state.empty)
    }

    @Test
    fun next_page_repeating_an_already_loaded_id_is_a_load_more_error_that_keeps_the_loaded_items() {
        val controller = PatientListController(api, familyA, scope)
        val first = api.willReturnList()
        controller.refresh()
        first.complete(PatientPage(items = listOf(patient(familyA, id = "p1"), patient(familyA, id = "p2")), nextCursor = "c1"))
        val second = api.willReturnList()
        controller.loadMore()
        second.complete(PatientPage(items = listOf(patient(familyA, id = "p2"), patient(familyA, id = "p3")), nextCursor = "c2"))
        val state = controller.state.value
        assertTrue(state.moreError is ApiError.BadResponse)
        assertEquals(listOf("p1", "p2"), state.items.map { it.id })
        assertEquals("c1", state.nextCursor)
        assertFalse(state.loadingMore)
        // 重试沿用同一游标，仍可恢复
        val third = api.willReturnList()
        controller.loadMore()
        third.complete(PatientPage(items = listOf(patient(familyA, id = "p3")), nextCursor = null))
        assertEquals(listOf("p1", "p2", "p3"), controller.state.value.items.map { it.id })
        assertNull(controller.state.value.moreError)
    }

    @Test
    fun controllers_are_isolated_per_family() {
        val forA = PatientListController(api, familyA, scope)
        val forB = PatientListController(api, familyB, scope)
        val pendingA = api.willReturnList()
        forA.refresh()
        api.willReturnList().complete(PatientPage(items = listOf(patient(familyB, id = "b1")), nextCursor = null))
        forB.refresh()
        pendingA.complete(PatientPage(items = listOf(patient(familyA, id = "a1")), nextCursor = null))
        assertEquals(listOf("a1"), forA.state.value.items.map { it.id })
        assertEquals(listOf("b1"), forB.state.value.items.map { it.id })
        assertEquals(familyA, forA.state.value.items.single().familyId)
    }

    @Test
    fun page_size_outside_contract_is_rejected_up_front() {
        var thrown = false
        try {
            PatientListController(api, familyA, scope, pageSize = 101)
        } catch (e: IllegalArgumentException) {
            thrown = true
        }
        assertTrue(thrown)
    }
}
