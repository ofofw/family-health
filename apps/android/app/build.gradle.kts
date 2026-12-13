plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
}

android {
    namespace = "app.familyhealth.android"
    compileSdk = 36

    defaultConfig {
        applicationId = "app.familyhealth.android"
        minSdk = 29
        targetSdk = 36
        versionCode = 1
        versionName = "0.1.0"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    buildTypes {
        debug {
            // 调试包独立包名，可与正式包并存；只允许 127.0.0.1 明文流量（adb reverse / 本机调试服务）。
            applicationIdSuffix = ".debug"
            buildConfigField("String", "DEFAULT_BASE_URL", "\"http://127.0.0.1:3000\"")
        }
        release {
            // 正式包不设默认地址（部署形态 DEC-003 未决），且不允许明文流量。
            buildConfigField("String", "DEFAULT_BASE_URL", "\"\"")
            isMinifyEnabled = false
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    buildFeatures {
        compose = true
        buildConfig = true
    }
    testOptions {
        unitTests {
            // Robolectric 排练要读真实资源（strings.xml 等）
            isIncludeAndroidResources = true
        }
    }
}

// 界面用例只有一份：tests/android/device/src/main 既是真机测试包的源码，也在 JVM（Robolectric）上原样编译执行。
// JVM 排练只用于上真机前自查用例与界面逻辑，不是设备证据；参数经 -PfhArgs=<JSON> 注入（见 tests/android/run-device.mjs --rehearse）。
// 直接取 :test-device 模块的主源码目录（相对路径按 Gradle 惯例从根项目 apps/android 解析，手写相对路径容易指错）
kotlin.sourceSets.getByName("test") { kotlin.srcDir(project(":test-device").projectDir.resolve("src/main/kotlin")) }

kotlin { compilerOptions { jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17) } }

dependencies {
    implementation(project(":core-api"))
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.lifecycle.runtime.ktx)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.lifecycle.viewmodel.ktx)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.navigation.compose)
    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.ui.graphics)
    implementation(libs.androidx.compose.ui.tooling.preview)
    implementation(libs.androidx.compose.material3)
    debugImplementation(libs.androidx.compose.ui.tooling)
    testImplementation(platform(libs.androidx.compose.bom))
    testImplementation(libs.androidx.compose.ui.test.junit4)
    testImplementation(libs.androidx.test.ext.junit)
    testImplementation(libs.robolectric)
    // 界面层 ViewModel 的单元测试（纯 JVM）：可切换的主线程调度器 + 假服务端
    testImplementation(libs.kotlinx.coroutines.test)
    testImplementation(libs.okhttp.mockwebserver)
}

val rehearsalArgs = providers.gradleProperty("fhArgs")
tasks.withType<Test>().configureEach {
    maxHeapSize = "1400m"
    // 用例夹具用中文文件名；fork 出的测试 JVM 在没有 LANG 的服务器上 sun.jnu.encoding 会退化为 ASCII（文件名变成 ???），这里与真机的 UTF-8 环境对齐
    environment("LANG", "C.UTF-8")
    environment("LC_ALL", "C.UTF-8")
    jvmArgs("-Dfile.encoding=UTF-8", "-Dsun.jnu.encoding=UTF-8")
    // 排练结果依赖运行器注入的地址与夹具：一律不进构建缓存、不做 up-to-date 判断，避免拿旧结果充数
    outputs.upToDateWhen { false }
    outputs.doNotCacheIf("结果依赖运行器注入的地址与夹具") { true }
    testLogging {
        events("passed", "failed", "skipped")
        showStandardStreams = true
        // 协程里的断言不带行号：排练日志里给完整栈，才找得到是用例的哪一行
        exceptionFormat = org.gradle.api.tasks.testing.logging.TestExceptionFormat.FULL
    }
    rehearsalArgs.orNull?.let { systemProperty("fh.args", it) }
    // Robolectric 运行时下载 android-all 的仓库地址属环境级配置（镜像不进仓库），由运行器经 -ProbolectricRepoUrl 传入
    providers.gradleProperty("robolectricRepoUrl").orNull?.let { systemProperty("robolectric.dependency.repo.url", it) }
}
