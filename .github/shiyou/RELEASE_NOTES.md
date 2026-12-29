# shiyou release notes

Each release needs a `## <version>` section here. `shiyou-release.yml` publishes it as "What's new" on the GitHub
Release. Use `###` for headings inside a section, and keep each item on one line: GitHub shows line breaks in releases.

## 2.6.11

- Windows x64 only. Setup now installs a private copy of LibreOffice alongside shiyou. No separate MSI, system PATH change or Office file association change is needed.
- Word skills can convert legacy Word 97–2003 documents (.doc) to .docx before reading or editing. Keep the original and check formatting after conversion.

## 2.6.10

- Windows x64 only. Office previews, Chinese fonts, Chromium for PDF and web previews, and Impeccable come with the installer.
- Includes private Python and Node runtimes, document libraries, Pandoc, Poppler, qpdf, and English and simplified Chinese OCR. The optional LibreOffice MSI is in `runtime/optional`. Setup does not run it.
- Removes the bundled MinerU skill. Users keep their own skills and data.
- Intranet mode keeps local models and MCP available. Public web search, external images, online plugin installation and automatic downloads are disabled. For arbitrary third-party programs and shells, deploy outbound controls on the network or a dedicated account. See `runtime/INTRANET.md` and `runtime/intranet-policy.ps1` in the install folder.

## 2.6.9

- This release is for Windows only. There is no macOS installer for 2.6.9, so Mac users stay on 2.6.5.
- shiyou now comes with 54 open source skills: Word, PowerPoint, Excel and PDF (Anthropic), a skill creator, Modern Web Guidance and Chrome extensions (Google Chrome), Superpowers, Matt Pocock's skills, Impeccable, Archify, Cloudflare's security audit and MinerU. They appear on Extensions > Skills. A skill of your own with the same name is used instead.
- Some skills need programs that shiyou does not include: Python for Word, PowerPoint, Excel and PDF; Node.js for creating Word and PowerPoint files and for Archify; LibreOffice, Pandoc and Poppler for converting, reading and previewing; MinerU 4 for the MinerU skill. The Office, PDF, MinerU and Impeccable skills tell the agent to ask before it installs or downloads anything.
- Impeccable downloads its engine (about 30 MB) from GitHub the first time you use it.
- Usage reports and update checks of the bundled skills' tools are off. Modern Web Guidance reads its guides from the installed app.
- MinerU's license adds terms to Apache 2.0: a commercial license above 100 million monthly users or USD 20 million monthly revenue, and online services must state that they use MinerU.

## 2.6.8

- This release is for Windows only. There is no macOS installer for 2.6.8, so Mac users stay on 2.6.5.
- The image and video generation tools now stay hidden until you configure a model of that kind. Before, shiyou could offer them because of a provider ID such as `openai` or a key in your environment, then call a model your API does not serve. List the model under its provider in a config file, or name it in `experimental.image_generate.model` or `experimental.video_generate.model`.

## 2.6.7

- This release is for Windows only. There is no macOS installer for 2.6.7, so Mac users stay on 2.6.5.
- In Simplified and Traditional Chinese, the app now calls itself 识油 in its text, window titles and About page. The installed app, its files and its data folder are still named "shiyou".

## 2.6.6

- This release is for Windows only. There is no macOS installer for 2.6.6, so Mac users stay on 2.6.5.
- When there is no model to use yet, shiyou now shows a short setup popup with an **Add provider** button. It appears once each time the app opens until a model is set up.
- The popup is in English and Simplified and Traditional Chinese. Other languages show English.

## 2.6.5

- shiyou no longer contacts OpenCode, Google or GitHub on its own.
- Details for newly launched models now arrive with each shiyou update. Your configured providers are unaffected.
- The built-in browser's engine now downloads the first time you open a page, so that first page takes longer on a fresh install.
- Icons beside links in replies now come from the linked site itself, so a site without one shows no icon.
- Git references (`references` with a `repository`) in a project's config are no longer downloaded. Local folder references still work.

## 2.6.4

- Pairing and the preset providers are gone.
- Your own providers are on Settings > Providers, and MCP servers on Extensions > MCPs.
- Skills can be imported from a zip (with env.json variables) and deleted on Extensions > Skills.
