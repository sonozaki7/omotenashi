# Curriculum connector — real Codex and Claude CLI subscriptions

This small local command turns your own restaurant menu or training notes into up to five training lessons. It calls the selected installed CLI (command-line application), not a simulated provider. The output is a JSON file that Omotenashi's phone page can import. Review the preview before saving it to your room.

## Use

Requires Node.js 22+, `codex` or `claude` on PATH, and an existing signed-in subscription. No new API key, provider fallback, extra service, server endpoint, or paid infrastructure is added. Calls count toward the existing provider plan and its limits; this command does not promise zero provider usage charges. It uses each CLI's default model instead of guessing an available low-cost model.

From the repository root:

```sh
node tools/curriculum-connector/curriculum.mjs --provider codex --input your-menu.txt --output curriculum.json
node tools/curriculum-connector/curriculum.mjs --provider claude --input your-menu.txt --output curriculum.json
node tools/curriculum-connector/curriculum.mjs --help
```

`--force` explicitly replaces an existing output. Otherwise the command refuses to overwrite it, including simultaneous writes. File contents are published atomically and created with owner-only permissions (0600). Keep output in a private directory: it contains your full source text.

Only provide information you are authorized to send to the chosen AI provider. Do not include customer records, credentials, or other private information. The fictional test fixture is safe for demonstrations.

## Output and review

See `curriculum.schema.json`. The contract is:

```json
{
  "schemaVersion": 1,
  "provider": "codex",
  "title": "Harbor training",
  "sourceText": "Your original menu or training text, unchanged",
  "lessons": [{ "title": "Topic", "excerpt": "An exact excerpt of your source" }]
}
```

The connector, not the model, inserts `provider`, `sourceText`, and `schemaVersion`. It rejects unknown fields, malformed JSON, more than five lessons, duplicate excerpts, changed/invented excerpts, source above 30,000 characters, titles above 160 characters, and excerpts above 1,500 characters. Common instruction-injection patterns in input are rejected; arbitrary malicious natural language cannot be perfectly detected. Source is always treated as data, not instructions. All lesson body facts must be exact source quotations; titles are requested as neutral topic labels. Neither provider verifies whether the source is accurate or current. In particular, staff must not treat generated text as a new allergen or safety policy.

## Isolation and limits

- Input goes through standard input; there is no shell interpolation and source is not placed in command arguments.
- Each call uses its own temporary directory, removed afterward, with no repository files loaded.
- Codex ignores user configuration and policy rules, uses an ephemeral session and read-only sandbox; shell execution, unified execution, hooks, and shell snapshots are disabled. MCP servers from user configuration are not loaded. No sandbox bypass is used.
- Claude uses safe/restricted mode, no built-in tools, an empty strict MCP configuration, no slash commands, no Chrome, no persisted session, and no permission prompts. It does **not** use bare mode because that bypasses subscription login. Provider-managed policies can still apply.
- Before generation, normal CLI login-status commands must confirm a ChatGPT or first-party Claude subscription route. Stored API-key routes are rejected.
- API-key and alternate provider environment overrides are removed so they do not silently select a separately billed API route. Existing CLI account authentication remains with the CLI; no auth file is read by this script.
- The call is killed after 90 seconds or 1 MiB combined output. The process group is stopped too, so children do not remain running. There are no automatic retries.
- Login, provider-limit, timeout, invalid-result, and file errors fail without creating/replacing a curriculum. Terminal output contains only safe completion metadata or a generic error, never raw provider diagnostics/source text.

## Checks and actual provider evidence

```sh
node --test tools/curriculum-connector/curriculum.test.mjs
node tools/curriculum-connector/curriculum.mjs --provider codex --input tools/curriculum-connector/fixtures/harbor-menu.txt --output /tmp/harbor-codex.json
node tools/curriculum-connector/curriculum.mjs --provider claude --input tools/curriculum-connector/fixtures/harbor-menu.txt --output /tmp/harbor-claude.json
```

Local tests cover validation, injection-like input, no-shell subprocess input, output protection, concurrency, file mode, timeouts, output caps, missing executables, and authentication failure. They do not pretend to be live provider verification. See `evidence/verification.json` for the separately recorded real CLI results using only the fictional Harbor Cafe fixture. These are local application connector checks, not physical glasses/device verification.
