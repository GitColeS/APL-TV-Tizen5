/* ============================================================
   universes.js (2.4): the movies AND series of one universe, in the
   order of their story (Breaking Bad with Better Call Saul's seasons
   where they happen, the MCU in its own chronology, Star Wars, Middle-
   earth…) or in the order they came out. Our own lists, inside the
   app (no server): TMDB ids, kind, release date. Only what your
   playlists have shows: found by the provider's TMDB id, then by the
   English name and year, then (a universe's page) by its name in your
   language. Home has a Universes row, Movies and Series a Universes
   chip; a universe's page plays them in order (Watch in Order).
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, T = TV.t, D = TV.data, el = TV.el, esc = TV.esc;

    /* Each title: [kind (m: movie, s: series), TMDB id, release date, English name, year, part]. The list's order is the
       story's; the release order is the dates'. part: a series seen in pieces ([season, episode, season, episode], 0:
       the whole season), its first air year as year. An id 0: found by its name only (a title TMDB had not settled). */
    var LIST = [
        { id: "breakingbad", name: "Breaking Bad", items: [
            ["s", 60059, "2015-02-08", "Better Call Saul", 2015, [1, 1, 6, 9]],
            ["s", 1396, "2008-01-20", "Breaking Bad", 2008],
            ["m", 559969, "2019-10-11", "El Camino: A Breaking Bad Movie", 2019],
            ["s", 60059, "2022-08-01", "Better Call Saul", 2015, [6, 10, 6, 13]]] },
        { id: "mcu", name: "Marvel Cinematic Universe", items: [
            ["m", 1771, "2011-07-22", "Captain America: The First Avenger", 2011],
            ["s", 61550, "2015-01-06", "Marvel's Agent Carter", 2015],
            ["m", 299537, "2019-03-06", "Captain Marvel", 2019],
            ["m", 1726, "2008-04-30", "Iron Man", 2008],
            ["m", 10138, "2010-04-28", "Iron Man 2", 2010],
            ["m", 1724, "2008-06-12", "The Incredible Hulk", 2008],
            ["m", 10195, "2011-04-21", "Thor", 2011],
            ["m", 24428, "2012-04-25", "The Avengers", 2012],
            ["m", 76338, "2013-10-30", "Thor: The Dark World", 2013],
            ["m", 68721, "2013-04-18", "Iron Man 3", 2013],
            ["m", 100402, "2014-03-20", "Captain America: The Winter Soldier", 2014],
            ["m", 118340, "2014-07-30", "Guardians of the Galaxy", 2014],
            ["m", 283995, "2017-04-19", "Guardians of the Galaxy Vol. 2", 2017],
            ["m", 99861, "2015-04-22", "Avengers: Age of Ultron", 2015],
            ["m", 102899, "2015-07-14", "Ant-Man", 2015],
            ["m", 271110, "2016-04-27", "Captain America: Civil War", 2016],
            ["m", 497698, "2021-07-07", "Black Widow", 2021],
            ["m", 284054, "2018-02-13", "Black Panther", 2018],
            ["m", 315635, "2017-07-05", "Spider-Man: Homecoming", 2017],
            ["m", 284052, "2016-10-25", "Doctor Strange", 2016],
            ["m", 284053, "2017-10-25", "Thor: Ragnarok", 2017],
            ["m", 363088, "2018-07-04", "Ant-Man and the Wasp", 2018],
            ["m", 299536, "2018-04-25", "Avengers: Infinity War", 2018],
            ["m", 299534, "2019-04-24", "Avengers: Endgame", 2019],
            ["s", 84958, "2021-06-09", "Loki", 2021],
            ["s", 91363, "2021-08-11", "What If...?", 2021],
            ["s", 85271, "2021-01-15", "WandaVision", 2021],
            ["m", 566525, "2021-09-01", "Shang-Chi and the Legend of the Ten Rings", 2021],
            ["s", 88396, "2021-03-19", "The Falcon and the Winter Soldier", 2021],
            ["m", 429617, "2019-06-28", "Spider-Man: Far From Home", 2019],
            ["m", 524434, "2021-11-03", "Eternals", 2021],
            ["m", 634649, "2021-12-15", "Spider-Man: No Way Home", 2021],
            ["m", 453395, "2022-05-04", "Doctor Strange in the Multiverse of Madness", 2022],
            ["s", 88329, "2021-11-24", "Hawkeye", 2021],
            ["s", 92749, "2022-03-30", "Moon Knight", 2022],
            ["m", 505642, "2022-11-09", "Black Panther: Wakanda Forever", 2022],
            ["s", 122226, "2024-01-09", "Echo", 2024],
            ["s", 92783, "2022-08-18", "She-Hulk: Attorney at Law", 2022],
            ["s", 92782, "2022-06-08", "Ms. Marvel", 2022],
            ["m", 616037, "2022-07-06", "Thor: Love and Thunder", 2022],
            ["m", 894205, "2022-10-07", "Werewolf by Night", 2022],
            ["m", 774752, "2022-11-25", "The Guardians of the Galaxy Holiday Special", 2022],
            ["m", 640146, "2023-02-15", "Ant-Man and the Wasp: Quantumania", 2023],
            ["m", 447365, "2023-05-03", "Guardians of the Galaxy Vol. 3", 2023],
            ["s", 114472, "2023-06-21", "Secret Invasion", 2023],
            ["m", 609681, "2023-11-08", "The Marvels", 2023],
            ["m", 533535, "2024-07-24", "Deadpool & Wolverine", 2024],
            ["s", 138501, "2024-09-18", "Agatha All Along", 2024],
            ["m", 822119, "2025-02-12", "Captain America: Brave New World", 2025],
            ["s", 202555, "2025-03-04", "Daredevil: Born Again", 2025],
            ["m", 986056, "2025-04-30", "Thunderbolts*", 2025],
            ["s", 114471, "2025-06-24", "Ironheart", 2025],
            ["m", 969681, "2026-07-31", "Spider-Man: Brand New Day", 2026],
            ["m", 617126, "2025-07-23", "The Fantastic Four: First Steps", 2025]] },
        { id: "starwars", name: "Star Wars", items: [
            ["s", 114479, "2024-06-04", "The Acolyte", 2024],
            ["m", 1893, "1999-05-19", "Star Wars: Episode I - The Phantom Menace", 1999],
            ["m", 1894, "2002-05-15", "Star Wars: Episode II - Attack of the Clones", 2002],
            ["m", 12180, "2008-08-05", "Star Wars: The Clone Wars", 2008],
            ["s", 4194, "2008-10-03", "Star Wars: The Clone Wars", 2008],
            ["m", 1895, "2005-05-17", "Star Wars: Episode III - Revenge of the Sith", 2005],
            ["s", 105971, "2021-05-04", "Star Wars: The Bad Batch", 2021],
            ["m", 348350, "2018-05-15", "Solo: A Star Wars Story", 2018],
            ["s", 92830, "2022-05-26", "Obi-Wan Kenobi", 2022],
            ["s", 83867, "2022-09-21", "Andor", 2022],
            ["s", 60554, "2014-10-03", "Star Wars Rebels", 2014],
            ["m", 330459, "2016-12-14", "Rogue One: A Star Wars Story", 2016],
            ["m", 11, "1977-05-25", "Star Wars", 1977],
            ["m", 1891, "1980-05-20", "The Empire Strikes Back", 1980],
            ["m", 1892, "1983-05-25", "Return of the Jedi", 1983],
            ["s", 82856, "2019-11-12", "The Mandalorian", 2019],
            ["s", 115036, "2021-12-29", "The Book of Boba Fett", 2021],
            ["s", 114461, "2023-08-22", "Ahsoka", 2023],
            ["s", 202879, "2024-12-02", "Star Wars: Skeleton Crew", 2024],
            ["s", 79093, "2018-10-07", "Star Wars Resistance", 2018],
            ["m", 140607, "2015-12-15", "Star Wars: The Force Awakens", 2015],
            ["m", 181808, "2017-12-13", "Star Wars: The Last Jedi", 2017],
            ["m", 181812, "2019-12-18", "Star Wars: The Rise of Skywalker", 2019]] },
        { id: "wizarding", name: "Wizarding World", items: [
            ["m", 259316, "2016-11-16", "Fantastic Beasts and Where to Find Them", 2016],
            ["m", 338952, "2018-11-14", "Fantastic Beasts: The Crimes of Grindelwald", 2018],
            ["m", 338953, "2022-04-06", "Fantastic Beasts: The Secrets of Dumbledore", 2022],
            ["m", 671, "2001-11-16", "Harry Potter and the Philosopher's Stone", 2001],
            ["m", 672, "2002-11-13", "Harry Potter and the Chamber of Secrets", 2002],
            ["m", 673, "2004-05-31", "Harry Potter and the Prisoner of Azkaban", 2004],
            ["m", 674, "2005-11-16", "Harry Potter and the Goblet of Fire", 2005],
            ["m", 675, "2007-06-28", "Harry Potter and the Order of the Phoenix", 2007],
            ["m", 767, "2009-07-07", "Harry Potter and the Half-Blood Prince", 2009],
            ["m", 12444, "2010-11-17", "Harry Potter and the Deathly Hallows: Part 1", 2010],
            ["m", 12445, "2011-07-12", "Harry Potter and the Deathly Hallows: Part 2", 2011]] },
        { id: "middleearth", name: "Middle-earth", items: [
            ["s", 84773, "2022-09-01", "The Lord of the Rings: The Rings of Power", 2022],
            ["m", 839033, "2024-12-05", "The Lord of the Rings: The War of the Rohirrim", 2024],
            ["m", 49051, "2012-12-12", "The Hobbit: An Unexpected Journey", 2012],
            ["m", 57158, "2013-12-11", "The Hobbit: The Desolation of Smaug", 2013],
            ["m", 122917, "2014-12-10", "The Hobbit: The Battle of the Five Armies", 2014],
            ["m", 120, "2001-12-18", "The Lord of the Rings: The Fellowship of the Ring", 2001],
            ["m", 121, "2002-12-18", "The Lord of the Rings: The Two Towers", 2002],
            ["m", 122, "2003-12-17", "The Lord of the Rings: The Return of the King", 2003]] },
        { id: "westeros", name: "Game of Thrones", items: [
            ["s", 94997, "2022-08-21", "House of the Dragon", 2022],
            ["s", 224372, "2026-01-18", "A Knight of the Seven Kingdoms", 2026],
            ["s", 1399, "2011-04-17", "Game of Thrones", 2011]] },
        { id: "walkingdead", name: "The Walking Dead", items: [
            ["s", 62286, "2015-08-23", "Fear the Walking Dead", 2015],
            ["s", 1402, "2010-10-31", "The Walking Dead", 2010],
            ["s", 94305, "2020-10-04", "The Walking Dead: World Beyond", 2020],
            ["s", 194583, "2023-06-18", "The Walking Dead: Dead City", 2023],
            ["s", 211684, "2023-09-10", "The Walking Dead: Daryl Dixon", 2023],
            ["s", 206586, "2024-02-25", "The Walking Dead: The Ones Who Live", 2024]] },
        { id: "fast", name: "Fast & Furious", items: [
            ["m", 9799, "2001-06-18", "The Fast and the Furious", 2001],
            ["m", 584, "2003-06-05", "2 Fast 2 Furious", 2003],
            ["m", 13804, "2009-04-02", "Fast & Furious", 2009],
            ["m", 51497, "2011-04-20", "Fast Five", 2011],
            ["m", 82992, "2013-05-21", "Fast & Furious 6", 2013],
            ["m", 9615, "2006-06-03", "The Fast and the Furious: Tokyo Drift", 2006],
            ["m", 168259, "2015-04-01", "Furious 7", 2015],
            ["m", 337339, "2017-04-12", "The Fate of the Furious", 2017],
            ["m", 384018, "2019-08-01", "Fast & Furious Presents: Hobbs & Shaw", 2019],
            ["m", 385128, "2021-05-19", "F9", 2021],
            ["m", 385687, "2023-05-17", "Fast X", 2023]] },
        { id: "conjuring", name: "The Conjuring Universe", items: [
            ["m", 439079, "2018-09-05", "The Nun", 2018],
            ["m", 396422, "2017-08-03", "Annabelle: Creation", 2017],
            ["m", 968051, "2023-09-06", "The Nun II", 2023],
            ["m", 250546, "2014-10-02", "Annabelle", 2014],
            ["m", 138843, "2013-07-18", "The Conjuring", 2013],
            ["m", 521029, "2019-06-26", "Annabelle Comes Home", 2019],
            ["m", 480414, "2019-04-17", "The Curse of La Llorona", 2019],
            ["m", 259693, "2016-06-08", "The Conjuring 2", 2016],
            ["m", 423108, "2021-05-25", "The Conjuring: The Devil Made Me Do It", 2021],
            ["m", 1038392, "2025-09-03", "The Conjuring: Last Rites", 2025]] },
        { id: "monsterverse", name: "MonsterVerse", items: [
            ["m", 293167, "2017-03-08", "Kong: Skull Island", 2017],
            ["s", 202411, "2023-11-16", "Monarch: Legacy of Monsters", 2023],
            ["m", 124905, "2014-05-14", "Godzilla", 2014],
            ["m", 373571, "2019-05-29", "Godzilla: King of the Monsters", 2019],
            ["m", 399566, "2021-03-24", "Godzilla vs. Kong", 2021],
            ["m", 823464, "2024-03-27", "Godzilla x Kong: The New Empire", 2024]] },
        { id: "xmen", name: "X-Men", items: [
            ["m", 49538, "2011-05-24", "X-Men: First Class", 2011],
            ["m", 127585, "2014-05-15", "X-Men: Days of Future Past", 2014],
            ["m", 2080, "2009-04-28", "X-Men Origins: Wolverine", 2009],
            ["m", 246655, "2016-05-18", "X-Men: Apocalypse", 2016],
            ["m", 320288, "2019-06-05", "Dark Phoenix", 2019],
            ["m", 36657, "2000-07-13", "X-Men", 2000],
            ["m", 36658, "2003-04-27", "X2", 2003],
            ["m", 36668, "2006-05-24", "X-Men: The Last Stand", 2006],
            ["m", 76170, "2013-07-23", "The Wolverine", 2013],
            ["m", 293660, "2016-02-09", "Deadpool", 2016],
            ["m", 383498, "2018-05-15", "Deadpool 2", 2018],
            ["m", 340102, "2020-08-26", "The New Mutants", 2020],
            ["m", 263115, "2017-02-28", "Logan", 2017]] },
        { id: "dceu", name: "DC Extended Universe", items: [
            ["m", 297762, "2017-05-30", "Wonder Woman", 2017],
            ["m", 464052, "2020-12-16", "Wonder Woman 1984", 2020],
            ["m", 49521, "2013-06-12", "Man of Steel", 2013],
            ["m", 209112, "2016-03-23", "Batman v Superman: Dawn of Justice", 2016],
            ["m", 297761, "2016-08-03", "Suicide Squad", 2016],
            ["m", 141052, "2017-11-15", "Justice League", 2017],
            ["m", 791373, "2021-03-18", "Zack Snyder's Justice League", 2021],
            ["m", 297802, "2018-12-07", "Aquaman", 2018],
            ["m", 287947, "2019-03-29", "Shazam!", 2019],
            ["m", 495764, "2020-02-05", "Birds of Prey", 2020],
            ["m", 436969, "2021-07-28", "The Suicide Squad", 2021],
            ["s", 110492, "2022-01-13", "Peacemaker", 2022],
            ["m", 594767, "2023-03-15", "Shazam! Fury of the Gods", 2023],
            ["m", 298618, "2023-06-13", "The Flash", 2023],
            ["m", 565770, "2023-08-15", "Blue Beetle", 2023],
            ["m", 572802, "2023-12-20", "Aquaman and the Lost Kingdom", 2023]] },
        { id: "startrek", name: "Star Trek", items: [
            ["s", 314, "2001-09-26", "Star Trek: Enterprise", 2001],
            ["s", 67198, "2017-09-24", "Star Trek: Discovery", 2017],
            ["s", 103516, "2022-05-05", "Star Trek: Strange New Worlds", 2022],
            ["s", 253, "1966-09-08", "Star Trek", 1966],
            ["m", 152, "1979-12-07", "Star Trek: The Motion Picture", 1979],
            ["m", 154, "1982-06-04", "Star Trek II: The Wrath of Khan", 1982],
            ["m", 157, "1984-06-01", "Star Trek III: The Search for Spock", 1984],
            ["m", 168, "1986-11-26", "Star Trek IV: The Voyage Home", 1986],
            ["m", 172, "1989-06-09", "Star Trek V: The Final Frontier", 1989],
            ["m", 174, "1991-12-06", "Star Trek VI: The Undiscovered Country", 1991],
            ["s", 655, "1987-09-28", "Star Trek: The Next Generation", 1987],
            ["s", 580, "1993-01-03", "Star Trek: Deep Space Nine", 1993],
            ["m", 193, "1994-11-17", "Star Trek: Generations", 1994],
            ["s", 1855, "1995-01-16", "Star Trek: Voyager", 1995],
            ["m", 199, "1996-11-22", "Star Trek: First Contact", 1996],
            ["m", 200, "1998-12-11", "Star Trek: Insurrection", 1998],
            ["m", 201, "2002-12-13", "Star Trek: Nemesis", 2002],
            ["s", 85948, "2020-08-06", "Star Trek: Lower Decks", 2020],
            ["s", 106393, "2021-10-28", "Star Trek: Prodigy", 2021],
            ["s", 85949, "2020-01-23", "Star Trek: Picard", 2020],
            ["m", 13475, "2009-05-06", "Star Trek", 2009],
            ["m", 54138, "2013-05-05", "Star Trek Into Darkness", 2013],
            ["m", 188927, "2016-07-07", "Star Trek Beyond", 2016]] },
        { id: "dexter", name: "Dexter", items: [
            ["s", 219937, "2024-12-13", "Dexter: Original Sin", 2024],
            ["s", 1405, "2006-10-01", "Dexter", 2006],
            ["s", 131927, "2021-11-07", "Dexter: New Blood", 2021],
            ["s", 259909, "2025-07-11", "Dexter: Resurrection", 2025]] },
        { id: "yellowstone", name: "Yellowstone", items: [
            ["s", 118357, "2021-12-19", "1883", 2021],
            ["s", 157744, "2022-12-18", "1923", 2022],
            ["s", 73586, "2018-06-20", "Yellowstone", 2018]] },
        { id: "mission", name: "Mission: Impossible", items: [
            ["m", 954, "1996-05-22", "Mission: Impossible", 1996],
            ["m", 955, "2000-05-24", "Mission: Impossible II", 2000],
            ["m", 956, "2006-05-03", "Mission: Impossible III", 2006],
            ["m", 56292, "2011-12-07", "Mission: Impossible - Ghost Protocol", 2011],
            ["m", 177677, "2015-07-23", "Mission: Impossible - Rogue Nation", 2015],
            ["m", 353081, "2018-07-13", "Mission: Impossible - Fallout", 2018],
            ["m", 575264, "2023-07-08", "Mission: Impossible - Dead Reckoning Part One", 2023],
            ["m", 575265, "2025-05-17", "Mission: Impossible - The Final Reckoning", 2025]] },
        { id: "johnwick", name: "John Wick", items: [
            ["s", 72710, "2023-09-22", "The Continental: From the World of John Wick", 2023],
            ["m", 245891, "2014-10-22", "John Wick", 2014],
            ["m", 324552, "2017-02-08", "John Wick: Chapter 2", 2017],
            ["m", 458156, "2019-05-15", "John Wick: Chapter 3 - Parabellum", 2019],
            ["m", 541671, "2025-06-04", "Ballerina", 2025],
            ["m", 603692, "2023-03-22", "John Wick: Chapter 4", 2023]] },
        { id: "jurassic", name: "Jurassic Park", items: [
            ["m", 329, "1993-06-11", "Jurassic Park", 1993],
            ["m", 330, "1997-05-23", "The Lost World: Jurassic Park", 1997],
            ["m", 331, "2001-07-18", "Jurassic Park III", 2001],
            ["m", 135397, "2015-06-06", "Jurassic World", 2015],
            ["m", 351286, "2018-06-06", "Jurassic World: Fallen Kingdom", 2018],
            ["m", 507086, "2022-06-01", "Jurassic World Dominion", 2022],
            ["m", 1234821, "2025-07-01", "Jurassic World Rebirth", 2025]] },
        { id: "alien", name: "Alien", items: [
            ["m", 70981, "2012-05-30", "Prometheus", 2012],
            ["m", 126889, "2017-05-09", "Alien: Covenant", 2017],
            ["s", 157239, "2025-08-12", "Alien: Earth", 2025],
            ["m", 348, "1979-05-25", "Alien", 1979],
            ["m", 945961, "2024-08-13", "Alien: Romulus", 2024],
            ["m", 679, "1986-07-18", "Aliens", 1986],
            ["m", 8077, "1992-05-22", "Alien 3", 1992],
            ["m", 8078, "1997-11-12", "Alien Resurrection", 1997]] },
        { id: "predator", name: "Predator", items: [
            ["m", 766507, "2022-08-02", "Prey", 2022],
            ["m", 106, "1987-06-12", "Predator", 1987],
            ["m", 169, "1990-11-20", "Predator 2", 1990],
            ["m", 34851, "2010-07-03", "Predators", 2010],
            ["m", 346910, "2018-09-05", "The Predator", 2018],
            ["m", 1242898, "2025-11-05", "Predator: Badlands", 2025]] },
        { id: "rocky", name: "Rocky and Creed", items: [
            ["m", 1366, "1976-11-21", "Rocky", 1976],
            ["m", 1367, "1979-06-15", "Rocky II", 1979],
            ["m", 1371, "1982-05-28", "Rocky III", 1982],
            ["m", 1374, "1985-11-21", "Rocky IV", 1985],
            ["m", 1375, "1990-11-16", "Rocky V", 1990],
            ["m", 1246, "2006-12-20", "Rocky Balboa", 2006],
            ["m", 312221, "2015-11-25", "Creed", 2015],
            ["m", 480530, "2018-11-21", "Creed II", 2018],
            ["m", 677179, "2023-03-01", "Creed III", 2023]] },
        { id: "toystory", name: "Toy Story", items: [
            ["m", 718789, "2022-06-15", "Lightyear", 2022],
            ["m", 862, "1995-11-22", "Toy Story", 1995],
            ["m", 863, "1999-10-30", "Toy Story 2", 1999],
            ["m", 10193, "2010-06-16", "Toy Story 3", 2010],
            ["m", 301528, "2019-06-19", "Toy Story 4", 2019],
            ["m", 1084244, "2026-06-17", "Toy Story 5", 2026]] },
        { id: "cars", name: "Cars", items: [
            ["m", 920, "2006-06-08", "Cars", 2006],
            ["m", 49013, "2011-06-11", "Cars 2", 2011],
            ["m", 260514, "2017-06-15", "Cars 3", 2017]] },
        { id: "incredibles", name: "The Incredibles", items: [
            ["m", 9806, "2004-10-27", "The Incredibles", 2004],
            ["m", 260513, "2018-06-14", "Incredibles 2", 2018]] },
        { id: "nemo", name: "Finding Nemo", items: [
            ["m", 12, "2003-05-30", "Finding Nemo", 2003],
            ["m", 127380, "2016-06-16", "Finding Dory", 2016]] },
        { id: "monsters", name: "Monsters, Inc.", items: [
            ["m", 62211, "2013-06-19", "Monsters University", 2013],
            ["m", 585, "2001-11-01", "Monsters, Inc.", 2001]] },
        { id: "insideout", name: "Inside Out", items: [
            ["m", 150540, "2015-06-09", "Inside Out", 2015],
            ["m", 1022789, "2024-06-11", "Inside Out 2", 2024]] },
        { id: "shrek", name: "Shrek", items: [
            ["m", 417859, "2011-10-28", "Puss in Boots", 2011],
            ["m", 808, "2001-05-18", "Shrek", 2001],
            ["m", 809, "2004-05-19", "Shrek 2", 2004],
            ["m", 810, "2007-05-17", "Shrek the Third", 2007],
            ["m", 10192, "2010-05-16", "Shrek Forever After", 2010],
            ["m", 315162, "2022-12-07", "Puss in Boots: The Last Wish", 2022]] },
        { id: "despicable", name: "Despicable Me", items: [
            ["m", 211672, "2015-06-17", "Minions", 2015],
            ["m", 438148, "2022-06-29", "Minions: The Rise of Gru", 2022],
            ["m", 20352, "2010-07-08", "Despicable Me", 2010],
            ["m", 93456, "2013-06-25", "Despicable Me 2", 2013],
            ["m", 324852, "2017-06-15", "Despicable Me 3", 2017],
            ["m", 519182, "2024-06-20", "Despicable Me 4", 2024]] },
        { id: "kungfupanda", name: "Kung Fu Panda", items: [
            ["m", 9502, "2008-06-04", "Kung Fu Panda", 2008],
            ["m", 49444, "2011-05-25", "Kung Fu Panda 2", 2011],
            ["m", 140300, "2016-01-23", "Kung Fu Panda 3", 2016],
            ["m", 1011985, "2024-03-02", "Kung Fu Panda 4", 2024]] },
        { id: "apes", name: "Planet of the Apes", items: [
            ["m", 61791, "2011-08-03", "Rise of the Planet of the Apes", 2011],
            ["m", 119450, "2014-06-26", "Dawn of the Planet of the Apes", 2014],
            ["m", 281338, "2017-07-11", "War for the Planet of the Apes", 2017],
            ["m", 653346, "2024-05-08", "Kingdom of the Planet of the Apes", 2024]] },
        { id: "matrix", name: "The Matrix", items: [
            ["m", 603, "1999-03-31", "The Matrix", 1999],
            ["m", 604, "2003-05-15", "The Matrix Reloaded", 2003],
            ["m", 605, "2003-11-05", "The Matrix Revolutions", 2003],
            ["m", 624860, "2021-12-16", "The Matrix Resurrections", 2021]] },
        { id: "indiana", name: "Indiana Jones", items: [
            ["m", 87, "1984-05-23", "Indiana Jones and the Temple of Doom", 1984],
            ["m", 85, "1981-06-12", "Raiders of the Lost Ark", 1981],
            ["m", 89, "1989-05-24", "Indiana Jones and the Last Crusade", 1989],
            ["m", 217, "2008-05-21", "Indiana Jones and the Kingdom of the Crystal Skull", 2008],
            ["m", 335977, "2023-06-28", "Indiana Jones and the Dial of Destiny", 2023]] },
        { id: "pirates", name: "Pirates of the Caribbean", items: [
            ["m", 22, "2003-07-09", "Pirates of the Caribbean: The Curse of the Black Pearl", 2003],
            ["m", 58, "2006-07-06", "Pirates of the Caribbean: Dead Man's Chest", 2006],
            ["m", 285, "2007-05-19", "Pirates of the Caribbean: At World's End", 2007],
            ["m", 1865, "2011-05-15", "Pirates of the Caribbean: On Stranger Tides", 2011],
            ["m", 166426, "2017-05-23", "Pirates of the Caribbean: Dead Men Tell No Tales", 2017]] },
        { id: "bttf", name: "Back to the Future", items: [
            ["m", 105, "1985-07-03", "Back to the Future", 1985],
            ["m", 165, "1989-11-22", "Back to the Future Part II", 1989],
            ["m", 196, "1990-05-25", "Back to the Future Part III", 1990]] },
        { id: "hungergames", name: "The Hunger Games", items: [
            ["m", 695721, "2023-11-15", "The Hunger Games: The Ballad of Songbirds & Snakes", 2023],
            ["m", 0, "2026-11-20", "The Hunger Games: Sunrise on the Reaping", 2026],
            ["m", 70160, "2012-03-12", "The Hunger Games", 2012],
            ["m", 101299, "2013-11-15", "The Hunger Games: Catching Fire", 2013],
            ["m", 131631, "2014-11-18", "The Hunger Games: Mockingjay - Part 1", 2014],
            ["m", 131634, "2015-11-18", "The Hunger Games: Mockingjay - Part 2", 2015]] },
        { id: "twilight", name: "The Twilight Saga", items: [
            ["m", 8966, "2008-11-20", "Twilight", 2008],
            ["m", 18239, "2009-11-18", "The Twilight Saga: New Moon", 2009],
            ["m", 24021, "2010-06-23", "The Twilight Saga: Eclipse", 2010],
            ["m", 50619, "2011-11-16", "The Twilight Saga: Breaking Dawn - Part 1", 2011],
            ["m", 50620, "2012-11-13", "The Twilight Saga: Breaking Dawn - Part 2", 2012]] },
        { id: "darkknight", name: "The Dark Knight", items: [
            ["m", 272, "2005-06-10", "Batman Begins", 2005],
            ["m", 155, "2008-07-16", "The Dark Knight", 2008],
            ["m", 49026, "2012-07-16", "The Dark Knight Rises", 2012]] },
        { id: "dune", name: "Dune", items: [
            ["s", 90228, "2024-11-17", "Dune: Prophecy", 2024],
            ["m", 438631, "2021-09-15", "Dune", 2021],
            ["m", 693134, "2024-02-27", "Dune: Part Two", 2024]] },
        { id: "avatar", name: "Avatar", items: [
            ["m", 19995, "2009-12-15", "Avatar", 2009],
            ["m", 76600, "2022-12-14", "Avatar: The Way of Water", 2022],
            ["m", 83533, "2025-12-17", "Avatar: Fire and Ash", 2025]] },
        { id: "madmax", name: "Mad Max", items: [
            ["m", 9659, "1979-04-12", "Mad Max", 1979],
            ["m", 8810, "1981-12-24", "Mad Max 2", 1981],
            ["m", 9355, "1985-06-29", "Mad Max Beyond Thunderdome", 1985],
            ["m", 786892, "2024-05-22", "Furiosa: A Mad Max Saga", 2024],
            ["m", 76341, "2015-05-13", "Mad Max: Fury Road", 2015]] },
        { id: "kingsman", name: "Kingsman", items: [
            ["m", 476669, "2021-12-22", "The King's Man", 2021],
            ["m", 207703, "2014-12-13", "Kingsman: The Secret Service", 2014],
            ["m", 343668, "2017-09-20", "Kingsman: The Golden Circle", 2017]] },
        { id: "transformers", name: "Transformers", items: [
            ["m", 698687, "2024-09-11", "Transformers One", 2024],
            ["m", 424783, "2018-12-15", "Bumblebee", 2018],
            ["m", 667538, "2023-06-06", "Transformers: Rise of the Beasts", 2023],
            ["m", 1858, "2007-06-27", "Transformers", 2007],
            ["m", 8373, "2009-06-19", "Transformers: Revenge of the Fallen", 2009],
            ["m", 38356, "2011-06-28", "Transformers: Dark of the Moon", 2011],
            ["m", 91314, "2014-06-25", "Transformers: Age of Extinction", 2014],
            ["m", 335988, "2017-06-16", "Transformers: The Last Knight", 2017]] },
        { id: "hannibal", name: "Hannibal Lecter", items: [
            ["m", 1248, "2007-02-06", "Hannibal Rising", 2007],
            ["m", 9533, "2002-10-02", "Red Dragon", 2002],
            ["m", 274, "1991-02-14", "The Silence of the Lambs", 1991],
            ["m", 9740, "2001-02-08", "Hannibal", 2001]] },
        { id: "purge", name: "The Purge", items: [
            ["m", 442249, "2018-07-04", "The First Purge", 2018],
            ["m", 158015, "2013-05-31", "The Purge", 2013],
            ["m", 238636, "2014-07-17", "The Purge: Anarchy", 2014],
            ["m", 316727, "2016-06-29", "The Purge: Election Year", 2016],
            ["m", 602223, "2021-06-30", "The Forever Purge", 2021]] },
        { id: "insidious", name: "Insidious", items: [
            ["m", 280092, "2015-06-04", "Insidious: Chapter 3", 2015],
            ["m", 406563, "2018-01-03", "Insidious: The Last Key", 2018],
            ["m", 49018, "2010-09-13", "Insidious", 2010],
            ["m", 91586, "2013-09-12", "Insidious: Chapter 2", 2013],
            ["m", 614479, "2023-07-05", "Insidious: The Red Door", 2023]] }
    ];
    TV.UNIVERSES = LIST;

    /* ---------- finding them in your playlists ---------- */
    var memo = null, memoOf = null, working = null, waiting = [], ORDER_KEY = "universeOrder";
    function kindOf(e) { return e[0] === "s" ? "series" : "movies"; }
    function keyOf(e) { return e[0] + ":" + e[1] + ":" + (e[1] ? "" : e[3]); }
    /* The titles of every universe, in one pass over the catalog (by the provider's TMDB ids), then the ones left by name
       and year (D.findTitles, your playlists' index): { "m:1771:": [versions] } */
    function findAll() {
        var cat = D.catalog();
        if (!cat) return Promise.resolve({});
        if (memo && memoOf === cat) return Promise.resolve(memo);
        if (working && memoOf === cat) return working;
        memoOf = cat;
        var t0 = Date.now(), want = { m: {}, s: {} }, hits = {};
        LIST.forEach(function (u) { u.items.forEach(function (e) { if (e[1]) want[e[0]][e[1]] = 1; }); });
        [["m", cat.movies], ["s", cat.series]].forEach(function (p) {
            var items = p[1] && p[1].items || [], w = want[p[0]];
            for (var i = 0; i < items.length; i++) {
                var x = items[i], id = x.tmdb;
                if (id && w[id]) (hits[p[0] + ":" + id + ":"] = hits[p[0] + ":" + id + ":"] || []).push(x);
            }
        });
        // the ones the provider gave no TMDB id: by their English name and year
        var left = { movies: [], series: [] }, seen = {};
        LIST.forEach(function (u) { u.items.forEach(function (e) {
            var k = keyOf(e);
            if (hits[k] || seen[k]) return;
            seen[k] = 1;
            left[kindOf(e)].push({ id: e[1], t: e[3], o: e[3], y: e[4], _k: k });
        }); });
        // (2.4) each title's ref from findTitles itself: x._ref may already be another list's (js/data.js findTitles)
        var refs = [[], []];
        working = Promise.all([D.findTitles("movies", left.movies, true, refs[0]), D.findTitles("series", left.series, true, refs[1])]).then(function (r) {
            if (memoOf !== cat) return findAll();
            [0, 1].forEach(function (j) { r[j].forEach(function (x, i) { var k = refs[j][i] && refs[j][i]._k; if (k) (hits[k] = hits[k] || []).push(x); }); });
            memo = hits; working = null;
            TV.log("universes: " + Object.keys(hits).length + " titles found in " + (Date.now() - t0) + " ms");
            var w = waiting; waiting = [];
            w.forEach(function (fn) { try { fn(); } catch (e) {} });
            return hits;
        }, function (e) { working = null; TV.log("universes: " + (e && e.message)); return {}; });
        return working;
    }
    // one card for a title: the version Play takes (js/data.js rankVersions), the others in Versions
    function cardOf(list) {
        list = list.filter(function (x) { return !D.isHidden(x); });
        if (!list.length) return null;
        var r = D.rankVersions ? D.rankVersions(list) : list, best = r[0];
        best.versions = r.length > 1 ? r : null;
        return best;
    }
    /* A universe's titles found: [{ e, item, n (place in the story) }] in the story's order, or the release order */
    function titlesOf(u, byRelease) {
        var out = [];
        if (!memo) return out;
        u.items.forEach(function (e, i) {
            var l = memo[keyOf(e)], it = l && cardOf(l);
            if (it) out.push({ e: e, item: it, n: i });
        });
        if (byRelease) out = out.map(function (x, i) { return [x, i]; }).sort(function (a, b) { return a[0].e[2] < b[0].e[2] ? -1 : a[0].e[2] > b[0].e[2] ? 1 : a[1] - b[1]; }).map(function (p) { return p[0]; });
        return out;
    }
    // the universes with at least 2 titles in your playlists (kind: only the ones with a movie, or a series)
    // kept until the catalog or the hidden titles change: Home asks at each redraw (16 ms instead of 8 on 143,000 films)
    var availMemo = {}, availOf = null;
    function available(kind) {
        if (!memo) return [];
        if (availOf !== memo) { availMemo = {}; availOf = memo; }
        var k = kind || "*";
        if (availMemo[k]) return availMemo[k];
        return (availMemo[k] = LIST.map(function (u) { return { u: u, list: titlesOf(u) }; }).filter(function (x) {
            if (x.list.length < 2) return false;
            return !kind || x.list.some(function (t) { return kindOf(t.e) === kind; });
        }).sort(function (a, b) { return b.list.length - a.list.length; }));
    }
    D.onChange(function (w) { if (w === "catalog" || w === "hidden") availMemo = {}; });
    function ready(fn) { if (memo && memoOf === D.catalog()) fn(); else { waiting.push(fn); findAll(); } }

    /* ---------- the card on Home: the first four covers side by side, as a collection's (css/tv2.css .coll__mosaic) ---------- */
    function card(x) {
        var c = el("div", "card card--wide card--coll card--universe"), art = el("div", "card__art"), mosaic = el("div", "coll__mosaic");
        var four = x.list.slice(0, 4);
        four.forEach(function () { mosaic.appendChild(el("i")); });
        art.appendChild(mosaic);
        art.appendChild(el("div", "coll__shade"));
        art.appendChild(el("div", "coll__name", "<b>" + esc(x.u.name) + "</b><span>" + esc(x.list.length === 1 ? T("1 title") : T("{n} titles", { n: x.list.length })) + "</span>"));
        c.appendChild(art);
        c._item = x;
        c._art = function () {
            var tiles = mosaic.children;
            // the provider's cover, else TMDB's (a missing or broken one)
            four.forEach(function (t, i) {
                var it = t.item;
                function show(u) { if (tiles[i]) tiles[i].style.backgroundImage = "url('" + String(u).replace(/'/g, "%27") + "')"; }
                function tmdb() { if (TV.meta.enabled()) TV.meta.want(it, function (m) { if (m && m.poster) show(TV.sized(m.poster, "w342")); }); }
                var u = TV.sized(TV.meta.cover(it), "w342");
                if (!u) { tmdb(); return; }
                var im = new Image();
                im.onload = function () { if (im.naturalWidth < 60 || im.naturalHeight < 60) tmdb(); else show(u); };
                im.onerror = tmdb;
                im.src = u;
            });
        };
        return c;
    }

    /* ---------- a universe's page (js/person.js page) ---------- */
    function partLabel(e) {
        var p = e[5];
        if (!p) return "";
        function one(s, ep) { return ep ? T("S{s} E{e}", { s: s, e: ep }) : T("Season {n}", { n: s }); }
        return one(p[0], p[1]) + " \u203a " + one(p[2], p[3]);
    }
    function byRelease() { return TV.pref(ORDER_KEY) === "release"; }
    function nextUnwatched(list) {
        for (var i = 0; i < list.length; i++) if (!D.watched(list[i].item)) return i;
        return 0;
    }
    var localTried = {};
    function open(u, at) {
        ready(function () {
            var list = titlesOf(u, byRelease()), rel = byRelease();
            var poster = list.filter(function (t) { return t.item.backdrop || t.item.poster; })[0];
            var pic = poster ? (poster.item.backdrop ? TV.sized(poster.item.backdrop, "w780") : TV.sized(poster.item.poster, "w342")) : "";
            var first = nextUnwatched(list), started = list.some(function (t) { return D.watched(t.item) || D.resumeOf(t.item.id); });
            TV.person.page({
                key: "universe:" + u.id, keep: !!at, title: u.name, pic: pic,
                meta: (list.length === 1 ? T("1 title") : T("{n} titles", { n: list.length })) + "  ·  " + (rel ? T("Release Order") : T("Story Order")),
                buttons: [
                    { label: started ? T("Continue in Order") : T("Watch in Order"), icon: "play", run: function () { watch(u, list, first); } },
                    { label: rel ? T("Story Order") : T("Release Order"), icon: "sort", run: function () { TV.setPref(ORDER_KEY, rel ? "story" : "release"); open(u, true); } }
                ],
                rows: [{ title: rel ? T("Release Order") : T("Story Order"), sub: String(list.length), items: list.map(function (t) { return t.item; }), make: function (it, i) {
                    var t = list[i], c = TV.card.poster(it), sub = c.querySelector(".card__sub"), lab = partLabel(t.e);
                    if (sub && lab) sub.textContent = lab;
                    // its place in the story (1, 2, 3…), on the cover
                    var art = c.querySelector(".card__art"), tags = c.querySelector(".card__tags"), num = el("div", "card__uninum", String(i + 1));
                    // (2.4) above its 4K and language marks, which were under it
                    if (tags) tags.insertBefore(num, tags.firstChild); else if (art) art.appendChild(num);
                    return c;
                } }],
                empty: T("None of these titles are in your playlists."),
                onOk: function (it) {
                    TV.person.close();
                    TV.detail.open(it, { onClose: function () { open(u, true); } });
                    return true;
                }
            });
            // no picture of its own: TMDB's backdrop of its first title
            if (!pic && list[0] && TV.meta.enabled()) TV.meta.lookup(list[0].item).then(function (m) {
                var ph = document.querySelector("#person .person__photo");
                if (!m || !(m.backdrop || m.poster) || !ph || !TV.person.isOpen()) return;
                ph.innerHTML = ""; ph.style.backgroundImage = "url('" + TV.sized(m.backdrop || m.poster, m.backdrop ? "w780" : "w342") + "')";
            });
            moreByName(u);
        });
    }
    /* A universe's titles the provider names in its own language (no TMDB id, "Le Seigneur des anneaux"): their name in
       your language asked once (TMDB through APL TV's server), then looked for again; the page is drawn again if one is found */
    function moreByName(u) {
        if (TV.lang === "en" || !TV.meta.enabled() || !TV.meta.lookupTitle || localTried[u.id]) return;
        localTried[u.id] = true;
        var miss = u.items.filter(function (e) { return e[1] && !memo[keyOf(e)]; }).slice(0, 40);
        if (!miss.length) return;
        Promise.all(miss.map(function (e) { return TV.meta.lookupTitle(e[0] === "s" ? "tv" : "movie", e[1]).then(function (t) { return t && t.t ? { e: e, t: t } : null; }, function () { return null; }); })).then(function (r) {
            var ask = { movies: [], series: [] };
            r.forEach(function (x) { if (x && x.t.t !== x.e[3]) ask[kindOf(x.e)].push({ id: x.e[1], t: x.t.t, o: x.t.o || x.e[3], y: x.e[4], _k: keyOf(x.e) }); });
            if (!ask.movies.length && !ask.series.length) return;
            var refs = [[], []];
            return Promise.all([D.findTitles("movies", ask.movies, true, refs[0]), D.findTitles("series", ask.series, true, refs[1])]).then(function (f) {
                var n = 0;
                [0, 1].forEach(function (j) { f[j].forEach(function (x, i) { var k = refs[j][i] && refs[j][i]._k; if (k && memo) { (memo[k] = memo[k] || []).push(x); n++; } }); });
                TV.log("universes: " + u.id + ", " + n + " more by their name in your language");
                if (n && TV.person.isOpen()) open(u, true);
                if (n && TV.views && TV.views.home) TV.views.home.invalidate();
            });
        });
    }

    /* Watch in Order: the first title not watched yet; a movie plays, and the next one of the universe follows it (as the
       next episode of a series does); a series opens its page, where Play goes on with its next episode */
    function watch(u, list, i) {
        var t = list[i];
        if (!t) return;
        var it = t.item;
        if (it.kind !== "movie") { TV.person.close(); TV.detail.open(it, { onClose: function () { open(u, true); } }); return; }
        var nx = list[i + 1], r = D.resumeOf(it.id), start = r && !r.done && r.pos > 30 ? r.pos : 0;
        TV.person.close();
        TV.detail.play(it, start, nx ? {
            next: { ep: nx.item, label: nx.item.title || nx.item.name },
            nextWord: T("Up Next"),
            onEpisode: function () { watch(u, titlesOf(u, byRelease()), i + 1); },
            onClose: back
        } : { onClose: back });
        // the player closed (not for the next title): back on the universe's page
        function back() { setTimeout(function () { if (!TV.osd.isOpen() && !TV.person.isOpen() && !(TV.detail.isOpen && TV.detail.isOpen())) open(u, true); }, 400); }
    }

    /* Movies and Series: the Universes chip opens the list of the ones that have this kind */
    function menu(kind) {
        ready(function () {
            var l = available(kind);
            if (!l.length) { TV.toast(T("None of these titles are in your playlists.")); return; }
            TV.menu(T("Universes"), l.map(function (x) { return { label: x.u.name + "  ·  " + x.list.length, run: function () { open(x.u); } }; }));
        });
    }

    TV.universes = { find: findAll, ready: ready, available: available, card: card, open: open, menu: menu,
                     fresh: function () { return !!memo && memoOf === D.catalog(); },
                     has: function (kind) { return !!memo && available(kind).length > 0; } };
})(window);
