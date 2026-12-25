// Languages a post can be written in. Only languages that put spaces between words: the length of a post is counted in words.
export const LANGUAGES = ["English", "Hindi", "Marathi", "Gujarati", "Bengali", "Tamil", "Telugu", "Kannada", "Malayalam", "Punjabi", "Urdu", "Odia", "Assamese", "Nepali", "Spanish", "French", "German", "Portuguese", "Italian", "Dutch",
  "Arabic", "Persian", "Hebrew", "Turkish", "Indonesian", "Malay", "Filipino", "Vietnamese", "Swahili", "Polish", "Russian", "Ukrainian", "Czech", "Romanian", "Greek", "Hungarian", "Swedish", "Danish", "Norwegian", "Finnish", "Korean"];
export const TONES: [string, string][] = [["", "Calm and friendly (normal)"], ["professional and factual", "Professional"], ["warm and personal", "Warm and personal"], ["simple, as if explaining to a beginner", "Very simple, for beginners"], ["expert, for readers who know the subject", "For experts"]];
export const LENGTHS: [number, string][] = [[800, "Short, about 800 words"], [1200, "Normal, about 1,200 words"], [1800, "Long, about 1,800 words"]];
/** "" for English (the database leaves the field empty then). */
export const foreign = (l?: string | null) => { const v = String(l || "").trim(); return /^(english|en)?$/i.test(v) ? "" : v; };
export const isRtl = (l?: string | null) => /^(arabic|persian|hebrew|urdu)$/i.test(foreign(l));
