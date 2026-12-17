-- Non-destructive migration: Add nullable date_of_birth column to talent_registrations
-- Zero existing rows are deleted or modified; existing members have date_of_birth = NULL until updated in Talent Hub.
ALTER TABLE talent_registrations
ADD COLUMN IF NOT EXISTS date_of_birth DATE DEFAULT NULL;
