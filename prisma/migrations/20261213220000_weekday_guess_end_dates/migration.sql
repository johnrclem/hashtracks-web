-- Repair 59 events whose end date was guessed from a weekday that isn't part of the event.
--
-- When a source gives no last day, merge guesses it from the weekdays in the description
-- (src/pipeline/venue-weekend.ts). The old rule took the furthest weekday within four days, so a rego
-- deadline or "bring sun screen" became the last day. The rule is fixed in the same PR, but a scrape
-- that finds no end date keeps the stored one, so these rows need clearing by hand.
--
-- Every row was read against its event text. 54 are one-day events (end date cleared) and 5 are real
-- weekends that end on Sunday.
--
-- DATA-ONLY. Each row is guarded on the event's date and the wrong end date, so a re-run, or a row
-- somebody has corrected since, changes nothing.
BEGIN;
SET LOCAL lock_timeout = '5s';

UPDATE "Event" e
SET "endDate" = fix.new_end::date + time '12:00', "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (
  VALUES
    -- id, event date, wrong end date, right end date (NULL: ends the day it starts)
    -- 1. Deadlines, other weeks' trails, the day after a Sunday run, and the word "sun": single-day runs.
    ('cmoeizhp100exmahnoh7d9j9q', '2017-04-22', '2017-04-24', NULL), -- bmh3-tx 189: car park in use on Monday morning
    ('cmmtj9y44000a04l5xojbqk2b', '2026-01-17', '2026-01-18', NULL), -- bmh3-tx 417: "after the sun gets low"
    ('cmx41cnc300clvehneru9rwuf', '2013-02-17', '2013-02-18', NULL), -- bsh3-ch 227: carnival starts "on the Monday morning"
    ('cmw42bw65006jl1hnpjpypp6o', '2016-11-29', '2016-12-03', NULL), -- dh3-oh 1216: Tuesday evening run
    ('cmw42dkrh00iyl1hn63q8ss8k', '2023-07-08', '2023-07-12', NULL), -- dh3-oh: one-day option; registration until Wednesday July 5
    ('cmngeuwmk001304jstwlb0aiz', '2026-05-16', '2026-05-20', NULL), -- dh3-tx 1224: regos close on Wednesday 5/13
    ('cmqzkhzoo01iq5chnx5o0ussh', '2023-04-29', '2023-05-02', NULL), -- dst-h3 700: "a Tuesday falls on a Saturday"
    ('cmqzkjpeq01uu5chna3s2qhgc', '2025-05-10', '2025-05-13', NULL), -- dst-h3 800: "a Tuesday falls on a Saturday"
    ('cmw44uzq800hcs2hn5eh0xnc7', '2021-07-18', '2021-07-22', NULL), -- eh3-or 1603: pay by Thursday; Sunday start
    ('cmqzkxws0021coshn5p5g93ga', '2022-02-02', '2022-02-03', NULL), -- h4-tx: moved from Thursday to Wednesday
    ('cmpn0h5ra01ee04jr2rjdlcho', '2021-05-30', '2021-06-03', NULL), -- lbh3: "heading back to Thursday nights"
    ('cmn0tjm7k00m604k4yimxo936', '2019-03-27', '2019-03-30', NULL), -- nbh3-wa 361: Wednesday evening run
    ('cmpsm7aii00yc0whn2mzzx3x5', '2020-07-12', '2020-07-13', NULL), -- nvhhh 1649: "another Monday trail on Sunday"
    ('cmq47epgr005qwuhny5fxkfqw', '2013-02-17', '2013-02-18', NULL), -- pgh-h3 1556: "off work on Monday"
    ('cmq47g2y200eawuhnrh1rtofd', '2015-06-02', '2015-06-04', NULL), -- pgh-h3: Tuesday evening run; "volunteered on Thursday"
    ('cmq47jcmv010cwuhnevhugbki', '2021-06-27', '2021-06-28', NULL), -- pgh-h3 1972: "across the Mon"
    ('cmq47k83u0166wuhndqf4zr7x', '2023-03-12', '2023-03-13', NULL), -- pgh-h3 2061: coworkers on Monday morning
    ('cmq47kg8t017owuhnmr40du31', '2023-08-20', '2023-08-24', NULL), -- pgh-h3 2084: "last Thursday evening"
    ('cmny3farr000204ky8f2vzgvm', '2026-09-06', '2026-09-10', NULL), -- pormeh3: for people who can't make the Thursday trail
    ('cmpng1or1006tzqhne8lsbpoa', '2014-09-12', '2014-09-14', NULL), -- sh3-wa: "in the sun"
    ('cmohotcto00idnehnrcd1soa8', '2026-08-14', '2026-08-17', NULL), -- sh3-wa: Friday happy hour; "Monday I put out a call"
    ('cmqzl5mhy00bn5vhn4rp67vi3', '2025-10-05', '2025-10-06', NULL), -- twh3-tw 2626: the following Monday is a holiday
    ('cmqzl5n1700bv5vhnbpyrx506', '2025-11-09', '2025-11-10', NULL), -- twh3-tw 2631: "work on Monday"
    ('cmpyl04mx003z3dhnamk5oah7', '2023-08-05', '2023-08-06', NULL), -- vth3 34: "sun protection"
    ('cmpyl04ds003x3dhn0l2tomzy', '2023-09-02', '2023-09-03', NULL), -- vth3 35: "sun protection"
    ('cmpykznim000a3dhn9xmfkwcc', '2026-08-01', '2026-08-02', NULL), -- vth3 98: "sun spray"
    ('cmw4a4qcp005rx4hnsvq8kcs8', '2011-04-07', '2011-04-08', NULL), -- zh3: Thursday pre-lube; a quiz on Friday
    ('cmw4a8kqr017rx4hnq1l737zd', '2018-09-16', '2018-09-20', NULL), -- zh3 1149: sign up by Tuesday 11th
    ('cmw4a9kbw01h1x4hnx4q02w1v', '2020-09-20', '2020-09-24', NULL), -- zh3 1294: cancelled Sunday run
    -- 2. The event text has been corrected since, but a scrape never clears a stored end date. Amsterdam's
    --    old text ran on into the next events on the page.
    ('cmon1jydx000a04lbhfo7e2x0', '2026-06-13', '2026-06-14', NULL), -- ah3-nl 1484: later runs on the same page
    ('cmnev4h5m001y04l83716gdbm', '2026-06-28', '2026-06-28', NULL), -- ah3-nl 1486: same; guessed while the page also listed it on June 27
    ('cmoblyuy2000504jr07uey2l8', '2026-07-04', '2026-07-07', NULL), -- ah3-nl 1487: same
    ('cmnufcejt000i04jrl4w8aljt', '2026-07-19', '2026-07-12', NULL), -- ah3-nl 1488: same; guessed while the page also listed it on July 11
    ('cmnufceuy000k04jr9smd2oa2', '2026-07-24', '2026-07-25', NULL), -- ah3-nl 1490: same; Canal Hash is its own event
    ('cmnufcezf000m04jr9v5ld9y7', '2026-07-25', '2026-07-26', NULL), -- ah3-nl 1490: same; the hangover run is its own event
    ('cmnufcfay000q04jrjevp2a76', '2026-08-01', '2026-08-02', NULL), -- ah3-nl 1492: same
    ('cmph1szr600l704i8s020owdy', '2026-08-15', '2026-08-16', NULL), -- ah3-nl 1494: same
    ('cmqs7cxln001n04jo5dtnctl4', '2026-07-12', '2026-07-16', NULL), -- phuket-pooying 417: Sunday run laid on Thursday
    ('cmm8two4v001404l5mrb8almr', '2026-05-09', '2026-05-10', NULL), -- savh3: "sun screen"
    ('cmm8two6x001804l5dmrq7amh', '2026-05-16', '2026-05-17', NULL), -- savh3 1332: "sun screen"
    -- 3. One-evening events that mention the Saturday or Sunday after them.
    ('cmogwriom002104lag2ax1nng', '2025-08-08', '2025-08-10', NULL), -- dh4: Friday 5 pm; the festival lasts until Sunday
    ('cmqzkqe4s00auoshne2gdtedj', '2017-11-18', '2017-11-19', NULL), -- h4-tx: Saturday picnic, "Not a Campout"
    ('cmwe3ttwx00718chn6gfepxse', '2024-02-10', '2024-02-11', NULL), -- hellgate-h3: Saturday drinking practice
    ('cmpn0cw5900l705jrje8qc1lz', '2013-02-02', '2013-02-03', NULL), -- lbh3: Saturday, the night before Super Bowl Sunday
    ('cmq9t7lhb00f4srhnszo5kh5c', '2018-08-24', '2018-08-25', NULL), -- phh-hi: Friday social; Saturday's run is its own event
    ('cmpngrew700lafwhnlsptyr01', '2013-10-04', '2013-10-06', NULL), -- sh3-wa: Friday 4 to 10 pm at a weekend beer festival
    ('cmohotffe00jjnehngznfqqki', '2026-11-27', '2026-11-28', NULL), -- sh3-wa: Friday happy hour; a birthday on Saturday
    ('cmlk10hl500hr04la61rynlxx', '2024-05-18', '2024-05-19', NULL), -- summit 2282: Saturday run; races on Sunday
    ('cmqzlqs89003n6thnfokv2dhs', '2012-03-17', '2012-03-18', NULL), -- svh3: Saturday evening; a run in the East Bay on Sunday
    ('cmqzl55uo005d5vhnvrgrceit', '2023-08-11', '2023-08-13', NULL), -- twh3-tw: Friday bash; the weekend's runs are their own events
    ('cmpyl08hr004v3dhn7tjd9axx', '2022-12-31', '2023-01-01', NULL), -- vth3 23: New Year's Eve crawl; another kennel's run on Sunday
    ('cmpykzv3u001v3dhneg6itdsc', '2025-04-19', '2025-04-20', NULL), -- vth3 67: "sit on their couches all day Sunday"
    ('cmw4a5h4100dlx4hnosu85ema', '2012-10-05', '2012-10-06', NULL), -- zh3: Friday pub social
    ('cmw4a5j4x00e7x4hnegabyk3q', '2012-11-02', '2012-11-03', NULL), -- zh3 708: Friday run; the Saturday run is its own event
    -- 4. Real weekends with the last day too late: they end on Sunday.
    ('cmn9381hd001204l8rz61jx8f', '2025-05-24', '2025-05-28', '2025-05-25'), -- ah3-hi 1786: Friday May 23 to Sunday May 25; site reserved until Wednesday
    ('cmwsqn4r0002t07l8367d5uyd', '2026-11-28', '2026-12-02', '2026-11-29'), -- jhav-h3 2109: schedule runs Wednesday to Sunday
    ('cmq47ev4l006owuhn3z0wu17f', '2013-05-11', '2013-05-15', '2013-05-12'), -- pgh-h3 1568: weekend ends Sunday
    ('cmq47jm6v0124wuhn9t20dsnq', '2022-01-08', '2022-01-12', '2022-01-09'), -- pgh-h3 2000: "events Wednesday through Sunday"
    ('cmpngr5zt00jqfwhntogrx9ru', '2013-08-09', '2013-08-12', '2013-08-11') -- sh3-wa 699: "take Monday off of work"
) AS fix(id, event_date, old_end, new_end)
WHERE e.id = fix.id
  AND e.date::date = fix.event_date::date
  AND e."endDate"::date = fix.old_end::date;

COMMIT;
