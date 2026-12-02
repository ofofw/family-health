package app.familyhealth.android.ui.patient

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import app.familyhealth.android.AppContainer
import app.familyhealth.android.R
import app.familyhealth.android.ui.AppBarTitle
import app.familyhealth.android.ui.CurrentCreate
import app.familyhealth.android.ui.ErrorPanel
import app.familyhealth.android.ui.collectStatus
import app.familyhealth.android.ui.StatusLine
import app.familyhealth.android.ui.violationText
import app.familyhealth.core.ApiError
import app.familyhealth.core.IdempotentCreate
import app.familyhealth.core.InputValidation
import app.familyhealth.core.Patient
import app.familyhealth.core.PatientCreateRequest
import app.familyhealth.core.Session
import java.time.Instant
import java.time.ZoneOffset

class PatientNewViewModel(container: AppContainer, session: Session, val familyId: String) : ViewModel() {
    private val api = container.api(session)

    val create = CurrentCreate<PatientCreateRequest, Patient>()

    fun submit(displayName: String, birthDate: String?) {
        val request = PatientCreateRequest(displayName, birthDate)
        require(InputValidation.patientCreate(request).isEmpty()) { "本地校验未通过不得提交" }
        create.start(request, "createPatient", viewModelScope) { req, key -> api.createPatient(familyId, req, key) }
    }

    fun retry() = create.retry()

    fun abandon() = create.abandon()
}

/** 新建档案：称呼必填、出生日期可选。提交结果未确认时沿用同一幂等键重试，不会重复建档。 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PatientNewScreen(
    container: AppContainer,
    session: Session,
    familyId: String,
    onBack: () -> Unit,
    onCreated: (String) -> Unit,
) {
    val vm: PatientNewViewModel = viewModel(
        key = "patients/new/$familyId",
        factory = viewModelFactory { initializer { PatientNewViewModel(container, session, familyId) } },
    )
    var displayName by rememberSaveable { mutableStateOf("") }
    var birthDate by rememberSaveable { mutableStateOf<String?>(null) }
    var violations by remember { mutableStateOf<List<app.familyhealth.core.Violation>>(emptyList()) }
    var showDatePicker by rememberSaveable { mutableStateOf(false) }
    val createStatus by vm.create.collectStatus()
    val success = createStatus as? IdempotentCreate.State.Success
    LaunchedEffect(success) { success?.let { onCreated(it.value.id) } }

    if (showDatePicker) {
        val pickerState = rememberDatePickerState(initialSelectedDateMillis = birthDate?.let { Instant.parse("${it}T00:00:00Z").toEpochMilli() })
        DatePickerDialog(
            onDismissRequest = { showDatePicker = false },
            confirmButton = {
                TextButton(onClick = {
                    pickerState.selectedDateMillis?.let { millis ->
                        birthDate = Instant.ofEpochMilli(millis).atZone(ZoneOffset.UTC).toLocalDate().toString()
                    }
                    showDatePicker = false
                    violations = violations.filterNot { it.field == "birthDate" }
                }) { Text(stringResource(R.string.patient_date_ok)) }
            },
            dismissButton = { TextButton(onClick = { showDatePicker = false }) { Text(stringResource(R.string.patient_date_cancel)) } },
        ) {
            DatePicker(state = pickerState)
        }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { AppBarTitle(stringResource(R.string.patient_new_title)) },
                navigationIcon = { TextButton(onClick = onBack) { Text(stringResource(R.string.nav_back_action)) } },
            )
        },
    ) { padding ->
        Column(
            modifier = Modifier
                .padding(padding)
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            val nameViolation = violations.firstOrNull { it.field == "displayName" }
            OutlinedTextField(
                value = displayName,
                onValueChange = { displayName = it; violations = violations.filterNot { v -> v.field == "displayName" } },
                label = { Text(stringResource(R.string.patient_display_name_label)) },
                placeholder = { Text(stringResource(R.string.patient_display_name_hint)) },
                isError = nameViolation != null,
                supportingText = nameViolation?.let { v -> { Text(violationText(v)) } },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Text, autoCorrectEnabled = false),
                modifier = Modifier.fillMaxWidth(),
            )
            val birthViolation = violations.firstOrNull { it.field == "birthDate" }
            OutlinedTextField(
                value = birthDate?.let { app.familyhealth.android.ui.formatDate(it) } ?: "",
                onValueChange = { },
                readOnly = true,
                label = { Text(stringResource(R.string.patient_birth_date_label)) },
                isError = birthViolation != null,
                supportingText = birthViolation?.let { v -> { Text(violationText(v)) } },
                trailingIcon = {
                    Row {
                        TextButton(onClick = { showDatePicker = true }) { Text(stringResource(R.string.patient_pick_birth_date_action)) }
                        if (birthDate != null) {
                            TextButton(onClick = {
                                birthDate = null
                                violations = violations.filterNot { v -> v.field == "birthDate" }
                            }) { Text(stringResource(R.string.patient_birth_date_clear_action)) }
                        }
                    }
                },
                modifier = Modifier.fillMaxWidth(),
            )
            Button(
                onClick = {
                    val request = PatientCreateRequest(displayName, birthDate)
                    val found = InputValidation.patientCreate(request)
                    if (found.isEmpty()) vm.submit(displayName, birthDate) else violations = found
                },
                // 只有空闲时可发起：结果未定必须走“重试”（同一幂等键），不能另起一次新的逻辑创建
                enabled = createStatus is IdempotentCreate.State.Idle,
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 56.dp),
            ) {
                Text(stringResource(R.string.patient_create_action))
            }
            when (val status = createStatus) {
                is IdempotentCreate.State.Submitting -> StatusLine(stringResource(R.string.patient_submitting))
                is IdempotentCreate.State.Retryable -> ErrorPanel(status.error, onRetry = { vm.retry() }) {
                    StatusLine(stringResource(R.string.patient_retry_hint))
                    TextButton(onClick = { vm.abandon() }) { Text(stringResource(R.string.patient_abandon_action)) }
                }
                is IdempotentCreate.State.Rejected -> ErrorPanel(status.error, onRetry = null) {
                    if (status.error is ApiError.Unauthenticated) {
                        TextButton(onClick = { container.disconnect() }) { Text(stringResource(R.string.reconnect_action)) }
                    } else {
                        TextButton(onClick = { vm.abandon() }) { Text(stringResource(R.string.patient_back_action)) }
                    }
                }
                else -> Unit
            }
        }
    }
}
