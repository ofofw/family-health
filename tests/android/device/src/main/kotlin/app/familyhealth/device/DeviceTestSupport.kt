package app.familyhealth.device

import android.app.KeyguardManager
import android.app.UiAutomation
import app.familyhealth.android.FamilyHealthApplication
import android.content.Context
import android.content.Intent
import android.os.PowerManager
import android.os.SystemClock
import android.view.accessibility.AccessibilityManager
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.ComposeTimeoutException
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isRoot
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTextReplacement
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.fail
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Rule

/** JVM 排练钩子（app 模块单测源码里的 app.familyhealth.android.RehearsalHooks）；真机上不存在。 */
internal object Rehearsal {
    private val hooks = runCatching { Class.forName("app.familyhealth.android.RehearsalHooks") }.getOrNull()
    val active: Boolean get() = hooks != null
    fun arg(name: String): String? = hooks?.getMethod("arg", String::class.java)?.invoke(null, name) as? String
    fun setFontScale(scale: Float) = hooks!!.getMethod("setFontScale", Float::class.javaPrimitiveType).invoke(null, scale)
    fun startActivity(intent: Intent) = hooks!!.getMethod("startActivity", Intent::class.java).invoke(null, intent)
}

/**
 * 设备用例共用的部分：前置条件（亮屏未锁、读屏状态与运行模式一致、从干净会话开始）、语义点按、等待并在超时时打印语义树、连接与打开家庭。
 * 点击一律走语义动作（与 TalkBack 的“点按”同一路径），因此 TalkBack 开启时也能执行；实际朗读内容另由录屏/人工确认。
 * 只对调试包（app.familyhealth.android.debug）运行；仪器参数由 tests/android/run-device.mjs 注入。
 * 同一份源码还会在 JVM（Robolectric）上“排练”（run-device.mjs --rehearse）：上设备前自查用例与界面逻辑；排练专有的分支都收在 [Rehearsal] 里。
 */
abstract class DeviceTestSupport {
    @get:Rule
    val compose = createEmptyComposeRule()

    protected val instrumentation get() = InstrumentationRegistry.getInstrumentation()
    protected val context get() = instrumentation.targetContext

    // 没有运行器注入参数时（例如直接跑 gradle 测试任务）返回 null，由 preconditions() 的前置假设跳过，而不是在读参数时就报错
    protected fun arg(name: String): String? =
        runCatching { InstrumentationRegistry.getArguments().getString(name) }.getOrNull() ?: Rehearsal.arg(name)
    protected val apiUrl: String get() = arg("apiUrl") ?: "http://127.0.0.1:3000"
    private val expectedFontScale: Float? get() = arg("fontScale")?.toFloatOrNull()

    /** 运行模式声明的读屏状态：talkback 模式必须真的开着 TalkBack，其余模式必须关着——模式不能名不副实。 */
    private val expectedTalkback: Boolean get() = arg("talkback") == "true"
    protected fun token(name: String) = arg("token.$name") ?: error("缺少仪器参数 token.$name（用 tests/android/run-device.mjs 运行）")
    protected fun family(name: String) = arg("family.$name") ?: error("缺少仪器参数 family.$name")
    protected fun patient(name: String) = arg("patient.$name") ?: error("缺少仪器参数 patient.$name")

    protected val MIN_TOUCH = 48.dp

    @Before
    fun preconditions() {
        assumeTrue("需要运行器注入的仪器参数", arg("family.P") != null)
        if (Rehearsal.active) {
            assertFalse("JVM 排练开不了 TalkBack：talkback 模式只能上真机", expectedTalkback)
            expectedFontScale?.let(Rehearsal::setFontScale)
        } else {
            // UiAutomation 不得屏蔽无障碍服务（默认连接会压掉 TalkBack），否则 talkback 模式是假的
            val automation = instrumentation.getUiAutomation(UiAutomation.FLAG_DONT_SUPPRESS_ACCESSIBILITY_SERVICES)
            // 熄屏或锁屏会让界面用例失败得莫名其妙：先唤醒并尝试滑开锁屏（带密码的锁屏自动化解不开，只能事先手动解锁）
            automation.executeShellCommand("input keyevent KEYCODE_WAKEUP").close()
            automation.executeShellCommand("wm dismiss-keyguard").close()
            val keyguard = context.getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager
            val power = context.getSystemService(Context.POWER_SERVICE) as PowerManager
            val awakeBy = SystemClock.uptimeMillis() + 5_000
            while ((!power.isInteractive || keyguard.isKeyguardLocked) && SystemClock.uptimeMillis() < awakeBy) SystemClock.sleep(250)
            assertTrue(
                "屏幕应已点亮且未锁定（带密码的锁屏只能手动解开：请解锁手机后重试）：interactive=${power.isInteractive} keyguardLocked=${keyguard.isKeyguardLocked}",
                power.isInteractive && !keyguard.isKeyguardLocked,
            )
            val a11y = context.getSystemService(Context.ACCESSIBILITY_SERVICE) as AccessibilityManager
            val deadline = SystemClock.uptimeMillis() + 15_000
            while (a11y.isTouchExplorationEnabled != expectedTalkback && SystemClock.uptimeMillis() < deadline) SystemClock.sleep(250)
            // feedbackTypeFlags = 全部类型（-1）；老常量 FEEDBACK_ALL_TYPES 在 compileSdk 36 已移除
            val services = a11y.getEnabledAccessibilityServiceList(-1).map { it.resolveInfo.serviceInfo.packageName }
            assertEquals(
                "触摸浏览状态应与运行模式一致（talkback=$expectedTalkback）；已启用的无障碍服务：$services。TalkBack 开启后需片刻才会生效",
                expectedTalkback,
                a11y.isTouchExplorationEnabled,
            )
            // 从干净状态开始：清掉上一个用例留下的内存会话（同一 instrumentation 进程内各用例共用应用进程）。
            // 不能 `am force-stop` 本包：用例就运行在应用进程里，会把测试自身杀掉（表现为 "Process crashed"）；
            // 进程级的新鲜度由 AMS 在 startInstrumentation 前 force-stop 目标包保证。
            (context.applicationContext as FamilyHealthApplication).container.disconnect()
        }
        expectedFontScale?.let { expected ->
            assertEquals(
                "字体缩放应为 $expected（真机：adb shell settings put system font_scale）",
                expected,
                context.resources.configuration.fontScale,
                0.01f,
            )
        }
    }

    protected fun launchApp() {
        val intent = (context.packageManager.getLaunchIntentForPackage(context.packageName) ?: error("应用未安装"))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)
        if (Rehearsal.active) Rehearsal.startActivity(intent) else context.startActivity(intent)
        await(15_000) { allWithText("连接").fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
    }

    protected fun allWithText(text: String) = compose.onAllNodes(hasText(text))

    /** 等待界面进入某状态；超时则先把当前语义树打印进测试输出（真机日志、JVM 排练都看得到）再抛出，便于定位停在了哪一屏。 */
    protected fun await(timeoutMillis: Long = 15_000, condition: () -> Boolean) {
        try {
            compose.waitUntil(timeoutMillis, condition)
        } catch (e: ComposeTimeoutException) {
            println("[await] 等待 ${timeoutMillis}ms 仍未满足；当前语义树（全部节点，含无语义属性的容器）：")
            val sb = StringBuilder()
            compose.onAllNodes(isRoot(), useUnmergedTree = true).fetchSemanticsNodes(atLeastOneRootRequired = false).forEach { it.printAll(sb, 0) }
            println(sb)
            println("[await] 合并语义树里：可点击节点 ${compose.onAllNodes(hasClickAction()).fetchSemanticsNodes(atLeastOneRootRequired = false).size} 个")
            throw e
        }
    }

    /** 逐层打印语义节点：框架自带的 printToString 会略掉没有语义属性的容器，定位“停在哪一屏”时看不出结构。 */
    private fun SemanticsNode.printAll(sb: StringBuilder, depth: Int) {
        if (depth > 40) return
        val config = config.toString().replace('\n', ' ').replace(Regex("\\s+"), " ")
        sb.append("  ".repeat(depth)).append("#$id ${config.take(160)}")
        sb.append(textSummary()).append(" size=${size} bounds=${boundsInRoot}").append('\n')
        children.forEach { it.printAll(sb, depth + 1) }
    }

    // 等待界面时用 atLeastOneRootRequired = false：应用刚启动、Activity 还没把首个界面组合出来时没有任何根节点，默认写法会直接抛异常

    /** 屏幕上的输入框（按从上到下）。不依赖标签是否并入输入框语义，TalkBack/字体放大下同样稳定。 */
    protected fun textFields() = compose.onAllNodes(hasSetTextAction())

    protected fun hasOnClickLabel(label: String) = SemanticsMatcher("点按操作名为“$label”") { it.config.contains(SemanticsActions.OnClick) && it.config[SemanticsActions.OnClick].label == label }

    protected fun hasRole(role: Role) = SemanticsMatcher.expectValue(SemanticsProperties.Role, role)

    /** 语义层面的点按：不依赖触摸注入，TalkBack 开启时同样有效。 */
    protected fun click(node: SemanticsNodeInteraction) = node.performSemanticsAction(SemanticsActions.OnClick)

    protected fun connect(credential: String) {
        launchApp()
        textFields()[0].performTextReplacement(apiUrl)
        textFields()[1].performTextInput(credential)
        click(compose.onNodeWithText("连接"))
        await(10_000) { compose.onAllNodes(hasText("家庭 ID")).fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
    }

    /** 首页有两个输入框：[0] 家庭名称（创建用）、[1] 家庭 ID（打开用）。 */
    protected fun openFamily(familyId: String) {
        textFields()[1].performTextInput(familyId)
        click(compose.onNodeWithText("打开"))
    }

    /** 节点上的文字与内容描述，诊断输出用。 */
    private fun SemanticsNode.textSummary(): String {
        val texts = config.getOrNull(SemanticsProperties.Text)?.map { it.text } ?: emptyList()
        val descriptions = config.getOrNull(SemanticsProperties.ContentDescription) ?: emptyList()
        return " text=$texts desc=$descriptions"
    }

    /**
     * 页面切换动画收尾时导航容器会短暂移动页面内容：语义节点仍在树上、尺寸仍是上次测得的，但布局节点未挂载、边界为 0。
     * 几何断言（触控目标、显示、位置）之前先等全部可点击节点都有非零边界；超时不在此抛，留给随后的断言给出具体节点。
     */
    protected fun awaitPlaced(timeoutMillis: Long = 5_000) {
        runCatching {
            await(timeoutMillis) {
                compose.onAllNodes(hasClickAction()).fetchSemanticsNodes(atLeastOneRootRequired = false).all { !it.boundsInRoot.isEmpty }
            }
        }
    }

    /** 触控目标（含 Material 最小交互区扩展）不小于 48×48dp；用像素无关的 dp 断言。 */
    protected fun SemanticsNodeInteraction.assertTouchTargetAtLeast48dp() {
        awaitPlaced(3_000)
        val node = fetchSemanticsNode()
        val height: Dp
        val width: Dp
        with(node.layoutInfo.density) {
            height = node.touchBoundsInRoot.height.toDp()
            width = node.touchBoundsInRoot.width.toDp()
        }
        if (height < MIN_TOUCH || width < MIN_TOUCH) {
            println("[touch] 触控目标过小（${node.textSummary()}，节点 #${node.id}，size=${node.size}，bounds=${node.boundsInRoot}）；当前合并语义树：")
            val sb = StringBuilder()
            compose.onAllNodes(isRoot(), useUnmergedTree = false).fetchSemanticsNodes(atLeastOneRootRequired = false).forEach { it.printAll(sb, 0) }
            println(sb)
            fail("触控目标应不小于 48dp，实际 ${width}x$height（${node.textSummary()}，节点 #${node.id}，size=${node.size}，bounds=${node.boundsInRoot}）")
        }
    }
}
