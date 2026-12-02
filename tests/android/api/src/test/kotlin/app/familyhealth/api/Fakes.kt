package app.familyhealth.api

import app.familyhealth.core.FamilyApi
import app.familyhealth.core.FamilyCreateRequest
import app.familyhealth.core.FamilyCreated
import app.familyhealth.core.Patient
import app.familyhealth.core.PatientCreateRequest
import app.familyhealth.core.PatientPage
import kotlinx.coroutines.CompletableDeferred
import java.util.UUID

fun patient(familyId: String, id: String = UUID.randomUUID().toString(), displayName: String = "小宝", birthDate: String? = null) =
    Patient(id = id, familyId = familyId, displayName = displayName, birthDate = birthDate, version = 1, createdAt = "2026-12-02T01:00:00Z")

/** 可编排的假 API：每次调用按顺序取一个预置结果（CompletableDeferred），测试据此控制响应先后。 */
class ScriptedApi : FamilyApi {
    val listCalls = mutableListOf<Triple<String, String?, Int>>()
    private val listResults = ArrayDeque<CompletableDeferred<PatientPage>>()
    val createCalls = mutableListOf<Triple<String, PatientCreateRequest, String>>()
    private val createResults = ArrayDeque<CompletableDeferred<Patient>>()
    var getPatientResult: CompletableDeferred<Patient>? = null

    fun willReturnList(): CompletableDeferred<PatientPage> = CompletableDeferred<PatientPage>().also { listResults.addLast(it) }
    fun willReturnCreate(): CompletableDeferred<Patient> = CompletableDeferred<Patient>().also { createResults.addLast(it) }

    override suspend fun listPatients(familyId: String, cursor: String?, pageSize: Int): PatientPage {
        listCalls += Triple(familyId, cursor, pageSize)
        return listResults.removeFirst().await()
    }

    override suspend fun createPatient(familyId: String, request: PatientCreateRequest, idempotencyKey: String): Patient {
        createCalls += Triple(familyId, request, idempotencyKey)
        return createResults.removeFirst().await()
    }

    override suspend fun getPatient(familyId: String, patientId: String): Patient = getPatientResult!!.await()

    override suspend fun createFamily(request: FamilyCreateRequest, idempotencyKey: String): FamilyCreated = error("本测试不使用")
}
