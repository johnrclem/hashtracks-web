-- SWH3 #1823 (#3523): the kennel posted two "SWH3 #1823, Saturday, Dec. 12" posts, the trail and
-- a party. The party post merged last, so the run shows the party's 4 PM start and Queensland Rd
-- address. The adapter now keeps the trail post (foldSameRunPosts), but its text has no
-- "Time:" / "Where:" labels, and merge keeps stored values when a scrape sends none. Set the
-- trail's details from its post: "1:30 PM for 1:50 start", hares Comfort and Frau Farter,
-- "Meet up at Forest Ridge Park: 2100 Old North Carolina 98 HWY, Wake Forest NC".
-- dateUtc: 13:30 America/New_York on 2026-12-12 (EST, UTC-5) = 18:30 UTC, from composeUtcStart.
-- The coordinates belonged to the party address; they are cleared, not guessed.
--
-- DATA-ONLY. Guarded on the stored party values, so a re-run changes nothing.
BEGIN;
SET LOCAL lock_timeout = '5s';

UPDATE "Event"
SET "startTime" = '13:30',
    "dateUtc" = '2026-12-12 18:30:00',
    "locationName" = 'Forest Ridge Park, 2100 Old North Carolina 98 HWY, Wake Forest NC',
    "locationAddress" = 'https://www.google.com/maps/search/?api=1&query=Forest%20Ridge%20Park%2C%202100%20Old%20North%20Carolina%2098%20HWY%2C%20Wake%20Forest%20NC',
    "locationCity" = 'Wake Forest, NC',
    latitude = NULL,
    longitude = NULL,
    "haresText" = COALESCE("haresText", 'Comfort and Frau Farter'),
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmmsf60zh006104jtxc4vvsg7'
  AND date = '2026-12-12 12:00:00'
  AND "startTime" = '16:00'
  AND "locationName" LIKE '3120 Queensland Rd%'
  AND NOT EXISTS (SELECT 1 FROM "EventHare" h WHERE h."eventId" = "Event".id);

COMMIT;
