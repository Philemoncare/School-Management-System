-- CreateTable
CREATE TABLE "guardian_messages" (
    "id" TEXT NOT NULL,
    "school_id" TEXT NOT NULL,
    "author_id" TEXT NOT NULL,
    "subject" TEXT,
    "content" TEXT NOT NULL,
    "audience_type" TEXT NOT NULL,
    "audience_meta" JSONB,
    "total_jobs" INTEGER NOT NULL DEFAULT 0,
    "processed_jobs" INTEGER NOT NULL DEFAULT 0,
    "succeeded_jobs" INTEGER NOT NULL DEFAULT 0,
    "failed_jobs" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "guardian_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guardian_message_recipients" (
    "id" TEXT NOT NULL,
    "message_id" TEXT NOT NULL,
    "guardian_id" TEXT,
    "user_id" TEXT,
    "recipient_name" TEXT NOT NULL,
    "phone" TEXT,
    "email" TEXT,
    "channel" "CommunicationChannel" NOT NULL,
    "status" "DeliveryStatus" NOT NULL DEFAULT 'PENDING',
    "provider_ref" TEXT,
    "error_code" TEXT,
    "error_message" TEXT,
    "attempt_count" INTEGER NOT NULL DEFAULT 0,
    "sms_segments" INTEGER,
    "sms_credits_cost" INTEGER,
    "sms_charged_at" TIMESTAMP(3),
    "sent_at" TIMESTAMP(3),
    "delivered_at" TIMESTAMP(3),
    "failed_at" TIMESTAMP(3),

    CONSTRAINT "guardian_message_recipients_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "guardian_messages_school_id_created_at_idx" ON "guardian_messages"("school_id", "created_at");

-- CreateIndex
CREATE INDEX "guardian_message_recipients_message_id_idx" ON "guardian_message_recipients"("message_id");

-- CreateIndex
CREATE INDEX "guardian_message_recipients_provider_ref_idx" ON "guardian_message_recipients"("provider_ref");

-- AddForeignKey
ALTER TABLE "guardian_messages" ADD CONSTRAINT "guardian_messages_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guardian_messages" ADD CONSTRAINT "guardian_messages_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guardian_message_recipients" ADD CONSTRAINT "guardian_message_recipients_guardian_id_fkey" FOREIGN KEY ("guardian_id") REFERENCES "guardians"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guardian_message_recipients" ADD CONSTRAINT "guardian_message_recipients_message_id_fkey" FOREIGN KEY ("message_id") REFERENCES "guardian_messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

