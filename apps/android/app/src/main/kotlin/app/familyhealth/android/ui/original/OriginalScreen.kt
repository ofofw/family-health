package app.familyhealth.android.ui.original

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.os.ParcelFileDescriptor
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import app.familyhealth.android.AppContainer
import app.familyhealth.android.R
import app.familyhealth.android.ui.AppBarTitle
import app.familyhealth.android.ui.ErrorPanel
import app.familyhealth.android.ui.StatusLine
import app.familyhealth.core.ApiError
import app.familyhealth.core.DocumentApi
import app.familyhealth.core.OriginalContent
import app.familyhealth.core.Session
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import kotlin.math.max
import kotlin.math.roundToInt

data class OriginalState(
    val loading: Boolean = true,
    val content: OriginalContent? = null,
    val pageCount: Int = 1,
    val page: Int = 1,
    val error: ApiError? = null,
)

private fun Throwable.asApiError(): ApiError = this as? ApiError ?: ApiError.BadResponse("未预料的错误: $this", this)

/** 原件查看（getOriginalContent）：整份原件只取一次，翻页在本地；404 不区分“不存在”与“无权查看”。 */
class OriginalViewModel(
    container: AppContainer,
    session: Session,
    familyId: String,
    private val documentId: String,
    private val sourceFileId: String,
    initialPage: Int,
) : ViewModel() {
    private val docs = DocumentApi(container.okHttpClient, session, familyId)
    private val _state = MutableStateFlow(OriginalState(page = max(1, initialPage)))
    val state: StateFlow<OriginalState> = _state.asStateFlow()
    private var job: Job? = null

    init {
        load()
    }

    fun load() {
        job?.cancel()
        _state.value = _state.value.copy(loading = true, error = null)
        job = viewModelScope.launch {
            try {
                val content = docs.getOriginalContent(documentId, sourceFileId)
                _state.value = _state.value.copy(loading = false, content = content, error = null)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                _state.value = _state.value.copy(loading = false, content = null, error = e.asApiError())
                return@launch
            }
            // 页数以资料登记的原件页数为准：本机渲染不出（缺 PDF 支持、文件损坏）时仍能知道命中在第几页、仍能翻页；渲染器回报的页数只是兜底
            val registered = try {
                docs.get(documentId).originals.firstOrNull { it.sourceFileId == sourceFileId }?.pageCount ?: 0
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                0
            }
            pageCountKnown(registered)
        }
    }

    fun showPage(page: Int) {
        val current = _state.value
        _state.value = current.copy(page = page.coerceIn(1, max(1, current.pageCount)))
    }

    /** 渲染器回报的页数（兜底）；登记页数已在加载时回填。 */
    fun pageCountKnown(count: Int) {
        val current = _state.value
        if (count > 0 && current.pageCount != count) _state.value = current.copy(pageCount = count, page = current.page.coerceIn(1, count))
    }
}

/** 渲染结果：成功给出位图与总页数；失败（设备缺 PDF 支持、文件损坏、页码越界）只给提示，不崩溃。 */
internal sealed interface Rendered {
    data class Ok(val bitmap: Bitmap, val pageCount: Int) : Rendered
    data object Failed : Rendered
}

private const val TARGET_WIDTH_PX = 1080

/** 用平台 API 解码原件页：图片直接解码；PDF 写入缓存文件后用 PdfRenderer 渲染指定页。 */
internal fun renderPage(context: Context, cacheKey: String, content: OriginalContent, page: Int): Rendered {
    if (content.mediaType == "application/pdf") {
        val file = File(context.cacheDir, "original-$cacheKey.pdf")
        try {
            file.writeBytes(content.bytes)
            val fd = ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
            var renderer: PdfRenderer? = null
            try {
                renderer = PdfRenderer(fd)
                val count = renderer.pageCount
                if (page !in 1..count) return Rendered.Failed
                val pdfPage = renderer.openPage(page - 1)
                try {
                    val scale = TARGET_WIDTH_PX.toFloat() / pdfPage.width
                    val width = max(1, (pdfPage.width * scale).roundToInt())
                    val height = max(1, (pdfPage.height * scale).roundToInt())
                    val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
                    bitmap.eraseColor(Color.WHITE)
                    pdfPage.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
                    return Rendered.Ok(bitmap, count)
                } finally {
                    pdfPage.close()
                }
            } finally {
                renderer?.close()
                fd.close()
            }
        } finally {
            file.delete()
        }
    }
    if (page != 1) return Rendered.Failed
    val bitmap = BitmapFactory.decodeByteArray(content.bytes, 0, content.bytes.size) ?: return Rendered.Failed
    return Rendered.Ok(bitmap, 1)
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun OriginalScreen(
    container: AppContainer,
    session: Session,
    familyId: String,
    documentId: String,
    sourceFileId: String,
    page: Int,
    onBack: () -> Unit,
    onOpenDocument: (String) -> Unit,
) {
    val vm: OriginalViewModel = viewModel(
        key = "original/$familyId/$documentId/$sourceFileId",
        factory = viewModelFactory { initializer { OriginalViewModel(container, session, familyId, documentId, sourceFileId, page) } },
    )
    val state by vm.state.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val content = state.content
    val rendered by produceState<Rendered?>(initialValue = null, content, state.page) {
        value = null
        val c = content ?: return@produceState
        value = withContext(Dispatchers.IO) {
            try {
                renderPage(context, sourceFileId, c, state.page)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                Rendered.Failed
            }
        }
    }
    val renderedOk = rendered as? Rendered.Ok
    LaunchedEffect(renderedOk) { renderedOk?.let { vm.pageCountKnown(it.pageCount) } }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { AppBarTitle(stringResource(R.string.original_title)) },
                navigationIcon = { TextButton(onClick = onBack) { Text(stringResource(R.string.nav_back_action)) } },
            )
        },
    ) { padding ->
        Column(
            modifier = Modifier
                .padding(padding)
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            val error = state.error
            when {
                state.loading -> StatusLine(stringResource(R.string.original_loading))

                error != null -> ErrorPanel(error = error, onRetry = { vm.load() }, modifier = Modifier.padding(top = 12.dp)) {
                    when (error) {
                        is ApiError.NotFound -> TextButton(onClick = onBack) { Text(stringResource(R.string.nav_back_action)) }
                        is ApiError.Unauthenticated -> TextButton(onClick = { container.disconnect() }) { Text(stringResource(R.string.reconnect_action)) }
                        else -> Unit
                    }
                }

                content != null -> {
                    Text(
                        if (state.pageCount > 1) stringResource(R.string.original_page_indicator, state.page, state.pageCount)
                        else stringResource(R.string.original_page_single, state.page),
                        style = MaterialTheme.typography.titleMedium,
                    )
                    if (state.pageCount > 1) {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            TextButton(onClick = { vm.showPage(state.page - 1) }, enabled = state.page > 1, modifier = Modifier.heightIn(min = 56.dp)) { Text(stringResource(R.string.original_prev_page_action)) }
                            TextButton(onClick = { vm.showPage(state.page + 1) }, enabled = state.page < state.pageCount, modifier = Modifier.heightIn(min = 56.dp)) { Text(stringResource(R.string.original_next_page_action)) }
                        }
                    }
                    val current = rendered
                    when (current) {
                        null -> StatusLine(stringResource(R.string.original_rendering))
                        is Rendered.Failed -> StatusLine(stringResource(R.string.original_render_failed), color = MaterialTheme.colorScheme.error)
                        is Rendered.Ok -> {
                            val bitmap = current.bitmap.asImageBitmap()
                            val description = stringResource(R.string.original_image_description, state.page)
                            Image(
                                bitmap = bitmap,
                                contentDescription = description,
                                contentScale = ContentScale.Fit,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .aspectRatio(bitmap.width.toFloat() / bitmap.height.toFloat()),
                            )
                        }
                    }
                    HorizontalDivider()
                    TextButton(onClick = { onOpenDocument(documentId) }, modifier = Modifier.heightIn(min = 56.dp)) { Text(stringResource(R.string.indicator_group_open_action)) }
                    Spacer(Modifier.height(16.dp))
                }
            }
        }
    }
}
