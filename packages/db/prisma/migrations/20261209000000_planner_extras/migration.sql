-- Planner extras: evenings kept free, an assessment's share of the grade, and travel time
-- around a class or event.

-- AlterTable
ALTER TABLE "planner_settings" ADD COLUMN "free_evenings" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
ADD COLUMN "evening_start" TEXT NOT NULL DEFAULT '18:00';

-- AlterTable
ALTER TABLE "assessment" ADD COLUMN "weight_percent" INTEGER;

-- AlterTable
ALTER TABLE "fixed_event" ADD COLUMN "travel_minutes" INTEGER NOT NULL DEFAULT 0;

-- Checks
ALTER TABLE planner_settings
  ADD CONSTRAINT planner_settings_free_evenings CHECK (free_evenings <@ ARRAY[0,1,2,3,4,5,6]),
  ADD CONSTRAINT planner_settings_evening_start CHECK (evening_start ~ '^([01]\d|2[0-3]):[0-5]\d$');
ALTER TABLE assessment ADD CONSTRAINT assessment_weight_percent CHECK (weight_percent IS NULL OR weight_percent BETWEEN 0 AND 100);
ALTER TABLE fixed_event ADD CONSTRAINT fixed_event_travel_minutes CHECK (travel_minutes BETWEEN 0 AND 240);
