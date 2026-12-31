# Tab Errands

A small AI helper that lives in the side panel of Microsoft Edge and Google Chrome. It reads the page you are on, answers questions about it, and can click, fill in forms and open pages. It asks you before every one of those actions.

<img src="docs/screenshot.png" alt="Tab Errands asking permission to fill in the Full name field with Sam Example" width="320">

## What it costs

Tab Errands is free. It uses Claude, the AI made by Anthropic, and Claude is not free to use this way:

- You need your own Claude API key with prepaid credit. The smallest purchase is $5.
- A Claude Pro plan does not cover this. There is no free trial of the API.
- The panel shows a running estimate for each chat and asks before it passes the limit you choose.

These facts come from [Anthropic's pricing page](https://platform.claude.com/docs/en/about-claude/pricing), checked on 31 December 2026.

## Install it

1. On this page, click the green **Code** button, then **Download ZIP**.
2. Unzip the file and move the folder somewhere permanent, such as Documents. If you delete it later, the extension stops working.
3. Open your browser's extensions page. In Edge type `edge://extensions` in the address bar. In Chrome type `chrome://extensions`.
4. Turn on **Developer mode**.
5. Click **Load unpacked** and choose the folder named `extension`, inside the one you unzipped.
6. Click the puzzle-piece icon in the toolbar and pin **Tab Errands**.
7. Open any web page and click the Tab Errands icon. The panel opens and walks you through adding your key.

## Use it

- Click the icon on each tab you want it to see. It cannot see any other tab.
- Type an errand, such as "explain this page in simple words", and press Send.
- You can send more errands while it works. They wait in line and run in order.
- **Stop** stops it at once. **New chat** clears everything.

## Privacy and safety

- When you ask about a page, the page's text goes to Anthropic so Claude can answer. Avoid pages with private medical, banking or work information. Anthropic's own terms cover how it handles and keeps that text.
- There is no tracking, no account and no server. The author receives nothing.
- Your key stays in your browser and is sent only to Anthropic. Never share it or put it in a repository.
- It refuses to fill in fields it recognises as passwords, card details or one-time codes.
- Web pages can hide text meant to trick an AI. Tab Errands tells Claude to ignore such text, but no AI does that perfectly. Read each approval card before you say yes.
- Claude can make mistakes. Check anything important.

## For developers

```
npm install
npm test                 # the agent loop
npm run build            # writes the extension folder
npx playwright install chromium
npm run test:browser     # the real extension, with scripted replies instead of Claude
```

| File | What it does |
| --- | --- |
| `src/agent.js` | The loop: ask Claude, run tools, send results back |
| `src/tools.js` | The tools. Add your own here |
| `src/page.js` | The code that reads and acts on a web page |
| `src/panel.js` | The side panel and the line of waiting errands |
| `static/` | The panel's page, styles, icons and manifest |
| `extension/` | The finished extension. Do not edit it; run the build |

It reads only the main part of a page, so content inside embedded frames, such as some payment forms, is not visible to it.

## Credits and licence

Tab Errands is under the [MIT licence](LICENSE). It includes Anthropic's TypeScript SDK, OpenTelemetry API and Zod. Their licences are in [`extension/THIRD_PARTY_LICENSES.txt`](extension/THIRD_PARTY_LICENSES.txt).

Tab Errands is an independent project. It is not made or endorsed by Anthropic, Google or Microsoft.
