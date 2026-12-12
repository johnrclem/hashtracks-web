-- Point 154 events at the post that replaced their dead source link. Follow-up to #3486.
--
-- Until #3486 (2026-12-12), when a source republished a run at a new URL, merge kept the old URL as
-- Event.sourceUrl and filed the new one as an EventLink. #3486 stops new cases, but it can't heal
-- these rows: each source has already emitted the new URL for the event, which its move check
-- reads as "not a move". 33 of the 154 events are upcoming (from 2026-12-12).
--
-- Every row was checked one by one on 2026-12-12. A row is here only when:
--   * one source alone emitted the stored URL, and its latest RawEvent for the event has the new one;
--   * the old URL is dead: deleted or 404 in the Calendar API, HTTP 404, a redirect that lands on the
--     new URL, or an error page (5 IndyScent "volunteer to hare" action links; 3 were tested);
--   * the new URL opens for a logged-out visitor, belongs to no other event, and is the same run:
--     same run number, title or calendar series, or the title the event already shows. Calendar
--     entries are on the event's date.
--
-- Left out: OFH3 #404 (#3483), Tidewater (#3530), cancelled events, Big Hump (its rebuilt site needs
-- its own repair), and 202 events whose new link is a repeating Google Calendar entry that sends a
-- logged-out visitor to Google's sign-in page. Unmoved, live repeating entries on those calendars can
-- do the same, so the links may be fine, but they can't be shown to open.
--
-- DATA-ONLY. Each statement moves sourceUrl, guarded on the event id and the old URL, and deletes the
-- source's own EventLink to the new URL only for the events it moved (the hareline side panel would
-- show it as a second, identical link). A re-run changes nothing.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Google Calendar entries (105 events) ----------------------------------
WITH v(id, source_id, old_url, new_url) AS (VALUES
  -- ABQ H3 Google Calendar (4)
  ('cmngf79r2001c08mgfr5zk8rg', 'cmngf1wqo000hfnhn1ta3pyrm', 'https://www.google.com/calendar/event?eid=dTg0bDhyNjlzaGhnNGZucG11Mmg5YmgwODQgajE5Z2c1dmVrYWJrOTRpOHNuM3BlODkyZ2tAZw', 'https://www.google.com/calendar/event?eid=MGZ2MWp1OGllZjBuYTh0cTEwYjh1N3FvbXAgajE5Z2c1dmVrYWJrOTRpOHNuM3BlODkyZ2tAZw'),
  ('cmorzji16003h04juz49yjwlx', 'cmngf1wqo000hfnhn1ta3pyrm', 'https://www.google.com/calendar/event?eid=N2Y1NHRoaWZpazk5Y29mdTZpaTcwZzh0cWwgajE5Z2c1dmVrYWJrOTRpOHNuM3BlODkyZ2tAZw', 'https://www.google.com/calendar/event?eid=OXZ0YWpsc3N1NjBiazB1MHY3MDMzM21pb2MgajE5Z2c1dmVrYWJrOTRpOHNuM3BlODkyZ2tAZw'),
  ('cmprcmpet002l04jumk57o2o3', 'cmngf1wqo000hfnhn1ta3pyrm', 'https://www.google.com/calendar/event?eid=MWplODZpY3N2Y2tzZ3M1Y2Z1ZXNvbW1tNWQgajE5Z2c1dmVrYWJrOTRpOHNuM3BlODkyZ2tAZw', 'https://www.google.com/calendar/event?eid=MzczMGpoamQxb2sxa2FzYnEzNDhlZjZpcW0gajE5Z2c1dmVrYWJrOTRpOHNuM3BlODkyZ2tAZw'),
  ('cmre1yhcw004m04ldhx8jbbwo', 'cmngf1wqo000hfnhn1ta3pyrm', 'https://www.google.com/calendar/event?eid=M2VsNjhrdmF2c2FjY2kxYmtxYWZybWVjbGwgajE5Z2c1dmVrYWJrOTRpOHNuM3BlODkyZ2tAZw', 'https://www.google.com/calendar/event?eid=YTFsOTA1YjQ1cTI4czNsdGV1MGd1cWFrYzQgajE5Z2c1dmVrYWJrOTRpOHNuM3BlODkyZ2tAZw'),
  -- Aloha H3 Google Calendar (3)
  ('cmn938j4b007104l8oveziixd', 'cmn6k231a000lggm9uwrx814b', 'https://www.google.com/calendar/event?eid=NnNzajZlMzY2a28zYWJiMTZjcjNnYjlrNmxpamliOW83MWkzZ2I5bmNsaWowYzlpY2dzMzZjMW5jZ18yMDI2MDQwMlQwNDAwMDBaIGFsb2hhaGhoQG0', 'https://www.google.com/calendar/event?eid=ajcycXFtZTA3bDE2MnZtajlsOXE5ZXVjajggYWxvaGFoaGhAbQ'),
  ('cmu4vxdvz001x04lgl9j7xdwj', 'cmn6k231a000lggm9uwrx814b', 'https://www.google.com/calendar/event?eid=ZDFoMmdjY2JyODJrMmthcjY5ajYzanM4M28gYWxvaGFoaGhAbQ', 'https://www.google.com/calendar/event?eid=c2RobDBiNnM0cWJwbDFxZ3BuYTI2Mm1xMTQgYWxvaGFoaGhAbQ'),
  ('cmn938l5j008r04l8i0d698at', 'cmn6k231a000lggm9uwrx814b', 'https://www.google.com/calendar/event?eid=NnNzajZlMzY2a28zYWJiMTZjcjNnYjlrNmxpamliOW83MWkzZ2I5bmNsaWowYzlpY2dzMzZjMW5jZ18yMDI2MDkyNFQwNDAwMDBaIGFsb2hhaGhoQG0', 'https://www.google.com/calendar/event?eid=MDY4MzhmY2ZsNDVzNXAwbGp0NTZubXY5bDkgYWxvaGFoaGhAbQ'),
  -- BFM Google Calendar (4)
  ('cmnnqhdkp001o04l14wpzhmg5', 'cmljzspv9001pvam99y9ff5m5', 'https://www.google.com/calendar/event?eid=NHU2M2dpZGprMHVvOTduODhpMjgwa2x1NmFfMjAyNjA4MDhUMTkwMDAwWiBiZm1oYXNoQG0', 'https://www.google.com/calendar/event?eid=MW8zazVkNmZlcWRwYTA3MGp0dmRybzQwZHMgYmZtaGFzaEBt'),
  ('cmnnqhdmk001q04l111bu6a9r', 'cmljzspv9001pvam99y9ff5m5', 'https://www.google.com/calendar/event?eid=NjJrMjhzaGoxdjNmYjZ0N3M3ZHY5M2VkYTZfMjAyNjA4MjJUMTkwMDAwWiBiZm1oYXNoQG0', 'https://www.google.com/calendar/event?eid=MGZzZjZ0MTVzaHR0bm04c2Nvb2c5aWxkMm8gYmZtaGFzaEBt'),
  ('cmnnqhdq8001u04l1n4yymi5s', 'cmljzspv9001pvam99y9ff5m5', 'https://www.google.com/calendar/event?eid=NjJrMjhzaGoxdjNmYjZ0N3M3ZHY5M2VkYTZfMjAyNjA5MjZUMTkwMDAwWiBiZm1oYXNoQG0', 'https://www.google.com/calendar/event?eid=dDVkYjg5dWVoZXNlNXZpbGg2Y29mcTY5ZWcgYmZtaGFzaEBt'),
  ('cmnnqhe5u002a04l1w9o7istu', 'cmljzspv9001pvam99y9ff5m5', 'https://www.google.com/calendar/event?eid=NjJrMjhzaGoxdjNmYjZ0N3M3ZHY5M2VkYTZfMjAyNzAxMjNUMjAwMDAwWiBiZm1oYXNoQG0', 'https://www.google.com/calendar/event?eid=amMxa2xvdXVsZDdhdXFkNXFjZXNjdG8yNG8gYmZtaGFzaEBt'),
  -- Boston Hash Calendar (2)
  ('cmtc2gbfq004304lb8qo11tqj', 'cmleho5fo002o9cm9w64szgr6', 'https://www.google.com/calendar/event?eid=MzhudmFjZGY1aXByMWpkcnZsbGxwdHFtdmkgYm9zdG9uaGFzaEBt', 'https://www.google.com/calendar/event?eid=YzlpM2lwMzRjY29tNGI5aTZzbzNpYjlrNm9wbWFiOXA2NHFqOGI5cGM1aDNnZTMyNnRoM2djMWk2NCBib3N0b25oYXNoQG0'),
  ('cmvfssczk004004igi0mocu0x', 'cmleho5fo002o9cm9w64szgr6', 'https://www.google.com/calendar/event?eid=ZGQxcGpxcmtvNGJwOWFsMnN1MzduNW9tdDAgYm9zdG9uaGFzaEBt', 'https://www.google.com/calendar/event?eid=ODMwNDRjZXAzdnN2ZW0zbTVxcTRwYnUyZW8gYm9zdG9uaGFzaEBt'),
  -- Capital Hash Calendar (1)
  ('cmqqcyu3h003304jycvvoiutv', 'cmnrkk5t2001drfhntlwipbjw', 'https://www.google.com/calendar/event?eid=NWk4ZWtjcmVtZjBvYTJpcXZkZTlpM3ZhaDkgaTVqb3E3MWl0YWRxZjQxbmpobTFpdjB2ZWNAZw', 'https://www.google.com/calendar/event?eid=N3E1djAyanJmb3E1cTA4YXY2b2NrODBqYzAgaTVqb3E3MWl0YWRxZjQxbmpobTFpdjB2ZWNAZw'),
  -- Colorado Springs H3 Calendar (1)
  ('cmnot29zr000904l86nuta0nx', 'cmn0w1bce0019k0m97wdy69nu', 'https://www.google.com/calendar/event?eid=M2hsdm10bXU2cjdpa2Q2dHJwdjM5ZnNkY2UgY3NwcmluZ3NoM0Bt', 'https://www.google.com/calendar/event?eid=NTMwdGtmZDdoMWR0cmYzZDg5bnR1cTA4bGggY3NwcmluZ3NoM0Bt'),
  -- Corpus Christi H3 Calendar (1)
  ('cmmqbep6b006b04l2sl3blfn7', 'cmmqb687f0025uom9kdh0s97f', 'https://www.google.com/calendar/event?eid=OWg3YTV2ZzZhdWdhNTlwcTNjdGhjOTd2bG9fMjAyNjA4MDhUMTkwMDAwWiBjMmgzaGFzaEBt', 'https://www.google.com/calendar/event?eid=MGw2dDA4cHFjNDlhcGFnNW5sZW92a2FpcmxfMjAyNjA4MDhUMjEwMDAwWiBjMmgzaGFzaEBt'),
  -- DH4 Google Calendar (22)
  ('cmogwrnhe003n04lad57du41c', 'cmmukn7wb001l4km910us6hxz', 'https://www.google.com/calendar/event?eid=NWFpc2UzN3BvamlyNjJnamJmMDcxc2Y4b29fMjAyNjAzMjhUMTkwMDAwWiBkaDRjYWxlbmRhckBt', 'https://www.google.com/calendar/event?eid=NWFpc2UzN3BvamlyNjJnamJmMDcxc2Y4b29fMjAyNjAzMjhUMjAwMDAwWiBkaDRjYWxlbmRhckBt'),
  ('cmogwrnua003r04la4sfv1ciq', 'cmmukn7wb001l4km910us6hxz', 'https://www.google.com/calendar/event?eid=NWFpc2UzN3BvamlyNjJnamJmMDcxc2Y4b29fMjAyNjA0MTFUMTkwMDAwWiBkaDRjYWxlbmRhckBt', 'https://www.google.com/calendar/event?eid=YWJwb3Zha3Rrc2gzMWI3MWlybHYzY25jbjAgZGg0Y2FsZW5kYXJAbQ'),
  ('cmogwro0j003t04lakjcy6lxi', 'cmmukn7wb001l4km910us6hxz', 'https://www.google.com/calendar/event?eid=NWFpc2UzN3BvamlyNjJnamJmMDcxc2Y4b29fMjAyNjA0MjVUMTkwMDAwWiBkaDRjYWxlbmRhckBt', 'https://www.google.com/calendar/event?eid=NWFpc2UzN3BvamlyNjJnamJmMDcxc2Y4b29fMjAyNjA0MjVUMjAwMDAwWiBkaDRjYWxlbmRhckBt'),
  ('cmogwro5d003x04lacb8milvi', 'cmmukn7wb001l4km910us6hxz', 'https://www.google.com/calendar/event?eid=NWFpc2UzN3BvamlyNjJnamJmMDcxc2Y4b29fMjAyNjA1MDlUMTkwMDAwWiBkaDRjYWxlbmRhckBt', 'https://www.google.com/calendar/event?eid=NWFpc2UzN3BvamlyNjJnamJmMDcxc2Y4b29fMjAyNjA1MDlUMjAwMDAwWiBkaDRjYWxlbmRhckBt'),
  ('cmogwro67003z04lae6hwsdaa', 'cmmukn7wb001l4km910us6hxz', 'https://www.google.com/calendar/event?eid=NWFpc2UzN3BvamlyNjJnamJmMDcxc2Y4b29fMjAyNjA1MjNUMTkwMDAwWiBkaDRjYWxlbmRhckBt', 'https://www.google.com/calendar/event?eid=NWFpc2UzN3BvamlyNjJnamJmMDcxc2Y4b29fMjAyNjA1MjNUMjAwMDAwWiBkaDRjYWxlbmRhckBt'),
  ('cmogwrp6v004s04laxzcwqvkw', 'cmmukn7wb001l4km910us6hxz', 'https://www.google.com/calendar/event?eid=NWFpc2UzN3BvamlyNjJnamJmMDcxc2Y4b29fMjAyNjA5MTJUMTkwMDAwWiBkaDRjYWxlbmRhckBt', 'https://www.google.com/calendar/event?eid=NWFpc2UzN3BvamlyNjJnamJmMDcxc2Y4b29fMjAyNjA5MTJUMjAwMDAwWiBkaDRjYWxlbmRhckBt'),
  ('cmogwrp7o004u04la7hdeupyt', 'cmmukn7wb001l4km910us6hxz', 'https://www.google.com/calendar/event?eid=NWFpc2UzN3BvamlyNjJnamJmMDcxc2Y4b29fMjAyNjA5MjZUMTkwMDAwWiBkaDRjYWxlbmRhckBt', 'https://www.google.com/calendar/event?eid=NWFpc2UzN3BvamlyNjJnamJmMDcxc2Y4b29fMjAyNjA5MjZUMjAwMDAwWiBkaDRjYWxlbmRhckBt'),
  ('cmogwrp8j004w04la7g2u49ec', 'cmmukn7wb001l4km910us6hxz', 'https://www.google.com/calendar/event?eid=NWFpc2UzN3BvamlyNjJnamJmMDcxc2Y4b29fMjAyNjEwMTBUMTkwMDAwWiBkaDRjYWxlbmRhckBt', 'https://www.google.com/calendar/event?eid=NWFpc2UzN3BvamlyNjJnamJmMDcxc2Y4b29fMjAyNjEwMTBUMjAwMDAwWiBkaDRjYWxlbmRhckBt'),
  ('cmogwrp9g004y04lab0zm9rcw', 'cmmukn7wb001l4km910us6hxz', 'https://www.google.com/calendar/event?eid=NWFpc2UzN3BvamlyNjJnamJmMDcxc2Y4b29fMjAyNjEwMjRUMTkwMDAwWiBkaDRjYWxlbmRhckBt', 'https://www.google.com/calendar/event?eid=NWFpc2UzN3BvamlyNjJnamJmMDcxc2Y4b29fMjAyNjEwMjRUMjAwMDAwWiBkaDRjYWxlbmRhckBt'),
  ('cmogwrpb6005204laeo6e218u', 'cmmukn7wb001l4km910us6hxz', 'https://www.google.com/calendar/event?eid=NWFpc2UzN3BvamlyNjJnamJmMDcxc2Y4b29fMjAyNjExMDdUMjAwMDAwWiBkaDRjYWxlbmRhckBt', 'https://www.google.com/calendar/event?eid=NWFpc2UzN3BvamlyNjJnamJmMDcxc2Y4b29fMjAyNjExMDdUMjEwMDAwWiBkaDRjYWxlbmRhckBt'),
  ('cmogwrpc1005404la907z4ptl', 'cmmukn7wb001l4km910us6hxz', 'https://www.google.com/calendar/event?eid=NWFpc2UzN3BvamlyNjJnamJmMDcxc2Y4b29fMjAyNjExMjFUMjAwMDAwWiBkaDRjYWxlbmRhckBt', 'https://www.google.com/calendar/event?eid=NWFpc2UzN3BvamlyNjJnamJmMDcxc2Y4b29fMjAyNjExMjFUMjEwMDAwWiBkaDRjYWxlbmRhckBt'),
  ('cmogwrpdr005804lalu7f7h9s', 'cmmukn7wb001l4km910us6hxz', 'https://www.google.com/calendar/event?eid=NWFpc2UzN3BvamlyNjJnamJmMDcxc2Y4b29fMjAyNjEyMDVUMjAwMDAwWiBkaDRjYWxlbmRhckBt', 'https://www.google.com/calendar/event?eid=NWdqajZtcWwwNzc2ZWZjMjBxdWN1NnA4cGsgZGg0Y2FsZW5kYXJAbQ'),
  ('cmogwrpem005a04lazjehunt5', 'cmmukn7wb001l4km910us6hxz', 'https://www.google.com/calendar/event?eid=NWFpc2UzN3BvamlyNjJnamJmMDcxc2Y4b29fMjAyNjEyMTlUMjAwMDAwWiBkaDRjYWxlbmRhckBt', 'https://www.google.com/calendar/event?eid=MWppczd2cHBrbnA5YmlqaGZvaDNqMXJiN2VfMjAyNjEyMTlUMjAwMDAwWiBkaDRjYWxlbmRhckBt'),
  ('cmogwrpgb005e04la5gpw2oj6', 'cmmukn7wb001l4km910us6hxz', 'https://www.google.com/calendar/event?eid=NWFpc2UzN3BvamlyNjJnamJmMDcxc2Y4b29fMjAyNzAxMDJUMjAwMDAwWiBkaDRjYWxlbmRhckBt', 'https://www.google.com/calendar/event?eid=MWppczd2cHBrbnA5YmlqaGZvaDNqMXJiN2VfMjAyNzAxMDJUMjAwMDAwWiBkaDRjYWxlbmRhckBt'),
  ('cmogwrph5005g04lak6459isy', 'cmmukn7wb001l4km910us6hxz', 'https://www.google.com/calendar/event?eid=NWFpc2UzN3BvamlyNjJnamJmMDcxc2Y4b29fMjAyNzAxMTZUMjAwMDAwWiBkaDRjYWxlbmRhckBt', 'https://www.google.com/calendar/event?eid=MWppczd2cHBrbnA5YmlqaGZvaDNqMXJiN2VfMjAyNzAxMTZUMjAwMDAwWiBkaDRjYWxlbmRhckBt'),
  ('cmogwrphx005i04lacannxnw6', 'cmmukn7wb001l4km910us6hxz', 'https://www.google.com/calendar/event?eid=NWFpc2UzN3BvamlyNjJnamJmMDcxc2Y4b29fMjAyNzAxMzBUMjAwMDAwWiBkaDRjYWxlbmRhckBt', 'https://www.google.com/calendar/event?eid=MWppczd2cHBrbnA5YmlqaGZvaDNqMXJiN2VfMjAyNzAxMzBUMjAwMDAwWiBkaDRjYWxlbmRhckBt'),
  ('cmogwrpir005k04la02fgbaxt', 'cmmukn7wb001l4km910us6hxz', 'https://www.google.com/calendar/event?eid=NWFpc2UzN3BvamlyNjJnamJmMDcxc2Y4b29fMjAyNzAyMTNUMjAwMDAwWiBkaDRjYWxlbmRhckBt', 'https://www.google.com/calendar/event?eid=MWppczd2cHBrbnA5YmlqaGZvaDNqMXJiN2VfMjAyNzAyMTNUMjAwMDAwWiBkaDRjYWxlbmRhckBt'),
  ('cmogwrpjk005m04lai8r948p7', 'cmmukn7wb001l4km910us6hxz', 'https://www.google.com/calendar/event?eid=NWFpc2UzN3BvamlyNjJnamJmMDcxc2Y4b29fMjAyNzAyMjdUMjAwMDAwWiBkaDRjYWxlbmRhckBt', 'https://www.google.com/calendar/event?eid=MWppczd2cHBrbnA5YmlqaGZvaDNqMXJiN2VfMjAyNzAyMjdUMjAwMDAwWiBkaDRjYWxlbmRhckBt'),
  ('cmogwrpkc005o04la6guuxzkm', 'cmmukn7wb001l4km910us6hxz', 'https://www.google.com/calendar/event?eid=NWFpc2UzN3BvamlyNjJnamJmMDcxc2Y4b29fMjAyNzAzMTNUMjAwMDAwWiBkaDRjYWxlbmRhckBt', 'https://www.google.com/calendar/event?eid=MWppczd2cHBrbnA5YmlqaGZvaDNqMXJiN2VfMjAyNzAzMTNUMjAwMDAwWiBkaDRjYWxlbmRhckBt'),
  ('cmogwrpl7005q04lapnvagqec', 'cmmukn7wb001l4km910us6hxz', 'https://www.google.com/calendar/event?eid=NWFpc2UzN3BvamlyNjJnamJmMDcxc2Y4b29fMjAyNzAzMjdUMTkwMDAwWiBkaDRjYWxlbmRhckBt', 'https://www.google.com/calendar/event?eid=MWppczd2cHBrbnA5YmlqaGZvaDNqMXJiN2VfMjAyNzAzMjdUMTkwMDAwWiBkaDRjYWxlbmRhckBt'),
  ('cmoxa6iuz000204k0pblldln4', 'cmmukn7wb001l4km910us6hxz', 'https://www.google.com/calendar/event?eid=NWFpc2UzN3BvamlyNjJnamJmMDcxc2Y4b29fMjAyNzA1MDhUMTkwMDAwWiBkaDRjYWxlbmRhckBt', 'https://www.google.com/calendar/event?eid=a2o5NGx0bWt0NzlmcTVwYWhwdDI4b3FwaHVfMjAyNzA1MDhUMTkwMDAwWiBkaDRjYWxlbmRhckBt'),
  ('cmqlcsumo005804iiivtxb2nx', 'cmmukn7wb001l4km910us6hxz', 'https://www.google.com/calendar/event?eid=NWFpc2UzN3BvamlyNjJnamJmMDcxc2Y4b29fMjAyNzA2MTlUMTkwMDAwWiBkaDRjYWxlbmRhckBt', 'https://www.google.com/calendar/event?eid=a2o5NGx0bWt0NzlmcTVwYWhwdDI4b3FwaHVfMjAyNzA2MTlUMTkwMDAwWiBkaDRjYWxlbmRhckBt'),
  -- EWH3 Google Calendar (1)
  ('cmmfehx7z002x04jo7snaveq6', 'cmlrfficd004tucm9xh44txmv', 'https://www.google.com/calendar/event?eid=NzI4OGxibGM5cmM3MHZ0cjdlMHE2YjkybGNfMjAyNjExMDJUMjMzMDAwWiBld2gzaGFyZXJhem9yQG0', 'https://www.google.com/calendar/event?eid=MzY1NjI0dDlrOXZtdTFnYTBjNnNkaW0zdmYgZXdoM2hhcmVyYXpvckBt'),
  -- El Paso Hash House Harriers GCal (1)
  ('cmrxkwr62003704ju5wqor8jy', 'cmmdyfnys000204gnm7004b8u', 'https://www.google.com/calendar/event?eid=NTA2aWJ1ZnBsZW1tODI2ZWhtNjZkMTQwYWJfMjAyNjA5MjZUMDEwMDAwWiBlbHBhc29oYXNoQG0', 'https://www.google.com/calendar/event?eid=ZTJxM3JlNXZqbjdwbzhvaGlnbTIyNTFoam8gZWxwYXNvaGFzaEBt'),
  -- Flour City H3 Google Calendar (1)
  ('cmmsfik0s00u204jt67rv914b', 'cmmr1ycrh0015fcm99v3d917m', 'https://www.google.com/calendar/event?eid=a2E3NDdmNm9zZmxjNHFqa2xtZjlkZDRsNGNfMjAyNjA2MThUMjIxMDAwWiBmbG91cmNpdHltaXNtYW5hZ2VtZW50QG0', 'https://www.google.com/calendar/event?eid=Y2dvYW8wYmtwZ2g0OXByOHFxODM2Z2JyNDggZmxvdXJjaXR5bWlzbWFuYWdlbWVudEBt'),
  -- Houston Hash Calendar (12)
  ('cmn3qb3zx00td04l28lxkjq7p', 'cmmqb6787001suom93w04xtmg', 'https://www.google.com/calendar/event?eid=MzF2cjZiMmo5OXNhMGdzbW1kaWRkNmxsaHNfMjAyNjEwMjNUMjMwMDAwWiBoYXNodm9pY2VAbQ', 'https://www.google.com/calendar/event?eid=ODlrMXIzNGQzYW5lZzNscmt1M2dvaHVsYWxfMjAyNjEwMjRUMDAwMDAwWiBoYXNodm9pY2VAbQ'),
  ('cmn3qb44n00tp04l2z8sye28j', 'cmmqb6787001suom93w04xtmg', 'https://www.google.com/calendar/event?eid=MzF2cjZiMmo5OXNhMGdzbW1kaWRkNmxsaHNfMjAyNjEwMzBUMjMwMDAwWiBoYXNodm9pY2VAbQ', 'https://www.google.com/calendar/event?eid=ODlrMXIzNGQzYW5lZzNscmt1M2dvaHVsYWxfMjAyNjEwMzFUMDAwMDAwWiBoYXNodm9pY2VAbQ'),
  ('cmn3qb49800tz04l26hdldfoz', 'cmmqb6787001suom93w04xtmg', 'https://www.google.com/calendar/event?eid=MzF2cjZiMmo5OXNhMGdzbW1kaWRkNmxsaHNfMjAyNjExMDdUMDAwMDAwWiBoYXNodm9pY2VAbQ', 'https://www.google.com/calendar/event?eid=ODlrMXIzNGQzYW5lZzNscmt1M2dvaHVsYWxfMjAyNjExMDdUMDEwMDAwWiBoYXNodm9pY2VAbQ'),
  ('cmn3qb4hx00uf04l2nfgfvwz4', 'cmmqb6787001suom93w04xtmg', 'https://www.google.com/calendar/event?eid=MzF2cjZiMmo5OXNhMGdzbW1kaWRkNmxsaHNfMjAyNjExMTRUMDAwMDAwWiBoYXNodm9pY2VAbQ', 'https://www.google.com/calendar/event?eid=ODlrMXIzNGQzYW5lZzNscmt1M2dvaHVsYWxfMjAyNjExMTRUMDEwMDAwWiBoYXNodm9pY2VAbQ'),
  ('cmn3qb4m100up04l20tn2nml5', 'cmmqb6787001suom93w04xtmg', 'https://www.google.com/calendar/event?eid=MzF2cjZiMmo5OXNhMGdzbW1kaWRkNmxsaHNfMjAyNjExMjFUMDAwMDAwWiBoYXNodm9pY2VAbQ', 'https://www.google.com/calendar/event?eid=bWxrODliNzUwa3RlczI5MzhzZjNmNTY4OGsgaGFzaHZvaWNlQG0'),
  ('cmn3qb4qz00v104l2y3nvr5dv', 'cmmqb6787001suom93w04xtmg', 'https://www.google.com/calendar/event?eid=MzF2cjZiMmo5OXNhMGdzbW1kaWRkNmxsaHNfMjAyNjExMjhUMDAwMDAwWiBoYXNodm9pY2VAbQ', 'https://www.google.com/calendar/event?eid=ODlrMXIzNGQzYW5lZzNscmt1M2dvaHVsYWxfMjAyNjExMjhUMDEwMDAwWiBoYXNodm9pY2VAbQ'),
  ('cmn3qb4v000v904l2nvo6er6l', 'cmmqb6787001suom93w04xtmg', 'https://www.google.com/calendar/event?eid=YzRvM2lwYjU2NWhtMmI5cDZsajM4YjlrNjVoNmNiYjI2MG82NGI5bDZoZ2owZGhuNzVoajhwaGxja18yMDI2MTIwM1QyMjE1MDBaIGhhc2h2b2ljZUBt', 'https://www.google.com/calendar/event?eid=NWlsZ2E3MW5lcW0zdWdwcmJicW1uMHMyM2YgaGFzaHZvaWNlQG0'),
  ('cmn3qb4vr00vb04l2oaz5rpox', 'cmmqb6787001suom93w04xtmg', 'https://www.google.com/calendar/event?eid=MzF2cjZiMmo5OXNhMGdzbW1kaWRkNmxsaHNfMjAyNjEyMDVUMDAwMDAwWiBoYXNodm9pY2VAbQ', 'https://www.google.com/calendar/event?eid=ODlrMXIzNGQzYW5lZzNscmt1M2dvaHVsYWxfMjAyNjEyMDVUMDEwMDAwWiBoYXNodm9pY2VAbQ'),
  ('cmn3qb53s00vr04l2cbdycdlw', 'cmmqb6787001suom93w04xtmg', 'https://www.google.com/calendar/event?eid=MzF2cjZiMmo5OXNhMGdzbW1kaWRkNmxsaHNfMjAyNjEyMTJUMDAwMDAwWiBoYXNodm9pY2VAbQ', 'https://www.google.com/calendar/event?eid=ODlrMXIzNGQzYW5lZzNscmt1M2dvaHVsYWxfMjAyNjEyMTJUMDEwMDAwWiBoYXNodm9pY2VAbQ'),
  ('cmn3qb58e00w104l2c9ph4m6t', 'cmmqb6787001suom93w04xtmg', 'https://www.google.com/calendar/event?eid=MzF2cjZiMmo5OXNhMGdzbW1kaWRkNmxsaHNfMjAyNjEyMTlUMDAwMDAwWiBoYXNodm9pY2VAbQ', 'https://www.google.com/calendar/event?eid=ODlrMXIzNGQzYW5lZzNscmt1M2dvaHVsYWxfMjAyNjEyMTlUMDEwMDAwWiBoYXNodm9pY2VAbQ'),
  ('cmn3qb5hy00wl04l2gimfkb0q', 'cmmqb6787001suom93w04xtmg', 'https://www.google.com/calendar/event?eid=MzF2cjZiMmo5OXNhMGdzbW1kaWRkNmxsaHNfMjAyNzAxMDJUMDAwMDAwWiBoYXNodm9pY2VAbQ', 'https://www.google.com/calendar/event?eid=YzhxbTRwOWc2OWltNmJiMmM1aTYyYjlrNm9wM2ViYjJja282YWJiNTYwcDNhcGI2YzRxNjZlOWk2byBoYXNodm9pY2VAbQ'),
  ('cmn3qb6id00y904l2eyg3su4c', 'cmmqb6787001suom93w04xtmg', 'https://www.google.com/calendar/event?eid=MzF2cjZiMmo5OXNhMGdzbW1kaWRkNmxsaHNfMjAyNzAyMDZUMDAwMDAwWiBoYXNodm9pY2VAbQ', 'https://www.google.com/calendar/event?eid=ODlrMXIzNGQzYW5lZzNscmt1M2dvaHVsYWxfMjAyNzAyMDZUMDEwMDAwWiBoYXNodm9pY2VAbQ'),
  -- Key West H3 Google Calendar (12)
  ('cmmgfks1s009k04l5d17q0n39', 'cmmgfh1v40050unm9lh14zxyf', 'https://www.google.com/calendar/event?eid=MGpzOThnczVhdTRybHBzcGJ2dGJrZzVudmdfMjAyNjA5MTJUMjEzMDAwWiAyNjR2dnBuNzAwMnJxYm0xZjgyNDg5Zmw4Y0Bn', 'https://www.google.com/calendar/event?eid=NmtwM2VwMW9jZ3NqOGJiMzY1aDY0YjlrNm9yM2FiOXA2Y28zYWI5b2M1aTNnZHBnNnNzM2dwYjQ2NCAyNjR2dnBuNzAwMnJxYm0xZjgyNDg5Zmw4Y0Bn'),
  ('cmmgfks4v009y04l5trit925f', 'cmmgfh1v40050unm9lh14zxyf', 'https://www.google.com/calendar/event?eid=MGpzOThnczVhdTRybHBzcGJ2dGJrZzVudmdfMjAyNjEwMTdUMjEzMDAwWiAyNjR2dnBuNzAwMnJxYm0xZjgyNDg5Zmw4Y0Bn', 'https://www.google.com/calendar/event?eid=NzFqMzhjOW42Y3BtOGI5a2NoaWo2YjlrY29xNjhiOW82NWlqOGI5a2NsZ2pnZHBwNzFpajhwajZjOCAyNjR2dnBuNzAwMnJxYm0xZjgyNDg5Zmw4Y0Bn'),
  ('cmmgfks6100a404l5h72zg62a', 'cmmgfh1v40050unm9lh14zxyf', 'https://www.google.com/calendar/event?eid=MGpzOThnczVhdTRybHBzcGJ2dGJrZzVudmdfMjAyNjExMDdUMjIzMDAwWiAyNjR2dnBuNzAwMnJxYm0xZjgyNDg5Zmw4Y0Bn', 'https://www.google.com/calendar/event?eid=NnNwamNvYjFjb3FqMmI5aTZjb2phYjlrNzRvNjhiOW82Z29qMmI5bTYwcWphcDMxY2NzajJlOWtjbyAyNjR2dnBuNzAwMnJxYm0xZjgyNDg5Zmw4Y0Bn'),
  ('cmonc7sni001z04jybqwfyyn0', 'cmmgfh1v40050unm9lh14zxyf', 'https://www.google.com/calendar/event?eid=bWwwOWhvdHNidGI4ZjkxcjBmNTAzYnNsM3ZfMjAyNjEyMDRUMjIzMDAwWiAyNjR2dnBuNzAwMnJxYm0xZjgyNDg5Zmw4Y0Bn', 'https://www.google.com/calendar/event?eid=NmNwbThvaGg2c3JtMmJiNjZrbzNlYjlrNzVoNjRiOXA2dGlqNmJiMjcxaDNhY2ozNmtxajRlMWw2ZyAyNjR2dnBuNzAwMnJxYm0xZjgyNDg5Zmw4Y0Bn'),
  ('cmmgfks8d00ae04l5yd02k3e8', 'cmmgfh1v40050unm9lh14zxyf', 'https://www.google.com/calendar/event?eid=MGpzOThnczVhdTRybHBzcGJ2dGJrZzVudmdfMjAyNjEyMDVUMjIzMDAwWiAyNjR2dnBuNzAwMnJxYm0xZjgyNDg5Zmw4Y0Bn', 'https://www.google.com/calendar/event?eid=NmtyMzRvaGhjOHNtNGJiNGNoZ2plYjlrNjhvbTRiYjFjb3NtOGJiNGNrb2owZTMzNmtvMzZvaHBjYyAyNjR2dnBuNzAwMnJxYm0xZjgyNDg5Zmw4Y0Bn'),
  ('cmmgfks8s00ag04l5h3qurlcz', 'cmmgfh1v40050unm9lh14zxyf', 'https://www.google.com/calendar/event?eid=MGpzOThnczVhdTRybHBzcGJ2dGJrZzVudmdfMjAyNjEyMTJUMjIzMDAwWiAyNjR2dnBuNzAwMnJxYm0xZjgyNDg5Zmw4Y0Bn', 'https://www.google.com/calendar/event?eid=NmdzajRjajM2b3MzaWI5a2NncmpnYjlrYzVpbTRiYjE2OHBqOGI5bGNkaTY4YzFoNjhzMzBlYjM2YyAyNjR2dnBuNzAwMnJxYm0xZjgyNDg5Zmw4Y0Bn'),
  ('cmmgfks9600ai04l5l5d4smeo', 'cmmgfh1v40050unm9lh14zxyf', 'https://www.google.com/calendar/event?eid=MGpzOThnczVhdTRybHBzcGJ2dGJrZzVudmdfMjAyNjEyMTlUMjIzMDAwWiAyNjR2dnBuNzAwMnJxYm0xZjgyNDg5Zmw4Y0Bn', 'https://www.google.com/calendar/event?eid=NjVqNjRkMXA3MWdqNGJiNDcwcm1hYjlrNnRpbWFiYjI2NG9qY2JiMTZoaTM2ZHBwNjVpM2NjcG02cyAyNjR2dnBuNzAwMnJxYm0xZjgyNDg5Zmw4Y0Bn'),
  ('cmmgfksdq00ay04l5lpus52yz', 'cmmgfh1v40050unm9lh14zxyf', 'https://www.google.com/calendar/event?eid=MGpzOThnczVhdTRybHBzcGJ2dGJrZzVudmdfMjAyNzAyMDZUMjIzMDAwWiAyNjR2dnBuNzAwMnJxYm0xZjgyNDg5Zmw4Y0Bn', 'https://www.google.com/calendar/event?eid=YzVpMzBjMWxja3FqaWI5aTZoaDM2YjlrNm9wajhiOXA2Z3JqMmI5amNwaDNpcGozYzhzMzZkcjFjNCAyNjR2dnBuNzAwMnJxYm0xZjgyNDg5Zmw4Y0Bn'),
  ('cmmgfkse800b004l52ljj1kfl', 'cmmgfh1v40050unm9lh14zxyf', 'https://www.google.com/calendar/event?eid=MGpzOThnczVhdTRybHBzcGJ2dGJrZzVudmdfMjAyNzAyMTNUMjIzMDAwWiAyNjR2dnBuNzAwMnJxYm0xZjgyNDg5Zmw4Y0Bn', 'https://www.google.com/calendar/event?eid=YzlpajRkaG02b3EzZ2I5a2NnbzNpYjlrY2dwNjZiYjI2c3M2NmI5bmM5aDNncDlvNjVpMzRlOWw2ZyAyNjR2dnBuNzAwMnJxYm0xZjgyNDg5Zmw4Y0Bn'),
  ('cmng6yfgw00z804js1zlan6ua', 'cmmgfh1v40050unm9lh14zxyf', 'https://www.google.com/calendar/event?eid=MGpzOThnczVhdTRybHBzcGJ2dGJrZzVudmdfMjAyNzA0MTdUMjEzMDAwWiAyNjR2dnBuNzAwMnJxYm0xZjgyNDg5Zmw4Y0Bn', 'https://www.google.com/calendar/event?eid=YzRzajRkcGo3MWg2NGI5b2M5aDNjYjlrY2NxMzJiOW9jZ29qZWI5a2M0c2oycDlqNmRqM2NjaGk3NCAyNjR2dnBuNzAwMnJxYm0xZjgyNDg5Zmw4Y0Bn'),
  ('cmng6yfiu00zc04jsb6g4b5nw', 'cmmgfh1v40050unm9lh14zxyf', 'https://www.google.com/calendar/event?eid=MGpzOThnczVhdTRybHBzcGJ2dGJrZzVudmdfMjAyNzA1MDFUMjEzMDAwWiAyNjR2dnBuNzAwMnJxYm0xZjgyNDg5Zmw4Y0Bn', 'https://www.google.com/calendar/event?eid=YzhzamVjaGo2OG9qOGJiNjcwbzNlYjlrYzlpbWFiYjI2MHBqYWI5Z2M4cDNlZDM1NjBvamVvOW02OCAyNjR2dnBuNzAwMnJxYm0xZjgyNDg5Zmw4Y0Bn'),
  ('cmng6ygds010u04jsubxlrrgr', 'cmmgfh1v40050unm9lh14zxyf', 'https://www.google.com/calendar/event?eid=MGpzOThnczVhdTRybHBzcGJ2dGJrZzVudmdfMjAyNzEwMzBUMjEzMDAwWiAyNjR2dnBuNzAwMnJxYm0xZjgyNDg5Zmw4Y0Bn', 'https://www.google.com/calendar/event?eid=NmRobTZjMW1ja3MzaWJiMmM1aDNlYjlrNmRoajhiOW82b29qOGI5aTc0bzNjZHIyNmRpamFkcjI2cyAyNjR2dnBuNzAwMnJxYm0xZjgyNDg5Zmw4Y0Bn'),
  -- LBH3 Google Calendar (3)
  ('cmmzbpmqr001u04l1nrprrh3z', 'cmmzblndx002ks9m9bn84suru', 'https://www.google.com/calendar/event?eid=bG9mOHBsYWU2dnI5a25wdWJxa2hlc2Q0OWcgaGFzaC5vcmdfYXBkdDBzN2FhbTFtZGwxY2tjNG4xcmNjNGtAZw', 'https://www.google.com/calendar/event?eid=XzhoMGppZTloOGNxa2FiOWs2MHFrNGI5azc0czRhYmExOGdyazhiOW42cDI0Y2MxazZwMTNjaDIxOG8gaGFzaC5vcmdfYXBkdDBzN2FhbTFtZGwxY2tjNG4xcmNjNGtAZw'),
  ('cmsede468001704kz8xo4mfjt', 'cmmzblndx002ks9m9bn84suru', 'https://www.google.com/calendar/event?eid=MGZnbnF0bmp1ODl0bzFjbGlsNG41azNidHIgaGFzaC5vcmdfYXBkdDBzN2FhbTFtZGwxY2tjNG4xcmNjNGtAZw', 'https://www.google.com/calendar/event?eid=dnJmdGVkOWQ4NzRramtxbTZ1OTBuYnZjOG8gaGFzaC5vcmdfYXBkdDBzN2FhbTFtZGwxY2tjNG4xcmNjNGtAZw'),
  ('cmsede479001904kzacl6g16o', 'cmmzblndx002ks9m9bn84suru', 'https://www.google.com/calendar/event?eid=NDFxdHVhZTRjMzdkcGkxdWNiMGo1OTRmMTQgaGFzaC5vcmdfYXBkdDBzN2FhbTFtZGwxY2tjNG4xcmNjNGtAZw', 'https://www.google.com/calendar/event?eid=MTNyMW41cWd0Z2V0cHVwMGxmZjljczVjZjQgaGFzaC5vcmdfYXBkdDBzN2FhbTFtZGwxY2tjNG4xcmNjNGtAZw'),
  -- Larryville H3 Google Calendar (2)
  ('cmovwyptw000y04lbi5r1iwso', 'cmnfk6q1p000twnhniaz5ib5f', 'https://www.google.com/calendar/event?eid=NmxoamFlMXA2MWdtOGI5bzY4cW0yYjlrY2hqM2NiOXA2MWhtYWI5aWM0bzMyZDFuNjByamFjOWhjZyBsYXJyeXZpbGxlaDNAbQ', 'https://www.google.com/calendar/event?eid=NmxpbTZjOXBjaGkzYWI5cDZnbzNpYjlrNmdzMzBiOW82cGkzYWJiMzYwb2pnYzluNnBqM2djcG9jYyBsYXJyeXZpbGxlaDNAbQ'),
  ('cmu7dxbrg001z04l2xkwvlvlk', 'cmnfk6q1p000twnhniaz5ib5f', 'https://www.google.com/calendar/event?eid=M2UxbmoxZTJhYTgwaTBidmdrN3VmbnRjYmkgbGFycnl2aWxsZWgzQG0', 'https://www.google.com/calendar/event?eid=M2g1Y205bmpkZGZrNjJnYmZtam5rbmdyMHMgbGFycnl2aWxsZWgzQG0'),
  -- Memphis H3 Google Calendar (5)
  ('cmnfca8e000ai04jyd5saar9l', 'cmnfc27eq000qcwhnar688nj9', 'https://www.google.com/calendar/event?eid=NnE4bG1wNXZ0bjdjdGs1NXZzY29ndG8wM2NfMjAyNjEyMDRUMDIwMDAwWiBtZW1waGlzaDNAbQ', 'https://www.google.com/calendar/event?eid=Y25kMXQxOGVkYmh2aXJxZ25waTE5M2Flc2tfMjAyNjEyMDRUMDEwMDAwWiBtZW1waGlzaDNAbQ'),
  ('cmnfca8ha00am04jyaq57kdxk', 'cmnfc27eq000qcwhnar688nj9', 'https://www.google.com/calendar/event?eid=NnE4bG1wNXZ0bjdjdGs1NXZzY29ndG8wM2NfMjAyNjEyMTFUMDIwMDAwWiBtZW1waGlzaDNAbQ', 'https://www.google.com/calendar/event?eid=Y25kMXQxOGVkYmh2aXJxZ25waTE5M2Flc2tfMjAyNjEyMTFUMDEwMDAwWiBtZW1waGlzaDNAbQ'),
  ('cmnfca8kg00aq04jy6fianepq', 'cmnfc27eq000qcwhnar688nj9', 'https://www.google.com/calendar/event?eid=NnE4bG1wNXZ0bjdjdGs1NXZzY29ndG8wM2NfMjAyNjEyMThUMDIwMDAwWiBtZW1waGlzaDNAbQ', 'https://www.google.com/calendar/event?eid=Y25kMXQxOGVkYmh2aXJxZ25waTE5M2Flc2tfMjAyNjEyMThUMDEwMDAwWiBtZW1waGlzaDNAbQ'),
  ('cmnfca8nl00au04jy39b1m945', 'cmnfc27eq000qcwhnar688nj9', 'https://www.google.com/calendar/event?eid=NnE4bG1wNXZ0bjdjdGs1NXZzY29ndG8wM2NfMjAyNjEyMjVUMDIwMDAwWiBtZW1waGlzaDNAbQ', 'https://www.google.com/calendar/event?eid=Y25kMXQxOGVkYmh2aXJxZ25waTE5M2Flc2tfMjAyNjEyMjVUMDEwMDAwWiBtZW1waGlzaDNAbQ'),
  ('cmnfca8qx00ay04jya6ye7zdf', 'cmnfc27eq000qcwhnar688nj9', 'https://www.google.com/calendar/event?eid=NnE4bG1wNXZ0bjdjdGs1NXZzY29ndG8wM2NfMjAyNzAxMDFUMDIwMDAwWiBtZW1waGlzaDNAbQ', 'https://www.google.com/calendar/event?eid=Y25kMXQxOGVkYmh2aXJxZ25waTE5M2Flc2tfMjAyNzAxMDFUMDEwMDAwWiBtZW1waGlzaDNAbQ'),
  -- NOH3 Google Calendar (1)
  ('cmwhdd2yu000p08jmgcadaq8f', 'cmnezrlvx000m5jhn47k16uo7', 'https://www.google.com/calendar/event?eid=XzhoMTQ4YzltOGtzazhiYTI2c3NqY2I5azZnbzNjYmEyODkwazhiYTY4b3FrY2M5aDZrbzQ0YzIyNmsgbm9sYWhhc2hAbQ', 'https://www.google.com/calendar/event?eid=NXVsNWJvMjVjdWJmZmdtYW9hc3Q2bmVlNTIgbm9sYWhhc2hAbQ'),
  -- OC Hump Google Calendar (2)
  ('cmmzbpkwl000o04ifcpe9bqqn', 'cmmzblonl0030s9m9alw7hm8r', 'https://www.google.com/calendar/event?eid=MTloNjRsZXZ0cnQ4bW9ycTk0MzJtYzA0YTFfMjAyNjA2MTNUMDEzMDAwWiBoYXNoLm9yZ184amlzMGo1azBoYW5tZ3EyYzZpbnJmOTNob0Bn', 'https://www.google.com/calendar/event?eid=NDMwcWQwbWRocmN1cWNrZmRkbGFsbGk4bmsgaGFzaC5vcmdfOGppczBqNWswaGFubWdxMmM2aW5yZjkzaG9AZw'),
  ('cmwimbdz8001s08lbd1mem5s9', 'cmmzblonl0030s9m9alw7hm8r', 'https://www.google.com/calendar/event?eid=NzByamljOWhjY3AzMmJiNDc0c200YjlrNjlpM2NiOW82a3EzZ2JiMjY4czNpZTluNjhvNjJwajM2byBoYXNoLm9yZ184amlzMGo1azBoYW5tZ3EyYzZpbnJmOTNob0Bn', 'https://www.google.com/calendar/event?eid=XzZrcWs2Y3BnNmdzajRiYTI4a29qNGI5azYwc2o4YjlvNjhwazJiYTE2OTBrOGQxbTZzcDQyZDFtNjQgaGFzaC5vcmdfOGppczBqNWswaGFubWdxMmM2aW5yZjkzaG9AZw'),
  -- OCHHH Google Calendar (2)
  ('cmsw8d3r7002r04lay7oqxj7y', 'cmmzbloie002ys9m9m3vzp0yi', 'https://www.google.com/calendar/event?eid=Y2twajRjcGljOG9tYWI5bmNjcTZjYjlrYzhvNjhiOXA2Z3M2YWI5aDZzcTY2b2ozY29vMzBlMXBjbyBoYXNoLm9yZ19ncjhtcHBydnBncGlpaGhrZmowZGQwaWM0a0Bn', 'https://www.google.com/calendar/event?eid=NmNxM2ljaG43MHM2NGJiMWM5aW04YjlrNjhwajBiYjJjaGhqNmI5aTYwcm1jZGI1NmRqMzRjYjZjZyBoYXNoLm9yZ19ncjhtcHBydnBncGlpaGhrZmowZGQwaWM0a0Bn'),
  ('cmve93swr001a05l8nvmnz7zn', 'cmmzbloie002ys9m9m3vzp0yi', 'https://www.google.com/calendar/event?eid=Y2twajRjcGljOG9tYWI5bmNjcTZjYjlrYzhvNjhiOXA2Z3M2YWI5aDZzcTY2b2ozY29vMzBlMXBjbyBoYXNoLm9yZ19ncjhtcHBydnBncGlpaGhrZmowZGQwaWM0a0Bn', 'https://www.google.com/calendar/event?eid=c3JxNWdicnE3NjBjM2JiNmNudGZwZ3M3cDggaGFzaC5vcmdfZ3I4bXBwcnZwZ3BpaWhoa2ZqMGRkMGljNGtAZw'),
  -- Portland Humpin' Hash Calendar (1)
  ('cmmz0eu5d009b04k0lb208lfg', 'cmmz0coq70022zzm9oamr86o9', 'https://www.google.com/calendar/event?eid=NmRldHNkZ2dtNGZvYmRtOWJpNGN0djc4djUgZTQyNDI4Y2JiZWNmNTJhNDg2MThjMzZhYTE2NTRlYzAxODZhYTMwN2ViNmQ2MDg2NDFlZjNhOWU1YzI0MzEyOEBn', 'https://www.google.com/calendar/event?eid=NW9lNmwzZmQ0b25uMmxrNWxoamZicWx0Z20gZTQyNDI4Y2JiZWNmNTJhNDg2MThjMzZhYTE2NTRlYzAxODZhYTMwN2ViNmQ2MDg2NDFlZjNhOWU1YzI0MzEyOEBn'),
  -- QCH4 Google Calendar (1)
  ('cmmwi4qx3001i04jr6l878sle', 'cmmukn8gn001t4km99k0xbi6s', 'https://www.google.com/calendar/event?eid=Mjk0ZG1zZWFyOW1rYjJ1aTFmMGtibWFtM2NfMjAyNjA4MjVUMjMwMDAwWiBqamZuMjZuODczcm8zcWkxY2tvYmlrcm9zb0Bn', 'https://www.google.com/calendar/event?eid=NzBvMzhkajNjcGgzYWI5azc0cTNhYjlrY2hpM2liOW9jcGhqNmJiMzcwcTY2Y2IzYzloNjZkcjQ3MCBqamZuMjZuODczcm8zcWkxY2tvYmlrcm9zb0Bn'),
  -- Reno H3 Calendar (2)
  ('cmnwb4oqg003904l5ii37s29b', 'cmnwa8ing001qtphn5d6uh7or', 'https://www.google.com/calendar/event?eid=NnNwM2NvaGk2aGlqNGI5azY0cW02YjlrNmhnajJiYjI2bGhqMGI5bjZvcm1hZTFoY3BnamljcHBjbyByZW5vaDNtaXNtYW5AbQ', 'https://www.google.com/calendar/event?eid=Y2RoNjJlYjE2Z3M2NmI5ZzZvcjZhYjlrY29zMzhiOXA2a3FqNmI5bjc0cjY4ZTFrY2RoajRvYjRjZyByZW5vaDNtaXNtYW5AbQ'),
  ('cmnwb4ozy003d04l5w4rrd57u', 'cmnwa8ing001qtphn5d6uh7or', 'https://www.google.com/calendar/event?eid=NmNvajhjcHA3NWhtNGI5a2Nvb20yYjlrNnBobWFiOXA2c3I2Y2I5ZzZncTY0Y2ozY2dvMzJjaGhjYyByZW5vaDNtaXNtYW5AbQ', 'https://www.google.com/calendar/event?eid=YzRvM2VkcG42a3IzOGI5bDZzcWo0YjlrY2dvNjhiYjE2c3IzY2I5bDc0c2ppZDlsYzRvNjRwaHA2MCByZW5vaDNtaXNtYW5AbQ'),
  -- SCH4 Google Calendar (1)
  ('cmmwi4ro1004e04ibidv3xuct', 'cmmukn8bl001r4km9gd1tgp8h', 'https://www.google.com/calendar/event?eid=NHUya29vZzU4ZjFtYWJhZnN2bHRudDI3dm4gc2NoNGNhbGVuZGFyQG0', 'https://www.google.com/calendar/event?eid=aHMwMTk0NWRmZjEwMjczZTFkMjFjOGZmYWJmNyBzY2g0Y2FsZW5kYXJAbQ'),
  -- SLOH3 Google Calendar (1)
  ('cmqzkaahw006k32hn69i7ribd', 'cmmzblosp0032s9m9jcv1784g', 'https://www.google.com/calendar/event?eid=MDIwMTdnOTNibHZxNGxoYjhmamltY25ta3JfMjAyNjEwMzFUMjExNTAwWiBibGo3ZXNwNW5zNXNiaXJrbzFwN2FtcjRpZ0Bn', 'https://www.google.com/calendar/event?eid=MWgyMG05N2c4b2NmcHJzN2lvNDQ0dXExOTAgYmxqN2VzcDVuczVzYmlya28xcDdhbXI0aWdAZw'),
  -- Salem H3 Calendar (1)
  ('cmmz0esv6007n04k05s3n42o9', 'cmmz0cpak002azzm927jq26rb', 'https://www.google.com/calendar/event?eid=a3ZwbWg5Zm9rMGlza2N1aW5ua3JlYzRzbmcgMGYxMjVmY2JhMThiZmVjYTU4NWZlN2QzNTkyYzcwMTU5ZGY5Yzk3ZDYyMGRmZDY4ZmQ2NWE3M2ZjZDA2M2Q4Y0Bn', 'https://www.google.com/calendar/event?eid=cWxrY3JhN2o5YjVxN2psaWhvYXZoZjQ5dm8gMGYxMjVmY2JhMThiZmVjYTU4NWZlN2QzNTkyYzcwMTU5ZGY5Yzk3ZDYyMGRmZDY4ZmQ2NWE3M2ZjZDA2M2Q4Y0Bn'),
  -- Stumptown H3 Calendar (2)
  ('cmtq8lh9i001a04jsbtp3dt1z', 'cmmz0couq0024zzm9fooepf49', 'https://www.google.com/calendar/event?eid=NmhpM2ljOWhjb3NqY2I5cGNsZ2pnYjlrNjVoM2NiYjE3MHNqNGJiNmNvb2oycDFwNjVoamljOWg3MCA1ZTZjMWU2YmRjYjcwYzc0ZWI5MjRhZWUzZDc0ZjYzZTEzYTY1YzkxZjg2ODQ0ZjUwYjM3ZjQxMmE3NjhlODJjQGc', 'https://www.google.com/calendar/event?eid=MmlhOWpnOHY3MWViYjViOGQ1bWc5ZXRncTYgNWU2YzFlNmJkY2I3MGM3NGViOTI0YWVlM2Q3NGY2M2UxM2E2NWM5MWY4Njg0NGY1MGIzN2Y0MTJhNzY4ZTgyY0Bn'),
  ('cmtq8lhar001c04jshy6v0pv3', 'cmmz0couq0024zzm9fooepf49', 'https://www.google.com/calendar/event?eid=Y2hqM2djajY3MHFtYWI5bzc0cjM2YjlrNm9yajhiYjI2cGltY2I5aTZnbzNjb3BwNjlnbWFjYjE2MCA1ZTZjMWU2YmRjYjcwYzc0ZWI5MjRhZWUzZDc0ZjYzZTEzYTY1YzkxZjg2ODQ0ZjUwYjM3ZjQxMmE3NjhlODJjQGc', 'https://www.google.com/calendar/event?eid=NGVvcDh2Mmw0M3ExcmsxYzM2YTFmcGp0dGkgNWU2YzFlNmJkY2I3MGM3NGViOTI0YWVlM2Q3NGY2M2UxM2E2NWM5MWY4Njg0NGY1MGIzN2Y0MTJhNzY4ZTgyY0Bn'),
  -- Surf City H3 Google Calendar (9)
  ('cmn6b5764005604if4x4wvicw', 'cmn6arri900090fm9cbkey9d5', 'https://www.google.com/calendar/event?eid=XzZzcGphaDloNmtvazZiYTM2Z3NqYWI5azc0cGo0YmExNmwwamdiOWk3NHJqMGQyNjhrcTMwZGhsOGNfMjAyNjEwMTZUMDEzMzAwWiBzY2gzY2FsZW5kYXJAbQ', 'https://www.google.com/calendar/event?eid=NDFpMzk5MWlubjdpZDI0ZzFoN2htcWhkM2VfMjAyNjEwMTZUMDEzMzAwWiBzY2gzY2FsZW5kYXJAbQ'),
  ('cmn6b576r005804ifmswinr1r', 'cmn6arri900090fm9cbkey9d5', 'https://www.google.com/calendar/event?eid=XzZzcGphaDloNmtvazZiYTM2Z3NqYWI5azc0cGo0YmExNmwwamdiOWk3NHJqMGQyNjhrcTMwZGhsOGNfMjAyNjEwMjNUMDEzMzAwWiBzY2gzY2FsZW5kYXJAbQ', 'https://www.google.com/calendar/event?eid=NDFpMzk5MWlubjdpZDI0ZzFoN2htcWhkM2VfMjAyNjEwMjNUMDEzMzAwWiBzY2gzY2FsZW5kYXJAbQ'),
  ('cmn6b577c005a04if2npxywrj', 'cmn6arri900090fm9cbkey9d5', 'https://www.google.com/calendar/event?eid=XzZzcGphaDloNmtvazZiYTM2Z3NqYWI5azc0cGo0YmExNmwwamdiOWk3NHJqMGQyNjhrcTMwZGhsOGNfMjAyNjEwMzBUMDEzMzAwWiBzY2gzY2FsZW5kYXJAbQ', 'https://www.google.com/calendar/event?eid=NDFpMzk5MWlubjdpZDI0ZzFoN2htcWhkM2VfMjAyNjEwMzBUMDEzMzAwWiBzY2gzY2FsZW5kYXJAbQ'),
  ('cmn6b577y005c04ifj5dblo03', 'cmn6arri900090fm9cbkey9d5', 'https://www.google.com/calendar/event?eid=XzZzcGphaDloNmtvazZiYTM2Z3NqYWI5azc0cGo0YmExNmwwamdiOWk3NHJqMGQyNjhrcTMwZGhsOGNfMjAyNjExMDZUMDIzMzAwWiBzY2gzY2FsZW5kYXJAbQ', 'https://www.google.com/calendar/event?eid=NDFpMzk5MWlubjdpZDI0ZzFoN2htcWhkM2VfMjAyNjExMDZUMDIzMzAwWiBzY2gzY2FsZW5kYXJAbQ'),
  ('cmn6b578i005e04ifs1ha2e69', 'cmn6arri900090fm9cbkey9d5', 'https://www.google.com/calendar/event?eid=XzZzcGphaDloNmtvazZiYTM2Z3NqYWI5azc0cGo0YmExNmwwamdiOWk3NHJqMGQyNjhrcTMwZGhsOGNfMjAyNjExMTNUMDIzMzAwWiBzY2gzY2FsZW5kYXJAbQ', 'https://www.google.com/calendar/event?eid=NDFpMzk5MWlubjdpZDI0ZzFoN2htcWhkM2VfMjAyNjExMTNUMDIzMzAwWiBzY2gzY2FsZW5kYXJAbQ'),
  ('cmn6b5793005g04iflwoxn7ro', 'cmn6arri900090fm9cbkey9d5', 'https://www.google.com/calendar/event?eid=XzZzcGphaDloNmtvazZiYTM2Z3NqYWI5azc0cGo0YmExNmwwamdiOWk3NHJqMGQyNjhrcTMwZGhsOGNfMjAyNjExMjBUMDIzMzAwWiBzY2gzY2FsZW5kYXJAbQ', 'https://www.google.com/calendar/event?eid=NDFpMzk5MWlubjdpZDI0ZzFoN2htcWhkM2VfMjAyNjExMjBUMDIzMzAwWiBzY2gzY2FsZW5kYXJAbQ'),
  ('cmn6b57aa005k04ifjlxs3p03', 'cmn6arri900090fm9cbkey9d5', 'https://www.google.com/calendar/event?eid=XzZzcGphaDloNmtvazZiYTM2Z3NqYWI5azc0cGo0YmExNmwwamdiOWk3NHJqMGQyNjhrcTMwZGhsOGNfMjAyNjEyMDRUMDIzMzAwWiBzY2gzY2FsZW5kYXJAbQ', 'https://www.google.com/calendar/event?eid=NDFpMzk5MWlubjdpZDI0ZzFoN2htcWhkM2VfMjAyNjEyMDRUMDIzMzAwWiBzY2gzY2FsZW5kYXJAbQ'),
  ('cmn6b57b2005m04if007qlyw7', 'cmn6arri900090fm9cbkey9d5', 'https://www.google.com/calendar/event?eid=XzZzcGphaDloNmtvazZiYTM2Z3NqYWI5azc0cGo0YmExNmwwamdiOWk3NHJqMGQyNjhrcTMwZGhsOGNfMjAyNjEyMTFUMDIzMzAwWiBzY2gzY2FsZW5kYXJAbQ', 'https://www.google.com/calendar/event?eid=NDFpMzk5MWlubjdpZDI0ZzFoN2htcWhkM2VfMjAyNjEyMTFUMDIzMzAwWiBzY2gzY2FsZW5kYXJAbQ'),
  ('cmn6b57bn005o04ifh59eb5dj', 'cmn6arri900090fm9cbkey9d5', 'https://www.google.com/calendar/event?eid=XzZzcGphaDloNmtvazZiYTM2Z3NqYWI5azc0cGo0YmExNmwwamdiOWk3NHJqMGQyNjhrcTMwZGhsOGNfMjAyNjEyMThUMDIzMzAwWiBzY2gzY2FsZW5kYXJAbQ', 'https://www.google.com/calendar/event?eid=NDFpMzk5MWlubjdpZDI0ZzFoN2htcWhkM2VfMjAyNjEyMThUMDIzMzAwWiBzY2gzY2FsZW5kYXJAbQ'),
  -- Voodoo H3 Google Calendar (1)
  ('cmnf2ojcf001607l7mnz9gb5c', 'cmnf2ktlo0009pthn4fu3oi4a', 'https://www.google.com/calendar/event?eid=XzhkMGoyZzltNjhva2FiOW42bDBqMmI5azhsMmppYjlvNnNvamNiYTI2a3I0YWRoazY4c2thZDFvOGNfMjAyNjA1MTRUMjMzMDAwWiB2b29kb29oYXNoQG0', 'https://www.google.com/calendar/event?eid=NXJlNGhvMzFlZGc0Y3JnMDVvZDFqb2dydTkgdm9vZG9vaGFzaEBt'),
  -- WA Hash Google Calendar (4)
  ('cmnv8jkco000304l21sckwre6', 'cmn0t6067001jkym979ej6vnr', 'https://www.google.com/calendar/event?eid=NnNzajZwYjY2NG9qNGI5a2NkajM0YjlrNjRxNmNiYjJja3NtMmJiNTZrcmo2Y2hqNmhpMzhlMzI3NF8yMDI2MDcxMVQwMDAwMDBaIDhkNjVvbTdscmRxNTM4a3NxZWRuaDJuNjQ4QGc', 'https://www.google.com/calendar/event?eid=NmpkZ2hnNTJmc2ZiMjhmbDRuaTNoZm82bTggOGQ2NW9tN2xyZHE1Mzhrc3FlZG5oMm42NDhAZw'),
  ('cmohqbuuw0170fahnx02lnoej', 'cmn0t6067001jkym979ej6vnr', 'https://www.google.com/calendar/event?eid=a3Rha3JoNzFpbDI3MGNiYjQ4OHJoa2wyZXJfMjAyNjExMDUgOGQ2NW9tN2xyZHE1Mzhrc3FlZG5oMm42NDhAZw', 'https://www.google.com/calendar/event?eid=a3Rha3JoNzFpbDI3MGNiYjQ4OHJoa2wyZXJfMjAyNjExMDZUMDIzMDAwWiA4ZDY1b203bHJkcTUzOGtzcWVkbmgybjY0OEBn'),
  ('cmohqbwjr017dfahnl9pe0wei', 'cmn0t6067001jkym979ej6vnr', 'https://www.google.com/calendar/event?eid=a3Rha3JoNzFpbDI3MGNiYjQ4OHJoa2wyZXJfMjAyNjExMTkgOGQ2NW9tN2xyZHE1Mzhrc3FlZG5oMm42NDhAZw', 'https://www.google.com/calendar/event?eid=a3Rha3JoNzFpbDI3MGNiYjQ4OHJoa2wyZXJfMjAyNjExMjBUMDIzMDAwWiA4ZDY1b203bHJkcTUzOGtzcWVkbmgybjY0OEBn'),
  ('cmohqbyho017xfahntbyuchzn', 'cmn0t6067001jkym979ej6vnr', 'https://www.google.com/calendar/event?eid=a3Rha3JoNzFpbDI3MGNiYjQ4OHJoa2wyZXJfMjAyNjEyMDMgOGQ2NW9tN2xyZHE1Mzhrc3FlZG5oMm42NDhAZw', 'https://www.google.com/calendar/event?eid=a3Rha3JoNzFpbDI3MGNiYjQ4OHJoa2wyZXJfMjAyNjEyMDRUMDIzMDAwWiA4ZDY1b203bHJkcTUzOGtzcWVkbmgybjY0OEBn'),
  -- jHavelina H3 Google Calendar (2)
  ('cmqomptmd005504jnrlwl8r0j', 'cmn2cv0ce0012ldm9aq04sfbc', 'https://www.google.com/calendar/event?eid=bjF2bjg5aWFia2NoODVmOG9mb3JtNjY2ZW8gamhhdmVsaW5haGhoQG0', 'https://www.google.com/calendar/event?eid=N2xpYnBwaGw4YzBpcmZrc3VkZTRrZ3B2NzQgamhhdmVsaW5haGhoQG0'),
  ('cmtcs910b000s04l2v4tfeins', 'cmn2cv0ce0012ldm9aq04sfbc', 'https://www.google.com/calendar/event?eid=am5pcmNjcmd2dXBxZmh2c2hsZTlsam45ZTggamhhdmVsaW5haGhoQG0', 'https://www.google.com/calendar/event?eid=NzZycnM0cjdrbDRyOWJ0ZDJoaHU0a2llbmtfMjAyNjEwMzFUMjIwMDAwWiBqaGF2ZWxpbmFoaGhAbQ')
), moved AS (
  UPDATE "Event" e
  SET "sourceUrl" = v.new_url, "updatedAt" = NOW() AT TIME ZONE 'UTC'
  FROM v
  WHERE e.id = v.id AND e."sourceUrl" = v.old_url
  RETURNING e.id, v.source_id, v.new_url
)
DELETE FROM "EventLink" l
USING moved m
WHERE l."eventId" = m.id AND l."sourceId" = m.source_id AND l.url = m.new_url;

-- 2. Website and feed posts (31 events) -----------------------------------
WITH v(id, source_id, old_url, new_url) AS (VALUES
  -- Atlanta Hash Board (1)
  ('cmustgqyz000h04jpmta3c0y5', 'cmmgfh4jp005qunm9tg33hgy1', 'https://board.atlantahash.com/viewtopic.php?p=1219#p1219', 'https://board.atlantahash.com/viewtopic.php?p=1220#p1220'),
  -- Calgary H3 Upcoming Runs (3)
  ('cmpd2857s001k04l4s3uhfot3', 'cmng9d7kp002prhhnq16179ve', 'https://home.onon.org/events/2469', 'https://home.onon.org/events/2471'),
  ('cmqwse3xx002504levso9y1ud', 'cmng9d7kp002prhhnq16179ve', 'https://home.onon.org/events/2473', 'https://home.onon.org/events/2475-2'),
  ('cmwl4ctel004808l1y106lbwy', 'cmng9d7kp002prhhnq16179ve', 'https://home.onon.org/events/december-mismanagement', 'https://home.onon.org/events/mismanagement-meeting-22'),
  -- IndyScent H3 Upcumming Hashes (5)
  ('cmtho072j001804l7v5d5e0sp', 'cmnon6vqc0013u6hndns5lx6v', 'https://indyhhh.com?ht_volunteer_hare=1&hash_id=1211', 'https://indyhhh.com/hashes/hash-1144-saturday-trail-need-hares/'),
  ('cmtho0740001a04l7zl4plmmq', 'cmnon6vqc0013u6hndns5lx6v', 'https://indyhhh.com?ht_volunteer_hare=1&hash_id=1212', 'https://indyhhh.com/hashes/hash-1145-tosserween-x/'),
  ('cmw9otsd3003d08jn2zbyvf1d', 'cmnon6vqc0013u6hndns5lx6v', 'https://indyhhh.com?ht_volunteer_hare=1&hash_id=1214', 'https://indyhhh.com/hashes/hash-1147-friday-hash/'),
  ('cmw9otsgc003h08jnz98n5fsn', 'cmnon6vqc0013u6hndns5lx6v', 'https://indyhhh.com?ht_volunteer_hare=1&hash_id=1216', 'https://indyhhh.com/hashes/hash-1149-12-checks-of-hashmas/'),
  ('cmw9otsh8003j08jny9j4suoc', 'cmnon6vqc0013u6hndns5lx6v', 'https://indyhhh.com?ht_volunteer_hare=1&hash_id=1217', 'https://indyhhh.com/hashes/hash-1150-holiday-hash/'),
  -- Jacksonville H3 Timely iCal (1)
  ('cmvk38r78005w04lev2qv3n60', 'cmss26pas000l3ehnndvs01zc', 'https://events.timely.fun/gg1wvzf4/event/78498013/20261107143000', 'https://events.timely.fun/gg1wvzf4/event/78510707/20261107143000'),
  -- KJ Harimau H3 Blog (11)
  ('cmpeb9drh000304jsvfi2tsxx', 'cmnqgyxzd002axshnikuncig7', 'https://khhhkj.blogspot.com/2026/05/run1554-26052026-hare-pgm-itchy-finger_0262014018.html', 'https://khhhkj.blogspot.com/2026/05/run1554-26052026-hare-pgm-itchy-finger_01414442509.html'),
  ('cmq8bi9v7004t04l4ms5z6tua', 'cmnqgyxzd002axshnikuncig7', 'https://khhhkj.blogspot.com/2026/06/run1557-16062026-hare-carrier-runsite.html', 'https://khhhkj.blogspot.com/2026/06/run1557-160626-harecarrier-runsitebukit_02028573033.html'),
  ('cmqiblhzc001z04jxklc7vs3k', 'cmnqgyxzd002axshnikuncig7', 'https://khhhkj.blogspot.com/2026/06/run1558-23062026-hare-speedy-runsite_01544162366.html', 'https://khhhkj.blogspot.com/2026/06/run1558-23062026-hare-speedy-runsite.html'),
  ('cmr2brdvx001804kywd5ia84b', 'cmnqgyxzd002axshnikuncig7', 'https://khhhkj.blogspot.com/2026/07/run1560-07072026-hare-runsite-taman_0447583817.html', 'https://khhhkj.blogspot.com/2026/07/run1560-070726-harepgm-bapak-blog_01203715232.html'),
  ('cmshrls31001k04l4p8vdxv92', 'cmnqgyxzd002axshnikuncig7', 'https://khhhkj.blogspot.com/2026/08/run1565-110826-harejukebox.html', 'https://khhhkj.blogspot.com/2026/08/run1565-110826-harejukebox_0236266571.html'),
  ('cmsqc8wv6003204lc854kmd65', 'cmnqgyxzd002axshnikuncig7', 'https://khhhkj.blogspot.com/2026/08/run1566-18082026-hare-ride-sharing.html', 'https://khhhkj.blogspot.com/2026/08/run1566-180826-hareride-sharing_01447700207.html'),
  ('cmtlrxnil001h04i9whns5otg', 'cmnqgyxzd002axshnikuncig7', 'https://khhhkj.blogspot.com/2026/09/run1569-080926-hare-buck-rogers-runsite_02006596861.html', 'https://khhhkj.blogspot.com/2026/09/run1569-080926-hare-buck-rogers-runsite_0243230694.html'),
  ('cmu2x7vsl000704lfuan0qg5a', 'cmnqgyxzd002axshnikuncig7', 'https://khhhkj.blogspot.com/2026/09/run1571-220926-hare-hi-spirit-runsite.html', 'https://khhhkj.blogspot.com/2026/09/run1571-220926-hare-hi-spirit-runsite_0301590838.html'),
  ('cmvqxpohd001c04l9xaarhsek', 'cmnqgyxzd002axshnikuncig7', 'https://khhhkj.blogspot.com/2026/10/run1577-031126-hare-luggage-bhagavan.html', 'https://khhhkj.blogspot.com/2026/11/run1577-031126-hare-luggage-bhagavan.html'),
  ('cmwkxygd2000q07jvez9mui8s', 'cmnqgyxzd002axshnikuncig7', 'https://khhhkj.blogspot.com/2026/11/run1580-241126-deepavali-run-oc-carrier.html', 'https://khhhkj.blogspot.com/2026/11/run1580-241126-deepavali-run-oc-carrier_0156566485.html'),
  ('cmxey73d5002n08jsym6dkt0x', 'cmnqgyxzd002axshnikuncig7', 'https://khhhkj.blogspot.com/2026/12/run1583-151226-hare-low-batt-runsite.html', 'https://khhhkj.blogspot.com/2026/12/run1583-151226-hare-low-batt-runsite_04903110.html'),
  -- KL Junior H3 Website (7)
  ('cmnr0d7e2000g04kzgpp4nq1t', 'cmnqgyxef0024xshnb5b6x0k0', 'https://www.kljhhh.org/run-525-3rd-may-tbd/', 'https://www.kljhhh.org/run-525-3rd-may-nambee/'),
  ('cmnr0d7d6000e04kzaacj94zf', 'cmnqgyxef0024xshnb5b6x0k0', 'https://www.kljhhh.org/run-526-7th-june-tbd/', 'https://www.kljhhh.org/run-526-7th-june-nambee/'),
  ('cmnr0d7cd000c04kzp1htuhtb', 'cmnqgyxef0024xshnb5b6x0k0', 'https://www.kljhhh.org/run-527-5th-july-tbd/', 'https://www.kljhhh.org/run-527-5th-july-serendah/'),
  ('cmnr0d7bl000a04kzmdfioe0w', 'cmnqgyxef0024xshnb5b6x0k0', 'https://www.kljhhh.org/run-528-2nd-august-tbd/', 'https://www.kljhhh.org/run-528-2nd-august-bukit-gasing/'),
  ('cmnr0d7ag000804kzjc74bo8i', 'cmnqgyxef0024xshnb5b6x0k0', 'https://www.kljhhh.org/run-529-6th-september-tbd/', 'https://www.kljhhh.org/run-529-6th-september-ulu-rening/'),
  ('cmnr0d78s000604kzu0k76clc', 'cmnqgyxef0024xshnb5b6x0k0', 'https://www.kljhhh.org/run-530-4th-october-tbd-2/', 'https://www.kljhhh.org/run-530-4th-october-2k-hotspring/'),
  ('cmnr0d76n000404kz7hnh9crg', 'cmnqgyxef0024xshnb5b6x0k0', 'https://www.kljhhh.org/run-531-1st-november-halloween-tbd/', 'https://www.kljhhh.org/run-531-1st-november-halloween-batang-kali-estate/'),
  -- OFH3 Blogspot Trail Posts (1)
  ('cmwkrezgb000n08l5meae7duh', 'cmltplm6i0034nbm95xzw5oyq', 'https://www.ofh3.com/2026/11/december-12-2026-ofh3-trail-405-white.html', 'https://www.ofh3.com/2026/12/december-12-2026-ofh3-trail-405-white.html'),
  -- SWH3 Trail Announcements (2)
  ('cmq9qvdzx000d04l5ozhshewj', 'cmmtdfcfl0000xam9j48eonk6', 'https://swh3.wordpress.com/2026/06/11/swh3-1795-saturday-june-14/', 'https://swh3.wordpress.com/2026/06/11/swh3-1795-saturday-june-13/'),
  ('cmvijenjd002j04js8co09g3t', 'cmmtdfcfl0000xam9j48eonk6', 'https://swh3.wordpress.com/2026/10/20/swh3-1815-sunday-october-25/', 'https://swh3.wordpress.com/2026/10/24/swh3-1815-sunday-oct-25/')
), moved AS (
  UPDATE "Event" e
  SET "sourceUrl" = v.new_url, "updatedAt" = NOW() AT TIME ZONE 'UTC'
  FROM v
  WHERE e.id = v.id AND e."sourceUrl" = v.old_url
  RETURNING e.id, v.source_id, v.new_url
)
DELETE FROM "EventLink" l
USING moved m
WHERE l."eventId" = m.id AND l."sourceId" = m.source_id AND l.url = m.new_url;

-- 3. Meetup events (18 events) --------------------------------------------
WITH v(id, source_id, old_url, new_url) AS (VALUES
  -- Asheville H3 Meetup (1)
  ('cmmsfgu9400ls04jttntdn6l7', 'cmmse564l0028vkm9yg3d1nwa', 'https://www.meetup.com/avlh3-on-on/events/311346295/', 'https://www.meetup.com/avlh3-on-on/events/314106027/'),
  -- Hogtown H3 Meetup (1)
  ('cms21qlt5003n04lje4zfy4dh', 'cmng9d6350029rhhnp97ytxzh', 'https://www.meetup.com/meetup-group-pyrddkbc/events/315844693/', 'https://www.meetup.com/meetup-group-pyrddkbc/events/316041063/'),
  -- Paris & Sans Clue H3 Meetup (1)
  ('cmtlydiut003404l7v7egz1ed', 'cmpxbi1po000q5ihnx2rugl17', 'https://www.meetup.com/parish3-schhh/events/316400208/', 'https://www.meetup.com/parish3-schhh/events/317696838/'),
  -- Savannah H3 Meetup (3)
  ('cmqjzlhvr007h04l4bxv7lob8', 'cmnov3rmm000vjghnk9qzz87o', 'https://www.meetup.com/savannah-hash-house-harriers/events/wztswtyjcmbwb/', 'https://www.meetup.com/savannah-hash-house-harriers/events/316318681/'),
  ('cmqjzlib1007l04l42o6vqraq', 'cmnov3rmm000vjghnk9qzz87o', 'https://www.meetup.com/savannah-hash-house-harriers/events/wztswtyjcmbgc/', 'https://www.meetup.com/savannah-hash-house-harriers/events/316423608/'),
  ('cmqlf1eb0007q04l56z1n6f7q', 'cmnov3rmm000vjghnk9qzz87o', 'https://www.meetup.com/savannah-hash-house-harriers/events/wztswtyjcnbcb/', 'https://www.meetup.com/savannah-hash-house-harriers/events/316519865/'),
  -- Savannah Hash House Harriers (11)
  ('cmm8twnrg000e04l5vn7wa5gd', 'cmm8nvd3n000104i8l33oxv9q', 'https://www.meetup.com/savannah-hash-house-harriers/events/rmchvtyjcfbjc/', 'https://www.meetup.com/savannah-hash-house-harriers/events/313674375/'),
  ('cmm8twnt9000i04l550rjaxz6', 'cmm8nvd3n000104i8l33oxv9q', 'https://www.meetup.com/savannah-hash-house-harriers/events/rmchvtyjcgbdb/', 'https://www.meetup.com/savannah-hash-house-harriers/events/313992240/'),
  ('cmm8twnww000q04l52uue2xg4', 'cmm8nvd3n000104i8l33oxv9q', 'https://www.meetup.com/savannah-hash-house-harriers/events/rmchvtyjcgbvb/', 'https://www.meetup.com/savannah-hash-house-harriers/events/313990506/'),
  ('cmm8two3j001204l5r51mdv35', 'cmm8nvd3n000104i8l33oxv9q', 'https://www.meetup.com/savannah-hash-house-harriers/events/rmchvtyjchbkb/', 'https://www.meetup.com/savannah-hash-house-harriers/events/314340867/'),
  ('cmm8two64001604l5xpyoxx0v', 'cmm8nvd3n000104i8l33oxv9q', 'https://www.meetup.com/savannah-hash-house-harriers/events/rmchvtyjchbsb/', 'https://www.meetup.com/savannah-hash-house-harriers/events/314465611/'),
  ('cmm8two81001a04l5golepky7', 'cmm8nvd3n000104i8l33oxv9q', 'https://www.meetup.com/savannah-hash-house-harriers/events/rmchvtyjchbcc/', 'https://www.meetup.com/savannah-hash-house-harriers/events/314585851/'),
  ('cmm8two9l001e04l54dbun8g3', 'cmm8nvd3n000104i8l33oxv9q', 'https://www.meetup.com/savannah-hash-house-harriers/events/rmchvtyjchblc/', 'https://www.meetup.com/savannah-hash-house-harriers/events/314609794/'),
  ('cmmfwo4s4002v04l1v2ddgunp', 'cmm8nvd3n000104i8l33oxv9q', 'https://www.meetup.com/savannah-hash-house-harriers/events/rmchvtyjcjbgb/', 'https://www.meetup.com/savannah-hash-house-harriers/events/314809166/'),
  ('cmmobzd7v000o04i8jktx7gye', 'cmm8nvd3n000104i8l33oxv9q', 'https://www.meetup.com/savannah-hash-house-harriers/events/rmchvtyjcjbpb/', 'https://www.meetup.com/savannah-hash-house-harriers/events/314915507/'),
  ('cmmobzdg1000s04i853nwy71f', 'cmm8nvd3n000104i8l33oxv9q', 'https://www.meetup.com/savannah-hash-house-harriers/events/rmchvtyjcjbxb/', 'https://www.meetup.com/savannah-hash-house-harriers/events/315017498/'),
  ('cmn9kdivn000404jxfifp22ov', 'cmm8nvd3n000104i8l33oxv9q', 'https://www.meetup.com/savannah-hash-house-harriers/events/bvcrwtyjcjbhc/', 'https://www.meetup.com/savannah-hash-house-harriers/events/315125221/'),
  -- Zurich H3 Meetup (1)
  ('cmq4bv9dx004f04lbv6eant1w', 'cmprfqfwd000nzkhnmtr46xo7', 'https://www.meetup.com/the-zurich-hash-house-harriers/events/313409845/', 'https://www.meetup.com/the-zurich-hash-house-harriers/events/314227399/')
), moved AS (
  UPDATE "Event" e
  SET "sourceUrl" = v.new_url, "updatedAt" = NOW() AT TIME ZONE 'UTC'
  FROM v
  WHERE e.id = v.id AND e."sourceUrl" = v.old_url
  RETURNING e.id, v.source_id, v.new_url
)
DELETE FROM "EventLink" l
USING moved m
WHERE l."eventId" = m.id AND l."sourceId" = m.source_id AND l.url = m.new_url;

COMMIT;
