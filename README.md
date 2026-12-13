# dsh Codex

English | [中文](README.zh.md)

This branch adds compatibility with shiguredo-dsh's peak-routing adapter API.
Codex supplies an empty peak-routing map and keeps its normal provider route;
it does not opt into time-based alternate-provider routing.

**[Migration guide: repair Sessions created by dsh-codex versions before 0.3.0](docs/session-repair.md)**

Use a ChatGPT subscription in [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) through OpenAI's Codex sign-in flow—no OpenAI Platform API key required and no dsh source patch required.

`dsh-codex` is an independent dsh bundle. It adds:

- ChatGPT OAuth from the dsh Settings panel or a standalone CLI, with automatic token refresh
- the Codex GPT catalog, including vision-capable models when the account offers them
- a live client-side context-window capacity override for dsh's token meter and compaction policy
- streaming, tool calls, reasoning replay, prompt caching, and dsh compaction through the normal LLM service
- Codex standalone web search through dsh's existing `web_search` tool
- optional HTTP(S) URL input added to Harness's existing `read_image` tool
- an `imagegen` tool with a selectable GPT Image backend, workspace or conversation reference images, and automatic workspace output
- browser image input through dsh's existing paste and drop controls
- a per-conversation Fast Mode switch and compact weekly quota indicator in the Web composer
- optional backend-authorized model recovery, including hidden Luna Reserve routing
- a three-scope HTTP(S) proxy control for Codex-only or process-wide routing

ChatGPT subscription authentication and usage-based OpenAI API access are different products. This plugin uses the ChatGPT Codex backend only; it does not turn a subscription into a general-purpose OpenAI API credential.

## Install

Install the prebuilt bundle from npm into the selected dsh profile:

```sh
dsh plugin --profile web add dsh-codex
dsh web
```

From a DeepSeek Harness source checkout, use `pnpm dsh plugin --profile web add dsh-codex`. A local plugin checkout can still be installed with `link:/absolute/path/to/dsh-codex` for development.

Open **Settings → OpenAI Codex** and choose **Browser sign-in** or **Device code**. Browser sign-in shows an authorization link; click it to open the system browser, which returns to the dsh host's localhost callback when both run on the same machine. Device code works when the browser is on another machine. The account page shows live Codex quota bars and exact remaining percentages; exact credit balances or workspace limits appear only when the account API supplies them.

Loopback Web pages are trusted automatically. If dsh runs on another machine, the account page shows the exact origin command that must be approved on the dsh host, for example `dsh plugin --profile web exec dsh-codex trust-origin http://host:port`. The allowlist is exact-origin, stored separately from OAuth credentials, and can be inspected or revoked with `trusted-origins` and `untrust-origin`.

The CLI remains available for terminal and headless installations:

```sh
dsh plugin --profile web exec dsh-codex login
dsh plugin --profile web exec dsh-codex login --device-code
dsh plugin --profile web exec dsh-codex status
dsh plugin --profile web exec dsh-codex doctor --json
dsh plugin --profile web exec dsh-codex logout
```

For `dsh-tui`, install the bundle into the same profile:

```sh
dsh plugin --profile dsh-tui add dsh-codex
```

After restarting the TUI, `/model` lists the `openai-codex` catalog. With no explicit route or saved selection, the TUI adopts the bundle's `gpt-6.3-astra` default. Use `/codex status|login|logout|usage|config` for the account and live settings; `/codex set backend-fallback on|off` controls automatic model recovery, while the remaining switches are listed by `/codex set`. `/codex login` shows a browser URL, and `/codex login device` shows a device code for remote terminals. The TUI's `/settings` also exposes Codex's scalar controls through the same dsh settings namespace. Model visibility and the proxy URL remain editable in Web Settings. Both front doors share credentials and live preferences.

Codex, Claude Code, and other automation agents should follow [INSTALL.md](INSTALL.md). It is a complete, idempotent runbook and does not require reading this repository's source or design notes.

The bundle selects `openai-codex` / `gpt-6.3-astra` for new agents and selects the Codex search provider. A model already saved in dsh settings still takes precedence; the model picker can select any other Codex model visible to the signed-in account.

Automatic model fallback is off by default. When enabled under **Settings → OpenAI Codex**, the plugin follows only a recovery instruction returned by OpenAI for the current account. Ordinary recovery uses the backend's ordered replacement list; a `luna_reserve` instruction resolves the official hidden `gpt-reserve` route with Luna's context, reasoning, and image capabilities. The decision happens before dsh prepares the retry, so the actual model, context budget, image admission, and Session request header agree. A vision route never falls back to a text-only replacement, keeping attachments, `read_image`, and `imagegen` available. If no compatible fallback exists—or the usage refresh fails—the original quota failure continues through Harness's normal retry path. `imagegen` remains independent and uses the image backend selected in Settings.

## Model catalog

The bundled catalog follows [Codex CLI 0.177.4](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/models-manager/models.json). GPT-6.3 Astra is the default for new agents. Its default Codex context window is 272K tokens. GPT-6.2 Sol and GPT-6.1 Terra default to 500K. The plugin offers the text, image, and reasoning options supported by the DSH pi-ai adapter.

The plugin reads model metadata from the Codex CLI/Desktop cache. It uses `DSH_CODEX_MODELS_CACHE` if set, otherwise `CODEX_HOME/models_cache.json` or `~/.codex/models_cache.json`. Valid `visibility: list` entries can add models or update their names, priority, capabilities, and default `context_window`. The picker omits entries marked `hide` or `none`. The maximum expandable window never replaces the default capacity.

Codex refreshes this file. Reopen model settings or refresh the model list to see changes. A missing or malformed cache leaves the last usable catalog in place. A fresh start without a cache uses pi-ai's bundled models. Cache discovery does not start Codex or access its credentials. The account signed into dsh may have different model access.

The picker follows the live catalog until you save a selection in **Settings → OpenAI Codex**. An explicit selection keeps its saved IDs when a model becomes temporarily unavailable. Select newly discovered models there to include them in your subset. Models without bundled pricing show a zero cost estimate, which does not mean they are free.

The same initial subset can be seeded through `models` on the `llm-openai-codex` entry while preserving provider order:

```yaml
- id: llm-openai-codex
  config:
    models:
      - gpt-6-luna
      - gpt-6.2-sol
```

The checkboxes and `models` setting control discovery only. A hidden model already stored in an existing session or supplied explicitly remains resolvable, so narrowing the picker does not invalidate older records. Omit `models` to start with the full catalog; an empty list advertises no models.

## Context window

Open **Settings → OpenAI Codex → Context window** to override the client-side capacity in K tokens. For example, enter `512` for 512,000 tokens. Leave the field empty to restore each model's pi-ai catalog default. The saved value applies to every Codex model on its next request and is shown by `/codex config`; an open conversation's meter refreshes after that request.

The initial value can also be seeded in exact tokens:

```yaml
- id: llm-openai-codex
  config:
    contextWindow: 512000
```

This mirrors Codex CLI's `model_context_window` concept on the Harness side; no context-window field is sent to the Responses endpoint. The resolved capacity drives dsh's context meter, overflow classification, output-token clamping, and automatic-compaction threshold. A smaller value compacts earlier. A larger value does not increase the backend model's real capacity, so unsupported values can still end in a provider overflow error.

## Network proxy

Open **Settings → OpenAI Codex → Network proxy** to select one of three scopes:

- **Follow dsh** leaves networking untouched. Codex inherits any process-wide proxy configured when dsh started.
- **Codex only** applies the selected proxy to Codex model SSE requests, native compaction, standalone search, image generation, quota reads, and OAuth login and refresh started from Settings or TUI. WebSocket transport and standalone CLI login follow the process policy.
- **All dsh** applies the proxy process-wide, including OAuth; requests from other plugins are affected too. Turning it off restores the policy that was active before this plugin overrode it.

The URL accepts `http://` and `https://` proxies. Leave it blank to use `DSH_CODEX_PROXY`, then the standard `HTTP_PROXY`, `HTTPS_PROXY`, `ALL_PROXY`, and `NO_PROXY` environment variables. The default mode is **Follow dsh**, so installing the plugin never silently changes the process dispatcher.

## Images

Image support uses dsh's durable attachment path:

- paste an image into the Web composer with <kbd>Ctrl</kbd>+<kbd>V</kbd>, or drag and drop it;
- on Windows, paste a clipboard image with <kbd>Ctrl</kbd>+<kbd>V</kbd> in the adapted dsh-tui, or enter `@relative/image.png`; clipboard images go straight to the attachment store, while path images use the active workspace filesystem;
- with the native tool registry, ask the model to call `read_image` with either `file_path` for a workspace image or `url` for an HTTP(S) image; the PTC registry keeps its original `read_image` binding unchanged;
- PNG, JPEG, WebP, and GIF are accepted within the active dsh attachment limits;
- only a model that explicitly advertises image input may receive an image.

`imagegen` is available to any vision-capable conversation model. The current model writes an ordinary prompt and may select either `referenced_image_paths` or `num_last_images_to_include`; the plugin reads the bytes from `ctx.fs` or the attachment store and sends them to the configured GPT Image backend. The model never emits base64. Every result is shown inline, saved as a durable attachment, and written to the active workspace. `output_path` chooses the destination; omitting it creates a unique `generated-<timestamp>-<id>.png` file. Workspace saves use the active DSH filesystem's binary-write support and sandbox policy.

The Settings page selects `gpt-image-2` (the current Codex default), `gpt-image-2.5`, `gpt-image-2.5-sunburst`, or `gpt-image-2.5-flare`, and has separate **Enhance read_image** and **Image generation for other models** toggles. Both toggles default on. Turning off the first removes the plugin's agent-scoped override and restores Harness's original local-only `read_image` schema. Turning off the second keeps `imagegen` available to Codex vision models and rejects calls from other model providers at execution time.

`read_image` stores validated bytes as a dsh attachment before returning the actual image block. Local paths are delegated unchanged to Harness, including its configured filesystem and sandbox behavior. The URL extension bounds redirects and bytes, rejects credentials embedded in URLs, rejects local/private/special network targets, and pins each validated public address across the corresponding HTTP hop.

The Web composer shows a Fast Mode switch beside the weekly quota and reset time. The switch requests the priority tier for the current conversation. **Force Fast Mode by default** in Settings applies it to all eligible conversations and is off by default. Fast Mode uses more quota. The plugin skips the priority tier for Luna Reserve and for models whose Codex service tier list excludes it.

## Search

The provider connects dsh's `web_search` tool to the standalone search protocol used by Codex. It returns ordinary dsh text and HTTP(S) citations, so later turns and compaction retain the tool history.

Configure the `llm-openai-codex` row in a profile patch:

```yaml
- id: llm-openai-codex
  config:
    searchMode: live
    searchContextSize: medium
```

| Field | Default | Values |
|---|---:|---|
| `searchModel` | Active Codex model, otherwise `gpt-6.2-sol` | Set a Codex model ID to override this choice. |
| `searchMode` | `live` | `cached`, `indexed`, `live` |
| `searchContextSize` | `medium` | `low`, `medium`, `high` |
| `searchMaxOutputTokens` | `10000` | positive integer |

dsh-codex 0.3.0 no longer writes the retired `web/openai-codex-search-llm-request` event. Earlier releases wrote that external event without an ignorable envelope marker, so a later Harness format migration can refuse the otherwise intact Session. Ordinary `web_search` calls and results remain durable through Harness's existing `tool/call` and `tool/result` events.

Affected users should follow the **[historical Session repair guide](docs/session-repair.md)**. The command is dry-run by default, preserves the source generation, and requires explicit `--apply` after dsh is stopped.

## Responses API experiments

The Settings page provides two Codex-only switches. Both are off by default:

- **WebSocket context reuse** keeps `store: false` and selects pi-ai's Codex WebSocket continuation transport. While the same session keeps a reusable connection and the next request is an exact extension, it sends `previous_response_id` with only the new input. History edits, compaction, Fork, connection loss, and process restarts fall back to a full request. With the switch off, ordinary turns use SSE and always send the full Harness context.
- **Native Responses compaction** follows Codex's current V2 flow: it sends the existing history plus a `compaction_trigger` item through `codex/responses`, retains recent client messages with the returned encrypted compaction item inside the Harness checkpoint, and restores those native items on later requests. Existing checkpoints remain readable after the switch is disabled. If V2 compaction is unavailable or fails, the same call falls back to the existing Harness model summary.

The switches are independent. Every ordinary Codex request keeps `store: false`; the default uses SSE with the text-summary path from `dsh-compaction-basic`.

## Credentials and privacy

dsh keeps this login separate from Codex CLI/Desktop by default:

- credentials are stored at `$DSH_HOME/.openai-codex-auth.json` (`~/.dsh` by default);
- writes are atomic and token refresh is locked across local dsh processes;
- browser status and diagnostics never return token values;
- `~/.codex/auth.json` is never copied or modified.

Keeping the stores separate prevents two clients from racing the same rotating refresh token. Removing the bundle does not delete the credential; use the account page or `logout` command when the local account should be removed.

To share an existing login, set the plugin's `credentialFile` to an absolute JSON file path, for example `C:/Users/you/.codex/auth.json`. Existing documents are recognized by shape: Codex `tokens`, CPA/CLIProxyAPI `type: codex`, OpenCode `openai`, Pi `openai-codex`, flat OAuth, or native dsh. Unknown, ambiguous, incomplete, and API-key-only documents fail explicitly; a missing file is created in native dsh format. Use a regular file, not a symlink or hard link, with owner-only permissions on POSIX.

The selected credential must contain only recognized fields; unknown fields are rejected before refresh or writing, with field names but not values in diagnostics. Updates preserve the detected layout, recognized metadata, and other providers' independent entries. A provider-local OAuth refresh handler retains and writes the new access, refresh, and ID tokens, plus email when available, instead of pi-ai's reduced token projection. Login reuses pi-ai's interaction flow followed by one full refresh before saving. A response without an ID token fails explicitly rather than silently retaining stale identity. Logout clears the selected OAuth fields rather than deleting the shared document, and affects other consumers of that login.

Explicit shared files use in-process serialization, with no `.lock` or refresh-intent protocol. Before writing, the plugin re-reads the document and rejects a detected competing credential change. Same-directory temporary-file replacement prevents partial JSON from this writer on supported local filesystems, but does not guarantee crash durability or mutual exclusion with other programs. Simultaneous refreshes can still race; read-back validation cannot solve that. Default separate dsh storage retains its existing cross-process lock.

## Compatibility notes

- Current source targets the Shiguredo DSH `0.3.0-rc.1` checkout (`22ade1cca4`) and uses its official volatile settings and `dsh-http-proxy` implementations. It uses `@earendil-works/pi-ai` `1.10.0` and still migrates earlier pi-ai replay envelopes while reading history so existing reasoning/tool metadata remains usable after upgrades. The retired `dsh-invariants` service is no longer required; the legacy `dsh-codex/invariant` entry point remains a no-op for existing compositions.
- Use Node.js `^24.22.3 || >=26.13.1`. The browser client requires the React 19 runtime provided by DSH.
- [OpenAI's Codex retirement guide](https://learn.chatgpt.com/docs/models) recommends `gpt-6.2-sol` for `gpt-5.6-sol` and `gpt-6.1-terra` for `gpt-5.6-terra`. Both old IDs remain resolvable for saved sessions and appear in the picker only when listed in the Codex cache. Update saved selections manually. ChatGPT access to `gpt-5.5` has ended.
- ChatGPT plan eligibility, model access, quotas, and backend behavior are controlled by OpenAI and may change.
- The Codex endpoint does not enforce the ordinary Responses `max_output_tokens` field. Compaction works, but its configured summary cap cannot be imposed server-side on this route.
- Filesystem, shell, skills, MCP, subagents, permissions, attachments, compaction, and the `web_search` tool itself still come from the active dsh profile.
- The standalone search endpoint is not a public OpenAI Platform API. Compatibility follows the pinned Codex/pi-ai implementation.

See [the design document](docs/design.md) for protocol, persistence, and lifecycle details.

## Development

```sh
pnpm install
pnpm run check
```

The check performs strict Host and browser TypeScript checking, focused tests, and both runtime bundles.

## License

Apache-2.0
