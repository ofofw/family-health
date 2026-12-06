package app.familyhealth.android.ui.review

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import app.familyhealth.android.AppContainer
import app.familyhealth.core.ApiError
import app.familyhealth.core.ConfirmationItem
import app.familyhealth.core.DocumentApi
import app.familyhealth.core.FieldAction
import app.familyhealth.core.IdempotencyKeys
import app.familyhealth.core.IntakeDocument
import app.familyhealth.core.PartialDate
import app.familyhealth.core.ReviewDocument
import app.familyhealth.core.ReviewField
import app.familyhealth.core.Session
import app.familyhealth.core.Violation
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

private const val NAMES_PAGE_SIZE = 100
private const val POLL_INTERVAL_MS = 1500L
private const val MAX_POLLS = 40

private fun Throwable.asApiError(): ApiError = this as? ApiError ?: ApiError.BadResponse("未预料的错误: $this", this)

/** 读取本家庭全部成员称呼（id → 称呼），供列表与核对页把 patientId 翻译成名字；成员很多时分页读完。 */
private suspend fun loadPatientNames(container: AppContainer, session: Session, familyId: String): Map<String, String> {
    val names = linkedMapOf<String, String>()
    var cursor: String? = null
    do {
        val page = container.api(session).listPatients(familyId, cursor, NAMES_PAGE_SIZE)
        page.items.forEach { names[it.id] = it.displayName }
        cursor = page.nextCursor
    } while (cursor != null)
    return names
}

/** 称呼读不到不算失败：列表仍可核对，只是显示不出名字。 */
private suspend fun namesOrEmpty(container: AppContainer, session: Session, familyId: String): Map<String, String> =
    try {
        loadPatientNames(container, session, familyId)
    } catch (e: CancellationException) {
        throw e
    } catch (_: Exception) {
        emptyMap()
    }

// ---------------------------------------------------------------------------------------------
// 待核对列表（家庭级）
// ---------------------------------------------------------------------------------------------

data class ReviewQueueState(
    val loading: Boolean = true,
    val items: List<IntakeDocument> = emptyList(),
    val names: Map<String, String> = emptyMap(),
    val nextCursor: String? = null,
    val loadingMore: Boolean = false,
    val error: ApiError? = null,
    val moreError: ApiError? = null,
)

class ReviewQueueViewModel(private val container: AppContainer, private val session: Session, private val familyId: String) : ViewModel() {
    private val docs = DocumentApi(container.okHttpClient, session, familyId)
    private val _state = MutableStateFlow(ReviewQueueState())
    val state: StateFlow<ReviewQueueState> = _state.asStateFlow()
    private var job: Job? = null
    private var generation = 0 // 每次 refresh 递增；“加载更多”的回调只对发起时的那一代生效

    init {
        refresh()
    }

    fun refresh() {
        generation += 1
        job?.cancel()
        _state.value = _state.value.copy(loading = true, error = null, moreError = null)
        job = viewModelScope.launch {
            try {
                val names = namesOrEmpty(container, session, familyId)
                val page = docs.listNeedsReview(null)
                _state.value = ReviewQueueState(loading = false, items = page.items, names = names, nextCursor = page.nextCursor)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                _state.value = _state.value.copy(loading = false, error = e.asApiError())
            }
        }
    }

    fun loadMore() {
        val cursor = _state.value.nextCursor ?: return
        // 刷新进行中：列表与游标即将被整体替换，此时追加的页会混进新列表（界面刷新中不提供“加载更多”，这里再守一道）
        if (_state.value.loading || _state.value.loadingMore) return
        val started = generation
        _state.value = _state.value.copy(loadingMore = true, moreError = null)
        job = viewModelScope.launch {
            try {
                val page = docs.listNeedsReview(cursor)
                // 其间已开始刷新：丢弃这一页，不把旧游标的页追加进新列表
                if (started != generation) {
                    _state.value = _state.value.copy(loadingMore = false)
                    return@launch
                }
                // 同一份资料只出现一次（列表按 id 作键，重复会让列表崩溃）
                val fresh = page.items.filter { doc -> _state.value.items.none { it.id == doc.id } }
                _state.value = _state.value.copy(loadingMore = false, items = _state.value.items + fresh, nextCursor = page.nextCursor)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                _state.value = _state.value.copy(loadingMore = false, moreError = e.asApiError())
            }
        }
    }
}

// ---------------------------------------------------------------------------------------------
// 资料核对
// ---------------------------------------------------------------------------------------------

/** 核对页给家人的提示（文案在界面层）；重新加载或下一次操作时清空。 */
enum class ReviewNotice { CONFLICT, STATE_CONFLICT, REFRESH, GONE }

data class ReviewUiState(
    val loading: Boolean = true,
    val doc: ReviewDocument? = null,
    val error: ApiError? = null,
    val names: Map<String, String> = emptyMap(),
    val busy: Boolean = false,
    val notice: ReviewNotice? = null,
    val violations: List<Violation> = emptyList(),
    /** 最近一次操作的失败。[retryable]=结果未定的幂等操作（确认/驳回/识别）保留了原键与原请求，重试时原样重发。 */
    val actionError: ApiError? = null,
    val retryable: Boolean = false,
    /** 本次打开后有过成功的人工写入：返回时提醒来源页刷新。 */
    val changed: Boolean = false,
)

/** 一次待重放的幂等操作：同一个键 + 同一份请求。 */
private class PendingAction(val key: String, val run: suspend (String) -> Unit)

/**
 * 资料核对的状态机。原则：
 * - 页面展示的永远是服务端最新资料（每次写入后重新读取）；候选与已确认值分开展示，未确认数值不当事实。
 * - 字段修改带页面看到的版本（expectedVersion）：版本冲突/状态冲突/资料已不在 → 不写入，刷新后提示家人核对再操作。
 * - 确认/驳回/识别是幂等操作：结果未定（网络失败、503、处理中）时保留原键与原请求，由家人点“重试”原样重发。
 */
class ReviewViewModel(
    private val container: AppContainer,
    private val session: Session,
    private val familyId: String,
    private val documentId: String,
) : ViewModel() {
    private val api = DocumentApi(container.okHttpClient, session, familyId)
    private val _state = MutableStateFlow(ReviewUiState())
    val state: StateFlow<ReviewUiState> = _state.asStateFlow()
    private var loadJob: Job? = null
    private var pollJob: Job? = null
    private var polls = 0
    private var pending: PendingAction? = null
    /** 最近一次写入所依据的资料版本：只在服务端以字段校验拒绝（422）时保留，供随后的刷新判断前提是否已被别人改掉。 */
    private var basedOnVersion: Int? = null

    init {
        load()
    }

    fun load() {
        pollJob?.cancel()
        polls = 0
        _state.value = _state.value.copy(loading = true, error = null, notice = null, violations = emptyList())
        reload()
    }

    /** 识别进行中时静默轮询（最多 MAX_POLLS 次），不打断正在进行的核对。 */
    private fun schedulePoll(doc: ReviewDocument) {
        pollJob?.cancel()
        if (doc.recognitionStatus !in setOf("queued", "processing") || polls >= MAX_POLLS) return
        pollJob = viewModelScope.launch {
            delay(POLL_INTERVAL_MS)
            polls++
            reload(quiet = true)
        }
    }

    private fun reload(quiet: Boolean = false) {
        loadJob?.cancel()
        if (!quiet) _state.value = _state.value.copy(loading = true, error = null)
        loadJob = viewModelScope.launch {
            try {
                val doc = api.get(documentId)
                val names = _state.value.names.ifEmpty { namesOrEmpty(container, session, familyId) }
                // 动作被服务端按字段校验拒绝（422）而资料版本已前进：界面上的前提已被别人改掉（如候选已被采纳），按“刚被别人改过”提示更贴近事实
                val stale = basedOnVersion != null && doc.version != basedOnVersion
                basedOnVersion = null
                _state.value = _state.value.copy(
                    loading = false, doc = doc, error = null, names = names,
                    notice = if (stale) ReviewNotice.CONFLICT else _state.value.notice,
                    violations = if (stale) emptyList() else _state.value.violations,
                )
                schedulePoll(doc)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                // 静默轮询失败：保留已显示的内容，只在整页加载失败时清空
                _state.value = _state.value.copy(loading = false, doc = if (quiet) _state.value.doc else null, error = e.asApiError())
            }
        }
    }

    // ---- 字段（归属 / 日期 / 类型 / 医疗机构）：一次 PATCH，一个字段一个动作 ----

    fun accept(field: ReviewField) = patch(field, FieldAction.ACCEPT)
    fun dismissCandidate(field: ReviewField) = patch(field, FieldAction.DISMISS)
    fun setPatient(patientId: String) = patch(ReviewField.PATIENT, FieldAction.set(patientId))
    fun setDate(date: PartialDate) = patch(ReviewField.DATE, FieldAction.set(date))
    fun setType(type: String) = patch(ReviewField.TYPE, FieldAction.set(type))
    fun setInstitution(name: String) = patch(ReviewField.INSTITUTION, FieldAction.set(name))

    private fun patch(field: ReviewField, action: FieldAction) {
        val doc = _state.value.doc ?: return
        writePlain { api.patch(doc.id, doc.version, field to action) }
    }

    // ---- 观察值：确认（可带更正）/ 驳回 / 识别：幂等操作，键由这里持有 ----

    fun confirm(items: List<ConfirmationItem>) {
        if (items.isEmpty()) return
        writeIdempotent("confirmObservations") { key -> api.confirm(documentId, items, key) }
    }

    fun dismissObservation(observationId: String, expectedVersion: Int) =
        writeIdempotent("dismissObservation") { key -> api.dismiss(observationId, expectedVersion, key) }

    fun recognize() = writeIdempotent("requestRecognition") { key -> api.requestRecognition(documentId, key) }

    /** 重试结果未定的幂等操作：同键同请求。 */
    fun retryAction() {
        val p = pending ?: return
        write(idempotent = true, operation = null, key = p.key, action = p.run)
    }

    /** 放弃结果未定的操作（之后重新读取资料，看它是否其实已生效）。 */
    fun abandonAction() {
        if (_state.value.busy) return
        pending = null
        _state.value = _state.value.copy(actionError = null, retryable = false)
        reload(quiet = true)
    }

    /** 字段修改：无幂等键，以 expectedVersion 保证不覆盖别人的改动。 */
    private fun writePlain(action: suspend (String) -> Unit) = write(idempotent = false, operation = null, key = null, action = action)

    /** 幂等操作：新操作生成新键；重试沿用原键。 */
    private fun writeIdempotent(operation: String, key: String? = null, action: suspend (String) -> Unit) =
        write(idempotent = true, operation = operation, key = key, action = action)

    private fun write(idempotent: Boolean, operation: String?, key: String?, action: suspend (String) -> Unit) {
        val current = _state.value
        if (current.busy || current.loading || current.doc == null) return
        val retained = if (idempotent) key ?: pending?.key ?: IdempotencyKeys.new(checkNotNull(operation)) else ""
        if (idempotent) pending = PendingAction(retained, action)
        basedOnVersion = checkNotNull(current.doc).version
        _state.value = current.copy(busy = true, notice = null, violations = emptyList(), actionError = null, retryable = false)
        viewModelScope.launch {
            try {
                action(retained)
                pending = null
                basedOnVersion = null
                reload()
                _state.value = _state.value.copy(changed = true)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                handle(e.asApiError(), idempotent)
            } finally {
                _state.value = _state.value.copy(busy = false)
            }
        }
    }

    private fun handle(e: ApiError, idempotent: Boolean) {
        when {
            // 版本/状态冲突、资料已不在、字段前提不再成立：服务端没有写入，刷新到最新再让家人核对
            e is ApiError.VersionConflict -> { pending = null; basedOnVersion = null; refreshWith(ReviewNotice.CONFLICT) }
            e is ApiError.StateConflict -> { pending = null; basedOnVersion = null; refreshWith(ReviewNotice.STATE_CONFLICT) }
            e is ApiError.NotFound -> { pending = null; basedOnVersion = null; refreshWith(ReviewNotice.GONE) }
            // 服务端先做字段校验再比版本：保留动作所依据的版本，随后的刷新若发现版本已前进则改提示为“刚被别人改过”
            e is ApiError.Invalid -> { pending = null; refreshWith(null, e.violations) }
            // 幂等操作结果未定：保留原键与原请求，等家人重试或放弃
            idempotent && e.outcomeUnknown -> {
                basedOnVersion = null
                _state.value = _state.value.copy(actionError = e, retryable = true)
                reload(quiet = true)
            }
            // 字段修改结果未定：无法重放（无幂等键），刷新后由家人核对是否已生效
            e.outcomeUnknown -> { pending = null; basedOnVersion = null; refreshWith(ReviewNotice.REFRESH) }
            else -> { pending = null; basedOnVersion = null; refreshWith(null, actionError = e) }
        }
    }

    private fun refreshWith(notice: ReviewNotice?, violations: List<Violation> = emptyList(), actionError: ApiError? = null) {
        _state.value = _state.value.copy(notice = notice, violations = violations, actionError = actionError, retryable = false)
        reload(quiet = true)
    }
}
