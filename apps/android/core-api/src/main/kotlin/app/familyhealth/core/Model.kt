package app.familyhealth.core

import kotlinx.serialization.Serializable

// 与 specs/contracts/openapi.json 的 SLC-001 模式一一对应；字段名不得增删改。
// 解码忽略未知字段（服务端后续新增字段不致客户端崩溃），缺失的可空属性按 null 处理；请求体只编码契约内字段。

@Serializable
data class Family(val id: String, val displayName: String, val version: Int)

@Serializable
data class Membership(
    val familyId: String,
    val accountId: String,
    val role: String,
    val status: String,
    val version: Int,
)

@Serializable
data class FamilyCreated(val family: Family, val currentMembership: Membership)

/** 患者不需要账号：只有称呼必填，生日可省略（省略即 null，不补造）。 */
@Serializable
data class Patient(
    val id: String,
    val familyId: String,
    val displayName: String,
    val birthDate: String? = null,
    val version: Int,
    val createdAt: String,
)

@Serializable
data class PatientPage(val items: List<Patient>, val nextCursor: String? = null)

@Serializable
data class Violation(val field: String, val reason: String)

@Serializable
data class ErrorBody(
    val code: String,
    val message: String,
    val requestId: String,
    val violations: List<Violation> = emptyList(),
)

/** 一次逻辑创建的请求内容；同一幂等键重试时必须原样重发。 */
data class PatientCreateRequest(val displayName: String, val birthDate: String? = null) {
    fun isValid(): Boolean = InputValidation.patientCreate(this).isEmpty()
}

data class FamilyCreateRequest(val displayName: String) {
    fun isValid(): Boolean = InputValidation.displayName(displayName) == null
}
