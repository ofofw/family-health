package app.familyhealth.android.ui.search

import android.content.Context
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.Surface
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onAllNodesWithText
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import app.familyhealth.android.ui.FamilyHealthTheme
import app.familyhealth.android.MainActivity
import app.familyhealth.android.R
import app.familyhealth.core.ApiError
import app.familyhealth.core.HttpFamilyApi
import app.familyhealth.core.IntakeDocument
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

/**
 * 查报告 / 全家搜索结果区的状态分派（SearchResults）：整页加载、失败、无结果、列表四种提示互不混用——
 * 请求失败绝不显示成「没有结果」（AC-617）；从资料页返回时的静默刷新失败保留列表并在顶部说明（AC-616）；
 * 404 只给失败说明与返回，不带任何资料（AC-618）。直接以给定状态渲染，不经 ViewModel（Robolectric 运行）。
 */
@RunWith(AndroidJUnit4::class)
class SearchResultsTest {
    @get:Rule
    val compose = createEmptyComposeRule()

    private val context: Context = ApplicationProvider.getApplicationContext()

    /** 把结果区直接渲染在应用自己的 Activity 上（替换掉连接页），在 [block] 期间保持显示。 */
    private fun show(state: SearchState, block: () -> Unit) {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            scenario.onActivity { activity ->
                activity.setContent {
                    FamilyHealthTheme {
                        Surface(modifier = Modifier.fillMaxSize()) {
                            SearchResults(
                                state = state,
                                familyScope = false,
                                listState = rememberLazyListState(),
                                onRetry = {},
                                onBack = {},
                                onDisconnect = {},
                                onOpenDocument = {},
                                onOpenOriginal = { _, _, _ -> },
                                onLoadMore = {},
                            )
                        }
                    }
                }
            }
            // 回调都是空实现：这里只核对各种状态下界面给出的是哪一种提示
            block()
        }
    }

    private fun node(text: String) = compose.onAllNodesWithText(text, substring = false)
    private fun text(id: Int, vararg args: Any) = node(context.getString(id, *args))

    private val unavailable by lazy { context.getString(R.string.err_unavailable) }
    private val notFound by lazy { context.getString(R.string.err_not_found) }

    @Test // 请求失败（列表为空）：显示失败说明与重试，不显示“没有结果”（AC-617）
    fun a_failed_request_is_not_shown_as_no_result() {
        show(SearchState(loading = false, error = ApiError.Unavailable("r1"))) {
            node(unavailable).assertCountEquals(1)
            node(unavailable)[0].assertIsDisplayed()
            text(R.string.retry_action).assertCountEquals(1)
            text(R.string.search_empty).assertCountEquals(0)
            text(R.string.search_loading).assertCountEquals(0)
        }
    }

    @Test // 无结果：只有空态提示，没有失败说明也没有重试（AC-617）
    fun no_result_shows_only_the_empty_prompt() {
        show(SearchState(loading = false)) {
            text(R.string.search_empty).assertCountEquals(1)
            node(unavailable).assertCountEquals(0)
            text(R.string.retry_action).assertCountEquals(0)
            text(R.string.search_loading).assertCountEquals(0)
        }
    }

    @Test // 首次加载：显示“正在查找”，不显示空态也不显示失败说明
    fun the_initial_load_shows_the_loading_prompt() {
        show(SearchState(loading = true)) {
            text(R.string.search_loading).assertCountEquals(1)
            text(R.string.search_empty).assertCountEquals(0)
            text(R.string.retry_action).assertCountEquals(0)
        }
    }

    @Test // 404：只给失败说明与返回，不带任何资料（AC-618）
    fun not_found_offers_going_back_without_any_document() {
        show(SearchState(loading = false, items = emptyList(), error = ApiError.NotFound("r2"))) {
            node(notFound).assertCountEquals(1)
            text(R.string.nav_back_action).assertCountEquals(1)
            text(R.string.search_empty).assertCountEquals(0)
            node(document(1).title).assertCountEquals(0)
        }
    }

    @Test // 返回本页时的静默刷新失败：列表保留，顶部说明显示的仍是之前的结果并可重试（AC-616）
    fun a_failed_silent_refresh_keeps_the_list_and_explains_on_top() {
        val doc = document(1)
        show(SearchState(loading = false, items = listOf(doc), error = ApiError.Unavailable("r3"))) {
            node(doc.title).assertCountEquals(1)
            text(R.string.search_refresh_failed).assertCountEquals(1)
            node(unavailable).assertCountEquals(1)
            text(R.string.retry_action).assertCountEquals(1)
            text(R.string.search_empty).assertCountEquals(0)
            text(R.string.search_updating).assertCountEquals(0)
        }
    }

    @Test // 正常列表：只有资料与结尾行，没有加载行也没有失败说明
    fun a_list_without_error_shows_no_status_row() {
        val doc = document(1)
        show(SearchState(loading = false, items = listOf(doc))) {
            node(doc.title).assertCountEquals(1)
            text(R.string.search_end_of_list, 1).assertCountEquals(1)
            text(R.string.search_refresh_failed).assertCountEquals(0)
            node(unavailable).assertCountEquals(0)
            text(R.string.search_updating).assertCountEquals(0)
        }
    }

    private val familyId = "3f2a9c1e-7b4d-4e8a-9c2b-5d6e7f8a9b0c"
    private val patientId = "00000000-0000-4000-8000-0000000000aa"

    /** 在档资料的契约形状（见 SearchViewModelTest），按契约解析器读入。 */
    private fun document(n: Int): IntakeDocument {
        val json = """
            {"id":"00000000-0000-4000-8000-${n.toString().padStart(12, '0')}","familyId":"$familyId","patientId":"$patientId",
            "date":{"precision":"day","value":"2025-10-24"},"documentType":"lab_report","title":"资料$n","status":"active","needsReview":false,
            "recognitionStatus":"complete","duplicateOf":null,"duplicates":[],"version":1,"createdAt":"2026-12-05T01:00:00Z","deletedAt":null,"purgeAt":null,
            "fields":{"patient":{"status":"confirmed","value":"$patientId","candidate":null,"confirmedBy":null,"confirmedAt":null},
            "date":{"status":"confirmed","value":{"precision":"day","value":"2025-10-24"},"candidate":null,"confirmedBy":null,"confirmedAt":null},
            "documentType":{"status":"confirmed","value":"lab_report","candidate":null,"confirmedBy":null,"confirmedAt":null},
            "institution":{"status":"confirmed","value":"妇幼保健院","candidate":null,"confirmedBy":null,"confirmedAt":null}},
            "originals":[],"observations":[],"recognition":null,"duplicateLink":null,"match":null}
        """.trimIndent()
        val doc = HttpFamilyApi.ClientJson.decodeFromString(IntakeDocument.serializer(), json)
        assertEquals("资料$n", doc.title)
        return doc
    }
}
