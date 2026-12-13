package app.familyhealth.device

import android.util.Base64
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isDialog
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextReplacement
import androidx.test.ext.junit.runners.AndroidJUnit4
import app.familyhealth.core.ConfirmationItem
import app.familyhealth.core.DocumentApi
import app.familyhealth.core.FieldAction
import app.familyhealth.core.ReviewDocument
import app.familyhealth.core.ReviewField
import app.familyhealth.core.SearchQuery
import app.familyhealth.core.Session
import java.io.File
import java.util.UUID
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import okhttp3.OkHttpClient
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

/**
 * 真机界面测试（SLC-006 查档、全家搜索、指标视图与关注）：
 * 成员页「查报告」按关键词 / 类型 / 日期查这位家人的在档资料，行上给出日期精度与命中字段，正文命中直达原件来源页，返回后条件与结果仍在（AC-616）；
 * 家庭页「搜索全家资料」的结果标明成员或「待归档」，无结果与失败提示不同（AC-617）；
 * 成员页「指标」只列有已确认结果的分组，日精度结果画散点、只有年精度的结果按原文列出并能回到来源页（AC-619）；
 * 关注是当前账号自己的选择，已关注的分组不再提供「关注」（AC-620）。三模式（normal / large-font / talkback）复用同一份用例。
 *
 * 用例使用分页家庭 P 的第二名种子患者（之前没有任何资料），资料经接口准备（替身识别器按原件 sha256 给出固定的候选与数值）：
 * 一份影像报告（图片，日精度 2025-10-24，两条已确认数值）、一份出院小结（两页 PDF，年精度 2026，两条已确认数值；第 2 页正文含「标本编号」）、
 * 一份未归档的图片（待归档）。全家搜索的条数以接口查询出的基线为准（其他用例留在该家庭的资料不计入本用例的增量）。
 * JVM 排练里 Robolectric 不能解码图片 / 渲染 PDF：原件页的渲染结果在排练里不断言，只断言页码与来源。
 */
@RunWith(AndroidJUnit4::class)
class Slice006DeviceTest : DeviceTestSupport() {
    private val webpSha = "18f561affd8921c5f093e3a2d1496184d892d1d0ef5a82b64c5133dff727cf94"
    private val pdfSha = "cd6bcd2072e4161f01a38a8f4b3656f5964b4ff1ad8697a27a37eb20141853b9"
    private val jpegSha = "499141b14881b3c0e369666fa11cfc38afb7c05d7ced6e1b25fb0c61b5f386ed"
    private val webpName = "超声-查档"
    private val pdfName = "出院小结-两页"
    private val jpegName = "待归档-照片"
    private val pageTextKeyword = "标本编号"
    private val openOriginalPage2 = "查看原件第 2 页"
    private val openDocumentAction = "打开这份资料"
    private val openGroupAction = "查看这个指标的结果"
    private val familySearchAction = "搜索全家资料"
    private val emptyResult = "没有找到匹配的资料，换个关键词或放宽日期试试"

    private fun api(credential: String, familyId: String) =
        DocumentApi(OkHttpClient(), Session(Session.parseBaseUrl(apiUrl)!!, credential), familyId)

    /** 仪器参数里的文件字节（tests/android/run-device.mjs 以 base64 注入）。 */
    private fun fileBytes(name: String): ByteArray =
        Base64.decode(arg(name) ?: error("缺少仪器参数 $name（用 tests/android/run-device.mjs 运行）"), Base64.DEFAULT)

    private suspend fun upload(api: DocumentApi, patientId: String?, name: String, type: String, bytes: ByteArray, sha: String): String {
        val file = File.createTempFile("slc006", ".bin", context.cacheDir)
        try {
            file.writeBytes(bytes)
            val id = api.create(patientId, name, type, file, sha, UUID.randomUUID().toString())
            return api.complete(id, type, file)
        } finally {
            file.delete()
        }
    }

    /** 归档、识别并等任务结束，再采纳日期 / 类型 / 医疗机构三个候选（版本 1 → 2）。 */
    private suspend fun seedConfirmedFields(api: DocumentApi, patientId: String?, name: String, type: String, bytes: ByteArray, sha: String): ReviewDocument {
        val id = upload(api, patientId, name, type, bytes, sha)
        api.requestRecognition(id, UUID.randomUUID().toString())
        val doc = awaitRecognition(api, id)
        assertEquals("version=${doc.version} status=${doc.status} recognitionStatus=${doc.recognitionStatus} recognition=${doc.recognition} fields.date=${doc.fields.date} title=${doc.title} patient=${doc.patientId}", 1, doc.version)
        assertNotNull(doc.fields.date.candidate)
        return api.patch(id, 1, ReviewField.DATE to FieldAction.ACCEPT, ReviewField.TYPE to FieldAction.ACCEPT, ReviewField.INSTITUTION to FieldAction.ACCEPT)
    }

    private suspend fun awaitRecognition(api: DocumentApi, documentId: String): ReviewDocument {
        repeat(100) {
            val doc = api.get(documentId)
            val task = doc.recognition.task
            val running = setOf("queued", "processing")
            if (task != null && task.status !in running && doc.recognitionStatus !in running) return doc
            delay(100)
        }
        throw AssertionError("识别任务未在 10 秒内结束")
    }

    private fun clickables(label: String) = compose.onAllNodes(hasClickAction() and hasText(label))
    private fun contains(text: String) = compose.onAllNodes(hasText(text, substring = true))
    private fun allWithDescription(text: String, substring: Boolean = false) = compose.onAllNodes(hasContentDescription(text, substring = substring))
    private fun dialogButton(label: String) = compose.onNode(hasAnyAncestor(isDialog()) and hasText(label) and hasClickAction())
    /** 查报告页的输入框（按从上到下）：[0] 关键词；展开日期后 [1] 起始日期、[2] 截止日期。不依赖标签是否并入输入框语义。 */
    private fun keywordField() = textFields()[0]
    private fun dateFromField() = textFields()[1]
    private fun dateToField() = textFields()[2]
    private fun buttonInRow(rowText: String, label: String) = compose.onNode(hasAnyAncestor(hasText(rowText)) and hasText(label) and hasClickAction())
    private fun settled() = compose.onAllNodes(hasText("已显示全部", substring = true) or hasText(emptyResult)).fetchSemanticsNodes(atLeastOneRootRequired = false)
    private fun count(text: String) = contains(text).fetchSemanticsNodes(atLeastOneRootRequired = false).size

    /** 等待搜索结果落定（“已显示全部 N 份”或空态），再返回落定文字所在的节点数。 */
    private fun awaitSettled() = await { settled().isNotEmpty() }

    /** 原件页：真机上必须渲染出页面图像；排练里 Robolectric 不能解码 / 渲染，接受“无法显示”。 */
    private fun awaitOriginalRendered(page: Int) {
        if (Rehearsal.active) {
            await { compose.onAllNodes(hasContentDescription("原件第 $page 页") or hasText("这台设备无法显示这份原件")).fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        } else {
            await { compose.onAllNodes(hasContentDescription("原件第 $page 页")).fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        }
    }

    @Test
    fun ac616_ac617_ac619_ac620_searchOriginalsIndicatorsAndFollows() = runBlocking {
        // 协程里的断言失败不带行号（JUnit 只看到 runBlocking 这一行）：把完整栈打进测试输出
        try {
            searchOriginalsIndicatorsAndFollows()
        } catch (e: Throwable) {
            println("[fail] ${e.stackTraceToString().take(4000)}")
            throw e
        }
    }

    private suspend fun searchOriginalsIndicatorsAndFollows() {
        // ---- 经接口准备：甲家患者名下两份已核对完的资料；一份待归档的图片 ----
        val memberApi = api(token("and-member"), family("P"))
        val patientId = patient("p2")
        val patientName = "种子患者02"
        assertEquals("用例需要一个还没有任何资料的成员", 0, memberApi.search(patientId, SearchQuery()).items.size)
        val baseFamilyDocs = memberApi.search(null, SearchQuery()).items
        val baseUnassigned = baseFamilyDocs.count { it.patientId == null }
        val baseImaging = memberApi.search(null, SearchQuery(documentType = "imaging_report")).items
        val baseUnassignedImaging = baseImaging.count { it.patientId == null }
        val webp = seedConfirmedFields(memberApi, patientId, "$webpName.webp", "image/webp", fileBytes("reportWebp"), webpSha)
        assertEquals(2, webp.version)
        assertEquals(setOf("血小板计数", "肌酐"), webp.observations.map { it.name }.toSet())
        memberApi.confirm(webp.id, webp.observations.map { ConfirmationItem(it.id, 1) }, UUID.randomUUID().toString())
        val pdf = seedConfirmedFields(memberApi, patientId, "$pdfName.pdf", "application/pdf", fileBytes("reportPdf"), pdfSha)
        assertEquals(2, pdf.version)
        assertEquals(setOf("空腹血糖", "白细胞计数"), pdf.observations.map { it.name }.toSet())
        memberApi.confirm(pdf.id, pdf.observations.map { ConfirmationItem(it.id, 1) }, UUID.randomUUID().toString())
        assertFalse(memberApi.get(webp.id).needsReview)
        assertFalse(memberApi.get(pdf.id).needsReview)
        val jpegId = upload(memberApi, null, "$jpegName.jpg", "image/jpeg", fileBytes("reportJpeg"), jpegSha)
        assertUnassigned(memberApi, jpegId)
        // 服务端口径：两份资料末页的正文都含关键词，命中带原件与页码（PDF 第 2 页、图片第 1 页）；按成员查只有这位成员的两份
        val hit = memberApi.search(patientId, SearchQuery(q = pageTextKeyword))
        assertEquals(mapOf(pdf.id to 2, webp.id to 1), hit.items.associate { it.id to it.match?.page })
        assertTrue(hit.items.all { it.match?.field == "page_text" && it.match?.sourceFileId != null })
        assertEquals(2, memberApi.search(patientId, SearchQuery()).items.size)
        assertTrue(memberApi.listFollows(patientId).isEmpty())

        // ---- 成员页 → 查报告：无条件时列出这位成员的全部在档资料，行上标明日期精度 ----
        connect(token("and-member"))
        openFamily(family("P"))
        val patientRow = clickables(patientName)
        await { patientRow.fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        patientRow[0].performScrollTo()
        click(patientRow[0])
        await { allWithText("查报告").fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        val searchEntry = compose.onNodeWithText("查报告")
        searchEntry.assert(hasRole(Role.Button) and hasClickAction()).assertTouchTargetAtLeast48dp()
        click(searchEntry)
        await { allWithText("查报告").fetchSemanticsNodes(atLeastOneRootRequired = false).size == 1 }
        awaitSettled()
        compose.onNodeWithText("查报告").assertIsDisplayed()
        compose.onNodeWithText("已显示全部 2 份资料").assertIsDisplayed()
        contains("（日精度）").assertCountEquals(1)
        contains("（年精度）").assertCountEquals(1)
        contains("命中").assertCountEquals(0)
        compose.onNode(hasClickAction() and hasText(pdfName)).assert(hasOnClickLabel(openDocumentAction) and hasRole(Role.Button)).assertTouchTargetAtLeast48dp()

        // ---- 关键词（防抖后发请求）：正文含关键词的两份资料都命中，行上给出命中原件正文与各自的来源页入口 ----
        keywordField().performTextReplacement(pageTextKeyword)
        await { allWithText(openOriginalPage2).fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        await { count(pdfName) == 1 && count(webpName) == 1 }
        compose.onNodeWithText("已显示全部 2 份资料").assertIsDisplayed()
        contains("命中原件正文：「").assertCountEquals(2)
        allWithText("查看原件第 1 页").assertCountEquals(1)
        val openPage2 = compose.onNode(hasClickAction() and hasText(openOriginalPage2))
        openPage2.assert(hasRole(Role.Button)).assertTouchTargetAtLeast48dp()
        // 命中项目名：不带来源页入口
        keywordField().performTextReplacement("血糖")
        await { contains("命中项目名：「").fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        allWithText(openOriginalPage2).assertCountEquals(0)
        compose.onNodeWithText("已显示全部 1 份资料").assertIsDisplayed()

        // ---- 正文命中 → 原件来源页：第 2 页，共 2 页；翻页；返回后条件与结果仍在（AC-616） ----
        keywordField().performTextReplacement(pageTextKeyword)
        await { allWithText(openOriginalPage2).fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        await { count(pdfName) == 1 && count(webpName) == 1 }
        click(openPage2)
        await { allWithText("第 2 页，共 2 页").fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        awaitOriginalRendered(2)
        compose.onNodeWithText("下一页").assertIsNotEnabled()
        compose.onNodeWithText("上一页").assertIsEnabled().assertTouchTargetAtLeast48dp()
        click(compose.onNodeWithText("上一页"))
        await { allWithText("第 1 页，共 2 页").fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        awaitOriginalRendered(1)
        click(compose.onNodeWithText("返回"))
        await { allWithText("查报告").fetchSemanticsNodes(atLeastOneRootRequired = false).size == 1 }
        keywordField().assert(hasText(pageTextKeyword))
        await { allWithText(openOriginalPage2).fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        await { count(pdfName) == 1 && count(webpName) == 1 }
        compose.onNodeWithText("已显示全部 2 份资料").assertIsDisplayed()

        // ---- 类型筛选：检验报告下没有资料 → 空态提示；出院小结下只有那份 PDF ----
        click(compose.onNodeWithText("类型：全部"))
        await { allWithText("按资料类型筛选").fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        click(dialogButton("检验报告"))
        await { allWithText("类型：检验报告").fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        await { allWithText(emptyResult).fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        contains(pdfName).assertCountEquals(0)
        click(compose.onNodeWithText("类型：检验报告"))
        await { allWithText("按资料类型筛选").fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        click(dialogButton("出院小结"))
        await { contains("类型：出院小结").fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        await { count(pdfName) == 1 }
        click(compose.onNodeWithText("类型：出院小结"))
        await { allWithText("按资料类型筛选").fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        click(dialogButton("全部"))
        await { contains("类型：全部").fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }

        // ---- 日期筛选：只有日精度的那份落在 2025 年内；年精度的 2026 不在内；起始晚于截止 → 本地校验提示、不发请求、清掉旧结果 ----
        keywordField().performTextReplacement("")
        await { count(pdfName) == 1 && count(webpName) == 1 }
        click(compose.onNodeWithText("日期范围：不限 – 不限"))
        await { textFields().fetchSemanticsNodes(atLeastOneRootRequired = false).size == 3 }
        dateFromField().performTextReplacement("2025-01-01")
        dateToField().performTextReplacement("2025-12-31")
        await { contains("日期范围：2025-01-01 – 2025-12-31").fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        await { count(pdfName) == 0 && count(webpName) == 1 }
        compose.onNodeWithText("已显示全部 1 份资料").assertIsDisplayed()
        dateFromField().performTextReplacement("2025-13-01")
        await { allWithText("起始日期无效").fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        contains("已显示全部").assertCountEquals(0)
        contains(webpName).assertCountEquals(0)
        dateFromField().performTextReplacement("2026-01-01")
        await { allWithText("起始日期无效").fetchSemanticsNodes(atLeastOneRootRequired = false).isEmpty() }
        compose.onNodeWithText("起始日期不能晚于截止日期").assertIsDisplayed()
        contains(webpName).assertCountEquals(0)
        dateToField().performTextReplacement("")
        await { count(pdfName) == 1 && count(webpName) == 0 }
        dateFromField().performTextReplacement("")
        await { count(pdfName) == 1 && count(webpName) == 1 }

        // ---- 打开一条资料再返回：条件与结果仍在（AC-616），资料页能打开原件 ----
        val webpRow = compose.onNode(hasClickAction() and hasText(webpName))
        webpRow.performScrollTo()
        click(webpRow)
        await { allWithText("返回").fetchSemanticsNodes(atLeastOneRootRequired = false).size == 1 && allWithText("查看原件").fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        compose.onNodeWithText("查看原件").performScrollTo().assert(hasRole(Role.Button)).assertTouchTargetAtLeast48dp()
        click(compose.onNodeWithText("返回"))
        await { allWithText("查报告").fetchSemanticsNodes(atLeastOneRootRequired = false).size == 1 }
        awaitSettled()
        compose.onNodeWithText("已显示全部 2 份资料").assertIsDisplayed()

        // ---- 成员页 → 指标：只列有已确认结果的 4 个分组（单位不同就是不同分组）；没有关注项时不出现“我的关注” ----
        click(compose.onNodeWithText("返回"))
        val indicatorsEntry = compose.onNodeWithText("指标")
        await { allWithText("指标").fetchSemanticsNodes(atLeastOneRootRequired = false).size == 1 }
        click(indicatorsEntry)
        await { allWithText("全部指标").fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        await { count("关注") >= 4 }
        allWithText("我的关注").assertCountEquals(0)
        val platelets = "血小板计数（10^9/L）"
        val creatinine = "肌酐（μmol/L）"
        val glucose = "空腹血糖（mmol/L）"
        val wbc = "白细胞计数（10^9/L）"
        listOf(platelets, creatinine, glucose, wbc).forEach { title ->
            compose.onNode(hasClickAction() and hasText(title)).assert(hasOnClickLabel(openGroupAction) and hasRole(Role.Button)).assertTouchTargetAtLeast48dp()
        }
        contains("最近：280 10^9/L（").assertCountEquals(1)
        allWithText("还没有日精度的结果").assertCountEquals(2) // 年精度的两条
        clickables("关注").assertCountEquals(4)
        clickables("已关注，点此取消").assertCountEquals(0)

        // ---- 关注（AC-620）：点“关注”后当前账号多一条关注项；该分组的按钮变为“已关注，点此取消”，不再提供“关注” ----
        buttonInRow(platelets, "关注").assert(hasRole(Role.Button)).assertTouchTargetAtLeast48dp()
        click(buttonInRow(platelets, "关注"))
        await { allWithText("已关注这个指标").fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        compose.onNodeWithText("我的关注").assertIsDisplayed()
        compose.onNodeWithText("已关注 1 项").assertIsDisplayed()
        clickables("已关注，点此取消").assertCountEquals(2) // “我的关注”里一行 + “全部指标”里一行
        clickables("关注").assertCountEquals(3)
        val follows = memberApi.listFollows(patientId)
        assertEquals(follows.joinToString { "${it.name}|${it.unit}" }, 1, follows.size)
        assertEquals("血小板计数", follows[0].name)
        assertEquals("10^9/L", follows[0].unit)
        // 再点一次是取消关注，不是重复关注
        click(compose.onAllNodes(hasAnyAncestor(hasText(platelets)) and hasText("已关注，点此取消") and hasClickAction())[0])
        await { allWithText("已取消关注").fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        allWithText("我的关注").assertCountEquals(0)
        clickables("关注").assertCountEquals(4)
        assertTrue(memberApi.listFollows(patientId).isEmpty())

        // ---- 分组页（AC-619）：日精度结果画散点（一个点，不连线），每条结果可回到资料、可直达来源页 ----
        val plateletsRow = compose.onNode(hasClickAction() and hasText(platelets))
        click(plateletsRow)
        await { allWithText("共 1 条已确认结果").fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        compose.onNodeWithText(platelets).assertIsDisplayed()
        compose.onNode(hasContentDescription("散点图：1 个点", substring = true)).assertExists()
        allWithText("不能比较的结果（按原文列出，不画点、不连线）").assertCountEquals(0) // 没有不能比较的结果就不出现这一分区
        contains("这个分组没有能画点的结果").assertCountEquals(0)
        contains("280 10^9/L · ").assertCountEquals(1)
        val sourceButton = compose.onNode(hasClickAction() and hasText("查看来源页"))
        sourceButton.assert(hasRole(Role.Button)).assertTouchTargetAtLeast48dp()
        click(sourceButton)
        await { allWithText("第 1 页").fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        awaitOriginalRendered(1)
        click(compose.onNodeWithText("返回"))
        await { allWithText(platelets).fetchSemanticsNodes(atLeastOneRootRequired = false).size == 1 }

        // ---- 年精度的分组：不画点，按原文列出并说明原因；点结果回到所属资料 ----
        click(compose.onNodeWithText("返回"))
        await { allWithText("全部指标").fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        click(compose.onNode(hasClickAction() and hasText(glucose)))
        await { allWithText("共 1 条已确认结果").fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        allWithText(glucose).assertCountEquals(1)
        allWithDescription("散点图", substring = true).assertCountEquals(0)
        compose.onNode(hasText("这个分组没有能画点的结果", substring = true)).performScrollTo().assertIsDisplayed()
        compose.onNodeWithText("只有年精度的结果").performScrollTo().assertIsDisplayed()
        compose.onNodeWithText("不能比较的结果（按原文列出，不画点、不连线）").performScrollTo().assertIsDisplayed()
        contains("3.71 mmol/L · ").assertCountEquals(1)
        contains("偏低").assertCountEquals(1)
        compose.onNode(hasClickAction() and hasText("3.71 mmol/L", substring = true)).assert(hasOnClickLabel("回到所属资料") and hasRole(Role.Button))
        click(compose.onNode(hasClickAction() and hasText("3.71 mmol/L", substring = true)))
        await { allWithText("返回").fetchSemanticsNodes(atLeastOneRootRequired = false).size == 1 && contains(pdfName).fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        click(compose.onNodeWithText("返回"))
        await { allWithText(glucose).fetchSemanticsNodes(atLeastOneRootRequired = false).size == 1 }

        // ---- 家庭页 → 搜索全家资料（AC-617）：结果标明成员；待归档的资料标“待归档”；无结果时空态提示 ----
        click(compose.onNodeWithText("返回"))
        await { allWithText("全部指标").fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        click(compose.onNodeWithText("返回"))
        await { allWithText("查报告").fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        click(compose.onNodeWithText("返回"))
        val familySearchEntry = clickables("搜索全家资料")
        await { familySearchEntry.fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        familySearchEntry[0].assert(hasOnClickLabel(familySearchAction) and hasRole(Role.Button)).assertTouchTargetAtLeast48dp()
        click(familySearchEntry[0])
        await { allWithText("搜索全家资料").fetchSemanticsNodes(atLeastOneRootRequired = false).size == 1 }
        awaitSettled()
        awaitSettled()
        compose.onNodeWithText("已显示全部 ${baseFamilyDocs.size + 3} 份资料").assertIsDisplayed()
        contains("成员：$patientName").assertCountEquals(2)
        contains("待归档").assertCountEquals(baseUnassigned + 1)
        keywordField().performTextReplacement(patientName)
        await { count("成员：$patientName") == 2 && count(pdfName) == 1 && count(webpName) == 1 && count(jpegName) == 0 }
        contains("命中成员称呼：「").assertCountEquals(2)
        keywordField().performTextReplacement("不存在的成员称呼")
        await { allWithText(emptyResult).fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        contains("成员：").assertCountEquals(0)
        keywordField().performTextReplacement("")
        await { count(jpegName) == 1 }
        // 待归档的图片没有归属成员也没有类型，行上标“待归档”，点开进入资料页
        compose.onNode(hasClickAction() and hasText(jpegName)).performScrollTo().assert(hasOnClickLabel(openDocumentAction) and hasRole(Role.Button) and hasText("待归档"))
        contains("待归档").assertCountEquals(baseUnassigned + 1)
        // 按类型筛选：待归档的图片没有登记类型，不进“影像报告”的筛选结果
        click(compose.onNodeWithText("类型：全部"))
        await { allWithText("按资料类型筛选").fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        click(dialogButton("影像报告"))
        await { contains("类型：影像报告").fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        await { count(webpName) == 1 && count(jpegName) == 0 && count(pdfName) == 0 }
        compose.onNodeWithText("已显示全部 ${baseImaging.size + 1} 份资料").performScrollTo().assertIsDisplayed()
        contains("待归档").assertCountEquals(baseUnassignedImaging)
        // ---- 没有已确认结果的成员（AC-619/620）：指标页显示“暂无已确认结果”，既不列分组也不提供关注 ----
        val emptyPatientId = patient("p1")
        assertTrue(memberApi.listIndicators(emptyPatientId).items.isEmpty())
        click(compose.onNodeWithText("返回"))
        await { familySearchEntry.fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        val emptyPatientRow = clickables("种子患者01")
        await { emptyPatientRow.fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        click(emptyPatientRow[0])
        await { allWithText("查报告").fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        click(compose.onNodeWithText("指标"))
        await { allWithText("暂无已确认结果").fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        compose.waitForIdle()
        compose.onNodeWithText("暂无已确认结果").assertIsDisplayed()
        clickables("关注").assertCountEquals(0)
        allWithText("我的关注").assertCountEquals(0)
        allWithText("全部指标").assertCountEquals(0)

        // 服务端最终状态：两份已核对、一份待归档；关注项已清空
        assertEquals(2, memberApi.get(webp.id).version)
        assertEquals(2, memberApi.get(pdf.id).version)
        assertTrue(memberApi.listIndicators(patientId).items.size == 4)
        assertTrue(memberApi.listFollows(patientId).isEmpty())
    }

    /** 待归档：上传时没有指定成员，归属为空、仍待核对、版本 1。 */
    private suspend fun assertUnassigned(api: DocumentApi, documentId: String) {
        val doc = api.get(documentId)
        assertEquals(null, doc.patientId)
        assertTrue(doc.needsReview)
        val all = api.search(null, SearchQuery(includeDuplicates = true)).items.joinToString { "${it.title}:v${it.version}:${it.patientId ?: "-"}" }
        assertEquals("doc=$doc all=$all", 1, doc.version)
    }
}
