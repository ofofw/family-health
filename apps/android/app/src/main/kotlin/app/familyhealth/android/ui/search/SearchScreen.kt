package app.familyhealth.android.ui.search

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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ListItem
import androidx.compose.material3.ListItemDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import app.familyhealth.android.AppContainer
import app.familyhealth.android.R
import app.familyhealth.android.ui.AppBarTitle
import app.familyhealth.android.ui.ErrorPanel
import app.familyhealth.android.ui.StatusLine
import app.familyhealth.android.ui.review.ChoiceDialog
import app.familyhealth.android.ui.review.documentTypeLabel
import app.familyhealth.android.ui.review.formatPartialDate
import app.familyhealth.core.ApiError
import app.familyhealth.core.DocumentTypes
import app.familyhealth.core.InputValidation
import app.familyhealth.core.SearchMatch
import app.familyhealth.core.Violation
import app.familyhealth.core.IntakeDocument
import app.familyhealth.core.PartialDate
import app.familyhealth.core.SearchQuery
import app.familyhealth.core.Session
import kotlinx.coroutines.flow.StateFlow

/**
 * 查报告（固定成员）与搜索全家资料共用一页：条件区固定在上方，结果列表按资料日期倒序；行上给出日期精度、标题与命中字段，
 * 正文命中可直达原件来源页。条件、结果与滚动位置由本页的 ViewModel 与列表状态保留：打开一条资料再返回，仍停在原处（AC-616）。
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SearchScreen(
    container: AppContainer,
    session: Session,
    familyId: String,
    patientId: String?,
    needsRefresh: StateFlow<Boolean>,
    onConsumedRefresh: () -> Unit,
    onBack: () -> Unit,
    onOpenDocument: (String) -> Unit,
    onOpenOriginal: (documentId: String, sourceFileId: String, page: Int) -> Unit,
) {
    val vm: SearchViewModel = viewModel(
        key = "search/$familyId/${patientId ?: "family"}",
        factory = viewModelFactory { initializer { SearchViewModel(container, session, familyId, patientId) } },
    )
    val state by vm.state.collectAsStateWithLifecycle()
    val refreshRequested by needsRefresh.collectAsStateWithLifecycle()
    LaunchedEffect(refreshRequested) {
        if (refreshRequested) {
            vm.refreshInPlace()
            onConsumedRefresh()
        }
    }
    val listState = rememberLazyListState()
    var typePicker by rememberSaveable { mutableStateOf(false) }
    var showDates by rememberSaveable { mutableStateOf(state.query.dateFrom != null || state.query.dateTo != null) }
    val allTypes = stringResource(R.string.search_type_all)
    val typeLabel = state.query.documentType?.let { documentTypeLabel(it) } ?: allTypes

    Scaffold(
        topBar = {
            TopAppBar(
                title = { AppBarTitle(stringResource(if (patientId != null) R.string.search_title_patient else R.string.search_title_family)) },
                navigationIcon = { TextButton(onClick = onBack) { Text(stringResource(R.string.nav_back_action)) } },
            )
        },
    ) { padding ->
        Column(
            modifier = Modifier
                .padding(padding)
                .fillMaxSize(),
        ) {
            // ---- 条件区 ----
            Column(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                OutlinedTextField(
                    value = state.query.q,
                    onValueChange = { vm.update(state.query.copy(q = it)) },
                    label = { Text(stringResource(R.string.search_keyword_label)) },
                    placeholder = { Text(stringResource(R.string.search_keyword_hint)) },
                    singleLine = true,
                    isError = state.violations.any { it.field == "q" },
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                    modifier = Modifier.fillMaxWidth(),
                )
                Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
                    TextButton(onClick = { typePicker = true }) { Text(stringResource(R.string.search_type_action, typeLabel)) }
                    TextButton(onClick = { showDates = !showDates }) { Text(stringResource(R.string.search_date_action, dateRangeLabel(state.query))) }
                }
                if (showDates) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedTextField(
                            value = state.query.dateFrom.orEmpty(),
                            onValueChange = { vm.update(state.query.copy(dateFrom = it.ifBlank { null })) },
                            label = { Text(stringResource(R.string.search_date_from_label)) },
                            singleLine = true,
                            isError = state.violations.any { it.field == "dateFrom" },
                            modifier = Modifier.weight(1f),
                        )
                        OutlinedTextField(
                            value = state.query.dateTo.orEmpty(),
                            onValueChange = { vm.update(state.query.copy(dateTo = it.ifBlank { null })) },
                            label = { Text(stringResource(R.string.search_date_to_label)) },
                            singleLine = true,
                            isError = state.violations.any { it.field == "dateTo" },
                            modifier = Modifier.weight(1f),
                        )
                    }
                }
                Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                    Checkbox(
                        checked = state.query.includeDuplicates,
                        onCheckedChange = { vm.update(state.query.copy(includeDuplicates = it)) },
                    )
                    Text(
                        stringResource(R.string.search_include_duplicates),
                        style = MaterialTheme.typography.bodyMedium,
                        modifier = Modifier
                            .clickable(enabled = true, role = Role.Checkbox) { vm.update(state.query.copy(includeDuplicates = !state.query.includeDuplicates)) }
                            .padding(vertical = 12.dp),
                    )
                }
                state.violations.forEach { StatusLine(violationLine(it, state.query), color = MaterialTheme.colorScheme.error) }
            }

            // ---- 结果区（状态分派见 SearchResults） ----
            SearchResults(
                state = state,
                familyScope = patientId == null,
                listState = listState,
                onRetry = { vm.retry() },
                onBack = onBack,
                onDisconnect = { container.disconnect() },
                onOpenDocument = onOpenDocument,
                onOpenOriginal = onOpenOriginal,
                onLoadMore = { vm.loadMore() },
            )
        }
    }

    if (typePicker) {
        ChoiceDialog(
            title = stringResource(R.string.search_type_dialog_title),
            options = listOf("all" to allTypes) + DocumentTypes.ORDER.map { it to documentTypeLabel(it) },
            selected = state.query.documentType ?: "all",
            onSelect = { id -> typePicker = false; vm.update(state.query.copy(documentType = id.takeIf { it != "all" })) },
            onDismiss = { typePicker = false },
        )
    }
}

/**
 * 结果区的几种状态只在这里分派：整页加载 / 失败说明（列表为空时）/ 无结果 / 列表。无结果与请求失败是两种不同的提示，
 * 失败绝不显示成「没有结果」（AC-617）；从资料页返回时的静默刷新失败保留列表，只在列表顶部给错误行（AC-616）。
 * 不依赖 ViewModel，可直接以给定状态渲染验证。
 */
@Composable
internal fun SearchResults(
    state: SearchState,
    familyScope: Boolean,
    listState: LazyListState,
    onRetry: () -> Unit,
    onBack: () -> Unit,
    onDisconnect: () -> Unit,
    onOpenDocument: (String) -> Unit,
    onOpenOriginal: (documentId: String, sourceFileId: String, page: Int) -> Unit,
    onLoadMore: () -> Unit,
) {
    val error = state.error
    when {
        state.loading && state.items.isEmpty() -> StatusLine(stringResource(R.string.search_loading), modifier = Modifier.fillMaxWidth().padding(20.dp))

        error != null && state.items.isEmpty() -> ErrorPanel(error = error, onRetry = onRetry, modifier = Modifier.padding(20.dp)) {
            if (error is ApiError.Unauthenticated) TextButton(onClick = onDisconnect) { Text(stringResource(R.string.reconnect_action)) }
            else if (error is ApiError.NotFound) TextButton(onClick = onBack) { Text(stringResource(R.string.nav_back_action)) }
        }

        state.items.isEmpty() -> StatusLine(stringResource(R.string.search_empty), modifier = Modifier.fillMaxWidth().padding(20.dp), color = MaterialTheme.colorScheme.onSurfaceVariant)

        else -> LazyColumn(state = listState, modifier = Modifier.fillMaxSize(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            item {
                when {
                    state.loading -> StatusLine(stringResource(R.string.search_updating), modifier = Modifier.padding(horizontal = 20.dp))
                    // 静默刷新失败：列表保留的是之前的结果，说明一句并给重试
                    error != null -> Column(Modifier.fillMaxWidth().padding(horizontal = 20.dp)) {
                        StatusLine(stringResource(R.string.search_refresh_failed), color = MaterialTheme.colorScheme.error)
                        ErrorPanel(error = error, onRetry = onRetry)
                    }
                }
            }
            items(state.items, key = { it.id }) { doc ->
                SearchResultRow(
                    doc = doc,
                    keyword = state.query.keyword,
                    patientName = if (familyScope) state.names[doc.patientId] else null,
                    familyScope = familyScope,
                    onOpen = { onOpenDocument(doc.id) },
                    onOpenOriginal = onOpenOriginal,
                )
            }
            item {
                Column(Modifier.padding(horizontal = 20.dp, vertical = 8.dp)) {
                    when {
                        state.nextCursor == null -> if (!state.loading) StatusLine(stringResource(R.string.search_end_of_list, state.items.size), color = MaterialTheme.colorScheme.onSurfaceVariant)
                        state.loadingMore -> StatusLine(stringResource(R.string.search_loading_more))
                        else -> TextButton(onClick = onLoadMore, modifier = Modifier.heightIn(min = 56.dp)) { Text(stringResource(R.string.search_load_more_action)) }
                    }
                    state.moreError?.let { more ->
                        ErrorPanel(error = more, onRetry = onLoadMore) {
                            if (more is ApiError.Unauthenticated) TextButton(onClick = onDisconnect) { Text(stringResource(R.string.reconnect_action)) }
                        }
                    }
                }
            }
            item { Spacer(Modifier.height(16.dp)) }
        }
    }
}

@Composable
private fun dateRangeLabel(query: SearchQuery): String {
    val unlimited = stringResource(R.string.search_date_unlimited)
    val from = query.dateFrom ?: unlimited
    val to = query.dateTo ?: unlimited
    return "$from – $to"
}

/** 本地校验不通过的搜索条件（与服务端同一口径）；不满足时整组条件不发请求。 */
@Composable
internal fun violationLine(v: Violation, query: SearchQuery): String = when {
    v.field == "q" && v.reason == "too_long" -> stringResource(R.string.v_q_too_long)
    v.field == "dateFrom" && v.reason == "invalid" && InputValidation.dateFromAfterTo(query) -> stringResource(R.string.v_date_from_before_to)
    v.field == "dateFrom" && v.reason == "invalid" -> stringResource(R.string.v_date_from_invalid)
    v.field == "dateTo" && v.reason == "invalid" -> stringResource(R.string.v_date_to_invalid)
    else -> stringResource(R.string.v_generic, v.field, v.reason)
}

/** 一行结果：日期精度 + 标题 + 命中字段；全家搜索时标明成员或“待归档”；正文命中给出“查看原件第 N 页”。 */
@Composable
private fun SearchResultRow(
    doc: IntakeDocument,
    keyword: String?,
    patientName: String?,
    familyScope: Boolean,
    onOpen: () -> Unit,
    onOpenOriginal: (String, String, Int) -> Unit,
) {
    val containerColor = MaterialTheme.colorScheme.surfaceContainer
    val match = doc.match
    ListItem(
        headlineContent = { Text(doc.title, style = MaterialTheme.typography.titleMedium) },
        supportingContent = {
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(dateLine(doc.date), style = MaterialTheme.typography.bodyMedium)
                if (match != null) Text(matchLine(match, keyword), style = MaterialTheme.typography.bodyMedium) // 命中字段与片段
                if (familyScope) Text(stringResource(if (doc.patientId == null) R.string.search_row_unassigned else R.string.search_row_patient, patientName ?: ""), style = MaterialTheme.typography.bodyMedium)
            }
        },
        trailingContent = {
            val sourceFileId = match?.sourceFileId
            val page = match?.page
            if (match?.field == "page_text" && sourceFileId != null && page != null) {
                TextButton(onClick = { onOpenOriginal(doc.id, sourceFileId, page) }) { Text(stringResource(R.string.search_open_original_page_action, page)) }
            }
        },
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp)
            .clip(CardDefaults.shape)
            .background(containerColor)
            .clickable(onClickLabel = stringResource(R.string.search_open_action), role = Role.Button, onClick = onOpen)
            .heightIn(min = 56.dp),
        colors = ListItemDefaults.colors(containerColor = containerColor),
    )
}

/** 日期按原精度显示并标明精度，不把月/年精度补成日（AC-616）。 */
@Composable
internal fun dateLine(date: PartialDate?): String = when (date?.precision) {
    "day" -> stringResource(R.string.search_row_date_precision_day, formatPartialDate(date))
    "month" -> stringResource(R.string.search_row_date_precision_month, formatPartialDate(date))
    "year" -> stringResource(R.string.search_row_date_precision_year, formatPartialDate(date))
    null -> stringResource(R.string.search_row_date_missing)
    else -> formatPartialDate(date)
}

@Composable
internal fun matchFieldLabel(field: String): String = when (field) {
    "title" -> stringResource(R.string.search_match_field_title)
    "patient" -> stringResource(R.string.search_match_field_patient)
    "institution" -> stringResource(R.string.search_match_field_institution)
    "observation" -> stringResource(R.string.search_match_field_observation)
    "page_text" -> stringResource(R.string.search_match_field_page_text)
    else -> field
}

/** “命中字段：「片段」”，片段里的命中词加粗（位置按契约的码点偏移换算）。 */
@Composable
internal fun matchLine(match: SearchMatch, keyword: String?): AnnotatedString {
    val prefix = stringResource(R.string.search_match_line, matchFieldLabel(match.field))
    val suffix = stringResource(R.string.search_match_line_end)
    val range = if (keyword != null) match.highlightRange(keyword) else null
    val snippet = match.snippet
    return buildAnnotatedString {
        append(prefix)
        if (range == null) append(snippet)
        else {
            append(snippet.substring(0, range.first))
            pushStyle(SpanStyle(fontWeight = FontWeight.Bold))
            append(snippet.substring(range))
            pop()
            append(snippet.substring(range.last + 1))
        }
        append(suffix)
    }
}
