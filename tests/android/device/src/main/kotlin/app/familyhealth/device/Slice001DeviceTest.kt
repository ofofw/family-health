package app.familyhealth.device

import android.content.Intent
import android.os.SystemClock
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasScrollToIndexAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performScrollToNode
import androidx.compose.ui.test.performTextInput
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.util.UUID

/**
 * 真机界面测试（SLC-001）：连接 → 打开家庭 → 列表翻页 → 详情 → 新建 → 401/404 路径；含字体放大与读屏语义断言。
 * 用例的 AC 编号是场景出处；三模式（normal / large-font / talkback）复用同一批用例。
 */
@RunWith(AndroidJUnit4::class)
class Slice001DeviceTest : DeviceTestSupport() {
    private val patientInB: String get() = patient("inB")
    private val notFoundText = "档案或家庭不存在，或当前账号无权访问"
    private val unauthenticatedText = "访问凭证无效或已过期，请重新连接"

    /** 一行档案的合并语义节点：可点，且含“出生日期”说明文字。 */
    private fun rows() = compose.onAllNodes(hasClickAction() and hasText("出生日期", substring = true))

    /** 列表出现至少一行即视为首屏加载完成（LazyColumn 只组合可见项，不能按组合数断言总数）。 */
    private fun waitForRows() {
        val started = SystemClock.elapsedRealtime()
        await(15_000) { rows().fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        println("[rows] 列表首屏出现，用时 ${SystemClock.elapsedRealtime() - started}ms")
    }

    private fun scrollListTo(matcher: SemanticsMatcher) {
        compose.onNode(hasScrollToIndexAction()).performScrollToNode(matcher)
    }

    private fun scrollListTo(text: String) = scrollListTo(hasText(text, substring = true))

    /** LazyColumn 只组合可见项：判断某位成员是否已加载，要在整个列表里找一遍（找不到时 performScrollToNode 抛 AssertionError）。 */
    private fun rowLoaded(name: String): Boolean = runCatching { scrollListTo(name) }.isSuccess

    /**
     * 资料标题节点。归档后界面会自动发起识别，识别在后台完成，标题此后带“ · 待核对”后缀（出现时机不定），两种形态都算；
     * 上传进度行“1. 检验一.jpg · 已归档”不是精确匹配。
     */
    private fun docTitle(name: String) = compose.onAllNodes(hasText(name) or hasText("$name · " + context.getString(app.familyhealth.android.R.string.intake_doc_review_marker)))

    /** 列表末尾的状态行。 */
    private enum class Footer { MORE, LOADING, END, GONE }

    private fun endOfListVisible() = compose.onAllNodes(hasText("已显示全部", substring = true)).fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty()

    /**
     * 滚到列表末尾并读取状态行：“加载更多”按钮（还有下一页）、“正在加载更多…”（翻页进行中）、
     * “已显示全部 N 位成员”（到底）；整页刷新期间没有列表，记为 GONE。
     * 翻页后列表保持原滚动位置，新的末尾不一定已组合，所以每次都先滚过去再看。
     */
    private fun footer(): Footer = runCatching {
        scrollListTo(hasText("已显示全部", substring = true) or hasText("加载更多", substring = true))
        when {
            endOfListVisible() -> Footer.END
            compose.onAllNodes(hasText("加载更多")).fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() -> Footer.MORE
            else -> Footer.LOADING
        }
    }.getOrDefault(Footer.GONE)

    private fun settled(f: Footer) = f == Footer.MORE || f == Footer.END

    /**
     * 点一次“加载更多”并等翻页结束；返回结束后是否还有下一页。
     * 语义点按后测试框架先与界面同步，“加载更多”按钮（精确文字）再出现只可能是翻页已结束且仍有下一页；
     * 结束的另一种形态是出现“已显示全部”。
     */
    private fun loadMoreUntilSettled(): Boolean {
        await(15_000) { settled(footer()) }
        if (footer() == Footer.END) return false
        click(compose.onNodeWithText("加载更多"))
        await(15_000) { settled(footer()) }
        return footer() == Footer.MORE
    }

    /**
     * 把某位成员滚进可见区域。列表按建立时间升序、每页 20 条，新建的成员排在末尾，
     * 所以先逐页“加载更多”直到它出现（最多 6 页，防止夹具异常时死循环）。
     */
    private fun scrollToPatient(name: String) {
        repeat(6) {
            if (rowLoaded(name)) return
            if (!loadMoreUntilSettled()) return // 已是最后一页
        }
    }

    @Test
    fun ac003_ac004_list_paging_detail_and_create() {
        connect(token("and-member"))
        openFamily(family("P"))

        // AC-004：首屏 20 条（01–20，按 createdAt/id 稳定排序）；“加载更多”以相同页大小取下一页；最后一页显示“已显示全部”
        waitForRows()
        assertTrue("首屏应含第 20 位成员", rowLoaded("种子患者20"))
        compose.onNode(hasClickAction() and hasText("种子患者20")).assertIsDisplayed()
        assertTrue("页大小为 20，首屏不应含第 21 位成员", !rowLoaded("种子患者21"))
        assertTrue("点“加载更多”前不应出现“已显示全部”", !endOfListVisible())
        assertTrue("翻完 25 位成员后应到底，不再有下一页", !loadMoreUntilSettled())
        await(5_000) { endOfListVisible() }
        allWithText("已显示全部 25 位成员").assertCountEquals(1)
        for (name in listOf("种子患者01", "种子患者21", "种子患者25")) {
            scrollListTo(name)
            compose.onNode(hasClickAction() and hasText(name)).assertIsDisplayed()
        }

        // 触控目标 ≥ 48dp（行、顶栏按钮）
        scrollListTo("种子患者01")
        compose.onNode(hasClickAction() and hasText("种子患者01")).assertTouchTargetAtLeast48dp()
        // 读屏：一行是一个焦点，朗读称呼 + 出生日期，操作名“查看档案”、角色为按钮
        //（ 曾出过的问题：Card 外面再包一层 clickable，一行被拆成“没有名字的按钮”和“不能点的文字”两个焦点）
        compose.onNode(hasClickAction() and hasText("种子患者01")).assert(
            hasText("出生日期", substring = true) and hasOnClickLabel("查看档案") and hasRole(Role.Button),
        )
        compose.onNodeWithText("新建档案").assertTouchTargetAtLeast48dp()
        compose.onNodeWithText("切换家庭").assertTouchTargetAtLeast48dp()

        // AC-003：详情只读展示称呼、出生日期、档案 ID
        click(compose.onNode(hasClickAction() and hasText("种子患者01")))
        await(10_000) { allWithText("基本资料").fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        compose.onNodeWithText("档案 ID").assertIsDisplayed()
        compose.onNodeWithText("出生日期", substring = true).assertIsDisplayed()
        click(compose.onNodeWithText("返回"))
        waitForRows()

        // AC-003：新建 → 进入新档案详情（出生日期未填写保持为空）→ 返回后列表包含它
        val name = "界面测试${System.currentTimeMillis() % 10000}"
        click(compose.onNodeWithText("新建档案"))
        await(10_000) { textFields().fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        textFields()[0].performTextInput(name)
        click(compose.onNodeWithText("创建档案"))
        // 提交后不得还停在可再点的状态：结果返回前按钮必须已禁用，结果返回后已离开本屏。
        // （曾出过的问题：创建状态不可观察，界面停在“空闲”，再点一次会换新的幂等键多建一条档案）
        await(5_000) { compose.onAllNodes(hasText("创建档案") and hasClickAction()).fetchSemanticsNodes(atLeastOneRootRequired = false).isEmpty() }
        await(15_000) { allWithText("基本资料").fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        allWithText(name)[0].assertIsDisplayed() // 顶栏标题
        allWithText(name)[1].assertIsDisplayed() // 称呼一行
        compose.onNodeWithText("未填写").assertIsDisplayed()
        click(compose.onNodeWithText("返回"))
        // 返回后整页刷新：等列表回来且末尾是“加载更多”（= 第 1 页加载完、还有下一页），不能拿旧内容当刷新结果
        await(15_000) { footer() == Footer.MORE }
        // 刷新只取第 1 页（20/26 位）；新成员按建立时间排在最后一位，需要“加载更多”后才可见
        assertTrue("刷新后只加载了第 1 页，新成员此刻不应在列表数据里", !rowLoaded(name))
        scrollToPatient(name)
        await(5_000) { compose.onAllNodes(hasText("已显示全部 26 位成员")).fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        compose.onNode(hasClickAction() and hasText(name)).assertIsDisplayed()
    }

    @Test
    fun ac119_batch_retry_then_delete_and_restore() {
        connect(token("and-member"))
        openFamily(family("A"))
        waitForRows()
        click(compose.onNode(hasClickAction() and hasText("甲家患者")))
        val add = "为这位家人添加资料"
        await { allWithText(add).fetchSemanticsNodes().isNotEmpty() }
        val dir = java.io.File(context.cacheDir, "intake-test-fixtures").apply { mkdirs() }
        val bytes = android.util.Base64.decode(arg("reportJpeg"), android.util.Base64.DEFAULT)
        val names = listOf("检验一.jpg", "检验二.jpg")
        val files = names.map { java.io.File(dir, it).apply { writeBytes(bytes) } }
        val uris = names.map {
            android.net.Uri.Builder().scheme("content").authority(context.packageName + ".intakefixtures")
                .appendPath("reports").appendPath(it).build()
        }
        val result = Intent().apply {
            clipData = android.content.ClipData.newRawUri("报告", uris.first()).apply {
                addItem(android.content.ClipData.Item(uris.last()))
            }
        }
        // 过滤器必须声明 dataType：OpenMultipleDocuments 发出的 intent 固定带 type=*/*，
        // 不声明则过滤器不匹配、真的拉起系统选择器，本应用 Activity 进入 stopped 后没有任何 Compose 根节点。
        val monitor = if (Rehearsal.active) null else instrumentation.addMonitor(
            android.content.IntentFilter(Intent.ACTION_OPEN_DOCUMENT).apply { addDataType("*/*") },
            android.app.Instrumentation.ActivityResult(android.app.Activity.RESULT_OK, result), true)
        try {
            click(compose.onNodeWithText(add))
            if (Rehearsal.active) Class.forName("app.familyhealth.android.RehearsalHooks")
                .getMethod("deliverPickerResult", Intent::class.java).invoke(null, result)
            await { allWithText("重试此项").fetchSemanticsNodes().size == 1 && docTitle(names.last().substringBeforeLast('.')).fetchSemanticsNodes().size == 1 }
            files.forEach { it.delete() } // 原 URI 已不可用，重试必须用第一次声明的字节
            click(compose.onNodeWithText("重试此项"))
            await { names.all { docTitle(it.substringBeforeLast('.')).fetchSemanticsNodes().size == 1 } }
            click(allWithText("移入回收站")[0])
            click(compose.onNode(androidx.compose.ui.test.hasAnyAncestor(androidx.compose.ui.test.isDialog()) and hasText("移入回收站") and hasClickAction()))
            await { allWithText("移入回收站").fetchSemanticsNodes().size == 1 }
            click(compose.onNodeWithText("查看回收站"))
            await { allWithText("恢复").fetchSemanticsNodes().size == 1 }
            click(compose.onNodeWithText("恢复"))
            await { allWithText("恢复").fetchSemanticsNodes().isEmpty() }
            click(compose.onNodeWithText("查看在档资料"))
            await { names.all { docTitle(it.substringBeforeLast('.')).fetchSemanticsNodes().size == 1 } }
        } finally {
            monitor?.let { instrumentation.removeMonitor(it) }
            files.forEach { it.delete() }
        }
    }

    @Test
    fun ac005_foreign_family_is_not_found_without_leaking_details() {
        connect(token("and-member"))
        openFamily(family("B"))
        await(15_000) { compose.onAllNodes(hasText(notFoundText)).fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        compose.onNodeWithText(notFoundText).assertIsDisplayed()
        compose.onNodeWithText(patientInB).assertDoesNotExist()
        compose.onNodeWithText("乙家患者").assertDoesNotExist()
        rows().assertCountEquals(0)
        // 404 页面没有“返回”歧义：顶栏“切换家庭”是唯一的离开方式，且不泄露任何档案
        compose.onNodeWithText("返回").assertDoesNotExist()
        click(compose.onNodeWithText("切换家庭"))
        await(10_000) { compose.onAllNodes(hasText("家庭 ID")).fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
    }

    @Test
    fun ac005_random_family_id_is_not_found_exactly_like_a_foreign_one() {
        connect(token("and-member"))
        openFamily(UUID.randomUUID().toString())
        await(15_000) { compose.onAllNodes(hasText(notFoundText)).fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        compose.onNodeWithText("请求标识：", substring = true).assertIsDisplayed()
        rows().assertCountEquals(0)
    }

    @Test
    fun ac401_invalid_credential_is_explained_and_can_be_corrected() {
        connect("revoked.and-revoked")
        openFamily(family("A"))
        await(15_000) { compose.onAllNodes(hasText(unauthenticatedText)).fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        compose.onNodeWithText(unauthenticatedText).assertIsDisplayed()
        compose.onNodeWithText("请求标识：", substring = true).assertIsDisplayed()

        // 读屏语义：错误说明是礼貌级播报区域；可用操作都有可读文字与足够触控面积
        compose.onNode(SemanticsMatcher.keyIsDefined(SemanticsProperties.LiveRegion) and hasText(unauthenticatedText)).assertExists()
        compose.onNodeWithText("重试").assertTouchTargetAtLeast48dp()
        compose.onNodeWithText("重新连接").assertTouchTargetAtLeast48dp()
        click(compose.onNodeWithText("重新连接"))

        // 修正凭证后完成连接：服务地址带出本次用过的，只需重填凭证；首页标题带读屏标题语义
        await(10_000) { allWithText("连接").fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        textFields()[0].assert(hasText(apiUrl))
        textFields()[1].performTextInput(token("and-member"))
        click(compose.onNodeWithText("连接"))
        await(10_000) { compose.onAllNodes(hasText("家庭 ID")).fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        compose.onNode(SemanticsMatcher.keyIsDefined(SemanticsProperties.Heading) and hasText("家庭病历")).assertExists()
        openFamily(family("A"))
        await(15_000) { compose.onAllNodes(hasText("新建档案")).fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
    }

}
