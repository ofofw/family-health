package app.familyhealth.android.ui

import app.familyhealth.core.ApiError
import app.familyhealth.core.IdempotentCreate
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.awaitCancellation
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotSame
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException

/**
 * 回归：创建句柄必须是可观察的。曾经它只是 ViewModel 的普通属性，界面提交后仍停在“空闲”、
 * 创建按钮保持可点；再点一次会换一个新的幂等键，服务端多建一条档案。
 */
class CurrentCreateTest {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Unconfined)

    @Test // 提交后立即可观察到这次创建，且状态是提交中
    fun submit_is_observable_immediately_as_submitting() {
        val create = CurrentCreate<String, String>()
        assertNull(create.attempt.value)

        create.start("请求", "createPatient", scope) { _, _ -> awaitCancellation() }

        val running = create.attempt.value
        assertTrue(running != null)
        assertSame(IdempotentCreate.State.Submitting, running!!.state.value)
    }

    @Test // 上一次尚未放弃时再发起会被忽略（否则会换新的幂等键多建一条），也不抛异常
    fun another_create_is_ignored_while_previous_is_not_abandoned() {
        var secondTransmits = 0
        val create = CurrentCreate<String, String>()
        create.start("请求", "createPatient", scope) { _, _ -> awaitCancellation() }
        val first = create.attempt.value

        val started = create.start("再点一次", "createPatient", scope) { _, _ -> secondTransmits++; "完成" }

        assertFalse(started)
        assertEquals(0, secondTransmits)
        assertSame(first, create.attempt.value)
        assertSame(IdempotentCreate.State.Submitting, first!!.state.value)
    }

    @Test // 结果未定时重试沿用同一次创建和同一个幂等键
    fun retry_reuses_the_same_create_and_idempotency_key() {
        var calls = 0
        val keys = mutableListOf<String>()
        val create = CurrentCreate<String, String>()
        create.start("请求", "createPatient", scope) { _, key ->
            keys += key
            if (++calls == 1) throw ApiError.Network(IOException("断网")) else "完成"
        }
        val first = create.attempt.value!!
        assertSame(IdempotentCreate.State.Retryable::class.java, first.state.value.javaClass)

        create.retry()

        assertEquals(2, calls)
        assertEquals(2, keys.size)
        assertEquals(keys[0], keys[1])
        assertSame(first, create.attempt.value)
        assertEquals(IdempotentCreate.State.Success("完成"), first.state.value)
    }

    @Test // 放弃后恢复空闲，并可发起新的创建
    fun abandon_restores_idle_and_allows_a_new_create() {
        val create = CurrentCreate<String, String>()
        create.start("请求", "createPatient", scope) { _, _ -> awaitCancellation() }
        val first = create.attempt.value!!

        create.abandon()

        assertNull(create.attempt.value)
        assertSame(IdempotentCreate.State.Idle, first.state.value)

        create.start("新内容", "createPatient", scope) { _, _ -> "完成" }
        assertNotSame(first, create.attempt.value)
        assertEquals(IdempotentCreate.State.Success("完成"), create.attempt.value!!.state.value)
    }
}
