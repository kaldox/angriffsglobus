# Third-party content

The code in this repository is MIT-licensed, see [LICENSE](LICENSE). These parts
come from others and keep their own terms:

| Part | Origin | Terms |
|---|---|---|
| `static/welt/raster.bin`, `linien.bin`, `laender.json` | Country outlines from [Natural Earth](https://www.naturalearthdata.com/), taken from the npm package [world-atlas](https://github.com/topojson/world-atlas), country codes from [i18n-iso-countries](https://github.com/michaelwittig/node-i18n-iso-countries); converted with `werkzeug/welt_bauen.py` | Natural Earth: public domain. world-atlas: ISC. i18n-iso-countries: MIT |
| `static/welt/lichter.png`, and the night lights in the pictures under `docs/` | Computed with `werkzeug/lichter_bauen.py` from [DB-IP Lite](https://db-ip.com): bright where many IP addresses are located. Not a satellite image | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), IP Geolocation by [DB-IP](https://db-ip.com) |
| `static/schrift/` | [B612](https://github.com/polarsys/b612), reduced to the characters needed | [SIL Open Font License 1.1](static/schrift/LIZENZ.txt) |

**Not included:** the geolocation files (`werkzeug/ortsdaten_laden.py` downloads
them, DB-IP Lite, CC BY 4.0) and all attack data. The running globe fetches the
latter from the sources listed in the [README](README.en.md#data-sources). Their
terms apply to whoever runs it, regardless of the MIT license.

The Python packages in `requirements.txt` are installed from PyPI and keep their
own licenses.
