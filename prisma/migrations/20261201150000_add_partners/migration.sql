-- Partenaires (Flash Business) et leurs prix fixes par quartier d'arrivee.
-- CreateEnum
CREATE TYPE "PartnerStatus" AS ENUM ('pending', 'approved', 'suspended');

-- CreateTable
CREATE TABLE "partners" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "manager_name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "email" TEXT,
    "activity_type" TEXT,
    "address" TEXT NOT NULL,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "status" "PartnerStatus" NOT NULL DEFAULT 'approved',
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "partners_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "partner_tariffs" (
    "id" TEXT NOT NULL,
    "partner_id" TEXT NOT NULL,
    "zone_id" TEXT NOT NULL,
    "price" DECIMAL(10,2) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "partner_tariffs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "partner_tariffs_partner_id_zone_id_key" ON "partner_tariffs"("partner_id", "zone_id");

-- AddForeignKey
ALTER TABLE "partner_tariffs" ADD CONSTRAINT "partner_tariffs_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "partners"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "partner_tariffs" ADD CONSTRAINT "partner_tariffs_zone_id_fkey" FOREIGN KEY ("zone_id") REFERENCES "service_zones"("id") ON DELETE CASCADE ON UPDATE CASCADE;

