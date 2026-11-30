-- Contour des zones de service dessine sur la carte (les zones en cercle restent valables).
ALTER TABLE "service_zones" ADD COLUMN "polygon" JSONB;
