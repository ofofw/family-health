package app.familyhealth.android.ui

import androidx.compose.runtime.Composable
import androidx.compose.runtime.State
import androidx.compose.runtime.getValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.familyhealth.core.IdempotentCreate
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * ViewModel 里“当前这一次逻辑创建”的可观察句柄。
 * 必须是可观察状态：提交之后界面要立刻读到它，才能切到“提交中”并禁用创建按钮。
 * 如果只是普通属性，界面仍停在“空闲”、按钮仍可点，再点一次就会换一个新的幂等键，
 * 服务端把它当成另一次创建而多建一条档案。
 */
class CurrentCreate<Req, Res> {
    private val current = MutableStateFlow<IdempotentCreate<Req, Res>?>(null)

    /** 当前这次逻辑创建；null 表示空闲（从未发起，或已放弃）。 */
    val attempt: StateFlow<IdempotentCreate<Req, Res>?> = current.asStateFlow()

    /**
     * 发起一次新的逻辑创建（新的幂等键）。上一次还没放弃时不起新的那一次，返回 false。
     * 界面在有进行中的创建时必须禁用创建按钮；万一同一帧内又点了一次，被忽略的那一下既不会多建档案，也不会崩溃。
     */
    fun start(request: Req, operation: String, scope: CoroutineScope, transmit: suspend (request: Req, idempotencyKey: String) -> Res): Boolean {
        if (current.value != null) return false
        val created = IdempotentCreate(request, operation, scope, transmit)
        current.value = created
        created.submit()
        return true
    }

    /** 结果未定时用同一幂等键、同一载荷重试。 */
    fun retry() = current.value?.retry()

    /** 放弃这一次：恢复空闲，之后可以发起一次新的逻辑创建。 */
    fun abandon() {
        current.value?.abandon()
        current.value = null
    }
}

/** 界面读取当前这次创建的状态；没有进行中的创建时为空闲。 */
@Composable
fun <Res> CurrentCreate<*, Res>.collectStatus(): State<IdempotentCreate.State<Res>> {
    val running by attempt.collectAsStateWithLifecycle()
    return (running?.state ?: idleCreateStatus<Res>()).collectAsStateWithLifecycle()
}
