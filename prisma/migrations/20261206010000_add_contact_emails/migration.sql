-- AlterTable
ALTER TABLE "Contact" ADD COLUMN     "emails" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- Backfill: every saved email becomes the contact's main (first) address.
UPDATE "Contact" SET "emails" = ARRAY["email"] WHERE "email" IS NOT NULL;
