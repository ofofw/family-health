package app.familyhealth.core

import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull

/** 连接所需的一切：服务地址与访问凭证。凭证只存在于内存，由界面在每次启动时向用户索取（登录方式 DEC-005 未决）。 */
class Session(serverUrl: HttpUrl, val credential: String) {
    /** 规范化后的服务地址：路径以 / 结尾，便于拼接。 */
    val baseUrl: HttpUrl = serverUrl.newBuilder().encodedPath(
        if (serverUrl.encodedPath.endsWith("/")) serverUrl.encodedPath else serverUrl.encodedPath + "/",
    ).build()

    companion object {
        private val ACCESS_TOKEN = Regex("^[A-Za-z0-9._~+/-]+=*$")

        /** 解析用户输入的服务地址；返回 null 表示不是可用的 http(s) 地址。 */
        fun parseBaseUrl(input: String): HttpUrl? {
            val trimmed = input.trim()
            if (trimmed.isEmpty()) return null
            return trimmed.toHttpUrlOrNull()
                ?.takeIf { it.scheme == "http" || it.scheme == "https" }
                ?.takeIf { it.query == null && it.fragment == null && it.username.isEmpty() && it.password.isEmpty() }
        }

        /** 访问凭证按 RFC 6750 b64token 字符集检查；为空或含非法字符时返回违例项。 */
        fun accessTokenViolation(value: String): Violation? =
            if (value.isNotEmpty() && ACCESS_TOKEN.matches(value)) null else Violation("accessToken", "invalid")
    }
}

interface FamilyApi {
    suspend fun createFamily(request: FamilyCreateRequest, idempotencyKey: String): FamilyCreated
    suspend fun createPatient(familyId: String, request: PatientCreateRequest, idempotencyKey: String): Patient
    suspend fun listPatients(familyId: String, cursor: String? = null, pageSize: Int = DEFAULT_PAGE_SIZE): PatientPage
    suspend fun getPatient(familyId: String, patientId: String): Patient

    companion object {
        const val DEFAULT_PAGE_SIZE = 20
    }
}
