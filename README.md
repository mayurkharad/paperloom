<div align="center">

<img src="docs/logo.svg" width="88" alt="">

# Paperloom

**A calm desktop workshop for PDF files.**<br>
Read, edit, sign, convert, scan and protect documents on your own computer, without uploading them.

[![Build](https://github.com/mayurkharad/paperloom/actions/workflows/build.yml/badge.svg)](https://github.com/mayurkharad/paperloom/actions/workflows/build.yml)
[![Release](https://img.shields.io/github/v/release/mayurkharad/paperloom?color=0f5a48)](https://github.com/mayurkharad/paperloom/releases/latest)
[![License: AGPL v3](https://img.shields.io/badge/license-AGPL--3.0-0f5a48)](LICENSE)

[**Download**](https://github.com/mayurkharad/paperloom/releases/latest) · [What it does](#what-it-does) · [Privacy](#privacy) · [Build it yourself](#build-it-yourself)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/home-dark.png">
  <img src="docs/images/home.png" width="880" alt="The Paperloom home screen: recent documents on a dark green desk, with every tool listed below">
</picture>

</div>

## Why Paperloom

Most PDF chores are small: join two files, fix a date, sign a page, send something smaller. They should not need an account, a monthly plan or a stranger's server. Paperloom opens like any other program, keeps several documents open in tabs, and does the work right where your files already are.

## What it does

|                     |                                                                                                                                            |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| **Read**            | Several PDFs in tabs, page thumbnails, contents, search, two-page view, dark pages, printing                                               |
| **Pages**           | Combine, split, rearrange, pick out, delete, turn, trim margins                                                                            |
| **Write and mark**  | Rewrite text in place, draw, highlight, add pictures, sign by hand or with a certificate, fill in and build forms, number pages, watermark |
| **Make a PDF from** | Word, PowerPoint, Excel, pictures (including iPhone photos), web pages, paper scanned with your phone or webcam                            |
| **Turn a PDF into** | Word, PowerPoint, Excel, pictures, Markdown, an archive copy (PDF/A)                                                                       |
| **Tidy up**         | Make files smaller, make scans searchable, repair damaged files                                                                            |
| **Keep private**    | Add or remove a password, black out details for good                                                                                       |
| **Read closely**    | Compare two versions, summarize, translate                                                                                                 |
| **Routines**        | Save several steps as one and run them on a whole pile of files                                                                            |

<table>
  <tr>
    <td width="50%"><img src="docs/images/viewer.png" alt="Reading a report with page thumbnails and three documents open in tabs"></td>
    <td width="50%"><img src="docs/images/compare.png" alt="Two versions of an agreement side by side with the changed words listed"></td>
  </tr>
  <tr>
    <td><b>Read.</b> Every document gets its own tab.</td>
    <td><b>Compare versions.</b> See exactly which words changed.</td>
  </tr>
</table>

<img src="docs/images/redact.png" alt="Email address, phone number and bank account found and marked in an agreement">

**Black out details.** Paperloom finds email addresses, phone, card and account numbers for you. The words are deleted from the new file, not hidden under a black box.

## Install

Get the latest version from the [releases page](https://github.com/mayurkharad/paperloom/releases/latest).

**Windows 10 and 11.** Run `Paperloom-Setup-….exe`. The installer is not signed with a paid certificate, so Windows may say it does not know the publisher. Choose _More info_, then _Run anyway_.

**Mac with Apple silicon.** Open the `.dmg` and drag Paperloom to Applications. The first time, macOS will refuse to open it because the app is not notarized. Go to _System Settings → Privacy & Security_ and choose _Open Anyway_.

To make Paperloom your PDF reader, open its settings and follow _Open PDFs with Paperloom_.

## Privacy

Your documents are opened, changed and saved on your computer. There is no account, no tracking and no upload. Paperloom goes online only when you ask for something that needs it:

- A text recognition or translation **language** is downloaded once, the first time you pick it.
- **Web page to PDF** loads the address you type.
- **Scanning with your phone** sends the photos straight to your computer over your own Wi-Fi.
- **Ask Claude** is optional and off until you add your own Anthropic key. It sends the text of the document you ask about to Anthropic.

## Good to know

- Every tool saves a new file. Your original stays as it was.
- Converting a PDF to Word, PowerPoint or Excel rebuilds the layout from what is on the page. Complicated designs may need a little tidying.
- Archive copies are written in PDF/A form, but they have not been checked by an official validator. Have them checked if you have a legal duty to archive.

## Build it yourself

You need [Node.js](https://nodejs.org) 24 or newer.

```sh
git clone https://github.com/mayurkharad/paperloom.git
cd paperloom
npm install
npm run dev
```

| Command            | What it does                                  |
| ------------------ | --------------------------------------------- |
| `npm run dev`      | Builds and starts the app                     |
| `npm test`         | Checks the PDF engine                         |
| `npm run test:app` | Builds the app and clicks through it          |
| `npm run check`    | Checks types and formatting                   |
| `npm run dist:win` | Makes the Windows installer in `dist/`        |
| `npm run dist:mac` | Makes the Mac disk image in `dist/`, on a Mac |

On Windows, keep the project in a folder with a short path. The installer tool fails when paths grow longer than about 260 characters.

To publish a new version, change `version` in `package.json`, write `docs/releases/v<version>.md`, and run the **Build** workflow on GitHub with the release box ticked. It tests and packages the app on Windows and macOS, then puts both downloads on the releases page.

### How it fits together

```
src/engine     works on PDF files, in a process of its own
src/main       windows, printing, Office files, phone scanning, the job runner
src/preload    the narrow bridge between the two sides
src/renderer   everything you see, in React
src/shared     the list of tools and the types they share
tests          engine checks, and a run through the real app
```

The heavy lifting is done by excellent free software: [MuPDF](https://mupdf.com), [LibreOffice](https://www.libreoffice.org), [Ghostscript](https://www.ghostscript.com), [qpdf](https://qpdf.org), [Tesseract](https://github.com/tesseract-ocr/tesseract), [PDF.js](https://mozilla.github.io/pdf.js/) and [Bergamot](https://browser.mt), most of it compiled to WebAssembly. The full list is in [THIRD-PARTY.md](THIRD-PARTY.md).

Found a problem or have an idea? [Open an issue](https://github.com/mayurkharad/paperloom/issues). Please don't attach private documents, because everyone can see them.

## License

Paperloom is free software under the [GNU Affero General Public License 3.0](LICENSE) or later. You may use, study, share and change it. If you pass on a changed version, share its source under the same license.
