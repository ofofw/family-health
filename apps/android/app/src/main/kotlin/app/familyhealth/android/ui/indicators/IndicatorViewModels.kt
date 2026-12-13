package app.familyhealth.android.ui.indicators

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import app.familyhealth.android.AppContainer
import app.familyhealth.core.ApiError
import app.familyhealth.core.DocumentApi
import app.familyhealth.core.Follow
import app.familyhealth.core.IdempotentCreate
import app.familyhealth.core.IndicatorGroup
import app.familyhealth.core.IndicatorResult
import app.familyhealth.core.IndicatorResults
import app.familyhealth.core.Session
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

private const val GROUPS_PAGE_SIZE = 100

private fun Throwable.asApiError(): ApiError = this as? ApiError ?: ApiError.BadResponse("未预料的错误: $this", this)

/** 分组的稳定键：项目名 + 单位（单位不同就是不同分组）。 */
internal fun groupKey(name: String, unit: String?): String = "$name\u0000${unit ?: ""}"
internal fun IndicatorGroup.key() = groupKey(name, unit)

/** 关注/取消关注之后给家人的提示（文案在界面层）。 */
enum class IndicatorNotice { FOLLOWED, UNFOLLOWED, GONE }

/**
 * 关注操作的状态，列表页与分组页共用：busy 表示某个分组正在关注/取消；actionError 是失败结果，retryable 时可用同一幂等键重试。
 */
data class FollowActionState(
    val busyKey: String? = null,
    val actionError: ApiError? = null,
    val retryable: Boolean = false,
    val notice: IndicatorNotice? = null,
)

/** 指标分组列表：[groups] 已关注的在前（关注项是当前账号自己的，DEC-026），其余按项目名；没有已确认结果时为空列表。 */
data class IndicatorListState(
    val loading: Boolean = true,
    val groups: List<IndicatorGroup> = emptyList(),
    val error: ApiError? = null,
    val action: FollowActionState = FollowActionState(),
)

/**
 * 关注一个分组的动作（幂等创建）：同一分组一次逻辑创建一个幂等键；结果未定用同一键重试；被拒绝时键作废。
 * 列表页与分组页各自持有一个实例（同一页面同一时刻只关注一个分组）。
 */
private class FollowAction(private val scope: kotlinx.coroutines.CoroutineScope) {
    private var create: IdempotentCreate<IndicatorGroup, Follow>? = null
    private var job: Job? = null

    fun submit(group: IndicatorGroup, docs: DocumentApi, patientId: String, onState: (FollowActionState) -> Unit, onFollowed: (Follow) -> Unit, onGone: () -> Unit, onAlreadyFollowed: () -> Unit) {
        create?.abandon()
        val c = IdempotentCreate(group, "followIndicator", scope) { g, k -> docs.followIndicator(patientId, g.name, g.unit, k) }
        create = c
        job?.cancel()
        job = scope.launch {
            c.state.collect { s ->
                when (s) {
                    is IdempotentCreate.State.Idle -> Unit
                    is IdempotentCreate.State.Submitting -> onState(FollowActionState(busyKey = group.key()))
                    is IdempotentCreate.State.Success -> {
                        onState(FollowActionState(notice = IndicatorNotice.FOLLOWED))
                        create = null
                        onFollowed(s.value)
                    }
                    is IdempotentCreate.State.Retryable -> onState(FollowActionState(actionError = s.error, retryable = true))
                    is IdempotentCreate.State.Rejected -> {
                        create = null
                        when (s.error) {
                            // 已被本账号关注（例如在另一台设备上关注的）：不再发起关注，刷新后显示为已关注（AC-620）
                            is ApiError.StateConflict -> { onState(FollowActionState()); onAlreadyFollowed() }
                            // 分组已没有已确认结果：列表刷新后不再提供这个分组
                            is ApiError.Invalid -> { onState(FollowActionState(notice = IndicatorNotice.GONE)); onGone() }
                            else -> onState(FollowActionState(actionError = s.error))
                        }
                    }
                }
            }
        }
        c.submit()
    }

    fun retry() = create?.retry()

    fun abandon() {
        create?.abandon()
        create = null
    }
}

class IndicatorViewModel(private val container: AppContainer, session: Session, familyId: String, private val patientId: String) : ViewModel() {
    private val docs = DocumentApi(container.okHttpClient, session, familyId)
    private val _state = MutableStateFlow(IndicatorListState())
    val state: StateFlow<IndicatorListState> = _state.asStateFlow()
    private var job: Job? = null
    private var generation = 0
    private val action = FollowAction(viewModelScope)

    init {
        refresh()
    }

    /** 读完全部分组页；晚于新一次刷新返回的旧结果按代数丢弃。 */
    fun refresh() {
        generation += 1
        val started = generation
        job?.cancel()
        _state.value = _state.value.copy(loading = true, error = null)
        job = viewModelScope.launch {
            try {
                val groups = ArrayList<IndicatorGroup>()
                var cursor: String? = null
                do {
                    val page = docs.listIndicators(patientId, cursor)
                    groups += page.items
                    cursor = page.nextCursor
                } while (cursor != null)
                if (started != generation) return@launch
                _state.value = _state.value.copy(loading = false, groups = sort(groups), error = null)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                if (started != generation) return@launch
                _state.value = _state.value.copy(loading = false, error = e.asApiError())
            }
        }
    }

    /** 关注或取消关注：已关注的分组只发取消，不再发起关注（AC-620）；同一时刻只处理一个分组。 */
    fun toggleFollow(group: IndicatorGroup) {
        if (_state.value.action.busyKey != null) return
        _state.value = _state.value.copy(action = FollowActionState())
        if (group.followedByCaller) unfollow(group) else action.submit(group, docs, patientId, ::onAction, { follow -> onFollowed(follow) }, { refresh() }, { refresh() })
    }

    fun retryAction() = action.retry()

    fun abandonAction() {
        action.abandon()
        _state.value = _state.value.copy(action = FollowActionState())
    }

    private fun onAction(value: FollowActionState) {
        _state.value = _state.value.copy(action = value)
    }

    private fun onFollowed(follow: Follow) {
        _state.value = _state.value.copy(groups = sort(_state.value.groups.map {
            if (it.key() == groupKey(follow.name, follow.unit)) it.copy(followedByCaller = true, followId = follow.id) else it
        }))
    }

    /** 取消关注不是幂等创建：结果未定（网络失败）时列表以服务端为准，重新读取关注状态。 */
    private fun unfollow(group: IndicatorGroup) {
        val followId = group.followId ?: return
        _state.value = _state.value.copy(action = FollowActionState(busyKey = group.key()))
        viewModelScope.launch {
            try {
                docs.unfollowIndicator(patientId, followId)
                _state.value = _state.value.copy(
                    action = FollowActionState(notice = IndicatorNotice.UNFOLLOWED),
                    groups = sort(_state.value.groups.map { if (it.key() == group.key()) it.copy(followedByCaller = false, followId = null) else it }),
                )
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                val error = e.asApiError()
                _state.value = _state.value.copy(action = FollowActionState(actionError = error))
                // 404：这项关注已不属于本账号（或已取消）；其他失败结果未定：都以服务端列表为准
                refresh()
            }
        }
    }

    private fun sort(groups: List<IndicatorGroup>): List<IndicatorGroup> =
        groups.sortedWith(compareByDescending<IndicatorGroup> { it.followedByCaller }.thenBy { it.name }.thenBy { it.unit ?: "" })
}

// ---------------------------------------------------------------------------------------------
// 一个指标分组的结果
// ---------------------------------------------------------------------------------------------

/** 不能比较的结果按原因分组列出（不画点、不连线）。 */
enum class NonPlottableReason { QUALITATIVE, MONTH, YEAR, NO_DATE }

fun IndicatorResult.nonPlottableReason(): NonPlottableReason {
    val date = observedOn ?: return NonPlottableReason.NO_DATE
    return when (date.precision) {
        "month" -> NonPlottableReason.MONTH
        "year" -> NonPlottableReason.YEAR
        else -> NonPlottableReason.QUALITATIVE
    }
}

data class IndicatorGroupState(
    val loading: Boolean = true,
    val results: IndicatorResults? = null,
    val error: ApiError? = null,
    val action: FollowActionState = FollowActionState(),
) {
    /** 可画点的结果（日精度 + 数值），按检查日期升序；同一天的多条按原顺序。 */
    val plottable: List<IndicatorResult> get() = results?.results?.filter { it.plottable }?.sortedBy { it.observedOn?.value } ?: emptyList()

    /** 不能比较的结果按原因分组，组内保持服务端顺序。 */
    val nonPlottable: Map<NonPlottableReason, List<IndicatorResult>>
        get() = results?.results?.filterNot { it.plottable }?.groupBy { it.nonPlottableReason() } ?: emptyMap()
}

class IndicatorGroupViewModel(
    private val container: AppContainer,
    session: Session,
    familyId: String,
    private val patientId: String,
    val name: String,
    val unit: String?,
) : ViewModel() {
    private val docs = DocumentApi(container.okHttpClient, session, familyId)
    private val _state = MutableStateFlow(IndicatorGroupState())
    val state: StateFlow<IndicatorGroupState> = _state.asStateFlow()
    private var job: Job? = null
    private var generation = 0
    private val action = FollowAction(viewModelScope)

    init {
        load()
    }

    fun load() {
        generation += 1
        val started = generation
        job?.cancel()
        _state.value = _state.value.copy(loading = true, error = null)
        job = viewModelScope.launch {
            try {
                val results = docs.indicatorResults(patientId, name, unit)
                if (started != generation) return@launch
                _state.value = _state.value.copy(loading = false, results = results, error = null)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                if (started != generation) return@launch
                _state.value = _state.value.copy(loading = false, results = null, error = e.asApiError())
            }
        }
    }

    fun toggleFollow() {
        val current = _state.value.results ?: return
        if (_state.value.action.busyKey != null) return
        _state.value = _state.value.copy(action = FollowActionState())
        val group = IndicatorGroup(name = current.name, unit = current.unit, resultCount = current.results.size, followedByCaller = current.followedByCaller, followId = current.followId)
        if (group.followedByCaller) {
            val followId = group.followId ?: return
            _state.value = _state.value.copy(action = FollowActionState(busyKey = group.key()))
            viewModelScope.launch {
                try {
                    docs.unfollowIndicator(patientId, followId)
                    _state.value = _state.value.copy(results = current.copy(followedByCaller = false, followId = null), action = FollowActionState(notice = IndicatorNotice.UNFOLLOWED))
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Throwable) {
                    _state.value = _state.value.copy(action = FollowActionState(actionError = e.asApiError()))
                    load()
                }
            }
        } else {
            action.submit(group, docs, patientId, { _state.value = _state.value.copy(action = it) },
                { follow -> _state.value = _state.value.copy(results = current.copy(followedByCaller = true, followId = follow.id)) },
                { _state.value = _state.value.copy(loading = false, results = null, action = FollowActionState(notice = IndicatorNotice.GONE)) },
                { load() })
        }
    }

    fun retryAction() = action.retry()

    fun abandonAction() {
        action.abandon()
        _state.value = _state.value.copy(action = FollowActionState())
    }
}
