package app.familyhealth.api

import app.familyhealth.core.FamilyCreateRequest
import app.familyhealth.core.IdempotencyKeys
import app.familyhealth.core.InputValidation
import app.familyhealth.core.PatientCreateRequest
import app.familyhealth.core.Session
import app.familyhealth.core.Violation
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate

/** 客户端输入校验是契约的镜像：只检查，不修改用户输入。 */
class InputValidationTest {

    @Test
    fun displayName_blank_is_required_not_silently_trimmed() {
        assertEquals(Violation("displayName", "required"), InputValidation.displayName(""))
        assertEquals(Violation("displayName", "required"), InputValidation.displayName("   \t\n"))
        assertNull(InputValidation.displayName(" 小宝 "))
        // 契约不裁剪：带空格的值原样通过，由服务端决定是否接受
        assertNull(InputValidation.displayName("小宝 "))
    }

    @Test
    fun displayName_counts_unicode_code_points() {
        val cjk = "字".repeat(InputValidation.DISPLAY_NAME_MAX)
        assertNull(InputValidation.displayName(cjk))
        assertEquals(Violation("displayName", "too_long"), InputValidation.displayName(cjk + "字"))
        // 代理对（如 emoji）按 1 个码点计，而不是 2 个 char
        val emoji = "😀".repeat(InputValidation.DISPLAY_NAME_MAX)
        assertNull(InputValidation.displayName(emoji))
        assertEquals(Violation("displayName", "too_long"), InputValidation.displayName(emoji + "😀"))
    }

    @Test
    fun birthDate_optional_but_real_calendar_date_not_in_future() {
        val today = LocalDate.of(2026, 12, 2)
        assertNull(InputValidation.birthDate(null, today))
        assertNull(InputValidation.birthDate("1955-03-08", today))
        assertNull(InputValidation.birthDate("2026-12-02", today))
        assertEquals(Violation("birthDate", "invalid"), InputValidation.birthDate("2020-02-30", today))
        assertEquals(Violation("birthDate", "invalid"), InputValidation.birthDate("2020/02/03", today))
        assertEquals(Violation("birthDate", "out_of_range"), InputValidation.birthDate("2026-12-03", today))
    }

    @Test
    fun patientCreate_collects_all_violations_in_field_order() {
        val violations = InputValidation.patientCreate(PatientCreateRequest("", "2999-01-01"))
        assertEquals(listOf(Violation("displayName", "required"), Violation("birthDate", "out_of_range")), violations)
        assertTrue(InputValidation.patientCreate(PatientCreateRequest("奶奶", null)).isEmpty())
        assertFalse(PatientCreateRequest("", null).isValid())
        assertTrue(FamilyCreateRequest("我的家庭").isValid())
    }

    @Test
    fun ids_must_look_like_uuids() {
        assertTrue(InputValidation.isUuid("3F2A9C1E-7B4D-4E8A-9C2B-5D6E7F8A9B0C"))
        assertFalse(InputValidation.isUuid("not-a-uuid"))
        assertNull(InputValidation.familyId("3f2a9c1e-7b4d-4e8a-9c2b-5d6e7f8a9b0c"))
        assertEquals(Violation("patientId", "invalid"), InputValidation.patientId("../etc/passwd"))
    }

    @Test
    fun idempotency_keys_follow_contract_pattern_and_are_unique_per_logical_create() {
        val a = IdempotencyKeys.new("createPatient")
        val b = IdempotencyKeys.new("createPatient")
        assertTrue(IdempotencyKeys.isValid(a))
        assertTrue(IdempotencyKeys.isValid(b))
        assertTrue(a != b)
        assertTrue(a.startsWith("createPatient:"))
        assertFalse(IdempotencyKeys.isValid("short"))
        assertFalse(IdempotencyKeys.isValid("x".repeat(129)))
        assertFalse(IdempotencyKeys.isValid("has space in it and is long enough"))
        assertFalse(IdempotencyKeys.isValid("有中文的键有中文的键有中文的键"))
    }

    @Test
    fun base_url_parsing_normalizes_path_and_rejects_unusable_forms() {
        assertEquals("http://127.0.0.1:3000/", Session.parseBaseUrl("http://127.0.0.1:3000")!!.toString())
        assertEquals("https://example.cn/api", Session.parseBaseUrl("  https://example.cn/api ")!!.toString())
        assertNull(Session.parseBaseUrl("ftp://example.cn"))
        assertNull(Session.parseBaseUrl("example.cn"))
        assertNull(Session.parseBaseUrl("https://user:pw@example.cn"))
        assertNull(Session.parseBaseUrl("https://example.cn/?x=1"))
        assertNull(Session.parseBaseUrl("https://example.cn/#frag"))
        assertNull(Session.parseBaseUrl(""))

        val session = Session(Session.parseBaseUrl("https://example.cn/api")!!, "tok")
        assertEquals("https://example.cn/api/", session.baseUrl.toString())
        assertEquals("https://example.cn/api/families", session.baseUrl.newBuilder().addPathSegments("families").build().toString())
    }

    @Test
    fun access_token_must_be_nonempty_b64token() {
        assertNull(Session.accessTokenViolation("ok.and-member"))
        assertNull(Session.accessTokenViolation("abc-._~+/="))
        assertNotNull(Session.accessTokenViolation(""))
        assertNotNull(Session.accessTokenViolation("has space"))
        assertNotNull(Session.accessTokenViolation("中文"))
    }
}
