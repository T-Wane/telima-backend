-- Alertes d'urgence (SOS) sauvegardees pour le dashboard admin.
CREATE TABLE "sos_alerts" (
    "id" TEXT NOT NULL,
    "trip_id" TEXT NOT NULL,
    "raised_by" TEXT NOT NULL,
    "lat" DOUBLE PRECISION,
    "lng" DOUBLE PRECISION,
    "message" TEXT,
    "details" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_at" TIMESTAMP(3),
    "resolved_by_id" TEXT,

    CONSTRAINT "sos_alerts_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "sos_alerts_resolved_at_created_at_idx" ON "sos_alerts"("resolved_at", "created_at");
