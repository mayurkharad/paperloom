# Software inside Paperloom

Paperloom is free software under the GNU Affero General Public License 3.0 or later. It is built with:

| Part                                                                                                                   | Does what                         | License                      |
| ---------------------------------------------------------------------------------------------------------------------- | --------------------------------- | ---------------------------- |
| MuPDF                                                                                                                  | Reads, edits and draws PDF files  | AGPL-3.0                     |
| Ghostscript (ghostpdl-wasm)                                                                                            | PDF/A and last-resort repair      | AGPL-3.0                     |
| LibreOffice (WebAssembly build)                                                                                        | Word, PowerPoint and Excel to PDF | MPL-2.0                      |
| qpdf                                                                                                                   | Passwords and file checks         | Apache-2.0                   |
| Tesseract, tesseract.js                                                                                                | Text recognition                  | Apache-2.0                   |
| Bergamot Translator, Mozilla language models                                                                           | Translation                       | MPL-2.0                      |
| libheif                                                                                                                | iPhone photos                     | LGPL-3.0                     |
| PDF.js                                                                                                                 | The viewer                        | Apache-2.0                   |
| Electron, Chromium                                                                                                     | The application window            | MIT, BSD-3-Clause and others |
| AndroidX (Activity, Core, WebKit), Kotlin                                                                              | The Android app                   | Apache-2.0                   |
| pdf-lib, docx, PptxGenJS, ExcelJS, JSZip, diff, node-forge, qrcode, React, Lucide, Anthropic SDK, buffer, noble-hashes | Various                           | MIT, ISC, BSD-3-Clause       |
| Instrument Sans, Caveat, Dancing Script, Sacramento                                                                    | Typefaces                         | SIL Open Font License 1.1    |
| Homemade Apple                                                                                                         | Typeface                          | Apache-2.0                   |

The LibreOffice build is changed by `scripts/patch-office.mjs`, which says what and why.
