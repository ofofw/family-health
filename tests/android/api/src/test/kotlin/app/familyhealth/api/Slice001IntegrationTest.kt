package app.familyhealth.api

import app.familyhealth.core.ApiError
import app.familyhealth.core.FamilyCreateRequest
import app.familyhealth.core.HttpFamilyApi
import app.familyhealth.core.IdempotencyKeys
import app.familyhealth.core.PatientCreateRequest
import app.familyhealth.core.Session
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.OkHttpClient
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Test
import java.util.UUID

/**
 * 对接真实 services/api（Fastify + PostgreSQL，身份为夹具 `ok.<name>`，不代表真实登录 DEC-005）。
 * 夹具由 tests/android/run-integration.mjs 通过系统属性 fh.api.url / fh.fixtures 注入。
 *
 * 家庭：A（and-admin 管理员、and-member 普通成员、and-both）；P（25 名种子患者，and-admin、and-member）；
 * B（and-outsider 管理员、and-both，1 名患者）；C（仅 and-outsider，1 名患者）；E（空家庭，and-empty）。
 */
class Slice001IntegrationTest {
    companion object {
        private val apiUrl: String = System.getProperty("fh.api.url")
        private val fixtures = Json.parseToJsonElement(System.getProperty("fh.fixtures") ?: "{}").jsonObject
        private fun fixture(section: String, name: String): String = fixtures[section]?.jsonObject?.get(name)?.jsonPrimitive?.content
            ?: error("夹具缺少 $section.$name")
        private val familyA = fixture("families", "A")
        private val familyP = fixture("families", "P")
        private val familyB = fixture("families", "B")
        private val familyC = fixture("families", "C")
        private val familyE = fixture("families", "E")
        private val patientInB = fixture("patients", "inB")
        private val patientInC = fixture("patients", "inC")
        private const val PAGED_FAMILY_SIZE = 25
    }

    @Before
    fun requireFixture() {
        assumeTrue("未注入真实服务地址：本类只能由 tests/android/run-integration.mjs 运行", !apiUrl.isNullOrBlank())
    }

    private fun api(token: String) = HttpFamilyApi(OkHttpClient(), Session(Session.parseBaseUrl(apiUrl!!)!!, token))
    private fun apiAs(name: String) = api(fixture("tokens", name))
    private val admin get() = apiAs("and-admin")
    private val member get() = apiAs("and-member")
    private val both get() = apiAs("and-both")
    private val outsider get() = apiAs("and-outsider")

    private suspend fun <T> capture(block: suspend () -> T): Throwable? = try {
        block()
        null
    } catch (e: Throwable) {
        e
    }

    private suspend fun expect(block: suspend () -> Unit): ApiError {
        val error = capture(block) ?: fail("应返回错误")
        assertTrue("应为 ApiError，实际 $error", error is ApiError)
        return error as ApiError
    }

    // ---------- 创建家庭与幂等 ----------

    @Test
    fun createFamily_returns_admin_membership_and_replays_same_id_for_same_key_and_payload() = runBlocking {
        val key = IdempotencyKeys.new("createFamily")
        val first = admin.createFamily(FamilyCreateRequest("客户端集成测试家庭"), key)
        assertEquals("客户端集成测试家庭", first.family.displayName)
        assertEquals(first.family.id, first.currentMembership.familyId)
        assertEquals("admin", first.currentMembership.role)
        assertEquals("active", first.currentMembership.status)

        val replay = admin.createFamily(FamilyCreateRequest("客户端集成测试家庭"), key)
        assertEquals("同键同载荷重放必须得到同一家庭", first.family.id, replay.family.id)

        val conflict = expect { admin.createFamily(FamilyCreateRequest("不同的名称"), key) }
        assertTrue("同键不同载荷 → 409 冲突，实际 $conflict", conflict is ApiError.IdempotencyConflict)
    }

    // ---------- 401 ----------

    @Test
    fun unauthenticated_is_reported_for_revoked_or_garbage_tokens_on_every_operation() = runBlocking {
        val tokens = listOf(fixture("tokens", "and-revoked"), "not-a-valid-token", "")
        val randomFamily = UUID.randomUUID().toString()
        val randomPatient = UUID.randomUUID().toString()
        for (token in tokens) {
            val api = api(token)
            val errors = listOf(
                expect { api.createFamily(FamilyCreateRequest("x"), IdempotencyKeys.new("createFamily")) },
                expect { api.listPatients(familyA) },
                expect { api.getPatient(familyA, randomPatient) },
                expect { api.createPatient(familyA, PatientCreateRequest("x", null), IdempotencyKeys.new("createPatient")) },
            )
            errors.forEach { assertTrue("token=$token → 401，实际 $it", it is ApiError.Unauthenticated) }
            errors.forEach { assertNotNull("服务端应给出 requestId", it.requestId) }
        }
    }

    // ---------- AC-003 ----------

    @Test
    fun ac003_member_creates_patient_with_display_name_only_and_reads_identical_record() = runBlocking {
        val created = member.createPatient(familyA, PatientCreateRequest("爷爷"), IdempotencyKeys.new("createPatient"))
        assertEquals(familyA, created.familyId)
        assertEquals("爷爷", created.displayName)
        assertNull("未填写的出生日期必须保持为空", created.birthDate)
        assertEquals(1, created.version)

        val read = member.getPatient(familyA, created.id)
        assertEquals(created, read)
        assertTrue(created.id.isNotBlank())
    }

    @Test
    fun ac003_optional_birth_date_round_trips_unchanged() = runBlocking {
        val created = member.createPatient(familyA, PatientCreateRequest("小宝", "2018-07-16"), IdempotencyKeys.new("createPatient"))
        assertEquals("2018-07-16", created.birthDate)
        assertEquals("2018-07-16", member.getPatient(familyA, created.id).birthDate)
    }

    @Test
    fun ac003_same_display_name_never_merges_into_one_record() = runBlocking {
        val first = member.createPatient(familyA, PatientCreateRequest("小宝"), IdempotencyKeys.new("createPatient"))
        val second = member.createPatient(familyA, PatientCreateRequest("小宝"), IdempotencyKeys.new("createPatient"))
        assertNotEquals("同名成员必须是两条记录", first.id, second.id)
        val ids = listAll(member, familyA).map { it.id }
        assertTrue(ids.contains(first.id))
        assertTrue(ids.contains(second.id))
    }

    // ---------- AC-004 ----------

    @Test
    fun ac004_list_pages_through_the_family_with_the_same_page_size_and_no_duplicates() = runBlocking {
        val first = member.listPatients(familyP, null, 20)
        assertEquals(20, first.items.size)
        assertNotNull("还有更多时应返回游标", first.nextCursor)

        val second = member.listPatients(familyP, first.nextCursor, 20)
        assertEquals(PAGED_FAMILY_SIZE - 20, second.items.size)
        assertNull("最后一页不再有游标", second.nextCursor)

        val all = first.items + second.items
        assertEquals(PAGED_FAMILY_SIZE, all.size)
        assertEquals("全部条目属于路径家庭", PAGED_FAMILY_SIZE, all.count { it.familyId == familyP })
        assertEquals("跨页无重复", PAGED_FAMILY_SIZE, all.map { it.id }.toSet().size)
        assertNull("最后一页游标为 null 而非空串", second.nextCursor)
    }

    @Test
    fun ac004_other_families_patients_never_appear_in_this_familys_list() = runBlocking {
        val all = listAll(member, familyP).map { it.id }
        assertFalse(all.contains(patientInB))
        assertFalse(all.contains(patientInC))
        val familyBIds = listAll(outsider, familyB).map { it.id }
        assertEquals(listOf(patientInB), familyBIds)
    }

    @Test
    fun ac004_empty_family_yields_empty_items_and_null_cursor() = runBlocking {
        val page = apiAs("and-empty").listPatients(familyE)
        assertTrue(page.items.isEmpty())
        assertNull(page.nextCursor)
    }

    @Test
    fun ac004_invalid_cursor_is_a_validation_error_not_an_empty_list() = runBlocking {
        val error = expect { member.listPatients(familyP, "not-a-cursor") }
        assertTrue("实际 $error", error is ApiError.Invalid)
        val tooLarge = expect { member.listPatients(familyP, null, 101) }
        assertTrue(tooLarge is ApiError.Invalid)
    }

    // ---------- AC-005 ----------

    @Test
    fun ac005_non_member_gets_not_found_for_list_detail_and_create() = runBlocking {
        // and-member 不是 B、C 的成员
        val errors = listOf(
            expect { member.listPatients(familyB) },
            expect { member.getPatient(familyB, patientInB) },
            expect { member.createPatient(familyB, PatientCreateRequest("闯入者"), IdempotencyKeys.new("createPatient")) },
            expect { member.listPatients(familyC) },
            expect { member.getPatient(familyC, patientInC) },
        )
        errors.forEach { assertTrue("实际 $it", it is ApiError.NotFound) }
        errors.forEach { assertNotNull("404 也带 requestId", it.requestId) }
        // 客户端可见的写入结果：B 的管理员看到的档案数没有变化
        assertEquals(listOf(patientInB), listAll(outsider, familyB).map { it.id })
        assertEquals(listOf(patientInC), listAll(outsider, familyC).map { it.id })
    }

    @Test
    fun ac005_member_of_two_families_cannot_cross_read_a_patient_from_the_family_it_belongs_to_elsewhere() = runBlocking {
        // and-both 是 A 与 B 的成员；患者 inB 属于 B。以 A 为路径读它必须 404，以 B 为路径才能读到。
        val crossed = expect { both.getPatient(familyA, patientInB) }
        assertTrue(crossed is ApiError.NotFound)
        assertEquals(patientInB, both.getPatient(familyB, patientInB).id)
        // 反过来：以 B 为路径读取 A 的患者
        val inA = member.createPatient(familyA, PatientCreateRequest("甲家患者"), IdempotencyKeys.new("createPatient"))
        assertTrue(expect { both.getPatient(familyB, inA.id) } is ApiError.NotFound)
        assertEquals(inA, both.getPatient(familyA, inA.id))
    }

    @Test
    fun ac005_missing_and_unauthorized_are_indistinguishable_to_the_client() = runBlocking {
        val missing = expect { member.getPatient(familyA, UUID.randomUUID().toString()) }
        val foreign = expect { member.getPatient(familyB, patientInB) }
        assertEquals("两者必须是同一种错误", missing::class, foreign::class)
        assertEquals(missing.message, foreign.message)
        assertTrue(missing is ApiError.NotFound && foreign is ApiError.NotFound)
        // 不存在的家庭同样如此
        assertTrue(expect { member.listPatients(UUID.randomUUID().toString()) } is ApiError.NotFound)
    }

    // ---------- 字段校验透传 ----------

    @Test
    fun field_violations_are_surfaced_with_field_and_reason() = runBlocking {
        // 契约只规定 reason 枚举；“全空白”服务端按 pattern 判为 invalid（客户端镜像提示“请填写”），两者都只是字段路径 + 原因。
        val cases = listOf(
            Triple(PatientCreateRequest("", null), "displayName", setOf("required")),
            Triple(PatientCreateRequest("   ", null), "displayName", setOf("required", "invalid")),
            Triple(PatientCreateRequest("字".repeat(81), null), "displayName", setOf("too_long")),
            Triple(PatientCreateRequest("奶奶", "2999-01-01"), "birthDate", setOf("invalid")), // 服务端把“晚于今天”与“不是真实日期”同记为 invalid
            Triple(PatientCreateRequest("奶奶", "2020-02-30"), "birthDate", setOf("invalid")),
        )
        for ((request, field, reasons) in cases) {
            val error = expect { member.createPatient(familyA, request, IdempotencyKeys.new("createPatient")) }
            assertTrue("实际 $error", error is ApiError.Invalid)
            val violation = (error as ApiError.Invalid).violations.singleOrNull { it.field == field }
            assertNotNull("$request → 应含 $field 违例，实际 ${error.violations}", violation)
            assertTrue("$request → $field 原因应为 $reasons 之一，实际 $violation", violation!!.reason in reasons)
            assertFalse("违反项只含字段路径与原因，不得回显值", error.violations.toString().contains("奶奶"))
            assertEquals("字段违例带服务端 requestId", true, error.requestId != null)
        }
        // 恰好 80 个码点通过
        val ok = member.createPatient(familyA, PatientCreateRequest("字".repeat(80), null), IdempotencyKeys.new("createPatient"))
        assertEquals(80, ok.displayName.codePointCount(0, ok.displayName.length))
    }

    // ---------- 幂等并发 ----------

    @Test
    fun concurrent_requests_with_the_same_key_create_exactly_one_patient() = runBlocking {
        val key = IdempotencyKeys.new("createPatient")
        val request = PatientCreateRequest("并发测试", null)
        val outcomes = (1..2).map { async { attempt { admin.createPatient(familyA, request, key) } } }.awaitAll()
        val successes = outcomes.filterIsInstance<Ok>().map { it.value }
        val failures = outcomes.filterIsInstance<Err>().map { it.error }
        assertTrue("至少一个成功: $outcomes", successes.isNotEmpty())
        assertEquals("成功的响应是同一条记录", 1, successes.map { it.id }.toSet().size)
        failures.forEach { assertTrue("并发同键只能是处理中（409），实际 $it", it is ApiError.InProgress) }
        val hits = listAll(admin, familyA).filter { it.displayName == "并发测试" }
        assertEquals("不得重复建档", successes.map { it.id }.toSet(), hits.map { it.id }.toSet())
    }

    private sealed interface Attempt
    private data class Ok(val value: app.familyhealth.core.Patient) : Attempt
    private data class Err(val error: ApiError) : Attempt

    private suspend fun attempt(block: suspend () -> app.familyhealth.core.Patient): Attempt = try {
        Ok(block())
    } catch (e: ApiError) {
        Err(e)
    }

    private suspend fun listAll(api: HttpFamilyApi, familyId: String): List<app.familyhealth.core.Patient> {
        val all = mutableListOf<app.familyhealth.core.Patient>()
        var cursor: String? = null
        do {
            val page = api.listPatients(familyId, cursor, 20)
            all += page.items
            cursor = page.nextCursor
        } while (cursor != null)
        return all
    }
}
