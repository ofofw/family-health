package app.familyhealth.android.ui

import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import android.net.Uri
import androidx.compose.ui.Modifier
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavHostController
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import app.familyhealth.android.AppContainer
import app.familyhealth.android.ui.connect.ConnectScreen
import app.familyhealth.android.ui.family.FamilyScreen
import app.familyhealth.android.ui.family.HomeScreen
import app.familyhealth.android.ui.indicators.IndicatorGroupScreen
import app.familyhealth.android.ui.indicators.IndicatorsScreen
import app.familyhealth.android.ui.original.OriginalScreen
import app.familyhealth.android.ui.search.SearchScreen
import app.familyhealth.android.ui.patient.PatientNewScreen
import app.familyhealth.android.ui.patient.PatientScreen
import app.familyhealth.android.ui.review.DocumentReviewScreen
import app.familyhealth.android.ui.review.ReviewQueueScreen
import app.familyhealth.core.Session

object Routes {
    const val HOME = "home"
    const val FAMILY = "family/{familyId}"
    const val PATIENT_NEW = "patients/new/{familyId}"
    const val PATIENT = "patients/{familyId}/{patientId}"
    const val REVIEW_QUEUE = "review/{familyId}"
    const val REVIEW = "review/{familyId}/{documentId}"
    const val SEARCH_FAMILY = "search/{familyId}"
    const val SEARCH_PATIENT = "search/{familyId}/{patientId}"
    const val INDICATORS = "indicators/{familyId}/{patientId}"
    const val INDICATOR_GROUP = "indicators/{familyId}/{patientId}/group?name={name}&unit={unit}"
    const val ORIGINAL = "original/{familyId}/{documentId}/{sourceFileId}/{page}"

    fun family(familyId: String) = "family/$familyId"
    fun patientNew(familyId: String) = "patients/new/$familyId"
    fun patient(familyId: String, patientId: String) = "patients/$familyId/$patientId"
    fun reviewQueue(familyId: String) = "review/$familyId"
    fun review(familyId: String, documentId: String) = "review/$familyId/$documentId"
    fun searchFamily(familyId: String) = "search/$familyId"
    fun searchPatient(familyId: String, patientId: String) = "search/$familyId/$patientId"
    fun indicators(familyId: String, patientId: String) = "indicators/$familyId/$patientId"

    /** 分组页的项目名与单位走查询参数（项目名可含任意文字；单位缺失表示无单位分组）。 */
    fun indicatorGroup(familyId: String, patientId: String, name: String, unit: String?): String =
        "indicators/$familyId/$patientId/group?name=${Uri.encode(name)}" + (unit?.let { "&unit=${Uri.encode(it)}" } ?: "")

    fun original(familyId: String, documentId: String, sourceFileId: String, page: Int) = "original/$familyId/$documentId/$sourceFileId/$page"
}

private const val ARG_DOCUMENT = "documentId"
private const val ARG_SOURCE_FILE = "sourceFileId"
private const val ARG_PAGE = "page"
private const val ARG_NAME = "name"
private const val ARG_UNIT = "unit"

/** 让返回后露出的那一页重新读取：核对页改动过资料后，来源列表（待核对列表 / 成员资料页）要刷新。 */
private fun NavHostController.markPreviousForRefresh() {
    val stack = currentBackStack.value
    val current = currentBackStackEntry ?: return
    val index = stack.indexOfLast { it.id == current.id }
    if (index > 0) stack[index - 1].savedStateHandle[ARG_NEEDS_REFRESH] = true
}

private const val ARG_FAMILY = "familyId"
private const val ARG_PATIENT = "patientId"
private const val ARG_NEEDS_REFRESH = "needsRefresh"

/** 顶层导航：没有会话只显示连接页；家庭档案页按 familyId 区分返回栈条目（不同家庭互不共享状态）。 */
@Composable
fun AppRoot(container: AppContainer) {
    val session by container.session.collectAsStateWithLifecycle()
    val current = session
    if (current == null) {
        // 连接成功后会话流变化，自动切换到导航部分；凭证失效时由各页“重新连接”回到这里。
        ConnectScreen(container = container, onConnected = {})
        return
    }
    key(current) {
        HomeNavigation(container, current)
    }
}

@Composable
private fun HomeNavigation(container: AppContainer, session: Session) {
    val navController = rememberNavController()
    val animationsOff = rememberAnimationsDisabled()
    NavHost(
        navController = navController,
        startDestination = Routes.HOME,
        enterTransition = { if (animationsOff) EnterTransition.None else fadeIn() },
        exitTransition = { if (animationsOff) ExitTransition.None else fadeOut() },
        popEnterTransition = { if (animationsOff) EnterTransition.None else fadeIn() },
        popExitTransition = { if (animationsOff) ExitTransition.None else fadeOut() },
    ) {
        composable(Routes.HOME) {
            HomeScreen(
                container = container,
                onFamilyCreated = { familyId -> navController.navigate(Routes.family(familyId)) },
                onFamilyOpened = { familyId -> navController.navigate(Routes.family(familyId)) },
            )
        }
        composable(Routes.FAMILY, arguments = listOf(navArgument(ARG_FAMILY) { type = NavType.StringType })) { entry ->
            val familyId = entry.arguments?.getString(ARG_FAMILY).orEmpty()
            val needsRefresh = remember(entry) { entry.savedStateHandle.getStateFlow(ARG_NEEDS_REFRESH, false) }
            FamilyScreen(
                container = container,
                session = session,
                familyId = familyId,
                needsRefresh = needsRefresh,
                onConsumedRefresh = { entry.savedStateHandle[ARG_NEEDS_REFRESH] = false },
                onSwitchFamily = { navController.popBackStack(Routes.HOME, inclusive = false) },
                onTrash = { navController.navigate("trash/$familyId") },
                onNewPatient = { navController.navigate(Routes.patientNew(familyId)) },
                onOpenPatient = { patientId -> navController.navigate(Routes.patient(familyId, patientId)) },
                onReviewQueue = { navController.navigate(Routes.reviewQueue(familyId)) },
                onSearchFamily = { navController.navigate(Routes.searchFamily(familyId)) },
            )
        }
        composable("trash/{familyId}") { entry ->
            val family = entry.arguments?.getString(ARG_FAMILY).orEmpty()
            Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
                TextButton(onClick = { navController.popBackStack() }) { Text("返回") }
                app.familyhealth.android.ui.patient.IntakePanel(app.familyhealth.core.DocumentApi(container.okHttpClient, session, family), null, family, container::disconnect)
            }
        }
        composable(Routes.REVIEW_QUEUE, arguments = listOf(navArgument(ARG_FAMILY) { type = NavType.StringType })) { entry ->
            val familyId = entry.arguments?.getString(ARG_FAMILY).orEmpty()
            val needsRefresh = remember(entry) { entry.savedStateHandle.getStateFlow(ARG_NEEDS_REFRESH, false) }
            ReviewQueueScreen(
                container = container,
                session = session,
                familyId = familyId,
                needsRefresh = needsRefresh,
                onConsumedRefresh = { entry.savedStateHandle[ARG_NEEDS_REFRESH] = false },
                onBack = { navController.popBackStack() },
                onOpen = { documentId -> navController.navigate(Routes.review(familyId, documentId)) },
            )
        }
        composable(
            Routes.REVIEW,
            arguments = listOf(navArgument(ARG_FAMILY) { type = NavType.StringType }, navArgument(ARG_DOCUMENT) { type = NavType.StringType }),
        ) { entry ->
            val familyId = entry.arguments?.getString(ARG_FAMILY).orEmpty()
            val documentId = entry.arguments?.getString(ARG_DOCUMENT).orEmpty()
            DocumentReviewScreen(
                container = container,
                session = session,
                familyId = familyId,
                documentId = documentId,
                onBack = { changed ->
                    if (changed) navController.markPreviousForRefresh()
                    navController.popBackStack()
                },
                onOpenOriginal = { sourceFileId, page -> navController.navigate(Routes.original(familyId, documentId, sourceFileId, page)) },
            )
        }
        // SLC-006：查报告 / 全家搜索（同一页，按是否固定成员区分）、指标、原件来源页
        composable(Routes.SEARCH_FAMILY, arguments = listOf(navArgument(ARG_FAMILY) { type = NavType.StringType })) { entry ->
            val familyId = entry.arguments?.getString(ARG_FAMILY).orEmpty()
            val needsRefresh = remember(entry) { entry.savedStateHandle.getStateFlow(ARG_NEEDS_REFRESH, false) }
            SearchScreen(
                container = container,
                session = session,
                familyId = familyId,
                patientId = null,
                needsRefresh = needsRefresh,
                onConsumedRefresh = { entry.savedStateHandle[ARG_NEEDS_REFRESH] = false },
                onBack = { navController.popBackStack() },
                onOpenDocument = { documentId -> navController.navigate(Routes.review(familyId, documentId)) },
                onOpenOriginal = { documentId, sourceFileId, page -> navController.navigate(Routes.original(familyId, documentId, sourceFileId, page)) },
            )
        }
        composable(
            Routes.SEARCH_PATIENT,
            arguments = listOf(navArgument(ARG_FAMILY) { type = NavType.StringType }, navArgument(ARG_PATIENT) { type = NavType.StringType }),
        ) { entry ->
            val familyId = entry.arguments?.getString(ARG_FAMILY).orEmpty()
            val patientId = entry.arguments?.getString(ARG_PATIENT).orEmpty()
            val needsRefresh = remember(entry) { entry.savedStateHandle.getStateFlow(ARG_NEEDS_REFRESH, false) }
            SearchScreen(
                container = container,
                session = session,
                familyId = familyId,
                patientId = patientId,
                needsRefresh = needsRefresh,
                onConsumedRefresh = { entry.savedStateHandle[ARG_NEEDS_REFRESH] = false },
                onBack = { navController.popBackStack() },
                onOpenDocument = { documentId -> navController.navigate(Routes.review(familyId, documentId)) },
                onOpenOriginal = { documentId, sourceFileId, page -> navController.navigate(Routes.original(familyId, documentId, sourceFileId, page)) },
            )
        }
        composable(
            Routes.INDICATORS,
            arguments = listOf(navArgument(ARG_FAMILY) { type = NavType.StringType }, navArgument(ARG_PATIENT) { type = NavType.StringType }),
        ) { entry ->
            val familyId = entry.arguments?.getString(ARG_FAMILY).orEmpty()
            val patientId = entry.arguments?.getString(ARG_PATIENT).orEmpty()
            IndicatorsScreen(
                container = container,
                session = session,
                familyId = familyId,
                patientId = patientId,
                onBack = { navController.popBackStack() },
                onOpenGroup = { name, unit -> navController.navigate(Routes.indicatorGroup(familyId, patientId, name, unit)) },
            )
        }
        composable(
            Routes.INDICATOR_GROUP,
            arguments = listOf(
                navArgument(ARG_FAMILY) { type = NavType.StringType },
                navArgument(ARG_PATIENT) { type = NavType.StringType },
                navArgument(ARG_NAME) { type = NavType.StringType },
                navArgument(ARG_UNIT) { type = NavType.StringType; nullable = true; defaultValue = null },
            ),
        ) { entry ->
            val familyId = entry.arguments?.getString(ARG_FAMILY).orEmpty()
            val patientId = entry.arguments?.getString(ARG_PATIENT).orEmpty()
            val name = entry.arguments?.getString(ARG_NAME).orEmpty()
            val unit = entry.arguments?.getString(ARG_UNIT)
            IndicatorGroupScreen(
                container = container,
                session = session,
                familyId = familyId,
                patientId = patientId,
                name = name,
                unit = unit,
                onBack = { navController.popBackStack() },
                onOpenDocument = { documentId -> navController.navigate(Routes.review(familyId, documentId)) },
                onOpenOriginal = { documentId, sourceFileId, page -> navController.navigate(Routes.original(familyId, documentId, sourceFileId, page)) },
            )
        }
        composable(
            Routes.ORIGINAL,
            arguments = listOf(
                navArgument(ARG_FAMILY) { type = NavType.StringType },
                navArgument(ARG_DOCUMENT) { type = NavType.StringType },
                navArgument(ARG_SOURCE_FILE) { type = NavType.StringType },
                navArgument(ARG_PAGE) { type = NavType.IntType },
            ),
        ) { entry ->
            val familyId = entry.arguments?.getString(ARG_FAMILY).orEmpty()
            val documentId = entry.arguments?.getString(ARG_DOCUMENT).orEmpty()
            val sourceFileId = entry.arguments?.getString(ARG_SOURCE_FILE).orEmpty()
            val page = entry.arguments?.getInt(ARG_PAGE) ?: 1
            OriginalScreen(
                container = container,
                session = session,
                familyId = familyId,
                documentId = documentId,
                sourceFileId = sourceFileId,
                page = page,
                onBack = { navController.popBackStack() },
                onOpenDocument = { navController.navigate(Routes.review(familyId, documentId)) },
            )
        }
        composable(Routes.PATIENT_NEW, arguments = listOf(navArgument(ARG_FAMILY) { type = NavType.StringType })) { entry ->
            val familyId = entry.arguments?.getString(ARG_FAMILY).orEmpty()
            PatientNewScreen(
                container = container,
                session = session,
                familyId = familyId,
                onBack = { navController.popBackStack() },
                onCreated = { patientId ->
                    // 让来源家庭页在返回后重新加载列表，再回到该页。
                    navController.getBackStackEntry(Routes.FAMILY).savedStateHandle[ARG_NEEDS_REFRESH] = true
                    navController.navigate(Routes.patient(familyId, patientId)) {
                        popUpTo(Routes.FAMILY)
                    }
                },
            )
        }
        composable(
            Routes.PATIENT,
            arguments = listOf(navArgument(ARG_FAMILY) { type = NavType.StringType }, navArgument(ARG_PATIENT) { type = NavType.StringType }),
        ) { entry ->
            val familyId = entry.arguments?.getString(ARG_FAMILY).orEmpty()
            val patientId = entry.arguments?.getString(ARG_PATIENT).orEmpty()
            val needsRefresh = remember(entry) { entry.savedStateHandle.getStateFlow(ARG_NEEDS_REFRESH, false) }
            PatientScreen(
                container = container,
                session = session,
                familyId = familyId,
                patientId = patientId,
                onBack = { navController.popBackStack() },
                onOpenDocument = { documentId -> navController.navigate(Routes.review(familyId, documentId)) },
                needsRefresh = needsRefresh,
                onConsumedRefresh = { entry.savedStateHandle[ARG_NEEDS_REFRESH] = false },
                onSearch = { navController.navigate(Routes.searchPatient(familyId, patientId)) },
                onIndicators = { navController.navigate(Routes.indicators(familyId, patientId)) },
            )
        }
    }
}
