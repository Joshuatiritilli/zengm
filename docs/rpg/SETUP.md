# Running the game on your computer

One-time setup:

1. Install Node.js 24 (https://nodejs.org) and then run `npm install -g pnpm@12` in a terminal.
2. Get the code: `git clone https://github.com/joshuatiritilli/zengm.git` and `cd zengm`.
3. `pnpm install`
4. Copy `.env.rpg.example` to `.env.rpg` and paste your Anthropic API key after `ANTHROPIC_API_KEY=`.
   (Get a key at https://console.anthropic.com. The file is ignored by git, so the key is never uploaded.)

Each time you play:

1. In the `zengm` folder run `node --run dev`.
2. Open http://localhost:3000, create or open a league, and click "Executive Office" in the menu.

Your saves live in the browser on this computer (IndexedDB), so use the same browser each time.
