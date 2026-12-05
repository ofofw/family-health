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
data class IntakeDocument(val id: String, val title: String, val version: Int, val familyId: String, val patientId: String?, val status: String)

@Serializable
data class IntakePage(val items: List<IntakeDocument>, val nextCursor: String? = null)

/** 服务端可能已执行写入，必须保留原键与原件以重查或重放。 */
class UncertainUploadResponse : java.io.IOException("上传结果暂时无法确认")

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

    suspend fun create(patient: String, name: String, type: String, file: File, hash: String, key: String): String {
        val declaration = buildJsonObject {
            put("patientId", patient)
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

    suspend fun complete(id: String, type: String, file: File) {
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
    }

    suspend fun list(patient: String?, deleted: Boolean, cursor: String?): IntakePage {
        val query = mutableMapOf("status" to if (deleted) "deleted" else "active", "includeDuplicates" to "true")
        if (patient != null) query["patientId"] = patient
        if (cursor != null) query["cursor"] = cursor
        val page = json.decodeFromJsonElement<IntakePage>(request("GET", listOf("documents"), query = query))
        if (page.items.any { it.familyId != family || it.status != query["status"] ||
                (patient != null && it.patientId != patient) || !InputValidation.isUuid(it.id) }) {
            throw ApiError.BadResponse("返回的资料与请求的家庭或归属不符")
        }
        return page
    }

    suspend fun delete(doc: IntakeDocument) {
        request("DELETE", listOf("documents", doc.id), query = mapOf("expectedVersion" to doc.version.toString()))
    }

    suspend fun restore(doc: IntakeDocument, key: String) {
        request("POST", listOf("documents", doc.id, "restoration"), buildJsonObject { put("expectedVersion", doc.version) }.body(), key)
    }
}
