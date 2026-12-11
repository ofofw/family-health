// 确定性识别替身（DEC-012）：输出只由原件 sha256（及归属候选所需的患者名录）决定，同一原件永远得到同一结果，
// 不读取字节、不调用任何外部服务。它只用来固定契约与响应结构；识别质量由后续接入的真实供应商负责。
import { createHash } from 'node:crypto';
import { canonicalJson } from '../fingerprint.js';
import type { FieldName, PartialDate } from '../db/documents.js';
import type { DuplicateDetector, ObservationFlag, RecognitionInput, RecognitionPort, RecognitionResult, RecognizedPage, RecognizedField, RecognizedObservation, SourceDigest } from './port.js';

const DOCUMENT_TYPES = ['lab_report', 'imaging_report', 'health_check_report', 'outpatient_record', 'discharge_summary', 'prescription', 'other'] as const;
const INSTITUTIONS = ['市第一人民医院', '中心医院', '大学第一附属医院', '区中医院', '社区卫生服务中心', '妇幼保健院'];
const ITEMS = [
  { name: '白细胞计数', unit: '10^9/L', range: '3.5-9.5', lo: 3.5, hi: 9.5, dec: 2 },
  { name: '血红蛋白', unit: 'g/L', range: '130-175', lo: 130, hi: 175, dec: 0 },
  { name: '血小板计数', unit: '10^9/L', range: '125-350', lo: 125, hi: 350, dec: 0 },
  { name: '空腹血糖', unit: 'mmol/L', range: '3.9-6.1', lo: 3.9, hi: 6.1, dec: 2 },
  { name: '总胆固醇', unit: 'mmol/L', range: '<5.2', lo: 2.8, hi: 5.2, dec: 2 },
  { name: '丙氨酸氨基转移酶', unit: 'U/L', range: '9-50', lo: 9, hi: 50, dec: 0 },
  { name: '肌酐', unit: 'μmol/L', range: '57-111', lo: 57, hi: 111, dec: 0 },
  { name: '尿酸', unit: 'μmol/L', range: '208-428', lo: 208, hi: 428, dec: 0 },
  { name: '体温', unit: '℃', range: '36.0-37.2', lo: 36, hi: 37.2, dec: 1 },
  { name: '收缩压', unit: 'mmHg', range: '90-140', lo: 90, hi: 140, dec: 0 },
];

const digest = (part: string, sha256: string): Buffer => createHash('sha256').update(`fh-standin:v1:${part}:${sha256}`, 'utf8').digest();
const pad = (n: number): string => String(n).padStart(2, '0');
const confidence = (byte: number, lo: number, hi: number): number => Math.round((lo + (byte / 255) * (hi - lo)) * 100) / 100;

/**
 * 替身结果：日期候选在 1/8 的输入上缺失，其余为日（80%）/月/年精度；类型恒有；机构 1/5 缺失；
 * 归属候选在给出患者名录时 3/4 出现；观察值 0–3 条（含偏低/偏高/正常三种标记），页码落在原件页数内。
 */
export function standInResult(sha256: string, pageCount: number, patients: { id: string }[] = []): RecognitionResult {
  const d = digest('fields', sha256);
  const o = digest('observations', sha256);
  const pages = Math.max(1, pageCount);
  const fields: Partial<Record<FieldName, RecognizedField>> = {};
  let date: PartialDate | null = null;
  if ((d[0] ?? 0) % 8 !== 7) {
    const y = 2024 + ((d[1] ?? 0) % 3);
    const m = 1 + ((d[2] ?? 0) % 12);
    const day = 1 + ((d[3] ?? 0) % 28);
    const kind = (d[4] ?? 0) % 10;
    date = kind === 0 ? { precision: 'year', value: String(y) } : kind === 1 ? { precision: 'month', value: `${y}-${pad(m)}` } : { precision: 'day', value: `${y}-${pad(m)}-${pad(day)}` };
    fields.date = { value: date, confidence: confidence(d[5]!, 0.6, 0.99), page: 1 };
  }
  fields.type = { value: DOCUMENT_TYPES[d[6]! % DOCUMENT_TYPES.length], confidence: confidence(d[7]!, 0.55, 0.9), page: 1 };
  if (d[8]! % 5 !== 0) fields.institution = { value: INSTITUTIONS[d[9]! % INSTITUTIONS.length], confidence: confidence(d[10]!, 0.5, 0.95), page: 1 };
  if (patients.length > 0 && d[11]! % 4 !== 0) fields.patient = { value: patients[d[12]! % patients.length]!.id, confidence: confidence(d[13]!, 0.5, 0.99), page: 1 };
  const observations: RecognizedObservation[] = [];
  const count = o[0]! % 4;
  for (let i = 0; i < count; i++) {
    const it = ITEMS[o[1 + 4 * i]! % ITEMS.length]!;
    const r = o[2 + 4 * i]! / 255;
    const mode = o[3 + 4 * i]! % 10;
    let v: number;
    let flag: ObservationFlag;
    if (mode === 0) {
      v = it.lo - (it.lo * 0.05 + 0.01) * (0.5 + r);
      flag = 'low';
    } else if (mode === 1) {
      v = it.hi + (it.hi * 0.05 + 0.01) * (0.5 + r);
      flag = 'high';
    } else {
      v = it.lo + (it.hi - it.lo) * r;
      flag = 'normal';
    }
    observations.push({
      name: it.name,
      value: v.toFixed(it.dec),
      unit: it.unit,
      referenceRange: it.range,
      flag,
      observedOn: date,
      page: 1 + (o[4 + 4 * i]! % pages),
      confidence: confidence(o[13 + 4 * i]!, 0.7, 0.99),
    });
  }
  return { fields, observations };
}

/** 替身正文每页的收尾说明（非末页）。 */
const PAGE_NOTE = '本页其余文字由识别替身生成，只用于固定契约与响应结构，不代表真实报告内容。';
/** 末页备注栏：长度超过 60 个码点，使「标本编号」命中的搜索片段起点落在命中词之前。 */
const PAGE_FILLER = '本页其余文字由识别替身生成，只用于固定契约、搜索片段与响应结构，不代表真实报告内容。以下为备注栏：请以医院出具的纸质报告为准，';

/**
 * 替身正文（SLC-006）：每页一段纯文本，由同一份摘要决定——机构、落在该页的观察值、页码，末页另有含摘要前 8 位（大写十六进制）
 * 的标本编号。只用来固定搜索与片段的契约，不代表真实 OCR 输出。
 */
export function standInPages(input: RecognitionInput, result: RecognitionResult): RecognizedPage[] {
  return input.sources.flatMap(s => {
    const pages = s.pageTo - s.pageFrom + 1;
    return Array.from({ length: pages }, (_, i) => {
      const page = s.pageFrom + i;
      const lines = [`${result.fields.institution ? String(result.fields.institution.value) : '未知机构'} 检验报告单`, `采样页码 ${page}/${pages}`];
      for (const o of result.observations) if (o.page === page) lines.push(`${o.name} ${o.value}${o.unit ? ` ${o.unit}` : ''} 参考 ${o.referenceRange ?? '无'}`);
      lines.push(page === s.pageTo ? `${PAGE_FILLER}标本编号 ${s.sha256.slice(0, 8).toUpperCase()} 报告结束` : PAGE_NOTE);
      return { sourceFileId: s.sourceFileId, page, text: lines.join('\n') };
    });
  });
}

/**
 * 内容指纹（重复候选 similar_content 的首版判定）：对每份原件取替身结果里与页码、归属无关的内容
 * （日期、类型、机构候选与全部观察值）求摘要，再合并。不同字节只有在这些内容上完全一致时才会碰撞。
 */
export function contentSignature(sources: SourceDigest[]): string {
  const parts = sources.map(s => {
    const r = standInResult(s.sha256, s.pageCount);
    const content = {
      date: r.fields.date?.value ?? null,
      type: r.fields.type?.value ?? null,
      institution: r.fields.institution?.value ?? null,
      observations: r.observations.map(x => [x.name, x.value, x.unit, x.referenceRange, x.flag, x.observedOn]),
    };
    return createHash('sha256').update(canonicalJson(content), 'utf8').digest('hex').slice(0, 6);
  });
  return createHash('sha256').update(parts.join('|'), 'utf8').digest('hex').slice(0, 6);
}

export class DeterministicStandIn implements RecognitionPort, DuplicateDetector {
  async recognize(input: RecognitionInput): Promise<RecognitionResult> {
    const first = input.sources[0];
    if (!first) return { fields: {}, observations: [] };
    const result = standInResult(first.sha256, first.pageTo - first.pageFrom + 1, input.patients);
    return { ...result, pages: standInPages(input, result) };
  }

  signature(sources: SourceDigest[]): string {
    return contentSignature(sources);
  }
}
