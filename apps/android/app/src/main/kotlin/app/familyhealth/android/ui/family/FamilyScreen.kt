package app.familyhealth.android.ui.family

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ListItem
import androidx.compose.material3.ListItemDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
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
import app.familyhealth.android.ui.StatusLine
import app.familyhealth.android.ui.formatDate
import app.familyhealth.core.ApiError
import app.familyhealth.core.Patient
import app.familyhealth.core.PatientListController
import app.familyhealth.core.Session
import kotlinx.coroutines.flow.StateFlow

/** 一个家庭一个 ViewModel（导航条目按 familyId 区分），因此列表控制器天然按家庭隔离。 */
class FamilyViewModel(container: AppContainer, session: Session, familyId: String) : ViewModel() {
    val list: PatientListController = PatientListController(container.api(session), familyId, viewModelScope)

    init {
        list.refresh()
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun FamilyScreen(
    container: AppContainer,
    session: Session,
    familyId: String,
    needsRefresh: StateFlow<Boolean>,
    onConsumedRefresh: () -> Unit,
    onSwitchFamily: () -> Unit,
    onTrash: () -> Unit,
    onNewPatient: () -> Unit,
    onOpenPatient: (String) -> Unit,
    onReviewQueue: () -> Unit = {},
    onSearchFamily: () -> Unit = {},
) {
    val vm: FamilyViewModel = viewModel(
        key = "family/$familyId",
        factory = viewModelFactory { initializer { FamilyViewModel(container, session, familyId) } },
    )
    val state by vm.list.state.collectAsStateWithLifecycle()
    val refreshRequested by needsRefresh.collectAsStateWithLifecycle()
    LaunchedEffect(refreshRequested) {
        if (refreshRequested) {
            vm.list.refresh()
            onConsumedRefresh()
        }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { AppBarTitle(stringResource(R.string.family_title)) },
                navigationIcon = { TextButton(onClick = onSwitchFamily) { Text(stringResource(R.string.family_switch_action)) } },
                actions = { TextButton(onClick = onTrash) { Text("回收站") }; TextButton(onClick = onNewPatient) { Text(stringResource(R.string.family_new_patient_action)) } },
            )
        },
    ) { padding ->
        Column(
            modifier = Modifier
                .padding(padding)
                .fillMaxSize(),
        ) {
            when {
                state.loading -> StatusLine(
                    stringResource(R.string.family_loading),
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(20.dp),
                )

                state.error != null -> ErrorPanel(
                    error = state.error!!,
                    onRetry = { vm.list.refresh() },
                    modifier = Modifier.padding(20.dp),
                ) {
                    if (state.error is ApiError.Unauthenticated) {
                        TextButton(onClick = { container.disconnect() }) { Text(stringResource(R.string.reconnect_action)) }
                    }
                }

                else -> LazyColumn(
                    modifier = Modifier.fillMaxSize(),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    // 待核对入口固定在列表最前（SLC-002）：识别出候选的资料都要经家人确认才成为事实
                    item { ReviewQueueRow(onOpen = onReviewQueue) }
                    // 全家搜索入口紧随待核对入口（SLC-006）：按关键词 / 类型 / 日期查全家的在档资料，含待归档
                    item { EntryRow(stringResource(R.string.family_search_entry), stringResource(R.string.family_search_entry_hint), stringResource(R.string.family_search_open_action), onSearchFamily) }
                    if (state.empty) {
                        item {
                            Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                Text(stringResource(R.string.family_empty), style = MaterialTheme.typography.titleMedium)
                                StatusLine(stringResource(R.string.family_empty_hint), color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                        }
                    }
                    items(state.items, key = { it.id }) { patient ->
                        PatientRow(patient = patient, onOpen = { onOpenPatient(patient.id) })
                    }
                    item {
                        // 列表末尾固定有一行状态：翻页入口、加载中，或“已显示全部”（让家人知道列表已到底）
                        Column(Modifier.padding(horizontal = 20.dp, vertical = 8.dp)) {
                            if (state.nextCursor == null) {
                                if (state.items.isNotEmpty()) {
                                    StatusLine(stringResource(R.string.family_end_of_list, state.items.size), color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                            } else if (state.loadingMore) {
                                StatusLine(stringResource(R.string.family_loading_more))
                            } else {
                                TextButton(onClick = { vm.list.loadMore() }, modifier = Modifier.heightIn(min = 56.dp)) {
                                    Text(stringResource(R.string.family_load_more_action))
                                }
                            }
                            state.moreError?.let { more ->
                                // 翻页也可能遇到凭证失效：与首页一样提供“重新连接”出口
                                ErrorPanel(error = more, onRetry = { vm.list.loadMore() }) {
                                    if (more is ApiError.Unauthenticated) {
                                        TextButton(onClick = { container.disconnect() }) { Text(stringResource(R.string.reconnect_action)) }
                                    }
                                }
                            }
                        }
                    }
                    item { Spacer(Modifier.height(16.dp)) }
                }
            }
        }
    }
}

/** 待核对资料入口：与档案行同一外观与触控尺寸。 */
@Composable
private fun ReviewQueueRow(onOpen: () -> Unit) = EntryRow(
    stringResource(R.string.review_queue_entry), stringResource(R.string.review_queue_entry_hint), stringResource(R.string.review_queue_open_action), onOpen,
)

/** 列表顶部的入口行（待核对 / 全家搜索）：与档案行同一外观与触控尺寸。 */
@Composable
private fun EntryRow(title: String, hint: String, openLabel: String, onOpen: () -> Unit) {
    val containerColor = MaterialTheme.colorScheme.surfaceContainer
    ListItem(
        headlineContent = { Text(title, style = MaterialTheme.typography.titleMedium) },
        supportingContent = { Text(hint) },
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 8.dp)
            .clip(CardDefaults.shape)
            .background(containerColor)
            .clickable(onClickLabel = openLabel, role = Role.Button, onClick = onOpen)
            .heightIn(min = 56.dp),
        colors = ListItemDefaults.colors(containerColor = containerColor),
    )
}

/**
 * 一行档案：整行可点、最小高度 56dp；读屏把称呼、出生日期与操作合并成一条。
 * 外观照 Card（12dp 圆角、surfaceContainer 底色），但不用 Card 包：Card 自带一层“合并子节点”的语义，
 * 再叠上外层的 clickable，读屏会把一行拆成“没有名字的按钮”和“不能点的文字”两个焦点（JVM 排练时发现）。
 */
@Composable
private fun PatientRow(patient: Patient, onOpen: () -> Unit) {
    val containerColor = MaterialTheme.colorScheme.surfaceContainer
    ListItem(
        headlineContent = { Text(patient.displayName, style = MaterialTheme.typography.titleMedium) },
        supportingContent = {
            Text(if (patient.birthDate == null) stringResource(R.string.patient_birth_date_missing) else stringResource(R.string.patient_birth_date, formatDate(patient.birthDate)))
        },
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp)
            .clip(CardDefaults.shape)
            .background(containerColor)
            .clickable(onClickLabel = stringResource(R.string.patient_open_action), role = Role.Button, onClick = onOpen)
            .heightIn(min = 56.dp),
        colors = ListItemDefaults.colors(containerColor = containerColor),
    )
}
