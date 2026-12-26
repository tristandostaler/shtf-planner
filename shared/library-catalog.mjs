// What the Library page suggests to download. Ported to the Android app as LibraryCatalog.kt: change both.
//
// `kiwix` items are looked up by name in the public Kiwix catalog when they are chosen, because the file names carry a
// date and old ones disappear. `mb` is the size when this list was made (December 2026), to help choosing.
// Everything here is free to download from its publisher; nothing is bundled with Ready.

export const LIBRARY_CATEGORIES = ['Medical', 'Water & sanitation', 'Food & garden', 'Shelter & repair', 'Power & radio', 'Navigation & survival', 'Preparedness', 'Reference', 'School & kids', 'Stories & games', 'Other'];

/** @typedef {{ key: string, title: string, about: string, category: string, icon: string, kiwix?: string, flavour?: string, url?: string, mb?: number, lang?: string }} Suggestion */

/** @type {Suggestion[]} */
export const SUGGESTIONS = [
  { key: 'wikimed', kiwix: 'wikipedia_en_medicine', flavour: 'maxi', mb: 1860, category: 'Medical', icon: '⚕️', title: 'WikiMed Medical Encyclopedia', about: 'All the medical articles of Wikipedia, with pictures: illnesses, drugs, anatomy.' },
  { key: 'wikimed_mini', kiwix: 'wikipedia_en_medicine', flavour: 'mini', mb: 175, category: 'Medical', icon: '⚕️', title: 'WikiMed, short version', about: 'Only the introduction of each medical article, without pictures. Fits on any phone.' },
  { key: 'wikimed_fr', kiwix: 'wikipedia_fr_medicine', flavour: 'maxi', mb: 860, lang: 'fr', category: 'Medical', icon: '⚕️', title: 'WikiMed (français)', about: 'Les articles médicaux de Wikipédia, avec images.' },
  { key: 'field_medicine', kiwix: 'zimgit-medicine_en', mb: 70, category: 'Medical', icon: '🩹', title: 'Field and emergency medicine', about: 'A small collection of books for places without a doctor nearby.' },
  { key: 'nhs_medicines', kiwix: 'nhs.uk_en_medicines', mb: 15, category: 'Medical', icon: '💊', title: 'NHS Medicines A to Z', about: 'How common medicines work, how and when to take them, side effects. From the UK health service.' },
  { key: 'military_medicine', kiwix: 'irp.fas.org_en_military-medicine', mb: 65, category: 'Medical', icon: '🎖️', title: 'Military medicine manuals', about: 'Field manuals for medics and corpsmen. Written for trained people.' },
  { key: 'water_library', kiwix: 'zimgit-water_en', mb: 21, category: 'Water & sanitation', icon: '💧', title: 'Water Treatment Library', about: 'Seven documents on finding, treating and storing water.' },
  { key: 'food_water', url: 'https://www.fema.gov/pdf/library/f&web.pdf', mb: 1, category: 'Water & sanitation', icon: '🥫', title: 'Food and water in an emergency', about: 'FEMA and Red Cross booklet: storing, finding and treating water, storing food. PDF.' },
  { key: 'epa_water', url: 'https://www.epa.gov/sites/default/files/2017-09/documents/emergency_disinfection_of_drinking_water_sept2017.pdf', mb: 1, category: 'Water & sanitation', icon: '🚰', title: 'Emergency disinfection of drinking water', about: 'How to boil or bleach water, from the US Environmental Protection Agency. PDF.' },
  { key: 'post_disaster', kiwix: 'zimgit-post-disaster_en', mb: 645, category: 'Preparedness', icon: '🌪️', title: 'Post Disaster Resource Library', about: 'A collection of guides for life after a disaster.' },
  { key: 'are_you_ready', url: 'https://www.ready.gov/sites/default/files/2021-11/are-you-ready-guide.pdf', mb: 4, category: 'Preparedness', icon: '🧭', title: 'Are You Ready? citizen guide', about: 'FEMA’s guide to preparing for each kind of disaster. PDF.' },
  { key: 'canning', kiwix: 'usda-2015_en', mb: 20, category: 'Food & garden', icon: '🫙', title: 'USDA Guide to Home Canning', about: 'Tested times and methods for canning food safely.' },
  { key: 'food_preppers', kiwix: 'zimgit-food-preparation_en', mb: 98, category: 'Food & garden', icon: '🍞', title: 'Food for Preppers', about: 'Recipes and techniques for preparing and keeping food.' },
  { key: 'gardening', kiwix: 'gardening.stackexchange.com_en_all', mb: 930, category: 'Food & garden', icon: '🌱', title: 'Gardening questions & answers', about: 'Growing food, soil, pests and pruning, answered by the Stack Exchange community.' },
  { key: 'cooking', kiwix: 'cooking.stackexchange.com_en_all', mb: 240, category: 'Food & garden', icon: '🍲', title: 'Cooking questions & answers', about: 'Cooking, substitutions, preserving and food safety.' },
  { key: 'ifixit', kiwix: 'ifixit_en_all', mb: 4260, category: 'Shelter & repair', icon: '🔧', title: 'iFixit repair guides', about: 'Step-by-step repairs with photos: phones, appliances, cars, tools, clothing.' },
  { key: 'diy', kiwix: 'diy.stackexchange.com_en_all', mb: 2090, category: 'Shelter & repair', icon: '🏠', title: 'Home improvement questions & answers', about: 'Plumbing, wiring, heating and structure of a house.' },
  { key: 'mechanics', kiwix: 'mechanics.stackexchange.com_en_all', mb: 340, category: 'Shelter & repair', icon: '🚗', title: 'Vehicle repair questions & answers', about: 'Cars, trucks and motorcycles: diagnosing and fixing.' },
  { key: 'appropedia', kiwix: 'appropedia_en_all', flavour: 'maxi', mb: 580, category: 'Shelter & repair', icon: '🛠️', title: 'Appropedia', about: 'Low-cost, do-it-yourself solutions for water, energy, building and farming.' },
  { key: 'knots', kiwix: 'zimgit-knots_en', mb: 28, category: 'Navigation & survival', icon: '🪢', title: 'A Library of Knots', about: 'Illustrated books on knots, ladders and splices.' },
  { key: 'outdoors', kiwix: 'outdoors.stackexchange.com_en_all', mb: 140, category: 'Navigation & survival', icon: '🏕️', title: 'Outdoors questions & answers', about: 'Camping, water, navigation, wildlife and cold weather.' },
  { key: 'wikivoyage', kiwix: 'wikivoyage_en_all', flavour: 'maxi', mb: 1080, category: 'Navigation & survival', icon: '🧳', title: 'Wikivoyage travel guide', about: 'Places, transport, local risks and phrasebooks for the whole world.' },
  { key: 'woodcraft', url: 'https://www.gutenberg.org/ebooks/34607.epub.images', mb: 1, category: 'Navigation & survival', icon: '🪓', title: 'Woodcraft and Camping', about: 'Nessmuk’s classic on living simply outdoors. Old book: its first aid is out of date. EPUB.' },
  { key: 'ham', kiwix: 'ham.stackexchange.com_en_all', mb: 77, category: 'Power & radio', icon: '📻', title: 'Amateur radio questions & answers', about: 'Antennas, propagation, licensing and equipment.' },
  { key: 'energypedia', kiwix: 'energypedia_en_all', flavour: 'maxi', mb: 800, category: 'Power & radio', icon: '☀️', title: 'Energypedia', about: 'Solar, wind, cooking energy and small power systems.' },
  { key: 'wikipedia_top', kiwix: 'wikipedia_en_top', flavour: 'maxi', mb: 7750, category: 'Reference', icon: '🌍', title: 'Wikipedia: the best articles', about: 'A selection of the most important articles, with pictures.' },
  { key: 'wikipedia_mini', kiwix: 'wikipedia_en_all', flavour: 'mini', mb: 14390, category: 'Reference', icon: '🌍', title: 'Wikipedia: every article, short', about: 'The introduction of all English articles, without pictures.' },
  { key: 'wikipedia_full', kiwix: 'wikipedia_en_all', flavour: 'maxi', mb: 127420, category: 'Reference', icon: '🌍', title: 'Wikipedia: everything', about: 'The whole English Wikipedia with pictures. Needs a large disk.' },
  { key: 'wikipedia_fr', kiwix: 'wikipedia_fr_all', flavour: 'mini', mb: 5670, lang: 'fr', category: 'Reference', icon: '🌍', title: 'Wikipédia : tous les articles, version courte', about: 'L’introduction de tous les articles en français, sans images.' },
  { key: 'wikibooks', kiwix: 'wikibooks_en_all', flavour: 'maxi', mb: 4740, category: 'Reference', icon: '📚', title: 'Wikibooks', about: 'Free textbooks and how-to books, including a cookbook.' },
  { key: 'wiktionary', kiwix: 'wiktionary_en-simple_all', flavour: 'nopic', mb: 31, category: 'Reference', icon: '🔤', title: 'Simple English dictionary', about: 'A small dictionary in plain English.' },
  { key: 'vikidia', kiwix: 'vikidia_en_all', flavour: 'maxi', mb: 80, category: 'School & kids', icon: '🧒', title: 'Vikidia for children', about: 'An encyclopedia for 8 to 13 year olds.' },
  { key: 'alice', url: 'https://www.gutenberg.org/ebooks/11.epub.images', mb: 1, category: 'School & kids', icon: '🐇', title: 'Alice’s Adventures in Wonderland', about: 'Lewis Carroll. EPUB from Project Gutenberg.' },
  { key: 'robinson', url: 'https://www.gutenberg.org/ebooks/521.epub.images', mb: 1, category: 'Stories & games', icon: '🏝️', title: 'Robinson Crusoe', about: 'Daniel Defoe. EPUB from Project Gutenberg.' },
  { key: 'sherlock', url: 'https://www.gutenberg.org/ebooks/1661.epub.images', mb: 1, category: 'Stories & games', icon: '🔎', title: 'The Adventures of Sherlock Holmes', about: 'Arthur Conan Doyle. EPUB from Project Gutenberg.' },
  { key: 'treasure', url: 'https://www.gutenberg.org/ebooks/120.epub.images', mb: 49, category: 'Stories & games', icon: '🏴‍☠️', title: 'Treasure Island', about: 'Robert Louis Stevenson. EPUB from Project Gutenberg.' },
];

const decode = (s) => String(s || '').replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(/^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[e] ?? m));
const inner = (xml, name) => { const m = new RegExp(`<(?:\\w+:)?${name}\\b[^>]*>([\\s\\S]*?)</(?:\\w+:)?${name}>`, 'i').exec(xml); return m ? decode(m[1].replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim() : ''; };
const attrOf = (tag, name) => { const m = new RegExp(`\\s${name}\\s*=\\s*"([^"]*)"`, 'i').exec(tag); return m ? decode(m[1]) : ''; };

/** Entries of a Kiwix catalog page (OPDS, an Atom feed): [{ name, flavour, title, about, lang, size, url, articles, updated, category }]. */
export function parseKiwixFeed(xml) {
  const total = Number(inner(String(xml).split(/<entry\b/i)[0], 'totalResults')) || 0;
  const items = [];
  for (const m of String(xml).matchAll(/<entry\b[^>]*>([\s\S]*?)<\/entry>/gi)) {
    const e = m[1];
    const link = [...e.matchAll(/<link\b[^>]*>/gi)].map((x) => x[0]).find((t) => /opds-spec\.org\/acquisition/i.test(t) || /application\/x-zim/i.test(t));
    if (!link) continue;
    const url = attrOf(link, 'href').replace(/\.(meta4|metalink|torrent)$/i, '');
    if (!/^https?:\/\//i.test(url)) continue;
    items.push({
      name: inner(e, 'name'), flavour: inner(e, 'flavour'), title: inner(e, 'title'), about: inner(e, 'summary'), lang: inner(e, 'language'),
      size: Number(attrOf(link, 'length')) || null, url, articles: Number(inner(e, 'articleCount')) || null,
      updated: (inner(e, 'issued') || inner(e, 'updated')).slice(0, 10), category: inner(e, 'category'),
    });
  }
  return { total: Math.max(total, items.length), items };
}
