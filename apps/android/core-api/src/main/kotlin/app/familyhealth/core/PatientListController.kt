package app.familyhealth.core

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * 某一家庭的档案列表状态。一个实例只服务一个 familyId：切换家庭必须换新实例，
 * 旧实例里晚到的响应只写回旧实例，不可能覆盖新家庭的页面。
 *
 * 页面状态分别表达：加载中、空数据、加载失败、已加载（可继续翻页；翻页失败保留已加载内容）。
 * 网络错误绝不能呈现为“暂无档案”：只有一次成功的首页响应返回空列表才是空数据。
 */
class PatientListController(
    private val api: FamilyApi,
    val familyId: String,
    private val scope: CoroutineScope,
    private val pageSize: Int = FamilyApi.DEFAULT_PAGE_SIZE,
) {
    data class State(
        val loading: Boolean = false,
        val items: List<Patient> = emptyList(),
        val nextCursor: String? = null,
        val loadingMore: Boolean = false,
        /** 首页从未成功或最近一次刷新失败：此时不展示列表，只展示失败与重试。 */
        val error: ApiError? = null,
        /** 翻页失败：已加载内容保留，可重试翻页或整页刷新。 */
        val moreError: ApiError? = null,
    ) {
        val empty: Boolean get() = !loading && error == null && items.isEmpty()
        val hasContent: Boolean get() = error == null && items.isNotEmpty()
    }

    private val _state = MutableStateFlow(State())
    val state: StateFlow<State> = _state.asStateFlow()
    private var generation = 0L
    private var pageJob: Job? = null

    init {
        require(pageSize in 1..100) { "pageSize 必须在 1..100" }
    }

    /** 从首页重新加载；进行中的请求作废，晚到的旧响应被丢弃。 */
    fun refresh() {
        val gen = ++generation
        pageJob?.cancel()
        _state.value = State(loading = true)
        pageJob = scope.launch {
            val next = try {
                fetch(null)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                State(error = e.asApiError())
            }
            if (gen == generation) _state.value = next
        }
    }

    /** 用上次返回的游标与相同页大小取下一页。 */
    fun loadMore() {
        val current = _state.value
        val cursor = current.nextCursor ?: return
        if (current.loading || current.loadingMore) return
        val gen = generation
        _state.value = current.copy(loadingMore = true, moreError = null)
        pageJob = scope.launch {
            val next = try {
                fetch(cursor)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                current.copy(loadingMore = false, moreError = e.asApiError())
            }
            if (gen == generation) _state.value = next
        }
    }

    private suspend fun fetch(cursor: String?): State {
        val page = api.listPatients(familyId, cursor, pageSize)
        // 客户端复核 AC-004：每一项都必须属于路径家庭，否则整页拒收（不展示任何一项）
        val foreign = page.items.count { it.familyId != familyId }
        if (foreign > 0) throw ApiError.BadResponse("列表返回了 $foreign 项其他家庭的档案")
        // 同一页或跨页出现重复 ID 会让列表键冲突；按契约这不是可展示的页面
        val current = _state.value
        val seen = current.items.asSequence().map { it.id }.toMutableSet()
        page.items.forEach { if (!seen.add(it.id)) throw ApiError.BadResponse("列表返回了重复的档案 ID") }
        return State(
            items = if (cursor == null) page.items else current.items + page.items,
            nextCursor = page.nextCursor,
        )
    }

    private fun Throwable.asApiError(): ApiError = this as? ApiError ?: ApiError.BadResponse("未预料的错误: $this", this)
}
