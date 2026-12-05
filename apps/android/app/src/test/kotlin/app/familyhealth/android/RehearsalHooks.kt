package app.familyhealth.android

import android.app.Activity
import android.content.Intent
import androidx.test.core.app.ActivityScenario
import org.json.JSONObject
import org.robolectric.RuntimeEnvironment

/**
 * JVM 排练钩子：tests/android/device 的同一份界面用例在 Robolectric 上运行时经反射调用（真机上这个类不存在）。
 * 排练只用于上真机前自查用例与界面逻辑，不是设备证据；参数由 tests/android/run-device.mjs --rehearse 经 -PfhArgs=<JSON> 注入。
 */
object RehearsalHooks {
    private val args: JSONObject? by lazy { System.getProperty("fh.args")?.let { JSONObject(it) } }

    @JvmStatic
    fun arg(name: String): String? = args?.optString(name)

    /** 排练用系统字体缩放（对应用例断言 resources.configuration.fontScale）。 */
    @JvmStatic
    fun setFontScale(scale: Float) = RuntimeEnvironment.setFontScale(scale)

    /** 与真机一致：用启动意图拉起 Activity 并走到 RESUMED（Robolectric 的主线程消息循环不自动推进，由 ActivityScenario 驱动）。 */
    private var current: ActivityScenario<Activity>? = null

    @JvmStatic
    fun startActivity(intent: Intent) { current = ActivityScenario.launch(intent) }

    @JvmStatic
    fun deliverPickerResult(result: Intent) {
        current!!.onActivity { activity ->
            val shadow = org.robolectric.Shadows.shadowOf(activity)
            val launched = shadow.nextStartedActivityForResult.intent
            check(launched.action == Intent.ACTION_OPEN_DOCUMENT)
            shadow.receiveResult(launched, Activity.RESULT_OK, result)
        }
    }
}
