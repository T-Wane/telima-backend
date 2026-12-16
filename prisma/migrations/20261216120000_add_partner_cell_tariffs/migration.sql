-- Prix des partenaires par case H3 (remplace les prix par zone dessinee a la main).
-- L'ancienne table partner_tariffs est gardee : l'admin peut en reprendre les prix.
-- CreateTable
CREATE TABLE "partner_cell_tariffs" (
    "id" TEXT NOT NULL,
    "partner_id" TEXT NOT NULL,
    "cell" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "price" DECIMAL(10,2) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "partner_cell_tariffs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "partner_cell_tariffs_partner_id_cell_key" ON "partner_cell_tariffs"("partner_id", "cell");

-- AddForeignKey
ALTER TABLE "partner_cell_tariffs" ADD CONSTRAINT "partner_cell_tariffs_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "partners"("id") ON DELETE CASCADE ON UPDATE CASCADE;
