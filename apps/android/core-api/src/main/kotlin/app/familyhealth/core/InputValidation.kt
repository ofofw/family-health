package app.familyhealth.core

import java.time.LocalDate
import java.time.ZoneOffset
import java.time.format.DateTimeParseException

/**
 * 契约对请求字段的约束在客户端的镜像，用于即时反馈。只检查、不修改、不裁剪用户输入
 * （契约：服务端不静默截断或修改值；客户端同样不得代为修改）。服务端仍是最终裁判。
 */
object InputValidation {
    private val UUID_PATTERN = Regex("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")
    const val DISPLAY_NAME_MAX = 80

    fun isUuid(value: String): Boolean = UUID_PATTERN.matches(value)

    /** displayName：按 Unicode 码点计数 1–80，且至少含一个非空白字符。 */
    fun displayName(value: String): Violation? = when {
        value.codePoints().noneMatch { !Character.isWhitespace(it) } -> Violation("displayName", "required")
        value.codePointCount(0, value.length) > DISPLAY_NAME_MAX -> Violation("displayName", "too_long")
        else -> null
    }

    /**
     * birthDate：可省略（null）；一旦提供必须是真实存在的 YYYY-MM-DD 日历日期，且不晚于服务端 UTC 当前日期
     * （契约以服务端 UTC 日期为准，这里只是提前拦截明显的问题）。
     */
    fun birthDate(value: String?, today: LocalDate = LocalDate.now(ZoneOffset.UTC)): Violation? {
        if (value == null) return null
        val date = try {
            LocalDate.parse(value)
        } catch (e: DateTimeParseException) {
            return Violation("birthDate", "invalid")
        }
        return if (date.isAfter(today)) Violation("birthDate", "out_of_range") else null
    }

    fun patientCreate(request: PatientCreateRequest): List<Violation> =
        listOfNotNull(displayName(request.displayName), birthDate(request.birthDate))

    fun familyCreate(request: FamilyCreateRequest): List<Violation> =
        listOfNotNull(displayName(request.displayName))

    fun familyId(value: String): Violation? = if (isUuid(value)) null else Violation("familyId", "invalid")
    fun patientId(value: String): Violation? = if (isUuid(value)) null else Violation("patientId", "invalid")
}

object IdempotencyKeys {
    private val PATTERN = Regex("^[A-Za-z0-9._:-]+$")
    const val MIN_LENGTH = 16
    const val MAX_LENGTH = 128

    /** 一次逻辑创建一个键；任何重试都必须复用它。 */
    fun new(operation: String): String {
        val key = "$operation:${java.util.UUID.randomUUID()}"
        check(isValid(key)) { "生成的幂等键不符合契约: $key" }
        return key
    }

    fun isValid(key: String): Boolean = key.length in MIN_LENGTH..MAX_LENGTH && PATTERN.matches(key)
}
