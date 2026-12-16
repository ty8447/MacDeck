//! The few texts that are not on the page of the app: the tray menu and what the deck itself shows.
//! The translations are those of the page, in src/lang.
use std::collections::HashMap;
use std::sync::{OnceLock, RwLock};

static NOW: RwLock<&str> = RwLock::new("en");
type Texts = HashMap<&'static str, HashMap<String, String>>;

fn texts() -> &'static Texts {
    static T: OnceLock<Texts> = OnceLock::new();
    T.get_or_init(|| {
        let files = [("es", include_str!("../../src/lang/es.json")), ("fr", include_str!("../../src/lang/fr.json")), ("de", include_str!("../../src/lang/de.json")), ("pt", include_str!("../../src/lang/pt.json"))];
        files.into_iter().map(|(c, s)| (c, serde_json::from_value(serde_json::from_str::<serde_json::Value>(s).expect("lang")["texts"].take()).expect("texts"))).collect()
    })
}

/// `want` is empty for the language of the computer.
pub fn choose(want: &str) {
    let code = if want.is_empty() { sys_locale::get_locale().unwrap_or_default() } else { want.to_string() };
    let code = code.get(..2).unwrap_or("en").to_lowercase();
    *NOW.write().unwrap() = texts().keys().find(|c| **c == code).copied().unwrap_or("en");
}

pub fn tr(text: &str) -> String {
    texts().get(*NOW.read().unwrap()).and_then(|t| t.get(text)).cloned().unwrap_or_else(|| text.into())
}

pub fn locale() -> chrono::Locale {
    match *NOW.read().unwrap() {
        "es" => chrono::Locale::es_ES,
        "fr" => chrono::Locale::fr_FR,
        "de" => chrono::Locale::de_DE,
        "pt" => chrono::Locale::pt_BR,
        _ => chrono::Locale::en_US,
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn every_language_has_the_texts_of_the_deck() {
        for (c, t) in super::texts() {
            for s in ["Open Mac Deck", "Quit Mac Deck", "Muted", "Free", "Now", "press to join", "Meeting", "Meetings"] {
                assert!(t.contains_key(s), "{c}: {s}");
            }
        }
    }
}
