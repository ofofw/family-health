package app.familyhealth.android.ui.patient

import android.content.Context
import android.graphics.Bitmap
import android.graphics.ImageDecoder
import android.net.Uri
import android.provider.OpenableColumns
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import app.familyhealth.android.R
import androidx.compose.runtime.*
import androidx.compose.runtime.collectAsState
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import app.familyhealth.core.*
import java.io.File
import java.security.MessageDigest
import java.util.UUID
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

private data class Prepared(val name: String, val type: String, val hash: String)
private fun prepare(ctx: Context, uri: Uri, file: File): Prepared {
    val resolver = ctx.contentResolver
    val mime = resolver.getType(uri)?.lowercase()
    val name = resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
        if (it.moveToFirst()) it.getString(0) else null
    }?.substringAfterLast('/') ?: "诊疗资料"
    val heic = mime in setOf("image/heif", "image/heic")
    val type = if (heic) "image/jpeg" else mime
    require(type != null && type in setOf("image/jpeg", "image/webp", "image/png", "application/pdf")) { "不支持此文件格式" }
    val limit = (if (type == "application/pdf") 50 else 20) * 1024L * 1024
    if (heic) {
        val bitmap = ImageDecoder.decodeBitmap(ImageDecoder.createSource(resolver, uri)) { decoder, info, _ ->
            var sample = 1
            while (info.size.width.toLong() * info.size.height / sample / sample > 12000000) sample *= 2
            decoder.setTargetSampleSize(sample)
            decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
        }
        try { file.outputStream().use { check(bitmap.compress(Bitmap.CompressFormat.JPEG, 95, it)) } }
        finally { bitmap.recycle() }
    } else {
        requireNotNull(resolver.openInputStream(uri)).use { input ->
            file.outputStream().use { output ->
                val buf = ByteArray(65536)
                var total = 0L
                while (true) {
                    val count = input.read(buf)
                    if (count < 0) break
                    total += count
                    require(total <= limit) { "文件超出大小限制" }
                    output.write(buf, 0, count)
                }
            }
        }
    }
    require(file.length() in 1..limit) { "文件为空或超出大小限制" }
    val digest = MessageDigest.getInstance("SHA-256")
    file.inputStream().use { input ->
        val buffer = ByteArray(65536)
        while (true) {
            val count = input.read(buffer)
            if (count < 0) break
            digest.update(buffer, 0, count)
        }
    }
    return Prepared(if (heic) name.substringBeforeLast('.') + ".jpg" else name, type, digest.digest().joinToString("") { "%02x".format(it) })
}

private class Item(val uri: Uri) {
    val key = UUID.randomUUID().toString()
    var file: File? = null
    var prepared: Prepared? = null
    var session: String? = null
    var label by mutableStateOf("等待上传")
    var failed by mutableStateOf(false)
    var name by mutableStateOf("资料")
}

private class IntakeModel(val ctx: Context, val api: DocumentApi, val patient: String?, val disconnect: () -> Unit) : ViewModel() {
    val rows = mutableStateListOf<Item>()
    val docs = mutableStateListOf<IntakeDocument>()
    var deleted by mutableStateOf(patient == null)
    var error by mutableStateOf("")
    var busy by mutableStateOf(false)
    var cursor by mutableStateOf<String?>(null)
    private val uploads = SupervisorJob(viewModelScope.coroutineContext[Job])
    private val restoreKeys = mutableMapOf<Pair<String, Int>, String>()
    private val gate = kotlinx.coroutines.sync.Semaphore(1)

    fun add(uris: List<Uri>) { uris.distinct().forEach { val item = Item(it); rows.add(item); upload(item) } }
    fun upload(item: Item) {
        item.failed = false
        viewModelScope.launch(uploads) {
            gate.acquire()
            try {
                item.label = "正在上传"
                val file = item.file ?: File.createTempFile("intake-", ".tmp", ctx.cacheDir).also { item.file = it }
                val data = item.prepared ?: withContext(Dispatchers.IO) { prepare(ctx, item.uri, file) }.also { item.prepared = it }
                item.name = data.name
                val session = item.session ?: api.create(requireNotNull(patient), data.name, data.type, file, data.hash, item.key).also { item.session = it }
                val documentId = api.complete(session, data.type, file)
                item.label = "已归档"
                file.delete()
                recognize(documentId)
                refreshAfterUpload()
            } catch (e: CancellationException) { throw e }
            catch (e: Exception) {
                item.failed = e is java.io.IOException || (e is ApiError && e.outcomeUnknown)
                item.label = when {
                    item.failed -> "连接中断或服务暂忙，可重试"
                    e is IllegalArgumentException -> e.message ?: "文件无效"
                    e is ApiError.Unauthenticated -> "请重新连接"
                    else -> "未能归档，请刷新后重新选择文件"
                }
                if (!item.failed) item.file?.delete()
                when (e) {
                    is ApiError.Unauthenticated -> clearAccess(e)
                    is ApiError.NotFound -> refreshAfterUpload()
                    else -> Unit
                }
            }
            finally { gate.release() }
        }
    }

    /** 归档后立即发起识别：识别只产生候选，不替家人做确认。发起失败不影响已归档的事实，核对页可手动再发起。 */
    private fun recognize(documentId: String) {
        viewModelScope.launch(uploads) {
            try { api.requestRecognition(documentId, IdempotencyKeys.new("requestRecognition")) }
            catch (e: CancellationException) { throw e }
            catch (e: ApiError.Unauthenticated) { clearAccess(e) }
            catch (_: Exception) { /* 未发起：资料仍在，核对页有“开始识别” */ }
        }
    }

    override fun onCleared() { rows.forEach { it.file?.delete() } }

    private var accessGeneration = 0
    private fun clearAccess(e: Exception) {
            accessGeneration++
            uploads.cancelChildren()
            rows.forEach { it.file?.delete() }
            rows.clear()
            docs.clear()
            cursor = null
            refreshPending = false
            if (e is ApiError.Unauthenticated) disconnect()
            else error = "资料不存在或当前账号无权访问，请刷新确认"
    }

    private var refreshPending = false
    private fun refreshAfterUpload() {
        if (busy) refreshPending = true else load()
    }
    fun load(more: Boolean = false, action: (suspend () -> Unit)? = null) {
        if (busy) return
        busy = true
        error = ""
        val generation = accessGeneration
        viewModelScope.launch {
            try {
                try {
                    action?.invoke()
                } catch (_: ApiError.NotFound) {
                    // 清除单份资料也会返回 404，以家庭列表重新核实当前资格。
                    error = "资料不存在或无权访问，已重新查询列表"
                }
                val page = api.list(patient, deleted, if (more) cursor else null)
                if (generation != accessGeneration) return@launch
                if (!more) docs.clear()
                docs.addAll(page.items)
                cursor = page.nextCursor
            } catch (e: CancellationException) { throw e }
            catch (e: Exception) {
                if (e is ApiError.Unauthenticated || e is ApiError.NotFound) clearAccess(e)
                else error = "操作未完成，请刷新资料后重试"
            }
            finally {
                busy = false
                if (refreshPending && isActive) { refreshPending = false; load() }
            }
        }
    }
    fun switchList() { deleted = !deleted; docs.clear(); cursor = null; load() }
    fun change(doc: IntakeDocument) = load(action = {
        if (deleted) api.restore(doc, restoreKeys.getOrPut(doc.id to doc.version) { UUID.randomUUID().toString() })
        else api.delete(doc)
    })
}

/** 资料收纳面板。[onOpenDocument]：点资料标题进入核对页（回收站中的资料不可核对）。[needsRefresh]：核对页返回后重读列表。 */
@Composable
internal fun IntakePanel(
    api: DocumentApi,
    patient: String?,
    family: String,
    disconnect: () -> Unit,
    onOpenDocument: (String) -> Unit = {},
    needsRefresh: StateFlow<Boolean> = MutableStateFlow(false),
    onConsumedRefresh: () -> Unit = {},
) {
    val ctx = LocalContext.current.applicationContext
    val vm: IntakeModel = viewModel(key = "intake/$family/$patient", factory = viewModelFactory {
        initializer { IntakeModel(ctx, api, patient, disconnect) }
    })
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { vm.add(it) }
    var confirm by remember { mutableStateOf<IntakeDocument?>(null) }
    LaunchedEffect(vm) { vm.load() }
    val refreshRequested by needsRefresh.collectAsState()
    LaunchedEffect(refreshRequested) {
        if (refreshRequested) {
            vm.load()
            onConsumedRefresh()
        }
    }
    if (patient != null) Button(onClick = { picker.launch(arrayOf("image/*", "application/pdf")) }) { Text("为这位家人添加资料") }
    vm.rows.forEachIndexed { index, item ->
        Text("${index + 1}. ${item.name} · ${item.label}")
        if (item.failed) TextButton(onClick = { vm.upload(item) }) { Text("重试此项") }
    }
    Text(if (vm.deleted) "回收站" else "在档资料", style = MaterialTheme.typography.titleMedium)
    if (patient != null) TextButton(enabled = !vm.busy, onClick = vm::switchList) { Text(if (vm.deleted) "查看在档资料" else "查看回收站") }
    if (vm.error.isNotEmpty()) {
        Text(vm.error)
        TextButton(onClick = { vm.load() }) { Text("刷新") }
    }
    vm.docs.forEach { doc ->
        val marker = if (doc.needsReview) " · " + stringResource(R.string.intake_doc_review_marker) else ""
        Text(
            doc.title + marker,
            style = MaterialTheme.typography.bodyLarge,
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 48.dp)
                .clickable(enabled = !vm.deleted, onClickLabel = stringResource(R.string.intake_open_review_action), role = Role.Button) { onOpenDocument(doc.id) }
                .padding(vertical = 12.dp),
        )
        TextButton(enabled = !vm.busy, onClick = { if (vm.deleted) vm.change(doc) else confirm = doc }) {
            Text(if (vm.deleted) "恢复" else "移入回收站")
        }
    }
    if (vm.cursor != null) TextButton(enabled = !vm.busy, onClick = { vm.load(true) }) { Text("加载更多资料") }
    confirm?.let { doc ->
        AlertDialog(onDismissRequest = { confirm = null }, title = { Text("将《${doc.title}》移入回收站？") },
            text = { Text("30 天内可从回收站恢复。") },
            confirmButton = { TextButton(onClick = { confirm = null; vm.change(doc) }) { Text("移入回收站") } },
            dismissButton = { TextButton(onClick = { confirm = null }) { Text("取消") } })
    }
}
