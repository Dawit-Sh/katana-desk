// DEV ONLY (vite.mock.config.ts): the board's sample notes (katana-dashboard.html, round 3), made from its NOTES by
// a one-off script; public-domain passages from The Prince and Thus Spake Zarathustra. Never imported by the app itself.
// k: the book's key in mock-data BOOKS; o: the place in reading order (chapter.position); when: the board's day and time.
export type MockNote = { id: string; k: string; kind: string; ch: string; pg: number; day: string; when: string; o: number; tags: string[]; text: string; note: string; ctx: { before: string; para: string; after: string } | null };
export const MOCK_NOTES: MockNote[] = [
 {
  "id": "n1",
  "k": "prince",
  "kind": "idea",
  "ch": "ch. III",
  "pg": 23,
  "day": "Sun 29",
  "when": "Sun 29 Nov · 09:31",
  "o": 3.17,
  "tags": [
   "decisions"
  ],
  "text": "a blunder ought never to be perpetrated to avoid war, because it is not to be avoided, but is only deferred to your disadvantage",
  "note": "Putting off a hard call doesn't avoid it. It only moves it to a worse moment.",
  "ctx": {
   "before": "…off others from designs on Lombardy, to which the Venetians would never have consented except to become masters themselves there; also because the others would not wish to take Lombardy from France in order to give it to the Venetians, and to run counter to both they would not have had the courage.",
   "para": "And if anyone should say: “King Louis yielded the Romagna to Alexander and the kingdom to Spain to avoid war,” I answer for the reasons given above that a blunder ought never to be perpetrated to avoid war, because it is not to be avoided, but is only deferred to your disadvantage. And if another should allege the pledge which the king had given to the Pope that he would assist him in the enterprise, in exchange for the dissolution of his marriage and for the cap to Rouen, to that I reply what I shall write later on concerning the faith of princes, and how it ought to be kept.",
   "after": "Thus King Louis lost Lombardy by not having followed any of the conditions observed by those who have taken possession of countries and wished to retain them. Nor is there any miracle in this, but much that is reasonable and quite natural. And on these matters I spoke at Nantes with Rouen, when…"
  }
 },
 {
  "id": "n6",
  "k": "prince",
  "kind": "fact",
  "ch": "ch. IV",
  "pg": 27,
  "day": "Tue 1",
  "when": "Tue 1 Dec · 08:14",
  "o": 4.03,
  "tags": [
   "history"
  ],
  "text": "dividing his kingdom into sanjaks, he sends there different administrators, and shifts and changes them as he chooses",
  "note": "Sanjak: a province of the Ottoman Empire, run by a governor the sultan could move at will.",
  "ctx": {
   "before": "…are governed by a prince and his servants hold their prince in more consideration, because in all the country there is no one who is recognized as superior to him, and if they yield obedience to another they do it as to a minister and official, and they do not bear him any particular affection.",
   "para": "The examples of these two governments in our time are the Turk and the King of France. The entire monarchy of the Turk is governed by one lord, the others are his servants; and, dividing his kingdom into sanjaks, he sends there different administrators, and shifts and changes them as he chooses. But the King of France is placed in the midst of an ancient body of lords, acknowledged by their own subjects, and beloved by them; they have their own prerogatives, nor can the king take these away except at his peril. Therefore, he who considers both of these states will reco…",
   "after": "The contrary happens in kingdoms governed like that of France, because one can easily enter there by gaining over some baron of the kingdom, for one always finds malcontents and such as desire a change. Such men, for the reasons given, can open the way into the state and render the victory easy;…"
  }
 },
 {
  "id": "n2",
  "k": "prince",
  "kind": "interp",
  "ch": "ch. VI",
  "pg": 37,
  "day": "Thu 3",
  "when": "Thu 3 Dec · 07:58",
  "o": 6.05,
  "tags": [
   "change"
  ],
  "text": "there is nothing more difficult to take in hand, more perilous to conduct, or more uncertain in its success, than to take the lead in the introduction of a new order of things",
  "note": "Why change meets pushback: everyone who did well under the old way fights it, and the ones who'd gain from the new way only half defend it.",
  "ctx": {
   "before": "…and effeminate through their long peace. Theseus could not have shown his ability had he not found the Athenians dispersed. These opportunities, therefore, made those men fortunate, and their high ability enabled them to recognize the opportunity whereby their country was ennobled and made famous.",
   "para": "…e men, acquire a principality with difficulty, but they keep it with ease. The difficulties they have in acquiring it rise in part from the new rules and methods which they are forced to introduce to establish their government and its security. And it ought to be remembered that there is nothing more difficult to take in hand, more perilous to conduct, or more uncertain in its success, than to take the lead in the introduction of a new order of things, because the innovator has for enemies all those who have done well under the old conditions, and lukewarm defenders in those who may do well under the new. This coolness arises partly from fear of the opponents, who have the laws on their side, and partly from the incredulity o…",
   "after": "It is necessary, therefore, if we desire to discuss this matter thoroughly, to inquire whether these innovators can rely on themselves or have to depend on others: that is to say, whether, to consummate their enterprise, have they to use prayers or can they use force? In the first instance they…"
  }
 },
 {
  "id": "n3",
  "k": "prince",
  "kind": "hl",
  "ch": "ch. VI",
  "pg": 38,
  "day": "Thu 3",
  "when": "Thu 3 Dec · 08:03",
  "o": 6.06,
  "tags": [],
  "text": "all armed prophets have conquered, and the unarmed ones have been destroyed",
  "note": "",
  "ctx": {
   "before": "…men, who do not readily believe in new things until they have had a long experience of them. Thus it happens that whenever those who are hostile have the opportunity to attack they do it like partisans, whilst the others defend lukewarmly, in such wise that the prince is endangered along with them.",
   "para": "…is to say, whether, to consummate their enterprise, have they to use prayers or can they use force? In the first instance they always succeed badly, and never compass anything; but when they can rely on themselves and use force, then they are rarely endangered. Hence it is that all armed prophets have conquered, and the unarmed ones have been destroyed. Besides the reasons mentioned, the nature of the people is variable, and whilst it is easy to persuade them, it is difficult to fix them in that persuasion. And thus it is necessary to take such measures that, when they believe no longer, it may be possible to make them believe…",
   "after": "If Moses, Cyrus, Theseus, and Romulus had been unarmed they could not have enforced their constitutions for long—as happened in our time to Fra Girolamo Savonarola, who was ruined with his new order of things immediately the multitude believed in him no longer, and he had no means of keeping…"
  }
 },
 {
  "id": "n4",
  "k": "prince",
  "kind": "insp",
  "ch": "ch. VII",
  "pg": 40,
  "day": "Sat 5",
  "when": "Sat 5 Dec · 07:51",
  "o": 7.01,
  "tags": [
   "success"
  ],
  "text": "they have not any difficulties on the way up, because they fly, but they have many when they reach the summit",
  "note": "Easy rise, hard summit. A line to open a piece on overnight success.",
  "ctx": {
   "before": "Concerning New Principalities Which Are Acquired Either by the Arms of Others or by Good Fortune",
   "para": "Those who solely by good fortune become princes from being private citizens have little trouble in rising, but much in keeping atop; they have not any difficulties on the way up, because they fly, but they have many when they reach the summit. Such are those to whom some state is given either for money or by the favour of him who bestows it; as happened to many in Greece, in the cities of Ionia and of the Hellespont, where princes were made by Darius, in order that they might hold the cities both for his security and…",
   "after": "States that rise unexpectedly, then, like all other things in nature which are born and grow rapidly, cannot leave their foundations and correspondencies fixed in such a way that the first storm will not overthrow them; unless, as is said, those who unexpectedly become princes are men of so much…"
  }
 },
 {
  "id": "n5",
  "k": "prince",
  "kind": "q",
  "ch": "ch. VII",
  "pg": 41,
  "day": "Sat 5",
  "when": "Sat 5 Dec · 07:54",
  "o": 7.02,
  "tags": [
   "success"
  ],
  "text": "cannot leave their foundations and correspondencies fixed in such a way that the first storm will not overthrow them",
  "note": "What counts as foundations for something that grew fast: its people, its money, its habits?",
  "ctx": {
   "before": "…requisite for the position; because, unless they are men of great worth and ability, it is not reasonable to expect that they should know how to command, having always lived in a private condition; besides, they cannot hold it because they have not forces which they can keep friendly and faithful.",
   "para": "States that rise unexpectedly, then, like all other things in nature which are born and grow rapidly, cannot leave their foundations and correspondencies fixed in such a way that the first storm will not overthrow them; unless, as is said, those who unexpectedly become princes are men of so much ability that they know they have to be prepared at once to hold that which fortune has thrown into their laps, and that those foundations, which others have laid before they became princes, they must lay afterwards.",
   "after": "Concerning these two methods of rising to be a prince by ability or fortune, I wish to adduce two examples within our own recollection, and these are Francesco Sforza and Cesare Borgia. Francesco, by proper means and with great ability, from being a private person rose to be Duke of Milan, and that…"
  }
 },
 {
  "id": "n9",
  "k": "prince",
  "kind": "idea",
  "ch": "ch. VII",
  "pg": 46,
  "day": "Sat 5",
  "when": "Sat 5 Dec · 07:57",
  "o": 7.1,
  "tags": [
   "success"
  ],
  "text": "",
  "note": "The Borgia chapters read like a case study: rise on someone else's luck, then race to lay foundations before the luck runs out.",
  "ctx": null
 },
 {
  "id": "n7",
  "k": "zara",
  "kind": "interp",
  "ch": "Prologue 4",
  "pg": 14,
  "day": "Mon 30",
  "when": "Mon 30 Nov · 07:58",
  "o": 0.61,
  "tags": [
   "becoming"
  ],
  "text": "Man is a rope stretched between the animal and the Superman—a rope over an abyss.",
  "note": "Not a thing but a crossing: what counts is the walk across, not where you stand.",
  "ctx": {
   "before": "Zarathustra, however, looked at the people and wondered. Then he spake thus:",
   "para": "Man is a rope stretched between the animal and the Superman—a rope over an abyss.",
   "after": "A dangerous crossing, a dangerous wayfaring, a dangerous looking-back, a dangerous trembling and halting."
  }
 },
 {
  "id": "n8",
  "k": "zara",
  "kind": "hl",
  "ch": "Prologue 3",
  "pg": 12,
  "day": "Mon 30",
  "when": "Mon 30 Nov · 07:55",
  "o": 0.34,
  "tags": [],
  "text": "Man is something that is to be surpassed.",
  "note": "",
  "ctx": {
   "before": "When Zarathustra arrived at the nearest town which adjoineth the forest, he found many people assembled in the marketplace; for it had been announced that a ropedancer would give a performance. And Zarathustra spake thus unto the people:",
   "para": "I teach you the Superman. Man is something that is to be surpassed. What have ye done to surpass man?",
   "after": "All beings hitherto have created something beyond themselves: and ye want to be the ebb of that great tide, and would rather go back to the beast than surpass man?"
  }
 }
];
