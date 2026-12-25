# Pinora — Project Guide for AI Assistants

## 1. Overview & 3-Repo Architecture
**Pinora** (`prthachnu999/pinora`) is a personal visual notes, bookmarks, and media boards web app (React + Vite + TypeScript + Tailwind CSS) hosted on **GitHub Pages**, with Supabase sync, Google Drive archiving, and automatic cloud media downloads via the shared **Railway Cloud Media Downloader** backend. No local `.bat` server is required.

| Role | GitHub Repo | Local Path (Windows) | Live URL |
| :--- | :--- | :--- | :--- |
| **Pinora (this repo)** | `prthachnu999/pinora` | `D:\MyProject\pinora` | `https://prthachnu999.github.io/pinora/` |
| **My-Personal-Space (Studio OS V10)** | `prthachnu999/My-Personal-Space` | `D:\MyProject\My-Personal-Space-main` | `https://prthachnu999.github.io/My-Personal-Space/` |
| **Cloud Backend (Railway + Actions)** | `prthachnu999/media-cloud-downloader` (Private) | `D:\MyProject\media-cloud-downloader` | `https://media-cloud-downloader-production.up.railway.app` |

## 2. Cloud Media Downloader Integration
- **Service file:** `src/services/linkPreviewService.ts`
- **Base URL resolution:** Reads build-time `VITE_RAILWAY_MEDIA_API_URL` (injected from GitHub Actions Repository Variable in `.github/workflows/deploy.yml`) with fallback to `localStorage` key `pinora_railway_media_api_url`.
- **Endpoints used:**
  - `POST /info` — Metadata and format inspection fallback (`fetchRailwayMediaInfo`) for SoundCloud, Reddit, Vimeo, Twitch, or blocked social clips.
  - `POST /download` (`target: "drive"`) — Archives media directly to Google Drive (`downloadUrlToDriveViaRailway`), passing `folder`, `drive_access_token`, and `drive_folder_id` (falls back to server-side `rclone` if no token is provided).
  - `POST /download` (`target: "device"`) — Streams media blob to the client (`downloadUrlBlobViaRailway`) and reads `X-Filename` / `Content-Type` headers.
- **Private Vault Encryption Rule:** Never upload unencrypted Private Vault media directly to regular Google Drive folders. Always fetch the blob via `target: "device"`, encrypt it client-side into `.pvault`, and upload only the encrypted file to `Pinora Media > .vault`.

## 3. Environment Variables & Secrets (Names Only — NEVER Commit Values)
| Variable / Secret Name | Where It Is Set | Purpose |
| :--- | :--- | :--- |
| `VITE_RAILWAY_MEDIA_API_URL` | GitHub Actions Variables (`prthachnu999/pinora`) | Points Pinora to the Railway Cloud Media Downloader API at build time. |
| `VITE_KIRITO_MEDIA_API_URL` | Optional Vite env | Overrides the Kirito Media API worker URL for link extraction/proxying. |
| `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` | Optional local `.env` (never commit) | Supabase project URL and publishable key for sync and Edge Functions. |

## 4. Build, Deploy & Maintenance
1. **Local dev:** `npm install` then `npm run dev` (`http://localhost:5173`).
2. **Production deploy:** Commit and push to `origin main`. `.github/workflows/deploy.yml` builds with `VITE_RAILWAY_MEDIA_API_URL` and deploys `./dist` to GitHub Pages automatically.
3. **Backend updates:** Changes to `/info` or `/download` behavior live in `D:\MyProject\media-cloud-downloader\main.py` (auto-deployed on Railway from `main`).

## 5. Security Rules
- **NEVER** commit `.env`, `cookies.txt`, `rclone.conf`, OAuth `client_secret`, or raw access/refresh tokens to Git.
- Keep `supabase/.temp/` ignored in `.gitignore`.
