# Agent Zero compatibility helpers

Reference: agent0ai/agent-zero `a6e41ca5330af21371f15fc62798f09f0393eedb`, MIT. The license is kept in `LICENSE`.

`errors.py`, `strings.py`, `dirty_json.py`, `defer.py`, `files.py`, `modules.py`, `yaml.py`, and `tokens.py` use the pinned upstream contracts. The original streaming credential filter in `secrets.py` is adapted from the same source. Files and YAML load their third-party libraries at the point of use.

OwnDesk implements the host-facing memory, settings, credentials, context, API, extension and process-supervision adapters. They call the existing Worker through action-scoped request/response files. Model calls use the original model ledger; child work uses the original Task/DBOS queue. The worker copies Python helpers into each pinned plugin directory in its existing workstation home.

The browser runtime under `webui/vendor/alpine.min.js` is Alpine.js 3.14.9 (MIT), supplied by the pinned Agent Zero source. `webui/js/AlpineStore.js` is the original MIT Agent Zero store utility. These files retain their upstream bytes. `webui/vendor/LICENSE` records the Alpine license. Other web assets are small OwnDesk adapters for authenticated API calls, notifications, dialogs and plugin settings. No second Agent Zero executor is bundled.

Dependency preparation uses stdlib TOML/venv/pip; alternate Python installations use uv 0.8.22 (MIT/Apache-2.0) inside the plugin's own runtime directory. Original install scripts remain pinned plugin code and run through the ordinary task action journal.

See [compatibility and operation evidence](../../docs/AGENT-ZERO-COMPATIBILITY.md) for supported interfaces and the remaining limits.
