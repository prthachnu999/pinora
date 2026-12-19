# Pinora — เก็บไว้ ค้นหาง่าย ไม่หล่นหาย

เว็บแอป **Personal Visual Bookmark & Second Brain** สไตล์ Modern Glassmorphism โทนม่วง-ลาเวนเดอร์ รองรับ **ล็อกอินด้วย Google** และซิงค์ข้อมูลข้ามมือถือ-คอมอัตโนมัติผ่าน Supabase (ฟรี)

## 1. รันใช้งานบนเครื่อง

```bash
npm install
npm run dev
```

เปิดเบราว์เซอร์ไปที่ `http://localhost:5173`

## 2. เปิดใช้งาน "ล็อกอินด้วย Google" และซิงค์ข้ามเครื่อง (ฟรีผ่าน Supabase)

1. สมัครและสร้างโปรเจกต์ฟรีที่ [supabase.com](https://supabase.com)
2. ไปที่ **SQL Editor** → วางโค้ดจากไฟล์ `supabase-schema.sql` แล้วกด **Run** (ทำครั้งเดียว)
3. ตั้งค่า Google Login:
   - ไปที่ **Authentication → Providers → Google** ใน Supabase แล้วเปิดใช้งาน
   - คัดลอก **Callback URL** จากหน้านั้นไปใส่ใน **Authorized redirect URIs** ที่ [Google Cloud Console](https://console.cloud.google.com/apis/credentials) (สร้าง OAuth 2.0 Client ID แบบ Web application)
   - นำ **Client ID** และ **Client Secret** จาก Google มาวางใน Supabase แล้วกด Save
   - ใน Supabase ไปที่ **Authentication → URL Configuration** เพิ่ม `http://localhost:5173` (และลิงก์เว็บจริงของคุณเมื่อ Deploy) ใน **Redirect URLs**
4. สร้างไฟล์ `.env` ในโฟลเดอร์ `D:\MyProject\โน็ต` แล้วใส่ค่าจาก **Project Settings → API**:

```env
VITE_SUPABASE_URL=https://your-project-id.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-public-key
```

5. รีสตาร์ต `npm run dev` แล้วกดปุ่ม **เข้าสู่ระบบด้วย Google** มุมขวาบนได้เลย
