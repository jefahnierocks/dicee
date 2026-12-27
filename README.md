# Dicee

A multiplayer dice game for the browser that shows you the odds while you play.

**[Play at dicee.games](https://dicee.games)**. There's no app to install.

I made it to play with family, and to find out how a real-time game works by building one.
It's a experiment, not a commercial product.

- **Play alone or together:** against computer opponents with different styles, or with
  friends in a shared room. Others can watch.
- **See the odds, if you want them:** a probability engine written in Rust works out every
  possible roll exactly and suggests a move for the turn. You choose how much help
  to see.
- **The server keeps score:** in multiplayer the server rolls the dice and checks every
  move.

## How it's built

| Layer | Technology |
|---|---|
| Frontend | SvelteKit 2 (Svelte 5) on a Cloudflare Worker with Workers Static Assets |
| Game engine | Rust compiled to WebAssembly |
| Realtime | Cloudflare Worker with SQLite Durable Objects and WebSocket hibernation |
| Auth and data | Supabase (Postgres, Row Level Security) |
| Simulation | TypeScript experiment framework plus Python analysis |

## Project structure

```text
packages/
  engine/        # Rust probability engine
  web/           # SvelteKit frontend
  cloudflare-do/ # Worker and Durable Objects (game rooms, lobby)
  shared/        # Shared domain types and validation schemas
  simulation/    # Seeded AI simulations and experiments
  analysis/      # Python statistics and visualization
supabase/        # Migrations and pgTAP tests
```

## Development

Versions: `.mise.toml`; [native mise activation and policy](docs/development/toolchain.md). Enter the project from a zsh session with mise activated. Agents and CI can prefix commands with `MISE_EXEC_AUTO_INSTALL=0 mise exec --`. A clean clone needs local Supabase public values before the web app builds; see [Local limitations](docs/development/toolchain.md#local-limitations).

```bash
mise install
pnpm install --frozen-lockfile
pnpm dev:full      # web and Worker dev servers
pnpm test:agent    # complete test suite with concise output
pnpm check         # Rust, TypeScript, Python, Worker types
pnpm lint          # Rust, Python, Biome, AKG, Cloudflare config audit, script tests, docs gate
pnpm build
pnpm validate:ci   # completion gate: validate, dependency audit, public-safety scan
```

Engine tests on their own:

```bash
cd packages/engine && env -u RUSTUP_TOOLCHAIN cargo test --all-features
```

## Docs

- [AGENTS.md](AGENTS.md): contributor and coding-agent contract, with a map of every current document
- [docs/status.md](docs/status.md): current status, decisions, and operator actions
- [docs/roadmap.md](docs/roadmap.md): ordered next work
- [docs/cloudflare.md](docs/cloudflare.md): Cloudflare topology, configuration, and deploy path
- [Organization alignment](docs/development/organization-alignment.md): intended Jefahnierocks ownership, governance, naming and infrastructure boundaries
- [docs/architecture/README.md](docs/architecture/README.md): system architecture
- [SECURITY.md](SECURITY.md): private vulnerability reporting

## License

[MIT](LICENSE)
