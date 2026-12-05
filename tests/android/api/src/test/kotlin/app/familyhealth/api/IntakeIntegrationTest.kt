package app.familyhealth.api

import app.familyhealth.core.DocumentApi
import app.familyhealth.core.Session
import java.io.File
import java.util.UUID
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.*
import okhttp3.ResponseBody.Companion.toResponseBody
import okhttp3.OkHttpClient
import org.junit.Assert.*
import org.junit.Test

class IntakeIntegrationTest {
    @Test
    fun repeatedUploadAndTrashRoundTrip() = runBlocking {
        val fixtures = Json.parseToJsonElement(System.getProperty("fh.fixtures")).jsonObject
        fun fixture(group: String, key: String) = fixtures.getValue(group).jsonObject.getValue(key).jsonPrimitive.content
        val session = Session(Session.parseBaseUrl(System.getProperty("fh.api.url"))!!, fixture("tokens", "and-outsider"))
        val patient = fixture("patients", "inB")
        val family = fixture("families", "B")
        val loseFirstResponse = java.util.concurrent.atomic.AtomicBoolean(true)
        val truncateReplay = java.util.concurrent.atomic.AtomicBoolean(true)
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            val response = chain.proceed(chain.request())
            if (chain.request().method == "PUT" && response.isSuccessful && loseFirstResponse.getAndSet(false)) {
                response.close()
                throw java.io.IOException("fixture: connection lost after server commit")
            }
            if (chain.request().method == "PUT" && response.isSuccessful && truncateReplay.getAndSet(false)) {
                response.close()
                return@addInterceptor response.newBuilder().body("{}".toResponseBody()).build()
            }
            response
        }.build()
        val api = DocumentApi(client, session, family)
        fun get(path: String): okhttp3.Response {
            val url = session.baseUrl.newBuilder().addPathSegments("families/$family/$path").build()
            return client.newCall(okhttp3.Request.Builder().url(url)
                .header("Authorization", "Bearer ${session.credential}").build()).execute()
        }
        val file = File.createTempFile("report", ".jpg")
        try {
            file.writeBytes(javaClass.getResourceAsStream("/report.jpg")!!.use { it.readBytes() })
            val key = UUID.randomUUID().toString()
            val hash = "499141b14881b3c0e369666fa11cfc38afb7c05d7ced6e1b25fb0c61b5f386ed"
            val id = api.create(patient, "报告.jpg", "image/jpeg", file, hash, key)
            assertEquals(id, api.create(patient, "报告.jpg", "image/jpeg", file, hash, key))
            try {
                api.complete(id, "image/jpeg", file)
                fail("应报告连接中断")
            } catch (_: app.familyhealth.core.ApiError.Network) {}
            try {
                api.complete(id, "image/jpeg", file)
                fail("残缺的重放响应不能确认上传成功")
            } catch (_: app.familyhealth.core.UncertainUploadResponse) {}
            repeat(2) { api.complete(id, "image/jpeg", file) }
            val doc = api.list(patient, false, null).items.single()
            val saved = get("upload-sessions/$id").use { Json.parseToJsonElement(it.body.string()).jsonObject }
            assertEquals("saved", saved.getValue("status").jsonPrimitive.content)
            assertEquals(doc.id, saved.getValue("documentId").jsonPrimitive.content)
            val detailPath = "documents/${doc.id}"
            val detail = get(detailPath).use { Json.parseToJsonElement(it.body.string()).jsonObject }
            assertEquals("active", detail.getValue("status").jsonPrimitive.content)
            val sourceId = detail.getValue("originals").jsonArray.single().jsonObject.getValue("sourceFileId").jsonPrimitive.content
            val original = "$detailPath/originals/$sourceId/content"
            get(original).use {
                assertEquals(200, it.code)
                assertEquals("\"" + hash + "\"", it.header("ETag"))
                assertArrayEquals(file.readBytes(), it.body.bytes())
            }
            api.delete(doc)
            for (path in listOf(detailPath, original)) get(path).use { assertEquals(404, it.code) }
            assertTrue(api.list(patient, false, null).items.isEmpty())
            val deleted = api.list(null, true, null).items.single()
            assertEquals(doc.id, deleted.id)
            val restoreKey = UUID.randomUUID().toString()
            repeat(2) { api.restore(deleted, restoreKey) }
            val restored = api.list(patient, false, null).items.single()
            assertEquals(doc.id, restored.id)
            assertEquals(doc.version + 2, restored.version)
        } finally { file.delete() }
    }
}
