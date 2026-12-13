package app.familyhealth.android.ui.indicators

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.ListItem
import androidx.compose.material3.ListItemDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import app.familyhealth.android.AppContainer
import app.familyhealth.android.R
import app.familyhealth.android.ui.AppBarTitle
import app.familyhealth.android.ui.ErrorPanel
import app.familyhealth.android.ui.SectionTitle
import app.familyhealth.android.ui.StatusLine
import app.familyhealth.android.ui.review.formatPartialDate
import app.familyhealth.core.ApiError
import app.familyhealth.core.IndicatorGroup
import app.familyhealth.core.IndicatorResult
import app.familyhealth.core.Session
import java.time.LocalDate
import kotlin.math.roundToLong

/** 分组标题：项目名 + 单位（单位不同就是不同分组，必须显示出来）。 */
@Composable
internal fun groupTitle(name: String, unit: String?): String = if (unit == null) name else "$name（$unit）"

/**
 * 指标分组列表（listIndicators）：只列该患者已有已确认结果的分组；关注是当前账号自己的选择，已关注的在前。
 * 没有已确认结果时页面不提供任何“关注”入口（AC-620：没有已确认结果就不提供关注）。
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun IndicatorsScreen(
    container: AppContainer,
    session: Session,
    familyId: String,
    patientId: String,
    onBack: () -> Unit,
    onOpenGroup: (name: String, unit: String?) -> Unit,
) {
    val vm: IndicatorViewModel = viewModel(
        key = "indicators/$familyId/$patientId",
        factory = viewModelFactory { initializer { IndicatorViewModel(container, session, familyId, patientId) } },
    )
    val state by vm.state.collectAsStateWithLifecycle()
    val error = state.error

    Scaffold(
        topBar = {
            TopAppBar(
                title = { AppBarTitle(stringResource(R.string.indicators_title)) },
                navigationIcon = { TextButton(onClick = onBack) { Text(stringResource(R.string.nav_back_action)) } },
            )
        },
    ) { padding ->
        Column(
            modifier = Modifier
                .padding(padding)
                .fillMaxSize()
                .verticalScroll(rememberScrollState()),
        ) {
            when {
                state.loading -> StatusLine(stringResource(R.string.indicators_loading), modifier = Modifier.padding(20.dp))

                error != null -> ErrorPanel(error = error, onRetry = { vm.refresh() }, modifier = Modifier.padding(20.dp)) {
                    when (error) {
                        is ApiError.NotFound -> TextButton(onClick = onBack) { Text(stringResource(R.string.nav_back_action)) }
                        is ApiError.Unauthenticated -> TextButton(onClick = { container.disconnect() }) { Text(stringResource(R.string.reconnect_action)) }
                        else -> Unit
                    }
                }

                state.groups.isEmpty() -> StatusLine(stringResource(R.string.indicators_empty), modifier = Modifier.padding(20.dp), color = MaterialTheme.colorScheme.onSurfaceVariant)

                else -> {
                    val followed = state.groups.filter { it.followedByCaller }
                    if (followed.isNotEmpty()) {
                        SectionTitle(stringResource(R.string.indicators_followed_section), modifier = Modifier.padding(horizontal = 20.dp))
                        StatusLine(stringResource(R.string.indicators_followed_count, followed.size), modifier = Modifier.padding(horizontal = 20.dp), color = MaterialTheme.colorScheme.onSurfaceVariant)
                        followed.forEach { GroupRow(it, state.action, vm) }
                    }
                    SectionTitle(stringResource(R.string.indicators_all_section), modifier = Modifier.padding(horizontal = 20.dp).padding(top = 8.dp))
                    state.groups.forEach { GroupRow(it, state.action, vm, onOpen = { onOpenGroup(it.name, it.unit) }) }
                }
            }
            FollowActionPanel(state.action, container, onRetry = { vm.retryAction() }, onAbandon = { vm.abandonAction() })
            Spacer(Modifier.height(16.dp))
        }
    }
}

@Composable
private fun GroupRow(group: IndicatorGroup, action: FollowActionState, vm: IndicatorViewModel, onOpen: (() -> Unit)? = null) {
    val containerColor = MaterialTheme.colorScheme.surfaceContainer
    val unit = group.unit
    ListItem(
        headlineContent = { Text(groupTitle(group.name, unit), style = MaterialTheme.typography.titleMedium) },
        supportingContent = {
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(stringResource(R.string.indicators_group_count, group.resultCount), style = MaterialTheme.typography.bodyMedium)
                val latest = group.latest
                Text(
                    if (latest == null) stringResource(R.string.indicators_no_latest)
                    else stringResource(R.string.indicators_latest, latest.value, unit ?: "", formatPartialDate(latest.observedOn)),
                    style = MaterialTheme.typography.bodyMedium,
                )
            }
        },
        trailingContent = {
            val busy = action.busyKey != null
            FollowButton(followed = group.followedByCaller, enabled = !busy, onClick = { vm.toggleFollow(group) })
        },
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp)
            .clip(CardDefaults.shape)
            .background(containerColor)
            .then(if (onOpen != null) Modifier.clickable(onClickLabel = stringResource(R.string.indicators_open_group_action), role = Role.Button, onClick = onOpen) else Modifier)
            .heightIn(min = 56.dp),
        colors = ListItemDefaults.colors(containerColor = containerColor),
    )
}

/** 已关注的分组按钮是“已关注，点此取消”，不会再发关注请求；未关注且非忙碌时才可点“关注”。 */
@Composable
private fun FollowButton(followed: Boolean, enabled: Boolean, onClick: () -> Unit) {
    TextButton(onClick = onClick, enabled = enabled) {
        Text(stringResource(if (followed) R.string.indicators_unfollow_action else R.string.indicators_follow_action))
    }
}

@Composable
internal fun FollowActionPanel(action: FollowActionState, container: AppContainer, onRetry: () -> Unit, onAbandon: () -> Unit) {
    Column(Modifier.padding(horizontal = 20.dp)) {
        action.notice?.let { StatusLine(noticeText(it), color = MaterialTheme.colorScheme.primary) }
        action.actionError?.let { err ->
            ErrorPanel(error = err, onRetry = if (action.retryable) onRetry else null) {
                if (action.retryable) {
                    StatusLine(stringResource(R.string.review_retry_hint))
                    TextButton(onClick = onAbandon) { Text(stringResource(R.string.review_abandon_action)) }
                }
                if (err is ApiError.Unauthenticated) TextButton(onClick = { container.disconnect() }) { Text(stringResource(R.string.reconnect_action)) }
            }
        }
    }
}

@Composable
internal fun noticeText(notice: IndicatorNotice): String = when (notice) {
    IndicatorNotice.FOLLOWED -> stringResource(R.string.indicators_followed_notice)
    IndicatorNotice.UNFOLLOWED -> stringResource(R.string.indicators_unfollowed_notice)
    IndicatorNotice.GONE -> stringResource(R.string.indicators_gone_notice)
}

// ---------------------------------------------------------------------------------------------
// 一个分组的结果：散点 + 不能比较的原文列表
// ---------------------------------------------------------------------------------------------

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun IndicatorGroupScreen(
    container: AppContainer,
    session: Session,
    familyId: String,
    patientId: String,
    name: String,
    unit: String?,
    onBack: () -> Unit,
    onOpenDocument: (String) -> Unit,
    onOpenOriginal: (documentId: String, sourceFileId: String, page: Int) -> Unit,
) {
    val vm: IndicatorGroupViewModel = viewModel(
        key = "indicator-group/$familyId/$patientId/${groupKey(name, unit)}",
        factory = viewModelFactory { initializer { IndicatorGroupViewModel(container, session, familyId, patientId, name, unit) } },
    )
    val state by vm.state.collectAsStateWithLifecycle()
    val results = state.results
    val error = state.error

    Scaffold(
        topBar = {
            TopAppBar(
                title = { AppBarTitle(groupTitle(name, unit)) },
                navigationIcon = { TextButton(onClick = onBack) { Text(stringResource(R.string.nav_back_action)) } },
            )
        },
    ) { padding ->
        Column(
            modifier = Modifier
                .padding(padding)
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(vertical = 8.dp),
        ) {
            when {
                state.loading -> StatusLine(stringResource(R.string.indicators_loading), modifier = Modifier.padding(20.dp))

                error != null -> ErrorPanel(error = error, onRetry = { vm.load() }, modifier = Modifier.padding(20.dp)) {
                    when (error) {
                        is ApiError.NotFound -> TextButton(onClick = onBack) { Text(stringResource(R.string.nav_back_action)) }
                        is ApiError.Unauthenticated -> TextButton(onClick = { container.disconnect() }) { Text(stringResource(R.string.reconnect_action)) }
                        else -> Unit
                    }
                }

                results != null -> {
                    Row(Modifier.fillMaxWidth().padding(horizontal = 20.dp), verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(stringResource(R.string.indicator_group_results_count, results.results.size), style = MaterialTheme.typography.bodyMedium)
                            if (results.truncated) StatusLine(stringResource(R.string.indicator_group_truncated), color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        FollowButton(followed = results.followedByCaller, enabled = state.action.busyKey == null, onClick = { vm.toggleFollow() })
                    }
                    FollowActionPanel(state.action, container, onRetry = { vm.retryAction() }, onAbandon = { vm.abandonAction() })

                    val plottable = state.plottable
                    SectionTitle(stringResource(R.string.indicator_group_plottable_section), modifier = Modifier.padding(horizontal = 20.dp).padding(top = 8.dp))
                    if (plottable.isEmpty()) {
                        StatusLine(stringResource(R.string.indicator_group_no_plottable), modifier = Modifier.padding(horizontal = 20.dp), color = MaterialTheme.colorScheme.onSurfaceVariant)
                    } else {
                        ScatterChart(plottable, results.unit, modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp))
                        plottable.forEach { ResultRow(it, results.unit, onOpenDocument, onOpenOriginal) }
                    }

                    val nonPlottable = state.nonPlottable
                    if (nonPlottable.isNotEmpty()) {
                        HorizontalDivider(Modifier.padding(vertical = 8.dp))
                        SectionTitle(stringResource(R.string.indicator_group_non_plottable_section), modifier = Modifier.padding(horizontal = 20.dp))
                        NonPlottableReason.entries.forEach { reason ->
                            val rows = nonPlottable[reason] ?: return@forEach
                            SectionTitle(reasonText(reason), modifier = Modifier.padding(horizontal = 20.dp).padding(top = 8.dp))
                            rows.forEach { ResultRow(it, results.unit, onOpenDocument, onOpenOriginal) }
                        }
                    }
                    Spacer(Modifier.height(16.dp))
                }
            }
        }
    }
}

@Composable
internal fun reasonText(reason: NonPlottableReason): String = when (reason) {
    NonPlottableReason.QUALITATIVE -> stringResource(R.string.indicator_group_reason_qualitative)
    NonPlottableReason.MONTH -> stringResource(R.string.indicator_group_reason_month)
    NonPlottableReason.YEAR -> stringResource(R.string.indicator_group_reason_year)
    NonPlottableReason.NO_DATE -> stringResource(R.string.indicator_group_reason_no_date)
}

/** 一条结果：原文数值 + 单位 + 日期（按原精度）+ 标记 + 参考范围；点选回到所属资料，能定位来源页时直达来源页（AC-619）。 */
@Composable
private fun ResultRow(result: IndicatorResult, unit: String?, onOpenDocument: (String) -> Unit, onOpenOriginal: (String, String, Int) -> Unit) {
    val containerColor = MaterialTheme.colorScheme.surfaceContainer
    val date = result.observedOn?.let { formatPartialDate(it) } ?: stringResource(R.string.search_row_date_missing)
    val flag = when (result.flag) {
        "low" -> " · " + stringResource(R.string.indicator_group_result_low)
        "high" -> " · " + stringResource(R.string.indicator_group_result_high)
        "normal" -> " · " + stringResource(R.string.indicator_group_result_normal)
        else -> ""
    }
    val source = result.source
    ListItem(
        headlineContent = { Text(stringResource(R.string.indicator_group_result_row, result.value, unit ?: "", date), style = MaterialTheme.typography.titleMedium) },
        supportingContent = {
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(result.document.title + flag, style = MaterialTheme.typography.bodyMedium)
                result.referenceRange?.let { Text(stringResource(R.string.indicator_group_result_range, it), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant) }
            }
        },
        trailingContent = {
            if (source != null) {
                TextButton(onClick = { onOpenOriginal(result.document.documentId, source.sourceFileId, source.page) }) { Text(stringResource(R.string.indicator_group_open_source_action)) }
            }
        },
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 4.dp)
            .clip(CardDefaults.shape)
            .background(containerColor)
            .clickable(onClickLabel = stringResource(R.string.indicator_group_open_action), role = Role.Button, onClick = { onOpenDocument(result.document.documentId) })
            .heightIn(min = 56.dp),
        colors = ListItemDefaults.colors(containerColor = containerColor),
    )
}

/**
 * 散点图：横轴检查日期（日精度），纵轴数值；每个点是一条已确认结果；点与点之间不连线，不平均，不推算变化幅度。
 * 只有一个点时居中显示并在旁边标出数值与日期。读屏通过下方的结果列表点选（Canvas 的语义只有一段说明）。
 */
@Composable
internal fun ScatterChart(points: List<IndicatorResult>, unit: String?, modifier: Modifier = Modifier) {
    val description = stringResource(
        R.string.indicator_group_chart_description,
        points.size,
        unit?.let { stringResource(R.string.indicator_group_chart_unit, it) } ?: "",
    )
    val axisColor = MaterialTheme.colorScheme.outlineVariant
    val labelColor = MaterialTheme.colorScheme.onSurfaceVariant
    val pointColor = MaterialTheme.colorScheme.primary
    val textStyle = MaterialTheme.typography.labelSmall.copy(color = labelColor)
    val textMeasurer = rememberTextMeasurer()
    Canvas(modifier.height(220.dp).semantics { contentDescription = description }) {
        val padLeft = 44.dp.toPx()
        val padRight = 16.dp.toPx()
        val padTop = 16.dp.toPx()
        val padBottom = 24.dp.toPx()
        val w = size.width - padLeft - padRight
        val h = size.height - padTop - padBottom
        if (w <= 0 || h <= 0 || points.isEmpty()) return@Canvas

        val values = points.map { it.numericValue?.toFloatOrNull() }
        if (values.any { it == null }) return@Canvas
        val days = points.map { point -> point.observedOn?.value?.let { runCatching { LocalDate.parse(it) }.getOrNull() }?.toEpochDay()?.toFloat() }
        if (days.any { it == null }) return@Canvas
        val numbers = values.mapNotNull { it }
        val epochDays = days.mapNotNull { it }
        val minY = numbers.min()
        val maxY = numbers.max()
        val spanY = (maxY - minY).takeIf { it > 0f } ?: 1f
        val minX = epochDays.min()
        val maxX = epochDays.max()
        val spanX = (maxX - minX).takeIf { it > 0f } ?: 1f

        // 坐标轴
        val axisWidth = 1.dp.toPx()
        drawLine(axisColor, Offset(padLeft, padTop), Offset(padLeft, padTop + h), strokeWidth = axisWidth)
        drawLine(axisColor, Offset(padLeft, padTop + h), Offset(padLeft + w, padTop + h), strokeWidth = axisWidth)
        // 纵轴上下限、横轴首尾日期
        val maxYText = formatValue(maxY.toDouble())
        val minYText = formatValue(minY.toDouble())
        val maxLayout = textMeasurer.measure(maxYText, textStyle)
        val minLayout = textMeasurer.measure(minYText, textStyle)
        drawText(maxLayout, topLeft = Offset(padLeft - maxLayout.size.width - 4.dp.toPx(), padTop - maxLayout.size.height / 2f))
        drawText(minLayout, topLeft = Offset(padLeft - minLayout.size.width - 4.dp.toPx(), padTop + h - minLayout.size.height / 2f))
        val first = points.first().observedOn!!.value
        val last = points.last().observedOn!!.value
        val firstLayout = textMeasurer.measure(first, textStyle)
        val lastLayout = textMeasurer.measure(last, textStyle)
        if (points.size > 1) {
            drawText(firstLayout, topLeft = Offset(padLeft, padTop + h + 4.dp.toPx()))
            drawText(lastLayout, topLeft = Offset(padLeft + w - lastLayout.size.width, padTop + h + 4.dp.toPx()))
        } else {
            drawText(firstLayout, topLeft = Offset(padLeft + w / 2 - firstLayout.size.width / 2f, padTop + h + 4.dp.toPx()))
        }

        // 点：同一纵值范围内等比缩放；只有一个点居中，并标出数值与日期
        val radius = 6.dp.toPx()
        val sameDay = points.groupBy { it.observedOn!!.value }
        points.forEachIndexed { index, point ->
            val value = numbers[index]
            val day = epochDays[index]
            val x = if (points.size == 1) padLeft + w / 2 else padLeft + (day - minX) / spanX * w
            // 同一天多条结果错开一点，避免完全重叠
            val dayIndex = sameDay.getValue(point.observedOn!!.value).indexOfFirst { it.observationId == point.observationId }
            val y = padTop + h - (value - minY) / spanY * h - dayIndex * (radius * 2.2f)
            drawCircle(pointColor, radius = radius, center = Offset(x, y))
            if (points.size == 1) {
                val label = textMeasurer.measure("${point.value} ${unit ?: ""} · ${point.observedOn!!.value}", textStyle)
                val left = if (x + radius + 8.dp.toPx() + label.size.width < size.width) x + radius + 8.dp.toPx() else x - radius - 8.dp.toPx() - label.size.width
                drawText(label, topLeft = Offset(left, y - label.size.height / 2f))
            }
        }
    }
}

private fun formatValue(value: Double): String = if (value == value.roundToLong().toDouble()) value.roundToLong().toString() else value.toString()
