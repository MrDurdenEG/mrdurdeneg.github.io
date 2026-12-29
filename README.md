# MrDurdenEG — the security notebook

A self-contained Hugo blog for Yousef Elnagar's security research and CTF writeups. No theme submodule, JavaScript framework, font service, or package install is required.

## Preview locally

Use **Hugo Extended 0.161.1** (the version used by the GitHub Actions workflow):

```sh
hugo server --disableFastRender
```

Open the local address printed by Hugo, usually `http://localhost:1313/`.

## Browser checks

After building, run `node scripts/check-browser.mjs` with Node 24 and Chrome installed. Set `CHROME_BIN` if Chrome is installed in a nonstandard location. The check starts a temporary local server, exercises search, theme persistence, code copying, article navigation, and several mobile widths, and writes screenshots to `.preview/screenshots/`. The pull-request workflow runs this check on the GitHub-hosted Ubuntu runner and uploads the screenshots as a review artifact. The blog itself does not require Node.

## Build

```sh
hugo --minify --cleanDestinationDir --panicOnWarning
```

The production site is generated into `public/`. Treat that directory as build output; edit the source files instead. GitHub Actions builds pull requests for review and deploys changes pushed to `main` to GitHub Pages.

## Publish a writeup

```sh
hugo new content posts/my-writeup.md
```

Add your title, summary, tags, and categories to the front matter, then change `draft` to `false` when ready. Put screenshots in `static/images/` and reference them as `/images/filename.png`.

## Customize

- `hugo.toml`: identity, description, navigation, and social links.
- `assets/css/site.css`: design tokens, responsive layouts, and syntax colors.
- `assets/js/site.js`: search, theme preference, code copying, and reading progress.
- `layouts/`: homepage, article, archive, topic, and error templates.
- `content/about.md`: editable draft introduction for the About page.

The default theme is dark; readers can choose light and their preference is saved locally. Search loads the local `index.json` only when opened. Search supports `/` and `Ctrl/Cmd+K`; `Escape` closes the dialog. All article content, navigation, topic pages, and RSS remain usable with JavaScript disabled.

Existing article URLs are preserved. The CAT CTF 26 article uses the supplied replacement text, its author credit (0x7yl3r), and all 29 images. Its canonical URL credits the original Medium article; the blog's post remains at `/posts/post1/`. New content defaults to Yousef Elnagar. The About page can be edited in `content/about.md`.
