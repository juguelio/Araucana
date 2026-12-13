-- CreateEnum
CREATE TYPE "FeedbackTicketStatus" AS ENUM ('NEW', 'IN_REVIEW', 'APPROVED', 'DISMISSED');

-- CreateTable
CREATE TABLE "FeedbackTicket" (
    "id" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "authorName" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "status" "FeedbackTicketStatus" NOT NULL DEFAULT 'NEW',
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FeedbackTicket_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FeedbackComment" (
    "id" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "authorName" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "links" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FeedbackComment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FeedbackImage" (
    "id" TEXT NOT NULL,
    "commentId" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,

    CONSTRAINT "FeedbackImage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FeedbackTicket_updatedAt_id_idx" ON "FeedbackTicket"("updatedAt", "id");

-- CreateIndex
CREATE INDEX "FeedbackTicket_authorId_updatedAt_id_idx" ON "FeedbackTicket"("authorId", "updatedAt", "id");

-- CreateIndex
CREATE INDEX "FeedbackComment_ticketId_createdAt_id_idx" ON "FeedbackComment"("ticketId", "createdAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "FeedbackImage_storageKey_key" ON "FeedbackImage"("storageKey");

-- CreateIndex
CREATE INDEX "FeedbackImage_commentId_id_idx" ON "FeedbackImage"("commentId", "id");

-- AddForeignKey
ALTER TABLE "FeedbackComment" ADD CONSTRAINT "FeedbackComment_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "FeedbackTicket"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeedbackImage" ADD CONSTRAINT "FeedbackImage_commentId_fkey" FOREIGN KEY ("commentId") REFERENCES "FeedbackComment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
