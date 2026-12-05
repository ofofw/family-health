package app.familyhealth.android.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import app.familyhealth.android.R
import app.familyhealth.core.ApiError
import app.familyhealth.core.IdempotentCreate
import app.familyhealth.core.Violation
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.time.LocalDate
import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.util.Locale

/** 顶栏标题：对读屏标记为标题（TalkBack 可按标题跳转）；字体放大时单行省略，不撑高工具栏，朗读仍是全文。 */
@Composable
fun AppBarTitle(text: String) {
    Text(text, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.semantics { heading() })
}

/** 尚未发起任何逻辑创建时的空闲状态：共享同一个 Flow，避免每次重组新建实例导致收集器反复重订阅。 */
private val idleCreateStatus = MutableStateFlow<IdempotentCreate.State<Nothing>>(IdempotentCreate.State.Idle).asStateFlow()
fun <T> idleCreateStatus(): StateFlow<IdempotentCreate.State<T>> = idleCreateStatus

/** 章节标题：对读屏标记为标题，便于 TalkBack 按标题跳转。 */
@Composable
fun SectionTitle(text: String, modifier: Modifier = Modifier) {
    Text(text, style = MaterialTheme.typography.titleMedium, modifier = modifier.semantics { heading() })
}

/** 状态文字：作为礼貌级播报区域，变化时 TalkBack 主动读出，不抢焦点。 */
@Composable
fun StatusLine(text: String, modifier: Modifier = Modifier, color: Color = Color.Unspecified) {
    Text(
        text,
        style = MaterialTheme.typography.bodyMedium,
        color = color,
        modifier = modifier.semantics { liveRegion = LiveRegionMode.Polite },
    )
}

/** 失败说明 + 可用的下一步。文字本身可换行、随系统字体放大。 */
@Composable
fun ErrorPanel(
    error: ApiError,
    onRetry: (() -> Unit)?,
    modifier: Modifier = Modifier,
    actions: @Composable ColumnScope.() -> Unit = {},
) {
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(
            text = errorText(error),
            color = MaterialTheme.colorScheme.error,
            style = MaterialTheme.typography.bodyLarge,
            modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
        )
        error.requestId?.let { StatusLine(stringResource(R.string.err_request_id, it)) }
        if (onRetry != null) {
            Button(onClick = onRetry, modifier = Modifier.heightIn(min = 56.dp)) { Text(stringResource(R.string.retry_action)) }
        }
        actions()
    }
}

/** 把客户端错误映射成给家人看的文字。404 文字刻意不区分“不存在”与“无权访问”（AC-005）。 */
@Composable
fun errorText(error: ApiError): String = when (error) {
    is ApiError.Unauthenticated -> stringResource(R.string.err_unauthenticated)
    is ApiError.NotFound -> stringResource(R.string.err_not_found)
    is ApiError.Invalid -> error.violations.map { violationText(it) }.joinToString("；")
    is ApiError.MalformedRequest -> stringResource(R.string.err_bad_request)
    is ApiError.IdempotencyConflict -> stringResource(R.string.err_conflict)
    is ApiError.InProgress -> stringResource(R.string.err_in_progress)
    is ApiError.VersionConflict -> stringResource(R.string.err_version_conflict)
    is ApiError.StateConflict -> stringResource(R.string.err_state_conflict)
    is ApiError.Unavailable -> stringResource(R.string.err_unavailable)
    is ApiError.Network -> stringResource(R.string.err_network)
    // 契约被破坏（程序缺陷）时才出现：内部细节不给家人看，排查靠请求标识
    is ApiError.BadResponse -> stringResource(R.string.err_bad_response)
    is ApiError.Unexpected -> stringResource(R.string.err_unexpected, error.status)
}

private val ID_FIELDS = setOf("familyId", "patientId", "accessToken")

@Composable
fun violationText(v: Violation): String = when {
    v.field == "displayName" && v.reason == "required" -> stringResource(R.string.v_display_name_required)
    v.field == "displayName" && v.reason == "too_long" -> stringResource(R.string.v_display_name_too_long)
    v.field == "birthDate" && v.reason == "invalid" -> stringResource(R.string.v_birth_date_invalid)
    v.field == "birthDate" && v.reason == "out_of_range" -> stringResource(R.string.v_birth_date_out_of_range)
    v.field in ID_FIELDS -> stringResource(R.string.v_id_invalid)
    else -> stringResource(R.string.v_generic, v.field, v.reason)
}

/** 契约日期（YYYY-MM-DD）→ 本地化长日期，如“2020年1月2日”；无法解析时原样返回。 */
fun formatDate(isoDate: String?): String {
    val date = runCatching { LocalDate.parse(isoDate ?: return "") }.getOrNull() ?: return isoDate.orEmpty()
    return date.format(DateTimeFormatter.ofLocalizedDate(FormatStyle.LONG).withLocale(Locale.getDefault()))
}

/** 契约时间戳（RFC 3339）→ 本地时区日期。 */
fun formatTimestamp(isoTimestamp: String): String {
    val date = runCatching { OffsetDateTime.parse(isoTimestamp).atZoneSameInstant(ZoneId.systemDefault()).toLocalDate() }.getOrNull()
    return date?.format(DateTimeFormatter.ofLocalizedDate(FormatStyle.LONG).withLocale(Locale.getDefault())) ?: isoTimestamp
}
