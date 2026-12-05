package app.familyhealth.android.ui.review

import androidx.compose.runtime.Composable
import androidx.compose.ui.res.stringResource
import app.familyhealth.android.R
import app.familyhealth.core.DocumentTypes
import app.familyhealth.core.PartialDate
import app.familyhealth.core.ReviewDocument
import java.time.LocalDate
import java.time.YearMonth
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.util.Locale

/** 契约的精度日期 → 给家人看的文字：日精度本地化长日期，月精度“2025年10月”，年精度“2025年”；无法解析时原样。 */
fun formatPartialDate(date: PartialDate?): String {
    val value = date?.value ?: return ""
    return when (date.precision) {
        "day" -> runCatching { LocalDate.parse(value).format(DateTimeFormatter.ofLocalizedDate(FormatStyle.LONG).withLocale(Locale.getDefault())) }.getOrDefault(value)
        "month" -> runCatching { YearMonth.parse(value).let { "${it.year}年${it.monthValue}月" } }.getOrDefault(value)
        "year" -> "${value}年"
        else -> value
    }
}

/**
 * 把家人输入的日期文字解析为契约的精度日期：接受 YYYY-MM-DD（须为真实日历日）、YYYY-MM、YYYY；其余返回 null（不猜、不补零）。
 */
fun parsePartialDate(input: String): PartialDate? {
    val text = input.trim()
    val day = Regex("^(\\d{4})-(\\d{1,2})-(\\d{1,2})$").find(text)
    if (day != null) {
        val date = runCatching { LocalDate.of(day.groupValues[1].toInt(), day.groupValues[2].toInt(), day.groupValues[3].toInt()) }.getOrNull() ?: return null
        return PartialDate("day", date.toString())
    }
    val month = Regex("^(\\d{4})-(\\d{1,2})$").find(text)
    if (month != null) {
        val ym = runCatching { YearMonth.of(month.groupValues[1].toInt(), month.groupValues[2].toInt()) }.getOrNull() ?: return null
        return PartialDate("month", ym.toString())
    }
    return if (Regex("^\\d{4}$").matches(text)) PartialDate("year", text) else null
}

@Composable
fun documentTypeLabel(type: String?): String = when (type) {
    "lab_report" -> stringResource(R.string.doc_type_lab_report)
    "imaging_report" -> stringResource(R.string.doc_type_imaging_report)
    "health_check_report" -> stringResource(R.string.doc_type_health_check_report)
    "outpatient_record" -> stringResource(R.string.doc_type_outpatient_record)
    "discharge_summary" -> stringResource(R.string.doc_type_discharge_summary)
    "prescription" -> stringResource(R.string.doc_type_prescription)
    "other" -> stringResource(R.string.doc_type_other)
    else -> type.orEmpty()
}

/** 七类资料类型的（枚举值，标签）列表，顺序固定。 */
@Composable
fun documentTypeOptions(): List<Pair<String, String>> = DocumentTypes.ORDER.map { it to documentTypeLabel(it) }

/** 资料是否仍有需要家人核对的内容（与契约 needsReview 同义，客户端只用来决定文案）。 */
fun ReviewDocument.pendingObservations() = observations.filter { it.status == "pending" }
