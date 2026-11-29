-- Which logistics world (נשקיה / אפסנאות) a user may work in. Existing users keep the armory and gain nothing new.
ALTER TABLE "users" ADD COLUMN "armory_access" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "users" ADD COLUMN "quartermaster_access" BOOLEAN NOT NULL DEFAULT false;
