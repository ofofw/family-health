package app.familyhealth.android.ui.review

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
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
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
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import app.familyhealth.android.AppContainer
import app.familyhealth.android.R
import app.familyhealth.android.ui.AppBarTitle
import app.familyhealth.android.ui.ErrorPanel
import app.familyhealth.android.ui.StatusLine
import app.familyhealth.core.ApiError
import app.familyhealth.core.IntakeDocument
import app.familyhealth.core.Session
import kotlinx.coroutines.flow.StateFlow

/**
 * 待核对资料列表（家庭级，listDocuments?status=active&needsReview=true）：识别出候选、归属未确认或有待核对数值的资料都在这里，
 * 逐份进入核对页。行上只显示已确定的事实（标题）与待确认的归属/日期摘要。
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ReviewQueueScreen(
    container: AppContainer,
    session: Session,
    familyId: String,
    needsRefresh: StateFlow<Boolean>,
    onConsumedRefresh: () -> Unit,
    onBack: () -> Unit,
    onOpen: (String) -> Unit,
) {
    val vm: ReviewQueueViewModel = viewModel(
        key = "review-queue/$familyId",
        factory = viewModelFactory { initializer { ReviewQueueViewModel(container, session, familyId) } },
    )
    val state by vm.state.collectAsStateWithLifecycle()
    val refreshRequested by needsRefresh.collectAsStateWithLifecycle()
    LaunchedEffect(refreshRequested) {
        if (refreshRequested) {
            vm.refresh()
            onConsumedRefresh()
        }
    }
    val error = state.error

    Scaffold(
        topBar = {
            TopAppBar(
                title = { AppBarTitle(stringResource(R.string.review_queue_title)) },
                navigationIcon = { TextButton(onClick = onBack) { Text(stringResource(R.string.nav_back_action)) } },
            )
        },
    ) { padding ->
        Column(
            modifier = Modifier
                .padding(padding)
                .fillMaxSize(),
        ) {
            when {
                state.loading -> StatusLine(stringResource(R.string.review_queue_loading), modifier = Modifier.fillMaxWidth().padding(20.dp))

                error != null -> ErrorPanel(error = error, onRetry = { vm.refresh() }, modifier = Modifier.padding(20.dp)) {
                    if (error is ApiError.Unauthenticated) {
                        TextButton(onClick = { container.disconnect() }) { Text(stringResource(R.string.reconnect_action)) }
                    }
                }

                else -> LazyColumn(modifier = Modifier.fillMaxSize(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (state.items.isEmpty()) {
                        item {
                            Column(Modifier.padding(20.dp)) {
                                Text(stringResource(R.string.review_queue_empty), style = MaterialTheme.typography.titleMedium)
                            }
                        }
                    }
                    items(state.items, key = { it.id }) { doc -> ReviewRow(doc, state.names[doc.patientId], onOpen = { onOpen(doc.id) }) }
                    item {
                        Column(Modifier.padding(horizontal = 20.dp, vertical = 8.dp)) {
                            when {
                                state.nextCursor == null -> if (state.items.isNotEmpty()) {
                                    StatusLine(stringResource(R.string.review_queue_end_of_list, state.items.size), color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                                state.loadingMore -> StatusLine(stringResource(R.string.review_queue_loading_more))
                                else -> TextButton(onClick = { vm.loadMore() }, modifier = Modifier.heightIn(min = 56.dp)) {
                                    Text(stringResource(R.string.review_queue_load_more_action))
                                }
                            }
                            state.moreError?.let { more ->
                                ErrorPanel(error = more, onRetry = { vm.loadMore() }) {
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

/** 一行待核对资料：标题是事实；归属与日期标明“待归档/未定”，不把候选值当事实展示。 */
@Composable
private fun ReviewRow(doc: IntakeDocument, patientName: String?, onOpen: () -> Unit) {
    val containerColor = MaterialTheme.colorScheme.surfaceContainer
    val owner = patientName ?: stringResource(R.string.review_unassigned)
    val date = doc.date?.let { formatPartialDate(it) } ?: stringResource(R.string.review_date_missing)
    val type = documentTypeLabel(doc.documentType)
    ListItem(
        headlineContent = { Text(doc.title, style = MaterialTheme.typography.titleMedium) },
        supportingContent = {
            Text(listOf(stringResource(R.string.review_queue_row_patient, owner), stringResource(R.string.review_queue_row_date, date), type).joinToString(" · "))
        },
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp)
            .clip(CardDefaults.shape)
            .background(containerColor)
            .clickable(onClickLabel = stringResource(R.string.review_queue_open_action), role = Role.Button, onClick = onOpen)
            .heightIn(min = 56.dp),
        colors = ListItemDefaults.colors(containerColor = containerColor),
    )
}
