-- Point 75 past Amsterdam H3 (ah3-nl) runs at a page that exists.
-- Follow-up to #3486, #3535 and #3538, which repaired other kennels' dead links.
--
-- Their main links today: 43 use the run's own ah3.nl/rundetail page and 23 use ah3.nl/nextruns/, all 404
-- (every stored link checked 2026-12-13). 9 use ah3.nl/nextrun/, which opens but lists only upcoming runs.
--
-- ah3.nl shows Harrier Central's data, and Harrier Central has a public page per run:
-- https://www.hashruns.org/AMSH3/<code>. Each row below was matched on Harrier Central's event id (it is in
-- the stored rundetail link) AND the date. The code belongs to one event, so it also works for socials, which
-- have no run number of their own, and it still works if a run is renumbered. All 75 pages opened on
-- 2026-12-13 with the run's own title.
--
-- Left alone: 13 cancelled runs, and the 13 upcoming runs, whose link the adapter updates on its next scrape.
--
-- DATA-ONLY. One statement. It moves sourceUrl, guarded on the event id, date and old link. Only for the runs
-- it moved, it then fixes this source's extra links (cmnev2yt7001rfjhnxzg11uek, Amsterdam H3 Website): 32
-- dead rundetail links become the past-runs link the adapter now emits, and 7 ah3.nl/nextrun/ links go.
-- The old rundetail links are matched by event id because the rest of the URL holds the site's API key.
-- A re-run changes nothing.
BEGIN;
SET LOCAL lock_timeout = '5s';

WITH v(id, run_date, hc_event_id, code) AS (VALUES
  ('cmnufe1e3002604l5ayxnqvel', DATE '2025-04-12', 'b30f4f9b-38f0-4ae4-8d7a-5d126b02a3f4', 'DFXTVK'),
  ('cmnufe16r002404l5l6jelqvw', DATE '2025-04-27', '124a727a-6dd0-48cb-b7a8-aa86ef3972cc', 'ZZUACX'),
  ('cmnufe0yw002204l5cz2oxpya', DATE '2025-05-04', '42e108dc-3aa8-4fc7-8944-da4f972d6e3e', 'ENZMPN'),
  ('cmnufe0rc002004l5gfi0zfap', DATE '2025-05-18', '37286083-6f89-43c6-812c-e67a39479e77', 'GPQCBE'),
  ('cmnufe0k1001y04l5k24wcro1', DATE '2025-05-25', 'acf31729-343a-4790-8933-90f9c72ed9f2', 'RNFXNV'),
  ('cmnufe0hd001w04l51sx44g71', DATE '2025-06-08', '52077f01-1f6f-4275-9c31-fafc2cab6a7b', 'NUCZYG'),
  ('cmnufe0em001u04l5kwbfnoe4', DATE '2025-06-21', '4eac3f61-b577-4b1d-ba74-1fad0559b0e2', 'KGKXGW'),
  ('cmnufe0bf001s04l54o1cfbko', DATE '2025-07-02', '05d11dcd-fd70-4599-8018-9ed46337ebb5', 'FSRWUP'),
  ('cmnufe04e001q04l55xmeil9d', DATE '2025-07-06', '08635226-3be1-4f0c-b0a0-3fc6be696d15', 'RBSUDB'),
  ('cmnufdzua001o04l5su5xvhbd', DATE '2025-07-20', 'd41b8f6f-88b7-4809-ba87-360af94a004d', 'FXXZJB'),
  ('cmnufdzrm001m04l5j2n682m8', DATE '2025-08-02', '30bd86d0-cb7f-4145-ae70-cc39277fd438', 'AFXUVQ'),
  ('cmnufdzo8001k04l5el5s1hq9', DATE '2025-08-09', '70e45a25-1c88-4350-aeed-407ae02579f4', 'ZPKRUR'),
  ('cmnufdzga001i04l5havaovf6', DATE '2025-08-17', '34afc872-4093-4bbf-9f95-d4f324c6a446', 'TYKQQS'),
  ('cmnufdzdj001g04l5kqnrgbk5', DATE '2025-08-20', 'cf2ee524-37bd-4b62-a8c9-108155e8e2b5', 'LNYPCN'),
  ('cmnufdz5d001e04l58f0h08lq', DATE '2025-09-07', '1017fc88-34c6-481c-8414-df7dcd319265', 'ZCGNDE'),
  ('cmnufdyyt001c04l58jdmg35c', DATE '2025-09-20', '11a0a16d-f8a0-435c-b4f3-2bcbb1612420', 'MHURNB'),
  ('cmnufdyq4001a04l5wneq0cjl', DATE '2025-10-05', '3fc8bb4b-597d-4b37-b06a-63d4f1034874', 'YLUVGX'),
  ('cmnufdykf001804l5cwozy7mv', DATE '2025-10-11', '65a9ac73-f89b-411f-beeb-08cb0e43f7f7', 'HCBQMT'),
  ('cmnufdycr001604l5cp2lb9cb', DATE '2025-10-19', 'cbf6cf02-9eae-4003-b459-842f97577926', 'UGCSZP'),
  ('cmnufdy5j001404l5ss2s0wbi', DATE '2025-10-25', '79819ee8-05f9-44bb-8d19-7f9b9f80343f', 'LBURUH'),
  ('cmnufdxwm001204l5ybdvwgfd', DATE '2025-11-02', '476b6c60-2d32-4e8a-83a5-f9f10baf7687', 'PGMZYC'),
  ('cmnufdxn7001004l5g73mr7ns', DATE '2025-11-16', 'a15c310b-1a86-4d97-8415-75dca04e08ac', 'NQYWXZ'),
  ('cmnufdxka000y04l5vdo7xy9g', DATE '2025-11-23', '0595b066-b061-4b35-8780-d7471c541c5f', 'AJKSBK'),
  ('cmnufdx9i000w04l599t1wp0t', DATE '2025-11-30', 'f58def8c-9825-4e2d-9672-c2b79ca5f037', 'RUCNSQ'),
  ('cmnufdx5q000u04l5eqzaqlg6', DATE '2025-12-13', '0c873e66-dc6f-440d-a31d-6a7061eca779', 'THRPSN'),
  ('cmnufdwww000s04l50e1z6i21', DATE '2025-12-20', '7d987352-e644-4d96-83ab-f96b8b9b67e3', 'VYYRZG'),
  ('cmnufdwug000q04l5apyjd4sh', DATE '2026-01-03', '3a43e3e0-3c90-4cf6-871e-436cefcac58c', 'ZTFBLQ'),
  ('cmnufdwkm000o04l5qdhqdn82', DATE '2026-01-11', '066edb35-4e29-48b3-85e9-6a208e570067', 'NVBAPH'),
  ('cmnufdwhg000m04l5jibf3764', DATE '2026-01-18', 'e00ce00f-3db5-460f-a034-2ea253f84fc1', 'QYUWRW'),
  ('cmnufdwev000k04l5cw3uvvnw', DATE '2026-01-25', '6774d2f3-6e81-4dc3-9e2b-7ef76fa4c7a7', 'QUTXDE'),
  ('cmnufdw4h000i04l5bpc7lwhc', DATE '2026-02-01', 'cd3a7593-5c49-480d-8df2-1ee82ab62b8f', 'MDKAJV'),
  ('cmnufdvu2000g04l5x8wf1sla', DATE '2026-02-07', '66faa2cc-1870-4737-a784-0205d4d75d0f', 'LLXBHU'),
  ('cmnufdvqs000e04l5yk06p2fx', DATE '2026-02-21', 'ff0fd508-4c21-4423-a13e-43df19726c9d', 'NPGXUX'),
  ('cmnufdvhn000c04l5jbdkvrm7', DATE '2026-03-01', '115a1f1f-3de5-450f-b1ae-b277ccbadef2', 'LKBHYD'),
  ('cmnufdvd0000a04l5frv7p2jl', DATE '2026-03-08', '5e3d764c-07be-4c5d-b0b0-a52d1cf36b8d', 'PQNAVA'),
  ('cmnufdv96000804l5xw2okbsk', DATE '2026-03-14', '21730e88-8703-4263-9b7b-c82f62c5ed14', 'BQDUYG'),
  ('cmnufdv42000604l5yckawsmv', DATE '2026-03-21', 'dcd78039-ef4a-4120-a329-84c5dce553ab', 'WRFZWK'),
  ('cmnufduw3000404l5dok5sif3', DATE '2026-03-28', 'f17b749e-f617-488a-9b8f-561758a5f2bc', 'UJSUQK'),
  ('cmnev4g9j001004l8icigv4jx', DATE '2026-04-04', '80b7d21b-0fa5-45b3-aa32-8995420ca7b9', 'BXYNZY'),
  ('cmnev4gms001804l8dnzol6zc', DATE '2026-04-12', '155d76ab-2345-4189-a851-206336924968', 'MGLFFX'),
  ('cmo5w7b9w000204l4j7hfay8z', DATE '2026-04-19', '4337f763-dd05-4de6-a576-df9c46d936b5', 'MPMCXS'),
  ('cmnev4gsp001c04l82fy2tvs5', DATE '2026-04-26', '84e6475e-d477-4666-8fad-93368ac14ed2', 'VNGBCN'),
  ('cmnev4guf001f04l851cs2tom', DATE '2026-05-03', '9698f221-6101-4433-ad4c-ac278148512d', 'NLBGQW'),
  ('cmnev4gxs001m04l8fyzq46rr', DATE '2026-05-17', 'bd2cc064-c1e8-4ecb-94a1-6f595b92c9f8', 'VQXGJS'),
  ('cmnev4h1e001u04l80jbvz8tw', DATE '2026-05-31', 'f0018108-54a4-4b50-a311-620581259751', 'GWKJAC'),
  ('cmnev4h2l001w04l8ia28zt6w', DATE '2026-06-07', '9835d6fa-2491-4fa2-9a86-c7378f229c83', 'FJLZCU'),
  ('cmon1jydx000a04lbhfo7e2x0', DATE '2026-06-13', 'bb9ce5dc-0cc2-49b0-b4a0-326e9647ec11', 'NYKDJJ'),
  ('cmnufce11000b04jrd6krbf2y', DATE '2026-06-21', 'd9abce83-7f1d-4e4d-a7e5-16058b7c9211', 'HPNZPV'),
  ('cmqwlyo5x001g04jrp4n685xg', DATE '2026-06-27', 'd22dec03-f6e1-4316-9c6c-bd4c46bbd0d8', 'XFRGRF'),
  ('cmnev4h5m001y04l83716gdbm', DATE '2026-06-28', 'c037b0d8-c41b-46c2-aa18-6efa7059e5a0', 'PHEXMN'),
  ('cmoblyuy2000504jr07uey2l8', DATE '2026-07-04', 'cbffe883-cadb-4ad1-937d-24b417891879', 'MXDGVU'),
  ('cmqziv8ci000804joow0r3kv3', DATE '2026-07-07', '0d6c692d-dc03-41e7-abab-db17c96c6ca0', 'UWTFFH'),
  ('cmqziv8h8000a04joxlqa7bww', DATE '2026-07-11', 'f4e30a3b-337f-4dbe-a464-ce7a602b86ab', 'PQGJCT'),
  ('cmnufceff000g04jrz1v3j8yz', DATE '2026-07-12', '01101774-d5c8-435c-8c1a-062d2587f4ec', 'EVAYPY'),
  ('cmnufcejt000i04jrl4w8aljt', DATE '2026-07-19', 'be617007-00cd-44ce-9acc-b2988ad7c021', 'LXACKL'),
  ('cmryf0avm000w04jxciju9il8', DATE '2026-07-23', 'e6190d54-7e88-45ae-b11b-034871683017', 'TAQTDF'),
  ('cmnufceuy000k04jr9smd2oa2', DATE '2026-07-24', 'f3fa1ccc-ec34-4a5a-8e71-e3c9fc8b0d8c', 'ELFPTG'),
  ('cmnufcezf000m04jr9v5ld9y7', DATE '2026-07-25', '31b84c7c-3bd5-45da-98e6-7fcf362860f4', 'RAAZAE'),
  ('cmnufcf06000o04jrqmi30peq', DATE '2026-07-26', 'dc11bd17-78c2-4a71-be6a-e10f218961a3', 'NTPCLB'),
  ('cmnufcfay000q04jrjevp2a76', DATE '2026-08-01', 'e50bfca4-4105-4433-aff4-0aea7bbf95ba', 'YBUSHM'),
  ('cmru4oqz4000u04jxzpsk8s52', DATE '2026-08-08', '01da5c40-6dce-4f4e-ae3d-870dbe7a83ec', 'GRALXE'),
  ('cmph1szr600l704i8s020owdy', DATE '2026-08-15', 'c1531885-43bf-4bb9-9c99-15f56f21a2d7', 'QRSRDD'),
  ('cmnufcfbo000s04jrub60tg7u', DATE '2026-08-29', '89451765-e701-4778-a4ef-4d05507897f1', 'JFWVMC'),
  ('cmq5gl2pd000h04l5f7o0eu8k', DATE '2026-09-06', 'c38ce15c-6748-488d-b530-bd03027c4fd2', 'ZNUMWS'),
  ('cms19w13a002s04laerh1wopa', DATE '2026-09-19', '3bb125ef-4726-4392-b438-e06d2240fdc2', 'AMQSXH'),
  ('cmukq339r005c04ia41luaqqh', DATE '2026-09-27', '1872abd5-7672-46e1-84c2-d606b43dfa47', 'SDJRKH'),
  ('cmstupj28000w04la5626rvf6', DATE '2026-10-03', '92347cbe-10a4-45dc-a230-ef6578f17884', 'TUFYJP'),
  ('cmuz0hkd6002m04kwgpk5lp1n', DATE '2026-10-07', '32be6c19-74ec-4fdf-9d8c-acb69ffab345', 'ZWEFGX'),
  ('cmrk4lsn8000v04juc5mtjwcj', DATE '2026-10-11', '56e30357-a0d4-45b1-beef-da0798f986a5', 'NNGXXM'),
  ('cmru4or28000y04jxzytwqbcz', DATE '2026-10-17', '934933af-28a4-4b35-8b7c-f3e966a6ebbd', 'EFWMRP'),
  ('cmvhl7n0f000u04jvdexzi19r', DATE '2026-10-20', '0d36e9bd-8d8e-46f4-96d7-19cff1dbee7a', 'NFUAXR'),
  ('cms5k7k0c003u04lj3xw655xo', DATE '2026-10-24', '36ab64bc-7843-4e69-94e2-a237b0be91e9', 'DCWCGV'),
  ('cms2pbvdn004x04l8jyrjqamc', DATE '2026-10-31', '58adaaa4-ce4e-4e34-838a-e31b15456185', 'YNQTDD'),
  ('cms5k7k1v003x04lj5pee6eay', DATE '2026-11-14', '049ffd61-49b0-43f0-8c62-db50da76cc26', 'LHJJPJ'),
  ('cmrip5xzt000x04jyh8wtmp6a', DATE '2026-11-29', '0d8cbc48-7587-4150-b568-0c9616cd923a', 'MQMZUS')
), moved AS (
  UPDATE "Event" e
  SET "sourceUrl" = 'https://www.hashruns.org/AMSH3/' || v.code, "updatedAt" = NOW() AT TIME ZONE 'UTC'
  FROM v
  WHERE e.id = v.id AND e.date::date = v.run_date
    AND (e."sourceUrl" IN ('https://ah3.nl/nextruns/', 'https://ah3.nl/nextrun/')
      OR e."sourceUrl" LIKE 'https://ah3.nl/rundetail?%publiceventid=' || v.hc_event_id)
  RETURNING e.id, v.hc_event_id
), relinked AS (
  UPDATE "EventLink" l
  SET url = 'https://ah3.nl/previous/#' || m.hc_event_id
  FROM moved m
  WHERE l."eventId" = m.id AND l."sourceId" = 'cmnev2yt7001rfjhnxzg11uek'
    AND l.url LIKE 'https://ah3.nl/rundetail?%publiceventid=' || m.hc_event_id
)
DELETE FROM "EventLink" l
USING moved m
WHERE l."eventId" = m.id AND l."sourceId" = 'cmnev2yt7001rfjhnxzg11uek' AND l.url = 'https://ah3.nl/nextrun/';

COMMIT;
