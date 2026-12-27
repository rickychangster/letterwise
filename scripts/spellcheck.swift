// Prints, for each word on stdin, whether macOS's British, American and
// Canadian spell checkers accept it: "word<TAB>en_GB<TAB>en_US<TAB>en_CA" (1/0).
// Used by scripts/build_uk.py. macOS only; results can vary a little
// between macOS versions, which is why data/uk-spellings.json is committed.
//
//   printf 'colour\ncolor\n' | swift scripts/spellcheck.swift
import AppKit

let checker = NSSpellChecker.shared
func accepted(_ word: String, _ language: String) -> Bool {
    checker.checkSpelling(of: word, startingAt: 0, language: language, wrap: false,
                          inSpellDocumentWithTag: 0, wordCount: nil).location == NSNotFound
}
while let line = readLine() {
    let w = line.trimmingCharacters(in: .whitespaces)
    if w.isEmpty { continue }
    print("\(w)\t\(accepted(w, "en_GB") ? 1 : 0)\t\(accepted(w, "en_US") ? 1 : 0)\t\(accepted(w, "en_CA") ? 1 : 0)")
}
