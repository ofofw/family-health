package app.familyhealth.core

import java.io.File
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.asRequestBody
import okhttp3.RequestBody.Companion.toRequestBody

@Serializable
data class IntakeDocument(
    val id: String,
    val title: String,
    val version: Int,
    val familyId: String,
    val patientId: String?,
    val status: String,
    val needsReview: Boolean = false,
    val recognitionStatus: String = "never",
    val date: PartialDate? = null,
    val documentType: String? = null,
)

@Serializable
data class IntakePage(val items: List<IntakeDocument>, val nextCursor: String? = null)

/** 服务端可能已执行写入，必须保留原键与原件以重查或重放。 */
class UncertainUploadResponse : java.io.IOException("上传结果暂时无法确认")

/** 可人工核对的四个字段（契约 DocumentPatch 的键）。 */
enum class ReviewField(val key: String) { PATIENT("patient"), DATE("date"), TYPE("documentType"), INSTITUTION("institution") }

/**
 * 字段动作（契约 PatientFieldInput 等）：set=直接给定人工值（任意状态都可，候选被清掉）；accept=采纳候选（仅 pending 且有候选）；
 * dismiss=驳回候选（仅 pending 且有候选）；clear=撤回到待归档/未填。value 只在 set 时给出。
 */
data class FieldAction(val action: String, val value: JsonElement? = null) {
    init {
        require(action == "set" && value != null || action != "set" && value == null) { "set 必须带 value，其他动作不带 value" }
    }

    internal fun toJson(): JsonObject = buildJsonObject {
        put("action", action)
        value?.let { put("value", it) }
    }

    companion object {
        fun set(value: String): FieldAction = FieldAction("set", JsonPrimitive(value))
        fun set(value: PartialDate): FieldAction = FieldAction("set", ClientJson.encodeToJsonElement(PartialDate.serializer(), value))
        val ACCEPT = FieldAction("accept")
        val DISMISS = FieldAction("dismiss")
        val CLEAR = FieldAction("clear")
        private val ClientJson = HttpFamilyApi.ClientJson
    }
}

/**
 * 批量确认中的一项：observationId + 调用方看到的版本；更正字段只在需要改动时给出（未给出的保持原值）。
 * unit/observedOn 若要清空须显式给出 null——用 [clearUnit]/[clearObservedOn] 表达。
 */
data class ConfirmationItem(
    val observationId: String,
    val expectedVersion: Int,
    val value: String? = null,
    val unit: String? = null,
    val clearUnit: Boolean = false,
    val observedOn: PartialDate? = null,
    val clearObservedOn: Boolean = false,
) {
    init {
        require(!(clearUnit && unit != null) && !(clearObservedOn && observedOn != null)) { "清空与赋值不能同时给出" }
    }

    internal fun toJson(): JsonObject = buildJsonObject {
        put("observationId", observationId)
        put("expectedVersion", expectedVersion)
        value?.let { put("value", it) }
        when {
            unit != null -> put("unit", unit)
            clearUnit -> put("unit", JsonNull)
        }
        when {
            observedOn != null -> put("observedOn", HttpFamilyApi.ClientJson.encodeToJsonElement(PartialDate.serializer(), observedOn))
            clearObservedOn -> put("observedOn", JsonNull)
        }
    }
}

class DocumentApi(private val client: OkHttpClient, private val session: Session, private val family: String) {
    private val base = session.baseUrl.newBuilder().addPathSegment("families").addPathSegment(family).build()
    private val json = HttpFamilyApi.ClientJson

    private suspend fun request(method: String, segments: List<String>, body: RequestBody? = null,
        key: String? = null, query: Map<String, String> = emptyMap()): JsonObject = withContext(Dispatchers.IO) {
        val url = base.newBuilder().apply {
            segments.forEach { addPathSegment(it) }
            query.forEach { (name, value) -> addQueryParameter(name, value) }
        }.build()
        val req = Request.Builder().url(url).method(method, body)
            .header("Accept", "application/json")
            .header("Authorization", "Bearer ${session.credential}")
            .apply { if (key != null) header("Idempotency-Key", key) }.build()
        client.newCall(req).await().use {
            val text = it.body.string()
            if (!it.isSuccessful) throw HttpFamilyApi.toApiError(it.code, text, it.header("X-Request-Id"), it.header("Retry-After"), json)
            try {
                json.parseToJsonElement(text).jsonObject
            } catch (_: IllegalArgumentException) {
                throw UncertainUploadResponse()
            }
        }
    }

    private fun JsonObject.body() = toString().toRequestBody("application/json".toMediaType())

    private fun JsonObject.string(name: String) = (get(name) as? JsonPrimitive)?.takeIf { it.isString }?.content

    private fun badResponse(what: String): ApiError.BadResponse = ApiError.BadResponse("服务端返回的$what 与请求不符")

    /** [patient] 为 null 表示待归档上传（归属在核对页再定）。返回上传会话 ID。 */
    suspend fun create(patient: String?, name: String, type: String, file: File, hash: String, key: String): String {
        val declaration = buildJsonObject {
            patient?.let { put("patientId", it) }
            put("fileName", name)
            put("mediaType", type)
            put("size", file.length())
            put("sha256", hash)
        }
        val response = request("POST", listOf("upload-sessions"), declaration.body(), key)
        val id = response.string("id")
        if (id == null || !InputValidation.isUuid(id) || response.string("familyId") != family) throw UncertainUploadResponse()
        return id
    }

    /** 返回已保存资料的 ID（后续识别与核对都用它）。 */
    suspend fun complete(id: String, type: String, file: File): String {
        val response = request("PUT", listOf("upload-sessions", id, "content"), file.asRequestBody(type.toMediaType()))
        val saved = response["session"] as? JsonObject
        val doc = response["document"] as? JsonObject
        val documentId = doc?.string("id")
        val replayed = response["replayed"] as? JsonPrimitive
        if (saved?.string("id") != id || saved.string("familyId") != family || saved.string("status") != "saved" ||
            documentId == null || !InputValidation.isUuid(documentId) || saved.string("documentId") != documentId ||
            doc.string("familyId") != family || replayed == null || replayed.isString || replayed.booleanOrNull == null) {
            throw UncertainUploadResponse()
        }
        return documentId
    }

    suspend fun list(patient: String?, deleted: Boolean, cursor: String?): IntakePage {
        val query = mutableMapOf("status" to if (deleted) "deleted" else "active", "includeDuplicates" to "true")
        if (patient != null) query["patientId"] = patient
        if (cursor != null) query["cursor"] = cursor
        return listDocuments(query, patient)
    }

    /** 待核对列表（SLC-002）：有效、needsReview=true、不含已折叠的重复资料；归属成员逐条确认前 patientId 可能为 null。 */
    suspend fun listNeedsReview(cursor: String?): IntakePage =
        listDocuments(mutableMapOf("status" to "active", "needsReview" to "true", "includeDuplicates" to "false").also { if (cursor != null) it["cursor"] = cursor }, null)

    private suspend fun listDocuments(query: MutableMap<String, String>, patient: String?): IntakePage {
        val page = json.decodeFromJsonElement<IntakePage>(request("GET", listOf("documents"), query = query))
        if (page.items.any { it.familyId != family || it.status != query["status"] ||
                (patient != null && it.patientId != patient) || !InputValidation.isUuid(it.id) ||
                (query["needsReview"] == "true" && !it.needsReview) }) {
            throw ApiError.BadResponse("返回的资料与请求的家庭、归属或筛选不符")
        }
        return page
    }

    suspend fun delete(doc: IntakeDocument) {
        request("DELETE", listOf("documents", doc.id), query = mapOf("expectedVersion" to doc.version.toString()))
    }

    suspend fun restore(doc: IntakeDocument, key: String) {
        request("POST", listOf("documents", doc.id, "restoration"), buildJsonObject { put("expectedVersion", doc.version) }.body(), key)
    }

    // ---- SLC-002 疑点核对 ----

    /** 资料详情：含字段候选、未驳回的观察值与识别任务。回收站中的资料除恢复外一律 404。 */
    suspend fun get(id: String): ReviewDocument {
        val doc = decode(request("GET", listOf("documents", id)), ReviewDocument.serializer())
        if (doc.id != id || doc.familyId != family) throw badResponse("资料")
        return doc
    }

    /**
     * 人工核对一个或多个字段（PATCH updateDocument）。expectedVersion 是调用方看到并据此操作的版本；
     * 服务端版本不一致时 409 VERSION_CONFLICT 且不写入任何字段。成功后资料版本恰好前进 1。
     */
    suspend fun patch(id: String, expectedVersion: Int, title: String? = null, vararg actions: Pair<ReviewField, FieldAction>): ReviewDocument {
        require(expectedVersion >= 1) { "expectedVersion 须 ≥ 1" }
        require(title != null || actions.isNotEmpty()) { "至少修改一项" }
        require(actions.map { it.first }.toSet().size == actions.size) { "同一字段只能有一个动作" }
        val body = buildJsonObject {
            put("expectedVersion", expectedVersion)
            title?.let { put("title", it) }
            actions.forEach { (field, action) -> put(field.key, action.toJson()) }
        }
        val doc = decode(request("PATCH", listOf("documents", id), body.body()), ReviewDocument.serializer())
        if (doc.id != id || doc.familyId != family || doc.version != expectedVersion + 1) throw badResponse("资料版本")
        return doc
    }

    /**
     * 批量确认观察值（POST confirmObservations，需幂等键）。任一项版本不符整批不写（409 VERSION_CONFLICT，conflict.resource=observation）。
     * 返回确认后的观察值，顺序同 items；确认不改变资料版本。
     */
    suspend fun confirm(documentId: String, items: List<ConfirmationItem>, key: String): List<Observation> {
        require(InputValidation.isUuid(documentId)) { "资料 ID 不是 UUID" }
        require(items.size in 1..200) { "一次确认 1–200 项" }
        val body = buildJsonObject { put("items", JsonArray(items.map { it.toJson() })) }
        val list = decode(request("POST", listOf("documents", documentId, "observations", "confirmations"), body.body(), key), ObservationList.serializer())
        val byId = list.items.associateBy { it.id }
        val consistent = list.items.size == items.size && items.all { item ->
            val o = byId[item.observationId]
            o != null && o.documentId == documentId && o.familyId == family && o.status == "confirmed" && o.version == item.expectedVersion + 1
        }
        if (!consistent) throw badResponse("观察值确认结果")
        return items.map { byId.getValue(it.observationId) }
    }

    /** 驳回一条观察值候选（POST dismissObservation，需幂等键）；之后它不再出现在任何结果集。 */
    suspend fun dismiss(observationId: String, expectedVersion: Int, key: String): Observation {
        val o = decode(request("POST", listOf("observations", observationId, "dismissals"), buildJsonObject { put("expectedVersion", expectedVersion) }.body(), key), Observation.serializer())
        if (o.id != observationId || o.familyId != family || o.status != "dismissed" || o.version != expectedVersion + 1) throw badResponse("观察值驳回结果")
        return o
    }

    /** 发起（或重跑）识别（POST requestRecognition，需幂等键）。已有进行中的任务时 409 STATE_CONFLICT。 */
    suspend fun requestRecognition(documentId: String, key: String): RecognitionTask {
        val task = decode(request("POST", listOf("documents", documentId, "recognition-requests"), buildJsonObject { }.body(), key), RecognitionTask.serializer())
        if (task.documentId != documentId) throw badResponse("识别任务")
        return task
    }

    private fun <T> decode(element: JsonElement, serializer: kotlinx.serialization.KSerializer<T>): T {
        if (element !is JsonObject) throw badResponse("响应结构")
        return try {
            json.decodeFromJsonElement(serializer, element)
        } catch (e: IllegalArgumentException) {
            throw ApiError.BadResponse("响应不是契约声明的结构: ${e.message}", e)
        }
    }
}
