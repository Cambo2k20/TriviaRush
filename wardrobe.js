(()=>{"use strict";const DB={
 "portraits": [
  {
   "id": "portrait_sir_waddles",
   "name": "Sir Waddles",
   "collection": "animals",
   "cell": 0,
   "slot": "portrait",
   "purchasable": false,
   "achievement": "First Steps",
   "goal": "Finish your first qualifying game in any mode as an active player.",
   "rarity": "Common",
   "source": "milestone",
   "rule": {
    "kind": "milestone",
    "key": "first_steps",
    "target": 1
   }
  },
  {
   "id": "portrait_professor_hoot",
   "name": "Professor Hoot",
   "collection": "animals",
   "cell": 1,
   "slot": "portrait",
   "purchasable": false,
   "achievement": "Perfect Timing",
   "goal": "Get all three answers right in one multiplayer Party Rush round.",
   "rarity": "Uncommon",
   "source": "achievement",
   "rule": {
    "kind": "title",
    "ids": [
     "ach_perfect"
    ]
   }
  },
  {
   "id": "portrait_captain_quackers",
   "name": "Captain Quackers",
   "collection": "animals",
   "cell": 2,
   "slot": "portrait",
   "purchasable": false,
   "achievement": "Aye Aye, Captain!",
   "goal": "Lock in a correct answer as captain in a team game of The Climb.",
   "rarity": "Common",
   "source": "milestone",
   "rule": {
    "kind": "milestone",
    "key": "aye_aye_captain",
    "target": 1
   }
  },
  {
   "id": "portrait_raccoon_bandit",
   "name": "Raccoon Bandit",
   "collection": "animals",
   "cell": 3,
   "slot": "portrait",
   "purchasable": false,
   "achievement": "Stash the Loot",
   "goal": "Earn 500 Rush Coins through play. Coins you’ve already spent still count.",
   "rarity": "Uncommon",
   "source": "milestone",
   "rule": {
    "kind": "milestone",
    "key": "stash_the_loot",
    "target": 500
   }
  },
  {
   "id": "portrait_dj_capybara",
   "name": "DJ Capybara",
   "collection": "animals",
   "cell": 4,
   "slot": "portrait",
   "purchasable": false,
   "achievement": "On a Roll",
   "goal": "Get six answers right in a row in one multiplayer Party Rush match.",
   "rarity": "Rare",
   "source": "achievement",
   "rule": {
    "kind": "title",
    "ids": [
     "ach_roll"
    ]
   }
  },
  {
   "id": "portrait_sharky",
   "name": "Sharky",
   "collection": "animals",
   "cell": 5,
   "slot": "portrait",
   "purchasable": false,
   "achievement": "Feeding Frenzy",
   "goal": "Win five duels on score. Live and turn-based wins count together, with no streak required.",
   "rarity": "Rare",
   "source": "milestone",
   "rule": {
    "kind": "milestone",
    "key": "feeding_frenzy",
    "target": 5
   }
  },
  {
   "id": "portrait_wee_nessie",
   "name": "Wee Nessie",
   "collection": "scottish",
   "cell": 0,
   "slot": "portrait",
   "purchasable": false,
   "achievement": "Tourist",
   "goal": "Reach level 2 in Geography (100 XP).",
   "rarity": "Common",
   "source": "mastery",
   "rule": {
    "kind": "title",
    "ids": [
     "geography_2"
    ]
   }
  },
  {
   "id": "portrait_chip_thief",
   "name": "Chip Thief",
   "collection": "scottish",
   "cell": 1,
   "slot": "portrait",
   "purchasable": false,
   "achievement": "Fast Food",
   "goal": "Earn your first Quick Draw award for the fastest correct answer in multiplayer Party Rush.",
   "rarity": "Common",
   "source": "milestone",
   "rule": {
    "kind": "milestone",
    "key": "fast_food",
    "target": 1
   }
  },
  {
   "id": "portrait_the_wild_haggis",
   "name": "The Wild Haggis",
   "collection": "scottish",
   "cell": 2,
   "slot": "portrait",
   "purchasable": false,
   "achievement": "Kitchen Porter",
   "goal": "Reach level 3 in Food & Drink (300 XP).",
   "rarity": "Uncommon",
   "source": "mastery",
   "rule": {
    "kind": "title",
    "ids": [
     "food_drink_3"
    ]
   }
  },
  {
   "id": "portrait_granite_guardian",
   "name": "Granite Guardian",
   "collection": "scottish",
   "cell": 3,
   "slot": "portrait",
   "purchasable": false,
   "achievement": "Mountaineer",
   "goal": "Clear step 8 in The Climb, solo or with a team.",
   "rarity": "Uncommon",
   "source": "achievement",
   "rule": {
    "kind": "title",
    "ids": [
     "ach_mountaineer"
    ]
   }
  },
  {
   "id": "portrait_the_highlander",
   "name": "The Highlander",
   "collection": "scottish",
   "cell": 4,
   "slot": "portrait",
   "purchasable": false,
   "achievement": "King of the Mountain",
   "goal": "Reach the 100,000 summit in The Climb.",
   "rarity": "Epic",
   "source": "achievement",
   "rule": {
    "kind": "title",
    "ids": [
     "ach_king"
    ]
   }
  },
  {
   "id": "portrait_tartan_terror",
   "name": "Tartan Terror",
   "collection": "scottish",
   "cell": 5,
   "slot": "portrait",
   "purchasable": false,
   "achievement": "Ranger",
   "goal": "Reach level 3 in Nature & Animals (300 XP).",
   "rarity": "Uncommon",
   "source": "mastery",
   "rule": {
    "kind": "title",
    "ids": [
     "nature_animals_3"
    ]
   }
  },
  {
   "id": "portrait_medusa",
   "name": "Medusa",
   "collection": "mythology_fantasy",
   "cell": 0,
   "slot": "portrait",
   "purchasable": false,
   "achievement": "Demigod",
   "goal": "Reach level 5 in Mythology (1,000 XP).",
   "rarity": "Rare",
   "source": "mastery",
   "rule": {
    "kind": "title",
    "ids": [
     "mythology_5"
    ]
   }
  },
  {
   "id": "portrait_anubis",
   "name": "Anubis",
   "collection": "mythology_fantasy",
   "cell": 1,
   "slot": "portrait",
   "purchasable": false,
   "achievement": "Keeper of the Dead",
   "goal": "Reach level 3 in both History and Mythology (300 XP each).",
   "rarity": "Rare",
   "source": "combined_mastery",
   "rule": {
    "kind": "all_titles",
    "ids": [
     "history_3",
     "mythology_3"
    ]
   }
  },
  {
   "id": "portrait_poseidon",
   "name": "Poseidon",
   "collection": "mythology_fantasy",
   "cell": 2,
   "slot": "portrait",
   "purchasable": false,
   "achievement": "Olympian",
   "goal": "Reach level 7 in Mythology (2,100 XP).",
   "rarity": "Epic",
   "source": "mastery",
   "rule": {
    "kind": "title",
    "ids": [
     "mythology_7"
    ]
   }
  },
  {
   "id": "portrait_plague_doctor",
   "name": "Plague Doctor",
   "collection": "mythology_fantasy",
   "cell": 3,
   "slot": "portrait",
   "purchasable": false,
   "achievement": "Professor",
   "goal": "Reach level 5 in Science (1,000 XP).",
   "rarity": "Rare",
   "source": "mastery",
   "rule": {
    "kind": "title",
    "ids": [
     "science_5"
    ]
   }
  },
  {
   "id": "portrait_the_lich",
   "name": "The Lich",
   "collection": "mythology_fantasy",
   "cell": 4,
   "slot": "portrait",
   "purchasable": false,
   "achievement": "Final Boss",
   "goal": "Reach level 7 in Gaming (2,100 XP).",
   "rarity": "Epic",
   "source": "mastery",
   "rule": {
    "kind": "title",
    "ids": [
     "gaming_7"
    ]
   }
  },
  {
   "id": "portrait_fallen_angel",
   "name": "Fallen Angel",
   "collection": "mythology_fantasy",
   "cell": 5,
   "slot": "portrait",
   "purchasable": false,
   "achievement": "Against All Odds",
   "goal": "Finish round one alone in last place, then win the multiplayer Party Rush match outright.",
   "rarity": "Epic",
   "source": "achievement",
   "rule": {
    "kind": "title",
    "ids": [
     "ach_comeback"
    ]
   }
  },
  {
   "id": "portrait_last_brain_cell",
   "name": "Last Brain Cell",
   "collection": "comedy",
   "cell": 0,
   "slot": "portrait",
   "purchasable": false,
   "achievement": "Last Second Genius",
   "goal": "Answer a hard question correctly with less than one second remaining.",
   "rarity": "Rare",
   "source": "milestone",
   "rule": {
    "kind": "milestone",
    "key": "last_second_genius",
    "target": 1,
    "difficulty": "hard",
    "remaining_ms_exclusive": 1000
   }
  },
  {
   "id": "portrait_buffering",
   "name": "Buffering",
   "collection": "comedy",
   "cell": 1,
   "slot": "portrait",
   "purchasable": false,
   "achievement": "Tech Support",
   "goal": "Reach level 2 in Technology (100 XP).",
   "rarity": "Common",
   "source": "mastery",
   "rule": {
    "kind": "title",
    "ids": [
     "technology_2"
    ]
   }
  },
  {
   "id": "portrait_pure_guess",
   "name": "Pure Guess",
   "collection": "comedy",
   "cell": 2,
   "slot": "portrait",
   "purchasable": false,
   "achievement": "Calculated Risk",
   "goal": "Use 50/50 in a solo Climb and answer that question correctly.",
   "rarity": "Uncommon",
   "source": "milestone",
   "rule": {
    "kind": "milestone",
    "key": "calculated_risk",
    "target": 1
   }
  },
  {
   "id": "portrait_big_brain",
   "name": "Big Brain",
   "collection": "comedy",
   "cell": 3,
   "slot": "portrait",
   "purchasable": false,
   "achievement": "The Human Google",
   "goal": "Get 100 hard questions right in games that award category XP.",
   "rarity": "Epic",
   "source": "achievement",
   "rule": {
    "kind": "title",
    "ids": [
     "ach_google"
    ]
   }
  },
  {
   "id": "portrait_rage_quit",
   "name": "Rage Quit",
   "collection": "comedy",
   "cell": 4,
   "slot": "portrait",
   "purchasable": false,
   "achievement": "I’m Not Leaving!",
   "goal": "Lose a multiplayer Party Rush match and complete the immediate rematch. Any rematch result counts.",
   "rarity": "Uncommon",
   "source": "milestone",
   "rule": {
    "kind": "milestone",
    "key": "im_not_leaving",
    "target": 1,
    "mode": "party_rush",
    "prior_result": "loss",
    "immediate_rematch": true
   }
  },
  {
   "id": "portrait_couch_potato",
   "name": "Couch Potato",
   "collection": "comedy",
   "cell": 5,
   "slot": "portrait",
   "purchasable": false,
   "achievement": "Supporting Actor",
   "goal": "Reach level 3 in Entertainment (300 XP).",
   "rarity": "Uncommon",
   "source": "mastery",
   "rule": {
    "kind": "title",
    "ids": [
     "entertainment_3"
    ]
   }
  },
  {
   "id": "portrait_the_void",
   "name": "The Void",
   "collection": "prestige",
   "cell": 0,
   "slot": "portrait",
   "purchasable": false,
   "achievement": "No Assistance Required",
   "goal": "Reach 100,000 in The Climb without any lifelines. Even arming Second Chance counts as using one.",
   "rarity": "Legendary",
   "source": "achievement",
   "rule": {
    "kind": "title",
    "ids": [
     "ach_clean"
    ]
   }
  },
  {
   "id": "portrait_golden_pharaoh",
   "name": "Golden Pharaoh",
   "collection": "prestige",
   "cell": 1,
   "slot": "portrait",
   "purchasable": false,
   "achievement": "Royal Archivist",
   "goal": "Reach level 7 in History (2,100 XP).",
   "rarity": "Epic",
   "source": "mastery",
   "rule": {
    "kind": "title",
    "ids": [
     "history_7"
    ]
   }
  },
  {
   "id": "portrait_cyber_ronin",
   "name": "Cyber Ronin",
   "collection": "prestige",
   "cell": 2,
   "slot": "portrait",
   "purchasable": false,
   "achievement": "Code of the Warrior",
   "goal": "Reach level 5 in both Technology and Gaming (1,000 XP each).",
   "rarity": "Epic",
   "source": "combined_mastery",
   "rule": {
    "kind": "all_titles",
    "ids": [
     "technology_5",
     "gaming_5"
    ]
   }
  },
  {
   "id": "portrait_the_mimic",
   "name": "The Mimic",
   "collection": "prestige",
   "cell": 3,
   "slot": "portrait",
   "purchasable": false,
   "achievement": "Jack of All Trades",
   "goal": "Reach level 3 in all 16 original categories.",
   "rarity": "Epic",
   "source": "achievement",
   "rule": {
    "kind": "title",
    "ids": [
     "ach_jack"
    ]
   }
  },
  {
   "id": "portrait_solar_eclipse",
   "name": "Solar Eclipse",
   "collection": "prestige",
   "cell": 4,
   "slot": "portrait",
   "purchasable": false,
   "achievement": "Total Eclipse",
   "goal": "Score 5/5 on ten eligible Daily challenges over your lifetime. The days need not be consecutive.",
   "rarity": "Legendary",
   "source": "milestone",
   "rule": {
    "kind": "milestone",
    "key": "total_eclipse",
    "target": 10,
    "score": 5,
    "per_date": "first_eligible",
    "consecutive": false
   }
  },
  {
   "id": "portrait_the_grandmaster",
   "name": "The Grandmaster",
   "collection": "prestige",
   "cell": 5,
   "slot": "portrait",
   "purchasable": false,
   "achievement": "Walking Wikipedia",
   "goal": "Reach level 5 in all 16 original categories.",
   "rarity": "Legendary",
   "source": "achievement",
   "rule": {
    "kind": "title",
    "ids": [
     "ach_wiki"
    ]
   }
  }
 ],
 "collections": [
  {
   "id": "tartan_terror",
   "theme": "Scottish Highlands",
   "portrait_id": "portrait_tartan_terror",
   "name": "Tartan Terror",
   "achievement": "Ranger",
   "goal": "Reach level 3 in Nature & Animals (300 XP).",
   "pieces": [
    {
     "id": "answer_effect_tartan_stamp",
     "slot": "answer_effect",
     "name": "Tartan Stamp",
     "price": 25,
     "rarity": "Common",
     "collection": "tartan_terror",
     "requires_owned_portrait": "portrait_tartan_terror"
    },
    {
     "id": "banner_highland_sunset",
     "slot": "banner",
     "name": "Highland Sunset",
     "price": 75,
     "rarity": "Uncommon",
     "collection": "tartan_terror",
     "requires_owned_portrait": "portrait_tartan_terror"
    },
    {
     "id": "entrance_off_the_lead",
     "slot": "entrance",
     "name": "Off the Lead",
     "price": 50,
     "rarity": "Rare",
     "collection": "tartan_terror",
     "requires_owned_portrait": "portrait_tartan_terror"
    },
    {
     "id": "frame_best_in_show",
     "slot": "frame",
     "name": "Best in Show",
     "price": 125,
     "rarity": "Rare",
     "collection": "tartan_terror",
     "requires_owned_portrait": "portrait_tartan_terror"
    }
   ],
   "total": 275
  },
  {
   "id": "dj_capybara",
   "theme": "Neon nightclub",
   "portrait_id": "portrait_dj_capybara",
   "name": "DJ Capybara",
   "achievement": "On a Roll",
   "goal": "Get six answers right in a row in one multiplayer Party Rush match.",
   "pieces": [
    {
     "id": "answer_effect_beat_drop",
     "slot": "answer_effect",
     "name": "Beat Drop",
     "price": 25,
     "rarity": "Uncommon",
     "collection": "dj_capybara",
     "requires_owned_portrait": "portrait_dj_capybara"
    },
    {
     "id": "banner_midnight_frequency",
     "slot": "banner",
     "name": "Midnight Frequency",
     "price": 75,
     "rarity": "Rare",
     "collection": "dj_capybara",
     "requires_owned_portrait": "portrait_dj_capybara"
    },
    {
     "id": "entrance_in_the_mix",
     "slot": "entrance",
     "name": "In the Mix",
     "price": 50,
     "rarity": "Rare",
     "collection": "dj_capybara",
     "requires_owned_portrait": "portrait_dj_capybara"
    },
    {
     "id": "frame_on_air",
     "slot": "frame",
     "name": "On Air",
     "price": 125,
     "rarity": "Rare",
     "collection": "dj_capybara",
     "requires_owned_portrait": "portrait_dj_capybara"
    },
    {
     "id": "victory_main_stage",
     "slot": "victory",
     "name": "Main Stage",
     "price": 50,
     "rarity": "Epic",
     "collection": "dj_capybara",
     "requires_owned_portrait": "portrait_dj_capybara"
    }
   ],
   "total": 325
  },
  {
   "id": "sharky",
   "theme": "Tropical underwater",
   "portrait_id": "portrait_sharky",
   "name": "Sharky",
   "achievement": "Feeding Frenzy",
   "goal": "Win five duels on score. Live and turn-based wins count together, with no streak required.",
   "pieces": [
    {
     "id": "answer_effect_bubble_bite",
     "slot": "answer_effect",
     "name": "Bubble Bite",
     "price": 25,
     "rarity": "Uncommon",
     "collection": "sharky",
     "requires_owned_portrait": "portrait_sharky"
    },
    {
     "id": "plate_reef_rider",
     "slot": "plate",
     "name": "Reef Rider",
     "price": 50,
     "rarity": "Uncommon",
     "collection": "sharky",
     "requires_owned_portrait": "portrait_sharky"
    },
    {
     "id": "banner_glass_bottom",
     "slot": "banner",
     "name": "Glass Bottom",
     "price": 75,
     "rarity": "Rare",
     "collection": "sharky",
     "requires_owned_portrait": "portrait_sharky"
    },
    {
     "id": "entrance_fin_first",
     "slot": "entrance",
     "name": "Fin First",
     "price": 50,
     "rarity": "Rare",
     "collection": "sharky",
     "requires_owned_portrait": "portrait_sharky"
    },
    {
     "id": "frame_jaws_of_fame",
     "slot": "frame",
     "name": "Jaws of Fame",
     "price": 125,
     "rarity": "Epic",
     "collection": "sharky",
     "requires_owned_portrait": "portrait_sharky"
    }
   ],
   "total": 325
  },
  {
   "id": "raccoon_bandit",
   "theme": "Heist and treasure",
   "portrait_id": "portrait_raccoon_bandit",
   "name": "Raccoon Bandit",
   "achievement": "Stash the Loot",
   "goal": "Earn 500 Rush Coins through play. Coins you’ve already spent still count.",
   "pieces": [
    {
     "id": "answer_effect_safe_cracker",
     "slot": "answer_effect",
     "name": "Safe Cracker",
     "price": 25,
     "rarity": "Common",
     "collection": "raccoon_bandit",
     "requires_owned_portrait": "portrait_raccoon_bandit"
    },
    {
     "id": "plate_wanted",
     "slot": "plate",
     "name": "Wanted",
     "price": 50,
     "rarity": "Uncommon",
     "collection": "raccoon_bandit",
     "requires_owned_portrait": "portrait_raccoon_bandit"
    },
    {
     "id": "banner_the_getaway",
     "slot": "banner",
     "name": "The Getaway",
     "price": 75,
     "rarity": "Rare",
     "collection": "raccoon_bandit",
     "requires_owned_portrait": "portrait_raccoon_bandit"
    },
    {
     "id": "frame_laser_grid",
     "slot": "frame",
     "name": "Laser Grid",
     "price": 125,
     "rarity": "Rare",
     "collection": "raccoon_bandit",
     "requires_owned_portrait": "portrait_raccoon_bandit"
    },
    {
     "id": "victory_clean_getaway",
     "slot": "victory",
     "name": "Clean Getaway",
     "price": 50,
     "rarity": "Epic",
     "collection": "raccoon_bandit",
     "requires_owned_portrait": "portrait_raccoon_bandit"
    }
   ],
   "total": 325
  },
  {
   "id": "medusa",
   "theme": "Ancient Greece",
   "portrait_id": "portrait_medusa",
   "name": "Medusa",
   "achievement": "Demigod",
   "goal": "Reach level 5 in Mythology (1,000 XP).",
   "pieces": [
    {
     "id": "answer_effect_stone_cold",
     "slot": "answer_effect",
     "name": "Stone Cold",
     "price": 25,
     "rarity": "Uncommon",
     "collection": "medusa",
     "requires_owned_portrait": "portrait_medusa"
    },
    {
     "id": "banner_temple_of_echoes",
     "slot": "banner",
     "name": "Temple of Echoes",
     "price": 75,
     "rarity": "Rare",
     "collection": "medusa",
     "requires_owned_portrait": "portrait_medusa"
    },
    {
     "id": "plate_gilded_laurel",
     "slot": "plate",
     "name": "Gilded Laurel",
     "price": 50,
     "rarity": "Rare",
     "collection": "medusa",
     "requires_owned_portrait": "portrait_medusa"
    },
    {
     "id": "frame_serpent_crown",
     "slot": "frame",
     "name": "Serpent Crown",
     "price": 125,
     "rarity": "Epic",
     "collection": "medusa",
     "requires_owned_portrait": "portrait_medusa"
    },
    {
     "id": "victory_a_winning_stare",
     "slot": "victory",
     "name": "A Winning Stare",
     "price": 50,
     "rarity": "Epic",
     "collection": "medusa",
     "requires_owned_portrait": "portrait_medusa"
    }
   ],
   "total": 325
  },
  {
   "id": "anubis",
   "theme": "Egyptian underworld",
   "portrait_id": "portrait_anubis",
   "name": "Anubis",
   "achievement": "Keeper of the Dead",
   "goal": "Reach level 3 in both History and Mythology (300 XP each).",
   "pieces": [
    {
     "id": "answer_effect_feather_of_truth",
     "slot": "answer_effect",
     "name": "Feather of Truth",
     "price": 25,
     "rarity": "Uncommon",
     "collection": "anubis",
     "requires_owned_portrait": "portrait_anubis"
    },
    {
     "id": "banner_across_the_duat",
     "slot": "banner",
     "name": "Across the Duat",
     "price": 75,
     "rarity": "Rare",
     "collection": "anubis",
     "requires_owned_portrait": "portrait_anubis"
    },
    {
     "id": "plate_royal_cartouche",
     "slot": "plate",
     "name": "Royal Cartouche",
     "price": 50,
     "rarity": "Rare",
     "collection": "anubis",
     "requires_owned_portrait": "portrait_anubis"
    },
    {
     "id": "entrance_guardian_of_the_gates",
     "slot": "entrance",
     "name": "Guardian of the Gates",
     "price": 50,
     "rarity": "Rare",
     "collection": "anubis",
     "requires_owned_portrait": "portrait_anubis"
    },
    {
     "id": "frame_scarab_seal",
     "slot": "frame",
     "name": "Scarab Seal",
     "price": 125,
     "rarity": "Epic",
     "collection": "anubis",
     "requires_owned_portrait": "portrait_anubis"
    }
   ],
   "total": 325
  },
  {
   "id": "poseidon",
   "theme": "Kingdom of Atlantis",
   "portrait_id": "portrait_poseidon",
   "name": "Poseidon",
   "achievement": "Olympian",
   "goal": "Reach level 7 in Mythology (2,100 XP).",
   "pieces": [
    {
     "id": "answer_effect_trident_strike",
     "slot": "answer_effect",
     "name": "Trident Strike",
     "price": 25,
     "rarity": "Uncommon",
     "collection": "poseidon",
     "requires_owned_portrait": "portrait_poseidon"
    },
    {
     "id": "banner_the_sunken_city",
     "slot": "banner",
     "name": "The Sunken City",
     "price": 75,
     "rarity": "Rare",
     "collection": "poseidon",
     "requires_owned_portrait": "portrait_poseidon"
    },
    {
     "id": "entrance_part_the_waters",
     "slot": "entrance",
     "name": "Part the Waters",
     "price": 50,
     "rarity": "Epic",
     "collection": "poseidon",
     "requires_owned_portrait": "portrait_poseidon"
    },
    {
     "id": "frame_crown_of_the_deep",
     "slot": "frame",
     "name": "Crown of the Deep",
     "price": 125,
     "rarity": "Epic",
     "collection": "poseidon",
     "requires_owned_portrait": "portrait_poseidon"
    },
    {
     "id": "victory_king_tide",
     "slot": "victory",
     "name": "King Tide",
     "price": 50,
     "rarity": "Epic",
     "collection": "poseidon",
     "requires_owned_portrait": "portrait_poseidon"
    }
   ],
   "total": 325
  },
  {
   "id": "the_lich",
   "theme": "Dark necromancy",
   "portrait_id": "portrait_the_lich",
   "name": "The Lich",
   "achievement": "Final Boss",
   "goal": "Reach level 7 in Gaming (2,100 XP).",
   "pieces": [
    {
     "id": "answer_effect_soul_spark",
     "slot": "answer_effect",
     "name": "Soul Spark",
     "price": 25,
     "rarity": "Uncommon",
     "collection": "the_lich",
     "requires_owned_portrait": "portrait_the_lich"
    },
    {
     "id": "plate_forbidden_tome",
     "slot": "plate",
     "name": "Forbidden Tome",
     "price": 50,
     "rarity": "Rare",
     "collection": "the_lich",
     "requires_owned_portrait": "portrait_the_lich"
    },
    {
     "id": "banner_the_silent_keep",
     "slot": "banner",
     "name": "The Silent Keep",
     "price": 75,
     "rarity": "Rare",
     "collection": "the_lich",
     "requires_owned_portrait": "portrait_the_lich"
    },
    {
     "id": "frame_phylactery",
     "slot": "frame",
     "name": "Phylactery",
     "price": 125,
     "rarity": "Epic",
     "collection": "the_lich",
     "requires_owned_portrait": "portrait_the_lich"
    },
    {
     "id": "victory_encore_from_below",
     "slot": "victory",
     "name": "Encore from Below",
     "price": 50,
     "rarity": "Epic",
     "collection": "the_lich",
     "requires_owned_portrait": "portrait_the_lich"
    }
   ],
   "total": 325
  },
  {
   "id": "cyber_ronin",
   "theme": "Futuristic Japan",
   "portrait_id": "portrait_cyber_ronin",
   "name": "Cyber Ronin",
   "achievement": "Code of the Warrior",
   "goal": "Reach level 5 in both Technology and Gaming (1,000 XP each).",
   "pieces": [
    {
     "id": "answer_effect_perfect_cut",
     "slot": "answer_effect",
     "name": "Perfect Cut",
     "price": 25,
     "rarity": "Uncommon",
     "collection": "cyber_ronin",
     "requires_owned_portrait": "portrait_cyber_ronin"
    },
    {
     "id": "plate_swordsmith",
     "slot": "plate",
     "name": "Swordsmith",
     "price": 50,
     "rarity": "Rare",
     "collection": "cyber_ronin",
     "requires_owned_portrait": "portrait_cyber_ronin"
    },
    {
     "id": "banner_rain_over_kyoto",
     "slot": "banner",
     "name": "Rain over Kyoto",
     "price": 75,
     "rarity": "Rare",
     "collection": "cyber_ronin",
     "requires_owned_portrait": "portrait_cyber_ronin"
    },
    {
     "id": "entrance_afterimage",
     "slot": "entrance",
     "name": "Afterimage",
     "price": 50,
     "rarity": "Epic",
     "collection": "cyber_ronin",
     "requires_owned_portrait": "portrait_cyber_ronin"
    },
    {
     "id": "frame_shogun_circuit",
     "slot": "frame",
     "name": "Shogun Circuit",
     "price": 125,
     "rarity": "Epic",
     "collection": "cyber_ronin",
     "requires_owned_portrait": "portrait_cyber_ronin"
    }
   ],
   "total": 325
  },
  {
   "id": "the_void",
   "theme": "Cosmic darkness",
   "portrait_id": "portrait_the_void",
   "name": "The Void",
   "achievement": "No Assistance Required",
   "goal": "Reach 100,000 in The Climb without any lifelines. Even arming Second Chance counts as using one.",
   "pieces": [
    {
     "id": "answer_effect_event_horizon",
     "slot": "answer_effect",
     "name": "Event Horizon",
     "price": 25,
     "rarity": "Rare",
     "collection": "the_void",
     "requires_owned_portrait": "portrait_the_void"
    },
    {
     "id": "banner_bent_starlight",
     "slot": "banner",
     "name": "Bent Starlight",
     "price": 75,
     "rarity": "Rare",
     "collection": "the_void",
     "requires_owned_portrait": "portrait_the_void"
    },
    {
     "id": "entrance_out_of_nowhere",
     "slot": "entrance",
     "name": "Out of Nowhere",
     "price": 50,
     "rarity": "Epic",
     "collection": "the_void",
     "requires_owned_portrait": "portrait_the_void"
    },
    {
     "id": "frame_singularity",
     "slot": "frame",
     "name": "Singularity",
     "price": 125,
     "rarity": "Epic",
     "collection": "the_void",
     "requires_owned_portrait": "portrait_the_void"
    },
    {
     "id": "victory_big_bang",
     "slot": "victory",
     "name": "Big Bang",
     "price": 50,
     "rarity": "Legendary",
     "collection": "the_void",
     "requires_owned_portrait": "portrait_the_void"
    }
   ],
   "total": 325
  }
 ],
 "titles": [
  {
   "id": "science_2",
   "slot": "title",
   "name": "Lab Assistant",
   "mastery": true,
   "category": "science",
   "group": "Science",
   "level": 2,
   "target": 100,
   "goal": "Reach level 2 in Science (100 XP)."
  },
  {
   "id": "science_3",
   "slot": "title",
   "name": "Researcher",
   "mastery": true,
   "category": "science",
   "group": "Science",
   "level": 3,
   "target": 300,
   "goal": "Reach level 3 in Science (300 XP)."
  },
  {
   "id": "science_5",
   "slot": "title",
   "name": "Professor",
   "mastery": true,
   "category": "science",
   "group": "Science",
   "level": 5,
   "target": 1000,
   "goal": "Reach level 5 in Science (1,000 XP)."
  },
  {
   "id": "science_7",
   "slot": "title",
   "name": "Mad Scientist",
   "mastery": true,
   "category": "science",
   "group": "Science",
   "level": 7,
   "target": 2100,
   "goal": "Reach level 7 in Science (2,100 XP)."
  },
  {
   "id": "science_10",
   "slot": "title",
   "name": "Nobel Laureate",
   "mastery": true,
   "category": "science",
   "group": "Science",
   "level": 10,
   "target": 4500,
   "goal": "Reach level 10 in Science (4,500 XP)."
  },
  {
   "id": "history_2",
   "slot": "title",
   "name": "Time Tourist",
   "mastery": true,
   "category": "history",
   "group": "History",
   "level": 2,
   "target": 100,
   "goal": "Reach level 2 in History (100 XP)."
  },
  {
   "id": "history_3",
   "slot": "title",
   "name": "Chronicler",
   "mastery": true,
   "category": "history",
   "group": "History",
   "level": 3,
   "target": 300,
   "goal": "Reach level 3 in History (300 XP)."
  },
  {
   "id": "history_5",
   "slot": "title",
   "name": "Historian",
   "mastery": true,
   "category": "history",
   "group": "History",
   "level": 5,
   "target": 1000,
   "goal": "Reach level 5 in History (1,000 XP)."
  },
  {
   "id": "history_7",
   "slot": "title",
   "name": "Royal Archivist",
   "mastery": true,
   "category": "history",
   "group": "History",
   "level": 7,
   "target": 2100,
   "goal": "Reach level 7 in History (2,100 XP)."
  },
  {
   "id": "history_10",
   "slot": "title",
   "name": "Keeper of Time",
   "mastery": true,
   "category": "history",
   "group": "History",
   "level": 10,
   "target": 4500,
   "goal": "Reach level 10 in History (4,500 XP)."
  },
  {
   "id": "geography_2",
   "slot": "title",
   "name": "Tourist",
   "mastery": true,
   "category": "geography",
   "group": "Geography",
   "level": 2,
   "target": 100,
   "goal": "Reach level 2 in Geography (100 XP)."
  },
  {
   "id": "geography_3",
   "slot": "title",
   "name": "Explorer",
   "mastery": true,
   "category": "geography",
   "group": "Geography",
   "level": 3,
   "target": 300,
   "goal": "Reach level 3 in Geography (300 XP)."
  },
  {
   "id": "geography_5",
   "slot": "title",
   "name": "Cartographer",
   "mastery": true,
   "category": "geography",
   "group": "Geography",
   "level": 5,
   "target": 1000,
   "goal": "Reach level 5 in Geography (1,000 XP)."
  },
  {
   "id": "geography_7",
   "slot": "title",
   "name": "Human Sat Nav",
   "mastery": true,
   "category": "geography",
   "group": "Geography",
   "level": 7,
   "target": 2100,
   "goal": "Reach level 7 in Geography (2,100 XP)."
  },
  {
   "id": "geography_10",
   "slot": "title",
   "name": "Corrects Google Maps",
   "mastery": true,
   "category": "geography",
   "group": "Geography",
   "level": 10,
   "target": 4500,
   "goal": "Reach level 10 in Geography (4,500 XP)."
  },
  {
   "id": "entertainment_2",
   "slot": "title",
   "name": "Extra",
   "mastery": true,
   "category": "entertainment",
   "group": "Entertainment",
   "level": 2,
   "target": 100,
   "goal": "Reach level 2 in Entertainment (100 XP)."
  },
  {
   "id": "entertainment_3",
   "slot": "title",
   "name": "Supporting Actor",
   "mastery": true,
   "category": "entertainment",
   "group": "Entertainment",
   "level": 3,
   "target": 300,
   "goal": "Reach level 3 in Entertainment (300 XP)."
  },
  {
   "id": "entertainment_5",
   "slot": "title",
   "name": "Leading Star",
   "mastery": true,
   "category": "entertainment",
   "group": "Entertainment",
   "level": 5,
   "target": 1000,
   "goal": "Reach level 5 in Entertainment (1,000 XP)."
  },
  {
   "id": "entertainment_7",
   "slot": "title",
   "name": "Director",
   "mastery": true,
   "category": "entertainment",
   "group": "Entertainment",
   "level": 7,
   "target": 2100,
   "goal": "Reach level 7 in Entertainment (2,100 XP)."
  },
  {
   "id": "entertainment_10",
   "slot": "title",
   "name": "Hollywood Royalty",
   "mastery": true,
   "category": "entertainment",
   "group": "Entertainment",
   "level": 10,
   "target": 4500,
   "goal": "Reach level 10 in Entertainment (4,500 XP)."
  },
  {
   "id": "sport_2",
   "slot": "title",
   "name": "Bench Warmer",
   "mastery": true,
   "category": "sport",
   "group": "Sport",
   "level": 2,
   "target": 100,
   "goal": "Reach level 2 in Sport (100 XP)."
  },
  {
   "id": "sport_3",
   "slot": "title",
   "name": "First Teamer",
   "mastery": true,
   "category": "sport",
   "group": "Sport",
   "level": 3,
   "target": 300,
   "goal": "Reach level 3 in Sport (300 XP)."
  },
  {
   "id": "sport_5",
   "slot": "title",
   "name": "Team Captain",
   "mastery": true,
   "category": "sport",
   "group": "Sport",
   "level": 5,
   "target": 1000,
   "goal": "Reach level 5 in Sport (1,000 XP)."
  },
  {
   "id": "sport_7",
   "slot": "title",
   "name": "Hall of Famer",
   "mastery": true,
   "category": "sport",
   "group": "Sport",
   "level": 7,
   "target": 2100,
   "goal": "Reach level 7 in Sport (2,100 XP)."
  },
  {
   "id": "sport_10",
   "slot": "title",
   "name": "Living Legend",
   "mastery": true,
   "category": "sport",
   "group": "Sport",
   "level": 10,
   "target": 4500,
   "goal": "Reach level 10 in Sport (4,500 XP)."
  },
  {
   "id": "technology_2",
   "slot": "title",
   "name": "Tech Support",
   "mastery": true,
   "category": "technology",
   "group": "Technology",
   "level": 2,
   "target": 100,
   "goal": "Reach level 2 in Technology (100 XP)."
  },
  {
   "id": "technology_3",
   "slot": "title",
   "name": "Programmer",
   "mastery": true,
   "category": "technology",
   "group": "Technology",
   "level": 3,
   "target": 300,
   "goal": "Reach level 3 in Technology (300 XP)."
  },
  {
   "id": "technology_5",
   "slot": "title",
   "name": "System Architect",
   "mastery": true,
   "category": "technology",
   "group": "Technology",
   "level": 5,
   "target": 1000,
   "goal": "Reach level 5 in Technology (1,000 XP)."
  },
  {
   "id": "technology_7",
   "slot": "title",
   "name": "Supercomputer",
   "mastery": true,
   "category": "technology",
   "group": "Technology",
   "level": 7,
   "target": 2100,
   "goal": "Reach level 7 in Technology (2,100 XP)."
  },
  {
   "id": "technology_10",
   "slot": "title",
   "name": "The Singularity",
   "mastery": true,
   "category": "technology",
   "group": "Technology",
   "level": 10,
   "target": 4500,
   "goal": "Reach level 10 in Technology (4,500 XP)."
  },
  {
   "id": "gaming_2",
   "slot": "title",
   "name": "Button Masher",
   "mastery": true,
   "category": "gaming",
   "group": "Gaming",
   "level": 2,
   "target": 100,
   "goal": "Reach level 2 in Gaming (100 XP)."
  },
  {
   "id": "gaming_3",
   "slot": "title",
   "name": "Casual Gamer",
   "mastery": true,
   "category": "gaming",
   "group": "Gaming",
   "level": 3,
   "target": 300,
   "goal": "Reach level 3 in Gaming (300 XP)."
  },
  {
   "id": "gaming_5",
   "slot": "title",
   "name": "Achievement Hunter",
   "mastery": true,
   "category": "gaming",
   "group": "Gaming",
   "level": 5,
   "target": 1000,
   "goal": "Reach level 5 in Gaming (1,000 XP)."
  },
  {
   "id": "gaming_7",
   "slot": "title",
   "name": "Final Boss",
   "mastery": true,
   "category": "gaming",
   "group": "Gaming",
   "level": 7,
   "target": 2100,
   "goal": "Reach level 7 in Gaming (2,100 XP)."
  },
  {
   "id": "gaming_10",
   "slot": "title",
   "name": "Developer’s Nightmare",
   "mastery": true,
   "category": "gaming",
   "group": "Gaming",
   "level": 10,
   "target": 4500,
   "goal": "Reach level 10 in Gaming (4,500 XP)."
  },
  {
   "id": "food_drink_2",
   "slot": "title",
   "name": "Pot Washer",
   "mastery": true,
   "category": "food_drink",
   "group": "Food & Drink",
   "level": 2,
   "target": 100,
   "goal": "Reach level 2 in Food & Drink (100 XP)."
  },
  {
   "id": "food_drink_3",
   "slot": "title",
   "name": "Kitchen Porter",
   "mastery": true,
   "category": "food_drink",
   "group": "Food & Drink",
   "level": 3,
   "target": 300,
   "goal": "Reach level 3 in Food & Drink (300 XP)."
  },
  {
   "id": "food_drink_5",
   "slot": "title",
   "name": "Sous Chef",
   "mastery": true,
   "category": "food_drink",
   "group": "Food & Drink",
   "level": 5,
   "target": 1000,
   "goal": "Reach level 5 in Food & Drink (1,000 XP)."
  },
  {
   "id": "food_drink_7",
   "slot": "title",
   "name": "Head Chef",
   "mastery": true,
   "category": "food_drink",
   "group": "Food & Drink",
   "level": 7,
   "target": 2100,
   "goal": "Reach level 7 in Food & Drink (2,100 XP)."
  },
  {
   "id": "food_drink_10",
   "slot": "title",
   "name": "Culinary God",
   "mastery": true,
   "category": "food_drink",
   "group": "Food & Drink",
   "level": 10,
   "target": 4500,
   "goal": "Reach level 10 in Food & Drink (4,500 XP)."
  },
  {
   "id": "nature_animals_2",
   "slot": "title",
   "name": "Birdwatcher",
   "mastery": true,
   "category": "nature_animals",
   "group": "Nature & Animals",
   "level": 2,
   "target": 100,
   "goal": "Reach level 2 in Nature & Animals (100 XP)."
  },
  {
   "id": "nature_animals_3",
   "slot": "title",
   "name": "Ranger",
   "mastery": true,
   "category": "nature_animals",
   "group": "Nature & Animals",
   "level": 3,
   "target": 300,
   "goal": "Reach level 3 in Nature & Animals (300 XP)."
  },
  {
   "id": "nature_animals_5",
   "slot": "title",
   "name": "Naturalist",
   "mastery": true,
   "category": "nature_animals",
   "group": "Nature & Animals",
   "level": 5,
   "target": 1000,
   "goal": "Reach level 5 in Nature & Animals (1,000 XP)."
  },
  {
   "id": "nature_animals_7",
   "slot": "title",
   "name": "Wildlife Expert",
   "mastery": true,
   "category": "nature_animals",
   "group": "Nature & Animals",
   "level": 7,
   "target": 2100,
   "goal": "Reach level 7 in Nature & Animals (2,100 XP)."
  },
  {
   "id": "nature_animals_10",
   "slot": "title",
   "name": "Voice of Nature",
   "mastery": true,
   "category": "nature_animals",
   "group": "Nature & Animals",
   "level": 10,
   "target": 4500,
   "goal": "Reach level 10 in Nature & Animals (4,500 XP)."
  },
  {
   "id": "art_literature_2",
   "slot": "title",
   "name": "Doodler",
   "mastery": true,
   "category": "art_literature",
   "group": "Art & Literature",
   "level": 2,
   "target": 100,
   "goal": "Reach level 2 in Art & Literature (100 XP)."
  },
  {
   "id": "art_literature_3",
   "slot": "title",
   "name": "Apprentice",
   "mastery": true,
   "category": "art_literature",
   "group": "Art & Literature",
   "level": 3,
   "target": 300,
   "goal": "Reach level 3 in Art & Literature (300 XP)."
  },
  {
   "id": "art_literature_5",
   "slot": "title",
   "name": "Storyteller",
   "mastery": true,
   "category": "art_literature",
   "group": "Art & Literature",
   "level": 5,
   "target": 1000,
   "goal": "Reach level 5 in Art & Literature (1,000 XP)."
  },
  {
   "id": "art_literature_7",
   "slot": "title",
   "name": "Renaissance Mind",
   "mastery": true,
   "category": "art_literature",
   "group": "Art & Literature",
   "level": 7,
   "target": 2100,
   "goal": "Reach level 7 in Art & Literature (2,100 XP)."
  },
  {
   "id": "art_literature_10",
   "slot": "title",
   "name": "Creative Genius",
   "mastery": true,
   "category": "art_literature",
   "group": "Art & Literature",
   "level": 10,
   "target": 4500,
   "goal": "Reach level 10 in Art & Literature (4,500 XP)."
  },
  {
   "id": "game_of_thrones_2",
   "slot": "title",
   "name": "Commoner",
   "mastery": true,
   "category": "game_of_thrones",
   "group": "Game of Thrones",
   "level": 2,
   "target": 100,
   "goal": "Reach level 2 in Game of Thrones (100 XP)."
  },
  {
   "id": "game_of_thrones_3",
   "slot": "title",
   "name": "Squire",
   "mastery": true,
   "category": "game_of_thrones",
   "group": "Game of Thrones",
   "level": 3,
   "target": 300,
   "goal": "Reach level 3 in Game of Thrones (300 XP)."
  },
  {
   "id": "game_of_thrones_5",
   "slot": "title",
   "name": "Knight",
   "mastery": true,
   "category": "game_of_thrones",
   "group": "Game of Thrones",
   "level": 5,
   "target": 1000,
   "goal": "Reach level 5 in Game of Thrones (1,000 XP)."
  },
  {
   "id": "game_of_thrones_7",
   "slot": "title",
   "name": "Hand of the King",
   "mastery": true,
   "category": "game_of_thrones",
   "group": "Game of Thrones",
   "level": 7,
   "target": 2100,
   "goal": "Reach level 7 in Game of Thrones (2,100 XP)."
  },
  {
   "id": "game_of_thrones_10",
   "slot": "title",
   "name": "Protector of the Realm",
   "mastery": true,
   "category": "game_of_thrones",
   "group": "Game of Thrones",
   "level": 10,
   "target": 4500,
   "goal": "Reach level 10 in Game of Thrones (4,500 XP)."
  },
  {
   "id": "mythology_2",
   "slot": "title",
   "name": "Mere Mortal",
   "mastery": true,
   "category": "mythology",
   "group": "Mythology",
   "level": 2,
   "target": 100,
   "goal": "Reach level 2 in Mythology (100 XP)."
  },
  {
   "id": "mythology_3",
   "slot": "title",
   "name": "Chosen One",
   "mastery": true,
   "category": "mythology",
   "group": "Mythology",
   "level": 3,
   "target": 300,
   "goal": "Reach level 3 in Mythology (300 XP)."
  },
  {
   "id": "mythology_5",
   "slot": "title",
   "name": "Demigod",
   "mastery": true,
   "category": "mythology",
   "group": "Mythology",
   "level": 5,
   "target": 1000,
   "goal": "Reach level 5 in Mythology (1,000 XP)."
  },
  {
   "id": "mythology_7",
   "slot": "title",
   "name": "Olympian",
   "mastery": true,
   "category": "mythology",
   "group": "Mythology",
   "level": 7,
   "target": 2100,
   "goal": "Reach level 7 in Mythology (2,100 XP)."
  },
  {
   "id": "mythology_10",
   "slot": "title",
   "name": "God of Gods",
   "mastery": true,
   "category": "mythology",
   "group": "Mythology",
   "level": 10,
   "target": 4500,
   "goal": "Reach level 10 in Mythology (4,500 XP)."
  },
  {
   "id": "harry_potter_2",
   "slot": "title",
   "name": "First Year",
   "mastery": true,
   "category": "harry_potter",
   "group": "Harry Potter",
   "level": 2,
   "target": 100,
   "goal": "Reach level 2 in Harry Potter (100 XP)."
  },
  {
   "id": "harry_potter_3",
   "slot": "title",
   "name": "Prefect",
   "mastery": true,
   "category": "harry_potter",
   "group": "Harry Potter",
   "level": 3,
   "target": 300,
   "goal": "Reach level 3 in Harry Potter (300 XP)."
  },
  {
   "id": "harry_potter_5",
   "slot": "title",
   "name": "Head Student",
   "mastery": true,
   "category": "harry_potter",
   "group": "Harry Potter",
   "level": 5,
   "target": 1000,
   "goal": "Reach level 5 in Harry Potter (1,000 XP)."
  },
  {
   "id": "harry_potter_7",
   "slot": "title",
   "name": "Auror",
   "mastery": true,
   "category": "harry_potter",
   "group": "Harry Potter",
   "level": 7,
   "target": 2100,
   "goal": "Reach level 7 in Harry Potter (2,100 XP)."
  },
  {
   "id": "harry_potter_10",
   "slot": "title",
   "name": "Master of Magic",
   "mastery": true,
   "category": "harry_potter",
   "group": "Harry Potter",
   "level": 10,
   "target": 4500,
   "goal": "Reach level 10 in Harry Potter (4,500 XP)."
  },
  {
   "id": "marvel_cinematic_universe_2",
   "slot": "title",
   "name": "Civilian",
   "mastery": true,
   "category": "marvel_cinematic_universe",
   "group": "Marvel Cinematic Universe",
   "level": 2,
   "target": 100,
   "goal": "Reach level 2 in Marvel Cinematic Universe (100 XP)."
  },
  {
   "id": "marvel_cinematic_universe_3",
   "slot": "title",
   "name": "S.H.I.E.L.D. Agent",
   "mastery": true,
   "category": "marvel_cinematic_universe",
   "group": "Marvel Cinematic Universe",
   "level": 3,
   "target": 300,
   "goal": "Reach level 3 in Marvel Cinematic Universe (300 XP)."
  },
  {
   "id": "marvel_cinematic_universe_5",
   "slot": "title",
   "name": "Avenger",
   "mastery": true,
   "category": "marvel_cinematic_universe",
   "group": "Marvel Cinematic Universe",
   "level": 5,
   "target": 1000,
   "goal": "Reach level 5 in Marvel Cinematic Universe (1,000 XP)."
  },
  {
   "id": "marvel_cinematic_universe_7",
   "slot": "title",
   "name": "Earth’s Mightiest",
   "mastery": true,
   "category": "marvel_cinematic_universe",
   "group": "Marvel Cinematic Universe",
   "level": 7,
   "target": 2100,
   "goal": "Reach level 7 in Marvel Cinematic Universe (2,100 XP)."
  },
  {
   "id": "marvel_cinematic_universe_10",
   "slot": "title",
   "name": "Multiverse Guardian",
   "mastery": true,
   "category": "marvel_cinematic_universe",
   "group": "Marvel Cinematic Universe",
   "level": 10,
   "target": 4500,
   "goal": "Reach level 10 in Marvel Cinematic Universe (4,500 XP)."
  },
  {
   "id": "star_wars_2",
   "slot": "title",
   "name": "Youngling",
   "mastery": true,
   "category": "star_wars",
   "group": "Star Wars",
   "level": 2,
   "target": 100,
   "goal": "Reach level 2 in Star Wars (100 XP)."
  },
  {
   "id": "star_wars_3",
   "slot": "title",
   "name": "Padawan",
   "mastery": true,
   "category": "star_wars",
   "group": "Star Wars",
   "level": 3,
   "target": 300,
   "goal": "Reach level 3 in Star Wars (300 XP)."
  },
  {
   "id": "star_wars_5",
   "slot": "title",
   "name": "Jedi Knight",
   "mastery": true,
   "category": "star_wars",
   "group": "Star Wars",
   "level": 5,
   "target": 1000,
   "goal": "Reach level 5 in Star Wars (1,000 XP)."
  },
  {
   "id": "star_wars_7",
   "slot": "title",
   "name": "Jedi Master",
   "mastery": true,
   "category": "star_wars",
   "group": "Star Wars",
   "level": 7,
   "target": 2100,
   "goal": "Reach level 7 in Star Wars (2,100 XP)."
  },
  {
   "id": "star_wars_10",
   "slot": "title",
   "name": "Grand Master",
   "mastery": true,
   "category": "star_wars",
   "group": "Star Wars",
   "level": 10,
   "target": 4500,
   "goal": "Reach level 10 in Star Wars (4,500 XP)."
  },
  {
   "id": "family_guy_2",
   "slot": "title",
   "name": "Quahog Tourist",
   "mastery": true,
   "category": "family_guy",
   "group": "Family Guy",
   "level": 2,
   "target": 100,
   "goal": "Reach level 2 in Family Guy (100 XP)."
  },
  {
   "id": "family_guy_3",
   "slot": "title",
   "name": "Clam Regular",
   "mastery": true,
   "category": "family_guy",
   "group": "Family Guy",
   "level": 3,
   "target": 300,
   "goal": "Reach level 3 in Family Guy (300 XP)."
  },
  {
   "id": "family_guy_5",
   "slot": "title",
   "name": "Griffin Neighbour",
   "mastery": true,
   "category": "family_guy",
   "group": "Family Guy",
   "level": 5,
   "target": 1000,
   "goal": "Reach level 5 in Family Guy (1,000 XP)."
  },
  {
   "id": "family_guy_7",
   "slot": "title",
   "name": "Cutaway King",
   "mastery": true,
   "category": "family_guy",
   "group": "Family Guy",
   "level": 7,
   "target": 2100,
   "goal": "Reach level 7 in Family Guy (2,100 XP)."
  },
  {
   "id": "family_guy_10",
   "slot": "title",
   "name": "Mayor of Quahog",
   "mastery": true,
   "category": "family_guy",
   "group": "Family Guy",
   "level": 10,
   "target": 4500,
   "goal": "Reach level 10 in Family Guy (4,500 XP)."
  },
  {
   "id": "ach_rookie",
   "slot": "title",
   "mastery": false,
   "group": "The Climb",
   "name": "Rookie Climber",
   "goal": "Clear step 4.",
   "target": 4
  },
  {
   "id": "ach_mountaineer",
   "slot": "title",
   "mastery": false,
   "group": "The Climb",
   "name": "Mountaineer",
   "goal": "Clear step 8.",
   "target": 8
  },
  {
   "id": "ach_banker",
   "slot": "title",
   "mastery": false,
   "group": "The Climb",
   "name": "The Banker",
   "goal": "Bank a prize in 10 games.",
   "target": 10
  },
  {
   "id": "ach_roller",
   "slot": "title",
   "mastery": false,
   "group": "The Climb",
   "name": "High Roller",
   "goal": "Play question 12 in 5 games. Banking first or leaving it blank does not count.",
   "target": 5
  },
  {
   "id": "ach_king",
   "slot": "title",
   "mastery": false,
   "group": "The Climb",
   "name": "King of the Mountain",
   "goal": "Reach the 100,000 summit.",
   "target": 1
  },
  {
   "id": "ach_clean",
   "slot": "title",
   "mastery": false,
   "group": "The Climb",
   "name": "No Assistance Required",
   "goal": "Summit without lifelines. Arming Second Chance counts as use.",
   "target": 1
  },
  {
   "id": "ach_safe",
   "slot": "title",
   "mastery": false,
   "group": "The Climb",
   "name": "Safe Hands",
   "goal": "Bank 50,000 after step 11.",
   "target": 1
  },
  {
   "id": "ach_near",
   "slot": "title",
   "mastery": false,
   "group": "The Climb",
   "name": "One Step Away",
   "goal": "Finish with a wrong answer on step 12.",
   "target": 1
  },
  {
   "id": "ach_unstoppable",
   "slot": "title",
   "mastery": false,
   "group": "The Climb",
   "name": "Unstoppable",
   "goal": "Summit 3 times in a row. Solo and team streaks count separately.",
   "target": 3
  },
  {
   "id": "ach_conqueror",
   "slot": "title",
   "mastery": false,
   "group": "The Climb",
   "name": "Conqueror",
   "goal": "Reach the summit 25 times.",
   "target": 25
  },
  {
   "id": "ach_quick",
   "slot": "title",
   "mastery": false,
   "group": "Party Rush",
   "name": "Quick off the Mark",
   "goal": "Earn Quick Draw in 5 multiplayer matches.",
   "target": 5
  },
  {
   "id": "ach_comeback",
   "slot": "title",
   "mastery": false,
   "group": "Party Rush",
   "name": "Against All Odds",
   "goal": "Finish round one alone in last place, then win the match outright.",
   "target": 1
  },
  {
   "id": "ach_perfect",
   "slot": "title",
   "mastery": false,
   "group": "Party Rush",
   "name": "Perfect Timing",
   "goal": "Get all 3 answers right in a multiplayer round.",
   "target": 1
  },
  {
   "id": "ach_roll",
   "slot": "title",
   "mastery": false,
   "group": "Party Rush",
   "name": "On a Roll",
   "goal": "Get 6 consecutive answers right in one multiplayer match.",
   "target": 6
  },
  {
   "id": "ach_enemy",
   "slot": "title",
   "mastery": false,
   "group": "Party Rush",
   "name": "Public Enemy No. 1",
   "goal": "Win 5 multiplayer matches outright in a row. A tie ends the streak.",
   "target": 5
  },
  {
   "id": "ach_boss",
   "slot": "title",
   "mastery": false,
   "group": "Party Rush",
   "name": "Pub Quiz Final Boss",
   "goal": "Win 100 multiplayer matches. Positive ties for first count.",
   "target": 100
  },
  {
   "id": "ach_google",
   "slot": "title",
   "mastery": false,
   "group": "Personal",
   "name": "The Human Google",
   "goal": "Get 100 hard answers right in modes that award category XP.",
   "target": 100
  },
  {
   "id": "ach_double",
   "slot": "title",
   "mastery": false,
   "group": "Personal",
   "name": "Daily Double",
   "goal": "Score 5/5 on your first eligible Daily on 2 consecutive UTC days.",
   "target": 2
  },
  {
   "id": "ach_jack",
   "slot": "title",
   "mastery": false,
   "group": "Personal",
   "name": "Jack of All Trades",
   "goal": "Reach level 3 in each of the original 16 categories.",
   "target": 16
  },
  {
   "id": "ach_wiki",
   "slot": "title",
   "mastery": false,
   "group": "Personal",
   "name": "Walking Wikipedia",
   "goal": "Reach level 5 in each of the original 16 categories.",
   "target": 16
  }
 ],
 "basics": [
  {
   "id": "mint",
   "slot": "colour",
   "name": "Mint",
   "price": 200,
   "base": true
  },
  {
   "id": "coral",
   "slot": "colour",
   "name": "Coral",
   "price": 200,
   "base": true
  },
  {
   "id": "violet",
   "slot": "colour",
   "name": "Violet",
   "price": 250,
   "base": true
  },
  {
   "id": "gold",
   "slot": "colour",
   "name": "Gold",
   "price": 300,
   "base": true
  },
  {
   "id": "midnight",
   "slot": "banner",
   "name": "Midnight",
   "price": 400,
   "base": true
  },
  {
   "id": "aurora",
   "slot": "banner",
   "name": "Aurora",
   "price": 550,
   "base": true
  },
  {
   "id": "galaxy",
   "slot": "banner",
   "name": "Galaxy",
   "price": 800,
   "base": true
  },
  {
   "id": "neon_rush",
   "slot": "plate",
   "name": "Neon Rush",
   "price": 500,
   "base": true
  },
  {
   "id": "arcade",
   "slot": "plate",
   "name": "Arcade",
   "price": 650,
   "base": true
  },
  {
   "id": "bronze",
   "slot": "frame",
   "name": "Bronze",
   "price": 500,
   "base": true
  },
  {
   "id": "royal_gold",
   "slot": "frame",
   "name": "Royal Gold",
   "price": 750,
   "base": true
  },
  {
   "id": "starlight",
   "slot": "frame",
   "name": "Starlight",
   "price": 1000,
   "base": true
  }
 ],
 "legacy": []
};
const paths={
  search:"M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0Zm-2 6 6 6",
  swap:"M3 7h17l-4-4m5 14H4l4 4",
  layers:"m2 7 10-5 10 5-10 5ZM2 12l10 5 10-5M2 17l10 5 10-5",
  list:"M8 5h13M8 12h13M8 19h13M3 5h.1M3 12h.1M3 19h.1",
  clock:"M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0Zm-10-6v6l4 2",
  music:"M9 17V5l12-2v12M9 17a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm12-2a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
  bag:"M4 7h16l2 14H2ZM8 10V6a4 4 0 1 1 8 0v4",
  star:"m12 2 3.1 6.5 7 .9-5.1 5 1.2 7L12 18l-6.2 3.4 1.2-7-5.1-5 7-.9Z",
  spark:"M10 3Q9 10 2 11q7 1 8 9 1-8 8-9-7-1-8-8Zm9-1v6m-3-3h6m-2 11v5m-2.5-2.5h5",
  check:"m4 12 5 5L20 6",x:"M5 5l14 14M5 19 19 5",next:"m9 5 7 7-7 7",prev:"m15 5-7 7 7 7",
  arrow:"M3 12h17m-7-7 7 7-7 7",back:"M21 12H4m7-7-7 7 7 7",down:"m5 9 7 7 7-7",
  lock:"M5 10h14v11H5z M8 10V7a4 4 0 1 1 8 0v3 M12 14v3",open:"M5 10h14v11H5z M8 10V7a4 4 0 1 1 8 0M12 14v3",
  portrait:"M12 22a10 10 0 1 1 0-20 10 10 0 1 1 0 20Zm0-10a3 3 0 1 1 0-6 3 3 0 1 1 0 6Zm-6 7q0-5 6-5t6 5",
  users:"M5 11a3 3 0 1 1 6 0 3 3 0 1 1-6 0Zm-3 9v-1q0-4 6-4t6 4v1m0-15a3.5 3.5 0 1 1 0 7m3 2q5 0 5 5v1",
  album:"M12 6Q8 3 2 5v15q6-2 10 1 4-3 10-1V5q-6-2-10 1Zm0 0v15",
  shop:"M4 11v10h16V11M2 8l2-5h16l2 5a3.3 3.3 0 0 1-6.6 0 3.4 3.4 0 0 1-6.8 0A3.3 3.3 0 0 1 2 8ZM10 21v-6h4v6",
  trophy:"M6 3h12v4q0 8-6 8T6 7Zm0 2H2q0 7 6 7m10-7h4q0 7-6 7m-4 3v5m-5 1h10",
  style:"M8 3a4 4 0 0 0 8 0l6 3-2 6-3-1v10H7V11l-3 1-2-6Z",
  tag:"M3 4h10l9 9-9 9-10-10ZM8 8h.1",
  pin:"M6 3h12l-1 3v4l3 4v1H4v-1l3-4V6ZM12 15v7",
  banner:"M4 22V3q5-2 9 0t8 0v12q-4 2-8 0t-9 0",plate:"M2 6h20v12H2ZM6 10h12M6 14h7",
  frame:"M12 22a10 10 0 1 1 0-20 10 10 0 1 1 0 20Zm0-4a6 6 0 1 1 0-12 6 6 0 0 1 0 12Z",
  colour:"M12 2Q4 11 4 15a8 7 0 1 0 16 0q0-4-8-13Zm-4 13q0 3 3 3",
  answer_effect:"m14 1-11 13h7l-1 9L21 9h-8Z",
  entrance:"M4 5h9m-11 7h18M4 19h9m2-13 6 6-6 6",
  victory:"M2 6 7 11 12 3l5 8 5-5-2 12H4Zm3 15h14",
  title:"M5 4h14v4m-14 0V4m7 0v16m-4 0h8",
  reset:"M4 4v6h6M4 10a8 8 0 1 1 1 7",settings:"M4 6h8m5 0h3M4 18h3m5 0h8M12 6a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0M7 18a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0",
  target:"M20 10a8.5 8.5 0 1 1-6-6m1 8a4 4 0 1 1-3-4m0 4 9-9m-4 0v4h4",
  grid:"M3 3h7v7H3zm11 0h7v7h-7zM3 14h7v7H3zm11 0h7v7h-7z",
  heart:"M12 21 3 12C-3 4 8-1 12 7c4-8 15-3 9 5Z",play:"M6 3v18l15-9Z",
  eye:"M2 12q10-16 20 0-10 16-20 0ZM9 12a3 3 0 1 1 6 0 3 3 0 1 1-6 0",
  gallery:"M7 5h14v16H7ZM3 17V2h14M11 17h6m-6-4h6",info:"M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 16v-5m0-4v.3",
  mountain:"M1 20 9 5l4 7 3-5 7 13Zm5-9 3 2 2-3",plus:"M5 12h14M12 5v14",
  sound:"M3 10v4m5-10v16M13 7v10m5-15v20m4-12v4"
};
function ico(name,solid=false){
  return `<svg class="ic" aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.1" stroke-linejoin="round" stroke-linecap="round" fill="${solid?"currentColor":"none"}"><path d="${paths[name]||paths.spark}"/></svg>`;
}
const coin='<svg class="ic coin" role="img" aria-label="Rush Coins" viewBox="0 0 24 24"><circle cx="12" cy="12" r="11" fill="#ed9825"/><circle cx="12" cy="11" r="10" fill="#ffdb4f" stroke="#fff0a1"/><path fill="#744411" d="m13 4-7 9h5l-2 6 9-10h-5l2-5z"/></svg>';
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
const num=n=>Number(n).toLocaleString("en-GB");
const cash=n=>`<span class="cash">${coin}${num(n)}</span>`;
const repeat=(n,fn)=>Array.from({length:n},(_,i)=>fn(i)).join("");

// Small vector studies of the catalogue briefs. These are local preview layers.
function scenicDetails(k,dark,light){
 const spires=(x,y,c)=>`<g transform="translate(${x} ${y})" fill="${c}">${repeat(7,i=>{
   const h=[72,115,91,178,91,115,72][i];
   return `<path d="M${i*29} 0v-${h}l12-34 12 34V0Z"/><path stroke="${light}" stroke-width="6" d="M${12+i*29} -${h-8}v22"/>`;
 })}</g>`;
 if(k==="sharky")return repeat(19,i=>`<path d="M${i*62} 452q9-46 1-88m4 47-24-25v-10m24 19 19-19v-15" stroke="${i%2?"#f78d94":"#43cecc"}" stroke-width="11" fill="none" stroke-linecap="round" transform="translate(0 ${i*23%58})"/>`)+
  '<g transform="translate(903 122) rotate(23)" stroke="#4e224f" fill="#112348" stroke-width="7"><path d="M0 0h34q-5 39-34 4ZM49 0h34q-5 39-34 4ZM33 4h15"/><path stroke="#66efff" d="M9 11l4-5m47 6 4-6"/></g>';
 if(k==="raccoon_bandit")return '<path d="M0 421V364L108 287l146 86 204-39 200 46 259-98 16 6v-34h35v47l112 33v106H0Z" fill="#141632"/><path d="M952 254q-93-19-65-91" stroke="#787084" stroke-width="32" fill="none" stroke-linecap="round"/><path d="M952 254q-93-19-65-91" stroke="#221833" stroke-width="32" fill="none" stroke-dasharray="19 16"/>';
 if(k==="medusa")return '<path fill="#242946" d="M384 99l201-69 247 63-67 6-190-51-132 51z"/>'+repeat(5,i=>`<g transform="translate(${460+i*113} 279)" fill="#806f82"><circle cy="-28" r="10"/><path d="M-8-16h16l10 56h-36zM-21 40h42v9h-42z"/><path d="M-9-12l-13-19m27 21 12-20" stroke="#806f82" stroke-width="7"/></g>`);
 if(k==="anubis")return `<path d="M0 305q360-34 736 19t359-32v148H0Z" fill="#111d46"/>${repeat(25,i=>`<path d="M${i*319%1030} ${341+i*43%96}h${18+i*33%120}" stroke="#66bcf4" stroke-width="3" opacity=".37"/>`)}<g transform="translate(774 212)" fill="#ffcd6f"><path d="M0 62q140 109 270-10-21 81-127 82T0 62"/><path d="M133 81V-38l-88 105zM144-2l53 71-53 7z"/><path d="M100 96h52V67h31v39h-83z"/></g>`;
 if(k==="poseidon")return spires(409,380,dark)+spires(808,385,dark)+'<path fill="#153863" opacity=".8" d="M713 64q107-71 214 21l79-8 32-39-5 44 34 38-56-17q-182 68-298 0-21-24 0-39"/>';
 if(k==="the_lich")return spires(771,307,"#170b27")+repeat(17,i=>`<path transform="translate(${(i*233)%1110} ${398+i*23%80})" d="M-12 0l8-64-14-38 21 19 36-46-28 53L9-50l38-13-39 25L12 0Z" fill="#150c30"/>`);
 if(k==="cyber_ronin")return `<path d="M0 4Q550 240 1080 8" stroke="#240f39" fill="none" stroke-width="5"/>${repeat(14,i=>`<g transform="translate(${30+i*79} ${29+(1-Math.pow((i-6.5)/6.5,2))*109})"><rect x="-16" width="32" height="39" rx="12" fill="#ff6e72" stroke="#ac2052" stroke-width="4"/><path d="M-9 0h20m-20 40h20" stroke-width="6" stroke="#282048"/><path d="M0 9v20" stroke="#ffd784" stroke-width="6"/></g>`)}${repeat(58,i=>`<path d="M${i*133%1080} ${i*117%412}l-12 36" stroke="#c0caff" stroke-width="2" opacity=".42"/>`)}`;
 return "";
}
function customRim(k){
 if(!["sharky","raccoon_bandit","medusa","anubis","poseidon","the_lich","cyber_ronin"].includes(k))return "";
 const ring=(colour,w,r=51)=>`<circle cx="60" cy="60" r="${r}" fill="none" stroke-width="${w}" stroke="${colour}"/>`;
 const rotate=(n,draw)=>repeat(n,i=>`<g transform="rotate(${i*360/n} 60 60)">${draw(i)}</g>`);
 const gem=(x,y,c)=>`<path transform="translate(${x} ${y})" d="M0-8l8 6-8 10-8-10Z" fill="${c}" stroke="#33173e" stroke-width="1.4"/>`;
 let body=ring("#0d1330",13);
 if(k==="sharky")return body+ring("#bd645f",10)+rotate(26,i=>`<path d="M53 6Q60 2 67 6L60 ${i%2?16:21}Z" stroke="#713a45" fill="${i===11?"#ffc03d":"#fff4d7"}" stroke-width="1.2"/>`);
 if(k==="raccoon_bandit")return body+ring("#95a4c5",9)+ring("#4f5579",6)+rotate(8,()=>'<circle cx="60" cy="9" r="2.4" fill="#111737"/><path stroke="#ff4857" d="M34 15l35-5m-28 6 30-12" stroke-width="1.5"/>')+gem(60,110,"#ffc85c");
 if(k==="medusa")return body+ring("#cea347",10)+rotate(22,()=>'<path d="M54 9v-3h9v6h-6V9h4" stroke="#29473f" stroke-width="2" fill="none"/>')+'<path d="M10 73Q-1 14 51 13M110 73Q121 14 69 13" stroke="#2bb381" fill="none" stroke-width="6"/>'+[49,71].map(x=>`<ellipse cx="${x}" cy="12" rx="8" ry="6" fill="#3bcd92" stroke="#135548"/><circle cx="${x}" cy="10" r="2" fill="#ffd561"/>`).join("");
 if(k==="anubis")return body+ring("#ebbb57",10)+ring("#137eba",6)+rotate(18,()=>'<path stroke="#ffce6b" stroke-width="2" d="M60 5v9"/>')+'<path fill="#1f5dad" stroke="#fbe18b" stroke-width="2" d="M59 9 22 8l17 10 20-2 22 2L98 8Z"/><ellipse cx="60" cy="10" rx="9" ry="11" fill="#0f4169" stroke="#ffd65e" stroke-width="3"/>'+gem(60,10,"#33e6d2");
 if(k==="poseidon")return body+ring("#b77d44",9)+ring("#6bcbbb",4)+rotate(12,()=>'<circle cx="60" cy="9" r="3.5" fill="#fff5d2" stroke="#a35f3c"/>')+'<path fill="#f9c35c" stroke="#6c422f" d="m39 4 15 8 6-15 6 15 15-8-9 16H48Z"/>'+gem(60,14,"#61eeff");
 if(k==="the_lich")return body+ring("#8244c1",6)+rotate(8,()=>'<path d="m52 2 8 8 9-8-9 17Z" fill="#3e3957" stroke="#b4a2e9" stroke-width="1.3"/>')+gem(60,12,"#dc86ff")+gem(60,110,"#dc86ff");
 return body+rotate(14,()=>'<path d="M48 4h22l3 7-20 5Z" fill="#cf3958" stroke="#341f43" stroke-width="2"/><path d="M53 7h15" stroke="#ff9a7f" stroke-width="2"/>')+'<path d="M40-2Q60 18 80-2Q60 35 40-2" fill="#ffe186" stroke="#872345"/>';
}
function effectIcon(k){
 const d={
 sharky:"M50 10a40 40 0 1 0 40 40L71 54 76 37 59 40 65 22Z M20 50q3-15 16-17",
 raccoon_bandit:"M18 18h64v64H18zM72 50a22 22 0 1 1-44 0 22 22 0 1 1 44 0ZM50 28v11m11 11h11M50 61v11M28 50h11",
 medusa:"M12 51 34 74 88 18M44 17 53 42 39 51 52 83",
 anubis:"M50 13v68M27 84h46M14 26h72M26 27 10 57h32zm48 0L58 57h32z",
 poseidon:"M50 10v80m-9-68L50 8l9 14M16 27q0 38 34 38t34-38M7 39l9-15 10 15m48 0 10-15 9 15",
 the_lich:"M50 8 76 48 50 90 24 48ZM50 8 42 48 51 89 61 48 50 8M25 48h50",
 cyber_ronin:"M26 53Q-1 13 42 29 50-7 64 24 100 7 79 48M26 70Q34 99 54 76 93 98 77 61M11 87 90 14"
 }[k];
 return d?`<svg class="effectIcon" viewBox="0 0 100 100" stroke="${accent(k)}" fill="none" stroke-width="7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`:ico("spark");
}
function entryEffect(k){
 if(!k)return "";
 if(k==="dj_capybara")return '<i class="record"></i>';
 if(k==="anubis"||k==="poseidon")return '<i class="gate"></i><i class="gate other"></i>';
 if(k==="sharky")return '<i class="fin"></i>';
 if(k==="cyber_ronin")return '<i class="streaks"></i>';
 return "";
}
function victoryEffect(k){
 if(k==="dj_capybara")return '<i class="lights"></i>';
 if(k==="raccoon_bandit")return '<i class="rope">'+ico("trophy",true)+'</i>';
 if(k==="the_lich")return '<i class="souls">'+repeat(6,()=>effectIcon(k))+'</i>';
 if(k==="poseidon"||k==="medusa")return `<i class="winSeal ${k}">${effectIcon(k)}</i>`;
 return "";
}

// Illustrated scenery uses fixed local geometry. Portraits always come from the five original sheets.
const palettes={
 tartan_terror:["#2e307e","#fa7d75","#ffd373","#321e53","#ffbc62"],
 dj_capybara:["#150d58","#6728ad","#ed4dcd","#181046","#62efff"],
 the_void:["#080932","#26156b","#874cf7","#0a0624","#d1a1ff"],
 sharky:["#153a89","#1599bc","#80f1cd","#062856","#4aeee0"],
 raccoon_bandit:["#151332","#543777","#f49a76","#121433","#ffd574"],
 medusa:["#1c235d","#654386","#fcbf76","#112943","#61e0aa"],
 anubis:["#0c1643","#1c4381","#d69856","#141733","#f0c56e"],
 poseidon:["#13155d","#2261b5","#62f2da","#061c41","#66e6fd"],
 the_lich:["#1a103b","#4e268a","#b975fa","#150d31","#db93fb"],
 cyber_ronin:["#161144","#6a276e","#fe655c","#130f37","#ff8599"],
 midnight:["#121638","#202755","#596399","#0a1735","#8fa3ff"],
 aurora:["#0f2342","#296b75","#64edb2","#0c1e44","#7bf1dc"],
 galaxy:["#211145","#3a248a","#e179ed","#150e3a","#f9a1fb"]
};
const defaultThemes={scottish:"tartan_terror",animals:"sharky",comedy:"dj_capybara",mythology_fantasy:"medusa",prestige:"the_void"};
const theme=p=>p?(suit(p.id)?.id||defaultThemes[p.collection]):"midnight";
const accent=key=>(palettes[key]||palettes.midnight)[4];
const star=(x,y,r,c)=>`<path transform="translate(${x} ${y}) scale(${r})" fill="${c}" d="M0-1Q.1 0 .72 0Q.1 0 0 1Q-.1 0-.72 0Q-.1 0 0-1"/>`;
const scatter=(n,x,y,w,h)=>repeat(n,i=>`<circle cx="${x+((i+1)*79+i*i*11)%w}" cy="${y+(i*31+i*i*17)%h}" r="${i%6===0?1.8:.96}" fill="white" opacity="${.3+i%5*.12}"/>`);
function landscape(kind){
 const [sky,mid,light,night,glow]=palettes[kind]||palettes.midnight;
 const gradients=`<defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="${sky}"/><stop offset=".54" stop-color="${mid}"/><stop offset=".76" stop-color="${light}"/><stop offset="1" stop-color="${night}"/></linearGradient>
 <radialGradient id="haze"><stop stop-color="${light}"/><stop offset="1" stop-color="${light}" stop-opacity="0"/></radialGradient>
 <linearGradient id="sun" x2="0" y2="1"><stop stop-color="#fffde1"/><stop offset="1" stop-color="${light}"/></linearGradient>
 <linearGradient id="earth" x2="0" y2="1"><stop stop-color="${mid}"/><stop offset=".8" stop-color="${night}"/></linearGradient></defs>`;
 const sun=`<ellipse cx="637" cy="226" rx="420" ry="270" fill="url(#haze)"/><circle cx="637" cy="218" r="86" fill="url(#sun)"/>`;
 const ground=`<path d="M0 298 174 94 296 212 372 174 478 267 556 204 645 278 736 221 778 244 863 147 979 234 1080 152V440H0Z" fill="${mid}" opacity=".86"/>
 <path d="m481 268 75-64-13 39-17-2-8 19zm285-10 97-111-22 51-13-5-12 25-24 3zM372 174l44 78-33-21-20 4-32-33z" fill="${light}" opacity=".65"/>
 <path d="M0 235 126 127 218 229 276 189 391 283 466 249 552 289 661 271 733 324 805 267 883 236 971 257 1080 187V440H0Z" fill="${night}" opacity=".53"/>
 <path fill="${night}" opacity=".64" d="M0 290Q201 236 389 312T730 328Q956 279 1080 234V440H0Z"/>
 <path d="M0 351Q310 257 602 387L1080 312V440H0Z" fill="url(#earth)"/>`;
 const hill=`<path fill="${night}" d="M0 345Q183 292 321 360T653 372C761 311 866 322 954 253L1080 231V440H0Z"/>
 <path fill="#16112c" opacity=".5" d="M0 370Q253 290 518 424T1080 340V440H0Z"/>`;
 const city=repeat(32,i=>{
   const x=i*36,h=60+(i*79%123);
   return `<g transform="translate(${x} ${365-h})"><path fill="${i%2?night:sky}" d="M0 0h7v-10h16V0h10v${h}H0Z"/><path d="M0 0h30" stroke="${glow}" stroke-width="3"/>${repeat(Math.floor(h/14),j=>`<path d="M5 ${j*13+8}h8m6 0h6" opacity="${j%3?.42:.15}" stroke="${(j+i)%2?glow:light}" stroke-width="5"/>`)}</g>`;
 });
 const clouds=`<g fill="#ffd6ad" opacity=".44"><path d="M394 156l108-11 53 5 28 6-98 4zm264 26 61-9 48 9 49 4-113 2zm104-88 98-5 16-11 46 9 67 6zm-336 5 80-11 40 10zM972 153l59-16 67 18z"/><path d="M530 184h125l-103 5zm58-57 24-6 99 9z"/></g>`;
 let art=sun+ground+hill;
 if(kind==="tartan_terror"){
   const castle=`<g transform="translate(914 139)" fill="#2c1d47"><path d="M0 138v-53h7V73h8v11h6V44h-5V28h7v6h7V24h7v9h6V18h9v73h10V71h15v-9h9v-6h8v59z"/><path d="M59 99V52l13-23 13 23v44z"/><path d="M72 29V3l23 6-21 8" stroke="#302047" stroke-width="3"/><path fill="#ffbe66" d="M31 49h4v10h-4zm0 22h4v7h-4zm37-13h4v9h-4z"/></g>`;
   const birds=repeat(7,i=>`<path stroke="#473053" fill="none" stroke-width="2" d="M${480+i*30} ${133+i*63%68}q5-3 9 3 5-7 12-7"/>`);
   const trees=repeat(22,i=>`<path transform="translate(${816+i*13} ${326-i*3.9+9*(i%3)}) scale(${.45+i%5*.16})" fill="#24173d" d="M0 0h-15l9-16h-6l10-20h-5L0-54l8 20H4l9 17H7L16 0Z"/>`);
   const heather=repeat(112,i=>`<path d="M${(i*47)%1120} ${408+(i*13)%43-Math.floor((i*47)%1120/54)}l3-${6+i%19}" stroke="${["#793e91","#4c2f70","#b74888","#543080"][i%4]}" stroke-width="${3+i%5}" stroke-linecap="round"/>`);
   art=sun+clouds+ground+birds+castle+trees+hill+heather;
 }else if(kind==="the_void"||kind==="galaxy"){
   art=`<rect width="1080" height="440" fill="${sky}"/><ellipse cx="680" cy="200" rx="570" ry="315" fill="url(#haze)" opacity=".65"/>${scatter(186,0,0,1080,440)}<g transform="translate(689 216) rotate(-19)">
    ${repeat(18,i=>`<ellipse rx="${240+i*17}" ry="${72+i*6}" fill="none" stroke="${i%2?glow:"#ad76ff"}" stroke-width="${1+i%3}" opacity="${.52-.025*i}"/>`)}
    <circle r="136" fill="#0d062b" stroke="#faf4ff" stroke-width="9"/><circle r="146" fill="none" stroke="#dc98ff" stroke-width="6"/>
    <path d="M-550 31Q0-48 550 34Q0-19-550 31" fill="#fff3f1"/>
    <ellipse rx="520" ry="48" fill="none" stroke="#fea4fe" stroke-width="6"/><ellipse rx="460" ry="42" fill="none" stroke="white" stroke-width="3"/></g>
    ${repeat(26,i=>star(i*67%1070,i*179%435,4+i%7,"#fff2d4"))}`;
 }else if(kind==="dj_capybara"||kind==="cyber_ronin"||kind==="raccoon_bandit"){
   art=sun+`<path d="M470-20 820 350 537-20M1050-20 540 350 974-20M230-15 650 318 302-10" fill="${glow}" opacity=".22"/><path d="M20-30 710 345M800-50 480 345M1110 30 600 345" fill="none" stroke="${glow}" opacity=".67" stroke-width="4"/>${city}
    <path fill="${night}" d="M0 342h1080v98H0z"/><g stroke="${light}" fill="none" opacity=".55">${repeat(15,i=>`<path d="M${i*90} 342l${(i-7)*50} 98"/>`)}
    <path d="M0 362h1080M0 390h1080M0 428h1080"/></g><path d="M0 342h1080" stroke="${glow}" stroke-width="6"/>`;
   if(kind==="dj_capybara")art+=repeat(74,i=>`<rect x="${i*15}" y="${440-(i*57%70)}" width="11" height="75" fill="${i%3?glow:light}" opacity=".5"/>`);
 }else if(kind==="sharky"||kind==="poseidon"){
   art=`<ellipse cx="600" cy="0" rx="600" ry="460" fill="url(#haze)" opacity=".9"/><path d="M300 0 140 440 440 0M470 0 420 380 540 0M720 0 540 440 880 0M930 0 780 440 970 0" fill="#aeffff" opacity=".2"/>${scatter(63,0,0,1080,400)}${hill}
   ${repeat(32,i=>`<circle cx="${i*89%1060}" cy="${i*47%388}" r="${i%11+1}" fill="none" stroke="#beffff" stroke-width="2" opacity=".52"/>`)}
   ${repeat(14,i=>`<path fill="${night}" opacity=".74" transform="translate(${i*61%530+505} ${i*79%210+83}) scale(${.44+i%4*.14})" d="M0 0Q28-24 60 0 32 22 0 0l-12 8v-18Z"/>`)}`;
 }else if(["medusa","anubis","the_lich"].includes(kind)){
   art=sun+ground+`<g fill="${night}">${repeat(8,i=>`<path transform="translate(${446+82*i} ${98+i*21%67})" d="M0 0h56v16H45v221h11v12H0v-12h10V16H0Z"/>`)}</g>${hill}`;
 }
 art+=scenicDetails(kind,night,glow);
 return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 440" preserveAspectRatio="xMidYMid slice">${gradients}<rect width="1080" height="440" fill="url(#sky)"/>${scatter(55,0,0,1080,152)}${art}</svg>`;
}
const scenery=document.createElement("style");
scenery.textContent=Object.keys(palettes).map(k=>`[data-sky="${k}"]{background-image:url("data:image/svg+xml,${encodeURIComponent(landscape(k))}");--accent:${accent(k)}}`).join("");
document.head.append(scenery);
function portrait(p,cl=""){
 if(p?.source==="battle"){
  if(p.id==="portrait_medusa_marble")return `<span aria-hidden="true" class="portrait marbleOracle ${cl}"></span>`;
  return `<span aria-hidden="true" class="portrait ${cl}" style="background:url(art/champions/${p.image}) center/contain no-repeat"></span>`;
 }
 if(!p)return `<span class="portrait initials ${cl}" aria-hidden="true">${esc(Array.from(alias).slice(0,2).join("").toUpperCase())}</span>`;
 return `<span aria-hidden="true" class="portrait ${cl}" data-sheet="${p.collection}" style="background-position:${p.cell%3*50}% ${Math.floor(p.cell/3)*100}%"></span>`;
}
function rim(i){
 if(!i)return "";
 const k=i.collection||i.id;
 const ring=(r,stroke,w,attr="")=>`<circle r="${r}" cx="60" cy="60" fill="none" stroke="${stroke}" stroke-width="${w}" ${attr}/>`;
 let art="";
 if(k==="tartan_terror"){
   art=ring(51,"#340e28",11)+ring(51,"#ce324b",9)+ring(51,"#123d46",9,'stroke-dasharray="6 9"')+ring(51,"#10162b",9,'stroke-dasharray="2 5"')+ring(51,"#d39c3d",9,'stroke-dasharray=".8 14"')+ring(50,"#f8b25c",.75)+ring(54.5,"#f0bd6e",1.4)+ring(46.5,"#cca253",1.3)+
    '<g class="brass"><circle cx="91" cy="103" r="11" fill="#a35b26" stroke="#4c2213"/><circle cx="91" cy="102" r="9.6" fill="#ffd97e" stroke="#fda83d"/><path d="M86 100l2-4 2 2 2-4 1 4 3-2-1 5-4 3 1 5h-2v-5z" fill="#894614"/></g>';
 }else if(k==="dj_capybara"){
   art=ring(51,"#140c36",10)+repeat(36,j=>`<path transform="rotate(${j*10} 60 60)" d="M60 13V${7-j*37%7}" stroke="${["#ff85e5","#58efff","#a996ff"][j%3]}" stroke-width="4.5"/>`)+
    '<path d="M13 57a47 47 0 0 1 94 0" stroke="#d0caff" stroke-width="4" fill="none"/><rect x="3" y="42" width="14" height="31" rx="7" fill="#5943ab" stroke="#44f2ff" stroke-width="4"/><rect x="103" y="42" width="14" height="31" rx="7" fill="#813a98" stroke="#ff84e2" stroke-width="4"/>';
 }else if(k==="the_void"){
   art=ring(50,"#853ffd",7)+ring(51,"#edc0ff",2)+'<g transform="rotate(-24 60 64)" fill="none"><ellipse cx="60" cy="68" rx="64" ry="19" stroke="#ac78ff" stroke-width="4"/><ellipse cx="60" cy="68" rx="67" ry="16" stroke="#fffbcb" stroke-width="1.6"/></g>'+star(106,27,9,"white")+star(21,94,7,"white");
 }else{
   const col=({bronze:"#ec9358",royal_gold:"#ffd35a",starlight:"#abccff"})[k]||accent(k);
   art=ring(51,"#251832",9)+ring(51,col,6)+ring(51,"white",1.6,'stroke-dasharray="6 9"')+star(60,9,10,"#fff6b3");
 }
 return `<svg viewBox="0 0 120 120" class="rim" aria-hidden="true">${customRim(k)||art}</svg>`;
}
function face(p,f,cl=""){
 return `<span class="face ${cl}" style="--glow:${accent(theme(p))}">${portrait(p)}${rim(f)}</span>`;
}
function stamp(k){
 if(k==="tartan_terror")return '<span class="paw" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>';
 if(k==="dj_capybara")return '<span class="equaliser">'+repeat(9,i=>`<i style="--h:${25+i*53%75}%;--n:${i}"></i>`)+'</span>';
 if(k==="the_void")return '<span class="orbit"></span>';
 return effectIcon(k);
}

const groups={animals:"Animals",scottish:"Scotland",mythology_fantasy:"Myth & fantasy",comedy:"Comedy",prestige:"Prestige"};
const slots={portrait:"Characters",frame:"Frames",banner:"Banners",plate:"Nameplates",colour:"Name colours",title:"Titles",answer_effect:"Answer effects",entrance:"Entrances",victory:"Victories"};
const type={portrait:"Character",frame:"Avatar frame",banner:"Profile banner",plate:"Nameplate",colour:"Name colour",title:"Title",answer_effect:"Correct answer",entrance:"Lobby entrance",victory:"Victory"};
const scenes={profile:"Profile",lobby:"Lobby",board:"Scoreboard",answer:"Correct answer",win:"Victory"};
const tId="portrait_tartan_terror",djId="portrait_dj_capybara",vId="portrait_the_void";
const people=DB.portraits,sets=DB.collections,goods=sets.flatMap(s=>s.pieces),titles=DB.titles;
const everything=[...people,...goods,...DB.basics,...DB.legacy,...titles];
const index=new Map(everything.map(i=>[i.id,i]));
// A public profile can display an earned champion without loading the owner's private collection.
// Champion portraits are rewards. Keep legacy shop IDs and ownership separate.
const championRoster=[
 {category:"geography",topic:"Geography",icon:"globe",champion:"Pangaea",
  base:["portrait_pangaea","Pangaea","portrait.webp"],variant:["portrait_pangaea_caldera","Caldera","pangaea-caldera.webp"]},
 {category:"mythology",topic:"Mythology",icon:"thunderbolt",champion:"Medusa",
  base:["portrait_medusa_jade","Jade Viper","medusa-jade.webp"],variant:["portrait_medusa_marble","Marble Oracle","medusa-marble.webp","medusa-marble-small.webp"]},
 {category:"art_literature",topic:"Art & Literature",icon:"palette_book",champion:"Folio",scene:"folio-scene.webp",
  base:["portrait_folio","Folio","folio.webp"],variant:["portrait_folio_midnight","Midnight Edition","folio-5.webp"]},
 {category:"technology",topic:"Technology",icon:"cpu",champion:"Cyber Ronin",scene:"ronin-scene.webp",
  base:["portrait_ronin_core","Cyber Ronin","ronin.webp"],variant:["portrait_ronin_overclock","Overclock","ronin-5.webp"]},
 {category:"history",topic:"History",icon:"landmark",champion:"Dr Flint",scene:"flint-scene.webp",
  base:["portrait_dr_flint","Dr Flint","flint.webp"],variant:["portrait_flint_sun_vault","Sun Vault","flint-5.webp"]},
 {category:"science",topic:"Science",icon:"flask",champion:"Plague Doctor",scene:"doctor-scene.webp",
  base:["portrait_doctor_core","Plague Doctor","doctor.webp"],variant:["portrait_doctor_elixir","Elixir","doctor-5.webp"]},
];
for(const {base,variant,category,topic,icon,champion,scene} of championRoster){
 for(const [id,name,image,thumbnail] of [base,variant]){
  const quiz=id===variant[0];
  const goal=quiz?"Reach "+topic+" Level 5 and score at least 6/7 in the "+name+" quiz.":
   "Reach "+topic+" Level 2 and defeat "+champion+(champion===name?" in a boss battle.":" to unlock "+name+".");
  index.set(id,{id,name,image,thumbnail,category,topic,icon,champion,scene,goal,slot:"portrait",collection:"champions",
   achievement:topic+" champion",rarity:"Champion",source:"battle",purchasable:false,rule:{kind:quiz?"quiz":"battle"}});
 }
}
const item=id=>index.get(id);
const suit=id=>sets.find(c=>c.portrait_id===id);
const bySlot=(c,slot)=>c?.pieces.find(i=>i.slot===slot);
const ordered=[...new Set([tId,djId,vId,...sets.map(c=>c.portrait_id),...people.map(p=>p.id)])].map(item);
let alias,owned,masteryXP,counts
const has=id=>!id||owned.has(id)
function setup(data){
 alias=data.alias
 owned=new Set(data.owned)
 counts=data.counts
 masteryXP=data.xp
}
function progress(i){
 if(i.source==="battle")return [Number(has(i.id)),1,"victory"];
 if(i.slot==="portrait"&&i.rule.kind==="title")return progress(item(i.rule.ids[0]));
 if(i.slot==="portrait"&&i.rule.kind==="all_titles")return [i.rule.ids.filter(has).length,i.rule.ids.length,"titles"];
 const target=i.target||i.rule?.target||1;
 const units={portrait_solar_eclipse:"days",portrait_raccoon_bandit:"coins earned",portrait_sharky:"duels",
   ach_google:"hard answers",ach_jack:"categories",ach_wiki:"categories",ach_roll:"in a row",ach_mountaineer:"steps"};
 const current=i.mastery?masteryXP[i.category]:counts[i.id];
 return [has(i.id)?target:Math.min(current||0,target),target,i.mastery?"XP":units[i.id]||""];
}
const basics={mint:"#70f6d4",coral:"#ff929b",gold:"#ffdb65",violet:"#c6a2ff",neon_rush:"#73f4eb",arcade:"#ff8bed"};
const swatch=i=>basics[i?.id]||accent(i?.collection);
function plate(look,name=alias){
  const pl=item(look.plate),colour=item(look.colour);
  const design=pl?.slot==="plate" ? ` data-rush-plate="${pl.id}"` : "";
  const ink=colour?.slot==="colour" ? ` data-rush-colour="${colour.id}"` : "";
  return `<span class="idplate"${design}${ink}>${esc(name)}</span>`;
}
function illustration(i){
  const key=i.collection||i.id,k=swatch(i);
  let art="";
  switch(i.slot){
    case "plate":art=plate({plate:i.id});break;
    case "frame":art=rim(i);break;
    case "banner":art=`<span class="miniSky" data-sky="${key}"></span>`;break;
    case "answer_effect":art=stamp(key);break;
    case "entrance":art=`<span class="dash">${ico("entrance")}${portrait(item(i.requires_owned_portrait))}</span>`;break;
    case "victory":art=ico("victory",true)+ico("spark");break;
    case "colour":art='<b>Aa</b>';break;
    case "title":art=ico(i.mastery?"star":"trophy");break;
  }
  return `<span class="art ${i.slot}" style="--shine:${k}">${art}</span>`;
}
function special(k){
  return `<div class="burst ${k||""}">${repeat(16,i=>`<i style="--a:${i*22.5}deg;--r:${70+(i*57%65)}px;--shine:${[accent(k),"#ffe49c","#fff","#ffa1e8"][i%4]}">${ico("spark")}</i>`)}</div>`;
}
function simulateScene(look,where,cl=""){
  const p=item(look.portrait),f=item(look.frame),bg=item(look.banner);
  const sky=bg?.collection||bg?.id||"midnight";
  const answer=item(look.answer_effect)?.collection,entrance=item(look.entrance)?.collection,win=item(look.victory)?.collection;
  const player=face(p,f),playerTag=plate(look);
  const title=item(look.title);
  const id=`<span class="playerID">${playerTag}${title?`<span class="myTitle">${ico(title.mastery?"star":"trophy",true)}${esc(title.name)}</span>`:""}</span>`;
  const companion=(id,n,v="")=>`<span class="peer">${face(item(id))}<strong>${n}</strong>${v}</span>`;
  let body=player+id;
  if(where==="lobby"){
    const dog=entrance==="tartan_terror"?`<div class="scottie">${portrait(item(tId))}</div>`:entryEffect(entrance);
    body=`<div class="overline">${ico("users")} Party Rush · Lobby</div><div class="seats">
      ${companion(Object.hasOwn(counts,"portrait_pangaea")?"portrait_pangaea":"portrait_wee_nessie","Cam")}<div class="seat ${entrance||""}">${dog}${player}${id}</div>${companion(Object.hasOwn(counts,"portrait_pangaea")?null:"portrait_sharky","Sam")}
      </div>`;
  }
  if(where==="board"){
    body=`<div class="overline">${ico("trophy")} Standings</div><div class="scores">
        ${companion(Object.hasOwn(counts,"portrait_pangaea")?"portrait_pangaea":"portrait_wee_nessie","Cam","1,320")}<div class="peer me">${player}${id}<b>1,250</b></div>${companion(Object.hasOwn(counts,"portrait_pangaea")?null:"portrait_sharky","Sam","1,080")}
      </div>`;
  }
  if(where==="answer"){
    body=`<div class="overline">${ico("check")} Correct answer</div><div class="solution">Edinburgh ${answer?`<div class="hit ${answer}">${stamp(answer)}${answer==="dj_capybara"?ico("music"):""}</div>`:""}</div>
      <div class="answered">${player}${id}</div>`;
  }
  if(where==="win"){
    body=`<div class="overline">${ico("victory",true)} Winner</div>${win?special(win)+victoryEffect(win):""}${win==="dj_capybara"?'<div class="disco"></div>':""}${body}`;
  }
  return `<div data-sky="${sky}" class="stage ${where} ${cl}" role="group" aria-label="${scenes[where]} preview, ${p?.name||"Discord initials"}">${body}</div>`;
}

window.CollectionArt={DB,championRoster,ico,coin,esc,num,cash,portrait,face,rim,stamp,accent,theme,plate,illustration,simulateScene,special,swatch,groups,slots,type,item,suit,bySlot,ordered,people,titles,goods,sets,progress,setup}
})();
