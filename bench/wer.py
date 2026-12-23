"""Devanagari to Latin letters, and a word error rate that works across the two."""

import re
import unicodedata

LOOSE_MATCH = 0.6  # the same similarity limit as word alignment, PRD section 4.3

CONSONANTS = dict(zip(
    "कखगघङचछजझञटठडढणतथदधनपफबभमयरलवशषसह",
    "k kh g gh n ch chh j jh n t th d dh n t th d dh n p ph b bh m y r l v sh sh s h".split()))
VOWELS = dict(zip("अआइईउऊऋएऐओऔऑऍ", "a a i i u u ri e ai o au o e".split()))
VOWEL_SIGNS = dict(zip("ािीुूृेैोौॉॅ", "a i i u u ri e ai o au o e".split()))
NASALS = {"ं": "n", "ँ": "n", "ः": "h"}
NUKTA = {"k": "q", "j": "z", "ph": "f", "d": "r", "dh": "rh"}
VIRAMA, NUKTA_SIGN = "्", "़"
DEVANAGARI_WORD = r"[\u0900-\u0963\u0966-\u097f]+"
DIGITS = {ord("०") + n: str(n) for n in range(10)}


def romanise(word):
    """Rough casual spelling of one Devanagari word: "मिलते" becomes "milte"."""
    sounds = []  # [text, kind], kind: "c" consonant, "a" unspoken-or-spoken a, "v" vowel, "n" nasal
    for char in unicodedata.normalize("NFD", word):
        if char in CONSONANTS:
            sounds += [[CONSONANTS[char], "c"], ["a", "a"]]
        elif char == NUKTA_SIGN and len(sounds) > 1:
            sounds[-2][0] = NUKTA.get(sounds[-2][0], sounds[-2][0])
        elif char == VIRAMA and sounds and sounds[-1][1] == "a":
            sounds.pop()
        elif char in VOWEL_SIGNS:
            if sounds and sounds[-1][1] == "a":
                sounds.pop()
            sounds.append([VOWEL_SIGNS[char], "v"])
        elif char in VOWELS:
            sounds.append([VOWELS[char], "v"])
        elif char in NASALS:
            sounds.append([NASALS[char], "n"])
        elif not unicodedata.combining(char):
            sounds.append([char, "x"])

    # Hindi drops the built-in "a" at the end of a word, and between vowel-consonant pairs.
    if len(sounds) > 2 and sounds[-1][1] == "a":
        sounds.pop()
    for i in range(len(sounds) - 3, 1, -1):
        kinds = [kind for _, kind in sounds[i - 2:i + 3]]
        if (len(kinds) == 5 and kinds[2] == "a" and kinds[0] in "av"
                and kinds[1] == kinds[3] == "c" and kinds[4] in "av"):
            sounds.pop(i)
    return "".join(text for text, _ in sounds)


def romanise_text(text):
    """Convert only the Devanagari words, leaving everything else as it is."""
    text = text.translate(DIGITS).replace("।", ".")
    return re.sub(DEVANAGARI_WORD, lambda match: romanise(match.group()), text)


def words(text):
    """Lowercase Latin words without punctuation or accents."""
    text = romanise_text(text).lower().replace("’", "'").replace("'", "")
    result = []
    for word in re.findall(r"[^\W_]+", text):
        plain = "".join(c for c in unicodedata.normalize("NFD", word)
                        if not unicodedata.combining(c))
        if plain:
            result.append(plain)
    return result


def distance(a, b, same=lambda x, y: x == y):
    """Edit distance between two sequences."""
    row = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        previous, row[0] = row[0], i
        for j, y in enumerate(b, 1):
            previous, row[j] = row[j], min(
                row[j] + 1, row[j - 1] + 1, previous + (not same(x, y)))
    return row[-1]


def similar(a, b):
    return 1 - distance(a, b) / max(len(a), len(b)) >= LOOSE_MATCH


def join_split_words(spoken, heard):
    """Join neighbours in `spoken` that `heard` has as one word: "flow chart" -> "flowchart"."""
    result, i = [], 0
    while i < len(spoken):
        pair = "".join(spoken[i:i + 2])
        if i + 1 < len(spoken) and pair in heard and pair not in spoken:
            result.append(pair)
            i += 2
        else:
            result.append(spoken[i])
            i += 1
    return result


def errors(reference, transcript):
    """Return counts, so several clips can be added up before dividing."""
    spoken, heard = words(reference), words(transcript)
    loose_spoken, loose_heard = join_split_words(spoken, heard), join_split_words(heard, spoken)
    return {
        "words": len(spoken),
        "exact": distance(spoken, heard),
        "loose": distance(loose_spoken, loose_heard, similar),
    }
