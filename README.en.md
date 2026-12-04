# TraceBlade

**Fuse REA's deep static analysis with Craft Anything's clean-room rebuild into one deliverable reverse-engineering pipeline.**

One target in — evidence ledger, likeness verification, a readable report and a local case board out.

```
 target (URL / binary / APK / Mach-O / .NET / WASM / firmware / dir)
        │
        ▼  route.mjs — classify by magic bytes + structure, never guess
 ┌──────────────┴───────────────┐
 │ REA (274 tools)              │ Craft Anything (323 tools, 17 toolsets)
 │ · Ghidra/IDA depth            │ · clean-room rebuild + per-width pixel diff
 │ · ObjC / Swift / Go           │ · engine installer (Ghidra/JDK/JADX/apktool/adb)
 │ · JS / Electron app graph     │ · investigation ledger semantics
 │ · APK / PE / WASM             │
 │ · every claim carries ev_…    │
 └──────────────┬───────────────┘
                │  MCP over stdio (native on both sides)
                ▼
     unified ledger  ~/.traceblade/cases/<id>/  (raw payloads + sha256 + limits)
                ▼
     report.md / report.html / local board :7311
```

## What it adds

| Capability | REA alone | Craft alone | TraceBlade |
|---|---|---|---|
| Deep native analysis with evidence IDs | ✅ | partial | dispatch + ledger |
| Clean-room rebuild + per-width pixel likeness | — | ✅ | dispatch + gate |
| **Cross-engine evidence ledger, one hash per record** | — | — | ✅ |
| **Single readable report + browsable case board** | — | mostly English | ✅ |
| **Pre-publish gate (secrets / PII / attribution)** | — | — | ✅ |

Short version: **REA answers "what is it", Craft answers "can I reproduce it", TraceBlade answers "where is the evidence and can I publish the claim".**

## Install

Node.js ≥ 20.11. At least one engine; both for the full shape.

```bash
npm i -g rea-agents                 # REA (MIT)
# Craft Anything: put the official craft-anything-cli release on PATH
git clone https://github.com/li77724121/traceblade.git
cd traceblade && npm link
traceblade doctor
```

## Usage

```bash
traceblade clone https://example.net         # capture → design brief → clean-room rebuild → per-width check
traceblade clone https://tailwindcss.com --capture-only   # capture + design tokens only (~20s)

traceblade plan https://example.org          # route only, no execution
traceblade learn ./targets/sample.apk        # real analysis, evidence into the ledger
traceblade rebuild https://example.net "keep layout and copy structure, static single page" --rounds 1 --min 90
traceblade serve                             # http://127.0.0.1:7311
traceblade guard .                           # pre-publish secret / PII / attribution scan
```

| Command | Purpose |
|---|---|
| `clone <url>` | one chain: real rendered capture → design tokens/breakpoints → clean-room rebuild → per-width check → ledger |
| `doctor` | health of both engines, analysers, Java/Ghidra; missing halves are reported as missing |
| `plan <target>` | classification, engines, ordered steps, rationale |
| `learn <target>` | runs the real chain, writes `~/.traceblade/cases/<id>/` |
| `rebuild <url> <request>` | clean-room rebuild, parses per-width likeness, applies `--min` |
| `report [case]` | re-render `report.md` / `report.html` |
| `serve` | local case board |
| `guard [dir]` | secrets, personal info, license/NOTICE checks |
| `case rm <id> --yes` | delete one case directory (explicit `--yes` required) |
| `capabilities` | all 597 tools the two engines really expose, grouped by intent |
| `call <rea\|craft>:<tool>` | invoke any single tool; `--record` writes it into the ledger |


### Capability surface

`learn` and `clone` only touch a fraction of the two engines. `traceblade capabilities`
merges both live `tools/list` results (REA 274 + Craft Anything 323 = **597**) and groups
them by what you want to do, not by which engine owns them. Anything the built-in
commands do not wrap is still reachable:

```bash
traceblade capabilities --grep pcap
traceblade call rea:open_binary --args '{"path":"/bin/ls"}' --record
traceblade call craft:web_site_open --args '{"url":"https://example.net"}' --allow-run
```

Tool calls recorded with `--record` keep the full raw JSON on disk and only a digest +
SHA-256 in the ledger. Failed calls are recorded too, with the reason (`consent_required`,
timeouts) filed under limitations and a non-zero exit code.

Honest bound: intent grouping is a **token heuristic**, not semantic understanding. 64 of
597 tools (10.7%) fall into "other" instead of being force-fitted into a group, and the
`[runs code / changes device]` flag is likewise name-based — the engines' own approval
gates remain authoritative.

## Measured on the development machine (Apple Silicon, 8 GB, $0 of API spend)

| Target | Result |
|---|---|
| `clone` end to end (`example.net`, four independent runs) | **92.07% / 92.41% / 92.55% / 92.84%**. Capture leg 8–13 s (open 4.4–9.5 s + capture 3.6 s, three screenshots, 8 outline items, 11 token families), rebuild leg 200–350 s, **$0.00** |
| Craft's own `rebuild` on the same target (control, no capture step) | one run hit **99.99%** (all three widths 100%, 4m17s) — builder variance is wide, which is why the gate exists |
| `clone --capture-only` on live commercial sites | `tailwindcss.com` **~18.7 s** (open 6.8 s + capture 11.9 s): page height 10345 px, 227 outline items, 12 breakpoints (320–1536 px), fonts/sizes/radii/spacing all read. `vercel.com` ~13 s (open 5.5 s + capture 7.5 s; 5930 px, 194 items) |
| `example.net` clean-room rebuild | **99.99%** likeness, 1440 / 768 / 390 px all 100%, text 100%, 3/3 claims hold, 4m17s |
| Native binary chain | `open_binary` → `binary_overview` → `inspect_binary_hardening` recorded with REA evidence IDs |
| Engines detected | ghidra, adb, jadx 1.5.6, apktool 3.0.3, chromium, lldb, objdump |

These are the actual outputs of this code, not marketing numbers.

## Honest limitations

- TraceBlade **does not reimplement** either engine; depth is bounded by the versions you install.
- REA's native path needs **Ghidra ≥ 12.2**; without `GHIDRA_INSTALL_DIR` that chain is recorded as a limitation instead of faking a result.
- Firmware analysis is fuller on Linux; on other hosts it says so.
- Dynamic instrumentation (Frida) is opt-in and for self-owned targets only.
- A high likeness score is not a legal opinion; clean-room lowers risk, it does not grant permission.

## License

MIT. No upstream source code is included; both engines are invoked as separate processes.

| Upstream | License | How it is used |
|---|---|---|
| [morluto/rea](https://github.com/morluto/rea) | MIT | `rea mcp` subprocess, 274 tools |
| [storytold/craft-anything](https://github.com/storytold/craft-anything) | MIT OR Apache-2.0 | `craft-anything-cli` subprocess |

See [NOTICE](NOTICE). Use only on targets you are entitled to analyse.
