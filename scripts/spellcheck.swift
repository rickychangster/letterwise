// Prints, for each word on stdin, whether macOS's British and American
// spell checkers accept it: "word<TAB>1/0 (en_GB)<TAB>1/0 (en_US)".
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
    print("\(w)\t\(accepted(w, "en_GB") ? 1 : 0)\t\(accepted(w, "en_US") ? 1 : 0)")
}
