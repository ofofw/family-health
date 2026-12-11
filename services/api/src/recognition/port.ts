// 识别端口（DEC-012）：输入原件引用，输出字段候选与观察值候选。结构不随识别供应商变化；
// 首版实现是确定性替身（standin.ts），真实供应商适配器在后续切片接入。与医生结论冲突时以医生为准，
// 因此端口输出一律是候选（pending），只有人工确认才进入趋势与摘要。
import type { MediaType } from '../media/inspect.js';
import type { FieldName, PartialDate } from '../db/documents.js';

export type RecognitionFailure = 'recognition_unavailable' | 'source_unreadable';

/** 端口内部失败：依赖不可用或原件不可读。其余任何异常由执行器按 recognition_unavailable 处理。 */
export class RecognitionError extends Error {
  constructor(readonly reason: RecognitionFailure) {
    super(reason);
    this.name = 'RecognitionError';
  }
}

export interface RecognitionSource {
  sourceFileId: string;
  sha256: string;
  mediaType: MediaType;
  pageCount: number;
  pageFrom: number;
  pageTo: number;
  /** 读取原件字节（经存储端口）；存储故障或对象缺失抛 RecognitionError(source_unreadable)。 */
  open(): Promise<Buffer>;
}

/** 归属候选需要把报告上的姓名对应到家庭成员，因此输入带本家庭患者名录。 */
export interface RecognitionPatient {
  id: string;
  displayName: string;
}

export interface RecognitionInput {
  documentId: string;
  familyId: string;
  sources: RecognitionSource[];
  patients: RecognitionPatient[];
}

export interface RecognizedField {
  /** patient=患者 uuid；date=PartialDate；type/institution=字符串。 */
  value: unknown;
  confidence: number;
  page: number;
}

export type ObservationFlag = 'normal' | 'low' | 'high' | 'abnormal';

export interface RecognizedObservation {
  name: string;
  value: string;
  unit: string | null;
  referenceRange: string | null;
  flag: ObservationFlag | null;
  observedOn: PartialDate | null;
  page: number;
  confidence: number;
}

/** 识别正文的一页（SLC-006）：sourceFileId 与 page 必须落在该次输入的某个原件引用及其页段内。 */
export interface RecognizedPage {
  sourceFileId: string;
  page: number;
  text: string;
}

export interface RecognitionResult {
  fields: Partial<Record<FieldName, RecognizedField>>;
  observations: RecognizedObservation[];
  /** 可选的逐页正文：适配器不提供时省略；提供时在写回候选的同一事务里整体替换该资料此前的正文。 */
  pages?: RecognizedPage[];
  /** 适配器只处理了部分原件/页（例如某页不可读但其余正常）时为 true：任务与资料识别状态记为 partial。 */
  partial?: boolean;
}

export interface RecognitionPort {
  recognize(input: RecognitionInput): Promise<RecognitionResult>;
}

/** 内容指纹输入：重复候选 similar_content 的判定只依赖原件摘要与页数（首版确定性替身）。 */
export interface SourceDigest {
  sha256: string;
  pageCount: number;
}

/** 重复内容检测端口：两份资料的内容指纹相同即视为相似；算法在后续切片替换。 */
export interface DuplicateDetector {
  signature(sources: SourceDigest[]): string;
}
