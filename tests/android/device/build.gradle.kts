// 设备测试（真机 / JVM 排练）：对调试包 app.familyhealth.android.debug 做 Compose 界面测试（Slice001DeviceTest、Slice002DeviceTest）。
// 需要真机 + 可达的服务地址（adb reverse tcp:3000 tcp:3000）；夹具由 tests/android/run-device.mjs 经仪器参数注入。
// 依赖 :core-api 只为准备与核对数据（经接口归档、识别、读取资料），界面上的点击一律走语义动作。
plugins {
    alias(libs.plugins.android.test)
    alias(libs.plugins.kotlin.android)
}

android {
    namespace = "app.familyhealth.devicetest"
    compileSdk = 36

    defaultConfig {
        minSdk = 29
        targetSdk = 36
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    targetProjectPath = ":app"
}

kotlin { compilerOptions { jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17) } }

dependencies {
    implementation(libs.androidx.test.ext.junit)
    implementation(libs.androidx.test.runner)
    implementation(libs.androidx.test.rules)
    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.compose.ui.test.junit4)
    implementation(project(":core-api"))
}
