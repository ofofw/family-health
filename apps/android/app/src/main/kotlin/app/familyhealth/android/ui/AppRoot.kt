package app.familyhealth.android.ui

import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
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
import app.familyhealth.android.ui.patient.PatientNewScreen
import app.familyhealth.android.ui.patient.PatientScreen
import app.familyhealth.core.Session

object Routes {
    const val HOME = "home"
    const val FAMILY = "family/{familyId}"
    const val PATIENT_NEW = "patients/new/{familyId}"
    const val PATIENT = "patients/{familyId}/{patientId}"

    fun family(familyId: String) = "family/$familyId"
    fun patientNew(familyId: String) = "patients/new/$familyId"
    fun patient(familyId: String, patientId: String) = "patients/$familyId/$patientId"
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
            )
        }
        composable("trash/{familyId}") { entry ->
            val family = entry.arguments?.getString(ARG_FAMILY).orEmpty()
            androidx.compose.foundation.layout.Column(androidx.compose.ui.Modifier.verticalScroll(rememberScrollState())) {
                androidx.compose.material3.TextButton(onClick = { navController.popBackStack() }) { androidx.compose.material3.Text("返回") }
                app.familyhealth.android.ui.patient.IntakePanel(app.familyhealth.core.DocumentApi(container.okHttpClient, session, family), null, family, container::disconnect)
            }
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
            PatientScreen(
                container = container,
                session = session,
                familyId = familyId,
                patientId = patientId,
                onBack = { navController.popBackStack() },
            )
        }
    }
}
