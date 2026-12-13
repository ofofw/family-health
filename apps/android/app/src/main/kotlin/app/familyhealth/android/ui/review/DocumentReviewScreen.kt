package app.familyhealth.android.ui.review

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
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
import app.familyhealth.android.ui.formatTimestamp
import app.familyhealth.android.ui.violationText
import app.familyhealth.core.ApiError
import app.familyhealth.core.ConfirmationItem
import app.familyhealth.core.Observation
import app.familyhealth.core.ReviewDocument
import app.familyhealth.core.ReviewField
import app.familyhealth.core.Session
import kotlin.math.roundToInt

/**
 * 资料核对页（SLC-002）：归属 / 日期 / 类型 / 医疗机构的候选逐项 采纳·驳回·改填，观察值逐条 确认·更正·驳回。
 * 页面只把 confirmed 当事实；候选与待核对数值明确标为“识别结果”。版本冲突时服务端不写入，页面刷新并提示家人核对后再操作。
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DocumentReviewScreen(
    container: AppContainer,
    session: Session,
    familyId: String,
    documentId: String,
    onBack: (changed: Boolean) -> Unit,
    onOpenOriginal: (sourceFileId: String, page: Int) -> Unit = { _, _ -> },
) {
    val vm: ReviewViewModel = viewModel(
        key = "review/$familyId/$documentId",
        factory = viewModelFactory { initializer { ReviewViewModel(container, session, familyId, documentId) } },
    )
    val state by vm.state.collectAsStateWithLifecycle()
    val doc = state.doc
    Scaffold(
        topBar = {
            TopAppBar(
                title = { AppBarTitle(doc?.title ?: stringResource(R.string.review_title)) },
                navigationIcon = { TextButton(onClick = { onBack(state.changed) }) { Text(stringResource(R.string.nav_back_action)) } },
            )
        },
    ) { padding ->
        Column(
            modifier = Modifier
                .padding(padding)
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            when {
                state.loading && doc == null -> StatusLine(stringResource(R.string.family_loading))

                state.error != null && doc == null -> {
                    val err = state.error!!
                    ErrorPanel(error = err, onRetry = { vm.load() }) {
                        when (err) {
                            is ApiError.NotFound -> TextButton(onClick = { onBack(false) }) { Text(stringResource(R.string.patient_back_to_list_action)) }
                            is ApiError.Unauthenticated -> TextButton(onClick = { container.disconnect() }) { Text(stringResource(R.string.reconnect_action)) }
                            else -> Unit
                        }
                    }
                }

                doc != null -> ReviewBody(doc, state, vm, container, onOpenOriginal)
            }
        }
    }
}

@Composable
private fun noticeText(notice: ReviewNotice): String = when (notice) {
    ReviewNotice.CONFLICT -> stringResource(R.string.review_notice_conflict)
    ReviewNotice.STATE_CONFLICT -> stringResource(R.string.err_state_conflict)
    ReviewNotice.REFRESH -> stringResource(R.string.review_notice_refresh)
    ReviewNotice.GONE -> stringResource(R.string.review_notice_gone)
}

@Composable
private fun ReviewBody(doc: ReviewDocument, state: ReviewUiState, vm: ReviewViewModel, container: AppContainer, onOpenOriginal: (String, Int) -> Unit) {
    val busy = state.busy
    val pendingObservations = doc.pendingObservations()
    // 驳回不可撤销（候选不再出现，重跑识别也不会写回）：先经确认对话框
    var dismissal by remember { mutableStateOf<Dismissal?>(null) }
    var patientPicker by remember { mutableStateOf(false) }
    var dateInput by remember { mutableStateOf(false) }
    var typePicker by remember { mutableStateOf(false) }
    var institutionInput by remember { mutableStateOf(false) }
    var correcting by remember { mutableStateOf<Observation?>(null) }

    RecognitionHeader(doc, busy, onRecognize = vm::recognize)

    state.error?.let { ErrorPanel(error = it, onRetry = { vm.load() }) {
        if (it is ApiError.Unauthenticated) TextButton(onClick = { container.disconnect() }) { Text(stringResource(R.string.reconnect_action)) }
    } }
    state.notice?.let { StatusLine(noticeText(it), color = MaterialTheme.colorScheme.error) }
    state.violations.forEach { StatusLine(violationText(it), color = MaterialTheme.colorScheme.error) }
    state.actionError?.let { err ->
        ErrorPanel(error = err, onRetry = if (state.retryable) ({ vm.retryAction() }) else null) {
            if (state.retryable) {
                StatusLine(stringResource(R.string.review_retry_hint))
                TextButton(onClick = vm::abandonAction) { Text(stringResource(R.string.review_abandon_action)) }
            }
            if (err is ApiError.Unauthenticated) TextButton(onClick = { container.disconnect() }) { Text(stringResource(R.string.reconnect_action)) }
        }
    }

    val hasCandidates = doc.fields.patient.candidate != null || doc.fields.date.candidate != null ||
        doc.fields.documentType.candidate != null || doc.fields.institution.candidate != null || pendingObservations.isNotEmpty()
    if (hasCandidates) StatusLine(stringResource(R.string.review_candidates_hint), color = MaterialTheme.colorScheme.onSurfaceVariant)

    // ---- 归属成员 ----
    val patient = doc.fields.patient
    val patientCandidate = patient.candidate
    FieldRow(
        label = stringResource(R.string.review_section_patient),
        text = when {
            patient.status == "confirmed" -> state.names[patient.value] ?: stringResource(R.string.review_observation_confirmed)
            patientCandidate != null -> candidateText(state.names[patientCandidate.value] ?: patientCandidate.value, patientCandidate.confidence)
            else -> stringResource(R.string.review_patient_pending)
        },
        candidate = patientCandidate != null,
        busy = busy,
        changeLabel = stringResource(if (patient.status == "confirmed") R.string.review_change_action else R.string.review_choose_action),
        onAccept = { vm.accept(ReviewField.PATIENT) },
        onDismiss = { dismissal = Dismissal(false) { vm.dismissCandidate(ReviewField.PATIENT) } },
        onChange = { patientPicker = true },
    )

    // ---- 日期 ----
    val date = doc.fields.date
    val dateCandidate = date.candidate
    FieldRow(
        label = stringResource(R.string.review_section_date),
        text = when {
            date.status == "confirmed" -> formatPartialDate(date.value)
            dateCandidate != null -> candidateText(formatPartialDate(dateCandidate.value), dateCandidate.confidence)
            date.status == "dismissed" -> stringResource(R.string.review_dismissed)
            else -> stringResource(R.string.review_date_missing)
        },
        candidate = dateCandidate != null,
        busy = busy,
        changeLabel = stringResource(if (date.status == "confirmed") R.string.review_refill_action else R.string.review_fill_action),
        onAccept = { vm.accept(ReviewField.DATE) },
        onDismiss = { dismissal = Dismissal(false) { vm.dismissCandidate(ReviewField.DATE) } },
        onChange = { dateInput = true },
    )

    // ---- 资料类型 ----
    val type = doc.fields.documentType
    val typeCandidate = type.candidate
    FieldRow(
        label = stringResource(R.string.review_section_type),
        text = when {
            type.status == "confirmed" -> documentTypeLabel(type.value)
            typeCandidate != null -> candidateText(documentTypeLabel(typeCandidate.value), typeCandidate.confidence)
            type.status == "dismissed" -> stringResource(R.string.review_dismissed)
            else -> stringResource(R.string.review_unfilled)
        },
        candidate = typeCandidate != null,
        busy = busy,
        changeLabel = stringResource(if (type.status == "confirmed") R.string.review_change_action else R.string.review_choose_action),
        onAccept = { vm.accept(ReviewField.TYPE) },
        onDismiss = { dismissal = Dismissal(false) { vm.dismissCandidate(ReviewField.TYPE) } },
        onChange = { typePicker = true },
    )

    // ---- 医疗机构 ----
    val institution = doc.fields.institution
    val institutionCandidate = institution.candidate
    FieldRow(
        label = stringResource(R.string.review_section_institution),
        text = when {
            institution.status == "confirmed" -> institution.value.orEmpty()
            institutionCandidate != null -> candidateText(institutionCandidate.value, institutionCandidate.confidence)
            institution.status == "dismissed" -> stringResource(R.string.review_dismissed)
            else -> stringResource(R.string.review_unfilled)
        },
        candidate = institutionCandidate != null,
        busy = busy,
        changeLabel = stringResource(if (institution.status == "confirmed") R.string.review_refill_action else R.string.review_fill_action),
        onAccept = { vm.accept(ReviewField.INSTITUTION) },
        onDismiss = { dismissal = Dismissal(false) { vm.dismissCandidate(ReviewField.INSTITUTION) } },
        onChange = { institutionInput = true },
    )

    // ---- 指标数值 ----
    SectionTitle(stringResource(R.string.review_section_observations))
    if (doc.observations.isEmpty()) Text(stringResource(R.string.review_no_observations), style = MaterialTheme.typography.bodyMedium)
    doc.observations.forEach { obs ->
        ObservationRow(
            obs = obs,
            busy = busy,
            onConfirm = { vm.confirm(listOf(ConfirmationItem(observationId = obs.id, expectedVersion = obs.version))) },
            onCorrect = { correcting = obs },
            onDismiss = { dismissal = Dismissal(true) { vm.dismissObservation(obs.id, obs.version) } },
        )
    }
    if (pendingObservations.size >= 2) {
        Button(
            onClick = { vm.confirm(pendingObservations.map { ConfirmationItem(observationId = it.id, expectedVersion = it.version) }) },
            enabled = !busy,
            modifier = Modifier.fillMaxWidth().heightIn(min = 56.dp),
        ) { Text(stringResource(R.string.review_confirm_all_action, pendingObservations.size)) }
    }
    HorizontalDivider()
    val confirmedCount = doc.observations.count { it.status == "confirmed" }
    if (!doc.needsReview) {
        StatusLine(stringResource(R.string.review_all_done), color = MaterialTheme.colorScheme.primary)
    } else {
        StatusLine(stringResource(R.string.review_summary, confirmedCount, pendingObservations.size))
    }

    // ---- 原件（SLC-006）：逐份列出，可打开原件查看；结果来源页与正文命中也从这里进入 ----
    SectionTitle(stringResource(R.string.review_section_originals))
    doc.originals.forEach { original ->
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
            Text(
                "${original.fileName} · ${original.pageCount} 页",
                style = MaterialTheme.typography.bodyMedium,
                modifier = Modifier.weight(1f),
            )
            TextButton(onClick = { onOpenOriginal(original.sourceFileId, 1) }, modifier = Modifier.heightIn(min = 48.dp)) { Text(stringResource(R.string.review_open_original_action)) }
        }
    }

    // ---- 对话框 ----
    dismissal?.let { pending ->
        AlertDialog(
            onDismissRequest = { dismissal = null },
            title = { Text(stringResource(R.string.review_dismiss_action)) },
            // 字段候选驳回后不再提出；数值按现行服务端契约在重新识别时会再次作为待核对提出，文案不得承诺“不再提出”
            text = { Text(stringResource(if (pending.observation) R.string.review_observation_dismiss_text else R.string.review_dismiss_dialog_text)) },
            confirmButton = { TextButton(onClick = { dismissal = null; pending.action() }, enabled = !busy) { Text(stringResource(R.string.review_dismiss_confirm_action)) } },
            dismissButton = { TextButton(onClick = { dismissal = null }) { Text(stringResource(R.string.review_dialog_cancel)) } },
        )
    }
    if (patientPicker) {
        val options = state.names.entries.sortedBy { it.value }.map { it.key to it.value }
        ChoiceDialog(
            title = stringResource(R.string.review_dialog_patient_title),
            options = options,
            selected = patient.value,
            onSelect = { patientPicker = false; vm.setPatient(it) },
            onDismiss = { patientPicker = false },
        )
    }
    if (dateInput) {
        TextDialog(
            title = stringResource(R.string.review_dialog_date_title),
            label = stringResource(R.string.review_dialog_date_label_short),
            hint = stringResource(R.string.review_dialog_date_hint),
            initial = "",
            validate = { parsePartialDate(it) != null },
            errorText = stringResource(R.string.review_date_invalid),
            onOk = { text -> dateInput = false; vm.setDate(checkNotNull(parsePartialDate(text))) },
            onDismiss = { dateInput = false },
        )
    }
    if (typePicker) {
        ChoiceDialog(
            title = stringResource(R.string.review_dialog_type_title),
            options = documentTypeOptions(),
            selected = type.value,
            onSelect = { typePicker = false; vm.setType(it) },
            onDismiss = { typePicker = false },
        )
    }
    if (institutionInput) {
        TextDialog(
            title = stringResource(R.string.review_dialog_institution_title),
            label = stringResource(R.string.review_section_institution),
            hint = "",
            initial = institution.value.orEmpty(),
            validate = { it.trim().length in 1..120 },
            errorText = stringResource(R.string.review_institution_invalid),
            onOk = { text -> institutionInput = false; vm.setInstitution(text.trim()) },
            onDismiss = { institutionInput = false },
        )
    }
    correcting?.let { obs ->
        CorrectDialog(
            obs = obs,
            onOk = { item -> correcting = null; vm.confirm(listOf(item)) },
            onDismiss = { correcting = null },
        )
    }
}

@Composable
private fun candidateText(value: String, confidence: Double): String =
    stringResource(R.string.review_candidate, value, (confidence * 100).roundToInt())

/** 识别状态 + 发起/重跑识别入口。识别排队中或进行中不可再次发起（服务端也会 409）。 */
@Composable
private fun RecognitionHeader(doc: ReviewDocument, busy: Boolean, onRecognize: () -> Unit) {
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        val running = doc.recognitionStatus == "queued" || doc.recognitionStatus == "processing"
        StatusLine(
            when (doc.recognitionStatus) {
                "queued" -> stringResource(R.string.review_status_queued)
                "processing" -> stringResource(R.string.review_status_processing)
                "complete" -> stringResource(R.string.review_status_complete)
                "partial" -> stringResource(R.string.review_status_partial)
                "failed" -> stringResource(R.string.review_status_failed, doc.recognition.task?.failureReason ?: "")
                else -> stringResource(R.string.review_status_never)
            },
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        if (!running) {
            TextButton(onClick = onRecognize, enabled = !busy, modifier = Modifier.heightIn(min = 48.dp)) {
                Text(stringResource(if (doc.recognitionStatus == "never") R.string.review_recognize_action else R.string.review_rerecognize_action))
            }
        }
    }
}

/** 一个字段：当前有效值（事实）或候选（明确标为识别结果），加 采纳 / 驳回 / 改填 三个动作；按钮高度 ≥48dp，字体放大时自动换行排列。 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun FieldRow(
    label: String,
    text: String,
    candidate: Boolean,
    busy: Boolean,
    changeLabel: String,
    onAccept: () -> Unit,
    onDismiss: () -> Unit,
    onChange: () -> Unit,
) {
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        SectionTitle(label)
        Text(text, style = MaterialTheme.typography.bodyLarge)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            if (candidate) {
                ActionButton(stringResource(R.string.review_accept_action), busy, onAccept)
                ActionButton(stringResource(R.string.review_dismiss_action), busy, onDismiss)
            }
            ActionButton(changeLabel, busy, onChange)
        }
        HorizontalDivider()
    }
}

/** 一条观察值：pending 明确标“待核对”，confirmed 才是事实（dismissed 按契约不返回，万一返回标“已驳回”）；pending 可 确认 / 更正 / 驳回，其余可更正。 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ObservationRow(obs: Observation, busy: Boolean, onConfirm: () -> Unit, onCorrect: () -> Unit, onDismiss: () -> Unit) {
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        // 按现行契约已驳回的数值不出现在资料详情里；万一返回也标“已驳回”，不当作待核对
        val status = when (obs.status) {
            "confirmed" -> stringResource(R.string.review_observation_confirmed) + (obs.confirmedAt?.let { "（" + formatTimestamp(it) + "）" } ?: "")
            "dismissed" -> stringResource(R.string.review_observation_dismissed)
            else -> stringResource(R.string.review_observation_pending)
        }
        Text(obs.name, style = MaterialTheme.typography.titleSmall)
        Text(status, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
        val parts = buildList {
            val unit = obs.unit
            add(if (unit == null) obs.value else stringResource(R.string.review_observation_value, obs.value, unit))
            obs.referenceRange?.let { add(stringResource(R.string.review_observation_ref, it)) }
            add(when (obs.flag) {
                "low" -> stringResource(R.string.review_flag_low)
                "high" -> stringResource(R.string.review_flag_high)
                "abnormal" -> stringResource(R.string.review_flag_abnormal)
                "normal" -> stringResource(R.string.review_flag_normal)
                else -> ""
            })
            obs.observedOn?.let { add(formatPartialDate(it)) }
        }.filter { it.isNotBlank() }
        Text(parts.joinToString(" · "), style = MaterialTheme.typography.bodyMedium)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            if (obs.status == "pending") {
                ActionButton(stringResource(R.string.review_confirm_action), busy, onConfirm)
            }
            ActionButton(stringResource(R.string.review_correct_action), busy, onCorrect)
            if (obs.status == "pending") {
                ActionButton(stringResource(R.string.review_dismiss_action), busy, onDismiss)
            }
        }
    }
}

@Composable
private fun ActionButton(label: String, busy: Boolean, onClick: () -> Unit) {
    TextButton(onClick = onClick, enabled = !busy, modifier = Modifier.heightIn(min = 48.dp)) { Text(label) }
}

/** 单选对话框（成员 / 资料类型）：整行可点、读屏可操作；选中后立即提交。 */
@Composable
internal fun ChoiceDialog(title: String, options: List<Pair<String, String>>, selected: String?, onSelect: (String) -> Unit, onDismiss: () -> Unit) {
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(title) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()).heightIn(max = 360.dp)) {
                options.forEach { (id, label) ->
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier
                            .fillMaxWidth()
                            .heightIn(min = 48.dp)
                            .clickable(enabled = id != selected, onClickLabel = label, role = Role.RadioButton) { onSelect(id) },
                    ) {
                        RadioButton(selected = id == selected, onClick = null)
                        Text(label, modifier = Modifier.padding(start = 12.dp))
                    }
                }
            }
        },
        confirmButton = {},
        dismissButton = { TextButton(onClick = onDismiss) { Text(stringResource(R.string.review_dialog_cancel)) } },
    )
}

/** 单行文字对话框（日期 / 医疗机构）：本地先按契约校验，不合法时“确定”不可用并说明原因。 */
@Composable
private fun TextDialog(
    title: String,
    label: String,
    hint: String,
    initial: String,
    validate: (String) -> Boolean,
    errorText: String,
    onOk: (String) -> Unit,
    onDismiss: () -> Unit,
) {
    var text by remember { mutableStateOf(initial) }
    val valid = validate(text)
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(title) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(value = text, onValueChange = { text = it }, label = { Text(label) }, singleLine = true, modifier = Modifier.fillMaxWidth())
                if (hint.isNotEmpty()) Text(hint, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                if (!valid) Text(errorText, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
            }
        },
        confirmButton = { TextButton(onClick = { onOk(text) }, enabled = valid) { Text(stringResource(R.string.review_dialog_ok)) } },
        dismissButton = { TextButton(onClick = onDismiss) { Text(stringResource(R.string.review_dialog_cancel)) } },
    )
}

/**
 * 更正数值：数值必填；单位、检查日期只在改动时提交（留空=清空）。确认后以人工值为准，并记录确认人与时间。
 */
/** 待确认的驳回：字段候选（驳回后不再提出）或数值（重新识别时会再次提出），确认文案随之不同。 */
private class Dismissal(val observation: Boolean, val action: () -> Unit)

@Composable
private fun CorrectDialog(obs: Observation, onOk: (ConfirmationItem) -> Unit, onDismiss: () -> Unit) {
    var value by remember { mutableStateOf(obs.value) }
    var unit by remember { mutableStateOf(obs.unit.orEmpty()) }
    var date by remember { mutableStateOf(obs.observedOn?.takeIf { it.precision == "day" }?.value ?: obs.observedOn?.value.orEmpty()) }
    val dateOk = date.isBlank() || parsePartialDate(date) != null
    val valid = value.isNotBlank() && value.length <= 60 && unit.length <= 40 && dateOk
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(R.string.review_dialog_correct_title)) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(value = value, onValueChange = { value = it }, label = { Text(stringResource(R.string.review_dialog_value_label)) }, singleLine = true, modifier = Modifier.fillMaxWidth(), isError = value.isBlank())
                if (value.isBlank()) Text(stringResource(R.string.review_value_required), color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
                OutlinedTextField(value = unit, onValueChange = { unit = it }, label = { Text(stringResource(R.string.review_dialog_unit_label)) }, singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = date, onValueChange = { date = it }, label = { Text(stringResource(R.string.review_dialog_date_label)) }, singleLine = true, modifier = Modifier.fillMaxWidth(), isError = !dateOk)
                if (!dateOk) Text(stringResource(R.string.review_date_invalid), color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
            }
        },
        confirmButton = {
            TextButton(
                onClick = {
                    val unitNow = unit.trim()
                    val dateNow = date.trim()
                    onOk(
                        ConfirmationItem(
                            observationId = obs.id,
                            expectedVersion = obs.version,
                            value = value.trim(),
                            unit = unitNow.takeIf { it.isNotEmpty() && it != obs.unit },
                            clearUnit = unitNow.isEmpty() && obs.unit != null,
                            observedOn = dateNow.takeIf { it != obs.observedOn?.value.orEmpty() }?.let { parsePartialDate(it) },
                            clearObservedOn = dateNow.isEmpty() && obs.observedOn != null,
                        ),
                    )
                },
                enabled = valid,
            ) { Text(stringResource(R.string.review_dialog_ok)) }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text(stringResource(R.string.review_dialog_cancel)) } },
    )
}
