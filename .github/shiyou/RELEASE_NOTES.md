# shiyou release notes

Each release needs a `## <version>` section here. `shiyou-release.yml` publishes it as "What's new" on the GitHub
Release. Use `###` for headings inside a section, and keep each item on one line: GitHub shows line breaks in releases.

## 2.6.8

- The image and video generation tools now stay hidden until you configure a model of that kind. Before, shiyou could offer them because of a provider ID such as `openai` or a key in your environment, then call a model your API does not serve. List the model under its provider in a config file, or name it in `experimental.image_generate.model` or `experimental.video_generate.model`.

### New for Mac users since 2.6.5

- When there is no model to use yet, shiyou shows a short setup popup with an **Add provider** button. It appears once each time the app opens until a model is set up. The popup is in English and Simplified and Traditional Chinese; other languages show English.
- In Simplified and Traditional Chinese, the app now calls itself 识油 in its text, window titles and About page. The installed app, its files and its data folder are still named "shiyou".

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
