-- Teacher profile photo + extra duties assigned by the school.

ALTER TABLE "teachers" ADD COLUMN "photo_url" TEXT;

CREATE TABLE "teacher_duties" (
    "id" TEXT NOT NULL,
    "school_id" TEXT NOT NULL,
    "teacher_id" TEXT NOT NULL,
    "duty" TEXT NOT NULL,
    "assigned_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "teacher_duties_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "teacher_duties_teacher_id_duty_key" ON "teacher_duties"("teacher_id", "duty");
CREATE INDEX "teacher_duties_school_id_idx" ON "teacher_duties"("school_id");

ALTER TABLE "teacher_duties"
    ADD CONSTRAINT "teacher_duties_school_id_fkey"
    FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "teacher_duties"
    ADD CONSTRAINT "teacher_duties_teacher_id_fkey"
    FOREIGN KEY ("teacher_id") REFERENCES "teachers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
