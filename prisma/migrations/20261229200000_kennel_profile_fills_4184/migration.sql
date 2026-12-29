-- Fill empty kennel profile fields found by the kennel deep dives. Only empty
-- columns change, so a value an admin or misman has set stays. Refs #4184.
BEGIN;
SET LOCAL lock_timeout = '5s';

UPDATE "Kennel" SET "foundedYear" = 2016, "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'knightvillian' AND "foundedYear" IS NULL;
UPDATE "Kennel" SET "founder" = 'Mouth Finger Dick', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'knightvillian' AND NULLIF(BTRIM("founder"), '') IS NULL;
UPDATE "Kennel" SET "parentKennelCode" = 'pormeh3', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'knightvillian' AND NULLIF(BTRIM("parentKennelCode"), '') IS NULL;
UPDATE "Kennel" SET "hashCash" = '$5', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'knightvillian' AND NULLIF(BTRIM("hashCash"), '') IS NULL;
UPDATE "Kennel" SET "facebookUrl" = 'https://www.facebook.com/profile.php?id=61560447161375', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'cah3' AND NULLIF(BTRIM("facebookUrl"), '') IS NULL;
UPDATE "Kennel" SET "logoUrl" = 'https://sdh3.com/ironrule/images/IRH3.gif', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'irh3-sd' AND NULLIF(BTRIM("logoUrl"), '') IS NULL;
UPDATE "Kennel" SET "founder" = 'Terry ''Apollo'' Ede (co-founders Mr. Spock, Van Go)', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'irh3-sd' AND NULLIF(BTRIM("founder"), '') IS NULL;
UPDATE "Kennel" SET "parentKennelCode" = 'sdh3', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'irh3-sd' AND NULLIF(BTRIM("parentKennelCode"), '') IS NULL;
UPDATE "Kennel" SET "gm" = 'Rooster Cockburn and Manhandler', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'irh3-sd' AND NULLIF(BTRIM("gm"), '') IS NULL;
UPDATE "Kennel" SET "hareRaiser" = 'Rickashaw', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'irh3-sd' AND NULLIF(BTRIM("hareRaiser"), '') IS NULL;
UPDATE "Kennel" SET "foundedYear" = 2001, "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'survivor-h3' AND "foundedYear" IS NULL;
UPDATE "Kennel" SET "founder" = 'Tickle My Twinky (co-founder Turd Bird)', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'survivor-h3' AND NULLIF(BTRIM("founder"), '') IS NULL;
UPDATE "Kennel" SET "hashCash" = '$6', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'survivor-h3' AND NULLIF(BTRIM("hashCash"), '') IS NULL;
UPDATE "Kennel" SET "foundedYear" = 1994, "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'jhav-h3' AND "foundedYear" IS NULL;
UPDATE "Kennel" SET "founder" = 'Patrick ''No$cents'' Cash (co-founders Tim ''Cowboy Schlize'' Minnehan, Joseph ''Two by Four'' Beam, Cindy ''Callgirl'' Castro-Minnehan)', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'jhav-h3' AND NULLIF(BTRIM("founder"), '') IS NULL;
UPDATE "Kennel" SET "contactName" = 'Grand Master: Dances with Sheep', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'kyoto-h3' AND NULLIF(BTRIM("contactName"), '') IS NULL;
UPDATE "Kennel" SET "facebookUrl" = 'https://facebook.com/kljhhh', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'kljhhh' AND NULLIF(BTRIM("facebookUrl"), '') IS NULL;
UPDATE "Kennel" SET "instagramHandle" = 'kljuniorhash', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'kljhhh' AND NULLIF(BTRIM("instagramHandle"), '') IS NULL;
UPDATE "Kennel" SET "hashCash" = 'Guests RM10 per child per run; adults free', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'kljhhh' AND NULLIF(BTRIM("hashCash"), '') IS NULL;
UPDATE "Kennel" SET "contactEmail" = 'onsec.kljhhh@gmail.com', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'kljhhh' AND NULLIF(BTRIM("contactEmail"), '') IS NULL;
UPDATE "Kennel" SET "mailingListUrl" = 'https://KLJHHH.us12.list-manage.com/subscribe?u=32d99278630c2a9569858ab8c&id=e2d3c6bdc6', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'kljhhh' AND NULLIF(BTRIM("mailingListUrl"), '') IS NULL;
UPDATE "Kennel" SET "contactEmail" = 'ft.eustish3@gmail.com', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'feh3' AND NULLIF(BTRIM("contactEmail"), '') IS NULL;
UPDATE "Kennel" SET "founder" = 'Frank Arnold', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'feh3' AND NULLIF(BTRIM("founder"), '') IS NULL;
UPDATE "Kennel" SET "facebookUrl" = 'https://www.facebook.com/groups/1645429635716687', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'fwh3' AND NULLIF(BTRIM("facebookUrl"), '') IS NULL;
UPDATE "Kennel" SET "contactEmail" = 'Ftworthh3@gmail.com', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'fwh3' AND NULLIF(BTRIM("contactEmail"), '') IS NULL;
UPDATE "Kennel" SET "founder" = 'Clark ''Tinkerbell'' Briggs (co-founders Ron ''More Head'' Morehead, Tony ''Pea Shooter'' Parone)', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'fwh3' AND NULLIF(BTRIM("founder"), '') IS NULL;
UPDATE "Kennel" SET "parentKennelCode" = 'dh3-tx', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'fwh3' AND NULLIF(BTRIM("parentKennelCode"), '') IS NULL;
UPDATE "Kennel" SET "facebookUrl" = 'https://www.facebook.com/groups/1645429635716687', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'duhhh' AND NULLIF(BTRIM("facebookUrl"), '') IS NULL;
UPDATE "Kennel" SET "founder" = 'Aaron ''71-1'' Podraza (co-founder Jaclyn ''Sucks 4 U'' Arpin)', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'duhhh' AND NULLIF(BTRIM("founder"), '') IS NULL;
UPDATE "Kennel" SET "foundedYear" = 2004, "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'gatr-h3' AND "foundedYear" IS NULL;
UPDATE "Kennel" SET "facebookUrl" = 'https://www.facebook.com/gatrh3', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'gatr-h3' AND NULLIF(BTRIM("facebookUrl"), '') IS NULL;
UPDATE "Kennel" SET "logoUrl" = 'https://secure.gravatar.com/blavatar/1f45d3bbd84ab88a7db3fe82e911e3016a4670f22c7caf5767ebb4d182c31526?s=200', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'gatr-h3' AND NULLIF(BTRIM("logoUrl"), '') IS NULL;
UPDATE "Kennel" SET "founder" = 'Doofus White Boy', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'gatr-h3' AND NULLIF(BTRIM("founder"), '') IS NULL;
UPDATE "Kennel" SET "foundedYear" = 2001, "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'galh3' AND "foundedYear" IS NULL;
UPDATE "Kennel" SET "website" = 'https://h4.org/other-kennels', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'galh3' AND NULLIF(BTRIM("website"), '') IS NULL;
UPDATE "Kennel" SET "facebookUrl" = 'https://www.facebook.com/GalvIsleH3', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'galh3' AND NULLIF(BTRIM("facebookUrl"), '') IS NULL;
UPDATE "Kennel" SET "scheduleDayOfWeek" = 'Saturday', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'galh3' AND NULLIF(BTRIM("scheduleDayOfWeek"), '') IS NULL;
UPDATE "Kennel" SET "scheduleTime" = '3:00 PM', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'galh3' AND NULLIF(BTRIM("scheduleTime"), '') IS NULL;
UPDATE "Kennel" SET "scheduleFrequency" = 'Monthly', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'galh3' AND NULLIF(BTRIM("scheduleFrequency"), '') IS NULL;
UPDATE "Kennel" SET "founder" = 'Jason Elkins', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'galh3' AND NULLIF(BTRIM("founder"), '') IS NULL;
UPDATE "Kennel" SET "parentKennelCode" = 'h4-tx', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'galh3' AND NULLIF(BTRIM("parentKennelCode"), '') IS NULL;
UPDATE "Kennel" SET "founder" = 'Malcolm Sargent', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'bristol-grey' AND NULLIF(BTRIM("founder"), '') IS NULL;
UPDATE "Kennel" SET "parentKennelCode" = 'hkh3', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'bristol-grey' AND NULLIF(BTRIM("parentKennelCode"), '') IS NULL;
UPDATE "Kennel" SET "contactEmail" = 'webmaster@bristolhash.org.uk', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'bristol-grey' AND NULLIF(BTRIM("contactEmail"), '') IS NULL;
UPDATE "Kennel" SET "foundedYear" = 1990, "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'eh3-or' AND "foundedYear" IS NULL;
UPDATE "Kennel" SET "founder" = 'Joe ''Questionable Gender'' Moyle (co-founder Todd ''Hugh Mungus'' Bosworth)', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'eh3-or' AND NULLIF(BTRIM("founder"), '') IS NULL;
UPDATE "Kennel" SET "facebookUrl" = 'https://www.facebook.com/groups/1868795496725512/', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'eh3-ab' AND NULLIF(BTRIM("facebookUrl"), '') IS NULL;
UPDATE "Kennel" SET "contactEmail" = 'edmontoneh3@gmail.com', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'eh3-ab' AND NULLIF(BTRIM("contactEmail"), '') IS NULL;
UPDATE "Kennel" SET "founder" = 'John ''Splash N Dash'' Cosco (co-founder Mike ''Love Canal'' Rust)', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'eh3-ab' AND NULLIF(BTRIM("founder"), '') IS NULL;
UPDATE "Kennel" SET "hashCash" = '$10', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'fdtdd' AND NULLIF(BTRIM("hashCash"), '') IS NULL;
UPDATE "Kennel" SET "facebookUrl" = 'https://www.facebook.com/groups/1732480566973132/', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'giggity-h3' AND NULLIF(BTRIM("facebookUrl"), '') IS NULL;
UPDATE "Kennel" SET "hashCash" = '$5', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'giggity-h3' AND NULLIF(BTRIM("hashCash"), '') IS NULL;
UPDATE "Kennel" SET "facebookUrl" = 'https://www.facebook.com/groups/FrankfurtH3/', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'ffmh3' AND NULLIF(BTRIM("facebookUrl"), '') IS NULL;
UPDATE "Kennel" SET "founder" = 'Terry Morrow (co-founder Geoff Lewis)', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'gch3-au' AND NULLIF(BTRIM("founder"), '') IS NULL;
UPDATE "Kennel" SET "parentKennelCode" = 'sh3-au', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'gch3-au' AND NULLIF(BTRIM("parentKennelCode"), '') IS NULL;
UPDATE "Kennel" SET "logoUrl" = 'https://hawaii.gotothehash.net/i/h5.png', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'h5-hi' AND NULLIF(BTRIM("logoUrl"), '') IS NULL;
UPDATE "Kennel" SET "founder" = 'Castel Myers (co-founders Russ Hoylman, Hutch Hutchinson, Dave Benson, Dick Hoyer)', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'h5-hi' AND NULLIF(BTRIM("founder"), '') IS NULL;
UPDATE "Kennel" SET "parentKennelCode" = 'bkk-h3', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'h5-hi' AND NULLIF(BTRIM("parentKennelCode"), '') IS NULL;
UPDATE "Kennel" SET "founder" = 'Dirtbag', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'halvemein' AND NULLIF(BTRIM("founder"), '') IS NULL;
UPDATE "Kennel" SET "mailingListUrl" = 'https://www.hmhhh.com/index.php?log=list.con', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'halvemein' AND NULLIF(BTRIM("mailingListUrl"), '') IS NULL;
UPDATE "Kennel" SET "instagramHandle" = 'hashhousehorrors', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'hhhorrors' AND NULLIF(BTRIM("instagramHandle"), '') IS NULL;
UPDATE "Kennel" SET "contactEmail" = 'hhhorrors@gmail.com', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'hhhorrors' AND NULLIF(BTRIM("contactEmail"), '') IS NULL;
UPDATE "Kennel" SET "founder" = 'Wes ''P.M. Wes'' Williams', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'gch3' AND NULLIF(BTRIM("founder"), '') IS NULL;
UPDATE "Kennel" SET "hashCash" = '$5 (virgins free)', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'gsh3' AND NULLIF(BTRIM("hashCash"), '') IS NULL;
UPDATE "Kennel" SET "founder" = 'Pink Cosmo (co-founders Gazelleria, Goat Touch Me, Midget Rodeo, Pretty Bi (but No Brown Eye))', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'gsh3' AND NULLIF(BTRIM("founder"), '') IS NULL;
UPDATE "Kennel" SET "parentKennelCode" = 'savh3', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'gsh3' AND NULLIF(BTRIM("parentKennelCode"), '') IS NULL;
UPDATE "Kennel" SET "founder" = 'Fullerair and Sweetie', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'hayama-4h' AND NULLIF(BTRIM("founder"), '') IS NULL;
UPDATE "Kennel" SET "scheduleTime" = '3:00 PM', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'hayama-4h' AND NULLIF(BTRIM("scheduleTime"), '') IS NULL;
UPDATE "Kennel" SET "hashCash" = 'First visit free; second HK$150; then HK$400/month (bus HK$60 return, HK$30 one way)', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'hkh3' AND NULLIF(BTRIM("hashCash"), '') IS NULL;
UPDATE "Kennel" SET "foundedYear" = 1982, "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'hagueh3' AND "foundedYear" IS NULL;
UPDATE "Kennel" SET "founder" = 'Duncan ''MacDrunken'' McGregor', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'hagueh3' AND NULLIF(BTRIM("founder"), '') IS NULL;
UPDATE "Kennel" SET "parentKennelCode" = 'ph3-my', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'hagueh3' AND NULLIF(BTRIM("parentKennelCode"), '') IS NULL;
UPDATE "Kennel" SET "foundedYear" = 1993, "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'gph3' AND "foundedYear" IS NULL;
UPDATE "Kennel" SET "founder" = 'Burt ''Tongueless'' Greenspan (co-founders Snakeless, Crab Claws, Fits In Kalal)', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'gph3' AND NULLIF(BTRIM("founder"), '') IS NULL;
UPDATE "Kennel" SET "parentKennelCode" = 'sfh3', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'gph3' AND NULLIF(BTRIM("parentKennelCode"), '') IS NULL;
UPDATE "Kennel" SET "hashCash" = '$5', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'gph3' AND NULLIF(BTRIM("hashCash"), '') IS NULL;
UPDATE "Kennel" SET "hashCash" = '$5 (virgins free)', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'hah3-sd' AND NULLIF(BTRIM("hashCash"), '') IS NULL;
UPDATE "Kennel" SET "foundedYear" = 2020, "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'h6' AND "foundedYear" IS NULL;
UPDATE "Kennel" SET "founder" = 'Facedown Ass Up / Lazy Lay (co-founder Virgin Captain)', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'h6' AND NULLIF(BTRIM("founder"), '') IS NULL;
UPDATE "Kennel" SET "parentKennelCode" = 'wildcard-h3', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'h6' AND NULLIF(BTRIM("parentKennelCode"), '') IS NULL;
UPDATE "Kennel" SET "logoUrl" = 'https://secure.gravatar.com/blavatar/954d72d32f20b6754cdf35da23b0987fd53ec900d2743b39c2f737ae605109df?s=200', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'bkk-harriettes' AND NULLIF(BTRIM("logoUrl"), '') IS NULL;
UPDATE "Kennel" SET "hashCash" = 'Visiting Harriettes ฿200; visiting Harriers ฿300', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'bkk-harriettes' AND NULLIF(BTRIM("hashCash"), '') IS NULL;
UPDATE "Kennel" SET "scheduleTime" = '5:15 PM', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'bkk-harriettes' AND NULLIF(BTRIM("scheduleTime"), '') IS NULL;
UPDATE "Kennel" SET "logoUrl" = 'https://digitalpress.fra1.cdn.digitaloceanspaces.com/g980uce/2023/01/23031203_116278865807130_134772556467493425_n-2.jpg', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'h4' AND NULLIF(BTRIM("logoUrl"), '') IS NULL;
UPDATE "Kennel" SET "hashCash" = '$7', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'h4' AND NULLIF(BTRIM("hashCash"), '') IS NULL;
UPDATE "Kennel" SET "founder" = 'Grinding Nemo (co-founders Pebbles for Pussy, G.T.O.)', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'h4' AND NULLIF(BTRIM("founder"), '') IS NULL;
UPDATE "Kennel" SET "parentKennelCode" = 'mvh3', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'h4' AND NULLIF(BTRIM("parentKennelCode"), '') IS NULL;
UPDATE "Kennel" SET "foundedYear" = 1995, "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'hockessin' AND "foundedYear" IS NULL;
UPDATE "Kennel" SET "founder" = 'Robert ''Cribsnatcher'' Auer', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'hockessin' AND NULLIF(BTRIM("founder"), '') IS NULL;
UPDATE "Kennel" SET "founder" = 'Duncan ''Plunger'' Plastow', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'hogtownh3' AND NULLIF(BTRIM("founder"), '') IS NULL;
UPDATE "Kennel" SET "hashCash" = 'Free', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'ich3' AND NULLIF(BTRIM("hashCash"), '') IS NULL;
UPDATE "Kennel" SET "contactEmail" = 'ironcityh3@gmail.com', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'ich3' AND NULLIF(BTRIM("contactEmail"), '') IS NULL;
UPDATE "Kennel" SET "logoUrl" = 'https://ithacah3.org/wp-content/uploads/2022/10/IH3-mug.png', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'ih3' AND NULLIF(BTRIM("logoUrl"), '') IS NULL;
UPDATE "Kennel" SET "founder" = 'Kevin ''Hollywood'' Candee (co-founder Marc ''Crotchsmear'' Kratschmar)', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'ih3' AND NULLIF(BTRIM("founder"), '') IS NULL;
UPDATE "Kennel" SET "founder" = 'Ima Luuuger (co-founders Heiferfearzen, Allofher Fist)', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'hump-d' AND NULLIF(BTRIM("founder"), '') IS NULL;
UPDATE "Kennel" SET "hashCash" = '$6', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'indyh3' AND NULLIF(BTRIM("hashCash"), '') IS NULL;
UPDATE "Kennel" SET "contactEmail" = 'mom@indyhhh.com', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'indyh3' AND NULLIF(BTRIM("contactEmail"), '') IS NULL;
UPDATE "Kennel" SET "founder" = 'Trojan Whore', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'indyh3' AND NULLIF(BTRIM("founder"), '') IS NULL;
UPDATE "Kennel" SET "logoUrl" = 'https://hashruns.org/api/media/harrier/Hebe%20H3.png', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'hebe-h3' AND NULLIF(BTRIM("logoUrl"), '') IS NULL;
UPDATE "Kennel" SET "hashCash" = 'HK$70 Harriers, HK$30 Harriettes', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'hebe-h3' AND NULLIF(BTRIM("hashCash"), '') IS NULL;
UPDATE "Kennel" SET "website" = 'https://hashruns.org/hebeh3', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'hebe-h3' AND NULLIF(BTRIM("website"), '') IS NULL;
UPDATE "Kennel" SET "founder" = 'Fast Chug (co-founder Chihuahua)', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'kch3' AND NULLIF(BTRIM("founder"), '') IS NULL;
UPDATE "Kennel" SET "parentKennelCode" = 'sdh3', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'kch3' AND NULLIF(BTRIM("parentKennelCode"), '') IS NULL;
UPDATE "Kennel" SET "foundedYear" = 1993, "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'kwh3' AND "foundedYear" IS NULL;
UPDATE "Kennel" SET "founder" = 'Tom ''Bridge Bandit'' Scow (co-founder Maura ''Slomo'' Smith)', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'kwh3' AND NULLIF(BTRIM("founder"), '') IS NULL;
UPDATE "Kennel" SET "hashCash" = '$7 (virgins free)', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'h4-tx' AND NULLIF(BTRIM("hashCash"), '') IS NULL;
UPDATE "Kennel" SET "paymentLink" = 'https://linktr.ee/houstonh3', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'h4-tx' AND NULLIF(BTRIM("paymentLink"), '') IS NULL;
UPDATE "Kennel" SET "founder" = 'Jay ''Captain Lewd'' Gore', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'h4-tx' AND NULLIF(BTRIM("founder"), '') IS NULL;
UPDATE "Kennel" SET "parentKennelCode" = 'philly-h3', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'h4-tx' AND NULLIF(BTRIM("parentKennelCode"), '') IS NULL;
UPDATE "Kennel" SET "founder" = 'YOU''LL GO BLIND!!! (co-founder Crouching Tiger, Hidden Jacob)', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'kawh3' AND NULLIF(BTRIM("founder"), '') IS NULL;
UPDATE "Kennel" SET "logoUrl" = 'https://coloradoh3.com/wp-content/uploads/2023/03/228161.png', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'kimchi-h3' AND NULLIF(BTRIM("logoUrl"), '') IS NULL;
UPDATE "Kennel" SET "hashCash" = '$7 (some special runs $10-$12)', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'kimchi-h3' AND NULLIF(BTRIM("hashCash"), '') IS NULL;
UPDATE "Kennel" SET "founder" = 'Nuthin'' But Net (co-founder Crying Game)', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'kimchi-h3' AND NULLIF(BTRIM("founder"), '') IS NULL;
UPDATE "Kennel" SET "foundedYear" = 1994, "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'humpin-sd' AND "foundedYear" IS NULL;
UPDATE "Kennel" SET "founder" = 'Sex Cadet', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'humpin-sd' AND NULLIF(BTRIM("founder"), '') IS NULL;
UPDATE "Kennel" SET "parentKennelCode" = 'okinawa-h3', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'humpin-sd' AND NULLIF(BTRIM("parentKennelCode"), '') IS NULL;
UPDATE "Kennel" SET "instagramHandle" = 'gynoh3', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'gynoh3' AND NULLIF(BTRIM("instagramHandle"), '') IS NULL;
UPDATE "Kennel" SET "facebookUrl" = 'https://www.facebook.com/MemphisH3', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'gynoh3' AND NULLIF(BTRIM("facebookUrl"), '') IS NULL;
UPDATE "Kennel" SET "contactEmail" = 'MemphisH3@gmail.com', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'gynoh3' AND NULLIF(BTRIM("contactEmail"), '') IS NULL;
UPDATE "Kennel" SET "foundedYear" = 1989, "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'dcfmh3' AND "foundedYear" IS NULL;
UPDATE "Kennel" SET "founder" = 'Ray ''Rambo'' Edwards', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'dcfmh3' AND NULLIF(BTRIM("founder"), '') IS NULL;
UPDATE "Kennel" SET "foundedYear" = 1999, "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'fcmh3' AND "foundedYear" IS NULL;
UPDATE "Kennel" SET "website" = 'http://hhhinchicago.com/', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'fcmh3' AND NULLIF(BTRIM("website"), '') IS NULL;
UPDATE "Kennel" SET "hashCash" = '$5', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'fcmh3' AND NULLIF(BTRIM("hashCash"), '') IS NULL;
UPDATE "Kennel" SET "hashCash" = '$7 (virgins free)', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'hswtf-h3' AND NULLIF(BTRIM("hashCash"), '') IS NULL;
UPDATE "Kennel" SET "facebookUrl" = 'https://www.facebook.com/groups/134715146624569/', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'hswtf-h3' AND NULLIF(BTRIM("facebookUrl"), '') IS NULL;
UPDATE "Kennel" SET "contactEmail" = 'hswtfh3@gmail.com', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'hswtf-h3' AND NULLIF(BTRIM("contactEmail"), '') IS NULL;
UPDATE "Kennel" SET "founder" = 'Sniff Then Penetrate', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'hswtf-h3' AND NULLIF(BTRIM("founder"), '') IS NULL;
UPDATE "Kennel" SET "parentKennelCode" = 'twh3', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'hswtf-h3' AND NULLIF(BTRIM("parentKennelCode"), '') IS NULL;
UPDATE "Kennel" SET "foundedYear" = 2003, "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'iron-pussy' AND "foundedYear" IS NULL;
UPDATE "Kennel" SET "founder" = 'Mud Pie and Fishballs', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'iron-pussy' AND NULLIF(BTRIM("founder"), '') IS NULL;
UPDATE "Kennel" SET "logoUrl" = 'https://www.phuket-hhh.com/images/ironpussy-logo.png', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'iron-pussy' AND NULLIF(BTRIM("logoUrl"), '') IS NULL;
UPDATE "Kennel" SET "hashCash" = '500 THB (includes bus and food)', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'iron-pussy' AND NULLIF(BTRIM("hashCash"), '') IS NULL;
UPDATE "Kennel" SET "facebookUrl" = 'https://www.facebook.com/PhuketHashHouseHarriers/', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'iron-pussy' AND NULLIF(BTRIM("facebookUrl"), '') IS NULL;
UPDATE "Kennel" SET "contactName" = 'GM: Open Plug', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'iron-pussy' AND NULLIF(BTRIM("contactName"), '') IS NULL;

-- Travel Mode rules for the schedule fills above, as scripts/backfill-schedule-rules.ts
-- derives them (prod never runs the seed). Only adds what is missing.
INSERT INTO "ScheduleRule" (id, "kennelId", rrule, "startTime", "anchorDate", confidence, source, "sourceReference", "lastValidatedAt", "isActive", notes, label, "displayOrder", "createdAt", "updatedAt")
SELECT 'sr_kp4184_galh3_1', k.id, 'CADENCE=MONTHLY;BYDAY=SA', '15:00', NULL, 'LOW'::"ScheduleConfidence", 'SEED_DATA'::"ScheduleRuleSource", 'Kennel.scheduleDayOfWeek/Frequency', NULL, true, 'Monthly schedule — specific week unknown, cannot project specific dates', NULL, 0, NOW() AT TIME ZONE 'UTC', NOW() AT TIME ZONE 'UTC'
FROM "Kennel" k
WHERE k."kennelCode" = 'galh3' AND k."scheduleDayOfWeek" = 'Saturday' AND k."scheduleFrequency" = 'Monthly' AND NOT k."listingOnly"
  AND NOT EXISTS (SELECT 1 FROM "ScheduleRule" r WHERE r."kennelId" = k.id)
ON CONFLICT ("kennelId", rrule, source) DO NOTHING;

UPDATE "ScheduleRule" r SET "startTime" = v.start_time, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES ('hayama-4h', '3:00 PM', '15:00'), ('bkk-harriettes', '5:15 PM', '17:15')) AS v(kennel_code, display_time, start_time)
JOIN "Kennel" k ON k."kennelCode" = v.kennel_code AND k."scheduleTime" = v.display_time
WHERE r."kennelId" = k.id AND r.source = 'SEED_DATA' AND r."sourceReference" = 'Kennel.scheduleDayOfWeek/Frequency' AND r."startTime" IS NULL;

COMMIT;
