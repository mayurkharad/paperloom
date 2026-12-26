<div align="center">

<img src="docs/logo.svg" width="88" alt="">

# Paperloom

**Every PDF tool, on your own device.**<br>
View, edit, sign, convert, scan and protect PDFs on Windows, Mac and Android, without uploading them.

[![Build](https://github.com/mayurkharad/paperloom/actions/workflows/build.yml/badge.svg)](https://github.com/mayurkharad/paperloom/actions/workflows/build.yml)
[![Release](https://img.shields.io/github/v/release/mayurkharad/paperloom?color=2666ab)](https://github.com/mayurkharad/paperloom/releases/latest)
[![License: AGPL v3](https://img.shields.io/badge/license-AGPL--3.0-2666ab)](LICENSE)

[**Download**](https://github.com/mayurkharad/paperloom/releases/latest) · [What it does](#what-it-does) · [Privacy](#privacy) · [Build it yourself](#build-it-yourself)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/home-dark.png">
  <img src="docs/images/home.png" width="880" alt="The Paperloom home screen: search and recent files at the top, and a tile for every tool below">
</picture>

</div>

## Why Paperloom

Most PDF chores are small: join two files, fix a date, sign a page, send something smaller. They should not need an account, a monthly plan or a stranger's server. Paperloom opens like any other app, keeps several documents open at once, and does the work right where your files already are.

## What it does

|                      |                                                                                                                                               |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| **View**             | Several PDFs at once, page thumbnails, contents, search, two-page view, dark pages, printing                                                  |
| **Organize**         | Merge, split, organize, extract, remove and rotate pages                                                                                      |
| **Optimize**         | Compress, repair, OCR                                                                                                                         |
| **Convert to PDF**   | Word, PowerPoint, Excel, images (including iPhone photos), HTML, paper scanned with your camera                                               |
| **Convert from PDF** | Word, PowerPoint, Excel, images, Markdown, PDF/A                                                                                              |
| **Edit**             | Change text in place, draw, highlight, add images, sign by hand or with a certificate, fill in and build forms, page numbers, watermark, crop |
| **Security**         | Protect, unlock, redact                                                                                                                       |
| **Review**           | Compare, summarize, translate                                                                                                                 |
| **Workflows**        | Save several steps as one and run them on many files                                                                                          |

The Android app has the same tools except Word, PowerPoint and Excel to PDF, which need an Office engine too large for a phone.

<table>
  <tr>
    <td width="50%"><img src="docs/images/viewer.png" alt="Reading a report, with three documents open in tabs"></td>
    <td width="50%"><img src="docs/images/compare.png" alt="Two versions of an agreement side by side with the changed words listed"></td>
  </tr>
  <tr>
    <td><b>View.</b> Every document gets its own tab.</td>
    <td><b>Compare PDF.</b> See exactly which words changed.</td>
  </tr>
</table>

<img src="docs/images/redact.png" alt="Email address, phone number and bank account found and marked in an agreement">

**Redact PDF.** Paperloom finds email addresses, phone, card and account numbers for you. The words are deleted from the new file, not hidden under a black box.

## Install

Get the latest version from the [releases page](https://github.com/mayurkharad/paperloom/releases/latest).

**Windows 10 and 11.** Run `Paperloom-Setup-….exe`. The installer is not signed with a paid certificate, so Windows may say it does not know the publisher. Choose _More info_, then _Run anyway_.

**Mac with Apple silicon.** Open the `.dmg` and drag Paperloom to Applications. The first time, macOS will refuse to open it because the app is not notarized. Go to _System Settings → Privacy & Security_ and choose _Open Anyway_.

**Android 10 and newer.** Open `Paperloom-….apk` on your phone. If Android asks, allow your browser or file app to install apps. A Google Play version is being prepared. Google will sign that one, so to move to it you will need to uninstall this one first.

To make Paperloom your PDF reader on a computer, open its settings and follow _Open PDFs with Paperloom_.

## Privacy

Your documents are opened, changed and saved on your own device. There is no account, no tracking and no upload. The full [privacy policy](PRIVACY.md) is short. Paperloom goes online only when you ask for something that needs it:

- A text recognition or translation **language** is downloaded once, the first time you pick it.
- **HTML to PDF** loads the address you type.
- **Scanning with your phone** sends the photos straight to your computer over your own Wi-Fi.
- **Ask Claude**, on computers only, is optional and off until you add your own Anthropic key. It sends the text of the document you ask about to Anthropic.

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

### Android

The phone app shows the same screens and runs the same engine inside Android's own web view, so it needs no native libraries. You need [Android Studio](https://developer.android.com/studio), or a JDK 17 or newer with Gradle 9.6 and the Android SDK.

```sh
npm run build:android
cd android
gradle assembleDebug
```

`npm run test:mobile` tries the phone version in a phone-sized browser window. The **Android** workflow on GitHub builds the app, runs every tool on Android 10, 15 and 16, and scans the finished app with [MobSF](https://github.com/MobSF/Mobile-Security-Framework-MobSF). The `.apk` in the releases is the one built and tested there, signed afterwards with the publisher's key. Its certificate has this SHA-256 fingerprint:

```
EE:EA:3C:B4:DD:FE:F1:58:E3:FC:5E:48:7C:1A:10:FC:09:FE:BA:AD:AC:32:BF:12:E3:E1:B2:71:32:EE:33:FC
```

### How it fits together

```
src/engine     works on PDF files, in a process of its own
src/main       windows, printing, Office files, phone scanning, the job runner
src/preload    the narrow bridge between the two sides
src/renderer   everything you see, in React
src/mobile     what is different on a phone
android        the Android app around it: files, sharing, printing, key store
src/shared     the list of tools and the types they share
tests          engine checks, and a run through the real apps
```

The heavy lifting is done by excellent free software: [MuPDF](https://mupdf.com), [LibreOffice](https://www.libreoffice.org), [Ghostscript](https://www.ghostscript.com), [qpdf](https://qpdf.org), [Tesseract](https://github.com/tesseract-ocr/tesseract), [PDF.js](https://mozilla.github.io/pdf.js/) and [Bergamot](https://browser.mt), most of it compiled to WebAssembly. The full list is in [THIRD-PARTY.md](THIRD-PARTY.md).

Found a problem or have an idea? [Open an issue](https://github.com/mayurkharad/paperloom/issues). Please don't attach private documents, because everyone can see them.

## License

Paperloom is free software under the [GNU Affero General Public License 3.0](LICENSE) or later. You may use, study, share and change it. If you pass on a changed version, share its source under the same license.
