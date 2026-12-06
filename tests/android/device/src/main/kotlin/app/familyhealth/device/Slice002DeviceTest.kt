package app.familyhealth.device

import android.util.Base64
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isDialog
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextReplacement
import androidx.test.ext.junit.runners.AndroidJUnit4
import app.familyhealth.core.ConfirmationItem
import app.familyhealth.core.DocumentApi
import app.familyhealth.core.IdempotencyKeys
import app.familyhealth.core.FieldAction
import app.familyhealth.core.ReviewDocument
import app.familyhealth.core.ReviewField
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
 * 真机界面测试（SLC-002 疑点核对）：家庭页的待核对入口 → 待核对列表 → 核对页：候选逐项 驳回（经确认对话框）/ 采纳，
 * 多人同时核对时的版本冲突提示，数值 更正 / 确认，重新识别不覆盖人工结论；返回后来源列表已刷新。含触控目标与读屏语义断言，
 * 三模式（normal / large-font / talkback）复用同一份用例。
 * JVM 排练不能操作对话框里的输入框（Robolectric 限制）：更正数值在排练里经接口完成同一请求并重新进入页面核对显示；“按旧版本写入”的冲突在排练里
 * 改走没有输入框的界面路径（改选资料类型），同样经界面的 409 处理；真机走填写日期对话框。
 *
 * 待核对的资料经接口准备（替身识别器按原件 sha256 给出固定的候选与数值）：上传归档的界面路径已由 Slice001 的 ac119 覆盖，
 * 这里只验证核对界面；界面上的每次改动都再经接口核对服务端确实如此。
 */
@RunWith(AndroidJUnit4::class)
class Slice002DeviceTest : DeviceTestSupport() {
    private val webpSha = "18f561affd8921c5f093e3a2d1496184d892d1d0ef5a82b64c5133dff727cf94"
    private val docName = "超声"
    private val openAction = "核对这份资料"
    private val candidatesHint = "以下是识别结果，未经家人确认，不进入趋势与摘要"
    private val summaryNone = "已确认 0 项数值；2 项待核对（不进入趋势与摘要）"
    private val summaryOne = "已确认 1 项数值；1 项待核对（不进入趋势与摘要）"
    private val summaryTwo = "已确认 2 项数值；2 项待核对（不进入趋势与摘要）"
    private val summaryTwoOne = "已确认 2 项数值；1 项待核对（不进入趋势与摘要）"
    private val allDone = "这份资料已全部核对"
    private val conflictNotice = "这份资料刚被别人改过，已刷新到最新内容；请核对后再操作"
    private val fieldDismissText = "驳回后这条识别结果不再出现，重跑识别也不会再提出来；原件仍保留，随时可以翻看。"
    private val observationDismissText = "驳回后这条数值不再出现在待核对里，也不进入趋势与摘要；原件仍保留，随时可以翻看。"

    private fun api(credential: String, familyId: String) =
        DocumentApi(OkHttpClient(), Session(Session.parseBaseUrl(apiUrl)!!, credential), familyId)

    /** 仪器参数里的图片字节（tests/android/run-device.mjs 以 base64 注入）。 */
    private fun imageBytes(name: String): ByteArray =
        Base64.decode(arg(name) ?: error("缺少仪器参数 $name（用 tests/android/run-device.mjs 运行）"), Base64.DEFAULT)

    /** 归档并识别，等识别任务结束后返回最新资料。 */
    private suspend fun seedRecognized(api: DocumentApi, patientId: String): ReviewDocument {
        val file = File.createTempFile("review", ".bin", context.cacheDir)
        try {
            file.writeBytes(imageBytes("reportWebp"))
            val id = api.complete(api.create(patientId, "$docName.webp", "image/webp", file, webpSha, UUID.randomUUID().toString()), "image/webp", file)
            api.requestRecognition(id, UUID.randomUUID().toString())
            return awaitRecognition(api, id)
        } finally {
            file.delete()
        }
    }

    /** 识别在后台执行：轮询到任务结束（不是 queued / processing）再返回最新资料。 */
    private suspend fun awaitRecognition(api: DocumentApi, documentId: String, previousTask: String? = null): ReviewDocument {
        repeat(100) {
            val doc = api.get(documentId)
            // 资料行与任务行分两条语句读取（READ COMMITTED）：可能读到「任务已结束、资料仍显示识别中」的瞬间，两者都结束才算完
            val task = doc.recognition.task
            val running = setOf("queued", "processing")
            if (task != null && task.id != previousTask && task.status !in running && doc.recognitionStatus !in running) return doc
            delay(100)
        }
        throw AssertionError("识别任务未在 10 秒内结束")
    }

    private fun clickables(label: String) = compose.onAllNodes(hasClickAction() and hasText(label))
    private fun contains(text: String) = compose.onAllNodes(hasText(text, substring = true))
    private fun dialogButton(label: String) = compose.onNode(hasAnyAncestor(isDialog()) and hasText(label) and hasClickAction())

    /** 待核对列表落定：没有下一页的“已显示全部 N 份资料”，或空态。 */
    /** 排练用：从核对页退回列表再重新打开同一份资料（等同离开后重新进入）。 */
    private fun reopenDocument() {
        click(compose.onNodeWithText("返回"))
        await {
            compose.onAllNodes(hasText("返回")).fetchSemanticsNodes(atLeastOneRootRequired = false).size == 1 &&
                compose.onAllNodes(hasText("待核对资料")).fetchSemanticsNodes(atLeastOneRootRequired = false).size == 1
        }
        await { settledQueue() }
        click(compose.onNode(hasClickAction() and hasText(docName)))
        // 旧页退场（顶栏标题只剩一个；医疗机构此时已是采纳后的定值，不再是候选）且数值区在场
        await {
            compose.onAllNodes(hasText(docName)).fetchSemanticsNodes(atLeastOneRootRequired = false).size == 1 &&
                compose.onAllNodes(hasText("血小板计数")).fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty()
        }
    }

    private fun settledQueue() = compose.onAllNodes(hasText("已显示全部", substring = true) or hasText("没有需要核对的资料"))
        .fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty()

    /** 某个文字的全部按钮：数量应为 [expected]，角色为按钮，触控目标 ≥ 48dp。 */
    private fun assertButtons(label: String, expected: Int) {
        val nodes = clickables(label)
        assertEquals("“$label”按钮应有 $expected 个", expected, nodes.fetchSemanticsNodes().size)
        repeat(expected) { i ->
            nodes[i].assert(hasRole(Role.Button))
            try {
                nodes[i].assertTouchTargetAtLeast48dp()
            } catch (e: AssertionError) {
                throw AssertionError("“$label”第 ${i + 1} 个按钮：${e.message}", e)
            }
        }
    }

    @Test
    fun ac102_ac110_ac120_reviewPage_confirmsCandidatesOneByOne() = runBlocking {
        // ---- 经接口准备：甲家患者名下归档一份资料，识别出 日期 / 类型 / 医疗机构 三个候选和两条待核对数值 ----
        val memberApi = api(token("and-member"), family("A"))
        val seeded = seedRecognized(memberApi, patient("a"))
        val docId = seeded.id
        assertEquals(1, seeded.version)
        assertTrue(seeded.needsReview)
        assertEquals("confirmed", seeded.fields.patient.status)
        assertNotNull(seeded.fields.date.candidate)
        assertNotNull(seeded.fields.documentType.candidate)
        assertNotNull(seeded.fields.institution.candidate)
        // 同一页内的观察值服务端不保证顺序（按 id）：按名字定位
        assertEquals(setOf("血小板计数", "肌酐"), seeded.observations.map { it.name }.toSet())
        val creatinineIndex = seeded.observations.indexOfFirst { it.name == "肌酐" }
        assertTrue(creatinineIndex >= 0)
        assertTrue(seeded.observations.all { it.status == "pending" })
        val firstTask = checkNotNull(seeded.recognition.task).id

        // ---- 家庭页：待核对入口固定排在成员列表之前；整行一个焦点，操作名“核对这份资料” ----
        connect(token("and-member"))
        openFamily(family("A"))
        val entryNodes = compose.onAllNodes(hasClickAction() and hasText("待核对资料"))
        await { entryNodes.fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        val entry = compose.onNode(hasClickAction() and hasText("待核对资料"))
        entry.assert(hasOnClickLabel(openAction) and hasRole(Role.Button)).assertTouchTargetAtLeast48dp()
        await { compose.onAllNodes(hasClickAction() and hasText("甲家患者")).fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        val firstPatient = compose.onNode(hasClickAction() and hasText("甲家患者")).fetchSemanticsNode()
        assertTrue("待核对入口应排在成员列表之前", entry.fetchSemanticsNode().boundsInRoot.top < firstPatient.boundsInRoot.top)
        click(entry)

        // ---- 待核对列表：行上只有已确定的事实与待确认的摘要，候选值不当事实展示 ----
        // 页面切换动画期间新旧两页同时在语义树里：等旧页（也含“待核对资料”入口）退场后再断言标题
        await {
            compose.onAllNodes(hasText(docName)).fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() &&
                compose.onAllNodes(hasText("待核对资料")).fetchSemanticsNodes(atLeastOneRootRequired = false).size == 1
        }
        compose.onNodeWithText("待核对资料").assertIsDisplayed()
        val row = compose.onNode(hasClickAction() and hasText(docName))
        row.assert(hasText("归属：甲家患者", substring = true) and hasOnClickLabel(openAction) and hasRole(Role.Button))
        row.assertTouchTargetAtLeast48dp()
        contains("妇幼保健院").assertCountEquals(0)
        contains("识别为").assertCountEquals(0)
        click(row)

        // ---- 核对页：候选明确标为识别结果；数值明确标为待核对；按钮角色与触控目标 ----
        await { contains("识别为 妇幼保健院").fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        compose.onNodeWithText(candidatesHint).assertIsDisplayed()
        compose.onNodeWithText("识别为 影像报告（可信度 84%）").performScrollTo().assertIsDisplayed()
        compose.onNodeWithText("识别为 妇幼保健院（可信度 55%）").performScrollTo().assertIsDisplayed()
        compose.onNodeWithText("甲家患者").assertExists() // 归属已预设：显示成员称呼，不是候选
        compose.onNodeWithText("血小板计数").assertExists()
        compose.onNodeWithText("肌酐").assertExists()
        compose.onAllNodes(hasText("待核对")).assertCountEquals(2)
        contains("280 10^9/L").assertCountEquals(1)
        contains("107 μmol/L").assertCountEquals(1)
        compose.onNodeWithText(summaryNone).performScrollTo().assertIsDisplayed()
        assertButtons("采纳", 3)
        assertButtons("驳回", 5) // 三个候选 + 两条数值
        assertButtons("确认", 2)
        assertButtons("更正", 2)
        assertButtons("填写", 2)
        assertButtons("选择", 1)
        assertButtons("改选", 1)
        assertButtons("重新识别", 1)

        // ---- 数值驳回的确认对话框：只说“不再出现在待核对里”，不得套用字段候选的“重跑也不会再提出来”（数值重跑会再次提出）；取消不改任何状态 ----
        click(clickables("驳回")[3]) // 三个候选字段之后是两条数值
        await { compose.onAllNodes(hasText(observationDismissText)).fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        compose.onNode(hasAnyAncestor(isDialog()) and hasText("驳回")).assertExists()
        compose.onNodeWithText(observationDismissText).assertExists()
        compose.onAllNodes(hasAnyAncestor(isDialog()) and hasText("重跑", substring = true)).assertCountEquals(0)
        click(dialogButton("取消"))
        await { compose.onAllNodes(hasText(observationDismissText)).fetchSemanticsNodes(atLeastOneRootRequired = false).isEmpty() }
        assertButtons("驳回", 5)
        assertTrue(memberApi.get(docId).observations.all { it.status == "pending" })

        // ---- 驳回不可撤销：先经确认对话框；驳回后该字段不再有 采纳 / 驳回 ----
        click(clickables("驳回")[0]) // 第一个候选字段：日期
        await { compose.onAllNodes(hasText("确认驳回")).fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        compose.onNodeWithText(fieldDismissText).assertExists()
        compose.onAllNodes(hasText(observationDismissText)).assertCountEquals(0)
        dialogButton("确认驳回").assertTouchTargetAtLeast48dp()
        click(dialogButton("确认驳回"))
        await { compose.onAllNodes(hasText("已驳回识别结果")).fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        assertButtons("采纳", 2)
        assertEquals(2, memberApi.get(docId).version)

        // ---- 采纳：候选变成事实，去掉“识别为”；版本 +1 ----
        click(clickables("采纳")[0]) // 剩下的第一个候选字段：资料类型
        await { compose.onAllNodes(hasText("影像报告")).fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        assertButtons("采纳", 1)
        compose.onNodeWithText("已驳回识别结果").assertExists()
        assertEquals(3, memberApi.get(docId).version)

        // ---- 多人同时核对之一：别人先采纳了医疗机构（版本 3 → 4），自己仍按旧页面采纳 → 服务端按字段前提拒绝、未写入；
        //      刷新后发现版本已前进，页面按“刚被别人改过”提示，并显示别人确认的机构（不再标“识别为”） ----
        memberApi.patch(docId, 3, ReviewField.INSTITUTION to FieldAction.ACCEPT)
        click(clickables("采纳")[0])
        await { contains(conflictNotice).fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        compose.onNodeWithText("妇幼保健院").assertExists()
        clickables("采纳").assertCountEquals(0)
        assertEquals(4, memberApi.get(docId).version)

        // ---- 多人同时核对之二：别人又改了一次（版本 4 → 5），自己再按旧版本写入 → 409 版本冲突、不写入，刷新后提示并保留已有结论 ----
        memberApi.patch(docId, 4, ReviewField.INSTITUTION to FieldAction.set("妇幼保健院"))
        assertButtons("改选", 2) // 归属成员、已采纳的资料类型（单选）
        assertButtons("改填", 1) // 别人采纳后的医疗机构（填写）
        if (Rehearsal.active) {
            // JVM 排练不能操作对话框里的输入框（Robolectric 下对话框里的输入框让 Compose 永不空闲；排练限制，不是产品问题）：
            // 同一冲突改走没有输入框的界面路径——按旧版本“改选”资料类型（单选对话框），同样经界面的 409 处理；填写日期的界面路径在真机执行
            click(clickables("改选")[1])
            await { compose.onAllNodes(hasText("选择资料类型")).fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
            click(dialogButton("检验报告"))
            await { compose.onAllNodes(hasText("选择资料类型")).fetchSemanticsNodes(atLeastOneRootRequired = false).isEmpty() }
        } else {
            click(clickables("填写")[0]) // 日期已驳回，可重新填写
            await { compose.onAllNodes(hasText("填写日期")).fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
            compose.onNode(hasAnyAncestor(isDialog()) and hasSetTextAction()).performTextReplacement("2025-10-24")
            click(dialogButton("确定"))
            await { compose.onAllNodes(hasText("填写日期")).fetchSemanticsNodes(atLeastOneRootRequired = false).isEmpty() }
        }
        // 提交时先清掉上一次的提示：这次的提示只能来自本次写入的 409
        await { contains(conflictNotice).fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        compose.onNodeWithText("已驳回识别结果").assertExists() // 日期：别人的两次改动都不涉及它，仍是已驳回
        compose.onNodeWithText("影像报告").assertExists() // 自己按旧版本的写入没有生效
        val afterConflict = memberApi.get(docId)
        assertEquals("dismissed", afterConflict.fields.date.status)
        assertEquals("confirmed", afterConflict.fields.documentType.status)
        assertEquals("imaging_report", afterConflict.fields.documentType.value)
        assertEquals("妇幼保健院", afterConflict.fields.institution.value)
        assertEquals(5, afterConflict.version)

        // ---- 更正数值：对话框里改值，确认后以人工值为准并记录确认时间 ----
        if (Rehearsal.active) {
            // 同上：排练经接口完成同一更正确认（数值 108，expectedVersion 1），再重新进入页面核对显示
            memberApi.confirm(docId, listOf(ConfirmationItem(seeded.observations[creatinineIndex].id, 1, value = "108")), IdempotencyKeys.new("rehearsalCorrect"))
            reopenDocument()
        } else {
            click(clickables("更正")[creatinineIndex])
            await { compose.onAllNodes(hasText("更正数值")).fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
            textFields()[0].performTextReplacement("108")
            click(dialogButton("确定"))
        }
        await { contains("108 μmol/L").fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        compose.onNodeWithText(summaryOne).assertExists()
        val creatinine = memberApi.get(docId).observations.first { it.name == "肌酐" }
        assertEquals("confirmed", creatinine.status)
        assertEquals("108", creatinine.value)
        assertEquals(2, creatinine.version)
        assertNotNull(creatinine.confirmedAt)

        // ---- 确认其余数值：全部核对完成 ----
        assertButtons("确认", 1)
        click(clickables("确认")[0])
        await { compose.onAllNodes(hasText(allDone)).fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        clickables("确认").assertCountEquals(0)
        contains("已确认（").assertCountEquals(2)
        compose.onNodeWithText(candidatesHint).assertDoesNotExist()
        assertFalse(memberApi.get(docId).needsReview)

        // ---- 重新识别：字段上的人工结论一字不变、驳回的候选不回来；数值按现行服务端契约再次作为待核对提出，已确认的原样保留 ----
        click(compose.onNodeWithText("重新识别"))
        val rerun = awaitRecognition(memberApi, docId, firstTask)
        assertEquals("complete", rerun.recognitionStatus)
        // 页面靠轮询发现任务结束再刷新：等界面反映出重跑结果（两条数值再次待核对、按钮已可再点）再断言，避免与服务端完成时间赛跑
        await {
            compose.onAllNodes(hasText("待核对")).fetchSemanticsNodes(atLeastOneRootRequired = false).size == 2 &&
                runCatching { compose.onNodeWithText("重新识别").assertIsEnabled() }.isSuccess
        }
        compose.onNodeWithText("识别完成").assertExists()
        contains("识别为").assertCountEquals(0)
        compose.onNodeWithText("已驳回识别结果").assertExists()
        compose.onNodeWithText("影像报告").assertExists()
        compose.onNodeWithText("妇幼保健院").assertExists()
        contains("已确认（").assertCountEquals(2)
        compose.onAllNodes(hasText("待核对")).assertCountEquals(2)
        compose.onNodeWithText(summaryTwo).performScrollTo().assertIsDisplayed()
        assertTrue(memberApi.get(docId).needsReview)
        assertEquals(5, memberApi.get(docId).version)

        // ---- 驳回一条再次提出的数值：经确认对话框；驳回后标为“已驳回”、不计入待核对，也不再提供 确认 / 驳回 ----
        assertButtons("驳回", 2) // 字段都已有结论，剩下的两条驳回都是待核对数值
        click(clickables("驳回")[0])
        await { compose.onAllNodes(hasText(observationDismissText)).fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        click(dialogButton("确认驳回"))
        await { compose.onAllNodes(hasText(summaryTwoOne)).fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        compose.onNodeWithText("已驳回").assertExists()
        compose.onAllNodes(hasText("待核对")).assertCountEquals(1)
        assertButtons("驳回", 1)
        assertButtons("确认", 1)
        compose.onAllNodes(hasText("全部确认", substring = true)).assertCountEquals(0)
        val afterDismiss = memberApi.get(docId)
        assertEquals(2, afterDismiss.observations.count { it.status == "confirmed" })
        assertEquals(1, afterDismiss.observations.count { it.status == "pending" })
        assertEquals(1, afterDismiss.observations.count { it.status == "dismissed" })
        assertTrue(afterDismiss.needsReview)

        // ---- 再跑一次识别：数值驳回不承诺“不再提出”——按现行服务端契约，被驳回的数值同样再次作为待核对提出；字段结论仍一字不变 ----
        click(compose.onNodeWithText("重新识别"))
        val rerunAgain = awaitRecognition(memberApi, docId, checkNotNull(rerun.recognition.task).id)
        assertEquals("complete", rerunAgain.recognitionStatus)
        await {
            compose.onAllNodes(hasText("待核对")).fetchSemanticsNodes(atLeastOneRootRequired = false).size == 2 &&
                runCatching { compose.onNodeWithText("重新识别").assertIsEnabled() }.isSuccess
        }
        compose.onNodeWithText(summaryTwo).performScrollTo().assertIsDisplayed()
        compose.onAllNodes(hasText("待核对")).assertCountEquals(2)
        compose.onNodeWithText("已驳回").assertExists()
        contains("已确认（").assertCountEquals(2)
        compose.onNodeWithText("已驳回识别结果").assertExists()
        compose.onNodeWithText("影像报告").assertExists()
        compose.onNodeWithText("妇幼保健院").assertExists()
        assertTrue(memberApi.get(docId).needsReview)

        // ---- 全部确认：两条再次提出的数值一次确认完 ----
        val confirmAll = compose.onNodeWithText("全部确认（2 项）")
        confirmAll.assert(hasRole(Role.Button)).assertTouchTargetAtLeast48dp()
        click(confirmAll)
        await { compose.onAllNodes(hasText(allDone)).fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        contains("已确认（").assertCountEquals(4) // 两条原已确认 + 两条再次提出后确认
        clickables("确认").assertCountEquals(0)
        compose.onNodeWithText("已驳回").assertExists() // 驳回的那条仍是已驳回，不计入已确认
        val done = memberApi.get(docId)
        assertEquals(4, done.observations.count { it.status == "confirmed" })
        assertEquals(1, done.observations.count { it.status == "dismissed" })
        assertEquals(5, done.version)
        assertFalse(done.needsReview)

        // ---- 返回：待核对列表已刷新，核对完的资料不再出现；再返回家庭页 ----
        click(compose.onNodeWithText("返回"))
        await {
            // 旧页退场（“返回”只剩顶栏一个）且来源页在场
            compose.onAllNodes(hasText("返回")).fetchSemanticsNodes(atLeastOneRootRequired = false).size == 1 &&
                compose.onAllNodes(hasText("待核对资料")).fetchSemanticsNodes(atLeastOneRootRequired = false).size == 1
        }
        // 来源页收到刷新标记后先转加载、再给出新列表：等列表落定（空态或“已显示全部 N 份”），再确认核对完的资料已不在
        await { settledQueue() }
        await { compose.onAllNodes(hasText(docName)).fetchSemanticsNodes(atLeastOneRootRequired = false).isEmpty() }
        compose.onNodeWithText("待核对资料").assertIsDisplayed()
        click(compose.onNodeWithText("返回"))
        await { compose.onAllNodes(hasClickAction() and hasText("待核对资料")).fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
    }
}
