// Google Workspace API v1 readers (Forms, Docs, Slides) — read-only OAuth2 access
// Lets Pinora preview Restricted owner files cleanly without iframes or public sharing.

import { clearDriveToken } from './googleDriveService';

export type GoogleWorkspaceFetchErrorCode =
  | 'AUTH_REQUIRED'
  | 'AUTH_EXPIRED'
  | 'SCOPE_INSUFFICIENT'
  | 'API_DISABLED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'FAILED';

export class GoogleWorkspaceFetchError extends Error {
  code: GoogleWorkspaceFetchErrorCode;
  activationUrl?: string;

  constructor(code: GoogleWorkspaceFetchErrorCode, message: string, activationUrl?: string) {
    super(message);
    this.name = 'GoogleWorkspaceFetchError';
    this.code = code;
    this.activationUrl = activationUrl;
  }
}

async function parseWorkspaceError(
  res: Response,
  serviceLabel: string
): Promise<GoogleWorkspaceFetchError> {
  if (res.status === 401) {
    clearDriveToken();
    return new GoogleWorkspaceFetchError(
      'AUTH_EXPIRED',
      'โทเคน Google หมดอายุ กรุณาเชื่อมต่อใหม่อีกครั้ง'
    );
  }

  let message = `ไม่สามารถโหลดข้อมูล ${serviceLabel} ได้ (${res.status})`;
  let reasonText = '';
  try {
    const body = (await res.json()) as {
      error?: {
        message?: string;
        status?: string;
        errors?: { reason?: string; message?: string }[];
        details?: { reason?: string; metadata?: { activationUrl?: string } }[];
      };
    };
    const err = body?.error;
    if (err?.message) message = err.message;
    const reasons = [
      err?.status || '',
      ...(err?.errors || []).map((e) => e.reason || ''),
      ...(err?.details || []).map((d) => d.reason || ''),
    ];
    reasonText = `${reasons.join(' ')} ${message}`;

    const metaUrl = err?.details?.find((d) => d.metadata?.activationUrl)?.metadata?.activationUrl;
    if (
      res.status === 403 &&
      (reasonText.includes('SERVICE_DISABLED') || reasonText.includes('has not been used in project'))
    ) {
      const urlMatch = message.match(
        /https:\/\/console\.(?:developers|cloud)\.google\.com\/[^\s"']+/i
      );
      return new GoogleWorkspaceFetchError(
        'API_DISABLED',
        `ยังไม่ได้เปิดใช้งาน ${serviceLabel} API ใน Google Cloud Console`,
        metaUrl || urlMatch?.[0]
      );
    }
  } catch {
    // Ignore JSON parse error
  }

  if (res.status === 403) {
    if (
      reasonText.includes('ACCESS_TOKEN_SCOPE_INSUFFICIENT') ||
      reasonText.includes('insufficient authentication scopes') ||
      reasonText.includes('insufficientPermissions')
    ) {
      return new GoogleWorkspaceFetchError(
        'SCOPE_INSUFFICIENT',
        `บัญชีที่เชื่อมต่อยังไม่มีสิทธิ์อ่าน ${serviceLabel} กรุณากดเชื่อมต่อ Google ใหม่ 1 ครั้งเพื่ออนุมัติสิทธิ์ทั้งหมด`
      );
    }
    return new GoogleWorkspaceFetchError(
      'FORBIDDEN',
      `ไม่มีสิทธิ์เข้าถึงไฟล์ ${serviceLabel} นี้ กรุณาเชื่อมต่อด้วยบัญชีเจ้าของไฟล์`
    );
  }

  if (res.status === 404) {
    return new GoogleWorkspaceFetchError(
      'NOT_FOUND',
      `โทเคนเดิมยังไม่มีสิทธิ์อ่าน ${serviceLabel} (Google ซ่อนไฟล์เป็น 404) กรุณากดเชื่อมต่อ Google ใหม่ 1 ครั้งเพื่ออนุมัติสิทธิ์ครบทุกบริการ`
    );
  }

  return new GoogleWorkspaceFetchError('FAILED', message);
}

// ============================================================================
// GOOGLE FORMS API v1
// ============================================================================

export type GoogleFormItemEntry =
  | { kind: 'section'; title: string; description?: string }
  | { kind: 'text'; title: string; description?: string }
  | {
      kind: 'question';
      number: number;
      title: string;
      description?: string;
      required?: boolean;
      questionType: string;
      options?: string[];
      scaleRange?: string;
    }
  | {
      kind: 'grid';
      number: number;
      title: string;
      description?: string;
      rows: string[];
      columns: string[];
    };

export interface GoogleFormResponseEntry {
  responseId: string;
  submittedAt: string;
  respondentEmail?: string;
  answers: { question: string; value: string }[];
}

export interface GoogleFormDataResult {
  title: string;
  description?: string;
  responderUri?: string;
  items: GoogleFormItemEntry[];
  responses: GoogleFormResponseEntry[];
  questionCount: number;
}

export async function fetchGoogleFormData(
  formId: string,
  accessToken: string
): Promise<GoogleFormDataResult> {
  if (!accessToken) {
    throw new GoogleWorkspaceFetchError(
      'AUTH_REQUIRED',
      'กรุณาเชื่อมต่อบัญชี Google เพื่อดูคำถามและคำตอบจาก Google Forms'
    );
  }

  const headers = { Authorization: `Bearer ${accessToken}` };
  const [formRes, respRes] = await Promise.all([
    fetch(`https://forms.googleapis.com/v1/forms/${encodeURIComponent(formId)}`, { headers }),
    fetch(
      `https://forms.googleapis.com/v1/forms/${encodeURIComponent(formId)}/responses?pageSize=50`,
      { headers }
    ).catch(() => null),
  ]);

  if (!formRes.ok) {
    throw await parseWorkspaceError(formRes, 'Google Forms');
  }

  const formJson = (await formRes.json()) as {
    info?: { title?: string; documentTitle?: string; description?: string };
    responderUri?: string;
    items?: {
      itemId?: string;
      title?: string;
      description?: string;
      pageBreakItem?: Record<string, unknown>;
      textItem?: Record<string, unknown>;
      questionItem?: {
        question?: {
          questionId?: string;
          required?: boolean;
          choiceQuestion?: { type?: string; options?: { value?: string; isOther?: boolean }[] };
          scaleQuestion?: { low?: number; high?: number; lowLabel?: string; highLabel?: string };
          textQuestion?: { paragraph?: boolean };
          dateQuestion?: Record<string, unknown>;
          timeQuestion?: Record<string, unknown>;
        };
      };
      questionGroupItem?: {
        grid?: { columns?: { type?: string; options?: { value?: string }[] } };
        questions?: {
          questionId?: string;
          rowQuestion?: { title?: string };
        }[];
      };
    }[];
  };

  const qTitleById = new Map<string, string>();
  const items: GoogleFormItemEntry[] = [];
  let qNum = 0;

  for (const raw of formJson.items || []) {
    if (raw.pageBreakItem) {
      items.push({
        kind: 'section',
        title: raw.title || 'ส่วนใหม่',
        description: raw.description,
      });
      continue;
    }
    if (raw.textItem) {
      items.push({
        kind: 'text',
        title: raw.title || '',
        description: raw.description,
      });
      continue;
    }
    if (raw.questionItem?.question) {
      const q = raw.questionItem.question;
      qNum += 1;
      const title = raw.title || `คำถามที่ ${qNum}`;
      if (q.questionId) qTitleById.set(q.questionId, title);

      let questionType = 'ข้อความสั้น';
      let options: string[] | undefined;
      let scaleRange: string | undefined;

      if (q.choiceQuestion) {
        questionType =
          q.choiceQuestion.type === 'CHECKBOX'
            ? 'เลือกได้หลายข้อ'
            : q.choiceQuestion.type === 'DROP_DOWN'
            ? 'ดรอปดาวน์'
            : 'ตัวเลือกเดียว';
        options = (q.choiceQuestion.options || []).map((o) =>
          o.isOther ? 'อื่นๆ...' : o.value || ''
        );
      } else if (q.scaleQuestion) {
        questionType = 'มาตรประมาณค่า';
        const low = q.scaleQuestion.low ?? 1;
        const high = q.scaleQuestion.high ?? 5;
        const labels = [
          q.scaleQuestion.lowLabel ? `${low}: ${q.scaleQuestion.lowLabel}` : `${low}`,
          q.scaleQuestion.highLabel ? `${high}: ${q.scaleQuestion.highLabel}` : `${high}`,
        ];
        scaleRange = labels.join('  —  ');
      } else if (q.textQuestion) {
        questionType = q.textQuestion.paragraph ? 'ย่อหน้า (คำตอบยาว)' : 'ข้อความสั้น';
      } else if (q.dateQuestion) {
        questionType = 'วันที่';
      } else if (q.timeQuestion) {
        questionType = 'เวลา';
      }

      items.push({
        kind: 'question',
        number: qNum,
        title,
        description: raw.description,
        required: q.required,
        questionType,
        options,
        scaleRange,
      });
      continue;
    }
    if (raw.questionGroupItem) {
      qNum += 1;
      const groupTitle = raw.title || `กลุ่มคำถามที่ ${qNum}`;
      const columns = (raw.questionGroupItem.grid?.columns?.options || []).map(
        (o) => o.value || ''
      );
      const rows: string[] = [];
      for (const rq of raw.questionGroupItem.questions || []) {
        const rowTitle = rq.rowQuestion?.title || '';
        rows.push(rowTitle);
        if (rq.questionId) {
          qTitleById.set(rq.questionId, rowTitle || groupTitle);
        }
      }
      items.push({
        kind: 'grid',
        number: qNum,
        title: groupTitle,
        description: raw.description,
        rows,
        columns,
      });
    }
  }

  const responses: GoogleFormResponseEntry[] = [];
  if (respRes && respRes.ok) {
    try {
      const respJson = (await respRes.json()) as {
        responses?: {
          responseId?: string;
          lastSubmittedTime?: string;
          respondentEmail?: string;
          answers?: Record<
            string,
            {
              questionId?: string;
              textAnswers?: { answers?: { value?: string }[] };
            }
          >;
        }[];
      };
      for (const r of respJson.responses || []) {
        const answers: { question: string; value: string }[] = [];
        for (const [qid, ans] of Object.entries(r.answers || {})) {
          const val = (ans.textAnswers?.answers || [])
            .map((a) => a.value || '')
            .filter(Boolean)
            .join(', ');
          if (!val) continue;
          answers.push({
            question: qTitleById.get(qid) || qid,
            value: val,
          });
        }
        let formattedTime = r.lastSubmittedTime || '';
        if (formattedTime) {
          const d = new Date(formattedTime);
          if (!Number.isNaN(d.getTime())) {
            formattedTime = d.toLocaleString('th-TH', {
              day: 'numeric',
              month: 'short',
              year: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            });
          }
        }
        responses.push({
          responseId: r.responseId || String(responses.length),
          submittedAt: formattedTime,
          respondentEmail: r.respondentEmail,
          answers,
        });
      }
    } catch {
      // Tolerate response parsing error and still render form structure
    }
  }

  return {
    title: formJson.info?.title || formJson.info?.documentTitle || 'Google Forms',
    description: formJson.info?.description,
    responderUri: formJson.responderUri,
    items,
    responses,
    questionCount: qNum,
  };
}

// ============================================================================
// GOOGLE DOCS API v1
// ============================================================================

export type GoogleDocBlock =
  | { kind: 'heading'; level: 1 | 2 | 3; text: string }
  | { kind: 'paragraph'; text: string; isBullet?: boolean }
  | { kind: 'table'; rows: string[][] };

export interface GoogleDocDataResult {
  title: string;
  blocks: GoogleDocBlock[];
}

function extractDocsParagraphText(paragraph?: {
  elements?: { textRun?: { content?: string } }[];
}): string {
  if (!paragraph?.elements) return '';
  return paragraph.elements
    .map((el) => el.textRun?.content || '')
    .join('')
    .replace(/\r?\n$/, '')
    .trim();
}

export async function fetchGoogleDocData(
  documentId: string,
  accessToken: string
): Promise<GoogleDocDataResult> {
  if (!accessToken) {
    throw new GoogleWorkspaceFetchError(
      'AUTH_REQUIRED',
      'กรุณาเชื่อมต่อบัญชี Google เพื่ออ่านเอกสาร Google Docs'
    );
  }

  const res = await fetch(
    `https://docs.googleapis.com/v1/documents/${encodeURIComponent(documentId)}`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (!res.ok) {
    throw await parseWorkspaceError(res, 'Google Docs');
  }

  const doc = (await res.json()) as {
    title?: string;
    body?: {
      content?: {
        paragraph?: {
          elements?: { textRun?: { content?: string } }[];
          paragraphStyle?: { namedStyleType?: string };
          bullet?: Record<string, unknown>;
        };
        table?: {
          tableRows?: {
            tableCells?: {
              content?: {
                paragraph?: { elements?: { textRun?: { content?: string } }[] };
              }[];
            }[];
          }[];
        };
      }[];
    };
  };

  const blocks: GoogleDocBlock[] = [];
  for (const el of doc.body?.content || []) {
    if (el.paragraph) {
      const text = extractDocsParagraphText(el.paragraph);
      if (!text) continue;
      const style = el.paragraph.paragraphStyle?.namedStyleType || '';
      if (style === 'TITLE' || style === 'HEADING_1') {
        blocks.push({ kind: 'heading', level: 1, text });
      } else if (style === 'HEADING_2') {
        blocks.push({ kind: 'heading', level: 2, text });
      } else if (style === 'HEADING_3' || style === 'SUBTITLE') {
        blocks.push({ kind: 'heading', level: 3, text });
      } else {
        blocks.push({ kind: 'paragraph', text, isBullet: Boolean(el.paragraph.bullet) });
      }
    } else if (el.table) {
      const rows: string[][] = [];
      for (const tr of el.table.tableRows || []) {
        const rowCells: string[] = [];
        for (const tc of tr.tableCells || []) {
          const cellText = (tc.content || [])
            .map((c) => extractDocsParagraphText(c.paragraph))
            .filter(Boolean)
            .join('\n');
          rowCells.push(cellText);
        }
        rows.push(rowCells);
      }
      if (rows.length > 0) {
        blocks.push({ kind: 'table', rows });
      }
    }
  }

  return {
    title: doc.title || 'Google Docs',
    blocks,
  };
}

// ============================================================================
// GOOGLE SLIDES API v1
// ============================================================================

export interface GoogleSlideEntry {
  index: number;
  objectId: string;
  texts: string[];
  tables: string[][][];
}

export interface GoogleSlidesDataResult {
  title: string;
  slides: GoogleSlideEntry[];
}

function extractSlidesTextElements(textElements?: { textRun?: { content?: string } }[]): string {
  if (!textElements) return '';
  return textElements
    .map((te) => te.textRun?.content || '')
    .join('')
    .trim();
}

export async function fetchGoogleSlidesData(
  presentationId: string,
  accessToken: string
): Promise<GoogleSlidesDataResult> {
  if (!accessToken) {
    throw new GoogleWorkspaceFetchError(
      'AUTH_REQUIRED',
      'กรุณาเชื่อมต่อบัญชี Google เพื่อดูสไลด์ Google Slides'
    );
  }

  const fields = encodeURIComponent(
    'title,slides(objectId,pageElements(shape(text(textElements(textRun(content)))),table(tableRows(tableCells(text(textElements(textRun(content))))))))'
  );
  const res = await fetch(
    `https://slides.googleapis.com/v1/presentations/${encodeURIComponent(
      presentationId
    )}?fields=${fields}`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (!res.ok) {
    throw await parseWorkspaceError(res, 'Google Slides');
  }

  const data = (await res.json()) as {
    title?: string;
    slides?: {
      objectId?: string;
      pageElements?: {
        shape?: { text?: { textElements?: { textRun?: { content?: string } }[] } };
        table?: {
          tableRows?: {
            tableCells?: {
              text?: { textElements?: { textRun?: { content?: string } }[] };
            }[];
          }[];
        };
      }[];
    }[];
  };

  const slides: GoogleSlideEntry[] = (data.slides || []).map((s, idx) => {
    const texts: string[] = [];
    const tables: string[][][] = [];
    for (const pe of s.pageElements || []) {
      if (pe.shape?.text?.textElements) {
        const t = extractSlidesTextElements(pe.shape.text.textElements);
        if (t) texts.push(t);
      }
      if (pe.table?.tableRows) {
        const rows = pe.table.tableRows.map((tr) =>
          (tr.tableCells || []).map((tc) => extractSlidesTextElements(tc.text?.textElements))
        );
        if (rows.length > 0) tables.push(rows);
      }
    }
    return {
      index: idx + 1,
      objectId: s.objectId || String(idx + 1),
      texts,
      tables,
    };
  });

  return {
    title: data.title || 'Google Slides',
    slides,
  };
}
