// Client-side BYOK Gemini AI Service for Pinora
// API Key is stored ONLY in this browser's localStorage (never synced to Supabase or shared links).
// Supports small files via inline_data and large files (>10 MB, e.g. 85 MB audio/video) via Gemini Files API.

const GEMINI_KEY_STORAGE = 'pinora_gemini_api_key_v1';
const GEMINI_MODEL_STORAGE = 'pinora_gemini_model_v1';

export interface GeminiModelOption {
  id: string;
  label: string;
  desc: string;
}

export const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash';

export const GEMINI_MODELS: GeminiModelOption[] = [
  {
    id: 'gemini-3.8-flash',
    label: 'Gemini 3.8 Flash (แนะนำ)',
    desc: 'รุ่นหลักเสถียร เร็ว รองรับเสียง วิดีโอ PDF รูป และข้อความครบ',
  },
  {
    id: 'gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash-Lite',
    desc: 'รุ่นประหยัด ตอบเร็วมาก เหมาะกับสรุปสั้น/OCR',
  },
  {
    id: 'gemini-3.1-pro-preview',
    label: 'Gemini 3.1 Pro (Preview)',
    desc: 'วิเคราะห์ลึก เหมาะกับสรุปประชุม/เอกสารยาวละเอียด',
  },
];

const RETIRED_MODELS = new Set([
  'gemini-2.0-flash',
  'gemini-2.0-flash-001',
  'gemini-2.0-flash-lite',
  'gemini-2.5-flash',
  'gemini-2.5-pro',
]);

export type GeminiModelId = string;

export function getGeminiApiKey(): string {
  try {
    return window.localStorage.getItem(GEMINI_KEY_STORAGE)?.trim() || '';
  } catch {
    return '';
  }
}

export function saveGeminiApiKey(key: string): void {
  try {
    const clean = key.trim();
    if (!clean) {
      window.localStorage.removeItem(GEMINI_KEY_STORAGE);
    } else {
      window.localStorage.setItem(GEMINI_KEY_STORAGE, clean);
    }
  } catch {
    // Ignore storage error
  }
}

export function getGeminiModel(): string {
  try {
    const saved = window.localStorage.getItem(GEMINI_MODEL_STORAGE)?.trim();
    if (!saved || RETIRED_MODELS.has(saved)) {
      return DEFAULT_GEMINI_MODEL;
    }
    return saved;
  } catch {
    return DEFAULT_GEMINI_MODEL;
  }
}

export function saveGeminiModel(model: string): void {
  try {
    window.localStorage.setItem(GEMINI_MODEL_STORAGE, model.trim() || DEFAULT_GEMINI_MODEL);
  } catch {
    // Ignore
  }
}

export async function fetchAvailableGeminiModels(
  apiKey: string
): Promise<{ ok: boolean; models: GeminiModelOption[]; error?: string }> {
  const cleanKey = apiKey.trim();
  if (!cleanKey) {
    return { ok: false, models: [], error: 'กรุณากรอก API Key ก่อนดึงรายชื่อโมเดล' };
  }
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(cleanKey)}&pageSize=100`
    );
    if (!res.ok) {
      const errData = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      return {
        ok: false,
        models: [],
        error: errData.error?.message || `ดึงรายชื่อโมเดลไม่สำเร็จ (HTTP ${res.status})`,
      };
    }
    const data = (await res.json()) as {
      models?: {
        name?: string;
        displayName?: string;
        description?: string;
        supportedGenerationMethods?: string[];
      }[];
    };
    const list: GeminiModelOption[] = (data.models || [])
      .filter(
        (m) =>
          m.name &&
          m.name.includes('gemini') &&
          !m.name.includes('embedding') &&
          !m.name.includes('aqa') &&
          (m.supportedGenerationMethods || []).includes('generateContent')
      )
      .map((m) => {
        const id = (m.name || '').replace(/^models\//, '');
        return {
          id,
          label: m.displayName || id,
          desc: m.description ? m.description.slice(0, 95) : id,
        };
      })
      .sort((a, b) => b.id.localeCompare(a.id));

    return { ok: true, models: list };
  } catch {
    return { ok: false, models: [], error: 'เชื่อมต่อ Gemini API ไม่ได้ กรุณาเช็คอินเทอร์เน็ต' };
  }
}

export async function testGeminiConnection(
  apiKey: string,
  model = getGeminiModel()
): Promise<{ ok: boolean; message: string; models?: GeminiModelOption[] }> {
  const cleanKey = apiKey.trim();
  if (!cleanKey) {
    return { ok: false, message: 'กรุณากรอก Gemini API Key ก่อน' };
  }
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 12000);
  try {
    // Verify API key instantly via /models endpoint (<1s, zero token cost, never blocked by 503 model spikes)
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(
        cleanKey
      )}&pageSize=100`,
      { signal: controller.signal }
    );
    window.clearTimeout(timer);
    if (!res.ok) {
      const errData = (await res.json().catch(() => ({}))) as {
        error?: { message?: string };
      };
      return {
        ok: false,
        message: errData.error?.message || `คีย์ไม่ถูกต้องหรือเชื่อมต่อไม่สำเร็จ (HTTP ${res.status})`,
      };
    }
    const data = (await res.json()) as {
      models?: {
        name?: string;
        displayName?: string;
        description?: string;
        supportedGenerationMethods?: string[];
      }[];
    };
    const list: GeminiModelOption[] = (data.models || [])
      .filter(
        (m) =>
          m.name &&
          m.name.includes('gemini') &&
          !m.name.includes('embedding') &&
          !m.name.includes('aqa') &&
          (m.supportedGenerationMethods || []).includes('generateContent')
      )
      .map((m) => {
        const id = (m.name || '').replace(/^models\//, '');
        return {
          id,
          label: m.displayName || id,
          desc: m.description ? m.description.slice(0, 95) : id,
        };
      })
      .sort((a, b) => b.id.localeCompare(a.id));

    const hasSelected = list.some((m) => m.id === model);
    return {
      ok: true,
      models: list,
      message: hasSelected
        ? `คีย์ใช้งานได้! พบ ${list.length} โมเดล (พร้อมใช้ ${model})`
        : `คีย์ใช้งานได้! พบ ${list.length} โมเดล — แนะนำเลือกรุ่นจากรายการด้านบน`,
    };
  } catch (err) {
    window.clearTimeout(timer);
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      message: isAbort
        ? 'การเชื่อมต่อใช้เวลานานเกินไป (Timeout) กรุณาลองใหม่'
        : 'ไม่สามารถเชื่อมต่อ Gemini API ได้ กรุณาเช็คอินเทอร์เน็ต',
    };
  }
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      const idx = res.indexOf(',');
      resolve(idx >= 0 ? res.slice(idx + 1) : res);
    };
    reader.onerror = () => reject(new Error('อ่านข้อมูลไฟล์ไม่สำเร็จ'));
    reader.readAsDataURL(blob);
  });
}

async function uploadToGeminiFilesApi(
  blob: Blob,
  mimeType: string,
  displayName: string,
  apiKey: string,
  onStatus?: (msg: string, pct?: number) => void,
  signal?: AbortSignal
): Promise<{ uri: string; name: string }> {
  onStatus?.('กำลังเตรียมอัปโหลดไฟล์ไปยัง Gemini...', 5);

  // 1. Start resumable upload session
  const startRes = await fetch(
    `https://generativelanguage.googleapis.com/upload/v1beta/files?key=${encodeURIComponent(
      apiKey
    )}`,
    {
      method: 'POST',
      headers: {
        'X-Goog-Upload-Protocol': 'resumable',
        'X-Goog-Upload-Command': 'start',
        'X-Goog-Upload-Header-Content-Length': String(blob.size),
        'X-Goog-Upload-Header-Content-Type': mimeType,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ file: { display_name: displayName.slice(0, 120) } }),
      signal,
    }
  );

  if (!startRes.ok) {
    const errText = await startRes.text().catch(() => '');
    throw new Error(`เริ่มอัปโหลดไป Gemini ไม่สำเร็จ (${startRes.status}): ${errText.slice(0, 140)}`);
  }

  const uploadUrl = startRes.headers.get('X-Goog-Upload-URL') || startRes.headers.get('x-goog-upload-url');
  if (!uploadUrl) {
    throw new Error('ไม่ได้รับลิงก์อัปโหลดจาก Gemini Files API');
  }

  // 2. Upload file via XHR to report real-time progress
  const uploadedFile = await new Promise<{ uri: string; name: string; state?: string }>(
    (resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', uploadUrl, true);
      xhr.setRequestHeader('X-Goog-Upload-Offset', '0');
      xhr.setRequestHeader('X-Goog-Upload-Command', 'upload, finalize');
      xhr.setRequestHeader('Content-Type', mimeType);

      if (signal) {
        signal.addEventListener(
          'abort',
          () => {
            xhr.abort();
            reject(new Error('ยกเลิกการทำงานแล้ว'));
          },
          { once: true }
        );
      }

      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable) {
          const pct = Math.min(70, Math.max(5, Math.round((ev.loaded / ev.total) * 70)));
          const loadedMB = (ev.loaded / (1024 * 1024)).toFixed(1);
          const totalMB = (ev.total / (1024 * 1024)).toFixed(1);
          onStatus?.(`กำลังส่งไฟล์ให้ Gemini (${loadedMB}/${totalMB} MB)...`, pct);
        }
      };

      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            const parsed = JSON.parse(xhr.responseText) as {
              file?: { uri?: string; name?: string; state?: string };
            };
            if (parsed.file?.uri && parsed.file?.name) {
              resolve({
                uri: parsed.file.uri,
                name: parsed.file.name,
                state: parsed.file.state,
              });
              return;
            }
          } catch {
            // fall through
          }
          reject(new Error('ตอบกลับจาก Gemini Files API ไม่สมบูรณ์'));
        } else {
          reject(new Error(`อัปโหลดไป Gemini ไม่สำเร็จ (${xhr.status})`));
        }
      };

      xhr.onerror = () => reject(new Error('เชื่อมต่อ Gemini Files API ขัดข้อง'));
      xhr.send(blob);
    }
  );

  // 3. Wait until Gemini finishes processing the uploaded audio/video file
  let state = uploadedFile.state || 'ACTIVE';
  let attempts = 0;
  while (state === 'PROCESSING' && attempts < 45) {
    if (signal?.aborted) throw new Error('ยกเลิกการทำงานแล้ว');
    attempts += 1;
    onStatus?.('Gemini กำลังประมวลผลไฟล์สื่อ...', Math.min(82, 70 + attempts));
    await new Promise((r) => window.setTimeout(r, 2000));
    const checkRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/${uploadedFile.name}?key=${encodeURIComponent(
        apiKey
      )}`,
      { signal }
    );
    if (checkRes.ok) {
      const meta = (await checkRes.json()) as { state?: string };
      state = meta.state || 'ACTIVE';
      if (state === 'FAILED') {
        throw new Error('Gemini ไม่สามารถประมวลผลไฟล์นี้ได้');
      }
    }
  }

  return { uri: uploadedFile.uri, name: uploadedFile.name };
}

async function deleteGeminiFileQuietly(fileName: string, apiKey: string): Promise<void> {
  try {
    await fetch(
      `https://generativelanguage.googleapis.com/v1beta/${fileName}?key=${encodeURIComponent(
        apiKey
      )}`,
      { method: 'DELETE' }
    );
  } catch {
    // Ignore cleanup errors
  }
}

export interface GeminiChatMessage {
  role: 'user' | 'model';
  text: string;
}

export interface RunGeminiInput {
  prompt: string;
  history?: GeminiChatMessage[];
  blob?: Blob | null;
  mimeType?: string;
  displayName?: string;
  textContent?: string;
  youtubeUrl?: string | null;
  webUrl?: string | null;
  reusableFile?: { uri: string; name: string; mimeType: string } | null;
  keepUploadedFile?: boolean;
  apiKey?: string;
  model?: string;
  onStatus?: (msg: string, pct?: number) => void;
  signal?: AbortSignal;
}

export interface RunGeminiResult {
  text: string;
  usedModel: string;
  uploadedFile?: { uri: string; name: string; mimeType: string };
}

export async function cleanupGeminiUploadedFile(
  fileName: string,
  apiKey = getGeminiApiKey()
): Promise<void> {
  if (!fileName || !apiKey) return;
  await deleteGeminiFileQuietly(fileName, apiKey);
}

const INLINE_MAX_BYTES = 10 * 1024 * 1024; // 10 MB

export async function runGeminiAnalysis(input: RunGeminiInput): Promise<RunGeminiResult> {
  const apiKey = (input.apiKey || getGeminiApiKey()).trim();
  if (!apiKey) {
    throw new Error('NO_GEMINI_KEY');
  }
  const model = (input.model || getGeminiModel()).trim() || DEFAULT_GEMINI_MODEL;

  const mediaParts: Record<string, unknown>[] = [];
  let uploadedFileMeta: { uri: string; name: string; mimeType: string } | undefined =
    input.reusableFile || undefined;
  let newlyUploadedName: string | null = null;

  try {
    if (input.youtubeUrl) {
      input.onStatus?.('กำลังส่งลิงก์ YouTube ให้ Gemini วิเคราะห์...', 40);
      mediaParts.push({
        file_data: {
          file_uri: input.youtubeUrl,
        },
      });
    } else if (uploadedFileMeta) {
      input.onStatus?.('กำลังใช้ไฟล์ที่อัปโหลดไว้แล้วเพื่อตอบคำถามต่อ...', 45);
      mediaParts.push({
        file_data: {
          mime_type: uploadedFileMeta.mimeType,
          file_uri: uploadedFileMeta.uri,
        },
      });
    } else if (input.blob && input.blob.size > 0) {
      const mime = input.mimeType || input.blob.type || 'application/octet-stream';
      if (input.blob.size <= INLINE_MAX_BYTES) {
        input.onStatus?.('กำลังเตรียมข้อมูลไฟล์...', 35);
        const b64 = await blobToBase64(input.blob);
        mediaParts.push({
          inline_data: {
            mime_type: mime,
            data: b64,
          },
        });
      } else {
        const uploaded = await uploadToGeminiFilesApi(
          input.blob,
          mime,
          input.displayName || 'pinora-media',
          apiKey,
          input.onStatus,
          input.signal
        );
        newlyUploadedName = uploaded.name;
        uploadedFileMeta = { uri: uploaded.uri, name: uploaded.name, mimeType: mime };
        mediaParts.push({
          file_data: {
            mime_type: mime,
            file_uri: uploaded.uri,
          },
        });
      }
    }

    if (input.webUrl) {
      mediaParts.push({ text: `ลิงก์อ้างอิง: ${input.webUrl}` });
    }
    if (input.textContent) {
      mediaParts.push({ text: `เนื้อหาต้นฉบับ:\n\n${input.textContent}` });
    }

    // Build multi-turn contents array (attach media context on the first user turn)
    const contents: { role: 'user' | 'model'; parts: Record<string, unknown>[] }[] = [];
    const history = input.history || [];

    if (history.length === 0) {
      contents.push({
        role: 'user',
        parts: [...mediaParts, { text: input.prompt }],
      });
    } else {
      history.forEach((msg, idx) => {
        if (idx === 0 && msg.role === 'user') {
          contents.push({
            role: 'user',
            parts: [...mediaParts, { text: msg.text }],
          });
        } else {
          contents.push({
            role: msg.role,
            parts: [{ text: msg.text }],
          });
        }
      });
      contents.push({
        role: 'user',
        parts: [{ text: input.prompt }],
      });
    }

    const callModel = async (targetModel: string) =>
      fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          targetModel
        )}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ contents }),
          signal: input.signal,
        }
      );

    input.onStatus?.(`กำลังให้ ${model} วิเคราะห์และเขียนผลลัพธ์...`, 88);

    let usedModel = model;
    let res = await callModel(model);

    // Auto-fallback through available Flash models if primary hits 503 high demand
    if (res.status === 503) {
      const fallbacks = ['gemini-3.6-flash', 'gemini-3.5-flash-lite', 'gemini-3.8-flash'].filter(
        (m) => m !== model
      );
      for (const fb of fallbacks) {
        if (input.signal?.aborted) break;
        input.onStatus?.(`${model} กำลังหนาแน่น สลับไปใช้ ${fb} อัตโนมัติ...`, 92);
        await new Promise((r) => window.setTimeout(r, 1000));
        res = await callModel(fb);
        if (res.status !== 503) {
          usedModel = fb;
          break;
        }
      }
    }

    if (!res.ok) {
      const errJson = (await res.json().catch(() => ({}))) as {
        error?: { message?: string };
      };
      const rawMsg = errJson.error?.message || `Gemini API ผิดพลาด (HTTP ${res.status})`;
      if (res.status === 503) {
        throw new Error(
          `เซิร์ฟเวอร์ Gemini กำลังมีผู้ใช้งานหนาแน่นชั่วคราว ลองกด "ลองใหม่" หรือเปลี่ยนไปใช้รุ่น Flash-Lite (${rawMsg})`
        );
      }
      throw new Error(rawMsg);
    }

    const data = (await res.json()) as {
      candidates?: {
        content?: { parts?: { text?: string }[] };
      }[];
    };

    const outputText = (data.candidates?.[0]?.content?.parts || [])
      .map((p) => p.text || '')
      .join('\n')
      .trim();

    if (!outputText) {
      throw new Error('Gemini ไม่ได้ส่งข้อความกลับมา กรุณาลองใหม่อีกครั้ง');
    }

    input.onStatus?.('เสร็จสมบูรณ์!', 100);
    return {
      text: outputText,
      usedModel,
      uploadedFile: uploadedFileMeta,
    };
  } finally {
    if (newlyUploadedName && !input.keepUploadedFile) {
      void deleteGeminiFileQuietly(newlyUploadedName, apiKey);
    }
  }
}

export interface AiPresetOption {
  id: string;
  label: string;
  fileSuffix: string;
  prompt: string;
}

export function getAiPresetsForMedia(
  kind: 'audio' | 'video' | 'image' | 'pdf' | 'text' | 'note' | 'link'
): AiPresetOption[] {
  if (kind === 'audio') {
    return [
      {
        id: 'summary',
        label: 'สรุปการประชุม',
        fileSuffix: 'สรุปประชุม',
        prompt:
          'กรุณาฟังไฟล์เสียงนี้และสรุปเป็นภาษาไทยในรูปแบบ Markdown ที่อ่านง่าย ประกอบด้วย:\n1. หัวข้อหลักและภาพรวมสั้นๆ\n2. ประเด็นสำคัญที่พูดคุย (แบ่งเป็นหัวข้อย่อยและ bullet)\n3. ข้อสรุป / มติที่ประชุม\n4. สิ่งที่ต้องทำต่อ (Action Items) ในรูปแบบ Checkbox `- [ ]`',
      },
      {
        id: 'transcribe',
        label: 'ถอดเสียงเต็ม',
        fileSuffix: 'ถอดเสียง',
        prompt:
          'กรุณาถอดเสียงจากไฟล์นี้อย่างละเอียดและถูกต้องเป็นภาษาไทยในรูปแบบ Markdown แบ่งย่อหน้าตามหัวข้อหรือจังหวะการพูด และระบุช่วงเวลา (เช่น `[00:00]`) ในแต่ละช่วงสำคัญ',
      },
      {
        id: 'both',
        label: 'สรุป + ถอดเสียง',
        fileSuffix: 'สรุปและถอดเสียง',
        prompt:
          'กรุณาวิเคราะห์ไฟล์เสียงนี้เป็นภาษาไทยในรูปแบบ Markdown:\nส่วนที่ 1: สรุปใจความสำคัญและสิ่งที่ต้องทำต่อ (ใช้ Checkbox `- [ ]`)\nส่วนที่ 2: ถอดเสียงเนื้อหาสำคัญเรียงตามลำดับเวลาพร้อม Timestamp',
      },
    ];
  }
  if (kind === 'video') {
    return [
      {
        id: 'video-summary',
        label: 'สรุปเนื้อหาคลิป',
        fileSuffix: 'สรุปคลิป',
        prompt:
          'กรุณาดูและฟังวิดีโอนี้ แล้วสรุปเนื้อหาสำคัญเป็นภาษาไทยในรูปแบบ Markdown พร้อมหัวข้อหลัก ประเด็นสำคัญ และช่วงเวลาสำคัญในคลิป',
      },
      {
        id: 'video-transcribe',
        label: 'ถอดเสียงจากคลิป',
        fileSuffix: 'ถอดเสียงคลิป',
        prompt:
          'กรุณาถอดเสียงพูดและข้อความสำคัญบนหน้าจอจากวิดีโอนี้เป็นภาษาไทยในรูปแบบ Markdown แบ่งเป็นช่วงเวลาให้อ่านง่าย',
      },
    ];
  }
  if (kind === 'image' || kind === 'pdf') {
    return [
      {
        id: 'ocr',
        label: 'อ่านข้อความ (OCR)',
        fileSuffix: 'OCR',
        prompt:
          'กรุณาแกะข้อความทั้งหมดที่ปรากฏในไฟล์นี้ (OCR) อย่างครบถ้วนและถูกต้อง รักษาโครงสร้างหัวข้อ รายการ และตารางให้อยู่ในรูปแบบ Markdown ที่สะอาดอ่านง่าย',
      },
      {
        id: 'doc-summary',
        label: 'สรุปสาระสำคัญ',
        fileSuffix: 'สรุปเอกสาร',
        prompt:
          'กรุณาอ่านและสรุปสาระสำคัญจากไฟล์นี้เป็นภาษาไทยในรูปแบบ Markdown แบ่งหัวข้อ ประเด็นหลัก และรายการสิ่งที่ต้องทำ (ถ้ามี)',
      },
    ];
  }
  return [
    {
      id: 'text-summary',
      label: 'สรุปสั้นกระชับ',
      fileSuffix: 'สรุปย่อ',
      prompt:
        'กรุณาสรุปเนื้อหานี้ให้กระชับ เข้าใจง่าย เป็นภาษาไทยในรูปแบบ Markdown โดยคงใจความสำคัญครบถ้วน',
    },
    {
      id: 'text-organize',
      label: 'จัดระเบียบเนื้อหา',
      fileSuffix: 'จัดระเบียบ',
      prompt:
        'กรุณาจัดระเบียบและเรียบเรียงเนื้อหานี้ใหม่เป็น Markdown ที่สวยงาม มีหัวข้อชัดเจน bullet อ่านง่าย และแก้ไขคำผิดโดยไม่ตัดข้อมูลสำคัญออก',
    },
    {
      id: 'text-checklist',
      label: 'แปลงเป็น Checklist',
      fileSuffix: 'Checklist',
      prompt:
        'กรุณาแยกงานและสิ่งที่ต้องดำเนินการทั้งหมดจากเนื้อหานี้ออกมาเป็นรายการ Checklist (`- [ ]`) ในรูปแบบ Markdown แบ่งตามหมวดหมู่หรือความสำคัญ',
    },
  ];
}
