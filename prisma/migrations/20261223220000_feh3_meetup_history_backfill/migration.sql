-- Fill 37 past Fort Eustis runs (17 Aug 2024 to 17 Jan 2026) from their own Meetup posts.
-- Refs #3782. The calendar's repeating entry had left them with only a link to the Meetup group.
--
-- DATA-ONLY, reviewed row by row. Only a bare Meetup link is replaced as the description and only a
-- generic "Fort Eustis H3 Trail" as the title; every other field is filled only where it is empty.
-- Left out: 4 January 2025 (its post says "TBD"), hares named without a label, and run numbers the
-- post doesn't state (10 May and 21 June 2025).
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Start (and end) times the posts state: noon on 7 June 2025, 13:30 on 25 October 2025 (both EDT, UTC-4).
UPDATE "Event" e
SET "startTime" = v.new_start, "endTime" = v.new_end, "dateUtc" = v.new_utc, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmng758az02hi04js8x3hh9td', '12:00', '15:00', TIMESTAMP '2025-06-07 16:00:00', TIMESTAMP '2025-06-07 19:00:00'),
  ('cmng758mp02i204jsnozbrf8y', '13:30', '16:30', TIMESTAMP '2025-10-25 17:30:00', TIMESTAMP '2025-10-25 19:00:00')
) AS v(id, new_start, new_end, new_utc, old_utc)
WHERE e.id = v.id AND e."startTime" = '15:00' AND e."dateUtc" = v.old_utc;

-- 2. Everything else the posts state.
UPDATE "Event" e
SET description = v.description,
    title = CASE WHEN e.title ~ '^Fort Eustis H3 Trail( #[0-9]+)?$' THEN COALESCE(v.title, e.title) ELSE e.title END,
    "runNumber" = COALESCE(e."runNumber", v.run),
    "haresText" = COALESCE(e."haresText", v.hares),
    cost = COALESCE(e.cost, v.cost),
    "trailLengthText" = COALESCE(e."trailLengthText", v.length),
    "trailLengthMinMiles" = CASE WHEN e."trailLengthText" IS NULL THEN v.lo ELSE e."trailLengthMinMiles" END,
    "trailLengthMaxMiles" = CASE WHEN e."trailLengthText" IS NULL THEN v.hi ELSE e."trailLengthMaxMiles" END,
    difficulty = COALESCE(e.difficulty, v.shiggy),
    "trailType" = COALESCE(e."trailType", v.type),
    "dogFriendly" = COALESCE(e."dogFriendly", v.dogs),
    "onAfter" = COALESCE(e."onAfter", v.after),
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  -- 2024-08-17
  ('cmng757ia02g204jsdury38gt', 'mild shiggy
Jamestown High School
$5 cash or PayPal: FortH3
on after: Billsburg or La Terraza Mexican Grill', NULL::text, NULL::int, 'Cow Poke', '$5', NULL::text, NULL::float8, NULL::float8, NULL::int, NULL::text, NULL::boolean, 'Billsburg or La Terraza Mexican Grill'),
  -- 2024-08-31
  ('cmng757kd02g604js4mmul4a8', 'gather 3pm
hare off 3:30
Chickahominy River Front Park
Park in pool parking lot
$5 cash or PayPal FortH3
on-after: cheap beer and chili, $10/pp
I thought I might be able to get access to the pool, but I can''t.', NULL, NULL, 'Hello Pity', '$5', NULL, NULL, NULL, NULL, NULL, NULL, 'cheap beer and chili, $10/pp'),
  -- 2024-09-14
  ('cmng757mi02ga04js2jtiglh9', 'Trail starts at the abandoned mini golf next to Wendy’s at 1989 Richmond Road, Williamsburg VA', NULL, NULL, 'Bra', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
  -- 2024-09-28
  ('cmng757nj02gc04jsndezhjd0', 'Cum join Clean-up Crew and his band of mischievous co-hares on a truly shi**y misadventure. Trail start will be near the entrance of Beachlake Park, you will see a true trail arrow at the corner pointing you straight to where to go. These coordinates may also be helpful for the technology inclined.

37.084643,-76.449466

Rumors of shiggy levels in the 3.5 range and a trail length prediction somewhere in the 4-5 mile, but all possible lies from the hare. This misadventure has all the makings for stories to be shared for years to cum, so cum join the fun. 🔛🔛', NULL, NULL, 'Clean Up Crew', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
  -- 2024-10-12
  ('cmng757pu02gg04jsth6vpwr6', 'World Peace, aka Whirled Peace thru Beer
Hares: Fuck Dem Kids + The Fast & Bike-urious.
A-A, 3 miles, low shiggy, 4 beer checks, at least 1 otf, toe tags, dog friendly.
BRING: ID, vessel, $5, flak jacket, an international fact.', NULL, NULL, 'Fuck Dem Kids + The Fast & Bike-urious', NULL, '3 miles', 3, 3, NULL, 'A-A', TRUE, NULL),
  -- 2024-10-26
  ('cmng757qu02gi04jsp0t6rgf6', 'Let''s all follow this magnificently shi**y trail hared by Your Mom! We are hearing roughly 3 - 3.5 miles of around 2.5 shiggy levels. But have no fears, 2 checks of the golden nectar we are so desire with a possible OTF has also been spoken of. Will we get lost? Will we even find those nectar checks we crave so very much? Heck, will we be scared half to death by the marks? The only way to answer these questions and more is to sign up and cum join us 🔛🔛', NULL, NULL, 'Your Mom', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
  -- 2024-11-09
  ('cmng757sw02gm04js4hyag830', 'Ladies and gentlemen, and yes I use those terms very loosely, cum join us once again as we attempt to follow the marks left by Where''s My Mom on what undoubtedly will be an adventure. Wondering how long this trail will be? So are we! Shiggy level? Great question!! What little hints we have been given is that there will be tunnels, there shall be that golden nectar we so desperately desire, and this hare hopes to not get lost. Cranium lamps are highly encouraged due to the lack of natural light expected by the end of this one, it is that time of year folks. Shiggy socks would also be a pretty good idea as well due to the unpredictable events this hare has led on prior. So sign on up, make sure we know you''re cumming so hydration can be properly provided and let''s have an adventure we''ll all soon want to forget 🔛🔛', NULL, NULL, 'Where''s My Mom & Whoreo', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
  -- 2024-11-23
  ('cmng757tu02go04js96pcsqot', 'Trail # 2540: SPAMsgiving

Cum enjoy the fall colors and pregame those bellies for Thanksgiving with some holiday flavored checks of that wonderful meat in a can. SPAM, golden nectar, OTF, shitty trail...what more could you ask for? If you catch a live turkey on trail, I''ll even throw in a prize!

Location: Woodside High School
Cost: $5 (cash or Paypal FortH3)
Gather: 3:00pm
Start: 3:30pm
Hare: BBQ
Miles: 3-5
Shiggy: 3.69
Water: if you try hard
Puppers: leashed
Bring: appetite, thirst, humor, headlamp, warm change of clothes

On After: BBQ''s backyard fire pit, grill available if you''re still hungry. BYOB and chair.
Backup: 3 Amigos', NULL, NULL, 'BBQ', '$5', '3-5', 3, 5, 4, NULL, NULL, 'BBQ''s backyard fire pit, grill available if you''re still hungry. BYOB and chair.'),
  -- 2024-12-07
  ('cmng757w002gs04jsctkf5rb9', 'This day shall live in infamy.

start: Matoaka Elementary School, Williamsburg', NULL, NULL, 'Cow Poke', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
  -- 2024-12-21
  ('cmng757x302gu04js57vein0f', 'Tis the season to wear those ugly sweaters and/or festive holiday onezies. Maybe even a wise choice for this trail as we will be gathering at 5:00 pm ( 1700 ) with a strict hares away time of 5:30 ( 1730 ) for prime viewing times of the illuminated houses. Granny will be our hare, so be prepared for an epic adventure, full of shenanigans, songs, and libation checks!! Cum one and cum all and let''s all have a joyful time, or don''t and regret your poor life decisions 🔛🔛', NULL, NULL, 'Granny', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
  -- 2025-01-18
  ('cmng757z702gy04jsg9x5fi9j', 'Gather 3pm
Hampton Coliseum, 1000 Coliseum Dr, Hampton, VA 23666

FROM HARE:
Bigger of the two Coliseum parking lots, towards the back (farthest from the Coliseum). BRING HEADLAMPS let''s go find the lizard people underground. Shiggy on a scale from eh to ugh is meh. Maybe bring a change of socks and a Tylenol for the back pain if you''re tall
Oh and idk how long it is yet but bank on 3 miles ish

Hampton Coliseum, 1000 Coliseum Dr, Hampton, VA 23666', NULL, NULL, 'Who''s Your Mom & Family', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
  -- 2025-02-01
  ('cmng7580a02h004js007aavon', 'Trail # 2545: AGM

Cum enjoy a shitty trail and celebrate your shitty misman for the past year while we welcum shitty misman for the next year. We''ll start out in the parking lot and finish inside a warm back side (memories anyone?). Closing circle will be in the heated back patio area of Craft 60 while we take in any last minute votes and announce this cumming year''s misman.

Location: Craft 60 Taphouse & Grill
Cost: $5 (cash or Paypal FortH3)
Gather: 3:00pm
Start: 3:30pm
Hare: BBQ
Trail: A to A prime
Miles: 3-5
Shiggy: 2.69
Water: if you try hard
Puppers: leashed on trail, won''t be allowed inside after trail
Bring: appetite, thirst, humor, headlamp, warm clothes

On After: Craft 60', NULL, NULL, 'BBQ', '$5', '3-5', 3, 5, 3, 'A to A prime', NULL, 'Craft 60'),
  -- 2025-02-15
  ('cmng7581c02h204js404l51lv', 'Ft Eustis H3 Trail #2546. We have a duo of guest hares coming into town & they are huge patch whores! They would like to show us a good old-fashioned hash trail. Start at Greenwood Elementary School (Parking lot by the Playground) [13460 Woodside Lane
Newport News, VA 23608]
Beer checks? Yes, they will have a few of those! And maybe a little something extra! Expect some shiggy, some elevation chang, and maybe we just might get wet. So dress accordingly for the February Winter weather & hare(s) crazy discretion. Walker/Runner Split? Yes. Stroller Friendly? Probably not all of it. Dog Friendly? Yes! On After will get figured that out later. Bring a HEADLAMP/FLASHLIGHT, 💰 for Hab, Clean/Dry/Warm clothes & shoes, &Virgins!! Whistles are always helpful too. 🔛🔛', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, TRUE, NULL),
  -- 2025-03-01
  ('cmng7582d02h404jsgp1qxnwq', 'Trail this week shall be hared by Whoreos! Do we know what is in store on this adventure? Nope! Are we sure that it is going to be a fantastic shite show? Nope! Is it going to be a trail you don''t want to miss? You bet your sweet behind it will. So sign up and show show out 🔛🔛', NULL, NULL, 'Whoreos', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
  -- 2025-03-15
  ('cmng7583f02h604js9cvsbhoi', 'Cum join TTT & Your Mom on a stroller friendly trail. With an estimated shiggy level of 2/5 ( optional ) This adventure will give you about 3 miles for fun. We are being promised 2 checks of that golden nectar we all craze and 1 OTF !! Chicken Eagle splits will also be a part of this trail, so you''ll be able to choose your own adventure. The On-After will be determined by majority rule, so if you show up let your opinion be heard. 🔛🔛', NULL, NULL, 'Your Mom & TTT', NULL, NULL, NULL, NULL, 2, NULL, NULL, NULL),
  -- 2025-03-29
  ('cmng7584e02h804jsyxsvl05w', 'Our next trail will be led by a trio of hares for your hashing pleasure. Cum join Whoredor, DCell, & Fisty on a truly shi**y trail. The start location will be the abandoned shopping center at Oriana and Warwick in Newport News. There are rumors of a distance around 4 miles, with shiggy levels cumming in about 3 (maybe 4 depending on the creeks). Promises of 2 beer checks & 2 OTFs for your hydration needs. Plus, a possible chicken/eagle split.
On After is rumored to be at Craft 60, but never say no to Brickhouse as a possibility as well. 🔛🔛', NULL, NULL, 'Whoredor, D-Cell, & Fisty', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
  -- 2025-04-12
  ('cmng7585m02ha04js3v05lhcw', 'Cum one and cum all to a trail filled with shenanigans and misadventures. Trail will start from the macaroni shaped parking lot next to Carrabba''s Italian Grill on Richmond Road in Williamsburg. There will be cool stuff to look at in the woods, creepy abandoned buildings, giant rubbers, ancient evidence of pre modern humans, mysterious fields of discarded this and that, and BEER! Your feet (and other areas) may get wet. Dog friendly, not stroller friendly.', NULL, NULL, 'Over the Shoulder Boulder Holder', NULL, NULL, NULL, NULL, NULL, NULL, TRUE, NULL),
  -- 2025-04-26
  ('cmng7586z02hc04js3swlgq6w', 'It''s a marathon not a sprint. Grab your bikes (or if you need one, let us know) and Head (who said head?) over to the ''burg for a BASH with beer checks at all 6 local breweries. Total ride distance is ~26.2 miles, mostly on pavement with short sections of shiggy on dirt & gravel and one railroad crossing. Pay as you go at the breweries, with donations going to Girls-in-Gear which teaches life skills through bike skills to girls ages 5-13 and the Bicycle Co-Op of Williamsburg. There will be a support truck on trail to help with mechanical issues and to transport people back to start as needed.

Stuff to Bring:

*Bike
*Helmet
*Cash for Pay as you go Beer Checks', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
  -- 2025-05-10
  ('cmng7588g02he04jsq7tzxdxr', 'This weeks trail will be an adventurous one. Follow our hares, Salty Cliterature & This is Sharda, on what we are being told is a shiggyful trail. There are promises of that golden nectar we all crave and little else. Bust out those shiggy socks for this one to save those sexy legs from any unnecessary blood on trail. Join the longest continuous hash in the U.S.A. and let''s have ourselves one helluva good time 🔛🔛', NULL, NULL, 'Salty Cliterature & This is Sharda', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
  -- 2025-05-24
  ('cmng7589n02hg04js9ueav12m', 'Trail this week will start behind Food Lion at 10880 Warwick Blvd, Newport News, VA 23601. This will be an A to A trail with a mix of woods and pavement. Expect low shiggy levels and an adventurous trail around 3 miles. We have promises of 1 beer check, with a possible shot check as well. A dog friendly trail but on a leash, please. Stroller friendly as well. Cum join the fun 🔛🔛', NULL, NULL, 'Can''t Talk with My Mouth Full', NULL, NULL, NULL, NULL, NULL, 'A to A', TRUE, NULL),
  -- 2025-06-07
  ('cmng758az02hi04js8x3hh9td', 'Rainbow Dress time has cum ladies and gentlemen! Break out all of your brightest and most colorful garments and join us for a low-er shiggy trail. Start is here: 37.0257776, -76.3252804. It should guide you to the parking lot near the Pheobus Skateboard park, but not actually at the park. The hare for adventure is none other than This Is Sharda! Start at early than usual for this one, so be aware that the noon start is going to be a bit more sticky stuck to, also due to the post trail activities of Pheobus Pride. This year, once again, all proceeds from this trail will be going to the Trevor Project, so please donate what you can for this great cause. Rainbow dresses are recommended, as always, but any and all Rainbow grab is encouraged. 🔛🔛', 'Trail #2554 ~ Rainbow Dress', NULL, 'This Is Sharda', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
  -- 2025-06-21
  ('cmng758c602hk04jsddalalnu', 'Ok wanks and wankettes, BBQ hasreached back and pulled something out of his money maker, TEE HEE! This Saturday, there will be trail, there will be beer, there will even be a special OTF to help you beat the heat (or your meat, no kink shaming). Start will be at Grafton Middle School, 405 Grafton Dr, Yorktown, VA 23692.
Pupper friendly (bring leash). Stroller maybe partial (he hasn''t scouted fully, but has zen options to good parts).

On after options:
1. Mexican restaurant
2. few minute ride down to Yorktown beach
3. My backyard (will need to order food or bring grillable things, have games, fire pit, can spray you with the hose if you get hot, this option can also follow options 1 or 2)
4. ?', 'BBQ''s back pocket treat', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, TRUE, NULL),
  -- 2025-07-05
  ('cmng758dg02hm04jsmoicmw1a', 'It''s time for another fun adventure, folks! Join us in following Semper Fi Your Mom on a mild shiggy level trail, around 2 level, for somewhere close to 3 miles (give or take getting lost) We are being promised at least 2 checks of that golden nectar we all so desperately crave. With a possible OTF or danger can as well. The only way to know for certain is sign up as cumming and experience the adventure for yourself. Start and finish will be at a drinking establishment, so an ID may also be very helpful if your liver so desires! 🔛🔛', NULL, NULL, 'Your Mom', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
  -- 2025-07-19
  ('cmng758el02ho04jskeibqbih', 'This Saturday, T T T''s birthday trail !! Start is at 2224 Andrews Blvd, Casa de TTT & Your Mom. A modest 1/5 on shiggy level and a short 1.20 miles, or are these all LIES?!! One beer check promised, and maybe an OTF??? There will be a game at the beer check, which is why the trail will be shorter! Snacks will be provided and maybe a fire pit at closing circle, depending on weather. So come celebrate and enjoy this adventure 🔛🔛', 'Fort Eustis H3 Trail #2557', 2557, 'TTT', NULL, NULL, NULL, NULL, 1, NULL, NULL, NULL),
  -- 2025-08-02
  ('cmng758fs02hq04jsmrd45b9v', 'What happened to FEH3''s Anal Red Dress Run back when it was cold this year? Instead of freezing and covering up all those red clad bodies in Feb, we decided to try something new this year and have a hotter sexier RDR! Cum show off those red dresses in the heat of summer, drink some cold beer, and maybe even raise a little money for women''s health.

Start: Craft 60 Taphouse & Grill, back patio
(front door, straight back through bar)
Show up: 3:00pm
Hares away: 3:30pm
Hares: Will Squat for Beer & BBQ
Length: 3 - 5
Shiggy: 0.69-1.69
Aminals: not allowed inside
Stroller: friendly
Bring on trail: ID
Hash Cash: Donations of $5 or more get circle and trail beer. Food and additional beer on you.
Cash or Paypal @FortH3
All hash cash goes towards women''s health.
[https://mageewomens.org](https://mageewomens.org)

Do not leave anything in Craft 60 during trail. You can stop by your vehicle to get what you need at On-In.
[HashRego - FEH3 Red Dress Run](https://hashrego.com/events/feh3-feh3-rdr)

On After: Craft 60 Taphouse & Grill
(good food/drink/beer)
There is also laser tag next door', 'Trail #2558 Red Dress', 2558, 'Will Squat for Beer & BBQ', 'Donations of $5 or more get circle and trail beer.', '3 - 5', 3, 5, NULL, NULL, NULL, 'Craft 60 Taphouse & Grill'),
  -- 2025-08-16
  ('cmng758h202hs04jshhyj8mo6', 'Trail this week will begin at Newport News Park Discovery Center parking area. Rumors have included two beer stops and one, probably too large OTF. There will also be plenty of opportunity for exactly as much shiggy as you choose to get into. The same alsk goes for water. There will be water crossings (you can drift atop without getting wet thank you to the gift of bridges). The entirety of this trail will probably be 3 miles as the hare stumbles, though Tom foolery could catch you several more, so be beware! It SHOULD be family safe, and the hare is like 80% sure it''ll be stroller safe if you can navigate small hills with mild roots with a stroller. Plan on meeting at or near the discovery center and move if necessary to any other parking lot 🔛🔛', 'Trail #2559 ABCDEFG & Your Mom (b-day)', 2559, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
  -- 2025-08-30
  ('cmng758i802hu04jswl9ynqi6', 'This weeks adventure will take us on a trip around 3 miles. There are rumors of 2 possible golden nectar checks and even an OTF as well. The shiggy level, for those interested in such things, has been described as "decent" along with the possibility as well of "train hopping" so you know things will get interesting. We are also being g promised with loads of fun, so take that however you wish. Make sure you register as coming so hydration can be effectively distributed. This has the potential to be an exciting experience, so join the fun 🔛🔛', 'Fort Eustis H3 Trail #2560', 2560, 'This Is SHARDA', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
  -- 2025-09-13
  ('cmng758j902hw04js2kxkm93b', 'Ladies and gentlemen, it''s trail time! Join FEH3 and these two hares, Your Mom & T.T.T, on a shi**y adventure trail. We have been promised 2 golden nectar checks and a "magical" OTF on this journey of around 3 miles. So make sure you sign up as coming so there is plenty of hydration for all these shenanigans. 🔛🔛', 'Fort Eustis H3 Trail #2561', 2561, 'TTT & Your Mom', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
  -- 2025-09-27
  ('cmng758kc02hy04jslc199urt', 'Details:
Trail #2562 - The Inaugural Pancake Festival Trail!
Apparently, Williamsbug is the pancake capital of the world? Who knew!
https://www.visitwilliamsburg.com/events/food-and-drink/pancake-festival/

Pre-lube with a bunch of fun-cakes in the morning and then come lube trail with your puke afterward.
Also, your hares plan on going to Busch Gardens after trail. Cum join us for roller coasters and Howl-o-Scream (park closes at 11PM)!

Hares:
Just Mallory
Radioactive Cum Swallower
Sorest Rump

Date:
September 27, 2025
Hares Away:
3:00 PM

Start:
New Quarter Park
1000 Lakeshead Dr,
Williamsburg, VA 23185
https://maps.app.goo.gl/BWePS6sZSKfpxAje8

On After:
Busch Gardens
1 Busch Gardens Blvd,
Williamsburg, VA 23185

On After option 2:
Sabor Maya
736 Merrimac Trail

Notes:
A-A, shiggy socks, bug spray.
Get a free shirt at one of the restaurants on the Pancake Trail! - https://www.visitwilliamsburg.com/plan/deals-and-packages/pancake-trail/', 'Fort Eustis H3 Trail #2562', 2562, 'Just Mallory, Radioactive Cum Swallower, Sorest Rump', NULL, NULL, NULL, NULL, NULL, 'A-A', NULL, 'Busch Gardens, 1 Busch Gardens Blvd'),
  -- 2025-10-11
  ('cmng758ll02i004jsjh0i54ur', 'De-Trails: Scotch-toberfest
Hares: Clits ''n Chips or Chips ''n Clits, and Nine Second Swallow
Listen up, you lads & Lasses. It''s that time of year. Time to break out your kilts, break in your best Scottish accents, and break open the finest scotch hash cash can buy. In addition to the standard beer checks, prepare for scotch/cookie pairing OTFs. Prizes to the best tartan, honorable mention to the best tart.
A - A trail
Start: 127 Ruth Lane, Williamsburg VA 23188 (limited parking in driveway, please park on street) 3pm HST
Finish: Same as start

On-After: Same as start - Bon Fire. There will be dogs, buns, and cookie pairings with various scotches. Tent space available,

Tunnels: Depends on what you bargain for

Water: Several optional opportunities to get more than just your pussy wet.

Neat/On the Rocks: Trade something for short cuts/stroller-friendly options

Shiggy: 4.69

Mileage: ~3

Promises/Lies: A more progressive, egalitarian community where everyone helps each other to come away with what they need. Or, a total breakdown of society as we know it. Tent space available.

What to bring:

* $5
* Lawn chairs
* Low expectations
* Cranium lamp
* Something to roast over an open fire
* Vessel
* Shiggy socks
* Whistle
* A joke
* Willingness to do dumb things for fun times
* Virgins

Do NOT bring:

* Capitalism
* Negativity
* COVID-19
* High expectations', 'Trail #2563 Scotch-toberfest', 2563, 'Clits ''n Chips or Chips ''n Clits, and Nine Second Swallow', NULL, '~3', 3, 3, 5, 'A - A', NULL, 'Same as start - Bon Fire'),
  -- 2025-10-25
  ('cmng758mp02i204jsnozbrf8y', 'FT Eustis H3
Trail # 2564

Hash Cash $5
Gather: 130 pm
Start: 2 pm

Hares: Shitty Orgy Daycare and Kibbles & Vomit

Start:
Hunter B. Andrews PK-8
3120 Victoria Blvd, Hampton, VA 23661
https://maps.app.goo.gl/JTQdNbTChr4LQy9n6

Length: 3ish miles
Shiggy: 1.69
Beer Checks: 2+
Runner/walker splits: Maybe
Chicken/Eagle splits: No
Stroller Friendly: Yes
Dog Friendly: Yes
Water crossing: No

DownDowns: Start
On Afters: County Grill & Smokehouse?', 'Fort Eustis H3 Trail #2564', 2564, 'Shitty Orgy Daycare and Kibbles & Vomit', '$5', '3ish miles', 3, 3, 2, NULL, TRUE, NULL),
  -- 2025-11-08
  ('cmng758no02i404jsnbvxdbpm', 'November 8th
gather: 3:00pm
hare off: 3:30pm
location: Jamestown Settlement parking lot
bring little expectations, except for a short trail', 'Fort Eustis H3 Trail #2565', 2565, 'Cow Poke', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
  -- 2025-11-22
  ('cmmsfj9rn00yc04jt31ol9gqs', 'Where''s My Moms questionable trail shall begin here,

https://maps.app.goo.gl/LFJDBMvVRAx6LfSL7

What exactly is in store for you on this journey? We are not even sure that our hares knows. Come on out and get as lost as the rest of us 🔛🔛', 'Trail #2566 Where''s My Mom', 2566, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
  -- 2025-12-06
  ('cmmsfj9sa00ye04jtgobnigur', 'Join us in following BBQ on what we are being told is a short and tricky trail. In place of our usual holiday lights adventure, you may see some lit along your way, we are hoping to be back in time for the tree lighting ceremony in Newport News Center. Dress accordingly, and by that you know what we mean. 🔛🔛', 'Fort Eustis H3 Trail #2567', 2567, 'BBQ', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
  -- 2025-12-20
  ('cmmsfj9t300yg04jtk84ndhg5', 'Join FEH3 for our last trail of 2025. This is the event you all look forward to year long, SPAM trail. Yes you read that correctly! On this adventure you will not only be able to enjoy that golden nectar we all love and crave, but you will also be consuming an entire can of that delicious "meat" substitute we all know and love.... SPAM. This trail will begin at Powhatan Creek Park and Blueway
1831 Jamestown Rd, Williamsburg, VA 23185. Leading us on this glorious journey will be none other than the legend himself, Cowpoke. What misadventures does this seasoned hare have in store? Will you be able to follow his marks? Will you be able to eat the SPAM? All these questions and more will surely be answered but only if you attend. Remember signing up is very important for this particular trail because we will require the appropriate amount of SPAM! So come one and cum all 🔛🔛', 'Trail #2568 Solstice Spam Hash', 2568, 'Cow Poke', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
  -- 2026-01-03
  ('cmmsfj9ts00yi04jtzk1bq2xd', 'Trail will start in the parking lot at :
351 McLaws Circle ste 1
gather: 3pm
hare off: 3:30', 'Fort Eustis H3 Trail #2569', 2569, 'Chips & Clits', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
  -- 2026-01-17
  ('cmmsfj9uf00yk04jtdfkxwmi1', 'gather 3pm
hare off 3:30

On after: Billsburg (dogs are allowed!)', NULL, NULL, 'nfn Grace', NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'Billsburg (dogs are allowed!)')
) AS v(id, description, title, run, hares, cost, length, lo, hi, shiggy, type, dogs, after)
WHERE e.id = v.id
  AND e.description ~* '^\s*https?://\S*meetup\.com\S*\s*$';

COMMIT;
