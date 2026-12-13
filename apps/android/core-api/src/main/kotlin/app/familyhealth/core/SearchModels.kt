package app.familyhealth.core

import kotlinx.serialization.Serializable

/*
 * SLC-006 查档搜索、指标分组与关注的契约模型（specs/contracts/openapi.json）。
 * 字段与契约一一对应，不增删改；可空属性缺失时按 null 解码（ClientJson 的 explicitNulls=false）。
 */

/** 关键词命中（契约 SearchMatch）：只有正文命中（page_text）给出 sourceFileId 与 page，其余字段命中二者为 null。 */
@Serializable
data class SearchMatch(
    val field: String,
    val snippet: String,
    val start: Int,
    val sourceFileId: String? = null,
    val page: Int? = null,
) {
    /**
     * 命中词在片段内的位置按码点计（契约），转成 String 下标区间供界面加粗；[keyword] 是实际发出的关键词（已去首尾空白）。
     * 片段里该位置不是这个词（服务端与客户端的大小写/码点口径不一致）时视为无高亮，不乱标。
     */
    fun highlightRange(keyword: String): IntRange? {
        val snippetLength = snippet.codePointCount(0, snippet.length)
        val keywordLength = keyword.codePointCount(0, keyword.length)
        if (start < 0 || keywordLength == 0 || start + keywordLength > snippetLength) return null
        val from = snippet.offsetByCodePoints(0, start)
        val to = snippet.offsetByCodePoints(from, keywordLength)
        return if (snippet.substring(from, to).equals(keyword, ignoreCase = true)) from until to else null
    }
}

/** 分组内最近一次日精度已确认结果（契约 IndicatorLatest）；没有日精度结果时分组上为 null，不由月/年精度顶替。 */
@Serializable
data class IndicatorLatest(val value: String, val observedOn: PartialDate, val document: DocumentLink)

/** 指标分组概览（契约 IndicatorGroup）：同一患者、项目名与单位都相同的已确认观察值归为一组。 */
@Serializable
data class IndicatorGroup(
    val name: String,
    val unit: String?,
    val resultCount: Int,
    val latest: IndicatorLatest? = null,
    val followedByCaller: Boolean = false,
    val followId: String? = null,
)

@Serializable
data class IndicatorPage(val items: List<IndicatorGroup>, val nextCursor: String? = null)

/** 结果所在的原件与页码（契约 ResultSource）：只在能唯一定位时给出，否则为 null，由客户端打开原件列表。 */
@Serializable
data class ResultSource(val sourceFileId: String, val page: Int)

/**
 * 一条已确认结果（契约 IndicatorResult）。plottable=true 当且仅当 observedOn 为日精度且 value 是完整的十进制数值字符串；
 * 客户端只把 plottable 的结果画成散点，其余按原文列出，不连线、不平均、不推算变化幅度。
 */
@Serializable
data class IndicatorResult(
    val observationId: String,
    val document: DocumentLink,
    val value: String,
    val numericValue: String? = null,
    val observedOn: PartialDate? = null,
    val plottable: Boolean,
    val referenceRange: String? = null,
    val flag: String? = null,
    val source: ResultSource? = null,
)

/** 一个指标分组的全部当前计入的已确认结果（契约 IndicatorResults）；truncated=true 表示超过 1000 条只给了最近的 1000 条。 */
@Serializable
data class IndicatorResults(
    val name: String,
    val unit: String?,
    val followedByCaller: Boolean = false,
    val followId: String? = null,
    val results: List<IndicatorResult>,
    val truncated: Boolean = false,
)

/** 当前账号对某患者一个指标分组的关注项（契约 Follow）：只保存选择，不复制读数（DEC-026）。 */
@Serializable
data class Follow(
    val id: String,
    val familyId: String,
    val patientId: String,
    val name: String,
    val unit: String?,
    val createdAt: String,
    val latest: IndicatorLatest? = null,
)

@Serializable
data class FollowList(val items: List<Follow> = emptyList())

/** 下载到的原件字节（契约 getOriginalContent）：mediaType 为原件媒体类型，etag 为带引号的 sha256。 */
class OriginalContent(val bytes: ByteArray, val mediaType: String, val etag: String) {
    companion object {
        val MEDIA_TYPES = setOf("image/jpeg", "image/png", "image/webp", "application/pdf")
    }
}
