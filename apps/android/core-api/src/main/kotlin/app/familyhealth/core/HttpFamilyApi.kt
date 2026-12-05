package app.familyhealth.core

import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import okhttp3.Call
import okhttp3.Callback
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import java.io.IOException
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

/**
 * SLC-001 四个操作的 HTTP 客户端。每次调用只发一次请求，不自动重试：
 * 幂等键由调用方按“一次逻辑创建”持有并在重试时复用；401/404 不重试；409 处理中与 503 交由调用方决定何时重试。
 * 不配置缓存（契约要求 no-store），凭证只放在 Authorization 头里。
 */
class HttpFamilyApi(
    private val client: OkHttpClient,
    private val session: Session,
    private val json: Json = ClientJson,
) : FamilyApi {

    override suspend fun createFamily(request: FamilyCreateRequest, idempotencyKey: String): FamilyCreated {
        val body = buildJsonObject { put("displayName", request.displayName) }
        return call("POST", "families", idempotencyKey, body) { json.decodeFromJsonElement(FamilyCreated.serializer(), it) }
    }

    override suspend fun createPatient(familyId: String, request: PatientCreateRequest, idempotencyKey: String): Patient {
        requireValid(InputValidation.familyId(familyId))
        val body = buildJsonObject {
            put("displayName", request.displayName)
            if (request.birthDate != null) put("birthDate", request.birthDate)
        }
        return call("POST", "families/$familyId/patients", idempotencyKey, body) { json.decodeFromJsonElement(Patient.serializer(), it) }
    }

    override suspend fun listPatients(familyId: String, cursor: String?, pageSize: Int): PatientPage {
        requireValid(InputValidation.familyId(familyId))
        return call("GET", "families/$familyId/patients", query = listOfNotNull("pageSize" to pageSize.toString(), cursor?.let { "cursor" to it })) {
            json.decodeFromJsonElement(PatientPage.serializer(), it)
        }
    }

    override suspend fun getPatient(familyId: String, patientId: String): Patient {
        requireValid(InputValidation.familyId(familyId))
        requireValid(InputValidation.patientId(patientId))
        return call("GET", "families/$familyId/patients/$patientId") { json.decodeFromJsonElement(Patient.serializer(), it) }
    }

    private fun requireValid(violation: Violation?) {
        if (violation != null) throw ApiError.Invalid(listOf(violation), null)
    }

    private suspend fun <T> call(
        method: String,
        path: String,
        idempotencyKey: String? = null,
        body: JsonObject? = null,
        query: List<Pair<String, String>> = emptyList(),
        decode: (JsonElement) -> T,
    ): T {
        val url = session.baseUrl.newBuilder().addPathSegments(path).apply {
            query.forEach { (name, value) -> addQueryParameter(name, value) }
        }.build()
        val request = Request.Builder()
            .url(url)
            .header("Accept", "application/json")
            .header("Authorization", "Bearer ${session.credential}")
            .apply {
                if (idempotencyKey != null) header("Idempotency-Key", idempotencyKey)
                if (method == "POST") post((body ?: buildJsonObject { }).toString().toRequestBody(JSON_MEDIA_TYPE)) else get()
            }
            .build()
        val response = client.newCall(request).await()
        return response.use { parse(it, decode) }
    }

    private fun <T> parse(response: Response, decode: (JsonElement) -> T): T {
        val text = response.body.string()
        if (response.isSuccessful) {
            val element = try {
                json.parseToJsonElement(text)
            } catch (e: SerializationException) {
                throw ApiError.BadResponse("成功响应不是 JSON（HTTP ${response.code}）", e)
            }
            return try {
                decode(element)
            } catch (e: SerializationException) {
                throw ApiError.BadResponse("成功响应不符合契约（HTTP ${response.code}）", e)
            } catch (e: IllegalArgumentException) {
                throw ApiError.BadResponse("成功响应不符合契约（HTTP ${response.code}）", e)
            }
        }
        throw toApiError(response.code, text, response.header("X-Request-Id"), response.header("Retry-After"), json)
    }

    companion object {
        private val JSON_MEDIA_TYPE = "application/json; charset=utf-8".toMediaType()

        /** 客户端 JSON 约定：忽略未知字段；缺失的可空属性为 null；不宽容类型错误。 */
        val ClientJson: Json = Json {
            ignoreUnknownKeys = true
            explicitNulls = false
            isLenient = false
        }

        /**
         * 契约错误体 → ApiError。分类以状态码为准；错误体可解析时补充 requestId 与 violations。
         * 409 按 Error.code 细分（幂等键冲突 / 处理中 / 版本冲突 / 状态冲突）；错误体缺失或不可解析时按幂等键冲突处理。
         */
        fun toApiError(status: Int, text: String, requestId: String?, retryAfter: String?, json: Json): ApiError {
            val error = try {
                if (text.isBlank()) null else json.decodeFromString(ErrorBody.serializer(), text)
            } catch (e: SerializationException) {
                null
            }
            val rid = error?.requestId ?: requestId
            return when (status) {
                401 -> ApiError.Unauthenticated(rid)
                404 -> ApiError.NotFound(rid)
                422 -> ApiError.Invalid(error?.violations.orEmpty(), rid)
                400 -> ApiError.MalformedRequest(rid)
                409 -> when (error?.code) {
                    "IDEMPOTENCY_IN_PROGRESS" -> ApiError.InProgress(retryAfter?.trim()?.toLongOrNull(), rid)
                    "VERSION_CONFLICT" -> error?.conflict?.let {
                        ApiError.VersionConflict(it.resource, it.id, it.expectedVersion, it.currentVersion, rid)
                    } ?: ApiError.Unexpected(status, rid) // 契约要求 VERSION_CONFLICT 必带 conflict：缺失即违反契约
                    "STATE_CONFLICT" -> ApiError.StateConflict(rid)
                    else -> ApiError.IdempotencyConflict(rid)
                }
                503 -> ApiError.Unavailable(rid)
                else -> ApiError.Unexpected(status, rid)
            }
        }
    }
}

/** OkHttp 异步调用桥接到协程；协程被取消时取消底层请求。 */
internal suspend fun Call.await(): Response = suspendCancellableCoroutine { cont ->
    enqueue(object : Callback {
        override fun onResponse(call: Call, response: Response) {
            if (cont.isActive) cont.resume(response) else response.close()
        }

        override fun onFailure(call: Call, e: IOException) {
            if (cont.isActive) cont.resumeWithException(ApiError.Network(e))
        }
    })
    cont.invokeOnCancellation { cancel() }
}
