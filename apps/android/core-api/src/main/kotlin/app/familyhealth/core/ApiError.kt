package app.familyhealth.core

/**
 * 契约统一错误在客户端的表示。分类只依据 HTTP 状态与 Error.code：
 * 404 不区分“不存在”与“无资格”（AC-005），客户端不得尝试区分，也不向用户展示服务端 message 以外的推断。
 */
sealed class ApiError(detail: String, cause: Throwable? = null) : Exception(detail, cause) {
    /** 服务端关联标识；网络层失败与无法解析的响应没有。 */
    abstract val requestId: String?

    /** 401：凭证缺失、错误、过期或已撤销。 */
    class Unauthenticated(override val requestId: String?) : ApiError("UNAUTHENTICATED")

    /** 404：对象不存在或当前账号对该家庭无有效资格。 */
    class NotFound(override val requestId: String?) : ApiError("NOT_FOUND")

    /** 422：字段或参数错误；violations 为服务端公开的字段路径与原因。 */
    class Invalid(val violations: List<Violation>, override val requestId: String?) : ApiError("VALIDATION_FAILED")

    /** 400：请求编码或 JSON 语法错误。本客户端不应产生，出现即视为程序缺陷。 */
    class MalformedRequest(override val requestId: String?) : ApiError("BAD_REQUEST")

    /** 409 IDEMPOTENCY_CONFLICT：同一幂等键已绑定不同的请求内容，需要新的逻辑创建。 */
    class IdempotencyConflict(override val requestId: String?) : ApiError("IDEMPOTENCY_CONFLICT")

    /** 409 IDEMPOTENCY_IN_PROGRESS：相同请求仍在处理；按 Retry-After 用同一幂等键重试。 */
    class InProgress(val retryAfterSeconds: Long?, override val requestId: String?) : ApiError("IDEMPOTENCY_IN_PROGRESS")

    /** 409 VERSION_CONFLICT：携带的版本已过期，没有任何写入。conflict 给出资源、ID、两版本，不含其他数据。 */
    class VersionConflict(val resource: String, val id: String, val expectedVersion: Int, val currentVersion: Int, override val requestId: String?) :
        ApiError("VERSION_CONFLICT")

    /** 409 STATE_CONFLICT：对象当前状态不允许这个操作（如重复发起识别、再次驳回已驳回的候选）；没有任何写入。 */
    class StateConflict(override val requestId: String?) : ApiError("STATE_CONFLICT")

    /** 503：服务暂时不可用；创建操作保留同一幂等键重试。 */
    class Unavailable(override val requestId: String?) : ApiError("SERVICE_UNAVAILABLE")

    /** 网络层失败：请求可能已到达服务端，也可能没有。创建操作必须用同一幂等键重试。 */
    class Network(cause: Throwable) : ApiError("NETWORK", cause) {
        override val requestId: String? get() = null
    }

    /** 响应不是契约声明的 JSON 结构。 */
    class BadResponse(detail: String, cause: Throwable? = null) : ApiError(detail, cause) {
        override val requestId: String? get() = null
    }

    /** 契约外的状态码或错误代码。 */
    class Unexpected(val status: Int, override val requestId: String?) : ApiError("UNEXPECTED_$status")

    /** 结果未定（网络失败、503、处理中）：重试同一幂等键是安全的，不会多建。 */
    val outcomeUnknown: Boolean
        get() = this is Network || this is Unavailable || this is InProgress
}

/** 客户端自己的检查：输入在发出前就不满足契约（与服务端同一规则，避免一次必然的 422）。 */
class LocalValidationError(val violations: List<Violation>) : Exception("LOCAL_VALIDATION_FAILED")
