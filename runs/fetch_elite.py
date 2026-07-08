"""
Fetch non-Substack elite-pool candidates into elite-candidates/ via trafilatura.
Output format matches pool/: '# Title' + blank line + clean body, nothing else.
(Substack candidates go through `npm run pool -- add` with POOL_DIR override.)
"""
import re, sys, time
from pathlib import Path
import trafilatura

OUT = Path(__file__).parent.parent / "elite-candidates"
OUT.mkdir(exist_ok=True)

# id -> (url, title)  — titles set explicitly so no venue/author metadata leaks in
TARGETS = {
    # batch 1 (indie, non-Substack)
    "painkillers":        ("https://dynomight.net/painkillers/", "You're probably taking the wrong painkiller"),
    "alt-turkey":         ("https://slimemoldtimemold.com/2025/11/26/the-cybernetics-of-alternative-turkey/", "The Cybernetics of Alternative Turkey"),
    "thiel-antichrist":   ("https://www.applieddivinitystudies.com/antichrist/", "Peter Thiel and the Antichrist"),
    "fertility-eng":      ("https://www.jenn.site/fertility-crisis/", "Less social engineering and more actual engineering for this fertility crisis, please"),
    # batch 3 (diversity: WIP / Asterisk / Noema / PDR / Aeon)
    "datacenters-plug":   ("https://worksinprogress.co/issue/why-american-data-centers-cant-plug-in/", "Why American data centers can't plug in"),
    "wild-vaccines":      ("https://worksinprogress.co/issue/why-we-should-vaccinate-wild-animals/", "Why we should vaccinate wild animals"),
    "alberta-rats":       ("https://worksinprogress.co/issue/albertas-war-on-rats/", "How Alberta eradicated rats"),
    "samurai-city":       ("https://worksinprogress.co/issue/samurai-city/", "Samurai city"),
    "observational":      ("https://asteriskmag.com/issues/14/in-praise-of-observational-evidence", "In Praise of Observational Evidence"),
    "prediction-markets": ("https://asteriskmag.com/issues/14/are-prediction-markets-good-for-anything", "Are Prediction Markets Good for Anything?"),
    "rust-in-numbers":    ("https://asteriskmag.com/issues/14/rust-in-numbers", "Rust in Numbers"),
    "wargames":           ("https://asteriskmag.com/issues/14/shall-we-play-a-game", "Shall We Play a Game?"),
    "language-birth":     ("https://asteriskmag.com/issues/13/language-birth", "Language Birth"),
    "science-fairs":      ("https://asteriskmag.com/issues/13/rethinking-high-school-science-fairs", "Rethinking High-School Science Fairs"),
    "taiwan-chips":       ("https://asteriskmag.com/issues/13/the-institute-behind-taiwan-s-chip-dominance", "The Institute Behind Taiwan's Chip Dominance"),
    "mars-delusion":      ("https://www.noemamag.com/the-mars-delusion/", "The Mars Delusion"),
    "animal-culture":     ("https://www.noemamag.com/heritage-exists-beyond-humankind/", "Animals Have Culture, Too"),
    "ai-see-world":       ("https://www.noemamag.com/how-ais-see-our-world/", "How AIs See Our World"),
    "machine-consider":   ("https://www.noemamag.com/when-the-machines-deserve-our-consideration/", "When The Machines Deserve Our Consideration"),
    "lost-worlds":        ("https://publicdomainreview.org/essay/gratacap-curator-in-lost-worlds/", "A Curator in Lost Worlds"),
    "vegetable-lamb":     ("https://publicdomainreview.org/essay/animal-vegetable-lamb/", "Animal, Vegetable, Lamb: The Zoophyte from Tartary"),
    "velocipede":         ("https://publicdomainreview.org/essay/twilight-of-the-velocipede/", "Twilight of the Velocipede: Typesetting Races before the Age of Linotype"),
    "mail-order-magic":   ("https://publicdomainreview.org/essay/magic-by-return-of-post/", "Magic by Return of Post: How Mail Order Delivered the Occult"),
    "illegible-benefits": ("https://aeon.co/essays/what-we-cant-measure-about-ai-yet", "Illegible benefits"),
    "flourishing":        ("https://aeon.co/essays/it-doesnt-have-to-be-us-versus-nature", "The measure of flourishing"),
    "what-is-this-rock":  ("https://aeon.co/essays/the-strange-rocks-that-wouldnt-exist-without-us", "What is this rock?"),
    "philosophy-of-home": ("https://aeon.co/essays/what-ancient-philosophy-really-thought-about-domestic-life", "A philosophy of home"),
}

only = set(sys.argv[1:])
failed = []
for fid, (url, title) in TARGETS.items():
    if only and fid not in only:
        continue
    dest = OUT / f"{fid}.md"
    if dest.exists() and not only:
        print(f"[skip] {fid} exists")
        continue
    html = trafilatura.fetch_url(url)
    if not html:
        print(f"[FAIL] {fid}: fetch returned nothing")
        failed.append(fid)
        continue
    text = trafilatura.extract(html, include_comments=False, include_tables=False,
                               favor_precision=True, url=url)
    if not text or len(text.split()) < 300:
        print(f"[FAIL] {fid}: extraction too short ({0 if not text else len(text.split())} words)")
        failed.append(fid)
        continue
    text = re.sub(r"\n{3,}", "\n\n", text.strip())
    dest.write_text(f"# {title}\n\n{text}", encoding="utf-8")
    print(f"[ok]   {fid}: {len(text.split())} words")
    time.sleep(1.5)

if failed:
    print(f"\nFAILED ({len(failed)}): {', '.join(failed)}")
