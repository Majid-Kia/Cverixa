import { splitSentences } from "@/features/job-analysis/application-context";

/**
 * Which language a posting is written in, and whether it requires a language
 * other than English. Both are read from the posting text alone.
 *
 * A posting written in Dutch is looking for someone who reads Dutch, whatever
 * else it says, so the language of the text is the main signal. A posting
 * written in English can still require another language ("fluent German"),
 * which is read from explicit statements only.
 */

/**
 * Very frequent function words per language. A language's share of a text is
 * the share of the text's words that are in its list. The lists overlap (Dutch
 * "de" is also French and Spanish), which is harmless: a text in one language
 * scores several times higher on its own list than on any other.
 *
 * The English list leaves out words that are common in other languages too
 * ("in", "is", "we", "of", "for", "at"), so that it stays near zero for them.
 */
const FUNCTION_WORDS: Record<string, string> = {
  en: "the and to with you your our are that this have be or from will their they who which can what about all has more than been would should while across into through",
  de: "der die das und mit für wir du sie ist sind ein eine einen einem einer den dem des im von zu zur zum auf bei oder dich dein deine deiner unser unsere nicht auch als sowie wie werden wird über durch nach uns ihr ihre sich bist hast",
  nl: "de het een en van voor met je jij jouw wij we zijn op te dat die aan bij ook als naar om of onze ons niet wat maar door uit er wordt worden bent hebt heb over binnen",
  fr: "le la les des et du un une pour vous nous avec dans est sont au aux votre vos notre nos sur que qui ce cette en par plus ou être",
  es: "el la los las y en que para con un una del por se es tu su nuestro nuestra como más al lo sus tus te ser",
  it: "il la di e per con che un una del della dei delle in i le gli sono è nostro nostra più al alla lo si ti tuo come",
  pt: "o a os as de e para com que um uma do da dos das em não você nosso nossa mais no na se por como ao sua seu",
  sv: "och att det som en är för med på av till vi du ett har inte om den eller din vår vara kan ska hos dig oss",
  da: "og at det som en er for med på af til vi du et har ikke om den eller din vores være kan skal hos dig os",
  no: "og å det som en er for med på av til vi du et har ikke om den eller din vår være kan skal hos deg oss",
  pl: "i w z na do się nie że o jest oraz dla po od jak przez pracy lub są to ich nasz",
  cs: "a v se na je že s z do pro o jako nebo práce jsme máte být k i po",
  fi: "ja on ei että se tai kanssa sekä olet meillä myös kuin joka ovat olla",
};

/** The text is too short to tell. Such a listing is kept. */
export const UNKNOWN_LANGUAGE = "unknown";
/** Clearly not English, in a language this module does not name. */
export const OTHER_LANGUAGE = "other";

const WORD_SETS: Array<[code: string, words: Set<string>]> = Object.entries(FUNCTION_WORDS).map(([code, words]) => [
  code,
  new Set(words.split(" ")),
]);

const LANGUAGE_NAMES: Record<string, string> = {
  en: "English",
  de: "German",
  nl: "Dutch",
  fr: "French",
  es: "Spanish",
  it: "Italian",
  pt: "Portuguese",
  sv: "Swedish",
  da: "Danish",
  no: "Norwegian",
  pl: "Polish",
  cs: "Czech",
  fi: "Finnish",
  ja: "Japanese",
  zh: "Chinese",
  ko: "Korean",
  he: "Hebrew",
};

/** "German" for "de"; null for English, an unknown language or a listing that was not checked. */
export function languageName(code: string | null | undefined): string | null {
  if (!code || code === "en" || code === UNKNOWN_LANGUAGE || code === OTHER_LANGUAGE) return null;
  return LANGUAGE_NAMES[code] ?? null;
}

/** Texts shorter than this many words are not judged. */
const MIN_WORDS = 40;
/**
 * Shares of the English function words, measured on about 15,000 postings from the sources: a
 * posting written in English scores 0.14 to 0.26, a posting in another language under 0.04. In
 * between are postings that wrap a job description in another language in the company's English
 * boilerplate ("About us" in English, the role in German). Those are not postings for English
 * speakers, so English has to be clearly the language of the text.
 */
const ENGLISH_SHARE = 0.13;
/** Down to this share a text is still English when no other language shows in it (a terse list of requirements). */
const SPARSE_ENGLISH_SHARE = 0.08;
/** Below this share a language does not show in a text. */
const TRACE_SHARE = 0.03;
/** From this share on, a text is prose in that language. */
const MIN_ANY_SHARE = 0.06;

/**
 * Scripts that settle the language on their own, with the share of the letters that is enough.
 * Cyrillic, Arabic, Greek and Thai script are reported as another language without a name:
 * Cyrillic and Arabic are each shared by several languages.
 */
const SCRIPTS: Array<[code: string, pattern: RegExp, share: number]> = [
  // Japanese text is mostly kanji, which are counted as Chinese; a little kana settles it.
  ["ja", /[\u3040-\u30ff]/g, 0.05],
  ["ko", /[\uac00-\ud7af]/g, 0.15],
  ["zh", /[\u4e00-\u9fff]/g, 0.15],
  ["he", /[\u0590-\u05ff]/g, 0.15],
  [OTHER_LANGUAGE, /[\u0400-\u04ff\u0600-\u06ff\u0370-\u03ff\u0e00-\u0e7f]/g, 0.15],
];

/** A two-letter code from a source's own language field ("en", "en-GB", "de_DE"), or null. */
export function normalizeLanguageHint(hint: string | null | undefined): string | null {
  const code = (hint ?? "").trim().toLowerCase().slice(0, 2);
  return /^[a-z]{2}$/.test(code) ? code : null;
}

/**
 * The language a posting is written in: an ISO 639-1 code, `other` for a
 * language not named here, or `unknown` when the text is too short to tell.
 * `hint` is the language the source itself states for the posting; it decides
 * only when the text cannot.
 */
export function detectLanguage(text: string, hint?: string | null): string {
  const fallback = normalizeLanguageHint(hint) ?? UNKNOWN_LANGUAGE;
  const letters = text.match(/\p{L}/gu)?.length ?? 0;
  if (letters === 0) return fallback;
  // Scripts first: a text with a real share of another script is not a posting in English.
  for (const [code, pattern, share] of SCRIPTS) {
    if ((text.match(pattern)?.length ?? 0) / letters > share) return code;
  }
  const words = text.toLowerCase().match(/\p{L}+/gu) ?? [];
  if (words.length < MIN_WORDS) return fallback;

  let english = 0;
  let best = { code: OTHER_LANGUAGE, share: 0 };
  for (const [code, set] of WORD_SETS) {
    let hits = 0;
    for (const word of words) if (set.has(word)) hits += 1;
    const share = hits / words.length;
    if (code === "en") english = share;
    else if (share > best.share) best = { code, share };
  }
  if (english >= ENGLISH_SHARE && english >= best.share) return "en";
  if (english >= SPARSE_ENGLISH_SHARE && best.share < TRACE_SHARE) return "en";
  if (best.share >= MIN_ANY_SHARE) return best.code;
  // Long enough to judge and not English: a language without a word list here.
  return OTHER_LANGUAGE;
}

/** Whether a listing with this stored language is readable by someone who reads only English. */
export function isEnglishOrUndetermined(language: string | null | undefined): boolean {
  return !language || language === "en" || language === UNKNOWN_LANGUAGE;
}

/** Languages a posting may ask for, by the names postings use for them. */
const REQUIRABLE: Array<[name: string, pattern: string]> = [
  ["German", "german|deutsch"],
  ["Dutch", "dutch|nederlands|flemish"],
  ["French", "french|français|francais"],
  ["Spanish", "spanish|español|castilian"],
  ["Italian", "italian|italiano"],
  ["Portuguese", "portuguese|português"],
  ["Swedish", "swedish|svenska"],
  ["Danish", "danish|dansk"],
  ["Norwegian", "norwegian|norsk"],
  ["Finnish", "finnish|suomi"],
  ["Polish", "polish|polski"],
  ["Czech", "czech"],
  ["Estonian", "estonian"],
  ["Luxembourgish", "luxembourgish"],
  ["Japanese", "japanese"],
  ["Chinese", "mandarin|chinese|cantonese"],
  ["Korean", "korean"],
  ["Arabic", "arabic"],
  ["Hebrew", "hebrew"],
  ["Turkish", "turkish"],
  ["Russian", "russian"],
  ["Ukrainian", "ukrainian"],
  ["Hungarian", "hungarian"],
  ["Romanian", "romanian"],
  ["Greek", "greek"],
];

const ANY_LANGUAGE = new RegExp(`\\b(english|${REQUIRABLE.map(([, pattern]) => pattern).join("|")})\\b`, "gi");

/** Words that state a level of command of a language. */
const LEVEL =
  "fluent|fluently|fluency|native[- ]level|native|proficient|proficiency|business[- ]level|business[- ]fluent|professional|professional[- ]level|excellent|very good|good|strong|solid|advanced|perfect|full command of|command of|working knowledge of|knowledge of|verhandlungssicher\\w*|fließend\\w*";
/** What may stand between the level and the language: "fluent in both English and German". */
const BRIDGE =
  "(?:\\s+(?:written|spoken|verbal|oral|and|&|or|communication|skills|level|in|of|both|the|language|business|professional|speakers?))*\\s+(?:(?:english|[a-zé]+)\\s*(?:,|and|&|\\+|as well as)\\s*)?";

/**
 * A statement that takes the requirement back or makes it optional. It applies
 * to a language only when it stands next to it: "German is a plus", "ideally
 * Dutch", "German (nice to have)".
 */
const SOFT_AFTER =
  /^[^;]{0,45}?\b(is|are|would be|will be|as|=|:|-|–|\()?\s*(a |an |considered |seen as |definitely )?(big |huge |strong |real |nice |great |definite )?(plus|bonus|advantage\w*|asset|beneficial|benefit|preferred|preferable|desirable|desired|helpful|welcome|appreciated|optional|nice[- ]to[- ]have|not (required|necessary|needed|mandatory|a must|essential|a requirement)|no requirement|lessons|classes|courses?)\b/i;
const SOFT_BEFORE =
  /\b(ideally|preferably|optionally|nice[- ]to[- ]have|bonus|plus|advantage|asset|learn(ing)?|improve|improving|free|no|without|not (required|necessary|needed|mandatory|essential))\b[^;.]{0,25}$/i;

function requirementPatterns(language: string): RegExp[] {
  const L = `(?:${language})`;
  return [
    // "fluent in German", "excellent English and German skills", "native Dutch speaker"
    new RegExp(`\\b(?:${LEVEL})${BRIDGE}${L}\\b`, "i"),
    // "communication skills in German", "proficiency in both English and Dutch"
    new RegExp(
      `\\b(?:skills|proficiency|fluency|communicat\\w+|presentations?)\\s+in\\s+(?:both\\s+)?(?:english\\s*(?:,|and|&)\\s*)?${L}\\b`,
      "i",
    ),
    // "French and English proficiency", "Italian native speaker"
    new RegExp(`\\b${L}\\s*(?:and|&)\\s*english\\s+(?:fluency|proficiency|skills)\\b`, "i"),
    new RegExp(`\\b${L}\\s+(?:native|mother[- ]tongue)\\b`, "i"),
    // "German-speaking", "Dutch speaker"
    new RegExp(`\\b${L}[- ]?(?:speaking|speakers?|sprachig\\w*)\\b`, "i"),
    // "German (C1)", "German at C1 level", "C1 German"
    new RegExp(`\\b${L}\\b[^.;]{0,25}\\b(?:b2|c1|c2)\\b`, "i"),
    new RegExp(`\\b(?:b2|c1|c2)\\b[^.;]{0,20}\\b${L}\\b`, "i"),
    // "German is required", "German language skills are a must"
    new RegExp(
      `\\b${L}\\b(?:\\s+(?:language|skills|proficiency|fluency|and english|& english))*\\s+(?:is|are)\\s+(?:also\\s+)?(?:required|mandatory|a must|essential|necessary|needed|a requirement|a prerequisite)\\b`,
      "i",
    ),
    // "must speak Dutch", "you speak fluent German", "able to communicate in French"
    new RegExp(
      `\\b(?:speaks?|speaking|communicat\\w+|convers\\w+|work(?:ing)?|writ\\w+)\\s+(?:fluently\\s+|confidently\\s+|effectively\\s+)?(?:in\\s+)?(?:both\\s+)?(?:fluent\\s+)?(?:english\\s*(?:,|and|&)\\s*)?${L}\\b`,
      "i",
    ),
    // "Language: German", "Languages: English and German"
    new RegExp(
      `\\blanguages?\\s*(?:skills|required|requirements?)?\\s*:\\s*(?:english\\s*(?:,|and|&)\\s*)?${L}\\b`,
      "i",
    ),
  ];
}

const REQUIREMENT_RULES = REQUIRABLE.map(([name, pattern]) => ({
  name,
  mention: new RegExp(`\\b(?:${pattern})\\b`, "gi"),
  required: requirementPatterns(pattern),
  alternative: new RegExp(
    `\\benglish\\s*(?:or|\\/|and\\s*\\/\\s*or)\\s*(?:${pattern})\\b|\\b(?:${pattern})\\s*(?:or|\\/|and\\s*\\/\\s*or)\\s*english\\b|\\beither\\b`,
    "i",
  ),
  title: new RegExp(
    `\\b(?:${pattern})[- ]?(?:speaking|speakers?|sprachig\\w*)\\b|\\bwith\\s+(?:fluent\\s+|native\\s+)?(?:${pattern})\\b|\\((?:${pattern})\\)|[-–|/,]\\s*(?:${pattern})\\s*$|\\bfluent\\s+(?:in\\s+)?(?:${pattern})\\b`,
    "i",
  ),
}));

/** What stands between two languages named in one list: "French, German or Spanish". */
const LIST_SEPARATOR = /^\s*(,|\/|&|or|and|,\s*or|,\s*and|and\s*\/\s*or)\s*$/i;

/** Whether a mention of a language is taken back by the words right next to it. */
function softened(sentence: string, start: number, end: number): boolean {
  // The softening words belong to this language only when no other language stands in between,
  // except in a list, where they belong to every member: "French, German or Spanish is a plus".
  let after = sentence.slice(end);
  for (;;) {
    const next = [...after.matchAll(ANY_LANGUAGE)][0];
    if (!next) break;
    if (!LIST_SEPARATOR.test(after.slice(0, next.index))) {
      after = after.slice(0, next.index);
      break;
    }
    after = after.slice(next.index + next[0].length);
  }
  if (SOFT_AFTER.test(after)) return true;
  const before = sentence.slice(0, start);
  let previousEnd = 0;
  for (const match of before.matchAll(ANY_LANGUAGE)) previousEnd = match.index + match[0].length;
  return SOFT_BEFORE.test(before.slice(previousEnd));
}

/**
 * Languages other than English that the posting explicitly requires, by name.
 * Only a stated requirement counts: a level ("fluent German", "German C1"), a
 * speaker ("Dutch-speaking"), or the word itself ("German is required"). A
 * language offered as an alternative to English ("English or German"), named as
 * a plus, or merely mentioned ("our German customers") is not a requirement.
 * The rules are deliberately conservative: they can miss a requirement phrased
 * in a way they do not know.
 */
export function requiredLanguages(text: string, title = ""): string[] {
  const found = new Set<string>();
  for (const rule of REQUIREMENT_RULES) {
    if (title && rule.title.test(title)) found.add(rule.name);
  }
  for (const sentence of splitSentences(text)) {
    for (const rule of REQUIREMENT_RULES) {
      if (found.has(rule.name)) continue;
      const mentions = [...sentence.matchAll(rule.mention)].filter(
        // "polish" is also an ordinary word ("polish the UI"); the language is capitalised mid-sentence.
        (match) => rule.name !== "Polish" || (match[0].startsWith("P") && match.index > 0),
      );
      if (mentions.length === 0) continue;
      if (rule.alternative.test(sentence)) continue;
      if (!rule.required.some((pattern) => pattern.test(sentence))) continue;
      // Every mention softened ("German is a plus") means the sentence asks for nothing.
      if (mentions.every((match) => softened(sentence, match.index, match.index + match[0].length))) continue;
      found.add(rule.name);
    }
  }
  return [...found];
}

/** What the scanner stores about the language of one posting. */
export interface LanguageReading {
  /** ISO 639-1 code, `other` or `unknown`. */
  language: string;
  /** Required languages other than English, joined for display ("German, French"), or null. */
  requirement: string | null;
}

export function readLanguage(input: { title: string; description: string; hint?: string | null }): LanguageReading {
  const language = detectLanguage(input.description, input.hint);
  // A requirement is read from English text only; a posting in another language is left out as such.
  const required = language === "en" ? requiredLanguages(input.description, input.title) : [];
  return { language, requirement: required.length > 0 ? required.join(", ").slice(0, 120) : null };
}
