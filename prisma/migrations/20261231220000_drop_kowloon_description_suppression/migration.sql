-- Removes the audit suppression that 20261231200000_club_profile_facts added for Kowloon H3's descriptions.
-- The audit no longer compares an event with rows of a disabled source (#4380), so the false finding it hid is
-- gone, and the row would only hide a real dropped description later. Refs #4303.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- [1]
DELETE FROM "AuditSuppression"
WHERE id = 'sup_4303_kowloon_description' AND "kennelCode" = 'kowloon-h3' AND rule = 'description-dropped';

COMMIT;
