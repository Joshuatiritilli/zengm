# Running the game on your computer

No paid AI account is needed. Characters run on a free model on your own computer.

One-time setup:

1. Install Node.js 24 (https://nodejs.org) and then run `npm install -g pnpm@12` in a terminal.
2. Get the code: `git clone https://github.com/joshuatiritilli/zengm.git` and `cd zengm`.
3. `pnpm install`
4. Install Ollama from https://ollama.com and open it.
5. In a terminal run `ollama pull qwen3:8b` (about a 5 GB download). On a laptop with less than 8 GB of video memory,
   use `ollama pull qwen3:4b` and pick the Performance preset in AI Settings.

Each time you play:

1. Make sure Ollama is running (it usually starts with your computer).
2. In the `zengm` folder run `node --run dev`.
3. Open http://localhost:3000, create or open a league, and click "Executive Office" in the menu.

AI Settings (Tools menu, or the link under the chat) shows whether the AI is connected, lets you test it, switch
presets or models, and optionally use another computer on your home network or a paid service.

Use Chrome or Edge. The browser built into the Claude desktop app fails to start the game (a SharedWorker loading
error in that browser, not in the game code).

Your saves live in the browser on this computer (IndexedDB), so use the same browser each time.
