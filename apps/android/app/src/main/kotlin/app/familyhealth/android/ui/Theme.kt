package app.familyhealth.android.ui

import android.provider.Settings
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext

// 设计令牌（specs/design-tokens）：雾紫与珍珠白。全部为浅色方案；深色方案未设计，暂不跟随系统深色。
private val MistPurple = Color(0xFF735099)
private val MistPurpleLight = Color(0xFFEEE6F7)
private val CardWhite = Color(0xFFFEFCFF)
private val GroupGrey = Color(0xFFF2EFF6)
private val Ink = Color(0xFF302B3A)
private val MutedInk = Color(0xFF706779)
private val Outline = Color(0xFF9A90A6)
private val ErrorRed = Color(0xFFB3261E)

private val FamilyHealthColors = lightColorScheme(
    primary = MistPurple,
    onPrimary = Color.White,
    primaryContainer = MistPurpleLight,
    onPrimaryContainer = MistPurple,
    secondary = MistPurple,
    onSecondary = Color.White,
    secondaryContainer = MistPurpleLight,
    onSecondaryContainer = MistPurple,
    background = GroupGrey,
    onBackground = Ink,
    surface = CardWhite,
    onSurface = Ink,
    surfaceVariant = GroupGrey,
    onSurfaceVariant = MutedInk,
    outline = Outline,
    error = ErrorRed,
    onError = Color.White,
    surfaceContainer = CardWhite,
    surfaceContainerLow = CardWhite,
    surfaceContainerLowest = Color.White,
    surfaceContainerHigh = GroupGrey,
    surfaceContainerHighest = MistPurpleLight,
)

@Composable
fun FamilyHealthTheme(content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = FamilyHealthColors, content = content)
}

/** 用户在系统设置里关闭动画（动画时长缩放为 0）时，页面切换不做过渡。 */
@Composable
fun rememberAnimationsDisabled(): Boolean {
    val context = LocalContext.current
    return remember {
        Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f
    }
}
