package app.familyhealth.core

import kotlinx.serialization.Serializable

/*
 * SLC-002 核对相关的契约模型（specs/contracts/openapi.json）：Document、Observation、RecognitionTask 等。
 * 字段与契约一一对应，不增删改；可空属性缺失时按 null 解码（ClientJson 的 explicitNulls=false）。
 */

/** 只带日/月/年精度的日期（DEC-014）；未知日期由可空值表达，不伪造时间点。 */
@Serializable
data class PartialDate(val precision: String, val value: String)

/** 识别候选：值、置信度（0–1）、所在页码。 */
@Serializable
data class Candidate<V>(val value: V, val confidence: Double, val page: Int)

/** 四个可人工字段共有的状态与审计信息。status：pending（可有候选）/ confirmed（value 非空）/ dismissed（候选已驳回且无人工值）。 */
@Serializable
data class PatientField(
    val status: String,
    val value: String? = null,
    val candidate: Candidate<String>? = null,
    val confirmedBy: String? = null,
    val confirmedAt: String? = null,
)

@Serializable
data class DateField(
    val status: String,
    val value: PartialDate? = null,
    val candidate: Candidate<PartialDate>? = null,
    val confirmedBy: String? = null,
    val confirmedAt: String? = null,
)

@Serializable
data class TypeField(
    val status: String,
    val value: String? = null,
    val candidate: Candidate<String>? = null,
    val confirmedBy: String? = null,
    val confirmedAt: String? = null,
)

@Serializable
data class InstitutionField(
    val status: String,
    val value: String? = null,
    val candidate: Candidate<String>? = null,
    val confirmedBy: String? = null,
    val confirmedAt: String? = null,
)

@Serializable
data class DocumentFields(
    val patient: PatientField,
    val date: DateField,
    val documentType: TypeField,
    val institution: InstitutionField,
)

/** 不可变原件的引用；首版总是整份（pageFrom=1，pageTo=pageCount）。 */
@Serializable
data class SourceFileRef(
    val sourceFileId: String,
    val fileName: String,
    val mediaType: String,
    val size: Long,
    val sha256: String,
    val pageCount: Int,
    val pageFrom: Int,
    val pageTo: Int,
)

@Serializable
data class RecognitionTask(
    val id: String,
    val documentId: String,
    val documentVersion: Int,
    val status: String,
    val failureReason: String? = null,
    val requestedBy: String,
    val requestedAt: String,
    val startedAt: String? = null,
    val completedAt: String? = null,
)

@Serializable
data class Recognition(val status: String, val task: RecognitionTask? = null)

@Serializable
data class DocumentLink(val documentId: String, val title: String)

@Serializable
data class DuplicateLink(
    val primaryDocumentId: String,
    val duplicateDocumentId: String,
    val confirmedBy: String,
    val confirmedAt: String,
    val primaryVersion: Int,
    val duplicateVersion: Int,
)

/**
 * 观察值（指标数值）。status：pending=识别候选待核对；confirmed=人工确认（进入趋势与摘要）；dismissed=已驳回（不再出现在任何结果集）。
 * 客户端只能把 confirmed 当作事实，pending 必须以“待核对”示人。
 */
@Serializable
data class Observation(
    val id: String,
    val documentId: String,
    val familyId: String,
    val name: String,
    val value: String,
    val unit: String? = null,
    val referenceRange: String? = null,
    val flag: String? = null,
    val observedOn: PartialDate? = null,
    val page: Int,
    val status: String,
    val confidence: Double? = null,
    val confirmedBy: String? = null,
    val confirmedAt: String? = null,
    val version: Int,
)

/** 资料详情（getDocument / updateDocument 响应）。 */
@Serializable
data class ReviewDocument(
    val id: String,
    val familyId: String,
    val patientId: String? = null,
    val date: PartialDate? = null,
    val documentType: String? = null,
    val title: String,
    val status: String,
    val needsReview: Boolean,
    val recognitionStatus: String,
    val duplicateOf: DocumentLink? = null,
    val duplicates: List<DocumentLink> = emptyList(),
    val version: Int,
    val createdAt: String,
    val deletedAt: String? = null,
    val purgeAt: String? = null,
    val fields: DocumentFields,
    val originals: List<SourceFileRef>,
    val observations: List<Observation>,
    val recognition: Recognition,
    val duplicateLink: DuplicateLink? = null,
)

@Serializable
data class ObservationList(val items: List<Observation>)

/** 七类固定资料类型（DEC-016）；顺序即选择列表的顺序。 */
object DocumentTypes {
    val ORDER = listOf("lab_report", "imaging_report", "health_check_report", "outpatient_record", "discharge_summary", "prescription", "other")
}
