CREATE TABLE "FeedbackAttachment" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "ticketId" TEXT NOT NULL REFERENCES "FeedbackTicket"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "fileName" TEXT NOT NULL,
  "contentType" TEXT NOT NULL,
  "storageKey" TEXT NOT NULL
);

CREATE UNIQUE INDEX "FeedbackAttachment_storageKey_key" ON "FeedbackAttachment"("storageKey");
CREATE INDEX "FeedbackAttachment_ticketId_id_idx" ON "FeedbackAttachment"("ticketId", "id");
