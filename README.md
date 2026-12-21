# School Management Platform (ERP SaaS)

A production-grade, multi-tenant School Management and Education ERP SaaS platform.

## Architecture

This project is organized as a **monorepo**:

- `apps/web`: Next.js frontend application.
- `apps/api`: NestJS backend application.
- `packages/`: Shared packages for types, configuration, and validation.
- `docs/`: Comprehensive architectural and API documentation.

## Technology Stack

- **Frontend:** Next.js, TypeScript, Tailwind CSS
- **Backend:** NestJS, TypeScript
- **Database:** PostgreSQL with Prisma ORM
- **Cache & Queue:** Redis, BullMQ
- **Real-time:** Socket.IO
- **Storage:** S3-compatible Object Storage

## Local Development Setup

### Prerequisites

- Node.js (v18+)
- Docker and Docker Compose
- npm (or pnpm/yarn)

### 1. Clone the repository

```bash
git clone <repository-url>
cd school-management-platform
```

### 2. Environment Configuration

Copy the example environment file:

```bash
cp .env.example .env
```

### 3. Start Infrastructure

Run the following command to start PostgreSQL, Redis, and MinIO:

```bash
docker-compose up -d
```

### 4. Install Dependencies

```bash
npm install
```

### 5. Database Initialization

```bash
cd apps/api
npx prisma generate
npx prisma migrate dev --name init
```

### 6. Run Applications

From the root directory:

```bash
# Start all applications
npm run dev

# Or start individually
npm run dev --workspace=@school/web
npm run dev --workspace=@school/api
```

### Local development notes

- **Redis:** BullMQ queues expect Redis at `REDIS_URL` (default `redis://localhost:6379`). Start it before the API (for example with `docker-compose up -d redis`). When Redis is unreachable the API stays up and falls back to inline delivery where supported, but queue-backed jobs are degraded.
- **SMS preview:** If no Arkesel sender ID is registered yet, set `SMS_PROVIDER="console"` in `.env`. Messages are logged in the API console as previews and recorded as not delivered/not charged. Use `SMS_PROVIDER="arkesel"` (the default) once the sender ID is approved.
- **File storage (R2 / S3 / local):** All uploaded binaries are stored through the central `StorageModule` (`apps/api/src/storage`) and the database keeps only asset metadata. Configure `STORAGE_PROVIDER` as `r2` in production (or `s3` for MinIO/S3-compatible, `local` for dev/tests). Browser uploads call `POST /storage/uploads/init`, `PUT` the file directly to the returned presigned URL with only the returned headers, then call `POST /storage/uploads/:assetId/complete`. Private assets are served through short-lived signed URLs; public assets (branding, library covers) use the public bucket + CDN custom domain only when `R2_PUBLIC_BUCKET` and `R2_CDN_BASE_URL` are set. See `.env.example` for all `R2_*`, `S3_*`, `CLOUDFLARE_*` and `STORAGE_*` variables.
  - Verify storage end-to-end against the configured provider: `cd apps/api && node -r ts-node/register/transpile-only scripts/verify-storage.cjs` (run with `STORAGE_PROVIDER=local` for dev; point it at real R2 credentials to test live delivery). The script creates an isolated two-school fixture and tears it down afterwards.

## Repository Structure

```
school-management-platform/
├── apps/
│   ├── web/        # Next.js Frontend
│   └── api/        # NestJS API
├── packages/
│   ├── types/      # Shared TypeScript definitions
│   ├── config/     # Shared configuration (ESLint, Prettier, etc.)
│   ├── validation/ # Shared Zod/Class-validator schemas
│   └── shared/     # Shared utilities
├── docs/           # Architectural Documentation
├── infrastructure/ # Docker & Deployment scripts
└── .env.example    # Template for environment variables
```

## Development Conventions

- **Strict TypeScript:** No `any` types unless absolutely necessary.
- **Modular Design:** Keep business logic within their respective domain modules.
- **Tenancy:** Always ensure `schoolId` is handled in data operations.
- **Security:** Never commit secrets; use environment variables.
- **Testing:** Write unit tests for business logic and integration tests for APIs.
