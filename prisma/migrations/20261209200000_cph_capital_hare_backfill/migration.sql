-- Hare backfill for Copenhagen H3 and Capital H3 runs older than their calendars' 365-day scrape window
-- (WS-DS, 2026-12-09). Refs #3301 #3296.
--
-- #3397 taught the Copenhagen and Capital Google Calendar configs to read hares from titles and
-- descriptions, and its re-scrape filled the runs inside the window. A scrape can't reach older runs, so
-- this fills them from the deployed adapter's own output: both calendars fetched with days=9999 and
-- matched to prod events on (date, kennel). It fills 328 empty hares (ch3-dk 308, capital-h3-au 20),
-- corrects 6 wrong ones, and resets 12 Capital titles that held the hare (the #3411 rule).
--
-- Rows were reviewed by hand. 16 values are trimmed where the title gives the hare unambiguously (a
-- trailing "- NOTE THE TIME", a leading station or event name, "Kwine 3pm" -> "Kwine"). Left out: values
-- that are a venue, theme or note ("Nørrebro Station", "Tour de Jyllinge", "VENUE CHANGED!"), since old
-- titles put hare and venue in either order; runs that share their date with another run or a party,
-- unless the run's title starts with the adapter's; runs the adapter gives two hares for; cancelled runs.
--
-- Event ids come from the prod read. Fills need empty hares, corrections the exact old value, and title
-- resets the exact old title plus hares, so a re-run, an admin edit made since, or any other database
-- changes nothing.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- Fill empty hares.
UPDATE "Event" e
SET "haresText" = u.hares, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (
  SELECT v.hares, unnest(v.ids) AS id FROM (VALUES
    ('2025 Mismanagement', ARRAY['cmof6g21y01pxfdhn5l2ly0yn']),
    ('2nd Class', ARRAY['cmof689ad002dfdhn21i3gqjb', 'cmof69x6m00effdhnndrk096r']),
    ('69 and LPG', ARRAY['cmof6evmq01ghfdhnz6b2i8p6']),
    ('9 Balls', ARRAY['cmof6868u001vfdhnr1ucbo15', 'cmof698ee009bfdhn0stijypk', 'cmof6fzo301p9fdhnfu3jtorx']),
    ('9Balls', ARRAY['cmof6b2xg00nlfdhny72rhye5', 'cmof6fi9401lbfdhn9uj99tt1']),
    ('Against Nature', ARRAY['cmnev4fud000f04l544arby0x', 'cmof6f5lk01infdhnsfsn7sak']),
    ('Against Nature & Just Romy', ARRAY['cmof6fjhs01llfdhnxlidixus']),
    ('Alligator Dundee', ARRAY['cmof69u0c00drfdhnbd3d71rc', 'cmof6agoz00ivfdhn7227co2v', 'cmof6anc600k9fdhnzuijrkvb']),
    ('Alligator Dundee and Miss Money Penny', ARRAY['cmof69n4s00c9fdhn45uth1rr']),
    ('Apparently Pregnant', ARRAY['cmof692lm0085fdhn3iusy1uo', 'cmof69ron00d7fdhnjr2f4yjo']),
    ('Big Succulent', ARRAY['cmnev4pv9003104l52bg2qq4l']),
    ('Big Sucullent', ARRAY['cmof6fjsk01lnfdhnextbagbf']),
    ('Big Sucullent & Pocket Sausage', ARRAY['cmof6fxis01orfdhn44pwyzit']),
    ('Biggles', ARRAY[
      'cmnev4k22001p04l57u8lmaod', 'cmnev4ma0002904l5wv8c8o4y', 'cmof688650027fdhn9014sutd',
      'cmof68tkl006bfdhni4odazvc', 'cmof69d8v00a9fdhnt86wwxl0', 'cmof69i4e00b9fdhnjyptxqtw',
      'cmof69is500bffdhnlwdr9x76', 'cmof6a5jl00gbfdhn0y2u25vh', 'cmof6aniy00kbfdhnthie66qu',
      'cmof6b18o00n9fdhn550vlr4h', 'cmof6f04a01hffdhn5hxr91sc', 'cmof6f4vn01ihfdhnvhdvraft',
      'cmof6fx7i01opfdhn5ikxm3uq'
    ]),
    ('Biggles & ET', ARRAY['cmof68nnw0055fdhn82rx6d3z', 'cmof696b3008vfdhnm7a2mz3v']),
    ('Biggles & Loping Scrotum', ARRAY['cmof68nyv0057fdhns6u31x4v']),
    ('Biggles + friends from HHH North Sjæland', ARRAY['cmnev4oxo002t04l5o4pve3vj']),
    ('Biggles and ET', ARRAY[
      'cmof68etc003dfdhn0h8882z1', 'cmof68i5w0041fdhn8xbke876', 'cmof68ugb006hfdhnee82zc8t',
      'cmof68xv30077fdhn11t4pita'
    ]),
    ('Biggles, ET', ARRAY['cmof68bhq002rfdhnjnvb3wd7', 'cmof68ik50045fdhnyfyksoq0']),
    ('Bogey & Woodstock the Festival', ARRAY['cmof69blk009xfdhnjxo5zk3u']),
    ('Bogey, Woodstock The Festival', ARRAY['cmof689xc002hfdhn4b33mg5q']),
    ('Box', ARRAY['cmnrlsxvp001k04l81ljk3cqq']),
    ('Calapso', ARRAY['cmof68idh0043fdhnpc10v271']),
    ('Calapso and Codpiece', ARRAY['cmnev4q6l003304l5ycpzsf1k', 'cmof6g29301pzfdhnunkyjwj2']),
    ('Calapso and Forever Young', ARRAY['cmof69ii600bdfdhns970cnqw']),
    ('Calapso and Foxpox', ARRAY['cmnev4s0g003j04l5jn7osm30']),
    ('Chemical Atraction', ARRAY['cmof6f72701izfdhn0tj7bhpn']),
    ('Chemical Attraction', ARRAY['cmof6f3it01i7fdhnuiruwt3b', 'cmof6furi01o3fdhnbuz4eofl']),
    ('Codpiece', ARRAY[
      'cmof68avl002nfdhne7xjrk0q', 'cmof68hyq003zfdhnd845ga15', 'cmof68kyp004nfdhn6eo7sqif',
      'cmof69y3800enfdhnpee1g7af', 'cmof6a1az00fdfdhnurxxj27t', 'cmof6elux01ebfdhnispwdvfd',
      'cmof6fnm901mhfdhnubt96jhe', 'cmof6fvu001odfdhnzxu3dc9p', 'cmof6g4qc01qlfdhnei2c5tt0'
    ]),
    ('Codpiece & Calapso', ARRAY['cmof6alos00jxfdhn6ufzeoor', 'cmof6g1uf01pvfdhnwxuti4mx']),
    ('Codpiece and Mobile Dick', ARRAY['cmof6aoyk00kpfdhno73hg8uq']),
    ('Dangles', ARRAY['cmnrlsyzv001s04l8k54tm3j9']),
    ('Deep and Smelly Penetration', ARRAY['cmof6fsqb01nnfdhn71twpdvu']),
    ('Der Tulip Eater', ARRAY[
      'cmof68a93002jfdhn1r4449dr', 'cmof68lau004pfdhne00ow56z', 'cmof68t0w0067fdhnroao3c10',
      'cmof6al7i00jtfdhnhl6sl508'
    ]),
    ('Der Tulip Eater, sMALLPOX', ARRAY['cmof69pmu00crfdhnjxhrfzkd']),
    ('Dirty Drawers', ARRAY['cmof69w6k00e7fdhnnbeg9mzj']),
    ('Dirty Drawers and Kangaroo', ARRAY['cmof68okx005bfdhn0pcjxv97']),
    ('Dot Cum', ARRAY['cmnev4gi4000n04l5vfsi46tx', 'cmof6ft9q01nrfdhncoc4m6f8']),
    ('DSP', ARRAY['cmnev4t06003t04l58scbyue2', 'cmof6g52k01qpfdhn1itn9h3x']),
    ('DSP & Chemical Attraction', ARRAY['cmof6fll301m3fdhnb4jxde6a']),
    ('Dunny Gone', ARRAY['cmnrlszkw001y04l8row6ph3o']),
    ('Escort Required & Lust Jucie', ARRAY['cmof6ehhh01ddfdhnyq39712g']),
    ('Fanny Chill', ARRAY[
      'cmof68voe006rfdhnqq6jsb23', 'cmof6a32l00frfdhnoqsah5bq', 'cmof6a6u600glfdhnkugmgadq',
      'cmof6a8di00gzfdhnlhmghh5e'
    ]),
    ('Fanny Chill & Her Holynose', ARRAY['cmof6g5sw01qvfdhnb65ij5n4']),
    ('Fanny Chill and Calapso', ARRAY['cmof680q1000xfdhnyf57wl4y']),
    ('Fanny Chill, Calapso & Codpiece', ARRAY['cmof6g1pj01ptfdhn2fl1meip']),
    ('Fanny Chill, Wiener del Fuego', ARRAY['cmof6g7i401r7fdhnemy0x4i9']),
    ('Father Abraham', ARRAY[
      'cmof685u3001tfdhnx1aqs6iq', 'cmof686mg001xfdhnwh8z16jt', 'cmof68ivw0047fdhn7ftgthvy',
      'cmof69lxg00c1fdhnu55rlrvt', 'cmof6b7mx00onfdhn5tp467pd', 'cmof6e3fs01affdhn2fkuvsiw',
      'cmof6fis801lffdhnizkd1bms'
    ]),
    ('Feckless', ARRAY['cmof69s3v00dbfdhnedkwv8o7']),
    ('Finn, Flagpole and Luffe', ARRAY['cmof69nyz00cffdhnbp1k0eav']),
    ('Fisherman''s Friend', ARRAY['cmnev4kk4001t04l5jw266d9d']),
    ('Fisherman’s Friend', ARRAY['cmof6ecud01cdfdhna0owuy0g']),
    ('Flagpole', ARRAY[
      'cmnev4eua000604l5rq8d2drj', 'cmnev4rkl003f04l50sg7c8dj', 'cmof6a2h600fnfdhnwtczwn4h',
      'cmof6a50s00g7fdhnuvnbci6q', 'cmof6a7fw00grfdhnrjnnirl8', 'cmof6aaht00hhfdhnvlm0i61z',
      'cmof6ab7300hnfdhncqxbbosd', 'cmof6ad9600i3fdhn1hpn1or8', 'cmof6afdj00ijfdhnf0hqli8u',
      'cmof6fsii01nlfdhnrzgt43tz', 'cmof6g6ww01r3fdhnmmcskgkh'
    ]),
    ('Flagpole & Sallywhacker', ARRAY['cmof6foaw01mnfdhnrhf6pckp']),
    ('Flagpole and Just Per', ARRAY['cmof69gqb00azfdhnss1pg83a']),
    ('Flagpole, Apparently Pregnant and just Per', ARRAY['cmof69ge700axfdhnjlzk0jbx']),
    ('Forever Young', ARRAY['cmof69otp00clfdhn13j6bhl5']),
    ('Forever Young and Flagpole', ARRAY['cmof69dr800adfdhnfdb4qkf0']),
    ('Forever Young and No Eye Deer', ARRAY['cmof6epsj01f7fdhnhvrsxoy4']),
    ('Foxpox', ARRAY['cmof6f52x01ijfdhntw4lmr8t']),
    ('Foxpox and No Eye Deer', ARRAY['cmnev4m0g002704l5eac70qta']),
    ('Frisky business and Chunder Woman', ARRAY['cmof6e4oi01apfdhn4lj2quac']),
    ('Frisky Business and Just Lasse', ARRAY['cmnev4u5w004104l5yj5e4j6g']),
    ('Gerbils', ARRAY['cmnrlst7g000e04l87vmkuljb', 'cmnrlsv7n000s04l8exp3nrqd']),
    ('Godmother & Old Bailey', ARRAY['cmof6emsa01ejfdhn36x3h5ou']),
    ('Grease Nipple', ARRAY['cmnrlsvpi001004l8cft8fxtw']),
    ('Hello Cheeky', ARRAY['cmof68c37002vfdhn9lkwt9jg', 'cmof68n4o0051fdhnd2904151', 'cmof698530099fdhnw3u1si1b']),
    ('Hello Cheeky, Viking', ARRAY['cmof69et900alfdhn3iap23er']),
    ('Her Holy Nose', ARRAY['cmof69z5t00evfdhn9qpvr1ot', 'cmof6a6ig00gjfdhnog24k6kg']),
    ('Her Holynose', ARRAY[
      'cmof69g7000avfdhnh17ns9cl', 'cmof6aao500hjfdhnhfra0igt', 'cmof6ai1y00j5fdhnhljzjb1g',
      'cmof6b25c00nffdhncpawchbd'
    ]),
    ('Her Holynose, Fanny Chill & Flagpole', ARRAY['cmof6e2rq01abfdhnlbvcdnw5']),
    ('Her Holynose, Fanny Chill and Flagpole', ARRAY['cmof6aoqs00knfdhnpxpadwye']),
    ('Her Holynose, Just Gabriella', ARRAY['cmof69uue00dxfdhnzkefa0o5']),
    ('Hidden Flagon', ARRAY['cmof6xabd00vx0qhnbxwspz68']),
    ('Hole in the Cheese', ARRAY['cmof6aggx00itfdhnhox7qpot']),
    ('Ib von Tainen and Just Marianne', ARRAY['cmof69dki00abfdhnwrg8qrlz']),
    ('Ib von Täinen', ARRAY['cmof68k8h004hfdhnvln3izj1', 'cmof6e93j01blfdhnxwdx716m']),
    ('Ib von Täinen & Swamp Thing', ARRAY['cmof6dq6v017rfdhnz50hz8xc']),
    ('Ib von Täinen and Cheetah', ARRAY['cmof6e9ct01bnfdhn8ruxknbt']),
    ('Infallible', ARRAY['cmnrlsw4z001404l8si751xno', 'cmnrlsyq7001q04l8vnv45t5z']),
    ('Italian Job', ARRAY['cmof6fvd901o9fdhn6rn5gjv3']),
    ('Joint Venture', ARRAY['cmof688w1002bfdhnm3dpegy6']),
    ('Joint Venture, Triple Dick Head', ARRAY['cmof69aib009pfdhnukuv95cb']),
    ('Joint Venture, Triple Dickhead', ARRAY['cmof69e9x00ahfdhnsdbnbdlg']),
    ('Just Andreas, Red Carpet', ARRAY['cmof6g5do01qrfdhnv5u6k0ty']),
    ('Just Asger', ARRAY['cmof6ezlu01hbfdhnoj9g74c7', 'cmof6f29j01hxfdhnfwl6pa09']),
    ('Just Bitten & Her Holy Nose', ARRAY['cmof6ek2r01dxfdhnwi9az6d4']),
    ('Just Henrik', ARRAY['cmof6fnar01mffdhnvahew4h7']),
    ('Just Marysia & Calapso', ARRAY['cmof6fzdo01p7fdhnknmovgbm']),
    ('Just Marysia and Just Michelle', ARRAY['cmnev4jfb001j04l5x4wp91xe']),
    ('Just Marysia, Just Michelle', ARRAY['cmof6g2fl01q1fdhnya0575o1']),
    ('Just Mate, Party Penis, Sallywhacker', ARRAY['cmof6elj401e9fdhn3hifcti3']),
    ('Just Maté', ARRAY['cmof6eqmf01fdfdhn11vsfgab']),
    ('Just Owen & Chemical Attraction', ARRAY['cmof6fk9v01lrfdhny0vh3mz8']),
    ('Just Ralph', ARRAY['cmnrlsww7001a04l88v0i7u2p']),
    ('Just Ulf', ARRAY['cmof68hrp003xfdhn0wuzrhka']),
    ('JY & 3DH', ARRAY['cmof69oag00chfdhnk0bv5hzi']),
    ('Kangaroo', ARRAY['cmof69nf000cbfdhnsvexoaot', 'cmof6aeeg00ibfdhnqwxnw0z7']),
    ('Kangaroo and Calapso', ARRAY['cmof688iq0029fdhnzg09hmwl']),
    ('Kangaroo and Marianne', ARRAY['cmof68g9g003nfdhnnqfijv8i']),
    ('Kwine', ARRAY['cmnrlsrn5000404l87yku4cna']),
    ('L''il Sperm Maid', ARRAY['cmof68czf0031fdhngv7mk52m', 'cmof6966h008tfdhnvow0fhu9']),
    ('Lame Dane and Enos', ARRAY['cmof68pm6005jfdhn4p4xkzqh']),
    ('Li''ll Sperm Maid', ARRAY['cmof68yki007bfdhnx7p41orm']),
    ('Li''ll Sperm Maid, Codpiece', ARRAY['cmof68vvc006tfdhn0so05s5w']),
    ('Little Sperm Maid', ARRAY[
      'cmof68ot7005dfdhnj5zrj4kq', 'cmof69hd700b3fdhn11o70lb6', 'cmof69qe200cxfdhn8x05wfk4',
      'cmof69qw800d1fdhnkqzyxtqb', 'cmof6ad1b00i1fdhn8r8vfu2e', 'cmof6ayr900mpfdhn3vxlnj87',
      'cmof6e1wk01a5fdhnj7tn28xe', 'cmof6ftyw01nxfdhnb3k4u0lc', 'cmof6g1a801ppfdhn1dudy9ld'
    ]),
    ('Little Spermaid', ARRAY['cmof6eo7v01evfdhndc9zso3n']),
    ('Little Spermmaid', ARRAY['cmof6g77001r5fdhnjo0bdwj4']),
    ('Loping Scrotum', ARRAY['cmof68pet005hfdhnz4lereob']),
    ('LPG & 69', ARRAY['cmof6fvkq01obfdhnwmo9cq6t']),
    ('Lust Jucie', ARRAY['cmnev4h1b000w04l5373qtgil', 'cmof6f37z01i5fdhni1843f1z', 'cmof6fyhk01ozfdhn6hixl4t7']),
    ('Lust Juicy', ARRAY['cmof6ed4u01cffdhnuqimvvt0']),
    ('Melon', ARRAY['cmof6any300kffdhnd62aoqer']),
    ('Melon & Oh My Dog', ARRAY['cmof6fii001ldfdhn1af9hamd']),
    ('Melon and Oh my dog', ARRAY['cmof6e4fn01anfdhnn1py3oov']),
    ('Melon and Oh My Dog!', ARRAY['cmnev4shy003n04l5q520lqrm']),
    ('Mind Your Nuts', ARRAY['cmof68us5006jfdhn9cqxxrx2', 'cmof695uy008rfdhn76os4xf8']),
    ('Miss Money Penny and Alligator Dundee', ARRAY['cmof6eknd01e1fdhnsfv4hwia']),
    ('Miss Moneypenny and Alligator Dundee', ARRAY['cmof6b6yr00ohfdhnwjujybko']),
    ('Mitzi', ARRAY['cmnrlss13000604l8fq1vz03m', 'cmnrlsy6x001m04l8d3q2uefr']),
    ('MizOdin', ARRAY['cmof6abfh00hpfdhnmnkkn5eg']),
    ('Mobile Dick', ARRAY['cmof6e6pa01b3fdhnctof159l', 'cmof6ez2p01h7fdhn1w0zu07r']),
    ('Mobile Dick, Steaming Cougar Bait', ARRAY['cmof69ekz00ajfdhnvvbeynfc']),
    ('Moneypenny & Alligator', ARRAY['cmof6fhkl01l7fdhnifb6lop9']),
    ('Mr Blowjob', ARRAY['cmof68oao0059fdhno7az60nn']),
    ('Mr Petit', ARRAY[
      'cmof687ka0023fdhn21e77asu', 'cmof68co6002zfdhnpvsddote', 'cmof68ffm003hfdhnvjsr4tw7',
      'cmof68fp5003jfdhn24cw9k5k', 'cmof68p4t005ffdhnasxdoo6l', 'cmof68xc20073fdhnw9r6c18h',
      'cmof69tka00dnfdhnf3qopqn4', 'cmof6a1rt00fhfdhnizxgfw1z', 'cmof6afz300ipfdhnhsv8lu8a',
      'cmof6aixj00jdfdhnt8w29uva', 'cmof6fo2x01mlfdhndot9eykf', 'cmof6g0n901pjfdhn8mq9xjl6'
    ]),
    ('Mr Petit & Just Dutch', ARRAY['cmof6ehqu01dffdhn150fmfz6']),
    ('Mr Petit and Not the Nine O''clock News', ARRAY['cmof68lj6004rfdhnr8i68ipe']),
    ('Mr. PeTiT', ARRAY['cmnev4l8v002104l5nf1qq864']),
    ('Mustafa the Swede, Peeping Liz', ARRAY['cmof68pxe005lfdhnx9zrk23k']),
    ('Nag 5 and 41 + Surprise Hare', ARRAY['cmof68dz50037fdhnind6p97j']),
    ('New Mismanagement', ARRAY['cmof68ajw002lfdhniyv4jth9', 'cmof68ta80069fdhn1pngqci7', 'cmof6ale000jvfdhnckzpnxvv']),
    ('Nine Balls', ARRAY['cmof69mwn00c7fdhnemoyaxip']),
    ('No Eye Deer', ARRAY['cmof6g3j201q9fdhn2lajesoj']),
    ('Not the 9 o''clock news', ARRAY['cmof68gj5003pfdhn7rudisuu']),
    ('Not the 9 O''clock News', ARRAY['cmof68j7u0049fdhnl9sxgtz9', 'cmof69iaz00bbfdhnpxjphgs0']),
    ('Not The Nine O Clock News', ARRAY['cmof69v7x00dzfdhn32dv9xya']),
    ('not the Nine O''clock News', ARRAY['cmof68w5z006vfdhnb63jni7j']),
    ('Not the Nine O''clock News', ARRAY['cmof69qmg00czfdhnmkfyme5z', 'cmof6apdt00ktfdhnjmzr205t']),
    ('Not the Nine O''Clock News', ARRAY['cmof69ziy00ezfdhnlaiikbxp']),
    ('Not the Ten O''clock News', ARRAY['cmof6a4my00g3fdhncycvpwpr']),
    ('NTNON', ARRAY['cmof68nfa0053fdhnc3jlacc9', 'cmof68q8z005nfdhnbam4y0g8', 'cmof6aeme00idfdhnk0r2qgtc']),
    ('NTNON & Mr Petit', ARRAY['cmof695dd008nfdhn1o8eovjg', 'cmof69kr000btfdhnwiu9yk9z']),
    ('NTNON & Tulip Eater', ARRAY['cmof69sxk00dhfdhnqypn2um2']),
    ('NTNON and Tulip Eater', ARRAY['cmof68mzq004zfdhn0s36c2wv']),
    ('Odin', ARRAY['cmof687v10025fdhncia7wohg', 'cmof68jqd004dfdhnr9rl9ap1', 'cmof6930f0087fdhnd25lv8tp']),
    ('Odin and Smallpox', ARRAY['cmof69lm600bzfdhn2a7nsxk2']),
    ('Odin''s Family', ARRAY['cmof6g5ly01qtfdhnazlchxdz']),
    ('Oh My Dog & Vlad the Inhaler', ARRAY['cmof6fxuk01otfdhnmgm7bzm7']),
    ('oh my dog and melon', ARRAY['cmof6esj201ftfdhncfjbdlg2']),
    ('Oh My Dog!', ARRAY[
      'cmnev4e9x000404l533bu9r1s', 'cmnev4pki002z04l5uqsdvpph', 'cmnev4tpz003z04l5ijjhauh0',
      'cmnev4ucg004304l5wsd9g2oq', 'cmof6b4ph00nzfdhnkynkvir8'
    ]),
    ('Old Bailey', ARRAY[
      'cmnev4t2k003v04l5hpxopltf', 'cmof689my002ffdhnzl5x9u7w', 'cmof68si30063fdhntrpp5le1',
      'cmof69p4200cnfdhnr6unqfcf', 'cmof6g1iw01prfdhna5tnjy93'
    ]),
    ('Old Bailey & Godmother', ARRAY['cmof6fblm01jvfdhnarom27z5']),
    ('Old Bailey and Viking', ARRAY['cmof68knh004lfdhnzqxwhns9']),
    ('Party Penis', ARRAY['cmnev4o7h002p04l5rvflpz5l', 'cmof6es9c01frfdhnhrciysqu', 'cmof6fw1k01offdhnjqynaxxw']),
    ('Pecker Wrecker & No Eye Deer', ARRAY['cmof6fp1e01mtfdhnfhfajpvw', 'cmof6fw9l01ohfdhn5o18jndb']),
    ('Poo Shooter', ARRAY['cmnrlszak001u04l81rzlh912']),
    ('Poptart', ARRAY['cmnrlsvjw000w04l8uur6s1nv']),
    ('Pour Taste and Against Nature', ARRAY['cmnev4qz9003904l56a4m4cmf']),
    ('PP', ARRAY['cmnrlsyg8001o04l8ce0tqi1e']),
    ('Queen Latrine', ARRAY['cmnrlsufb000m04l8mhnjxnbr']),
    ('Rambo', ARRAY['cmnrlsxmr001i04l87dv9tium']),
    ('Red Carpet', ARRAY['cmof69d0m00a7fdhnnfql7pzq', 'cmof6ag7y00irfdhnjood6lhr']),
    ('Red Carpet & Mind Your Nuts', ARRAY['cmof68d8b0033fdhn84rbrdc6']),
    ('Red Carpet, Doggie Bag', ARRAY['cmof6g3vv01qdfdhn8xgbhvwc']),
    ('Rocky', ARRAY['cmnev4inq001d04l5jo07pbl6', 'cmof6ey7w01h1fdhn4ss8f8mz', 'cmof6fmfd01m9fdhn8242c74o']),
    ('S3 & Little Spermaid', ARRAY['cmof68jix004bfdhnavfudav3']),
    ('S3 and Calapso', ARRAY['cmof68xkv0075fdhnsuq85pyh']),
    ('S3, Calapso', ARRAY['cmof68qkb005pfdhnvbrunxgd']),
    ('S3, Likk''mm', ARRAY['cmof6aa8100hffdhnm48nnlhm']),
    ('Smallpox', ARRAY['cmof6a5av00g9fdhnopybxxen']),
    ('Smallpox & Flagpole', ARRAY['cmof69lbp00bxfdhnv05mq0ni']),
    ('Smallpox & Forever Young', ARRAY['cmof6a8ze00h5fdhn8bqxf16e']),
    ('Stains the Sheet', ARRAY['cmof6g3re01qbfdhn5hkz1vc7']),
    ('Stains the Sheets', ARRAY[
      'cmnev4liz002304l5sftrmbst', 'cmnev4qex003504l52im5qnlh', 'cmof6anqz00kdfdhnqtougqe3',
      'cmof6ehz601dhfdhni2npfrce'
    ]),
    ('Stains the Sheets & Just Grace', ARRAY['cmof6aeyj00iffdhnszsimi16']),
    ('Stains the Sheets & Wham!', ARRAY['cmof6fkl801ltfdhnckkpoua5']),
    ('Std Deviation, Flagpole and Little Spermaid', ARRAY['cmof6a65z00ghfdhnymp5xpam']),
    ('Steaming Cougar Bait', ARRAY['cmof68veb006pfdhnfxsb0sef', 'cmof69wgy00e9fdhnavafh621']),
    ('Sunbean', ARRAY['cmnrlsx1l001e04l83wej4o0o']),
    ('Swampthing and Morass', ARRAY['cmof68y8y0079fdhnrgf3mr65']),
    ('Thirstig', ARRAY['cmof6g08f01pffdhnse0otsns']),
    ('Thirstig and Just Karen', ARRAY['cmof68ei6003bfdhns29q4rdk']),
    ('Thunder Piss, Smallpox', ARRAY['cmof6acpk00hzfdhn1iazrwbe']),
    ('Thunderpiss', ARRAY['cmof6an1a00k7fdhnu5hrp2it']),
    ('Thunderpiss and Codpiece', ARRAY['cmof69jem00bjfdhnrblgzeni']),
    ('Thunderpiss and Doggybag', ARRAY['cmof68b6t002pfdhne3ebzkq6', 'cmof69ye000epfdhn379x9ybm']),
    ('Took It Like a Champ', ARRAY['cmof6e68i01azfdhnpfd04yrd']),
    ('Toy Boy', ARRAY['cmnrlszjm001w04l8lqdp2o3u']),
    ('Viking', ARRAY[
      'cmnev4nog002l04l5u4iof20o', 'cmof67x1k000bfdhn08en81tt', 'cmof68h8e003tfdhnibn1pptr',
      'cmof68ris005xfdhnglowybhx', 'cmof69smq00dffdhniwmvow9t', 'cmof6ah0h00ixfdhn0xo4ygkc',
      'cmof6ayfi00mnfdhnalcdvi9h'
    ]),
    ('Viking, Father Abraham', ARRAY['cmof68wsu006zfdhnn3yq0wms']),
    ('Wham!', ARRAY['cmof6f30q01i3fdhnepcoydlr']),
    ('Wiener del Fuego and Mr Blowjob', ARRAY['cmnev4nbg002j04l59tvva67j']),
    ('Woodstock the Bird & Wiener del Fuego', ARRAY['cmof6fm4701m7fdhnps0s6piy']),
    ('Woodstock the Festival', ARRAY['cmof68yvv007dfdhno47qd3e0', 'cmof6a7ny00gtfdhnqhytk2ix', 'cmof6eo0e01etfdhnty99fyml']),
    ('Woodstock the Festival and Bogey', ARRAY['cmof68sou0065fdhnga8ybrid'])
  ) AS v(hares, ids)
) AS u
WHERE e.id = u.id AND e."haresText" IS NULL;

-- CH4 full-moon runs whose hares hold the run's name instead of the hare.
UPDATE "Event" e
SET "haresText" = v.hares, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmof6cd4100xbfdhn2vvb1v4s', 'Urine Trouble'),
  ('cmof6csr4010hfdhnn95hcbr3', 'Thunderpiss'),
  ('cmof6d65s013dfdhnwuyi1eiq', 'Oh My Dog!')
) AS v(id, hares)
WHERE e.id = v.id AND e."haresText" = 'Full Moon Hash';

-- Hares cut short or missing a co-hare.
UPDATE "Event" e
SET "haresText" = v.hares, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmof6ahve00j3fdhnkiwlgkep', 'Red Carpet (', 'Red Carpet'),
  ('cmof6aia300j7fdhnzb6uhh7x', 'again', 'Flagpole (again)'),
  ('cmof6djk6016bfdhn6qowec7b', 'Staines The Sheets', 'Staines The Sheets, Not the nine O''clock News')
) AS v(id, old_hares, hares)
WHERE e.id = v.id AND e."haresText" = v.old_hares;

-- Capital titles that held the hare, where the adapter gives no title: merge's default for the row.
UPDATE "Event" e
SET title = 'Capital H3 Trail' || COALESCE(' #' || e."runNumber", ''), "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmnrlsufb000m04l8mhnjxnbr', 'CH - Queen Latrine'),
  ('cmnrlsrn5000404l87yku4cna', 'CH - Kwine 3pm'),
  ('cmnrlsvpi001004l8cft8fxtw', 'CH - Grease Nipple'),
  ('cmnrlsww7001a04l88v0i7u2p', 'CH - Just Ralph'),
  ('cmnrlsxmr001i04l87dv9tium', 'CH - Rambo'),
  ('cmnrlsxvp001k04l81ljk3cqq', 'CH - Box'),
  ('cmnrlsy6x001m04l8d3q2uefr', 'CH - Mitzi'),
  ('cmnrlsyg8001o04l8ce0tqi1e', 'CH - PP'),
  ('cmnrlsyq7001q04l8vnv45t5z', 'CH - Infallible'),
  ('cmnrlsyzv001s04l8k54tm3j9', 'CH - Dangles'),
  ('cmnrlszkw001y04l8row6ph3o', 'CH - Dunny Gone'),
  ('cmof6xabd00vx0qhnbxwspz68', 'CH3 - Hidden Flagon')
) AS v(id, old_title)
WHERE e.id = v.id AND e.title = v.old_title AND e."haresText" IS NOT NULL;

COMMIT;
