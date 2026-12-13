package app.familyhealth.android.ui.patient

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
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
import app.familyhealth.android.ui.ErrorPanel
import app.familyhealth.android.ui.SectionTitle
import app.familyhealth.android.ui.StatusLine
import app.familyhealth.android.ui.formatDate
import app.familyhealth.android.ui.formatTimestamp
import app.familyhealth.core.ApiError
import app.familyhealth.core.Patient
import app.familyhealth.core.Session
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

sealed interface DetailState {
    data object Loading : DetailState
    data class Ready(val patient: Patient) : DetailState
    data class Failed(val error: ApiError) : DetailState
}

class PatientViewModel(container: AppContainer, session: Session, private val familyId: String, private val patientId: String) : ViewModel() {
    private val api = container.api(session)
    private val _state = MutableStateFlow<DetailState>(DetailState.Loading)
    val state: StateFlow<DetailState> = _state.asStateFlow()
    private var job: Job? = null

    init {
        load()
    }

    fun load() {
        job?.cancel()
        _state.value = DetailState.Loading
        job = viewModelScope.launch {
            _state.value = try {
                val patient = api.getPatient(familyId, patientId)
                // 客户端复核：返回的必须正是请求的那份档案
                if (patient.id != patientId || patient.familyId != familyId) {
                    throw ApiError.BadResponse("返回的档案与请求不符")
                }
                DetailState.Ready(patient)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                DetailState.Failed(e.asApiError())
            }
        }
    }

    private fun Throwable.asApiError(): ApiError = this as? ApiError ?: ApiError.BadResponse("未预料的错误: $this", this)
}

/** 档案详情：只读展示 SLC-001 的患者字段。404 的文案不区分“不存在”与“无权查看”（AC-005）。 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PatientScreen(
    container: AppContainer,
    session: Session,
    familyId: String,
    patientId: String,
    onBack: () -> Unit,
    onOpenDocument: (String) -> Unit = {},
    needsRefresh: StateFlow<Boolean> = MutableStateFlow(false),
    onConsumedRefresh: () -> Unit = {},
    onSearch: () -> Unit = {},
    onIndicators: () -> Unit = {},
) {
    val vm: PatientViewModel = viewModel(
        key = "patients/$familyId/$patientId",
        factory = viewModelFactory { initializer { PatientViewModel(container, session, familyId, patientId) } },
    )
    val state by vm.state.collectAsStateWithLifecycle()
    val patient = (state as? DetailState.Ready)?.patient

    Scaffold(
        topBar = {
            TopAppBar(
                title = { AppBarTitle(patient?.displayName ?: stringResource(R.string.patient_detail_title)) },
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
            when (val current = state) {
                is DetailState.Loading -> StatusLine(stringResource(R.string.family_loading))
                is DetailState.Failed -> ErrorPanel(error = current.error, onRetry = { vm.load() }) {
                    when (current.error) {
                        is ApiError.NotFound -> TextButton(onClick = onBack) { Text(stringResource(R.string.patient_back_to_list_action)) }
                        is ApiError.Unauthenticated -> TextButton(onClick = { container.disconnect() }) { Text(stringResource(R.string.reconnect_action)) }
                        else -> Unit
                    }
                }
                is DetailState.Ready -> {
                    SectionTitle(stringResource(R.string.patient_detail_section))
                    DetailRow(stringResource(R.string.patient_detail_name_label), current.patient.displayName)
                    HorizontalDivider()
                    DetailRow(
                        stringResource(R.string.patient_detail_birth_label),
                        current.patient.birthDate?.let { formatDate(it) } ?: stringResource(R.string.patient_detail_birth_missing),
                    )
                    HorizontalDivider()
                    DetailRow(stringResource(R.string.patient_detail_created_label), formatTimestamp(current.patient.createdAt))
                    HorizontalDivider()
                    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text(stringResource(R.string.patient_detail_id_label), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        SelectionContainer { Text(current.patient.id, style = MaterialTheme.typography.bodyMedium) }
                    }
                    // SLC-006：按关键词 / 类型 / 日期查这位家人的报告；按指标看已确认结果
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(onClick = onSearch) { Text(stringResource(R.string.patient_search_action)) }
                        OutlinedButton(onClick = onIndicators) { Text(stringResource(R.string.patient_indicators_action)) }
                    }
                    IntakePanel(
                        app.familyhealth.core.DocumentApi(container.okHttpClient, session, familyId), patientId, familyId, container::disconnect,
                        onOpenDocument, needsRefresh, onConsumedRefresh,
                    )
                }
            }
        }
    }
}

@Composable
private fun DetailRow(label: String, value: String) {
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(label, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(value, style = MaterialTheme.typography.bodyLarge)
    }
}
