-- Espace Flash Business : compte de connexion du partenaire + qui paie la livraison.
ALTER TYPE "UserRole" ADD VALUE 'business';

ALTER TABLE "partners" ADD COLUMN "user_id" TEXT;
CREATE UNIQUE INDEX "partners_user_id_key" ON "partners"("user_id");
ALTER TABLE "partners" ADD CONSTRAINT "partners_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "delivery_details" ADD COLUMN "payer" TEXT NOT NULL DEFAULT 'sender';
