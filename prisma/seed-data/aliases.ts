export const KENNEL_ALIASES: Record<string, string[]> = {
    "nych3": ["NYC", "HashNYC", "NYC Hash", "NYCH3", "New York Hash", "NYC H3", "New York City Hash House Harriers"],
    "boh3": ["Boston", "BH3", "BoH3", "Boston Hash"],
    "brh3": ["Brooklyn", "BrH3", "Brooklyn Hash", "Brooklyn H3"],
    "bobbh3": ["Ballbuster", "BoBBH3", "Boston Ballbuster", "Ballbuster Hash", "B3H4", "Boston Ballbuster Hardcore", "Boston Ballbuster H4"],
    "nawwh3": ["NAWW", "NAWWH3", "NAWW Hash", "New Amsterdam Weekend Wankers", "New Amsterdam Winter Wednesday", "Weekend Wankers"],
    "nah3": ["New Amsterdam", "NAH3", "NASS", "NASS H3", "NASSH3", "New Amsterdam Hash", "New Amsterdam Summer Sundays"],
    // #2650: bare "Queens" / "Queens Hash" belong to Queens H3, not QBK.
    "qbk": ["Queens Black Knights", "QBK", "QBK Hash", "Queens Black Knights H3", "Queens Black Knights Hash House Harriers"],
    "queens-h3": ["Queens", "Queens Hash", "Queens H3", "Queens HHH", "Queens Hash House Harriers"],
    "lil": ["Long Island Lunatics", "LIL", "Long Island", "LI Hash", "Lunatics"],
    "bfm": ["Ben Franklin Mob", "BFM", "BFM H3", "BFMH3"],
    "philly-h3": ["Philly Hash", "Philly H3", "Philadelphia H3", "Philadelphia Hash", "hashphilly", "Philadelphia Hash House Harriers"],
    "bos-moon": ["Moon", "Moom", "Boston Moon", "Bos Moon", "Bos Moom", "Boston Moon H3", "Boston Moon Hash"],
    "pink-taco": ["Pink Taco", "Pink Taco Hash", "PT2H3", "Pink Taco Trotters"],
    "beantown": ["Beantown", "Beantown Hash", "Beantown City", "Beantown City H3", "Beantown City Hash"],
    "knick": ["Knick", "Knickerbocker", "Knickerbocker Hash"],
    "columbia": ["Columbia", "Columbia Hash"],
    "ggfm": ["GGFM", "GGFM Hash", "Greater Gotham Full Moon Hash"],
    "harriettes-nyc": ["Harriettes", "Harriettes Hash", "Harriettes (NYC)", "Harriettes NYC"],
    "si": ["Staten Island", "SI", "SI Hash", "Staten Island Hash"],
    "drinking-practice-nyc": ["Drinking Practice", "NYC Drinking Practice", "NYC DP", "DP"],
    // Upstate New York
    "soh4": ["SOH4", "Syracuse Hash", "Syracuse On On Dog A", "Syracuse On-On-Dog-A", "SOOD"],
    "halvemein": ["Halve Mein", "HMHHH", "Albany Hash", "Albany HHH", "Capital District Hash", "Halve Mein Hash"],
    "ih3": ["IH3", "Ithaca Hash", "Ithaca HHH", "Ithaca H3"],
    "flour-city": ["Flour City", "FCH3", "FCHHH", "Flour City Hash", "Rochester Hash", "Flour City HHH", "Flour City Hash House Harriers"],
    "bh3": ["BH3", "Buffalo Hash", "Hash in the Buff", "Buffalo HHH"],
    "hvh3-ny": ["HVH3 NY", "Hudson Valley Hash", "HV H3", "Hudson Valley HHH", "HVH3"],
    // Pennsylvania (outside Philly)
    "pgh-h3": ["PGH H3", "Pittsburgh Hash", "PGH", "Pittsburgh HHH"],
    "ich3": ["ICH3", "Iron City Hash", "Iron City", "Iron City HHH"],
    "nvhhh": ["NVHHH", "Nittany Valley Hash", "Nittany Valley", "NV Hash", "State College Hash"],
    "lvh3": ["LVH3", "Lehigh Valley Hash", "Lehigh Valley HHH"],
    "rh3": ["RH3", "Reading Hash", "Reading HHH"],
    "h5-hash": ["H5", "Harrisburg Hash", "Harrisburg-Hershey Hash", "H5 Hash", "Hershey Hash"],
    // Delaware
    "hockessin": ["Hockessin", "H4", "Hockessin Hash", "Hockessin HHH"],
    // Virginia (outside DC metro)
    "rvah3": ["RH3", "RVAH3", "Richmond Hash", "Richmond HHH", "RVA Hash"],
    "bibh3": ["BIBH3", "Belle Isle Babes", "Belle Isle Babes H3", "BIB H3"],
    "tmfmh3": ["TMFMH3", "Titanic Memorial", "Titanic Memorial Full Moon", "Titanic H3"],
    "chain-gang-hhh": ["Chain Gang", "Chain Gang HHH", "Chain Gang Hash"],
    "feh3": ["FEH3", "Fort Eustis Hash", "Fort Eustis", "Ft Eustis Hash", "Fort Eustis HHH"],
    "bdsmh3": ["BDSMH3", "BDSM Hash", "Bad Decisions Hash", "Bad Decisions Start Monday"],
    "cvilleh3": ["CvilleH3", "Charlottesville Hash", "Harlots", "cHARLOTtesville Hash", "Cville Hash"],
    "twh3": ["TH3", "Tidewater Hash", "Tidewater", "Tidewater HHH", "TH3 VA"],
    // Tidewater sub-kennels (th3.org). Bare "T3H3" omitted — globally
    // taken (Minneapolis t3h3 / Wellington t3h3-nz); the adapter routes by
    // kennelCode so no bare alias is needed for ingest.
    "t3h3-va": ["Tuesday Tuesday Tuesday H3", "Tuesday Tuesday Tuesday Hash House Harriers", "Tuesday Hash Norfolk", "Tuesday, Tuesday, Tuesday"],
    "hoboh3": ["HOBO H3", "HOBO Hash House Harriers", "Tidewater HOBO Hash House Harriers"],
    "vbfmh3": ["VB Full Moon H3", "Virginia Beach Full Moon H3", "VBFM H3", "Virginia Beach Full Moon Hash House Harriers"],
    "mosh3": ["Men of Shenanigans H3", "Men of Shenanigans"],
    "tkdh3": ["TKDH3 Hash", "Tidewater Knuckledraggers Hash House Harriers", "Tidewater Knuckledraggers"],
    "7h4": ["7H4", "Seven Hills Hash", "Seven Hills", "7 Hills Hash"],
    // North Carolina
    "swh3": ["SWH3", "Sir Walter's", "Sir Walters", "Sir Walter's Hash", "Sir Walters Hash"],
    "larrikins": ["Larrikins", "Carolina Larrikins", "CLH3", "Larrikins H3"],
    "ch3-nc": ["CH3 NC", "Charlotte Hash", "Charlotte HHH", "Charlotte H3", "CH3"],
    "avlh3": ["AVLH3", "Asheville Hash", "AVL Hash", "Asheville HHH"],
    "cfh3": ["CFH3", "Cape Fear Hash", "Cape Fear", "Cape Fear HHH"],
    "ctrh3": ["CTrH3", "Carolina Trash", "Carolina Trash Hash", "Fayetteville Hash"],
    // Vermont
    "vth3": ["Von Tramp", "Von Tramp H3", "VTH3", "VT Hash"],
    "burlyh3": ["Burlington Hash", "Burlington H3", "BH3 Vermont", "BTVHHH", "BTV H3", "BTVH3"],
    // Connecticut
    "narwhal-h3": ["Narwhal", "Narwhal H3", "Narwhal Hash", "NarH3"],
    "sbh3-ct": ["Skull & Boners", "Skull and Boners", "SBH3", "S&B H3", "Skull Boners"],
    "rgh3": ["Rotten Groton", "Rotten Groton H3", "Groton H3", "Groton Hash", "RGH3"],
    // Rhode Island
    "rih3": ["RIH3", "Rhode Island Hash", "RI H3", "RI Hash", "Rhode Island HHH"],
    // Ohio
    // "Dayton H3" / "Dayton HHH" moved to dh3-oh (the real Dayton H3, daytonhhh.org).
    "dh4": ["DH4", "DH3", "Dayton H4", "Dayton Hash"],
    "dh3-oh": ["Dayton H3", "Dayton HHH", "Dayton Hash House Harriers", "DH3 Dayton"],
    "mvh3-day": ["MVH3", "Miami Valley H3", "Miami Valley Hash"],
    "swot-h3": ["SWOT", "SWOT H3", "South West Ohio Traditional"],
    "sch4": ["SCH4", "Sin City H4", "Sin City Hash", "Cincinnati Hash"],
    "qch4": ["QCH4", "QCH3", "Queen City H4", "Queen City Hash"],
    "lvh3-cin": ["LVH3", "Licking Valley H3", "Licking Valley Hash"],
    "sch4bash": ["SCH4BASH", "Sin City Bike Hash", "Sin City Bike H3"],
    "cleh4": ["CleH4", "Cleveland H4", "Cleveland Hash", "Cleveland H3"],
    "rch3": ["RCH3", "Rubber City H3", "Rubber City Hash", "Akron Hash", "RCH3-OH"],
    "renh3": ["RH3", "Renegade H3", "Renegade Hash", "RH3 Columbus", "RH3C"],
    // Massachusetts
    "hvh3": ["HVH3", "Happy Valley", "Happy Valley H3", "HV H3"],
    "413h3": ["413H3", "413 H3"],
    "zigzag": ["ZigZag", "Zig Zag", "Zig-Zag", "ZZH3", "Zig Zag H3"],
    "e4b": ["E4B", "E4BH3", "Eager4Beaver", "Eager 4 Beaver", "Eager 4 Beaver H3"],
    "nbh3": ["NbH3", "Northboro H3", "BS Hash", "Boston Suburbs Hash", "BSH3", "Northboro"],
    "poofh3": ["PooFH3", "PooFlingers", "Poo Flingers", "PooF", "PooF H3"],
    "summit": ["Summit", "Summit H3", "Summit Hash", "SH3"],
    "sfm": ["SFM", "SFM H3", "Summit Full Moon", "Summit Full Moon H3"],
    "asssh3": ["ASSSH3", "ASSS H3", "All Seasons Summit Shiggy"],
    "nose-h3": ["NOSE H3", "NOSE", "NOSE Hash", "North Of Seventy Eight"],
    "rumson": ["RH3", "Rumson H3", "Rumson Hash", "Rumson HHH"],
    "princeton-h3": ["Princeton H3", "PHHH", "Princeton Hash", "Princeton HHH", "MDL Hash"],
    // Chicago area
    "ch3": ["Chicago Hash", "Chicago H3", "CHH3", "CH3"],
    "th3": ["Thirstday", "Thirstday Hash", "Thirstday H3", "Thursday Hash", "TH3"],
    "cfmh3": ["Chicago Full Moon", "Chicago Full Moon Hash", "Chicago Moon Hash"],
    "fcmh3": ["First Crack", "First Crack H3", "First Crack of the Moon", "New Moon Hash"],
    "bdh3": ["Big Dogs", "Big Dogs H3", "Big Dogs Hash"],
    "bmh3": ["Bushman", "Bushman H3", "Bushman Hash", "The Greatest Hash"],
    "2ch3": ["Second City", "Second City H3", "Second City Hash"],
    "wwh3": ["Whiskey Wednesday", "Whiskey Wednesday Hash", "WWW H3"],
    "4x2h4": ["4x2 H4", "Four by Two H4", "4x2 Hash", "Four by Two"],
    "rth3": ["Ragtime", "Ragtime Hash", "Brunch Hash"],
    "dlh3": ["Duneland", "Duneland H3", "South Shore HHH"],
    "c2b3h4": ["C2B3H4", "C2B3", "Chicago Ballbusters", "Chicago Ballbuster H3", "Chicago BallBusters"],
    // DC / DMV area
    // "Everyday Is Wednesday H3" is the Host Kennel display name Hash Rego emits
    // on EWH3 detail pages; without this alias the HASHREGO raws fail kennel
    // resolution and never merge onto the EWH3 canonical (so the published cost
    // never lands). See #1126.
    "ewh3": ["Everyday is Wednesday", "Every Day is Wednesday", "Everyday Is Wednesday H3"],
    "shith3": ["SHIT H3", "S.H.I.T. H3", "So Happy It's Tuesday"],
    "cch3": ["Charm City", "Charm City Hash", "Charm City H3", "CCH3"],
    "w3h3": ["Wild and Wonderful Wednesday"],
    "dch4": ["DC Harriettes", "DC Harriettes and Harriers", "Harriettes and Harriers", "DC Harriettes and Harriers Hash House"],
    "wh4": ["White House Hash", "White House H3", "White House"],
    "bah3": ["Baltimore Annapolis", "Baltimore Annapolis Hash"],
    "mvh3": ["Mount Vernon Hash", "Mount Vernon H3", "Mount Vernon"],
    "ofh3": ["Old Frederick", "Old Frederick Hash"],
    "dcfmh3": ["DC Full Moon", "DC Full Moon Hash", "DC Full mOOn Hash House Harriers"],
    "gfh3": ["Great Falls", "Great Falls Hash"],
    "dch3": ["DC Hash", "DC Hash House Harriers", "the Men's Hash"],
    "oth4": ["Over the Hump"],
    "smuttycrab": ["SMUTTy Crab", "SMUTT", "Smutty Crab H3"],
    "hillbillyh3": ["Hillbilly Hash", "Hillbilly H3"],
    "dcrt": ["DC Red Tent", "Red Tent H3", "Red Tent Harriettes"],
    "h4": ["Hangover Hash", "Hangover H3", "Hangover", "H4"],
    "fuh3": ["Fredericksburg Urban Hash", "FXBG H3"],
    "dcph4": ["DC Powder Pedal Paddle"],
    // San Francisco Bay Area
    "sfh3": ["SF Hash", "San Francisco Hash", "San Francisco H3", "SF H3"],
    "gph3": ["Gypsies", "Gypsies H3", "Gypsies in the Palace", "GIP H3", "Gypsies Hash"],
    "ebh3": ["East Bay", "East Bay Hash", "East Bay H3", "EB Hash", "East Bay Devil H3"],
    "svh3": ["Silicone Valley", "Silicone Valley H3", "Silicon Valley Hash", "SV Hash"],
    "fhac-u": ["FHACU", "FHAC-U H3", "FHAgnews"],
    "agnews": ["Agnews H3", "Agnews State H3", "Agnews Hash"],
    "barh3": ["Bay Area Rabble", "BAR H3"],
    "marinh3": ["Marin Hash", "Marin H3", "Marin HHH"],
    "fch3": ["Fog City", "Fog City Hash", "Fog City H3"],
    "sffmh3": ["SF Full Moon", "SF Full Moon Hash", "FMH3", "Full Moon H3 (SF)"],
    "vmh3": ["Vine & Malthouse", "Vine and Malthouse H3"],
    "mwh3": ["Muir Woods H3", "Muir Woods Hash", "Muir Woods"],
    "262h3": ["Marathon Hash", "Marathon H3", "26.2 Hash"],
    // London, UK
    "lh3": ["London Hash", "London H3", "London Hash House Harriers", "LH3"],
    "cityh3": ["City Hash", "City H3"],
    "wlh3": ["West London Hash", "West London H3", "WLH"],
    "barnesh3": ["Barnes Hash", "Barnes H3"],
    "och3": ["Old Coulsdon", "Old Coulsdon Hash", "OC Hash"],
    "nh4": ["North Hants Hash House Harriers", "North Hants H3", "North Hants Hash"],
    "surrey-h3": ["Surrey Hash", "Surrey Hash House Harriers", "Surrey HHH"],
    "slh3": ["SLASH", "SLAH3", "South London Hash"],
    "fukfm": ["FUKFMH3", "FUK Full Moon", "First UK Full Moon"],
    "eh3": ["Enfield Hash", "Enfield H3", "EH3"],
    "ch4": ["Catch the Hare", "CTH"],
    "cunth3": ["CUNT H3", "Currently Unnamed North Thames"],
    // Ireland
    // #2759: "I Love Monday" moved to its own kennel. Never alias a bare
    // "Dublin" here — Dayton has a Dublin Pub that DH4/Dayton H3 trails use.
    "dh3": ["Dublin H3", "Dublin HHH", "Dublin Hash", "DH3"],
    "i-love-monday": ["I Love Monday", "I ♥ Monday", "I Heart Monday", "I Love Monday H3", "I Love Monday Hash"],
    "shed-h3": ["Shed Hash", "Shed H3", "The Shed Hash"],
    // ===== UK — SCOTLAND =====
    "edinburghh3": ["Edinburgh Hash", "EH3", "Edinburgh HHH"],
    "glasgowh3": ["Glasgow Hash", "GH3", "Glasgow HHH"],
    // HC batch (bare NH3/AH3/PH3/BSH3 omitted — collide with AU/Aloha/Petaling/Black Sheep)
    "aberdeen-h3": ["Aberdeen H3", "Aberdeen Hash House Harriers", "AH3-GB"],
    "tnth3": ["The New Town Hash", "TNTH3", "New Town H3", "Big Bang Hash"],
    "dafth3": ["DAFT H3", "DAFTH3", "Dunfermline and Fife Tuesday H3"],
    "beerspoke-h3": ["BeerSpoke H3", "BeerSpoke Hash House Harriers", "BSH3-EDI"],
    "newcastle-h3": ["Newcastle H3", "Newcastle Hash House Harriers", "Newcastle upon Tyne H3", "NH3-GB"],
    "plympton-h3": ["Plympton H3", "Plympton Hash House Harriers", "PH3-GB"],
    // bare "TVH3" OMITTED — Teign Valley H3 (tvh3).
    "tamar-h3": ["Tamar Valley H3", "Tamar Valley Hash House Harriers", "Tamar Valley HHH"],
    // Bare "LVH3" intentionally OMITTED — it is an alias of both lvh3 (Lehigh Valley) and lvh3-cin (Licking Valley).
    "lvh3-gb": ["Lune Valley H3", "Lune Valley Hash", "Lune Valley Hash House Harriers", "LVH3 Lancaster"],
    "nwh3": ["NWH3", "North Wilts Hash", "North Wilts HHH", "Swindon Hash"],
    "nwh3-moon": ["Moonrakers H3", "Moonrakers", "NWH3 Moonrakers", "Moonraker Hash", "North Wilts Moonrakers"],
    // ===== UK — CORNWALL =====
    "titsh3": ["TITs", "TITS", "Try it Thursdays", "Try It Thursdays H3", "TIT H3"],
    "wfh3": ["Wyre Forest H3", "WFHHH", "WFH3", "Wyre Forest Hash", "Wyre Forest Hash House Harriers"],
    // Bare "SCH3" belongs to sch3-ca (Surf City) alone since sch3-atl (Southern Comfort) was retired into soco-h3 (#2516).
    "sch3-gb": ["Steel City H3", "Steel City Hash House Harriers", "SCH3-GB"],
    // Bare "MH3" OMITTED — globally taken (Munich/Montreal/Minneapolis/Miami/Madrid/Memphis/Morgantown/Manila/Dubai).
    "mh3-gb": ["Manchester H3", "Manchester Hash House Harriers", "MH3-GB"],
    // ===== UK — NORFOLK =====
    "norfolkh3": ["Norfolk Hash", "Norfolk HHH", "Norfolk H3"],
    // ===== UK — LIVERPOOL =====
    "mth3": ["Mersey Thirstdays", "Mersey Thirstday HHH", "Mersey Thirstdays HHH"],
    // ===== UK — BIRMINGHAM =====
    "bullmoon": ["Bull Moon H3", "BMH3", "Bull Moon Hash", "Bull Moon HHH"],
    // ===== UK — BRISTOL =====
    "bristolh3": ["Bristol Hash", "BH3", "Bristol HHH", "BRIS"],
    "bristol-grey": ["Bristol Greyhound Hash", "Greyhound Hash", "GREY"],
    "bogs-h3": ["Bogs of Somerset Hash", "Bogs Hash", "BOGS"],
    // Texas
    "ah3": ["Austin Hash", "Austin H3", "AH3", "Austin HHH"],
    "kawh3": ["Keep Austin Weird", "KAW!H3", "KAW H3", "KAWH3", "Keep Austin Weird Hash"],
    "h4-tx": ["Houston Hash", "Houston H3", "H4 Houston", "Houston HHH", "H-Town Hash", "H4"],
    "bmh3-tx": ["Brass Monkey", "Brass Monkey H3", "Brass Monkey Hash", "Team Brass Monkey"],
    "mosquito-h3": ["Mosquito Hash", "Mosquito H3", "Mosquito HHH"],
    "moooouston-h3": ["Moooouston Hash", "Moooouston H3"],
    "space-city-h3": ["Space City Hash", "Space City H3", "SCH3 Houston"],
    "galh3": ["Galveston Hash", "Galveston H3", "GH3 Galveston", "GALVESTON H3"],
    "dh3-tx": ["Dallas Hash", "Dallas H3", "DH3 Dallas", "Dallas HHH", "DH3"],
    "duhhh": ["Dallas Urban Hash", "DUHHH", "DUH H3", "Dallas Urban"],
    "noduhhh": ["NODUHHH", "North Dallas Hash", "North of Dallas Urban", "NoDUHHH"],
    "fwh3": ["Fort Worth Hash", "Fort Worth H3", "FWH3", "Ft Worth Hash"],
    "yakh3": ["Yak Hash", "YAKH3", "YakH3", "DFW Yak Hash", "Yak Hash House Harriers"],
    "sah3": ["San Antonio Hash", "San Antonio H3", "SAH3", "SA Hash"],
    "c2h3": ["Corpus Christi Hash", "Corpus Christi H3", "C2H3", "CC Hash"],
    "hch3": ["Hill Country H3", "HCH3", "Hill Country Hash", "Hill Country Hash House Harriers"],
    "hoth3": ["Heart of Texas H3", "HOTH3", "HOT H3", "Heart of Texas Hash", "Heart of Texas Hash House Harriers"],
    "hoth3-humpin": ["HOTH3 Humpin Hash", "HOT Humpin Hash", "Humpin Hash", "Heart of Texas Humpin Hash"],
    "balh3": ["Bay Area Larrikins", "Bay Area Larrikin", "BALH3", "BAL Hash"],
    "cbh3-cc": ["Coastal Bend Hash", "Coastal Bend H3", "CBH3 Corpus Christi"],
    // Florida
    "mia-h3": ["Miami Hash", "Miami H3", "Dade H3", "MH3"],
    "wildcard-h3": ["Wildcard Hash", "FTL Wildcard", "Fort Lauderdale Wildcard"],
    "h6": ["Hollyweird H6", "Hollyweird Hash", "HHHH", "Hollywood Hash"],
    "pbh3": ["Palm Beach Hash", "PB H3", "PBHHH"],
    "cbh3": ["Corned Beef Hash"],
    "tch3-fl": ["Treasure Coast Hash", "TCH3"],
    "kwh3": ["Key West Hash", "KW H3", "KWHH3"],
    "tbh3-fl": ["Tampa Bay Hash", "Tampa Hash", "TBH3"],
    "jrh3": ["Jolly Roger Hash", "Jolly Roger H3", "JR H3"],
    "sph3-fl": ["St Pete Hash", "SPH3", "St Petersburg Hash"],
    "circus-h3": ["Circus Hash", "Sarasota Hash", "CH3 Sarasota"],
    "nsah3": ["No Strings Hash", "NSA Hash"],
    "lush": ["LUSH Hash", "Sun-Coast Hashers"],
    "b2b-h3": ["Bay 2 Beaches", "B2B Hash"],
    "lh3-fl": ["Lakeland Hash", "LH3"],
    "barf-h3": ["BARF Hash", "Bay Area Frolic", "BARF H3"],
    "sbh3": ["Spring Brooks Hash", "SB H3", "SBH3"],
    "tth3-fl": ["Taco Tuesday Hash", "Taco Tuesday H3"],
    "o2h3": ["Other Orlando", "Other Orlando Hash", "O2H3 Hash", "Orlando Hash"],
    "okissme-h3": ["OKissMe Hash", "Kissimmee Hash"],
    "bvd-h3": ["BVD Hash", "Melbourne Hash", "Brevard Hash"],
    "h3sc": ["Space Coast Hash", "H3SC Hash"],
    "gatr-h3": ["GATR Hash", "Gainesville Hash", "GATRH3"],
    "dbh3": ["Daytona Hash", "Daytona Beach Hash", "DB H3"],
    "jax-h3": ["Jax Hash", "Jacksonville Hash", "Jax H3"],
    "tna-h3": ["T&A Hash", "Tally Hash", "Tallahassee Hash", "TNAH3"],
    "pch3": ["Panama City Hash", "PC H3", "PCH3"],
    "survivor-h3": ["Survivor Hash", "Pensacola Hash"],
    "ech3-fl": ["Emerald Coast Hash", "Fort Walton Hash", "FWB Hash"],
    // Georgia
    "ah4": ["Atlanta Hash", "Atlanta H4", "Atlanta HHH", "AH4 Hash", "Atlanta Hash (Saturdays)", "AHHH"],
    // #2501: Hash Rego's joint AH4+Pinelake account ("AH4_PLH3") shows the host
    // as "Atlanta & Pine Lake"; the slug is the index-fallback kennel tag.
    "ph3-atl": ["Pinelake Hash", "Pinelake H3", "PH3 ATL", "Atlanta & Pine Lake", "AH4_PLH3", "Pine Lake H3"],
    "bsh3": ["Black Sheep Hash", "Black Sheep H3", "BSH3 Hash", "Rainbow Sheep"],
    "sobh3": ["Slow Old Bastards", "SOB Hash", "SOB H3", "SOBH3 Hash"],
    "mlh4": ["Moonlite Hash", "Atlanta Moonlite", "Moonlite H3", "Moonlite H4"],
    "whh3": ["Wheelhopper Hash", "Wheelhopper H3", "Mountain Bike Hash"],
    "sluth3": ["SLUT Hash", "Short Lazy Urban Thursday"],
    "duffh3": ["DUFF Hash", "DUFF H3"],
    // Southern Comfort H3 (sch3-atl) was retired into SoCo (#2516): atlantahash.com lists them as one
    // kennel ("SOCO, Southern Comfort"), and Hash Rego's "SoCoH3" account is named "Southern Comfort H3".
    // Bare "SCH3" is not added here: it stays an alias of Surf City (sch3-ca).
    "soco-h3": ["Southern Coven", "SoCo Hash", "SoCo H3", "Southern Comfort H3", "Southern Comfort Hash", "SCH3 ATL", "SoCoH3"],
    "hmh3": ["Hog Mountain Hash", "Hog Mountain H3"],
    "cunth3-atl": ["C U Next Tuesday", "CUNT Hash ATL"],
    "dsh3-atl": ["Dark Side Hash", "Dark Side H3", "DSH3 ATL"],
    "savh3": ["Savannah Hash", "SavH3", "Savannah H3", "SAV H3"],
    "pfh3": ["Peach Fuzz Hash", "Peach Fuzz H3"],
    "augh3": ["Augusta Underground", "Augusta Hash", "AUG H3"],
    "mgh4": ["Middle Georgia Hash", "Middle GA H3", "MGH4 Hash"],
    "w3h3-ga": ["Wednesday Wednesday Wednesday", "W3H3 Macon", "WWW H3 GA", "W3H3"],
    "cvh3": ["Chattahoochee Valley Hash", "Columbus Hash", "CV H3"],
    "r2h3": ["Rumblin Roman Hash", "Rome Hash", "R2H3 Hash"],
    // South Carolina
    "ch3-sc": ["Charleston Hash", "Charleston H3", "Charleston HHH", "CSCH3", "CH3"],
    "chh3": ["Charleston Heretics", "Charleston Happy Heretics", "Charleston Heretics H3", "Happy Heretics"],
    "budh3": ["Beaufort Ugly Dog", "Beaufort H3", "BUD H3"],
    "colh3": ["Columbian H3", "Columbian Hash", "Columbia H3", "Columbia Hash"],
    "sech3": ["Secession H3", "Secession Hash", "SHHH"],
    "palh3": ["Palmetto H3", "Palmetto Hash"],
    "uh3": ["Upstate H3", "Upstate Hash", "Upstate Hashers", "UHHH"],
    "goth3": ["Greenville's Other H3", "Greenville's Other Hash", "GOH3", "GothH3"],
    "lth3": ["Luna Ticks", "LunaTicks H3", "Luna Ticks Hash"],
    "gsh3": ["Grand Strand H3", "Grand Strand Hash", "Myrtle Beach H3", "Myrtle Beach Hash"],
    // ===== OREGON =====
    "n2h3": ["No Name Hash", "N2H3", "No Name H3", "N3H3", "Portland No Name"],
    "okh3": ["Kahuna Hash", "Kahuna H3", "Ka-Three-Na", "Katuna", "OKH3", "Oregon Kahuna"],
    "ph4": ["Hump Hash", "Portland Hump Hash", "Portland Humpin Hash", "PH4", "Humpin Hash"],
    "stumph3": ["Stumptown Hash", "Stumptown H3", "StumpH3", "Stump"],
    "dwh3": ["Dead Whores Hash", "Dead Whores H3", "DWH3", "DWH"],
    "oh3": ["Oregon Hash", "Oregon H3", "OH3", "OregonH3", "Oregon Hash House Harriers"],
    "swh3-or": ["SWH3"],
    "tgif": ["TGIF Hash", "TGIF H3"],
    "salemh3": ["Salem Hash", "Salem H3", "SalemH3", "SH3 Salem"],
    "cch3-or": ["Cherry City Hash", "Cherry City H3", "CCH3", "Cherry City"],
    "eh3-or": ["Eugene Hash", "Eugene H3", "EH3", "Eugene HHH", "EHHH"],
    "coh3": ["Central Oregon Hash", "Central Oregon H3", "COH3", "Bend Hash"],
    // ===== WASHINGTON =====
    "sh3-wa": ["Seattle Hash", "Seattle H3", "SH3", "WAH3"],
    "psh3": ["Puget Sound Hash", "Puget Sound H3", "PSH3"],
    "nbh3-wa": ["No Balls Hash", "No Balls H3", "NBH3", "Puget Sound No Balls"],
    "rch3-wa": ["Rain City Hash", "Rain City H3", "RCH3"],
    "seamon-h3": ["SeaMon Hash", "SeaMon H3", "Sea Monster Hash"],
    "cunth3-wa": ["CUNTh Hash", "CUNTh H3", "CUNTH3"],
    "taint-h3": ["Taint Hash", "Taint H3"],
    "seh3-wa": ["South End Hash", "South End H3", "SEH3"],
    "leapyear-h3": ["Leap Year Hash", "Leap Year H3"],
    "th3-wa": ["Tacoma Hash", "Tacoma H3", "TH3"],
    "ssh3-wa": ["South Sound Hash", "South Sound H3", "SSH3"],
    "giggity-h3": ["Giggity Hash", "Giggity H3"],
    "hswtf-h3": ["HSWTF Hash", "HSWTF H3", "Holy Shit What The Fuck"],
    // ===== IDAHO =====
    "boiseh3": ["BoiseH3", "Boise H3", "Boise Hash", "Boise HHH", "Boise Hash House Harriers"],
    // Bare "MH3"/"HH3"/"HHH" omitted: taken or collision-prone.
    "hellgate-h3": ["Hellgate H3", "Hellgate HHH", "Hellgate Hash", "Hellgate Hash House Harriers", "Missoula H3", "Missoula Hash", "Missoula Hellgate H3", "Missoula Hellgate Hash House Harriers", "Hellgate (Missoula) H3"],
    // ===== COLORADO =====
    "dh3-co": ["Denver Hash", "Denver H3", "DH3", "DenverH3"],
    "mihi-huha": ["Mile High Humpin Hash", "MiHiHuHa", "Mile High H3", "MHHH3"],
    "bh3-co": ["Boulder Hash", "Boulder H3", "BH3"],
    "fch3-co": ["Fort Collins Hash", "Fort Collins H3", "FCH3", "FoCo Hash"],
    "pph4": ["Pikes Peak Hash", "Pikes Peak H3", "PPH3", "PP H3"],
    "kimchi-h3": ["Kimchi Hash", "Colorado Kimchi", "Kimchi H3"],
    "dim-h3": ["Damn Its Monday Hash", "DIM H3", "DIM Hash"],
    // ===== MINNESOTA =====
    "mh3-mn": ["Minneapolis Hash", "Minneapolis H3", "MH3", "MplsH3"],
    "t3h3": ["Twin Titties Hash", "Twin Titties Thirstday", "T3H3", "TTTH3"],
    // ===== MICHIGAN =====
    // "Motown/Ann Arbor H3" added so the Hash Rego detail page's
    // hostKennelName resolves to moa2h3 (#1578 follow-up).
    "moa2h3": ["Motown Ann Arbor Hash", "MoA2H3", "Motown Hash", "Ann Arbor Hash", "A2H3", "Motown/Ann Arbor H3"],
    "demon-h3": ["DeMon Hash", "DeMon H3", "Detroit Monday Hash"],
    "glh3": ["Greater Lansing Hash", "Greater Lansing H3", "GLH3", "Lansing Hash"],
    // ===== ARIZONA =====
    "lbh-phx": ["Lost Boobs Hash", "Lost Boobs H3", "LBH", "Phoenix LBH"],
    "hump-d": ["Hump D Hash", "Hump D H3", "HumpD"],
    "wrong-way": ["Wrong Way Hash", "Wrong Way H3", "Phoenix Wrong Way"],
    "fdtdd": ["From Dusk Till Down-Downs", "Dusk Till Down", "FDTDD"],
    "ph3-phx": ["Phoenix Hash", "Phoenix HHH", "Phoenix Hash House Harriers"],
    "fmh3-phx": ["Phoenix Full Moon Hash", "Phoenix Full Moon H3", "Phoenix FMH3"],
    "jhot-phx": ["Just a Hash on Tuesday", "JHOT H3", "JHoT"],
    "tdt-phx": ["Throwdown Thursday", "Thursday Throwdown", "Throw Down Thursday H3"],
    "pbr-phx": ["Phoenix PBR Hash", "PBR Hash", "PBR H3"],
    "rising-phx": ["Rising Hash", "Phoenix Rising H3"],
    "bash-phx": ["Crank Wankers BASH", "Crankwankers Bike Hash", "Phoenix BASH"],
    "jhav-h3": ["jHavelina Hash", "jHavelina H3", "jHav", "Tucson Hash"],
    "mrhappy": ["Mr Happy's Hash", "Mr Happy's H3", "Mr Happy"],
    "pedalfiles": ["Pedal Files Hash", "Pedal Files H3", "Tucson Bike Hash"],
    // ===== HAWAII =====
    "ah3-hi": ["Aloha Hash", "Aloha H3", "AH3", "Aloha HHH"],
    "h5-hi": ["Honolulu Hash", "Honolulu H5", "H5 Honolulu", "Honolulu H4", "H5"],
    // ===== CALIFORNIA =====
    "sch3-ca": ["Surf City Hash", "Surf City H3", "SCH3", "Santa Cruz Hash"],
    "sach3": ["Sac H3", "Sacramento H3", "Sacramento Hash", "SacH3", "Sacramento HHH"],
    "lah3": ["Los Angeles Hash", "LAH3 Hash", "LA Hash House Harriers"],
    "lbh3": ["Long Beach Hash", "LBH3 Hash", "Long Beach H3"],
    "tdh3-lb": ["Throw Down Hash", "Throw Down H3", "TDH3"],
    "gal-h3": ["Get A Life Hash", "Get A Life H3", "GAL H3"],
    "suph3": ["Stand Up Paddling Hash", "SUP H3", "SUP-H3", "Paddle Hash"],
    "fth3": ["Foothill Hash", "Foothill H3"],
    "elah3": ["East LA Hash", "East LA H3", "East Los Angeles Hash"],
    "sgh3": ["Signal Hill Hash", "Signal Hill H3"],
    "sdh3": ["San Diego Hash", "SD Hash", "SD H3", "San Diego H3"],
    "clh3-sd": ["Larrikins Hash", "California Larrikins", "Larrikins H3", "CLH3"],
    "ljh3": ["La Jolla Hash", "La Jolla H3", "LJH3"],
    "nch3-sd": ["North County Hash", "North County H3", "NCH3"],
    "irh3-sd": ["Iron Rule Hash", "Iron Rule H3", "IRH3"],
    "humpin-sd": ["Humpin Hash", "Humpin H3", "Humpin'"],
    "fmh3-sd": ["Full Moon Hash SD", "SD Full Moon", "FMH3"],
    "hah3-sd": ["Half-Assed Hash", "Half Assed H3", "HAH3"],
    "mh4-sd": ["Mission Harriettes Hash", "Mission H4", "MH4"],
    "drh3-sd": ["Diaper Rash Hash", "Diaper Rash H3", "DRH3"],
    "ochhh": ["Orange County Hash", "OC Hash", "OCHHH", "OC H3"],
    "ochump": ["OC Hump Hash", "OC Hump H3"],
    "sloh3": ["San Luis Obispo Hash", "SLO Hash", "SLO H3", "SLOH3"],
    // ===== GERMANY =====
    // Berlin
    "berlinh3": ["Berlin Hash", "Berlin H3", "Berlin HHH"],
    "bh3fm": ["Berlin Full Moon Hash", "Berlin Full Moon H3", "BH3FM"],
    "sembach-h3": ["Sembach H3", "Sembach Hash House Harriers", "SH3-KL"],
    // Kaiserslautern — KRASH (bare "KH3" OMITTED — it is Kowloon H3, Hong Kong)
    "krashh3": ["KRASH H3", "KRASH", "KRASHH3", "K.R.A.S.H.", "Kaiserslautern Ramstein Altenglan Sembach Hash"],
    // Stuttgart
    "sh3-de": ["Stuttgart Hash", "Stuttgart H3", "SH3 Stuttgart"],
    "dst-h3": ["DST Hash", "DST H3", "Stuttgart Tuesday Hash", "Dienstag Schnitzeljagd Truppe", "Stuttgart Daylights Savings Time"],
    "fm-stgt": ["Stuttgart Full Moon Hash", "Stuttgart Full Moon"],
    "super-h3": ["SUPER Hash", "SUPER H3"],
    // Munich
    "mh3-de": ["Munich Hash", "Munich H3", "MH3 Munich", "München Hash"],
    "mfmh3": ["Munich Full Moon Hash", "Munich Full Moon H3", "MFMH3"],
    "massh3": ["MASS Hash", "MASS H3"],
    "fh3": ["Frankfurt Hash", "Frankfurt H3", "FH3", "Frankfurt HHH"],
    "ffmh3": ["Frankfurt Full Moon Hash", "Frankfurt Full Moon", "FFM H3"],
    "shits-fra": ["SHITS Hash", "SHITS H3", "S.H.I.T.S."],
    "dom-fra": ["DOM Hash", "D.O.M. Hash", "DOM H3"],
    "bikeh3-fra": ["Frankfurt Bike Hash", "Bike Bash Frankfurt"],
    "h7": ["Hamburg H7", "H7", "Hamburg Hash", "Hamburg Hash House Harriers", "Hummel Hummel", "Hamburg H3"],
    // bare "NH3" OMITTED — Newcastle (nh3-gb)
    "nh3-de": ["Nuremberg H3", "Nürnberg H3", "Nuremberg Hash House Harriers", "NH3-DE"],

    // Bare "LH3" omitted — already maps to London H3 + Lakeland H3; a 3-way
    // alias would be ambiguous. The HC source routes via defaultKennelTag.
    "lh3-pt": ["LH3-PT", "Lisbon Hash House Harriers", "Lisboa Hash House Harriers", "Lisboa H3"],
    "pih3": ["PIH3", "Porto Invicta Hash House Harriers", "Porto Invicta H3", "Invicta H3"],
    // "AHHH" omitted — already maps to Atlanta H4 (ah4, line ~221); a shared
    // alias would make the global findFirst fallback order-dependent. The HC
    // source routes via defaultKennelTag, so the omission is safe.
    // "Almancil …" = the kennel's original name (1984 → ~2014), a legit historical alias.
    "a3h": ["A3H", "Algarve Hash House Harriers", "Algarve H3", "Almancil Hash House Harriers", "Almancil H3"],

    // ===== JAPAN =====
    // Tokyo
    "tokyo-h3": ["Tokyo Hash", "TH3", "Tokyo HHH", "Tokyo Hash House Harriers", "東京ハッシュ"],
    "f3h3": ["F3H3", "F3H3*", "Finally Friday Fukov", "Friday Fukov Hash", "F3 Hash"],
    "sumo-h3": ["Sumo Hash", "Sumo HHH", "Sumo H3"],
    "samurai-h3": ["Samurai Hash", "Samurai HHH", "SH3 Samurai"],
    "yoko-yoko-h3": ["Yoko Yoko Hash", "Y2H3", "Yoko Yoko H3", "YY H3"],
    "new-tokyo-katch": ["New Tokyo Katch", "NTKH4", "K2H4", "Katch the Hare", "New Tokyo Katch Hash"],
    "hayama-4h": ["Hayama Hash", "Hayama H4", "Hayama 4H", "H4 Hayama"],
    // Kansai
    "kfmh3": ["Kinky Fully Mooned", "KFMH3", "Kinky Hash", "Kinky Full Moon"],
    "kyoto-h3": ["Kyoto Hash", "Kyoto HHH", "Kyoto H3"],
    "osaka-h3": ["Osaka Hash", "Osaka HHH", "Osaka H3"],

    // ===== TAIWAN =====
    // Bare "TwH3"/"TWH3" omitted — lowercases to "twh3" (Tidewater H3's kennelCode)
    // and would mis-route via kennelCode-exact-match. Former name "China Hash House
    // Harriers" omitted — globally ambiguous (mainland-China kennels exist).
    "twh3-tw": ["TwH3-TW", "Taiwan Hash House Harriers", "Taiwan H3", "Taiwan Hash", "台灣健龍捷兔"],
    // Bare "TH3" omitted — globally taken (Tidewater twh3 / Thirstday th3 / Tacoma
    // th3-wa / Tokyo tokyo-h3) and would mis-route via text match in the resolver.
    "taipei-h3": ["Taipei Hash", "Taipei Hash House Harriers", "Taipei HHH", "台北捷兔", "台北捷兔俱樂部"],
    // Bare "NTH3" is free (only n2th3 carries "N2TH3"/"NNTH3"; no plain "NTH3").
    "nth3-tw": ["New Taipei Hash", "New Taipei Hash House Harriers", "New Taipei HHH", "NTH3", "NewTaipei Hash House Harriers", "新北捷兔"],
    // Omit bare "KHHH" (= kampong-h3, Singapore) and "KH3" (= kowloon-h3, HK) — both taken in the global resolver namespace.
    "kaohsiung-h3": ["Kaohsiung Hash", "Kaohsiung Hash House Harriers", "Kaohsiung HHH", "高雄捷兔"],
    "fishhh": ["FISHHH", "Fengyuan Irregular Sunday H3", "Fengyuan Irregular H3"],
    "tymh3-tw": ["Taoyuan Metro H3", "TyMH3", "桃園捷運兔", "Taoyuan Metro Hash House Harriers"],
    // Omit bare "DH3" — globally taken (Dublin dh3 / Dallas dh3-tx / Denver dh3-co / Dayton dh4 / Desert dh3-ae).
    "douliu-h3": ["Douliu H3", "Douliu Hash", "Douliu Hash House Harriers", "斗六捷兔", "斗六", "DouliuHHH"],

    // ===== CHINA =====
    // Bare "SHH3" omitted — already claimed by Singapore Harriets (sgharriets) and would
    // shadow it via text match in the resolver. Region-suffixed "SHH3-CN" used instead.
    // "上海捷兔" (Shanghai Hash, kennel-specific — mirrors Tokyo "東京ハッシュ" / Taiwan
    // "台灣健龍捷兔"). Bare "上海" (just the city) omitted — every future Shanghai kennel
    // (DOGS H3, POSH, …) would equally match it and mis-route in the resolver.
    "shh3-cn": ["Shanghai H3", "Shanghai HHH", "Shanghai Hash House Harriers", "SHH3-CN", "上海捷兔"],

    // ===== BELGIUM =====
    "bmph3-be": ["BMPH3", "Brussels Manneke Piss", "Manneke Piss Hash", "BMP H3"],
    // Brussels women's hash. Bare "DivaH3"/"Diva HHH" OMITTED — both belong to Edmonton's divah3-eh3.
    "divahhh": ["Divahhh", "Diva H3 Brussels", "Brussels Diva H3", "Diva Hash Brussels"],
    "bbmh3": ["BBMH3", "Brussels Blue Moon", "Blue Moon Hash", "Brussels Blue Moon H3"],
    "bruh3": ["BruH3", "Brussels Hash", "Brussels HHH", "Brussels Hash House Harriers", "BH3 Brussels"],

    // ===== SWITZERLAND =====
    "zh3": ["ZH3", "Zurich Hash House Harriers", "Zürich Hash House Harriers", "Zurich H3", "The Zurich Hash House Harriers"],
    // Keyed "wsh3-ch" (NOT "wsh3" → Wandering Soul H3). Bare "WSH3" alias omitted (claimed).
    "wsh3-ch": ["Winterthur & Schaffhausen Hash House Harriers", "Winterthur & Schaffhausen H3", "Winterthur Schaffhausen H3", "W&S H3", "WSH3 Switzerland"],
    // bare "BSH3" OMITTED — Black Sheep H3 (Atlanta) owns it.
    "bsh3-ch": ["Basel-Stadt H3", "Basel H3", "Basel Hash", "Basel-Stadt Hash House Harriers", "BSH3-CH"],

    // ===== AUSTRIA =====
    // Bare "VH3" alias omitted (claimed by Victoria H3, BC); "FMH" omitted (too generic).
    "vindobona-h3": ["Vindobona", "Vindobona Hash", "Vindobona HHH", "Vienna Hash", "Vienna H3", "VH3 Vienna", "World's Wurst Hash"],
    "vienna-fmh3": ["Vienna Full Moon", "Vienna Full Moon Hash", "Vindobona Full Moon", "Vienna FMH3", "VFMH3"],

    // ===== LOUISIANA =====
    "noh3": ["NOH3", "New Orleans Hash", "New Orleans HHH", "New Orleans H3", "NOLA Hash", "New Orleans Hash House Harriers"],
    "voodoo-h3": ["Voodoo Hash", "Voodoo H3", "Voodoo HHH", "VoodooH3"],

    // ===== NETHERLANDS =====
    "ah3-nl": ["AH3", "Amsterdam Hash", "Amsterdam HHH", "Amsterdam H3"],
    "filth-h3": ["FILTH H3", "FILTH", "FILTH Hash House Harriers"],
    "hagueh3": ["Hague H3", "The Hague Hash", "The Hague HHH", "Den Haag Hash", "HHH Den Haag"],

    // ===== DENMARK =====
    "ch3-dk": ["CH3", "Copenhagen Hash", "Copenhagen HHH", "Copenhagen H3", "CH3 Copenhagen"],
    "ch4-dk": ["CH4", "Copenhagen Howling", "Copenhagen Howling H3", "Copenhagen Howling HHH", "Copenhagen Full Moon"],
    "rdh3": ["RDH3", "Rabid Danes", "Rabid Danes H3", "Rabid Danes HHH", "Rabid Danes Hash"],

    // ===== SWEDEN =====
    "suh3": ["SUH3", "Stockholm Underground", "Stockholm Underground H3", "Stockholm Underground HHH"],
    "sah3-se": ["SAH3", "Stockholm Absolut", "Absolut Hash", "Stockholm Absolut H3", "Stockholm Absolut HHH"],

    // ===== NORWAY =====
    "oh3-no": ["OH3", "Oslo Hash", "Oslo HHH", "Oslo H3"],

    // ===== TENNESSEE =====
    "mh3-tn": ["Memphis Hash", "Memphis H3", "Memphis HHH", "MH3 Memphis"],
    "gynoh3": ["GyNO H3", "GyNO Hash", "GyNO HHH"],
    "bushwhackersh3": ["Bushwhackers", "Bushwhackers H3", "Bushwhackers HHH", "BH3 Nashville"],
    // Bare "MCH3" is omitted: it belongs to Mexico City H3 (mch3).
    "mch3-tn": ["Music City H3", "Music City Hash", "Music City Hash House Harriers", "Music City (Nashville) H3", "MCH3 Nashville", "Nashville H3"],
    "choochooh3": ["Choo Choo", "Choo-Choo", "Choo Choo H3", "Choo-Choo H3", "Chattanooga Hash", "Chattanooga H3", "Chattanooga Choo Choo", "Chattanooga HHH"],

    // ===== MISSOURI =====
    "kch3": ["KCH3", "Kansas City Hash", "Kansas City HHH", "Kansas City H3", "KC Hash"],
    "pnh3": ["PNH3", "Pearl Necklace", "Pearl Necklace H3", "Pearl Necklace HHH"],
    "bh4": ["BH4", "Big Hump", "Big Hump H3", "Big Hump HHH", "Big Hump H4", "BHHH"],
    "stlh3": ["STLH3", "St Louis Hash", "STL Hash", "St. Louis HHH", "STL H3"],

    // ===== KANSAS =====
    "tah3": ["TAH3", "Tornado Alley", "Tornado Alley Hash", "Tornado Alley HHH"],
    "lh3-ks": ["Larryville", "Larryville H3", "Larryville Hash", "Larryville HHH", "Larryville Hash House Harriers"],

    // ===== WISCONSIN =====
    "madisonh3": ["Madison Hash", "Madison H3", "Madison HHH", "MadH3"],
    "bch3": ["BCH3", "Brew City Hash", "Brew City H3", "Brew City HHH"],

    // ===== NEW MEXICO =====
    "abqh3": ["ABQ H3", "ABQ Hash", "Albuquerque Hash", "Albuquerque HHH", "ABQHHH"],

    // ===== ALABAMA =====
    "mrh3": ["MRH3", "Mutha Rucker", "Mutha Rucker H3", "Mutha Rucker Hash", "Mutha Rucker HHH", "Mutha Rucker Hash House Harriers"],
    "gch3": ["GCH3", "Gulf Coast", "Gulf Coast H3", "Gulf Coast Hash", "Gulf Coast HHH"],
    "wsh3": ["WSH3", "Wandering Soul", "Wandering Soul H3", "Wandering Soul Hash", "Wandering Soul HHH"],

    // ===== MAINE =====
    "pormeh3": ["PorMEH3", "PorMe H3", "PorMe Hash", "Portland Maine Hash", "Portland Maine H3", "Portland ME H3"],
    "knightvillian": ["Knightvillian H3", "Knightvillain", "Knightvillain H3", "KV", "KV H3", "Knightvillian Hash", "Knightville H3"],

    // ===== INDIANA =====
    "bfh3": ["BFH3", "Blooming Fools", "Blooming Fools H3", "Blooming Fools Hash", "Blooming Fools HHH", "Bloomington Hash", "Bloomington H3"],
    "indyh3": ["IndyScent", "IndyScent H3", "IndyScent Hash", "IndyScent HHH", "Indy H3", "Indyhhh", "Indianapolis H3", "Indianapolis Hash"],
    "thicch3": ["THICC", "THICC H3", "THICC Hash", "THICC HHH"],

    // ===== WEST VIRGINIA =====
    "mh3-wv": ["MH3-US", "Morgantown H3", "Morgantown Hash", "Morgantown HHH", "MH3 Morgantown", "Mountaineer H3", "Morgantown Full Moon H3", "Morgantown Full Moon", "Morgantown Hash House Harriers"],

    // ===== ARKANSAS =====
    "lrh3": ["LRH3", "LRHHH", "Little Rock Hash", "Little Rock H3", "Little Rock HHH", "Little Rock Hash House Harriers"],

    // ===== SINGAPORE =====
    "hhhs": ["HHHS", "Father Hash", "Hash House Harriers Singapore"],
    "sgharriets": ["SG Harriets", "Singapore Harriets", "Singapore Hash House Harriets", "SHHH", "SHH3"],
    "lch3": ["LCH3", "Lion City H3", "Lion City Hash", "Lion City Hash House Harriers"],
    "kampong-h3": ["Kampong H3", "Kampong Hash", "Kampong HHH", "KHHH", "The Kampong HHH", "Kampong Hash House Harriers"],
    "ah3-gu": ["Agana H3", "Agana Hash House Harriers", "Guam Hash", "AH3 Guam"],
    "sh3-sg": ["SH3-SG", "Singapore Sunday H3", "Singapore Sunday Hash", "Singapore Sunday Hash House Harriers", "SundayHash"],
    "seletar-h3": ["Seletar H3", "Seletar Hash", "Seletar HHH", "Seletar Hash House Harriers"],
    "hhhorrors": ["Hash House Horrors", "Singapore Hash House Horrors", "HHHorrors", "Singapore Horrors"],

    // ===== CANADA =====
    // Quebec
    "mh3-ca": ["MH3", "Montreal Hash", "Montreal HHH", "Montreal H3", "MHHH"],
    // Ontario
    "oh3-ca": ["OH3 Ottawa", "Ottawa Hash", "Ottawa HHH", "Ottawa H3"],
    "hogtownh3": ["Hogtown H3", "Hogtown Hash", "Hogtown HHH", "Toronto Hash"],
    // Alberta — Calgary
    "ch3-ab": ["Calgary Hash", "Calgary H3", "Calgary HHH", "CH3 Calgary"],
    // British Columbia — Victoria (vh3.ca)
    "vh3": ["VH3", "Victoria H3", "Victoria Hash", "Victoria Hash House Harriers"],
    "dsmh3": ["DSMH3", "Dark Side of the Moon H3", "Dark Side of the Moon", "Dark Side of the Moon Hash House Harriers"],
    "vk9h3": ["Victoria K9 H3", "VK9H3", "K9 H3", "Victoria K9 Hash House Harriers"],
    // Alberta — Edmonton
    "eh3-ab": ["Edmonton H3", "Edmonton HHH", "Edmonton Hash", "EdmONtON Hash House Harriers"],
    "osh3-ab": ["Old Strathcona H3", "Old Strathcona HHH", "OSH3"],
    "efmh3": ["Edmonton Full Moon H3", "Edmonton FM H3", "EFMH3", "Full Moon HHH"],
    "bash-eh3": ["Bicycle HHH", "EH3 Bicycle BASH", "Edmonton BASH", "BASH"],
    "snash-eh3": ["Snowshoe and Fat Bike HHH", "SNASH", "Edmonton Snowshoe H3"],
    "divah3-eh3": ["Diva HHH", "DivaH3", "Edmonton Diva Hash"],
    "rash-eh3": ["Road Bike HHH", "RASH", "Edmonton RASH"],
    "saintlyh3": ["Saintly H3", "Saintly Hash House Harriers", "St Albert Hash"],
    "tth3-ab": ["True Trail H3", "True Trail HHH", "True Trail Hash House Harriers", "TTH3"],
    // Malaysia (Phase 1 — KL + Penang founder pack)
    "motherh3": ["KLH3", "KL H3", "Mother Hash", "Kuala Lumpur Hash", "The Mother Hash", "Kuala Lumpur H3", "Kuala Lumpur HHH"],
    "ph3-my": ["PH3", "Petaling Hash", "Petaling HHH", "Petaling H3", "Petaling Jaya Hash", "PHHH"],
    "klfmh3": ["KLFMH3", "KLFM", "KL Full Moon", "KL Full Moon H3", "Full Moon H3 KL", "KL Full Moon Hash"],
    "kljhhh": ["KLJ H3", "KLJH3", "KL Junior", "KL Junior H3", "KLJHHH", "KL Junior Hash"],
    "penangh3": ["PenangH3", "Penang Hash", "Penang H3", "PH3 Penang", "Penang HHH", "Penang Hash House Harriers"],
    "hhhpenang": ["Harriets Penang", "HHHPenang", "Penang Harriets", "Hash House Harriets Penang", "HHH Penang"],
    "kj-harimau": ["KJH3", "Kelana Jaya H3", "Harimau H3", "KJ Harimau", "Kelana Jaya Harimau", "KHHHKJ", "KHHH KJ"],
    // Australia (Phase 1a — Perth + Darwin + Canberra)
    "perth-h3": ["Perth H3", "PerthH3", "Perth Hash", "Perth HHH", "Perth Hash House Harriers", "PH3 Perth"],
    "top-end-h3": ["Top End H3", "Top End Hash", "Darwin H3", "Darwin Hash", "Top End Hash House Harriers", "Darwin HHH", "TEH3", "TopEndHash"],
    "capital-h3-au": ["Capital H3", "Capital Hash", "Canberra H3", "Canberra Hash", "Capital Hash House Harriers", "Canberra HHH", "ACT Hash", "CapitalHash"],
    "canberra-bike-hash": ["Canberra Sunday Bike Hash", "Canberra Bike Hash", "Canberra Sunday Bike Hash House Harriers"],
    // Australia (Phase 1b — Sydney + Adelaide + Gold Coast)
    "sh3-au": ["Sydney H3", "Sydney Hash", "Sydney HHH", "Sydney Hash House Harriers", "Posh Hash", "SH3 Sydney", "SH3 Posh"],
    "ah3-au": ["Adelaide H3", "Adelaide Hash", "Adelaide HHH", "Adelaide Hash House Harriers", "AH3 Adelaide", "AdelaideHash"],
    "gch3-au": ["Gold Coast H3", "Gold Coast Hash", "Gold Coast HHH", "Gold Coast Hash House Harriers", "GCH3", "GoldCoastHash"],
    "larrikins-au": ["Sydney Larrikins", "Larrikins H3", "Larrikins Hash", "Sydney South Harbour HHH", "SSHHHH", "Tuesday Beers", "Larrikin Run"],
    "sth3-au": ["Sydney Thirsty H3", "Sydney Thirsty", "Thirsty H3", "Thirsty Hash", "STH3", "Sydney Thirsty Hash House Harriers"],
    "nswhhh": ["NSWHHH", "NSWH3", "North Shore Wanderers", "North Shore Wanderers H3", "North Shore Wanderers Hash", "North Shore Wanderers Hash House Harriers", "NSW Hash"],
    // Australia — Victoria
    // bare "DH3" OMITTED — Dublin H3.
    "devonport-h3": ["Devonport H3", "Devonport Hash", "Devonport HHH", "Odd Sock Hash", "DHash"],
    "mel-new-moon": ["Melbourne New Moon H3", "Melbourne New Moon", "New Moon H3 Melbourne", "MNMH3", "Melbourne Moon Hash"],
    // #1617 — Melbourne sibling kennels routed off the shared Mel-NM Meetup
    // aggregator. Aliases drawn from the actual title prefixes observed in
    // the 256-event corpus surveyed in the issue body.
    "melbourne-full-moon": ["Melbourne Full Moon H3", "Melbourne Full Moon HHH", "Melbourne FMH3", "Full Moon Run", "Mel Full Moon"],
    "delinquents-hhh": ["Delinquents HHH", "Delinquents H3", "Melbourne Delinquents", "Delinquent Hash"],
    "melbourne-city-h3": ["Melbourne City H3", "Melbourne City Hash", "Mel City H3", "City Hash Melbourne", "City Hash Beer Marathon"],
    "melbourne-bike-hash": ["Melbourne Bike Hash", "Mel Bike Hash", "Bike Hash Ride", "Melbourne Bike H3"],
    // Malaysia Phase 2 — Historic Regionals
    "kuching-h3": ["Kuching H3", "Kuching Hash", "Kuching HHH", "KuchingH3"],
    "kk-h3": ["KK H3", "Kota Kinabalu H3", "KK Hash", "Kota Kinabalu Hash", "KKH3"],
    "ipoh-h3": ["Ipoh H3", "Ipoh Hash", "Ipoh HHH", "IpohH3"],
    "jb-h3": ["JB H3", "Johor Bahru H3", "JB Hash", "Johor Hash", "JBH3", "JBHHH"],
    "butterworth-h3": ["Butterworth H3", "Penang Butterworth H3", "Butterworth Hash", "BWH3"],
    "kluang-h3": ["Kluang H3", "Kluang Hash", "Kluang HHH"],
    // Hong Kong
    "hkh3": ["HK H3", "HKH3", "HK H4", "Hong Kong H3", "Hong Kong H4", "Hong Kong Hash", "Hong Kong Hash House Harriers", "H4 Hong Kong"],
    "n2th3": ["N2TH3", "Northern New Territories H3", "Northern New Territories Hash", "N2T", "NNTH3"],
    "rs2h3": ["RS2H3", "Royal Southside H3", "Royal Southside Hash", "Royal South Side"],
    "wanchai-h3": ["Wanchai H3", "Wan Chai H3", "Wanchai Hash", "Wan Chai Hash", "WCH3 HK"],
    "sekkong-h3": ["Sek Kong H3", "Sek Kong Hash", "SKHH3", "SK H3"],
    "lsw-h3": ["LSW", "Little Sai Wan H3", "Little Sai Wan Hash", "LSW H3", "LSWH3"],
    "lh4-hk": ["Ladies H4", "HK Ladies H4", "Ladies Hash HK", "HKLH4", "Hong Kong Ladies Hash"],
    "kowloon-h3": ["Kowloon H3", "Kowloon Hash", "KH3", "Kowloon HHH"],
    // #1374: kennel is "Hong Kong Friday Hash"; the "Full House" entries are the
    // old-name aliases kept for rename safety.
    "hkfh3": ["HKFH3", "HK Friday Hash", "Hong Kong Friday Hash", "HK Full House", "Full House H3", "Hong Kong Full House Hash"],
    "fch3-hk": ["Free China H3", "Free China Hash", "FCH3 HK", "Free China HHH"],
    "hebe-h3": ["Hebe H3", "Hebe Hash", "Hebe HHH", "Hebe Haven Hash"],
    // Thailand
    "bssh3": ["BSSH3", "Bangkok Sabai Saturday", "Bangkok Saturday Hash", "Bangkok Weekend Walk Run"],
    "cah3": ["Cha-Am H3", "Cha-Am Hash", "ChaAm H3", "CAH3", "Cha-Am HHH", "H2H3", "Hua Hin H3", "Hua Hin Hash", "Hua Hin HHH", "H2H3-CAH3"],
    "h2fmh3": ["Hua Hin Full Moon H3", "H2FMH3", "Hua Hin Full Moon Hash", "Hua Hin Full Moon HHH"],
    // Bare "PSH3" intentionally OMITTED — it belongs to Puget Sound H3 (Seattle).
    "psh3-th": ["Pranburi H3", "PSH3-TH", "Pranburi Hash", "Pranburi Hash House Harriers"],
    "crh3": ["Chiang Rai H3", "Chiang Rai Hash", "CRH3", "Chiang Rai HHH"],
    "bkk-harriettes": ["BKK Harriettes", "Bangkok Harriettes", "Bangkok Harriettes H3", "Bangkok Harriets"],
    "bth3": ["BTH3", "Bangkok Thursday", "Bangkok Thursday Hash", "Bangkok Thursday H3"],
    "bmh3-bkk": ["BMH3 Bangkok", "Bangkok Monday Hash House Harriers", "Bangkok Monday HHH", "Bangkok Monday Hash"],
    "bfmh3": ["BFMH3", "Bangkok Full Moon", "Bangkok Fullmoon", "Bangkok Full Moon Hash", "Bangkok Fullmoon H3"],
    "s2h3": ["S2H3", "Siam Sunday", "Siam Sunday Hash", "Siam Sunday H3"],
    "phhh": ["PHHH", "Phuket Hash", "Phuket HHH", "Phuket H3", "Phuket Saturday Hash"],
    "phuket-tinmen": ["Phuket Tin Men", "Tin Men H3", "Tinmen", "Phuket Tinmen"],
    "iron-pussy": ["Iron Pussy", "Iron Pussy H3", "Iron Pussy HHH"],
    "phuket-pooying": ["Phuket Pooying", "Pooying", "Pooying Hash", "Pooying Picnic Hash"],
    "ch3-cm": ["CH3 Chiang Mai", "Chiang Mai H3", "Chiang Mai Hash", "CM H3"],
    "cgh3": ["CGH3", "Chiang Mai Grand", "Chiang Mai Grand Hash", "CM Grand H3", "Chiangmai Gentleman's Hash", "Chiang Mai Gentleman's Hash"],
    "ch4-cm": ["CH4 Chiang Mai", "Chiang Mai H4", "CM H4"],
    "csh3": ["CSH3", "Chiang Mai Saturday", "Chiang Mai Saturday Hash", "CM Saturday H3"],
    "cbh3-cm": ["CBH3 Chiang Mai", "Chiang Mai Bunny", "Bunny Hash Chiang Mai", "CM Bunny H3"],
    "cdh3-cm": ["CDH3", "CDH3 Chiang Mai", "Chiang Mai Diamond Hash", "Chiang Mai Diamond H3", "Chiang Mai Diamond Hash House Harriettes"],
    // No bare "CFMH3": Chicago Full Moon uses it.
    "cfmh3-cm": ["CFMH3 Chiang Mai", "Chiang Mai Full Moon", "Chiang Mai Full Moon Hash", "Chiang Mai Full Moon H3", "CM Full Moon H3"],
    "bkk-h3": ["BKK H3", "Bangkok H3", "Bangkok Hash", "Bangkok HHH", "BH3 Bangkok"],
    "pattaya-h3": ["Pattaya H3", "PH3", "Pattaya Hash", "Pattaya HHH"],
    "bhhb": ["BHHB", "Bangkok Bikers", "Bangkok Bike Hash", "Bangkok Hash House Bikers"],
    // Philippines — bare "MH3" intentionally OMITTED (global collision with
    // Miami/Minneapolis/Montreal/Munich/Memphis).
    "mh3-ph": ["Manila Hash House Harriers", "Manila Monday Hash", "MH3 Manila", "Manila Men's Hash"],
    // bare "CH3" OMITTED — Chicago H3 et al.
    "cebu-h3": ["Cebu H3", "CebuH3", "Cebu Hash", "Cebu HHH", "Cebu Hash House Harriers"],
    // bare "SBH3" OMITTED — global collision
    "sbh3-ph": ["Subic Bay H3", "Subic Bay Hash", "Subic Bay HHH", "Subic Bay Hash House Harriers", "SBH3-PH", "Olongapo H3"],
    // bare "PH3" OMITTED — ph3-my / pattaya-h3 / ph3-atl / ph3-cz / ph3-pl
    "pgh3": ["PGH3", "Puerto Galera H3", "Puerto Galera Hash", "Puerto Galera Hash House Harriers"],
    // South Korea — bare "SH3" OMITTED (taken by summit/salemh3/sh3-wa) and
    // "SHHH" OMITTED (taken by sech3/sgharriets).
    "sh3-kr": ["Seoul Hash", "Seoul H3", "Seoul Hash House Harriers", "Korea's Mother Hash"],
    // Nepal — bare "HHHH" OMITTED (alias of h6 Hollyweird) and bare "H4" OMITTED
    // (kennelCode h4 Hangover + hockessin/h4-tx aliases); qualified "HHHH Nepal" used.
    "himalayan-h3": ["Himalayan H3", "Himalayan Hash", "Himalayan Hash House Harriers", "Kathmandu Hash", "HHHH Nepal"],
    // Cambodia — "PPH3" OMITTED (already a pph4/Pikes Peak alias); "P2H3" is free.
    "phnom-penh-h3": ["Phnom Penh", "Phnom Penh H3", "P2H3", "Phnom Penh Hash House Harriers"],
    // ===== LAOS ===== (bare "VH3" OMITTED — Victoria H3)
    "vh3-la": ["Vientiane H3", "Vientiane Hash", "Vientiane Hash House Harriers", "VH3 Laos", "Vientiane Monday Hash"],
    "vbh3-la": ["VBH3", "Vientiane Bush Hash", "Vientiane Bush H3", "Saturday Bush Hash Vientiane", "VBH3 Laos"],
    "vbikeh3-la": ["Vientiane Bicycle Hash", "VH3 Bike Hash", "VTE Bike Hash", "Vientiane Monthly Bicycle Hash"],
    // Vietnam — bare "SH3" OMITTED (global collision: summit / sh3-wa / salemh3).
    // The "Ho Chi Minh …" forms are the kennel's original 1990 name.
    "saigon-h3": ["Saigon", "Saigon H3", "Saigon Hash House Harriers", "Ho Chi Minh City H3", "Ho Chi Minh Hash House Harriers"],
    // Bare "HH3"/"HHH" omitted (collision-prone). "Hanoi Hash House Harriers" aliases the city's
    // hashing name generally — reassign/disambiguate if the original hanoihash.com kennel is onboarded later.
    "hanoi-h3": ["Hanoi", "Hanoi H3", "Traditional Hanoi H3", "Traditional Hanoi Hash House Harriers", "Hanoi Hash House Harriers"],
    // Nevada + Utah
    "lv-h3": ["Las Vegas H3", "Las Vegas Hash", "LVHHH", "Las Vegas HHH", "LV H3"],
    "ass-h3": ["ASS H3", "ASSH3", "Atomic Shit Show", "Atomic Shit Show H3", "Atomic Shit Show HHH"],
    "reno-h3": ["Reno H3", "RenoH3", "Reno Hash", "Reno HHH"],
    "wasatch-h3": ["Wasatch H3", "WasatchH3", "Wasatch Hash", "Wasatch HHH", "SLC H3"],
    "lds-h3": ["LDS H3", "LDSH3", "Lotsa Damn Shiggy", "Lotsa Damn Shiggy H3"],
    "slosh-h3": ["SLOSH", "SLOSH H3", "Salt Lake Old School", "Salt Lake Old School H3"],
    "slut-h3": ["SL,UT Discovery", "SLUT Discovery", "SL UT Discovery", "SLUT H3", "SL,UT H3"],
    // New Zealand (Phase 1)
    "christchurch-h3": ["CHH3", "Christchurch H3", "Christchurch Hash", "ChCh Hash", "ChCh H3"],
    "garden-city-h3": ["GCH3", "Garden City Hash", "Garden City H3", "Garden City HHH"],
    "hibiscus-h3": ["Hibiscus H3", "Hibiscus HHH", "Hibiscus Coast Hash", "Hibiscus Coast H3"],
    "tokoroa-h3": ["Tokoroa H3", "Tokoroa HHH", "Tokoroa Hash"],
    "t3h3-nz": ["T3H3", "Thirsty Thursday Taniwha", "Wellington Thursday Hash", "Wellington Taniwha H3"],
    "auckland-hussies": ["Auckland Hussies", "Auckland Hash Hussies", "AK Hash Harriets", "Auckland Hussies HHH"],
    // Bare "AH3" omitted (shared by ah3/ah3-hi/ah3-nl) and "AHHH" omitted
    // (already ah4 Atlanta at line 206) — both would make the global findFirst
    // alias fallback order-dependent. Events resolve via source kennelCodes, not
    // fuzzy alias, so the omissions are safe.
    "ah3-nz": ["Auckland H3", "Auckland Hash", "Auckland HHH", "AH3 NZ"],
    // New Zealand — sporty.co.nz subsites
    "capital-h3-nz": ["Capital H3", "Capital HHH", "Capital Hash", "Wellington Capital H3", "Capital Wellington H3"],
    "mooloo-h3": ["Mooloo H3", "Mooloo HHH", "Mooloo Hash", "Hamilton Mooloo H3", "Waikato Mooloo H3"],
    "geriatrix-h3": ["Geriatrix H3", "Geriatrix HHH", "Port Nicholson Geriatrix", "Port Nicholson H3", "Geriatrix Hash"],
    // Kenya — first Africa kennel
    "onh3": ["Original Nairobi", "Original Nairobi H3", "Original Nairobi HHH", "Original Nairobi Hash House Harriers", "ONH3", "Nairobi Original Hash"],
    // Indonesia — first Indonesia kennel
    "bali-hash-2": ["Bali Hash 2", "Bali Hash House Harriers 2", "BH2", "Bali Hash 2 Next Run Map"],
    // Second Indonesia kennel — Bandung (BHHH2). "BHHH2" (with the 2) is free;
    // omit "BH2" (→ bali-hash-2) and bare "BHHH" (→ bh4, Big Hump H3).
    "bandung-h3": ["BHHH2", "Bandung Hash House Harriers 2", "Bandung Hash 2", "Bandung H2"],
    // Paraguay — first South American kennel (omit "ASS H3": collides with ass-h3 Atomic Shit Show)
    "asu-h3": ["Asunción H3", "Asuncion H3", "ASU H3", "ASUH3", "Asuncion Hash", "Asunción Hash House Harriers"],
    // Brazil — first Brazil kennel ("BH3" omitted: globally taken by Boston/Buffalo/Bristol/Boulder)
    "brasilia-h3": ["Brasilia H3", "Brasília H3", "Brasilia Hash", "Brasilia HHH"],
    "bnh3": ["Brazil Nuts H3", "BNH3", "Brazil Nuts Hash", "Brazil Nuts Hash House Harriers"],
    "rioh3": ["Rio H3", "RIOH3", "RioHHH", "Rio Hash", "Rio Hash House Harriers"],
    // Spain — first Spain kennel ("MH3" alone collides with Memphis/Munich/Montreal)
    "mijash3": ["Mijas", "Mijas HHH", "MijasH3", "MH3 Spain", "Burro Hash", "Mijas Hash House Harriers"],
    // Madrid — 2nd Spain kennel (bare "MH3" omitted: collides with Memphis/Munich/Montreal/Miami/Minneapolis)
    "madrid-h3": ["Madrid H3", "Madrid Hash", "Madrid HHH", "Madrid Hash House Harriers"],
    // France — bare "PH3" omitted (collides with ph3-my/pattaya-h3); bare "SCH3" is sch3-ca (Surf City) only
    "paris-h3": ["Paris H3", "Paris Hash", "Paris Hash House Harriers"],
    "toulouse-h3": ["Toulouse H3", "Toulouse Hash House Harriers", "TH3-FR"],
    // Lyon — bare "LH3" OMITTED (maps to London H3 + Lakeland H3, a 3-way collision)
    "lh3-fr": ["Lyon H3", "Lyon Hash House Harriers", "Lyon, France"],
    // Heraultics (Montpellier / Hérault) — accented "Héraultics" kept as an alias
    "heraultics": ["Heraultics H3", "Héraultics H3", "Heraultics", "Heraultics Hash House Harriers"],
    "sans-clue-h3": ["Sans Clue H3", "Sans Clue Hash", "Sans Clue Hash House Harriers", "SCHHH"],
    // ===== MEXICO ===== (first Mexico kennel; "MCH3"/"CDMX H3" self-styled in the kennel's own copy)
    "mch3": ["MCH3", "CDMX H3", "Mexico City Hash", "Hash House Harriers Mexico City"],

    // ===== HUNGARY ===== (first Hungary kennel; bare "BH3"/"BHHH" omitted — globally taken)
    "budapest-h3": ["Budapest H3", "Budapest Hash", "Budapest HHH", "BPH3", "Budapest, Hungary"],
    // ===== ROMANIA ===== (bare "BH3"/"BFMH3" OMITTED — Boulder/Buffalo/Berlin, Bangkok Full Moon)
    "bh3-ro": ["Bucharest H3", "Bucharest Hash", "Bucharest Hash House Harriers", "BH3-RO"],
    "bfmh3-ro": ["Bucharest Full Moon H3", "Bucharest Full Moon Hash", "Bucharest Full Moon Hash House Harriers", "BFMH3-RO"],

    // ===== POLAND ===== (first Poland kennel; bare "WH3" omitted — global collision risk)
    "warsaw-h3": ["Warsaw HHH", "Warsaw Hash", "Warsaw Hash House Harriers", "WH3 Warsaw"],
    // Poland's 2nd kennel. Bare "PH3" OMITTED — taken by Petaling (ph3-my) / Pattaya / Pinelake (ph3-atl).
    "ph3-pl": ["Poznan H3", "Poznań H3", "Poznan Hash", "Poznan Hash House Harriers", "PZNH3", "POZH3"],

    // ===== SRI LANKA ===== (first Sri Lanka kennel; bare "Harriettes" omitted —
    // taken by harriettes-nyc; "Colombo Hash"/"Colombo H3" belong to the men's sibling)
    "colombo-harriettes": ["Colombo Harriettes", "Colombo Hash House Harriettes", "CHHH"],

    // ===== INDIA ===== (first India kennel; bare "BH3"/"BHHH" omitted — globally
    // taken: boh3/bh3=Buffalo/bristolh3/bh3-co all alias them)
    "bombay-h3": [
      "Bombay Hash House Harriers",
      "Mumbai Hash House Harriers",
      "Mumbai H3",
      "Bombay Hash",
      "Mumbai Hash",
    ],

    // ===== UNITED ARAB EMIRATES ===== (first UAE kennel; bare "DH3" omitted —
    // global collision: dh3=Dublin, dh3-tx=Dallas, dh3-co=Denver, dh4=Dayton)
    "dh3-ae": ["Desert Hash", "Desert H3", "Desert Hash House Harriers", "DH3 Dubai"],
    // Creek H3 (second UAE kennel; bare "CH3" omitted — global collision:
    // ch3=Chicago, ch3-dk=Copenhagen, ch3-nc=Charlotte, ch3-sc=Charleston, ch3-cm=Chiang Mai)
    "ch3-ae": ["Creek Hash", "Creek H3", "Creek Hash House Harriers", "Creek HHH", "CH3 Dubai"],
    // Moonshine H3 Dubai (third UAE kennel; bare "MH3" omitted — global collision:
    // mh3-de=Munich, mh3-ca=Montreal, mh3-mn=Minneapolis, mia-h3=Miami, Madrid/Memphis/Morgantown/Manila)
    "mh3-dxb": ["MH3D", "Moonshine H3", "Moonshine Hash Dubai", "Moonshine HHH Dubai"],
    // ===== OMAN ===== ("Muscat Hash"/"Muscat H3" OMITTED — MusH3 disclaims the other Muscat hashes)
    "mush3": ["MusH3", "Muscateers", "Muscateers H3", "Muscateers Hash", "Muscateers Hash House Harriers"],
    // ===== SAUDI ARABIA ===== (first Saudi kennel)
    "riyadh-h3": ["Riyadh H3", "R3H4", "Riyadh Hash House Harriers", "Riyadh Hash"],
    // ===== BARBADOS ===== (first Caribbean kennel; bare "BH3" omitted —
    // global collision: bh3=Boulder/Buffalo)
    "barbados-h3": ["Barbados H3", "Barbados Hash House Harriers", "Barbados Hash"],
    // ===== JAMAICA ===== (first Jamaica kennel)
    "jah3": ["JAH3", "Jamaica H3", "Jamaica Hash", "Jamaica Hash House Harriers", "Kingston Hash"],
    // ===== GRENADA ===== (bare "GH3" OMITTED — Glasgow H3)
    "gh3-gd": ["Grenada H3", "Grenada Hash", "Grenada HHH", "Grenada Hash House Harriers"],
    "beerh3": ["BEER H3", "BEERH3", "Belgrade EER H3", "Belgrade Eastern European Revival H3", "Belgrade Hash", "Beograd Hash"],
    // ===== CROATIA ===== ("Zagreb H3" is Half-Mind #980's listing name)
    "zh4": ["Zagreb H4", "ZH4", "ZGH4", "Zagreb H3", "Zagreb Hash", "Zagreb Hash House Harriers", "Zagreb Hash House Harriers and Harriettes"],
    // ===== HC BATCH-11 =====
    // bare "PH3"/"PHHH" OMITTED — taken by ph3-my/pattaya-h3 and princeton-h3/ph3-my/phuket-tinmen respectively.
    "ph3-cz": ["Prague H3", "Prague Hash", "Prague HHH", "Praha H3", "PH3-CZ", "Prague Hash House Harriers"],
    "eels-h3": ["EELS", "EELS H3", "East End of London Something H3", "East End of London Something Hash House Harriers", "EELS Hash"],
    "sh2b": ["SH2B", "Seattle Hash House Bikers", "Hash Bikers WA", "Seattle Bike Hash"],
    // ===== CYPRUS ===== (bare "LH3" OMITTED — London H3)
    "lh3-cy": ["Larnaca H3", "Larnaca HHH", "Larnaca Hash House Harriers", "LH3-CY"],
    // bare "DH3" OMITTED — Dublin / Dallas / Denver / Desert
    "dh3-cy": ["Dhekelia H3", "Dhekelia HHH", "Dhekelia Hash House Harriers", "Dhekelia Hash", "DH3-CY"],
    // bare "NH4" OMITTED — North Hants H4
    "nh4-cy": ["Nicosia H4", "Nicosia HHH", "Nicosia Hash House Harriers", "Nicosia Horrible Hash House Harriers", "NH4-CY"],
    // bare "SHHH"/"SHH3" OMITTED — taken by sech3/sgharriets; bare "H4" OMITTED — taken by Hangover H3.
    "sierra-h4": ["Sierra Hash", "Sierra HHH", "Sierra Hash House Harriers", "Sierra Hash House Harriers and Harriettes", "Sierra H4 Freetown"],
    // ===== HC BATCH (Nov 2026) =====
    "yh3": ["Yorkshire H3", "Yorkshire HHH", "Yorkshire Hash House Harriers", "Yorkshire"],
    // No bare "OH3": it already belongs to Oregon and Oslo.
    "okinawa-h3": ["Okinawa H3", "Okinawa HHH", "Okinawa Hash", "Okinawa Hash House Harriers"],
    "oph3": ["Okinawa Poofters", "Okinawa Poofters H3", "Okinawa Poofters Hash House Harriers"],
    // bare "BDH3" OMITTED — resolves to Big Dogs H3 (bdh3).
    "bdh3-uk": ["Black Death", "BD H3", "BDH3-UK", "Black Death Hash House Harriers"],
    "da2b": ["Devon A2B", "Devon A to B", "Devon A 2 B"],
    "bbch3": ["Brum and Black Country H3", "Brum & Black Country H3", "Brum and Black Country Hash House Harriers"],
    "cernh3": ["CERN Hash", "CERN Hash House Harriers"],
    // bare "PH3" OMITTED — taken by several kennels (Petaling, Plympton, Pattaya, …).
    "ph3-sr": ["PH3-SR", "Paramaribo HHH", "Paramaribo Hash", "Paramaribo Hash House Harriers"],
    // bare "AH3" OMITTED — taken by Aloha / Amsterdam / Adelaide / Auckland.
    "abujah3": ["Abuja Hash", "Abuja HHH", "Abuja Hash House Harriers"],
    "blhhh": ["BLHHH", "Big Lik HHH", "Big Lik Hash House Harriers", "Incirlik Hash", "The Big Lik Hash House Harriers"],
    "hannover-h3": ["Hannover", "Hannover Hash House Harriers", "HANH3"],
    "mobh3": ["MOBH3", "Moon Over Barbados"],
    "bbh3": ["BBH3", "Barbados Bike", "Barbados Bike Hash"],
    "sunh3": ["Shenanagains Under Nightfall", "Shenanagains"],
    // ===== CONFIG BATCH C =====
    "sh4": ["South Hams Hash House Harriers", "South Hams H4", "South Hams H3", "South Hams Hash", "SH4 Hash"],
    // bare "DLH3" OMITTED — resolves to Duneland H3 (dlh3, South Shore, IN).
    "dlh3-gb": ["Devon Lunatics", "Devon Lunatics HHH", "DLH3-GB"],
    // bare "IH3" OMITTED — resolves to Ithaca H3 (live).
    "isca-h3": ["Isca H3", "Isca HHH", "Isca Hash", "Isca Hash House Harriers"],
    "tvh3": ["Teign Valley Hash House Harriers", "TVH3", "Teign Valley Hash"],
    // bare "EH3" OMITTED — Eugene / Enfield / Edmonton collide.
    "coeh3": ["City of Exeter H3", "City of Exeter Hash House Harriers", "CoEH3", "Exeter H3"],
    // bare "MH3" OMITTED — global collision (Munich/Montreal/Minneapolis/Memphis/Manila/Dubai).
    "mickleover-h3": ["Mickleover Hash House Harriers", "Mickleover HHH", "Mickleover"],
    "quorn-h3": ["QH3", "Quorn Hash", "Quorn Hash House Harriers", "Quorn HHH"],
    // bare "H5" / "H5 Hash" OMITTED — h5-hash (Harrisburg) and h5-hi (Honolulu) collide.
    "h5-gb": ["Hare & Hounds H3", "Hare and Hounds Hash House Harriers", "Bedfordshire Hash", "H5 Hare & Hounds", "H5 Hare and Hounds"],
    // ===== CLUSTER 1 =====
    // bare "HH3" OMITTED — collision-prone (Hanoi precedent).
    "herts-h3": ["Hertfordshire", "Herts H3", "Herts Hash", "Herts Hash House Harriers", "North Herts H3"],
    "warwick-h3": ["Warwick Hash House Harriers", "Warwick HHH", "WHHH", "Warwick Hash"],
    "mkh3": ["Milton Keynes H3", "MK Hash House Harriers", "Milton Keynes Hash House Harriers", "MKHHH"],
    "cambridge-h3": ["Cambridge Hash House Harriers", "Cambridge Hash", "Cambridge HHH"],
    "essex-h3": ["Essex Hash House Harriers", "Essex HHH", "Essex Hash"],
    "donnington-h3": ["Donnington Hash", "Donnington HHH", "DH3 Telford", "Donnington Hash House Harriers"],
    // bare "BH3" OMITTED — Buffalo H3 owns it globally.
    "bicester-h3": ["Bicester Hash", "Bicester HHH", "BH3 Bicester"],
    "hwh3": ["HWH3", "High Wycombe Hash", "High Wycombe HHH", "Wycombe Hash"],
    "worthy-h3": ["Worthy H3", "Worthy Winchester", "Worthy Winchester HHH", "Worthy Winchester Hash", "Very Worthy Winchester", "Winchester H3", "Winchester Hash"],
    // "Harrirers" (sic) is Hash Rego's own spelling of the host name; keep it.
    "oxford-h3": ["Oxford Hash", "Oxford HHH", "OxfordH3", "Oxford Hash House Harriers", "Oxford Hash House Harrirers"],
    "newch3": ["NEW Cotswold H3", "N.E.W. Cotswold HHH", "NEWCH3", "Cotswold H3", "Cotswold Hash", "New Cotswold Hash House Harriers"],
    // bare "MH3"/"MVH3" OMITTED — taken (Munich/Montreal/…; Mount Vernon).
    "malvern-h3": ["Malvern Hash House Harriers", "Malvern H3", "Malvern HHH"],
    // bare "C2H3" OMITTED — Corpus Christi H3 owns it.
    "c2h3-gb": ["Cheltenham & Cotswold Hash House Harriers", "Cheltenham & Cotswold Hash", "Cheltenham Hash", "C2H3-GB"],
    // bare "CH3" OMITTED — Chicago H3 owns it.
    "ch3-gb": ["Chichester H3", "Chichester Hash House Harriers", "CHIHHH"],
  };

