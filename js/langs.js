// The 75 languages: [id, English name, its own name, model file, the model's code for it, tag for the system voice]
// id is also the name of its sentence file (data/<id>.json). rtl: written right to left.
const T = [
  ["en", "English", "English", "en-ru-uk", "en", "en-US"],
  ["es", "Spanish", "Español", "en-es-it-pt", "es", "es-ES"],
  ["fr", "French", "Français", "fr-de", "fr", "fr-FR"],
  ["de", "German", "Deutsch", "fr-de", "de", "de-DE"],
  ["it", "Italian", "Italiano", "en-es-it-pt", "it", "it-IT"],
  ["pt", "Portuguese", "Português", "en-es-it-pt", "pt", "pt-BR"],
  ["ja", "Japanese", "日本語", "ja", "ja-Hira", "ja-JP"],
  ["ko", "Korean", "한국어", "ko", "ko", "ko-KR"],
  ["zh", "Chinese (Mandarin)", "中文", "zh", "zh-Hans", "zh-CN"],
  ["yue", "Cantonese", "廣東話", "yue", "yue", "zh-HK"],
  ["hi", "Hindi", "हिन्दी", "hi-mr-ur", "hi-Deva", "hi-IN"],
  ["ur", "Urdu", "اردو", "hi-mr-ur", "ur", "ur-PK"],
  ["ar", "Arabic", "العربية", "ar", "ar", "ar-SA"],
  ["ru", "Russian", "Русский", "en-ru-uk", "ru", "ru-RU"],
  ["tr", "Turkish", "Türkçe", "tr-az", "tr", "tr-TR"],
  ["id", "Indonesian", "Bahasa Indonesia", "id-ms", "id", "id-ID"],
  ["vi", "Vietnamese", "Tiếng Việt", "vi", "vi", "vi-VN"],
  ["th", "Thai", "ไทย", "th-lo", "th", "th-TH"],
  ["nl", "Dutch", "Nederlands", "nl-sv-no-da-is-af", "nl", "nl-NL"],
  ["pl", "Polish", "Polski", "pl-cs-sk", "pl", "pl-PL"],
  ["uk", "Ukrainian", "Українська", "en-ru-uk", "uk", "uk-UA"],
  ["fa", "Persian", "فارسی", "fa", "fa", "fa-IR"],
  ["he", "Hebrew", "עברית", "he", "he", "he-IL"],
  ["el", "Greek", "Ελληνικά", "el", "el", "el-GR"],
  ["sv", "Swedish", "Svenska", "nl-sv-no-da-is-af", "sv", "sv-SE"],
  ["no", "Norwegian (Bokmål)", "Norsk bokmål", "nl-sv-no-da-is-af", "no-Bokmål", "nb-NO"],
  ["nn", "Norwegian (Nynorsk)", "Norsk nynorsk", "nl-sv-no-da-is-af", "no-Nynorsk", "nn-NO"],
  ["da", "Danish", "Dansk", "nl-sv-no-da-is-af", "da", "da-DK"],
  ["fi", "Finnish", "Suomi", "hu-fi-et", "fi", "fi-FI"],
  ["is", "Icelandic", "Íslenska", "nl-sv-no-da-is-af", "is", "is-IS"],
  ["af", "Afrikaans", "Afrikaans", "nl-sv-no-da-is-af", "af", "af-ZA"],
  ["cs", "Czech", "Čeština", "pl-cs-sk", "cs", "cs-CZ"],
  ["sk", "Slovak", "Slovenčina", "pl-cs-sk", "sk", "sk-SK"],
  ["hu", "Hungarian", "Magyar", "hu-fi-et", "hu", "hu-HU"],
  ["ro", "Romanian", "Română", "ro-sq", "ro", "ro-RO"],
  ["bg", "Bulgarian", "Български", "bg-sr-hr-bs-sl-mk", "bg", "bg-BG"],
  ["sr", "Serbian", "Српски", "bg-sr-hr-bs-sl-mk", "sr", "sr-RS"],
  ["hr", "Croatian", "Hrvatski", "bg-sr-hr-bs-sl-mk", "hr", "hr-HR"],
  ["bs", "Bosnian", "Bosanski", "bg-sr-hr-bs-sl-mk", "bs", "bs-BA"],
  ["sl", "Slovenian", "Slovenščina", "bg-sr-hr-bs-sl-mk", "sl", "sl-SI"],
  ["mk", "Macedonian", "Македонски", "bg-sr-hr-bs-sl-mk", "mk", "mk-MK"],
  ["sq", "Albanian", "Shqip", "ro-sq", "sq", "sq-AL"],
  ["lt", "Lithuanian", "Lietuvių", "lt-lv", "lt", "lt-LT"],
  ["lv", "Latvian", "Latviešu", "lt-lv", "lv", "lv-LV"],
  ["et", "Estonian", "Eesti", "hu-fi-et", "et", "et-EE"],
  ["be", "Belarusian", "Беларуская", "be", "be", "be-BY"],
  ["ka", "Georgian", "ქართული", "ka-hy", "ka", "ka-GE"],
  ["hy", "Armenian", "Հայերեն", "ka-hy", "hy", "hy-AM"],
  ["az", "Azerbaijani", "Azərbaycan dili", "tr-az", "az", "az-AZ"],
  ["kk", "Kazakh", "Қазақша", "kk-ky", "kk", "kk-KZ"],
  ["ky", "Kyrgyz", "Кыргызча", "kk-ky", "ky", "ky-KG"],
  ["uz", "Uzbek", "Oʻzbekcha", "uz", "uz-Latn", "uz-UZ"],
  ["tk", "Turkmen", "Türkmençe", "tk", "tk", "tk-TM"],
  ["tg", "Tajik", "Тоҷикӣ", "tg", "tg", "tg-TJ"],
  ["tt", "Tatar", "Татарча", "tt-ba", "tt", "tt-RU"],
  ["ba", "Bashkir", "Башҡортса", "tt-ba", "ba", "ba-RU"],
  ["mn", "Mongolian", "Монгол", "mn", "mn", "mn-MN"],
  ["kmr", "Kurdish (Kurmanji)", "Kurmancî", "ku", "ku-Kurmanji", "ku-TR"],
  ["ckb", "Kurdish (Sorani)", "کوردیی ناوەندی", "ku", "ku-Sorani", "ckb-IQ"],
  ["bn", "Bengali", "বাংলা", "bn", "bn", "bn-IN"],
  ["mr", "Marathi", "मराठी", "hi-mr-ur", "mr-Deva", "mr-IN"],
  ["gu", "Gujarati", "ગુજરાતી", "gu-bn-pa-si-or-as", "gu", "gu-IN"],
  ["pa", "Punjabi", "ਪੰਜਾਬੀ", "gu-bn-pa-si-or-as", "pa", "pa-IN"],
  ["ta", "Tamil", "தமிழ்", "ta-te-kn-ml", "ta", "ta-IN"],
  ["te", "Telugu", "తెలుగు", "ta-te-kn-ml", "te", "te-IN"],
  ["kn", "Kannada", "ಕನ್ನಡ", "ta-te-kn-ml", "kn", "kn-IN"],
  ["ml", "Malayalam", "മലയാളം", "ta-te-kn-ml", "ml", "ml-IN"],
  ["or", "Odia", "ଓଡ଼ିଆ", "gu-bn-pa-si-or-as", "or", "or-IN"],
  ["as", "Assamese", "অসমীয়া", "gu-bn-pa-si-or-as", "as", "as-IN"],
  ["si", "Sinhala", "සිංහල", "gu-bn-pa-si-or-as", "si", "si-LK"],
  ["ms", "Malay", "Bahasa Melayu", "id-ms", "ms", "ms-MY"],
  ["km", "Khmer", "ខ្មែរ", "en-km", "km", "km-KH"],
  ["lo", "Lao", "ລາວ", "th-lo", "lo", "lo-LA"],
  ["my", "Burmese", "မြန်မာ", "my", "my", "my-MM"],
  ["am", "Amharic", "አማርኛ", "am", "am", "am-ET"],
];
const RTL = new Set(["ar", "fa", "ur", "he", "ckb"]);
// Han characters read the same count as the same: these have a sound table (data/sound-<id>.json)
const SOUND = new Set(["zh", "yue"]);
// letters of these are missing from the reading typeface (JetBrains Mono): set in Inter or the system's
const PLAIN = new Set(["ba", "hy", "ka", "kk", "ky", "tg", "tt"]);

export const LANGS = T.map(([id, name, own, model, code, voice]) => ({
  id, name, own, model: model + ".tzf", code, voice, rtl: RTL.has(id), sound: SOUND.has(id), plain: PLAIN.has(id),
}));
// when English is the language learned, its meaning line can be in one of these (tools/build_data.py writes them)
export const MEANING_LANGS = ["hi", "es", "pt", "ru", "ar", "zh", "fr", "de", "ja", "id", "tr", "ur", "bn", "vi", "ko", "it",
  "fa", "pl", "uk", "nl", "mr", "ta", "te", "th"];
export const langById = id => LANGS.find(l => l.id === id) || null;

// Where the model files are: next to the page when they are there, else where tinyasr publishes them (at the commit
// the bundled engine/*.wasm was built from). The meta tag "sayline-models" names another place, such as a bucket.
export const MODELS_FROM = "https://raw.githubusercontent.com/dkaraush/tinyasr/c2e03f26442ab2e4b9e14c3919a85eede2f86d84/models/";
const own = typeof document !== "undefined" && document.querySelector('meta[name="sayline-models"]')?.content;
export const MODEL_BASES = own ? [own] : ["models/", MODELS_FROM];
