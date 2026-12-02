# Agent Zero helpers

MIT source: agent0ai/agent-zero `a6e41ca5330af21371f15fc62798f09f0393eedb`.

`errors.py`, `strings.py`, `dirty_json.py`, `defer.py`, `files.py`, `modules.py`, `yaml.py` retain the original function contracts; trailing whitespace in `strings.py` is normalized. `files.py` and `yaml.py` import third-party libraries at the point of use. The bridge sets the file base directory to the pinned plugin directory. Imports and plugin execution occur in the guest workstation.

The worker copies this directory alongside `.pa-bridge.py`; no full Agent Zero engine is bundled.
