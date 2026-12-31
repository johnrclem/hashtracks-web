-- Links two events that are one run posted by two kennels. Refs #4235, #4316, #4365.
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE "JointRun" (
    "eventId" TEXT NOT NULL,
    "jointEventId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dismissedAt" TIMESTAMP(3),

    CONSTRAINT "JointRun_pkey" PRIMARY KEY ("eventId","jointEventId")
);

CREATE INDEX "JointRun_jointEventId_idx" ON "JointRun"("jointEventId");

ALTER TABLE "JointRun" ADD CONSTRAINT "JointRun_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "JointRun" ADD CONSTRAINT "JointRun_jointEventId_fkey" FOREIGN KEY ("jointEventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT;
