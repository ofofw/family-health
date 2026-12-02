package app.familyhealth.api

import app.familyhealth.core.ApiError
import app.familyhealth.core.IdempotentCreate
import app.familyhealth.core.IdempotencyKeys
import app.familyhealth.core.Patient
import app.familyhealth.core.PatientCreateRequest
import app.familyhealth.core.Violation
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException

/**
 * 一次逻辑创建一个幂等键：结果未定时重试复用同一键与同一载荷；被拒绝后键作废；成功后实例不可再用。
 * 传输在提交时同步进入并挂起，测试逐次取走应答并决定结果，每步推进调度器后断言状态。
 */
@OptIn(ExperimentalCoroutinesApi::class) // UnconfinedTestDispatcher 属实验性 API（版本已锁定）
class IdempotentCreateTest {
    private val dispatcher = UnconfinedTestDispatcher()
    private val scope = CoroutineScope(dispatcher + Job())
    private val familyId = "3f2a9c1e-7b4d-4e8a-9c2b-5d6e7f8a9b0c"

    private class Recorder {
        val attempts = mutableListOf<Pair<PatientCreateRequest, String>>()
        private val pending = ArrayDeque<CompletableDeferred<Patient>>()

        suspend fun transmit(request: PatientCreateRequest, key: String): Patient {
            attempts += request to key
            val answer = CompletableDeferred<Patient>()
            pending.addLast(answer)
            return answer.await()
        }

        /** 这次提交挂起的应答；提交没有发出请求时响亮失败（不会静默补一个）。 */
        fun next(): CompletableDeferred<Patient> = pending.removeFirst()
    }

    private fun settle() = dispatcher.scheduler.advanceUntilIdle()

    private fun create(recorder: Recorder, request: PatientCreateRequest = PatientCreateRequest("小宝")) =
        IdempotentCreate(request, "createPatient", scope, recorder::transmit)

    private fun submitAndFail(error: ApiError): Pair<IdempotentCreate<PatientCreateRequest, Patient>, Recorder> {
        val recorder = Recorder()
        val create = create(recorder)
        create.submit()
        recorder.next().completeExceptionally(error)
        settle()
        return create to recorder
    }

    @Test
    fun unknown_outcome_keeps_the_key_and_retry_resends_identical_request() {
        val recorder = Recorder()
        val create = create(recorder)
        create.submit()
        assertTrue(create.state.value is IdempotentCreate.State.Submitting)
        recorder.next().completeExceptionally(ApiError.Network(IOException("timeout")))
        settle()
        val retryable = create.state.value as IdempotentCreate.State.Retryable
        assertTrue(retryable.error.outcomeUnknown)

        create.retry()
        assertEquals(2, recorder.attempts.size)
        assertEquals("重试必须同载荷", recorder.attempts[0].first, recorder.attempts[1].first)
        assertEquals("重试必须同幂等键", recorder.attempts[0].second, recorder.attempts[1].second)
        assertTrue(IdempotencyKeys.isValid(recorder.attempts[0].second))

        recorder.next().complete(patient(familyId, displayName = "小宝"))
        settle()
        val success = create.state.value as IdempotentCreate.State.Success
        assertEquals("小宝", success.value.displayName)
    }

    @Test
    fun service_unavailable_and_in_progress_are_retryable_but_rejections_are_not() {
        listOf(
            ApiError.Unavailable("r1"),
            ApiError.InProgress(2, "r2"),
            ApiError.Network(IOException("reset")),
        ).forEach { error ->
            val (create, recorder) = submitAndFail(error)
            assertTrue(" $error", create.state.value is IdempotentCreate.State.Retryable)
            create.abandon()
            settle()
            assertEquals(IdempotentCreate.State.Idle, create.state.value)
            // 放弃后重提是新的逻辑创建：新键
            create.submit()
            recorder.next().complete(patient(familyId))
            settle()
            assertTrue(create.state.value is IdempotentCreate.State.Success)
            assertEquals(2, recorder.attempts.size)
            assertNotEquals(recorder.attempts[0].second, recorder.attempts[1].second)
        }
        listOf(
            ApiError.Unauthenticated("r3"),
            ApiError.NotFound("r4"),
            ApiError.Invalid(listOf(Violation("displayName", "required")), "r5"),
            ApiError.MalformedRequest("r6"),
            ApiError.IdempotencyConflict("r7"),
            ApiError.Unexpected(500, "r8"),
            ApiError.BadResponse("bad"),
            ApiError.Unexpected(418, "r9"),
        ).forEach { error ->
            val (create, _) = submitAndFail(error)
            assertTrue(" $error", create.state.value is IdempotentCreate.State.Rejected)
            assertFalse(" $error", error.outcomeUnknown)
        }
    }

    @Test
    fun after_rejection_a_new_logical_create_gets_a_fresh_key() {
        val recorder = Recorder()
        val first = create(recorder, PatientCreateRequest(""))
        first.submit()
        recorder.next().completeExceptionally(ApiError.Invalid(listOf(Violation("displayName", "required")), "r"))
        settle()
        assertTrue(first.state.value is IdempotentCreate.State.Rejected)
        first.retry() // 对被拒绝的提交无效
        first.submit() // 被拒绝后也不能直接再发
        settle()
        assertEquals(1, recorder.attempts.size)

        first.abandon()
        val second = create(recorder, PatientCreateRequest("小宝"))
        second.submit()
        recorder.next().complete(patient(familyId))
        settle()
        assertTrue(second.state.value is IdempotentCreate.State.Success)
        assertEquals(2, recorder.attempts.size)
        assertNotEquals(recorder.attempts[0].second, recorder.attempts[1].second)
    }

    @Test
    fun submit_is_ignored_while_submitting_and_after_success() {
        val recorder = Recorder()
        val create = create(recorder)
        create.submit()
        create.submit()
        create.submit()
        assertEquals(1, recorder.attempts.size)
        recorder.next().complete(patient(familyId))
        settle()
        create.submit() // 成功之后同一实例不得再发（避免界面误触造成重复建档）
        assertEquals(1, recorder.attempts.size)
        assertEquals(IdempotentCreate.State.Success::class, create.state.value::class)
    }

    @Test
    fun request_is_fixed_at_construction_and_key_is_opaque_to_the_caller() {
        val recorder = Recorder()
        val request = PatientCreateRequest("小宝", "2018-05-06")
        val create = create(recorder, request)
        create.submit()
        assertEquals(request, recorder.attempts.single().first)
        assertTrue(IdempotencyKeys.isValid(recorder.attempts.single().second))
        recorder.next().complete(patient(familyId))
    }
}
