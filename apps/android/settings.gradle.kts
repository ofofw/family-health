pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}
rootProject.name = "family-health-android"
// 应用代码在 apps/android；测试模块在仓库 tests/android（经 ../.. 引入），同属一次 Gradle 同步。
include(":core-api", ":app")
include(":test-api")
include(":test-device")
project(":test-api").projectDir = file("../../tests/android/api")
project(":test-device").projectDir = file("../../tests/android/device")
