// SLC-001 客户端测试（纯 JVM，可在服务器直接运行）：
//  - test            ：MockWebServer 与内存假 API 的单元测试（请求形态、错误映射、列表/创建状态机、输入校验）
//  - integrationTest ：对接真实 services/api；由仓库根的 tests/android/run-integration.mjs 启动服务并注入地址与夹具
plugins {
    alias(libs.plugins.kotlin.jvm)
}

java {
    toolchain { languageVersion.set(JavaLanguageVersion.of(17)) }
}

kotlin {
    jvmToolchain(17)
}

dependencies {
    implementation(project(":core-api"))
    implementation(libs.okhttp)
    implementation(libs.kotlinx.serialization.json)
    testImplementation(libs.junit)
    testImplementation(libs.kotlinx.coroutines.test)
    testImplementation(libs.okhttp.mockwebserver)
}

val integrationTest by tasks.registering(Test::class) {
    group = "verification"
    description = "对接真实 services/api 的集成测试（需 FH_API_URL / FH_FIXTURES，由 tests/android/run-integration.mjs 提供）"
    testClassesDirs = sourceSets["test"].output.classesDirs
    classpath = sourceSets["test"].runtimeClasspath
    include("**/*IntegrationTest.class")
    outputs.upToDateWhen { false }
    outputs.doNotCacheIf("结果依赖运行器注入的地址与夹具") { true }
    doFirst {
        if (System.getenv("FH_API_URL").isNullOrBlank() || System.getenv("FH_FIXTURES").isNullOrBlank()) {
            throw GradleException("集成测试需要 FH_API_URL 与 FH_FIXTURES；请在仓库根执行 node tests/android/run-integration.mjs")
        }
    }
}

tasks.withType<Test>().configureEach {
    testLogging {
        events("passed", "failed", "skipped")
        showStandardStreams = true
        exceptionFormat = org.gradle.api.tasks.testing.logging.TestExceptionFormat.FULL
    }
    systemProperty("fh.api.url", System.getenv("FH_API_URL") ?: "")
    systemProperty("fh.fixtures", System.getenv("FH_FIXTURES") ?: "")
}

tasks.named<Test>("test") {
    exclude("**/*IntegrationTest.class")
}
