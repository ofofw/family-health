package app.familyhealth.core

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

/**
 * 一次逻辑创建的状态机：一次提交对应一个幂等键。结果未定（网络失败、503、处理中）时保留该键，
 * retry() 用同一键、同一载荷重发，服务端重放原 201 而不会多建；被明确拒绝时键作废。
 * 请求内容在构造时固定：修改内容必须新建实例（新的逻辑创建、新的键）。
 */
class IdempotentCreate<Req, Res>(
    val request: Req,
    private val operation: String,
    private val scope: CoroutineScope,
    private val transmit: suspend (request: Req, idempotencyKey: String) -> Res,
) {
    sealed interface State<out R> {
        data object Idle : State<Nothing>
        data object Submitting : State<Nothing>

        data class Success<R>(val value: R) : State<R>

        /** 结果未定：同一幂等键保留，retry() 安全。 */
        data class Retryable(val error: ApiError) : State<Nothing>

        /** 被明确拒绝：幂等键作废；修改内容后重新提交必须新建实例。 */
        data class Rejected(val error: ApiError) : State<Nothing>
    }

    private val _state = MutableStateFlow<State<Res>>(State.Idle)
    val state: StateFlow<State<Res>> = _state.asStateFlow()
    private var key: String? = null
    private var job: Job? = null

    /** 只能从 Idle 或 Retryable 发起；成功后本实例不可再用（新内容 = 新实例），被拒绝后需先 abandon()。 */
    fun submit() {
        val current = _state.value
        if (current !is State.Idle && current !is State.Retryable) return
        val k = key ?: IdempotencyKeys.new(operation).also { key = it }
        _state.value = State.Submitting
        job = scope.launch {
            val next = try {
                State.Success(transmit(request, k))
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                val apiError = e.asApiError()
                if (apiError.outcomeUnknown) State.Retryable(apiError) else State.Rejected(apiError)
            }
            if (next !is State.Retryable) key = null
            _state.value = next
        }
    }

    /** 用同一幂等键与同一载荷重试；仅对 Retryable 有意义。 */
    fun retry() {
        if (_state.value is State.Retryable) submit()
    }

    /** 放弃这次逻辑创建（仅在 Retryable/Rejected 之后提供）。若服务端其实已创建，记录会出现在列表里，但不会被重复创建。 */
    fun abandon() {
        job?.cancel()
        key = null
        _state.value = State.Idle
    }

    private fun Throwable.asApiError(): ApiError = this as? ApiError ?: ApiError.BadResponse("未预料的错误: $this", this)
}
