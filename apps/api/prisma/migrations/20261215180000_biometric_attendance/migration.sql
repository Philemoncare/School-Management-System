-- CreateEnum
CREATE TYPE "AttendanceSource" AS ENUM ('MANUAL', 'BIOMETRIC');

-- CreateEnum
CREATE TYPE "BiometricDeviceStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "BiometricEnrollmentStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "BiometricPunchDirection" AS ENUM ('AUTO', 'IN', 'OUT');

-- CreateEnum
CREATE TYPE "BiometricPunchStatus" AS ENUM ('PROCESSED', 'UNMATCHED', 'IGNORED', 'FAILED');

-- AlterTable
ALTER TABLE "schools" ADD COLUMN     "attendance_late_grace_minutes" INTEGER NOT NULL DEFAULT 15,
ADD COLUMN     "attendance_start_time" TEXT DEFAULT '07:30';

-- AlterTable
ALTER TABLE "student_attendance" ADD COLUMN     "biometric_device_id" TEXT,
ADD COLUMN     "biometric_user_id" TEXT,
ADD COLUMN     "biometric_verified_at" TIMESTAMP(3),
ADD COLUMN     "source" "AttendanceSource" NOT NULL DEFAULT 'MANUAL';

-- CreateTable
CREATE TABLE "biometric_devices" (
    "id" TEXT NOT NULL,
    "school_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "serial_number" TEXT NOT NULL,
    "model" TEXT,
    "vendor" TEXT NOT NULL DEFAULT 'ZKTECO',
    "location" TEXT,
    "api_token" TEXT NOT NULL,
    "status" "BiometricDeviceStatus" NOT NULL DEFAULT 'ACTIVE',
    "adms_enabled" BOOLEAN NOT NULL DEFAULT true,
    "late_after_minutes" INTEGER,
    "last_seen_at" TIMESTAMP(3),
    "last_punch_at" TIMESTAMP(3),
    "notes" TEXT,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "biometric_devices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "biometric_enrollments" (
    "id" TEXT NOT NULL,
    "school_id" TEXT NOT NULL,
    "device_id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "device_user_id" TEXT NOT NULL,
    "fingerprint_count" INTEGER NOT NULL DEFAULT 1,
    "status" "BiometricEnrollmentStatus" NOT NULL DEFAULT 'ACTIVE',
    "enrolled_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "biometric_enrollments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "biometric_punches" (
    "id" TEXT NOT NULL,
    "school_id" TEXT NOT NULL,
    "device_id" TEXT NOT NULL,
    "student_id" TEXT,
    "device_user_id" TEXT NOT NULL,
    "punched_at" TIMESTAMP(3) NOT NULL,
    "direction" "BiometricPunchDirection" NOT NULL DEFAULT 'AUTO',
    "verify_type" INTEGER,
    "raw_payload" JSONB,
    "status" "BiometricPunchStatus" NOT NULL DEFAULT 'PROCESSED',
    "attendance_record_id" TEXT,
    "message" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "biometric_punches_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "biometric_devices_serial_number_key" ON "biometric_devices"("serial_number");

-- CreateIndex
CREATE UNIQUE INDEX "biometric_devices_api_token_key" ON "biometric_devices"("api_token");

-- CreateIndex
CREATE INDEX "biometric_devices_school_id_status_idx" ON "biometric_devices"("school_id", "status");

-- CreateIndex
CREATE INDEX "biometric_enrollments_school_id_student_id_idx" ON "biometric_enrollments"("school_id", "student_id");

-- CreateIndex
CREATE UNIQUE INDEX "biometric_enrollments_device_id_device_user_id_key" ON "biometric_enrollments"("device_id", "device_user_id");

-- CreateIndex
CREATE UNIQUE INDEX "biometric_enrollments_device_id_student_id_key" ON "biometric_enrollments"("device_id", "student_id");

-- CreateIndex
CREATE INDEX "biometric_punches_school_id_punched_at_idx" ON "biometric_punches"("school_id", "punched_at");

-- CreateIndex
CREATE INDEX "biometric_punches_status_idx" ON "biometric_punches"("status");

-- CreateIndex
CREATE UNIQUE INDEX "biometric_punches_device_id_device_user_id_punched_at_key" ON "biometric_punches"("device_id", "device_user_id", "punched_at");

-- CreateIndex
CREATE INDEX "student_attendance_school_id_source_idx" ON "student_attendance"("school_id", "source");

-- AddForeignKey
ALTER TABLE "student_attendance" ADD CONSTRAINT "student_attendance_biometric_device_id_fkey" FOREIGN KEY ("biometric_device_id") REFERENCES "biometric_devices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "biometric_devices" ADD CONSTRAINT "biometric_devices_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "biometric_enrollments" ADD CONSTRAINT "biometric_enrollments_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "biometric_devices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "biometric_enrollments" ADD CONSTRAINT "biometric_enrollments_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "biometric_enrollments" ADD CONSTRAINT "biometric_enrollments_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "biometric_punches" ADD CONSTRAINT "biometric_punches_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "biometric_devices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "biometric_punches" ADD CONSTRAINT "biometric_punches_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "biometric_punches" ADD CONSTRAINT "biometric_punches_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE SET NULL ON UPDATE CASCADE;
