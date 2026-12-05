package app.familyhealth.android

import android.app.Application
import app.familyhealth.core.FamilyApi
import app.familyhealth.core.HttpFamilyApi
import app.familyhealth.core.Session
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import okhttp3.OkHttpClient
import java.util.concurrent.TimeUnit

class FamilyHealthApplication : Application() {
    lateinit var container: AppContainer
        private set

    override fun onCreate() {
        super.onCreate()
        cacheDir.listFiles { file -> file.name.startsWith("intake-") && file.extension == "tmp" }?.forEach { it.delete() }
        container = AppContainer(BuildConfig.DEFAULT_BASE_URL)
    }
}

/**
 * 进程级依赖。会话（服务地址 + 凭证）只在内存：不落盘、不备份、不进日志；
 * 进程结束后由用户重新输入（真实登录方式待 DEC-005）。
 */
class AppContainer(val defaultBaseUrl: String) {
    /** 本次进程内最近一次连接时输入的服务地址原文：凭证失效回到连接页时不必重填（地址不是秘密，凭证不保留）。 */
    var lastBaseUrl: String? = null
        internal set
    val okHttpClient: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(20, TimeUnit.SECONDS)
        .writeTimeout(20, TimeUnit.SECONDS)
        .build()

    private val _session = MutableStateFlow<Session?>(null)
    val session: StateFlow<Session?> = _session.asStateFlow()

    fun connect(session: Session) {
        _session.value = session
    }

    fun disconnect() {
        _session.value = null
    }

    fun api(session: Session): FamilyApi = HttpFamilyApi(okHttpClient, session)
}
