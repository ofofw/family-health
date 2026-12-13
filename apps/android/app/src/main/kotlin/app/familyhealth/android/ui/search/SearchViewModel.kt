package app.familyhealth.android.ui.search

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import app.familyhealth.android.AppContainer
import app.familyhealth.core.ApiError
import app.familyhealth.core.DocumentApi
import app.familyhealth.core.InputValidation
import app.familyhealth.core.IntakeDocument
import app.familyhealth.core.SearchQuery
import app.familyhealth.core.Session
import app.familyhealth.core.Violation
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

/** 关键词每敲一个字都可能变化：停顿这么久再发请求，避免每个字符一次查询（AC-618）。 */
const val KEYWORD_DEBOUNCE_MS = 300L

private const val NAMES_PAGE_SIZE = 100

private fun Throwable.asApiError(): ApiError = this as? ApiError ?: ApiError.BadResponse("未预料的错误: $this", this)

/** 读不到称呼不算失败：全家搜索的行只是显示不出成员名。 */
private suspend fun namesOrEmpty(container: AppContainer, session: Session, familyId: String): Map<String, String> =
    try {
        val names = linkedMapOf<String, String>()
        var cursor: String? = null
        do {
            val page = container.api(session).listPatients(familyId, cursor, NAMES_PAGE_SIZE)
            page.items.forEach { names[it.id] = it.displayName }
            cursor = page.nextCursor
        } while (cursor != null)
        names
    } catch (e: CancellationException) {
        throw e
    } catch (_: Exception) {
        emptyMap()
    }

/**
 * 查报告 / 全家搜索的界面状态。[error] 为最近一次查询的失败（404 时列表与命中片段已清空）；[violations] 是本地校验
 * 不通过的搜索条件（此时不发请求、也不显示与条件不符的旧结果）。
 */
data class SearchState(
    val query: SearchQuery = SearchQuery(),
    val loading: Boolean = true,
    val items: List<IntakeDocument> = emptyList(),
    val names: Map<String, String> = emptyMap(),
    val nextCursor: String? = null,
    val loadingMore: Boolean = false,
    val error: ApiError? = null,
    val moreError: ApiError? = null,
    val violations: List<Violation> = emptyList(),
)

class SearchViewModel(
    private val container: AppContainer,
    session: Session,
    familyId: String,
    /** 固定成员的“查报告”；null 为全家搜索（结果含待归档资料）。 */
    val patientId: String?,
) : ViewModel() {
    private val docs = DocumentApi(container.okHttpClient, session, familyId)
    private val _state = MutableStateFlow(SearchState())
    val state: StateFlow<SearchState> = _state.asStateFlow()
    private var job: Job? = null
    private var generation = 0 // 每次查询递增；晚于新查询返回的旧响应按代数丢弃（AC-618）
    private var names: Map<String, String> = emptyMap()

    init {
        viewModelScope.launch {
            if (patientId == null) names = namesOrEmpty(container, session, familyId)
            search(delayMs = 0, keepItemsOnError = false)
        }
    }

    /** 条件变化：关键词变化时稍等片刻再查（可能还在输入），类型 / 日期 / 重复资料变化立即查。 */
    fun update(query: SearchQuery) {
        val current = _state.value
        if (query == current.query) return
        val keywordChanged = query.keyword != current.query.keyword
        _state.value = current.copy(query = query, violations = InputValidation.search(query))
        if (_state.value.violations.isNotEmpty()) {
            // 条件不满足契约：不发请求；旧结果与新条件不符，清掉
            generation += 1
            job?.cancel()
            _state.value = _state.value.copy(loading = false, items = emptyList(), nextCursor = null, error = null, moreError = null)
            return
        }
        search(if (keywordChanged) KEYWORD_DEBOUNCE_MS else 0L, keepItemsOnError = false)
    }

    fun retry() = search(0L, keepItemsOnError = false)

    /** 从资料页返回时静默刷新：不显示整页加载态，失败时保留原列表只给错误行，滚动位置不丢（AC-616）。 */
    fun refreshInPlace() {
        if (!_state.value.loading) search(0L, keepItemsOnError = true)
    }

    private fun search(delayMs: Long, keepItemsOnError: Boolean) {
        generation += 1
        val started = generation
        job?.cancel()
        val query = _state.value.query
        _state.value = _state.value.copy(loading = true, error = null, moreError = null)
        job = viewModelScope.launch {
            try {
                if (delayMs > 0) delay(delayMs)
                val page = docs.search(patientId, query, null)
                // 其间又改了条件：这是旧条件的响应，丢弃
                if (started != generation) return@launch
                _state.value = _state.value.copy(loading = false, items = page.items, nextCursor = page.nextCursor, names = names, error = null)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                if (started != generation) return@launch
                val error = e.asApiError()
                _state.value = when {
                    // 404：家庭不存在或当前账号无资格，列表与命中片段一并清空，不再显示任何资料（AC-618）
                    error is ApiError.NotFound -> SearchState(query = query, loading = false, error = error, names = names)
                    keepItemsOnError -> _state.value.copy(loading = false, error = error)
                    else -> _state.value.copy(loading = false, items = emptyList(), nextCursor = null, error = error)
                }
            }
        }
    }

    fun loadMore() {
        val cursor = _state.value.nextCursor ?: return
        val current = _state.value
        if (current.loading || current.loadingMore || current.violations.isNotEmpty()) return
        val started = generation
        val query = current.query
        _state.value = current.copy(loadingMore = true, moreError = null)
        job = viewModelScope.launch {
            try {
                val page = docs.search(patientId, query, cursor)
                // 其间已开始新查询：丢弃这一页，不把旧条件的页追加进新列表
                if (started != generation) {
                    _state.value = _state.value.copy(loadingMore = false)
                    return@launch
                }
                // 同一份资料只出现一次（列表按 id 作键）
                val fresh = page.items.filter { doc -> _state.value.items.none { it.id == doc.id } }
                _state.value = _state.value.copy(loadingMore = false, items = _state.value.items + fresh, nextCursor = page.nextCursor)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                if (started != generation) return@launch
                _state.value = _state.value.copy(loadingMore = false, moreError = e.asApiError())
            }
        }
    }
}
