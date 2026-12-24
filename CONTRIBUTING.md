# Contributing to Angriffsglobus

Thanks for your interest! A few notes:

## What helps most

- **Translations.** The interface is German only. All texts live in
  `static/index.html`, `static/app.js` and `quellen.py`.
- **Another home country.** Switzerland is built in (`EIGEN` in
  `static/app.js`). Making it a setting would open the globe to everyone else.
- **Better patterns** for recognising known vulnerabilities (`MUSTER` in
  `quellen.py`), each with its CVE number and a test.

## Try it without real data

```bash
python werkzeug/beispiel.py
```

shows the complete globe with invented data. It never goes online, so it is the
best way to work on the interface.

## Running tests

```bash
pip install --require-hashes -r requirements-test.txt
python -m pytest -q
```

No test talks to a real data source; all of them are simulated. To check the page
in a real browser as well:

```bash
python tests/seite_im_browser.py google-chrome      # or the path to Chrome or Chromium
```

## Style

- **Never invent attacks.** Everything on the globe comes from a source. What is
  estimated or decoration is labelled as such on the page.
- No libraries, fonts or scripts from other servers. The Content Security
  Policy blocks them anyway, and a test checks for it.
- Text from outside is always inserted as text, never as HTML.
- A new data source needs its terms documented at the top of `quellen.py`, a
  sensible interval, a size limit and a test for its failure.
- Code and comments are German, short and plain.

## Privacy

Never commit real attacker addresses, tokens or stored data. `ortsdaten/`,
`stand/`, `geheim/` and `.env` are git-ignored for this reason. Screenshots are
made with `werkzeug/beispiel.py`; its addresses come from 198.18.0.0/15, a range
reserved for benchmarks that belongs to nobody.
