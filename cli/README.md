# indie-app-tools

App Store and Google Play data for indie developers, in your terminal and for
your AI assistant: where your app ranks, its position for each keyword, its
reviews, and how crowded a niche is. Free, open source, no account or API key.

The command-line side of [indieapptools.com](https://indieapptools.com).

```sh
npx indie-app-tools ranking https://apps.apple.com/us/app/duolingo/id570060128 --scan major
```

```
Duolingo: Learn Languages  Duolingo, Inc · App Store
#1 in Education · Top Free · 🇺🇸 United States
not in the overall top 100

Charts in 29 of 29 other stores:
store                    rank
🇬🇧 United Kingdom        #1
…
```

## Commands

An app can be a store link, an App Store ID (`id570060128`) or a Google Play
package name (`com.duolingo`); the store is picked from it.

| Command | What it does | Options |
|---|---|---|
| `ranking <app>` | Rank in its category and overall (App Store: top 100, Google Play: top 200) | `--country us` `--chart free\|paid\|grossing` `--category <id>\|all` `--scan major\|all` |
| `keywords <app> <keyword>…` | Search position for each keyword, with the top result | `--country us` |
| `reviews <app>` | The newest reviews and a star breakdown | App Store: `--country us,gb\|major\|all` · Google Play: `--lang en,de\|major` · `--limit 500` `--show 10` |
| `niche <term>` | How crowded a niche is: top 20 apps, a 0–100 opportunity score and findings | `--country us` `--play` |
| `info <app>` | Name, developer, rating, category, price | `--country us` |
| `mcp` | Run as an MCP server (below) | |

Every command takes `--json`; `keywords`, `reviews` and `niche` also take
`--csv`. Errors go to stderr with exit code 1.

```sh
npx indie-app-tools keywords com.duolingo "learn spanish" "language app" --country de
npx indie-app-tools reviews id570060128 --country us,gb --csv > reviews.csv
npx indie-app-tools niche "habit tracker" --json
```

## For AI assistants (MCP)

`indie-app-tools mcp` is an [MCP](https://modelcontextprotocol.io) server, so
Claude, Cursor, ChatGPT and other assistants can use the tools directly: ask
"where does my app rank in Germany, and which keywords is it missing?" and
they call them. Tools: `app_info`, `app_ranking`, `keyword_positions`,
`app_reviews`, `niche_research`.

**Claude Code**

```sh
claude mcp add indie-app-tools -- npx -y indie-app-tools mcp
```

**Claude Desktop, Cursor and others**: add to the app's MCP settings
(`claude_desktop_config.json`, `.cursor/mcp.json`, …):

```json
{
  "mcpServers": {
    "indie-app-tools": { "command": "npx", "args": ["-y", "indie-app-tools", "mcp"] }
  }
}
```

Agents that run shell commands can also use the CLI with `--json`.

## Where the data comes from

- **App Store:** Apple's public iTunes Search, lookup and RSS (charts, reviews)
  services. Apple's review feed currently returns nothing for many countries;
  there the reviews shown on the public App Store page are used instead (about
  10 per country, Apple's pick rather than the newest).
- **Google Play:** the same requests Google Play's own website makes (no public
  API exists). Its web search shows only about the first 20–30 apps per term,
  and has no release or update dates, so `niche --play` scores competition and
  quality only.

Requests go straight from your machine to Apple and Google; nothing passes
through indieapptools.com and nothing is stored. Please keep usage gentle: the
stores may slow down or refuse very heavy use.

Needs Node.js 18 or newer. MIT licensed. Source:
[github.com/yundlmn/indie-app-tools](https://github.com/yundlmn/indie-app-tools)
(`cli/` for this package; it shares its store code with the website).
