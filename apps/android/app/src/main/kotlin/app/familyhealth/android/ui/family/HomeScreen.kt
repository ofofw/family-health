package app.familyhealth.android.ui.family

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.material3.TextButton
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
import app.familyhealth.android.ui.ErrorPanel
import app.familyhealth.android.ui.CurrentCreate
import app.familyhealth.android.ui.collectStatus
import app.familyhealth.android.ui.SectionTitle
import app.familyhealth.android.ui.StatusLine
import app.familyhealth.core.ApiError
import app.familyhealth.core.FamilyCreateRequest
import app.familyhealth.core.FamilyCreated
import app.familyhealth.core.IdempotentCreate
import app.familyhealth.core.InputValidation
import app.familyhealth.core.Session

/** 创建家庭是一次幂等创建；打开已有家庭在本地校验 ID 形式后直接进入该家庭的档案页。 */
class HomeViewModel(container: AppContainer, session: Session) : ViewModel() {
    private val api = container.api(session)

    val create = CurrentCreate<FamilyCreateRequest, FamilyCreated>()

    fun submitCreate(displayName: String) {
        require(InputValidation.familyCreate(FamilyCreateRequest(displayName)).isEmpty())
        create.start(FamilyCreateRequest(displayName), "createFamily", viewModelScope) { request, key ->
            api.createFamily(request, key)
        }
    }

    fun retryCreate() = create.retry()

    fun abandonCreate() = create.abandon()
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HomeScreen(container: AppContainer, onFamilyCreated: (String) -> Unit, onFamilyOpened: (String) -> Unit) {
    val session = container.session.collectAsStateWithLifecycle().value ?: return
    val vm: HomeViewModel = viewModel(key = "home", factory = viewModelFactory { initializer { HomeViewModel(container, session) } })
    val familyNameInvalid = stringResource(R.string.home_family_name_invalid)
    var familyName by rememberSaveable { mutableStateOf("") }
    var familyIdInput by rememberSaveable { mutableStateOf("") }
    var nameViolation by rememberSaveable { mutableStateOf<String?>(null) }
    var idViolation by rememberSaveable { mutableStateOf(false) }
    val createStatus by vm.create.collectStatus()

    (createStatus as? IdempotentCreate.State.Success)?.let { success ->
        LaunchedEffect(success) { onFamilyCreated(success.value.family.id) }
    }

    Scaffold(topBar = { TopAppBar(title = { AppBarTitle(stringResource(R.string.home_title)) }) }) { padding ->
        Column(
            modifier = Modifier
                .padding(padding)
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            SectionTitle(stringResource(R.string.home_create_family_title))
            OutlinedTextField(
                value = familyName,
                onValueChange = { familyName = it; nameViolation = null },
                label = { Text(stringResource(R.string.family_name_label)) },
                isError = nameViolation != null,
                supportingText = nameViolation?.let { text -> { Text(text) } },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Text, autoCorrectEnabled = false),
                modifier = Modifier.fillMaxWidth(),
            )
            Button(
                onClick = {
                    val violation = InputValidation.displayName(familyName)
                    if (violation != null) {
                        nameViolation = familyNameInvalid
                    } else {
                        vm.submitCreate(familyName)
                    }
                },
                // 只有空闲时可发起：结果未定必须走“重试”（同一幂等键），不能另起一次新的逻辑创建
                enabled = createStatus is IdempotentCreate.State.Idle,
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 56.dp),
            ) {
                Text(stringResource(R.string.home_create_family_action))
            }
            when (val status = createStatus) {
                is IdempotentCreate.State.Submitting -> StatusLine(stringResource(R.string.home_family_submitting))
                is IdempotentCreate.State.Retryable -> ErrorPanel(status.error, onRetry = { vm.retryCreate() }) {
                    TextButton(onClick = { vm.abandonCreate() }) { Text(stringResource(R.string.patient_abandon_action)) }
                }
                is IdempotentCreate.State.Rejected -> ErrorPanel(status.error, onRetry = null) {
                    if (status.error is ApiError.Unauthenticated) {
                        TextButton(onClick = { container.disconnect() }) { Text(stringResource(R.string.reconnect_action)) }
                    } else {
                        TextButton(onClick = { vm.abandonCreate() }) { Text(stringResource(R.string.patient_back_action)) }
                    }
                }
                else -> Unit
            }
            HorizontalDivider()
            SectionTitle(stringResource(R.string.home_open_family_title))
            OutlinedTextField(
                value = familyIdInput,
                onValueChange = { familyIdInput = it; idViolation = false },
                label = { Text(stringResource(R.string.family_id_label)) },
                isError = idViolation,
                supportingText = if (idViolation) {
                    { Text(stringResource(R.string.family_id_invalid)) }
                } else {
                    null
                },
                singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Ascii, autoCorrectEnabled = false),
                modifier = Modifier.fillMaxWidth(),
            )
            Button(
                onClick = {
                    val id = familyIdInput.trim()
                    if (InputValidation.isUuid(id)) onFamilyOpened(id.lowercase()) else idViolation = true
                },
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 56.dp),
            ) {
                Text(stringResource(R.string.home_open_family_action))
            }
        }
    }
}
